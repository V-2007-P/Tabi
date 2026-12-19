import test from "node:test";
import assert from "node:assert/strict";
import {
  buildRecordedAudioBlob,
  createVoiceCaptureEngine,
  getAudioFilenameForMime,
  mapGetUserMediaError,
  pickSupportedAudioMimeType,
} from "./voiceUtils.ts";

function makeFakeStream() {
  let stopped = false;
  const stream = {
    getTracks: () => [
      {
        stop: () => {
          stopped = true;
        },
      },
    ],
  };
  return { stream, isStopped: () => stopped };
}

function makeFakeRecorder(mimeType = "audio/webm;codecs=opus", emitNonEmpty = true) {
  const rec = {
    state: "inactive",
    mimeType,
    ondataavailable: null,
    onstop: null,
    onerror: null,
    start() {
      rec.state = "recording";
    },
    stop() {
      rec.state = "inactive";
      if (emitNonEmpty && rec.ondataavailable) {
        rec.ondataavailable({ data: new Blob(["hello-audio"], { type: mimeType }) });
      }
      void rec.onstop?.();
    },
  };
  return rec;
}

test("pickSupportedAudioMimeType selects opus webm or mp4 fallback", () => {
  assert.equal(pickSupportedAudioMimeType((m) => m === "audio/mp4"), "audio/mp4");
  assert.equal(
    pickSupportedAudioMimeType((m) => m === "audio/webm;codecs=opus"),
    "audio/webm;codecs=opus"
  );
  assert.equal(pickSupportedAudioMimeType(() => false), "");
});

test("getAudioFilenameForMime never labels MP4 as WebM", () => {
  assert.equal(getAudioFilenameForMime("audio/mp4"), "voice-query.m4a");
  assert.equal(getAudioFilenameForMime("audio/mp4;codecs=mp4a.40.2"), "voice-query.m4a");
  assert.equal(getAudioFilenameForMime("audio/webm;codecs=opus"), "voice-query.webm");
  assert.equal(getAudioFilenameForMime("audio/ogg"), "voice-query.ogg");
  assert.equal(getAudioFilenameForMime(""), "voice-query.audio");
});

test("buildRecordedAudioBlob preserves recorder MIME type", () => {
  const chunk = new Blob(["abc"]);
  assert.equal(buildRecordedAudioBlob([chunk], "audio/mp4", "audio/webm").type, "audio/mp4");
  assert.equal(
    buildRecordedAudioBlob([chunk], "", "audio/webm;codecs=opus").type,
    "audio/webm;codecs=opus"
  );
});

test("mapGetUserMediaError maps permission denied and missing device clearly", () => {
  assert.match(mapGetUserMediaError({ name: "NotAllowedError" }), /permission was denied/i);
  assert.match(mapGetUserMediaError({ name: "NotFoundError" }), /no microphone/i);
});

test("1 & 4 & 7: mic permission granted -> records, stops, transcribes, submits exactly once", async () => {
  const states = [];
  const submitted = [];
  const fakeStream = makeFakeStream();
  const fakeRec = makeFakeRecorder("audio/webm;codecs=opus", true);

  const engine = createVoiceCaptureEngine({
    getUserMedia: async () => fakeStream.stream,
    createRecorder: () => fakeRec,
    isTypeSupported: (m) => m === "audio/webm;codecs=opus",
    transcribeAudio: async () => ({ transcript: "Book a chalet in Zermatt" }),
    submitTranscript: async (t) => {
      submitted.push(t);
    },
    cancelSpeech: () => {},
    onStateChange: (s) => states.push(s),
    onErrorChange: () => {},
    onTranscriptChange: () => {},
    isStreaming: () => false,
    isOpen: () => true,
  });

  await engine.handleMicClick();
  assert.equal(engine.getState(), "listening");
  assert.equal(fakeRec.state, "recording");

  await engine.handleMicClick();
  assert.deepEqual(submitted, ["Book a chalet in Zermatt"]);
  assert.equal(fakeStream.isStopped(), true);
  assert.ok(states.includes("requesting_permission"));
  assert.ok(states.includes("listening"));
  assert.ok(states.includes("transcribing"));
  assert.ok(states.includes("thinking"));
});

test("2: mic permission denied shows error and never submits sample query", async () => {
  const submitted = [];
  let lastError = null;

  const engine = createVoiceCaptureEngine({
    getUserMedia: async () => {
      throw { name: "NotAllowedError" };
    },
    createRecorder: () => makeFakeRecorder(),
    transcribeAudio: async () => ({ transcript: "" }),
    submitTranscript: async (t) => {
      submitted.push(t);
    },
    cancelSpeech: () => {},
    onStateChange: () => {},
    onErrorChange: (e) => {
      lastError = e;
    },
    onTranscriptChange: () => {},
    isStreaming: () => false,
    isOpen: () => true,
  });

  await engine.handleMicClick();
  assert.equal(engine.getState(), "error");
  assert.match(lastError ?? "", /permission was denied/i);
  assert.deepEqual(submitted, []);
});

test("3: MediaRecorder unavailable sets error and never submits sample query", async () => {
  const submitted = [];
  let lastError = null;

  const engine = createVoiceCaptureEngine({
    getUserMedia: undefined,
    createRecorder: undefined,
    transcribeAudio: async () => ({ transcript: "" }),
    submitTranscript: async (t) => {
      submitted.push(t);
    },
    cancelSpeech: () => {},
    onStateChange: () => {},
    onErrorChange: (e) => {
      lastError = e;
    },
    onTranscriptChange: () => {},
    isStreaming: () => false,
    isOpen: () => true,
  });

  await engine.handleMicClick();
  assert.equal(engine.getState(), "error");
  assert.match(lastError ?? "", /not supported/i);
  assert.deepEqual(submitted, []);
});

test("5: empty recording does not call transcribe or submit a message", async () => {
  let transcribeCalls = 0;
  const submitted = [];
  let lastError = null;
  const fakeStream = makeFakeStream();
  const emptyRec = makeFakeRecorder("audio/webm", false);

  const engine = createVoiceCaptureEngine({
    getUserMedia: async () => fakeStream.stream,
    createRecorder: () => emptyRec,
    transcribeAudio: async () => {
      transcribeCalls += 1;
      return { transcript: "should not happen" };
    },
    submitTranscript: async (t) => {
      submitted.push(t);
    },
    cancelSpeech: () => {},
    onStateChange: () => {},
    onErrorChange: (e) => {
      lastError = e;
    },
    onTranscriptChange: () => {},
    isStreaming: () => false,
    isOpen: () => true,
  });

  await engine.handleMicClick();
  await engine.handleMicClick();
  assert.equal(transcribeCalls, 0);
  assert.deepEqual(submitted, []);
  assert.equal(engine.getState(), "error");
  assert.match(lastError ?? "", /no audio detected/i);
});

test("6: failed transcription does not submit any sample query", async () => {
  const submitted = [];
  let lastError = null;
  const fakeStream = makeFakeStream();
  const fakeRec = makeFakeRecorder("audio/webm", true);

  const engine = createVoiceCaptureEngine({
    getUserMedia: async () => fakeStream.stream,
    createRecorder: () => fakeRec,
    transcribeAudio: async () => ({
      transcript: "",
      error: "Voice transcription quota is temporarily exhausted.",
    }),
    submitTranscript: async (t) => {
      submitted.push(t);
    },
    cancelSpeech: () => {},
    onStateChange: () => {},
    onErrorChange: (e) => {
      lastError = e;
    },
    onTranscriptChange: () => {},
    isStreaming: () => false,
    isOpen: () => true,
  });

  await engine.handleMicClick();
  await engine.handleMicClick();
  assert.deepEqual(submitted, []);
  assert.equal(engine.getState(), "error");
  assert.match(lastError ?? "", /quota/i);
});

test("8: repeated clicks while transcribing/thinking do not create duplicate submissions", async () => {
  let getUserMediaCalls = 0;
  const submitted = [];
  let resolveTranscribe;

  const engine = createVoiceCaptureEngine({
    getUserMedia: async () => {
      getUserMediaCalls += 1;
      return makeFakeStream().stream;
    },
    createRecorder: () => makeFakeRecorder("audio/webm", true),
    transcribeAudio: () =>
      new Promise((resolve) => {
        resolveTranscribe = resolve;
      }),
    submitTranscript: async (t) => {
      submitted.push(t);
    },
    cancelSpeech: () => {},
    onStateChange: () => {},
    onErrorChange: () => {},
    onTranscriptChange: () => {},
    isStreaming: () => false,
    isOpen: () => true,
  });

  await engine.handleMicClick();
  const stopPromise = engine.handleMicClick();
  await engine.handleMicClick();
  await engine.handleMicClick();
  resolveTranscribe({ transcript: "Find stays in Bali" });
  await stopPromise;

  assert.equal(getUserMediaCalls, 1);
  assert.deepEqual(submitted, ["Find stays in Bali"]);
});

test("9: drawer close (cleanup) stops active recording, tracks, and speech synthesis", async () => {
  const fakeStream = makeFakeStream();
  const fakeRec = makeFakeRecorder("audio/webm", true);
  let speechCancelled = false;
  let open = true;
  const submitted = [];

  const engine = createVoiceCaptureEngine({
    getUserMedia: async () => fakeStream.stream,
    createRecorder: () => fakeRec,
    transcribeAudio: async () => ({ transcript: "Should be discarded" }),
    submitTranscript: async (t) => {
      submitted.push(t);
    },
    cancelSpeech: () => {
      speechCancelled = true;
    },
    onStateChange: () => {},
    onErrorChange: () => {},
    onTranscriptChange: () => {},
    isStreaming: () => false,
    isOpen: () => open,
  });

  await engine.handleMicClick();
  assert.equal(engine.getState(), "listening");

  open = false;
  engine.cleanup();

  assert.equal(fakeStream.isStopped(), true);
  assert.equal(speechCancelled, true);
  assert.equal(engine.getState(), "idle");
  assert.deepEqual(submitted, []);
});

test("10: autoSubmit=false delivers transcript preview without immediate submission", async () => {
  const fakeStream = makeFakeStream();
  const fakeRec = makeFakeRecorder("audio/webm", true);
  const submitted = [];
  const previews = [];

  const engine = createVoiceCaptureEngine({
    getUserMedia: async () => fakeStream.stream,
    createRecorder: () => fakeRec,
    transcribeAudio: async () => ({ transcript: "Show me Stock Valley" }),
    autoSubmit: false,
    onTranscriptReady: (t) => previews.push(t),
    submitTranscript: async (t) => {
      submitted.push(t);
    },
    cancelSpeech: () => {},
    onStateChange: () => {},
    onErrorChange: () => {},
    onTranscriptChange: () => {},
    isStreaming: () => false,
    isOpen: () => true,
  });

  await engine.handleMicClick();
  await engine.handleMicClick();

  assert.deepEqual(previews, ["Show me Stock Valley"]);
  assert.deepEqual(submitted, []);
  assert.equal(engine.getState(), "idle");
});

test("11: network error during transcription surfaces clear error state", async () => {
  const fakeStream = makeFakeStream();
  const fakeRec = makeFakeRecorder("audio/webm", true);
  let lastError = null;

  const engine = createVoiceCaptureEngine({
    getUserMedia: async () => fakeStream.stream,
    createRecorder: () => fakeRec,
    transcribeAudio: async () => {
      throw new Error("Network disconnected");
    },
    submitTranscript: async () => {},
    cancelSpeech: () => {},
    onStateChange: () => {},
    onErrorChange: (e) => {
      lastError = e;
    },
    onTranscriptChange: () => {},
    isStreaming: () => false,
    isOpen: () => true,
  });

  await engine.handleMicClick();
  await engine.handleMicClick();

  assert.equal(engine.getState(), "error");
  assert.match(lastError || "", /network error/i);
});

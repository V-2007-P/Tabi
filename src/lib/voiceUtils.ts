export const PREFERRED_AUDIO_MIME_TYPES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4;codecs=mp4a.40.2",
  "audio/mp4",
  "audio/ogg;codecs=opus",
  "audio/ogg",
] as const;

export function pickSupportedAudioMimeType(
  isTypeSupported?: (mimeType: string) => boolean
): string {
  const checker =
    isTypeSupported ??
    (typeof MediaRecorder !== "undefined" &&
    typeof MediaRecorder.isTypeSupported === "function"
      ? (mime: string) => MediaRecorder.isTypeSupported(mime)
      : null);

  if (!checker) return "";

  for (const mime of PREFERRED_AUDIO_MIME_TYPES) {
    try {
      if (checker(mime)) {
        return mime;
      }
    } catch {
      // Ignore browser-specific errors probing unsupported codecs
    }
  }

  return "";
}

export function getAudioFilenameForMime(mimeType: string | undefined | null): string {
  const base = (mimeType || "").split(";")[0].trim().toLowerCase();
  if (base === "audio/mp4" || base === "audio/x-m4a" || base === "audio/m4a") {
    return "voice-query.m4a";
  }
  if (base === "audio/ogg") {
    return "voice-query.ogg";
  }
  if (base === "audio/wav" || base === "audio/wave" || base === "audio/x-wav") {
    return "voice-query.wav";
  }
  if (base === "audio/mpeg" || base === "audio/mp3") {
    return "voice-query.mp3";
  }
  if (base === "audio/webm" || base === "video/webm") {
    return "voice-query.webm";
  }
  return "voice-query.audio";
}

export function buildRecordedAudioBlob(
  chunks: Blob[],
  recorderMimeType: string | undefined | null,
  fallbackMimeType: string | undefined | null
): Blob {
  const resolvedMime = (recorderMimeType || fallbackMimeType || "").trim();
  return resolvedMime ? new Blob(chunks, { type: resolvedMime }) : new Blob(chunks);
}

export function mapGetUserMediaError(err: unknown): string {
  const name =
    typeof err === "object" && err !== null && "name" in err
      ? String((err as { name?: unknown }).name)
      : "";

  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Microphone permission was denied. Please allow access and try again.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "No microphone was found on this device.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "Microphone is currently in use by another application.";
  }
  if (name === "SecurityError") {
    return "Microphone access requires a secure (HTTPS or localhost) connection.";
  }
  return "Could not access the microphone. Please check your browser settings and try again.";
}

export type VoiceEngineState =
  | "idle"
  | "requesting_permission"
  | "listening"
  | "transcribing"
  | "thinking"
  | "speaking"
  | "error";

export interface VoiceTrackLike {
  stop: () => void;
}

export interface VoiceStreamLike {
  getTracks: () => VoiceTrackLike[];
}

export interface VoiceRecorderLike {
  state: string;
  mimeType?: string;
  ondataavailable: ((ev: { data: Blob }) => void) | null;
  onstop: (() => void | Promise<void>) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export interface VoiceEngineDeps {
  getUserMedia?: () => Promise<VoiceStreamLike>;
  createRecorder?: (stream: VoiceStreamLike, mimeType?: string) => VoiceRecorderLike;
  isTypeSupported?: (mimeType: string) => boolean;
  transcribeAudio: (blob: Blob) => Promise<{
    transcript: string;
    error?: string;
  } | null>;
  submitTranscript: (transcript: string) => Promise<void>;
  autoSubmit?: boolean;
  onTranscriptReady?: (transcript: string) => void;
  cancelSpeech: () => void;
  onStateChange: (state: VoiceEngineState) => void;
  onErrorChange: (error: string | null) => void;
  onTranscriptChange: (transcript: string) => void;
  isStreaming: () => boolean;
  isOpen: () => boolean;
}

export function createVoiceCaptureEngine(deps: VoiceEngineDeps) {
  let state: VoiceEngineState = "idle";
  let recorder: VoiceRecorderLike | null = null;
  let stream: VoiceStreamLike | null = null;
  let chunks: Blob[] = [];
  let cancelled = false;
  let sessionId = 0;

  const setPhase = (next: VoiceEngineState) => {
    state = next;
    deps.onStateChange(next);
  };

  const stopTracks = () => {
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }
  };

  const cleanup = () => {
    sessionId += 1;
    cancelled = true;
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      if (recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch {
          // Ignore stop errors
        }
      }
      recorder = null;
    }
    chunks = [];
    stopTracks();
    deps.cancelSpeech();
    setPhase("idle");
  };

  const handleMicClick = async () => {
    if (state === "listening") {
      if (recorder && recorder.state === "recording") {
        recorder.stop();
      }
      return;
    }

    if (
      state === "requesting_permission" ||
      state === "transcribing" ||
      state === "thinking" ||
      state === "speaking" ||
      deps.isStreaming()
    ) {
      return;
    }

    if (!deps.getUserMedia || !deps.createRecorder) {
      deps.onErrorChange(
        "Microphone recording is not supported in this browser or insecure context."
      );
      setPhase("error");
      return;
    }

    const activeSession = ++sessionId;
    cancelled = false;
    deps.onErrorChange(null);
    deps.onTranscriptChange("");
    setPhase("requesting_permission");

    let acquiredStream: VoiceStreamLike;
    try {
      acquiredStream = await deps.getUserMedia();
    } catch (err) {
      if (activeSession !== sessionId || !deps.isOpen()) return;
      deps.onErrorChange(mapGetUserMediaError(err));
      setPhase("error");
      return;
    }

    if (activeSession !== sessionId || !deps.isOpen()) {
      acquiredStream.getTracks().forEach((t) => t.stop());
      return;
    }

    stream = acquiredStream;

    try {
      const chosenMime = pickSupportedAudioMimeType(deps.isTypeSupported);
      const rec = deps.createRecorder(acquiredStream, chosenMime || undefined);
      chunks = [];
      recorder = rec;

      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunks.push(ev.data);
        }
      };

      rec.onerror = () => {
        stopTracks();
        recorder = null;
        chunks = [];
        if (activeSession !== sessionId || !deps.isOpen()) return;
        deps.onErrorChange("Recording failed. Please check your microphone and try again.");
        setPhase("error");
      };

      rec.onstop = async () => {
        const recordedChunks = chunks;
        const actualMime = rec.mimeType || chosenMime;
        chunks = [];
        recorder = null;
        stopTracks();

        if (cancelled || activeSession !== sessionId || !deps.isOpen()) {
          return;
        }

        const blob = buildRecordedAudioBlob(recordedChunks, actualMime, chosenMime);
        if (recordedChunks.length === 0 || blob.size === 0) {
          deps.onErrorChange("No audio detected. Please try again.");
          setPhase("error");
          return;
        }

        setPhase("transcribing");
        let stt: { transcript: string; error?: string } | null = null;
        try {
          stt = await deps.transcribeAudio(blob);
        } catch {
          if (cancelled || activeSession !== sessionId || !deps.isOpen()) {
            return;
          }
          deps.onErrorChange("Network error during transcription. Please try again.");
          setPhase("error");
          return;
        }

        if (cancelled || activeSession !== sessionId || !deps.isOpen()) {
          return;
        }

        const transcript = stt?.transcript?.trim() || "";
        if (!transcript) {
          deps.onErrorChange(
            stt?.error || "Could not transcribe audio. Please try again."
          );
          setPhase("error");
          return;
        }

        deps.onTranscriptChange(transcript);
        if (deps.autoSubmit === false) {
          deps.onTranscriptReady?.(transcript);
          setPhase("idle");
          return;
        }
        setPhase("thinking");
        await deps.submitTranscript(transcript);
      };

      rec.start();
      setPhase("listening");
    } catch {
      stopTracks();
      recorder = null;
      if (activeSession !== sessionId || !deps.isOpen()) return;
      deps.onErrorChange("Could not start audio recording. Please try again.");
      setPhase("error");
    }
  };

  return {
    getState: () => state,
    setPhase,
    handleMicClick,
    cleanup,
  };
}

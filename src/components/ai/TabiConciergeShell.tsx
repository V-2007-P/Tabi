"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowUpRight,
  CalendarCheck,
  CheckCircle2,
  ExternalLink,
  Lock,
  Mail,
  Mic,
  MicOff,
  PhoneOff,
  RotateCcw,
  Send,
  Sparkles,
  Volume2,
  X,
} from "lucide-react";
import { STAY_LISTINGS } from "@/data/stays";
import {
  createAgentThread,
  fetchDossierPreviewHtml,
  getAgentThread,
  sendAgentReport,
  streamAgentChat,
  synthesizeVoiceSpeech,
  transcribeVoiceAudio,
  type AgentAction,
  type AgentBookingDraft,
  type AgentStateSnapshot,
  type BackendStay,
} from "@/lib/tabiApi";
import {
  deduplicateStayCards,
  generateRecoverySecret,
  isValidEmail,
} from "@/lib/roomBookingUtils";

import {
  createVoiceCaptureEngine,
  type VoiceEngineState,
} from "@/lib/voiceUtils";
import { useAuth } from "@/context/AuthContext";
import { formatMoney, formatPriceDisplay } from "@/lib/dashboardStore";
import { sanitizeReturnPath } from "@/lib/authIntent";

export type BotPhase =
  | "discover"
  | "inspect"
  | "plan"
  | "email";

export type ConciergeMode = "chat" | "voice";
export type VoiceOrbState = VoiceEngineState;

export interface RecommendedStayCard {
  id: string;
  slug: string;
  title: string;
  location: string;
  pricePerNight: number;
  currency?: string;
  priceSource?: "demo" | "indicative" | "actual";
  priceInfo?: BackendStay["price_info"];
  budgetEvaluation?: BackendStay["budget_evaluation"];
  heroImage: string;
  badge: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  stays?: RecommendedStayCard[];
}

const THREAD_STORAGE_KEY = "tabi_agent_thread_v1";

function readStoredThread(): { threadId: string; threadToken: string } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(THREAD_STORAGE_KEY);
    if (!raw) return null;
    if (raw.startsWith("{")) {
      const parsed = JSON.parse(raw) as { threadId?: string; threadToken?: string };
      if (parsed.threadId && parsed.threadToken) {
        return { threadId: parsed.threadId, threadToken: parsed.threadToken };
      }
    }
    return null;
  } catch {
    return null;
  }
}

function writeStoredThread(threadId: string, threadToken: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      THREAD_STORAGE_KEY,
      JSON.stringify({ threadId, threadToken })
    );
  } catch {
    // Ignore storage errors
  }
}

const PHASES: Array<{ id: BotPhase; step: number; label: string }> = [
  { id: "discover", step: 1, label: "Discover" },
  { id: "inspect", step: 2, label: "Inspect Stay" },
  { id: "plan", step: 3, label: "Plan Trip" },
  { id: "email", step: 4, label: "Email Report" },
];

const INITIAL_RECOMMENDED_STAYS: RecommendedStayCard[] = STAY_LISTINGS.filter(
  (stay) =>
    stay.slug === "manali-himalayan-cedar-chalet" ||
    stay.slug === "south-goa-sunset-cove-sanctuary" ||
    stay.slug === "uluwatu-cliffside-oceanfront-villa"
).map((stay) => ({
  id: stay.id,
  slug: stay.slug,
  title: stay.title,
  location: stay.location,
  pricePerNight: stay.pricePerNight,
  heroImage: stay.heroImage,
  badge: stay.badge,
}));

const INITIAL_MESSAGES: ChatMessage[] = [
  {
    id: "msg-welcome",
    role: "assistant",
    content:
      "Ask me for a coastal villa, alpine cabin, or city loft—I can search live stays, check availability, build a day-by-day itinerary, and email your travel dossier.",
    stays: INITIAL_RECOMMENDED_STAYS,
  },
];

function mapBackendStaysToCards(stays: BackendStay[]): RecommendedStayCard[] {
  return deduplicateStayCards(
    stays.map((s) => ({
      id: s.id,
      slug: s.slug,
      title: s.title,
      location: s.location,
      pricePerNight: s.price_per_night,
      currency: s.currency || "USD",
      priceSource: s.price_source || "demo",
      priceInfo: s.price_info ?? null,
      budgetEvaluation: s.budget_evaluation ?? null,
      heroImage: s.images?.hero || "/images/dest-beach.jpg",
      badge: s.badge || s.category,
    }))
  );
}

function sanitizeForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function pickPreferredEnglishVoice(
  voices: SpeechSynthesisVoice[]
): SpeechSynthesisVoice | null {
  const preferredNames = [
    "Google UK English Female",
    "Samantha",
    "Daniel",
  ];
  for (const name of preferredNames) {
    const match = voices.find((v) => v.name === name);
    if (match) return match;
  }
  return voices.find((v) => v.lang.toLowerCase().startsWith("en")) ?? null;
}

export function TabiConciergeShell() {
  const pathname = usePathname();
  const isStayDetailRoute = pathname?.startsWith("/stays/") ?? false;
  const safeReturnTo = sanitizeReturnPath(pathname || "/") ?? "/";
  const {
    isAuthenticated,
    isAuthLoading,
    openAuthModal,
    requireAuth,
    pendingPostAuthAction,
    consumePendingAction,
  } = useAuth();
  const prefersReducedMotion = Boolean(useReducedMotion());
  const [isOpen, setIsOpen] = useState(false);
  const [mode, setMode] = useState<ConciergeMode>("chat");
  const [activePhase, setActivePhase] = useState<BotPhase>("discover");
  const [threadId, setThreadId] = useState<string | null>(null);
  const [threadToken, setThreadToken] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>(INITIAL_MESSAGES);
  const [inputValue, setInputValue] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [selectedStay, setSelectedStay] = useState<BackendStay | null>(null);
  const [bookingDraft, setBookingDraft] = useState<AgentBookingDraft | null>(
    null
  );
  const [selectedComboIndex, setSelectedComboIndex] = useState(0);
  const [isReviewingBooking, setIsReviewingBooking] = useState(false);
  const [confirmGuestName, setConfirmGuestName] = useState("Tabi Guest");
  const [confirmGuestEmail, setConfirmGuestEmail] = useState("guest@tabi.travel");
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [isConfirmingBooking, setIsConfirmingBooking] = useState(false);
  const [itinerary, setItinerary] = useState<AgentStateSnapshot["itinerary"]>(null);
  const [isPlanningItinerary, setIsPlanningItinerary] = useState(false);
  const [isApprovingItinerary, setIsApprovingItinerary] = useState(false);
  const [itineraryError, setItineraryError] = useState<string | null>(null);
  const [showEmailInput, setShowEmailInput] = useState(false);
  const [emailStatus, setEmailStatus] =
    useState<AgentStateSnapshot["email_status"]>(null);
  const [reportEmail, setReportEmail] = useState("traveler@example.com");
  const [sendingReport, setSendingReport] = useState(false);
  const itineraryCardRef = useRef<HTMLDivElement | null>(null);

  // Voice state
  const [voiceState, setVoiceState] = useState<VoiceOrbState>("idle");
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [lastTranscript, setLastTranscript] = useState("");
  const [pendingVoiceTranscript, setPendingVoiceTranscript] = useState<string | null>(null);
  const [isSubmittingVoice, setIsSubmittingVoice] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const isOpenRef = useRef(isOpen);
  const isStreamingRef = useRef(false);
  const voiceEngineRef = useRef<ReturnType<typeof createVoiceCaptureEngine> | null>(
    null
  );
  const runAgentTurnRef = useRef<
    ((text: string, options?: { speakReply?: boolean }) => Promise<unknown>) | null
  >(null);

  useEffect(() => {
    const handleOpenConcierge = (event: Event) => {
      const detail = (
        event as CustomEvent<{ prompt?: string; mode?: "chat" | "voice" }>
      ).detail;
      const requestedMode = detail?.mode === "voice" ? "voice" : "chat";
      const trimmedPrompt = detail?.prompt?.trim();
      if (
        !requireAuth({
          type: "open_concierge",
          returnTo: safeReturnTo,
          mode: requestedMode,
          ...(trimmedPrompt ? { prompt: trimmedPrompt } : {}),
        })
      ) {
        return;
      }
      setIsOpen(true);
      setMode(requestedMode);
      if (trimmedPrompt) {
        setInputValue(trimmedPrompt);
      }
    };
    window.addEventListener("tabi:open-concierge", handleOpenConcierge);
    return () => {
      window.removeEventListener("tabi:open-concierge", handleOpenConcierge);
    };
  }, [requireAuth, safeReturnTo]);

  // Restore pending open_concierge intent exactly once after login
  useEffect(() => {
    if (!isAuthenticated || isAuthLoading || !pendingPostAuthAction) return;
    if (pendingPostAuthAction.type !== "open_concierge") return;

    const action = consumePendingAction("open_concierge");
    if (!action) return;

    queueMicrotask(() => {
      setIsOpen(true);
      const nextMode = action.mode === "voice" ? "voice" : "chat";
      setMode(nextMode);
      if (nextMode === "voice") {
        setVoiceError(null);
        setVoiceState("idle");
      }
      if (action.prompt) {
        setInputValue(action.prompt);
      }
    });
  }, [
    isAuthenticated,
    isAuthLoading,
    pendingPostAuthAction,
    consumePendingAction,
  ]);

  const getVoiceEngine = useCallback(() => {
    if (!voiceEngineRef.current) {
      voiceEngineRef.current = createVoiceCaptureEngine({
        getUserMedia:
          typeof navigator !== "undefined" &&
          navigator.mediaDevices?.getUserMedia
            ? () => navigator.mediaDevices.getUserMedia({ audio: true })
            : undefined,
        createRecorder:
          typeof MediaRecorder !== "undefined"
            ? (stream, mimeType) =>
                (mimeType
                  ? new MediaRecorder(stream as MediaStream, { mimeType })
                  : new MediaRecorder(stream as MediaStream)) as unknown as ReturnType<
                  NonNullable<Parameters<typeof createVoiceCaptureEngine>[0]["createRecorder"]>
                >
            : undefined,
        transcribeAudio: (blob) => transcribeVoiceAudio(blob),
        autoSubmit: false,
        onTranscriptReady: (t) => setPendingVoiceTranscript(t),
        submitTranscript: async (transcript) => {
          await runAgentTurnRef.current?.(transcript, { speakReply: true });
        },
        cancelSpeech: () => {
          if (typeof window !== "undefined" && "speechSynthesis" in window) {
            window.speechSynthesis.cancel();
          }
        },
        onStateChange: (next) => {
          if (next === "listening") setRecordingSeconds(0);
          setVoiceState(next);
        },
        onErrorChange: (err) => setVoiceError(err),
        onTranscriptChange: (t) => setLastTranscript(t),
        isStreaming: () => isStreamingRef.current,
        isOpen: () => isOpenRef.current,
      });
    }
    return voiceEngineRef.current;
  }, []);

  useEffect(() => {
    if (voiceState !== "listening") {
      return;
    }
    const id = window.setInterval(() => {
      setRecordingSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [voiceState]);

  const setVoicePhase = useCallback(
    (next: VoiceOrbState) => {
      getVoiceEngine().setPhase(next);
    },
    [getVoiceEngine]
  );

  const cleanupVoiceResources = useCallback(() => {
    voiceEngineRef.current?.cleanup();
  }, []);

  useEffect(() => {
    isOpenRef.current = isOpen;
    if (!isOpen) {
      cleanupVoiceResources();
    }
  }, [isOpen, cleanupVoiceResources]);

  useEffect(() => {
    return () => {
      cleanupVoiceResources();
    };
  }, [cleanupVoiceResources]);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const msgCounterRef = useRef(0);

  const nextId = (prefix: string) => {
    msgCounterRef.current += 1;
    return `${prefix}-${msgCounterRef.current}`;
  };

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({
      behavior: prefersReducedMotion ? "auto" : "smooth",
    });
  }, [messages.length, isStreaming, prefersReducedMotion]);

  // Hydrate persisted LangGraph thread on open (only when threadId is not yet loaded and not streaming)
  useEffect(() => {
    if (!isOpen || threadId || isStreamingRef.current || typeof window === "undefined") return;
    const stored = readStoredThread();
    if (!stored) return;

    let cancelled = false;
    getAgentThread(stored.threadId, stored.threadToken).then((snapshot) => {
      if (cancelled || isStreamingRef.current) return;
      if (!snapshot) {
        window.localStorage.removeItem(THREAD_STORAGE_KEY);
        return;
      }
      setThreadId(snapshot.thread_id);
      setThreadToken(stored.threadToken);
      setActivePhase(snapshot.phase);
      setSelectedStay(snapshot.selected_stay);
      setBookingDraft(snapshot.booking_draft);
      setItinerary(snapshot.itinerary);
      setEmailStatus(snapshot.email_status);

      if (snapshot.messages.length > 0) {
        const mapped: ChatMessage[] = snapshot.messages.map((m, idx) => ({
          id: `hydrated-${idx}`,
          role: m.role,
          content: m.content,
          stays:
            idx === snapshot.messages.length - 1 &&
            m.role === "assistant" &&
            snapshot.candidate_stays.length > 0
              ? mapBackendStaysToCards(snapshot.candidate_stays)
              : undefined,
        }));
        setMessages(mapped);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [isOpen, threadId]);

  useEffect(() => {
    if (itinerary && itinerary.days && itinerary.days.length > 0) {
      itineraryCardRef.current?.scrollIntoView({
        behavior: prefersReducedMotion ? "auto" : "smooth",
        block: "nearest",
      });
    }
  }, [itinerary, prefersReducedMotion]);

  const speakResponse = async (text: string) => {
    const cleanText = sanitizeForSpeech(text);
    if (!cleanText || isMuted || typeof window === "undefined") {
      setVoicePhase("idle");
      return;
    }
    await synthesizeVoiceSpeech(cleanText);
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(cleanText);
      const voices = window.speechSynthesis.getVoices();
      const preferredVoice = pickPreferredEnglishVoice(voices);
      if (preferredVoice) {
        utterance.voice = preferredVoice;
      }
      utterance.rate = 1.0;
      setVoicePhase("speaking");
      utterance.onend = () => setVoicePhase("idle");
      utterance.onerror = () => setVoicePhase("idle");
      window.speechSynthesis.speak(utterance);
    } else {
      setVoicePhase("idle");
    }
  };

  const runAgentTurn = async (
    text: string,
    options?: {
      action?: AgentAction;
      stay_slug?: string;
      booking_params?: Record<string, unknown>;
      recipient_email?: string;
      days?: number;
      idempotency_key?: string;
      speakReply?: boolean;
    }
  ) => {
    const trimmed = text.trim();
    if (!trimmed || isStreamingRef.current) return;

    const userMsgId = nextId("user");
    const assistantMsgId = nextId("assistant");

    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: "user", content: trimmed },
      { id: assistantMsgId, role: "assistant", content: "" },
    ]);
    isStreamingRef.current = true;
    setIsStreaming(true);

    let activeThreadId = threadId;
    let activeThreadToken = threadToken;

    if (!activeThreadId || !activeThreadToken) {
      const clientReqId =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? `thr-${crypto.randomUUID()}`
          : undefined;
      const threadRecoverySecret = generateRecoverySecret();
      const created = await createAgentThread(clientReqId, threadRecoverySecret);
      if (created) {
        activeThreadId = created.thread_id;
        activeThreadToken = created.thread_token;
        setThreadId(created.thread_id);
        setThreadToken(created.thread_token);
        writeStoredThread(created.thread_id, created.thread_token);
      }
    }

    let streamedText = "";
    let streamedStays: RecommendedStayCard[] | undefined;

    const snapshot = await streamAgentChat(
      {
        thread_id: activeThreadId,
        message: trimmed,
        action: options?.action,
        stay_slug: options?.stay_slug,
        booking_params: options?.booking_params,
        recipient_email: options?.recipient_email,
        days: options?.days,
        idempotency_key: options?.idempotency_key,
      },
      {
        onPhase: (phase, nextThreadId, nextToken) => {
          setActivePhase(phase);
          if (nextThreadId) {
            setThreadId(nextThreadId);
            const resolvedTok = nextToken || activeThreadToken;
            if (resolvedTok) {
              activeThreadToken = resolvedTok;
              setThreadToken(resolvedTok);
              writeStoredThread(nextThreadId, resolvedTok);
            }
          }
        },
        onStays: (stays) => {
          streamedStays = mapBackendStaysToCards(stays);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId ? { ...m, stays: streamedStays } : m
            )
          );
        },
        onBooking: (data) => {
          setSelectedStay(data.selected_stay);
          const nextDraft = (data.booking_draft as AgentBookingDraft | null) ?? null;
          setBookingDraft(nextDraft);
          setSelectedComboIndex(0);
          if (typeof nextDraft?.guest_name === "string" && nextDraft.guest_name.trim()) {
            setConfirmGuestName(nextDraft.guest_name);
          }
          if (typeof nextDraft?.guest_email === "string" && nextDraft.guest_email.trim()) {
            setConfirmGuestEmail(nextDraft.guest_email);
          }
        },
        onItinerary: (itin) => {
          setItinerary(itin);
        },
        onToken: (chunk) => {
          streamedText += chunk;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId ? { ...m, content: streamedText } : m
            )
          );
        },
        onDone: (finalSnap) => {
          setThreadId(finalSnap.thread_id);
          const resolvedTok = finalSnap.thread_token || activeThreadToken;
          if (resolvedTok) {
            setThreadToken(resolvedTok);
            writeStoredThread(finalSnap.thread_id, resolvedTok);
          }
          setActivePhase(finalSnap.phase);
          setSelectedStay(finalSnap.selected_stay);
          setBookingDraft(finalSnap.booking_draft);
          setItinerary(finalSnap.itinerary);
          setEmailStatus(finalSnap.email_status);

          const finalStays =
            finalSnap.phase === "discover" &&
            finalSnap.show_stay_cards !== false &&
            finalSnap.candidate_stays.length > 0
              ? mapBackendStaysToCards(finalSnap.candidate_stays)
              : undefined;

          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId
                ? { ...m, content: finalSnap.reply, stays: finalStays }
                : m
            )
          );
        },
      },
      activeThreadToken
    );

    isStreamingRef.current = false;
    setIsStreaming(false);

    if (!snapshot) {
      const recoverableText =
        "The assistant is temporarily busy or the request timed out. Your trip context is preserved — please try sending your message again.";
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsgId ? { ...m, content: recoverableText } : m
        )
      );
      if (options?.speakReply) {
        setVoicePhase("idle");
      }
      return;
    }

    if (options?.speakReply) {
      await speakResponse(snapshot.reply);
    }
    return snapshot;
  };

  useEffect(() => {
    runAgentTurnRef.current = runAgentTurn;
  });

  const handleSendMessage = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const text = inputValue.trim();
    if (
      !requireAuth({
        type: "open_concierge",
        returnTo: safeReturnTo,
        mode: "chat",
        ...(text ? { prompt: text } : {}),
      })
    ) {
      return;
    }
    if (!text) return;
    setInputValue("");
    await runAgentTurn(text);
  };

  const handleSelectStay = async (stay: RecommendedStayCard) => {
    const checkIn =
      typeof bookingDraft?.check_in === "string" ? bookingDraft.check_in : undefined;
    const checkOut =
      typeof bookingDraft?.check_out === "string" ? bookingDraft.check_out : undefined;
    const guests =
      typeof bookingDraft?.guests === "number" ? bookingDraft.guests : undefined;
    await runAgentTurn(`Inspect ${stay.title}`, {
      action: "select_stay",
      stay_slug: stay.slug,
      booking_params:
        checkIn && checkOut
          ? { check_in: checkIn, check_out: checkOut, guests: guests ?? 2 }
          : guests
            ? { guests }
            : undefined,
    });
  };

  const handleConfirmConciergeBooking = async () => {
    if (!selectedStay || !bookingDraft || isStreamingRef.current || isConfirmingBooking) {
      return;
    }
    const cleanName = confirmGuestName.trim();
    const cleanEmail = confirmGuestEmail.trim().toLowerCase();
    if (!cleanName || !isValidEmail(cleanEmail)) {
      setConfirmError("Please enter a valid guest name and email address.");
      return;
    }
    setConfirmError(null);
    setIsConfirmingBooking(true);

    const combos = bookingDraft.available_combinations || [];
    const chosenCombo = combos[selectedComboIndex] || null;
    const roomSelections =
      chosenCombo?.room_selections || bookingDraft.room_selections;

    const snap = await runAgentTurn(`Confirm booking for ${selectedStay.title}`, {
      action: "confirm_booking",
      stay_slug: selectedStay.slug,
      booking_params: {
        check_in: bookingDraft.check_in,
        check_out: bookingDraft.check_out,
        guests: bookingDraft.guests ?? 2,
        guest_name: cleanName,
        guest_email: cleanEmail,
        room_selections: roomSelections,
        idempotency_key: bookingDraft.idempotency_key,
      },
    });
    setIsConfirmingBooking(false);
    if (snap?.booking_draft?.confirmed) {
      setIsReviewingBooking(false);
    }
  };

  const handlePlanItinerary = async () => {
    if (isPlanningItinerary || isStreamingRef.current) return;
    setItineraryError(null);
    setIsPlanningItinerary(true);
    const nights =
      typeof bookingDraft?.nights === "number" && bookingDraft.nights >= 2
        ? Math.min(5, bookingDraft.nights)
        : 3;
    const snap = await runAgentTurn(`Plan a ${nights}-day itinerary for this stay`, {
      days: nights,
    });
    setIsPlanningItinerary(false);
    if (!snap || !snap.itinerary) {
      setItineraryError("Could not generate itinerary. Please try again.");
    }
  };

  const handleApproveItinerary = async () => {
    if (!itinerary || isApprovingItinerary || isStreamingRef.current) return;
    if (itinerary.status === "stale") {
      setItineraryError("Trip details changed. Please regenerate the itinerary before saving.");
      return;
    }
    setItineraryError(null);
    setIsApprovingItinerary(true);
    const idemKey = `approve-${itinerary.trip_id || "trip"}-v${itinerary.version || 1}`;
    const snap = await runAgentTurn("Approve and save this itinerary", {
      action: "approve_itinerary",
      stay_slug: selectedStay?.slug,
      idempotency_key: idemKey,
    });
    setIsApprovingItinerary(false);
    if (!snap || !snap.itinerary) {
      setItineraryError("Could not save itinerary. Please try again.");
    }
  };

  const handleApproveAndSendReport = async () => {
    if (!threadId || !threadToken || !reportEmail.trim() || sendingReport) return;
    setSendingReport(true);
    const res = await sendAgentReport(threadId, reportEmail.trim(), threadToken);
    setSendingReport(false);

    if (res) {
      setActivePhase("email");
      setEmailStatus(res.email_status);
      const statusMsg = res.email_status?.sent
        ? `Travel dossier delivered to ${res.email_status.recipient_email} via email.`
        : `Travel dossier formatted and queued for ${res.email_status?.recipient_email} (${res.email_status?.mode || "queued-fallback"}).`;

      setMessages((prev) => [
        ...prev,
        { id: nextId("assistant"), role: "assistant", content: statusMsg },
      ]);
    }
  };

  const handlePreviewDossier = async () => {
    if (!threadId || !threadToken) return;
    const htmlContent = await fetchDossierPreviewHtml(threadId, threadToken);
    if (!htmlContent) return;
    const blob = new Blob([htmlContent], { type: "text/html" });
    const blobUrl = URL.createObjectURL(blob);
    window.open(blobUrl, "_blank", "noopener,noreferrer");
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
  };

  const handleResetChat = () => {
    cleanupVoiceResources();
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(THREAD_STORAGE_KEY);
    }
    setThreadId(null);
    setThreadToken(null);
    setActivePhase("discover");
    setSelectedStay(null);
    setBookingDraft(null);
    setSelectedComboIndex(0);
    setIsReviewingBooking(false);
    setConfirmError(null);
    setItinerary(null);
    setEmailStatus(null);
    setVoiceError(null);
    setLastTranscript("");
    setMessages(INITIAL_MESSAGES);
  };

  const startVoiceCapture = async () => {
    if (
      !requireAuth({
        type: "open_concierge",
        returnTo: safeReturnTo,
        mode: "voice",
      })
    ) {
      return;
    }
    await getVoiceEngine().handleMicClick();
  };

  const handleOpenVoice = () => {
    if (
      !requireAuth({
        type: "open_concierge",
        returnTo: safeReturnTo,
        mode: "voice",
        ...(inputValue.trim() ? { prompt: inputValue.trim() } : {}),
      })
    ) {
      return;
    }
    setMode("voice");
    setIsMuted(false);
    setVoiceError(null);
    if (getVoiceEngine().getState() === "error") {
      setVoicePhase("idle");
    }
  };

  return (
    <>
      {/* 1. Floating AI Launcher Pill */}
      <button
        type="button"
        onClick={() => {
          if (
            !requireAuth({
              type: "open_concierge",
              returnTo: safeReturnTo,
              mode: "chat",
              ...(inputValue.trim() ? { prompt: inputValue.trim() } : {}),
            })
          ) {
            return;
          }
          setIsOpen(true);
        }}
        className={`fixed bottom-4 z-50 inline-flex items-center gap-2 rounded-full border border-[#1C1917]/15 bg-[#1C1917] px-3.5 py-2.5 text-xs font-semibold text-[#FAF8F5] shadow-[0_16px_36px_-8px_rgba(28,25,23,0.45)] transition-transform duration-200 hover:scale-[1.03] active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E84C3D] focus-visible:ring-offset-2 sm:bottom-6 sm:gap-2.5 sm:px-5 sm:py-3 sm:text-sm ${
          isStayDetailRoute ? "right-4 sm:right-6 lg:left-6 lg:right-auto" : "right-4 sm:right-6"
        }`}
        aria-label="Open Tabi AI Concierge"
      >
        <span className="relative flex h-2.5 w-2.5">
          {!prefersReducedMotion && (
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#E84C3D] opacity-75" />
          )}
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#E84C3D]" />
        </span>
        <span className="font-[family-name:var(--font-display)] tracking-tight">
          Tabi AI Concierge
        </span>
        <span className="flex items-center gap-1 text-[#E84C3D]">
          <Mic className="h-3.5 w-3.5" aria-hidden="true" />
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      </button>

      {/* 2. Slide-over Drawer (Desktop) / Bottom Sheet (Mobile) */}
      <AnimatePresence>
        {isOpen && (
          <div className="fixed inset-0 z-50 flex items-end justify-end sm:items-stretch">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: prefersReducedMotion ? 0.1 : 0.25 }}
              onClick={() => setIsOpen(false)}
              className="fixed inset-0 bg-[#1C1917]/40 backdrop-blur-[2px]"
              aria-hidden="true"
            />

            <motion.aside
              role="dialog"
              aria-modal="true"
              aria-label="Tabi AI Concierge"
              initial={
                prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 24 }
              }
              animate={{ opacity: 1, y: 0 }}
              exit={
                prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 24 }
              }
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="relative z-10 flex h-[88vh] w-full flex-col overflow-hidden rounded-t-3xl border-t border-[#E5E0D8] bg-[#FAF8F5] text-[#1C1917] shadow-2xl sm:h-full sm:max-w-[440px] sm:rounded-none sm:border-l sm:border-t-0"
            >
              {/* Header */}
              <div className="border-b border-[#E5E0D8] bg-white px-5 py-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#E84C3D]/10 text-[#E84C3D]">
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="font-[family-name:var(--font-display)] text-base font-bold text-[#1C1917]">
                          Tabi Concierge
                        </h2>
                        <span className="rounded-full bg-[#10B981]/12 px-2 py-0.5 font-[family-name:var(--font-mono)] text-[9px] font-semibold uppercase tracking-wider text-[#059669]">
                          LIVE AGENT
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleResetChat}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#6B7280] transition-colors hover:bg-[#F3EFE8] hover:text-[#1C1917] cursor-pointer"
                      aria-label="Start new conversation"
                      title="New Chat"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsOpen(false)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#6B7280] transition-colors hover:bg-[#F3EFE8] hover:text-[#1C1917] cursor-pointer"
                      aria-label="Close Tabi AI Concierge"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Mode Toggle Pills */}
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMode("chat")}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      mode === "chat"
                        ? "bg-[#1C1917] text-white"
                        : "bg-[#F3EFE8] text-[#4B5563] hover:text-[#1C1917]"
                    }`}
                  >
                    Chat
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenVoice}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      mode === "voice"
                        ? "bg-[#E84C3D] text-white"
                        : "bg-[#F3EFE8] text-[#4B5563] hover:text-[#1C1917]"
                    }`}
                  >
                    <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                    Voice Mode
                  </button>
                </div>
              </div>

              {/* 4-Step Autonomous Flow Phase Stepper */}
              {!isAuthenticated ? (
                <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#E84C3D]/10 text-[#E84C3D]">
                    <Lock className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h3 className="mt-4 font-[family-name:var(--font-display)] text-base font-bold text-[#1C1917]">
                    Sign in to use Tabi AI Concierge
                  </h3>
                  <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-[#6B7280]">
                    Chat, Voice Mode, and personalized trip planning require an active Tabi account.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      openAuthModal("login", safeReturnTo);
                    }}
                    className="mt-5 inline-flex h-10 items-center justify-center rounded-full bg-[#E84C3D] px-5 text-xs font-bold uppercase tracking-[0.06em] text-white shadow-xs transition-colors hover:bg-[#D63D2E] cursor-pointer"
                  >
                    Sign In to Continue
                  </button>
                </div>
              ) : (
                <>
              <div className="border-b border-[#E5E0D8] bg-[#FAF8F5] px-3 py-2.5 sm:px-4">
                <div className="flex items-center justify-between gap-0.5 sm:gap-1">
                  {PHASES.map((phase, idx) => {
                    const isActive = activePhase === phase.id;
                    return (
                      <div key={phase.id} className="flex items-center gap-0.5 sm:gap-1">
                        <span
                          className={`whitespace-nowrap rounded-full px-1.5 py-1 text-[9.5px] font-semibold transition-colors sm:px-2.5 sm:text-[10px] ${
                            isActive
                              ? "bg-[#E84C3D] text-white"
                              : "text-[#6B7280]"
                          }`}
                        >
                          {phase.step}. {phase.label}
                        </span>
                        {idx < PHASES.length - 1 && (
                          <span className="text-[9px] text-[#9CA3AF] sm:text-[10px]" aria-hidden="true">
                            →
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Main Body: Chat Feed OR Voice Mode */}
              {mode === "voice" ? (
                <div className="flex flex-1 flex-col items-center justify-between px-6 py-10 text-center">
                  <div className="space-y-1">
                    <p className="font-[family-name:var(--font-mono)] text-[11px] font-semibold uppercase tracking-[0.14em] text-[#E84C3D]">
                      MULTIMODAL VOICE
                    </p>
                    <p className="text-sm font-medium text-[#4B5563]">
                      {isMuted
                        ? "Audio muted"
                        : voiceState === "requesting_permission"
                          ? "Requesting microphone access..."
                          : voiceState === "listening"
                            ? `Listening... ${Math.floor(recordingSeconds / 60)}:${String(recordingSeconds % 60).padStart(2, "0")} · Tap mic to stop`
                            : voiceState === "transcribing"
                              ? "Transcribing your voice..."
                              : voiceState === "thinking"
                                ? "Thinking with Tabi..."
                                : voiceState === "speaking"
                                  ? "Speaking response..."
                                  : voiceState === "error"
                                    ? "Tap mic to try again"
                                    : "Tap mic to speak your travel request"}
                    </p>
                    {voiceError && (
                      <p
                        role="alert"
                        className="mx-auto mt-2 max-w-xs rounded-xl bg-[#E84C3D]/10 px-3 py-2 text-xs font-medium text-[#E84C3D]"
                      >
                        {voiceError}
                      </p>
                    )}
                    {pendingVoiceTranscript !== null ? (
                      <div className="mx-auto mt-3 w-full max-w-xs rounded-2xl border border-[#E5E0D8] bg-white p-3 text-left shadow-xs">
                        <label
                          htmlFor="voice-transcript-preview"
                          className="block font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]"
                        >
                          Review or edit transcription
                        </label>
                        <textarea
                          id="voice-transcript-preview"
                          aria-label="Edit voice transcription"
                          rows={2}
                          value={pendingVoiceTranscript}
                          onChange={(e) => setPendingVoiceTranscript(e.target.value)}
                          className="mt-1.5 w-full resize-none rounded-xl border border-[#E5E0D8] bg-[#FAF8F5] px-2.5 py-1.5 text-xs text-[#1C1917] focus:border-[#E84C3D] focus:outline-none"
                        />
                        <div className="mt-2 flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={isSubmittingVoice}
                            onClick={() => setPendingVoiceTranscript(null)}
                            className="rounded-full border border-[#E5E0D8] px-3 py-1 text-[11px] font-medium text-[#6B7280] hover:border-[#1C1917] hover:text-[#1C1917] cursor-pointer"
                          >
                            Discard
                          </button>
                          <button
                            type="button"
                            disabled={isSubmittingVoice || isStreaming || !pendingVoiceTranscript.trim()}
                            onClick={async () => {
                              const cleaned = pendingVoiceTranscript.trim();
                              if (!cleaned || isSubmittingVoice || isStreaming) return;
                              setIsSubmittingVoice(true);
                              setPendingVoiceTranscript(null);
                              setVoicePhase("thinking");
                              try {
                                await runAgentTurnRef.current?.(cleaned, { speakReply: true });
                              } finally {
                                setIsSubmittingVoice(false);
                              }
                            }}
                            className="rounded-full bg-[#E84C3D] px-3.5 py-1 text-[11px] font-semibold text-white hover:bg-[#d63e30] disabled:opacity-50 cursor-pointer"
                          >
                            Send
                          </button>
                        </div>
                      </div>
                    ) : (
                      lastTranscript && (
                        <p className="mx-auto mt-2 max-w-xs rounded-xl bg-white px-3 py-2 text-xs text-[#1C1917] ring-1 ring-[#E5E0D8]">
                          &ldquo;{lastTranscript}&rdquo;
                        </p>
                      )
                    )}
                  </div>

                  {/* Breathing Coral Orb */}
                  <div className="relative flex items-center justify-center">
                    {!prefersReducedMotion &&
                      (voiceState === "listening" || voiceState === "speaking") && (
                        <>
                          <motion.span
                            animate={{ scale: [1, 1.45, 1], opacity: [0.35, 0, 0.35] }}
                            transition={{ duration: 2.0, repeat: Infinity, ease: "easeInOut" }}
                            className="absolute h-36 w-36 rounded-full bg-[#E84C3D]"
                          />
                          <motion.span
                            animate={{ scale: [1, 1.25, 1], opacity: [0.45, 0.1, 0.45] }}
                            transition={{
                              duration: 1.6,
                              repeat: Infinity,
                              delay: 0.2,
                              ease: "easeInOut",
                            }}
                            className="absolute h-28 w-28 rounded-full bg-[#E84C3D]"
                          />
                        </>
                      )}
                    <button
                      type="button"
                      disabled={
                        voiceState === "requesting_permission" ||
                        voiceState === "transcribing" ||
                        voiceState === "thinking" ||
                        voiceState === "speaking" ||
                        isStreaming
                      }
                      onClick={startVoiceCapture}
                      className="relative flex h-24 w-24 items-center justify-center rounded-full bg-[#E84C3D] text-white shadow-[0_18px_40px_-8px_rgba(232,76,61,0.55)] transition-transform hover:scale-105 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                      aria-label="Record or send voice turn"
                    >
                      {voiceState === "speaking" ? (
                        <Volume2 className="h-8 w-8" aria-hidden="true" />
                      ) : (
                        <Mic className="h-8 w-8" aria-hidden="true" />
                      )}
                    </button>
                  </div>

                  {/* Sound-Wave Bars */}
                  <div className="flex h-8 items-center gap-1.5" aria-hidden="true">
                    {[14, 26, 20, 32, 18, 28, 14].map((height, i) => (
                      <motion.span
                        key={i}
                        animate={
                          !prefersReducedMotion &&
                          (voiceState === "listening" || voiceState === "speaking")
                            ? { height: [8, height, 10] }
                            : { height: 6 }
                        }
                        transition={{
                          duration: 0.75,
                          repeat: Infinity,
                          delay: i * 0.09,
                          ease: "easeInOut",
                        }}
                        className="w-1 rounded-full bg-[#E84C3D]"
                      />
                    ))}
                  </div>

                  {/* Voice Controls */}
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setIsMuted((prev) => !prev);
                        if (typeof window !== "undefined" && "speechSynthesis" in window) {
                          window.speechSynthesis.cancel();
                        }
                      }}
                      className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                        isMuted
                          ? "border-[#1C1917] bg-[#1C1917] text-white"
                          : "border-[#E5E0D8] bg-white text-[#1C1917] hover:border-[#1C1917]"
                      }`}
                    >
                      {isMuted ? (
                        <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {isMuted ? "Unmute" : "Mute"}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        cleanupVoiceResources();
                        setMode("chat");
                      }}
                      className="inline-flex items-center gap-2 rounded-full bg-[#E84C3D] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#D63D2E] cursor-pointer"
                    >
                      <PhoneOff className="h-3.5 w-3.5" aria-hidden="true" />
                      Back to Chat
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex-1 space-y-4 overflow-y-auto px-4 py-5">
                  {messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${
                        msg.role === "user" ? "items-end" : "items-start"
                      }`}
                    >
                      <div
                        className={`max-w-[90%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                          msg.role === "user"
                            ? "bg-[#1C1917] text-[#FAF8F5]"
                            : "border border-[#E5E0D8] bg-white text-[#1C1917] shadow-xs"
                        }`}
                      >
                        {msg.content || (isStreaming ? "Thinking..." : "")}
                      </div>

                      {/* Embedded Stay Cards */}
                      {msg.stays && msg.stays.length > 0 && (
                        <div className="mt-2.5 w-full space-y-2.5">
                          {msg.stays.map((stay) => (
                            <div
                              key={stay.id}
                              className="flex items-center gap-3 rounded-2xl border border-[#E5E0D8] bg-white p-2.5 shadow-xs transition-colors hover:border-[#E84C3D]/50"
                            >
                              <div className="relative h-16 w-20 shrink-0 overflow-hidden rounded-xl bg-[#EDE6DC]">
                                <Image
                                  src={stay.heroImage}
                                  alt={stay.title}
                                  fill
                                  sizes="96px"
                                  className="object-cover"
                                />
                              </div>

                              <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-bold text-[#1C1917]">
                                  {stay.title}
                                </p>
                                <p className="truncate text-[11px] text-[#6B7280]">
                                  {stay.location}
                                </p>
                                {(() => {
                                  const p = formatPriceDisplay(
                                    stay.priceInfo,
                                    stay.pricePerNight,
                                    stay.currency || "USD",
                                    stay.priceSource || "demo"
                                  );
                                  return (
                                    <div className="mt-1">
                                      <p className="text-xs font-semibold text-[#E84C3D]">
                                        {p.primary}{" "}
                                        <span className="font-normal text-[#6B7280]">
                                          / night
                                        </span>
                                      </p>
                                      {p.secondary && (
                                        <p className="text-[9.5px] text-[#6B7280]">
                                          {p.secondary}
                                        </p>
                                      )}
                                      {stay.budgetEvaluation?.accommodation_price_info && (
                                        <p className="mt-0.5 text-[9.5px] font-medium text-[#1C1917]">
                                          {formatPriceDisplay(
                                            stay.budgetEvaluation.accommodation_price_info,
                                            stay.budgetEvaluation.accommodation_total ?? 0,
                                            stay.budgetEvaluation.stay_currency || stay.currency || "USD",
                                            stay.priceSource || "demo"
                                          ).primary}{" "}
                                          <span className="text-[#6B7280]">
                                            ({stay.budgetEvaluation.nights ?? 3}n incl. fees)
                                          </span>
                                        </p>
                                      )}
                                    </div>
                                  );
                                })()}
                              </div>

                              <div className="flex shrink-0 flex-col gap-1">
                                <button
                                  type="button"
                                  disabled={isStreaming}
                                  onClick={() => handleSelectStay(stay)}
                                  className="inline-flex items-center justify-center rounded-full bg-[#1C1917] px-2.5 py-1 text-[10px] font-semibold text-white transition-colors hover:bg-[#E84C3D] cursor-pointer"
                                >
                                  Inspect
                                </button>
                                <Link
                                  href={`/stays/${stay.slug}`}
                                  onClick={() => setIsOpen(false)}
                                  className="inline-flex items-center justify-center gap-0.5 rounded-full bg-[#FAF8F5] px-2.5 py-1 text-[10px] font-semibold text-[#1C1917] ring-1 ring-[#E5E0D8] hover:text-[#E84C3D]"
                                >
                                  View
                                  <ArrowUpRight className="h-2.5 w-2.5" aria-hidden="true" />
                                </Link>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}

                  {/* Live Inspect / Room Selection / Booking Review / Plan Action Card */}
                  {selectedStay && activePhase === "inspect" && (
                    <div className="rounded-2xl border border-[#E5E0D8] bg-white p-4 shadow-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-wider text-[#E84C3D]">
                          {bookingDraft?.confirmed ? "BOOKING CONFIRMED" : "INSPECTED STAY"}
                        </span>
                        {bookingDraft?.confirmed && bookingDraft?.booking_id ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#10B981]/12 px-2 py-0.5 font-[family-name:var(--font-mono)] text-[10px] font-semibold text-[#059669]">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            #{String(bookingDraft.booking_id).slice(0, 8).toUpperCase()}
                          </span>
                        ) : bookingDraft?.available === true ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#059669]">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Available
                          </span>
                        ) : bookingDraft?.available === false ? (
                          <span className="text-[11px] font-semibold text-[#DC2626]">
                            Unavailable
                          </span>
                        ) : null}
                      </div>

                      <p className="mt-1 text-xs font-bold text-[#1C1917]">
                        {selectedStay.title}
                      </p>

                      {bookingDraft?.check_in && bookingDraft?.check_out && (
                        <p className="mt-0.5 text-[11px] text-[#6B7280]">
                          {String(bookingDraft.check_in)} → {String(bookingDraft.check_out)}
                          {typeof bookingDraft.guests === "number" &&
                            ` · ${bookingDraft.guests} ${bookingDraft.guests === 1 ? "guest" : "guests"}`}
                          {typeof bookingDraft.nights === "number" &&
                            ` · ${bookingDraft.nights} nights`}
                        </p>
                      )}

                      {/* Room Combinations from Backend */}
                      {!bookingDraft?.confirmed &&
                        Array.isArray(bookingDraft?.available_combinations) &&
                        bookingDraft.available_combinations.length > 0 && (
                          <div className="mt-2.5 space-y-1.5">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                              Room Options for Your Group
                            </p>
                            {bookingDraft.available_combinations.map((combo, idx) => {
                              const isSelected = idx === selectedComboIndex;
                              return (
                                <button
                                  key={`${combo.label}-${idx}`}
                                  type="button"
                                  onClick={() => {
                                    setSelectedComboIndex(idx);
                                    setIsReviewingBooking(false);
                                  }}
                                  className={`flex w-full items-center justify-between rounded-xl border px-2.5 py-2 text-left text-[11px] transition-colors cursor-pointer ${
                                    isSelected
                                      ? "border-[#E84C3D] bg-[#FAF8F5]"
                                      : "border-[#E5E0D8] bg-white hover:border-[#1C1917]/40"
                                  }`}
                                >
                                  <div>
                                    <p className="font-semibold text-[#1C1917]">
                                      {combo.label}
                                    </p>
                                    <p className="text-[10px] text-[#6B7280]">
                                      {combo.total_units} room{combo.total_units === 1 ? "" : "s"} · Cap {combo.total_capacity}
                                    </p>
                                  </div>
                                  <span className="font-bold text-[#1C1917]">
                                    {formatMoney(
                                      combo.total_nightly_rate,
                                      bookingDraft?.currency || "USD"
                                    )}{" "}
                                    {bookingDraft?.currency || "USD"}/nt
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}

                      {/* Backend-Calculated Total Breakdown */}
                      {typeof bookingDraft?.total_price === "number" && (
                        <div className="mt-2.5 rounded-xl bg-[#FAF8F5] px-3 py-2 text-[11px]">
                          <div className="flex justify-between text-[#6B7280]">
                            <span>
                              Cleaning (
                              {bookingDraft.cleaning_fee_source || "demo"}) &amp;
                              service fees
                            </span>
                            <span>
                              {formatMoney(
                                (bookingDraft.cleaning_fee ?? 0) +
                                  (bookingDraft.service_fee ?? 0),
                                bookingDraft.currency || "USD"
                              )}
                            </span>
                          </div>
                          <div className="mt-1 flex justify-between font-bold text-[#1C1917]">
                            <span>
                              Total ({bookingDraft.currency || "USD"})
                            </span>
                            <span className="text-[#E84C3D]">
                              {formatMoney(
                                bookingDraft.total_price,
                                bookingDraft.currency || "USD"
                              )}
                            </span>
                          </div>
                          {bookingDraft.total_price_info?.is_converted && (
                            <div className="mt-0.5 flex justify-between text-[10px] text-[#6B7280]">
                              <span>
                                Estimated (
                                {bookingDraft.total_price_info.display_currency}
                                )
                              </span>
                              <span>
                                {
                                  formatPriceDisplay(
                                    bookingDraft.total_price_info,
                                    bookingDraft.total_price,
                                    bookingDraft.currency || "USD",
                                    bookingDraft.price_source || "demo"
                                  ).primary
                                }
                              </span>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Explicit Booking Review & Confirmation */}
                      {!bookingDraft?.confirmed &&
                        bookingDraft?.available === true &&
                        bookingDraft?.check_in &&
                        bookingDraft?.check_out && (
                          <div className="mt-2.5">
                            {!isReviewingBooking ? (
                              <button
                                type="button"
                                disabled={isStreaming}
                                onClick={() => {
                                  setConfirmError(null);
                                  setIsReviewingBooking(true);
                                }}
                                className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-[#1C1917] bg-[#1C1917] text-xs font-bold text-white transition-colors hover:bg-[#E84C3D] hover:border-[#E84C3D] disabled:opacity-60 cursor-pointer"
                              >
                                Review &amp; Confirm Booking
                              </button>
                            ) : (
                              <div className="space-y-2 rounded-xl border border-[#E84C3D]/40 bg-[#FAF8F5] p-3 text-[11px]">
                                <p className="font-bold text-[#1C1917]">
                                  Confirm Reservation
                                </p>
                                <div className="grid grid-cols-2 gap-2">
                                  <input
                                    type="text"
                                    value={confirmGuestName}
                                    onChange={(e) => setConfirmGuestName(e.target.value)}
                                    placeholder="Full name"
                                    aria-label="Guest full name"
                                    className="h-8 rounded-lg border border-[#E5E0D8] bg-white px-2 text-xs text-[#1C1917]"
                                  />
                                  <input
                                    type="email"
                                    value={confirmGuestEmail}
                                    onChange={(e) => setConfirmGuestEmail(e.target.value)}
                                    placeholder="Email"
                                    aria-label="Guest email"
                                    className="h-8 rounded-lg border border-[#E5E0D8] bg-white px-2 text-xs text-[#1C1917]"
                                  />
                                </div>
                                {confirmError && (
                                  <p className="text-[11px] font-medium text-[#DC2626]">
                                    {confirmError}
                                  </p>
                                )}
                                <div className="flex gap-2">
                                  <button
                                    type="button"
                                    disabled={isStreaming || isConfirmingBooking}
                                    onClick={handleConfirmConciergeBooking}
                                    className="inline-flex h-8 flex-1 items-center justify-center rounded-lg bg-[#E84C3D] text-[11px] font-bold text-white hover:bg-[#D63D2E] disabled:opacity-60 cursor-pointer"
                                  >
                                    {isConfirmingBooking ? "Confirming..." : "Confirm Booking"}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isConfirmingBooking}
                                    onClick={() => setIsReviewingBooking(false)}
                                    className="inline-flex h-8 items-center justify-center rounded-lg border border-[#E5E0D8] bg-white px-2.5 text-[11px] font-semibold text-[#1C1917] cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                      <button
                        type="button"
                        disabled={isStreaming || isPlanningItinerary}
                        onClick={handlePlanItinerary}
                        className="mt-2.5 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-[#E84C3D] text-xs font-bold text-white transition-colors hover:bg-[#D63D2E] disabled:opacity-60 cursor-pointer"
                      >
                        <CalendarCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        {isPlanningItinerary ? "Building Itinerary..." : "Plan Itinerary"}
                      </button>
                      {itineraryError && (
                        <div className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-[#E84C3D]/10 px-3 py-2 text-[11px] text-[#E84C3D]">
                          <span>{itineraryError}</span>
                          <button
                            type="button"
                            onClick={handlePlanItinerary}
                            className="font-bold underline cursor-pointer"
                          >
                            Retry
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Live Itinerary + Optional Email Report */}
                  {itinerary && itinerary.days && itinerary.days.length > 0 && (
                    <div
                      ref={itineraryCardRef}
                      className="rounded-2xl border border-[#E5E0D8] bg-white p-4 shadow-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-wider text-[#E84C3D]">
                            {itinerary.days.length}-DAY ITINERARY
                          </span>
                          {(() => {
                            const st = itinerary.status || "draft";
                            if (st === "approved" && !itinerary.needs_reapproval) {
                              return (
                                <span className="rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-semibold text-[#059669]">
                                  Saved
                                </span>
                              );
                            }
                            if (st === "stale") {
                              return (
                                <span className="rounded-full bg-[#FEF2F2] px-2 py-0.5 text-[10px] font-semibold text-[#DC2626]">
                                  Outdated
                                </span>
                              );
                            }
                            if (itinerary.needs_reapproval) {
                              return (
                                <span className="rounded-full bg-[#FFFBEB] px-2 py-0.5 text-[10px] font-semibold text-[#B45309]">
                                  Needs Re-approval
                                </span>
                              );
                            }
                            if (st === "modified") {
                              return (
                                <span className="rounded-full bg-[#FFFBEB] px-2 py-0.5 text-[10px] font-semibold text-[#B45309]">
                                  Modified Draft
                                </span>
                              );
                            }
                            return (
                              <span className="rounded-full bg-[#FAF8F5] px-2 py-0.5 text-[10px] font-semibold text-[#6B7280] border border-[#E5E0D8]">
                                Draft
                              </span>
                            );
                          })()}
                        </div>
                        {(() => {
                          const itinPrice = formatPriceDisplay(
                            itinerary.total_price_info,
                            itinerary.estimated_budget ?? 0,
                            itinerary.currency || "USD",
                            itinerary.local_spend_price_source || "indicative"
                          );
                          return (
                            <div className="text-right">
                              <span className="text-xs font-bold text-[#1C1917]">
                                {itinPrice.primary}
                              </span>
                              {itinPrice.secondary && (
                                <p className="text-[9.5px] text-[#6B7280]">
                                  {itinPrice.secondary}
                                </p>
                              )}
                            </div>
                          );
                        })()}
                      </div>

                      {(itinerary.accommodation_price_info || itinerary.local_spend_price_info) && (
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-[#FAF8F5] px-2.5 py-1.5 text-[10px] text-[#6B7280]">
                          {itinerary.accommodation_price_info && (
                            <span>
                              Stay (incl. fees):{" "}
                              <strong className="text-[#1C1917]">
                                {formatPriceDisplay(
                                  itinerary.accommodation_price_info,
                                  itinerary.accommodation_cost ?? 0,
                                  itinerary.accommodation_currency || itinerary.currency || "USD",
                                  itinerary.accommodation_price_source || "demo"
                                ).primary}
                              </strong>
                            </span>
                          )}
                          {itinerary.local_spend_price_info && (
                            <span>
                              Local Spend (indicative):{" "}
                              <strong className="text-[#1C1917]">
                                {formatPriceDisplay(
                                  itinerary.local_spend_price_info,
                                  itinerary.local_spend_estimate ?? 0,
                                  itinerary.local_spend_currency || itinerary.currency || "USD",
                                  itinerary.local_spend_price_source || "indicative"
                                ).primary}
                              </strong>
                            </span>
                          )}
                        </div>
                      )}

                      <div className="mt-2.5 max-h-[360px] space-y-2 overflow-y-auto pr-1">
                        {itinerary.days.map((d) => (
                          <div
                            key={d.day}
                            className="rounded-xl bg-[#FAF8F5] px-3 py-2 text-[11px]"
                          >
                            <p className="font-bold text-[#1C1917]">
                              Day {d.day}: {d.title}
                            </p>
                            <p className="mt-0.5 line-clamp-1 text-[#6B7280]">
                              {d.afternoon}
                            </p>
                          </div>
                        ))}
                      </div>

                      {/* Explicit Approval & Save (separate from Email Dossier) */}
                      {(itinerary.status !== "approved" || itinerary.needs_reapproval) && (
                        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#E5E0D8] pt-3">
                          {itinerary.status === "stale" ? (
                            <button
                              type="button"
                              disabled={isPlanningItinerary}
                              onClick={handlePlanItinerary}
                              className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-[#1C1917] px-3 text-[11px] font-bold text-white transition-colors hover:bg-[#332E2A] disabled:opacity-50 cursor-pointer"
                            >
                              {isPlanningItinerary ? "Regenerating..." : "Regenerate Outdated Itinerary"}
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isApprovingItinerary}
                              onClick={handleApproveItinerary}
                              className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-[#1C1917] px-3 text-[11px] font-bold text-white transition-colors hover:bg-[#332E2A] disabled:opacity-50 cursor-pointer"
                            >
                              {isApprovingItinerary ? "Saving..." : "Approve & Save Itinerary"}
                            </button>
                          )}
                        </div>
                      )}

                      {/* Optional Email Final Report */}
                      <div className="mt-3 space-y-2 border-t border-[#E5E0D8] pt-3">
                        {showEmailInput || activePhase === "email" || emailStatus ? (
                          <div className="flex gap-2">
                            <label htmlFor="concierge-report-email" className="sr-only">
                              Recipient email for final report
                            </label>
                            <input
                              id="concierge-report-email"
                              type="email"
                              value={reportEmail}
                              onChange={(e) => setReportEmail(e.target.value)}
                              placeholder="you@example.com"
                              className="h-9 flex-1 rounded-xl border border-[#E5E0D8] bg-[#FAF8F5] px-3 text-xs text-[#1C1917] focus:border-[#E84C3D] focus:outline-none"
                            />
                            <button
                              type="button"
                              disabled={sendingReport || !threadId}
                              onClick={handleApproveAndSendReport}
                              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#E84C3D] px-3 text-[11px] font-bold text-white transition-colors hover:bg-[#D63D2E] disabled:opacity-50 cursor-pointer"
                            >
                              <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                              {sendingReport ? "Sending..." : "Email Report"}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setShowEmailInput(true)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E0D8] bg-[#FAF8F5] px-3 py-1.5 text-[11px] font-semibold text-[#1C1917] transition-colors hover:border-[#E84C3D] hover:text-[#E84C3D] cursor-pointer"
                          >
                            <Mail className="h-3 w-3" aria-hidden="true" />
                            Email Dossier (Optional)
                          </button>
                        )}

                        {threadId && threadToken && (
                          <button
                            type="button"
                            onClick={handlePreviewDossier}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1C1917] hover:text-[#E84C3D] cursor-pointer"
                          >
                            Preview HTML Dossier
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </button>
                        )}

                        {emailStatus && (
                          <p className="text-[11px] text-[#059669]">
                            {emailStatus.sent
                              ? `Delivered to ${emailStatus.recipient_email}`
                              : `Queued (${emailStatus.mode}) for ${emailStatus.recipient_email}`}
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  <div ref={messagesEndRef} />
                </div>
              )}

              {/* Bottom Composer Bar */}
              <form
                onSubmit={handleSendMessage}
                className="border-t border-[#E5E0D8] bg-white p-3.5"
              >
                <div className="flex items-center gap-2 rounded-2xl border border-[#E5E0D8] bg-[#FAF8F5] px-3 py-1.5 focus-within:border-[#E84C3D]">
                  <label htmlFor="concierge-input" className="sr-only">
                    Ask Tabi to plan your trip
                  </label>
                  <input
                    id="concierge-input"
                    type="text"
                    value={inputValue}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      if (
                        !requireAuth({
                          type: "open_concierge",
                          returnTo: safeReturnTo,
                          mode: "chat",
                          ...(nextVal.trim() ? { prompt: nextVal.trim() } : {}),
                        })
                      ) {
                        return;
                      }
                      setInputValue(nextVal);
                    }}
                    placeholder="Ask Tabi to plan your trip..."
                    disabled={isStreaming}
                    className="flex-1 bg-transparent py-1.5 text-sm text-[#1C1917] placeholder-[#9CA3AF] focus:outline-none disabled:opacity-60"
                  />

                  <button
                    type="button"
                    onClick={handleOpenVoice}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#6B7280] transition-colors hover:bg-[#EDE6DC] hover:text-[#E84C3D] cursor-pointer"
                    aria-label="Switch to Voice Mode"
                  >
                    <Mic className="h-4 w-4" aria-hidden="true" />
                  </button>

                  <button
                    type="submit"
                    disabled={isStreaming}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#E84C3D] text-white transition-transform hover:scale-105 active:scale-95 disabled:opacity-50 cursor-pointer"
                    aria-label="Send message"
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </form>
                </>
              )}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}

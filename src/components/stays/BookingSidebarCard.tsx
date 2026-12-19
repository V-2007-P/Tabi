"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  BedDouble,
  CalendarCheck,
  CheckCircle2,
  Minus,
  Plus,
  RefreshCw,
  Star,
  Users,
} from "lucide-react";
import type { StayListing } from "@/data/stays";
import { useAuth } from "@/context/AuthContext";
import {
  clearBookingDraft,
  readBookingDraft,
  saveBookingDraft,
  type BookingDraft,
} from "@/lib/bookingDraft";
import {
  formatMoney,
  formatPriceDisplay,
} from "@/lib/dashboardStore";
import {
  checkStayAvailability,
  createBooking,
  previewStayPrice,
  type AvailabilityResult,
  type BackendBookingRoomOut,
  type PriceInfo,
  type PricePreviewResponse,
  type PriceSource,
  type RoomTypeAvailability,
} from "@/lib/tabiApi";
import {
  autoAllocateGuests,
  buildBookingIntentSignature,
  buildRoomSelectionsPayload,
  canIncrementRoomUnit,
  computeMaxBookableGuests,
  computeSelectionCapacity,
  generateIdempotencyKey,
  generateRecoverySecret,
  hasConfirmedBackendBooking,
  isValidEmail,
  updateRoomUnitSelection,
  validateGuestAllocations,
} from "@/lib/roomBookingUtils";

const BOOKING_STORAGE_KEY = "tabi_confirmed_booking_v1";

export interface ConfirmedBookingRoomSummary {
  roomTypeId: string;
  name: string;
  unitsBooked: number;
  guestsAllocated: number;
  nightlyRate: number;
}

export interface ConfirmedBooking {
  bookingId: string;
  stayId: string;
  staySlug: string;
  stayTitle: string;
  location: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  guests: number;
  cleaningFee?: number;
  cleaningFeeSource?: PriceSource;
  serviceFee?: number;
  totalPrice: number;
  currency?: string;
  priceSource?: PriceSource;
  totalPriceInfo?: PriceInfo | null;
  rooms?: ConfirmedBookingRoomSummary[];
  accessToken?: string;
  reservedAt: string;
}

const listeners = new Set<() => void>();
let cachedRaw: string | null = null;
let cachedBooking: ConfirmedBooking | null = null;

function subscribeBooking(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === BOOKING_STORAGE_KEY) {
      cachedRaw = null;
      listener();
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
  }
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", onStorage);
    }
  };
}

function getBookingSnapshot(): ConfirmedBooking | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(BOOKING_STORAGE_KEY);
    if (raw === cachedRaw) return cachedBooking;
    cachedRaw = raw;
    if (!raw) {
      cachedBooking = null;
      return null;
    }
    const parsed = JSON.parse(raw) as ConfirmedBooking;
    if (parsed && typeof parsed.stayId === "string" && typeof parsed.bookingId === "string") {
      cachedBooking = parsed;
      return parsed;
    }
    cachedBooking = null;
    return null;
  } catch {
    return null;
  }
}

function getServerBookingSnapshot(): ConfirmedBooking | null {
  return null;
}

function writeBooking(booking: ConfirmedBooking | null) {
  if (typeof window === "undefined") return;
  try {
    if (!booking) {
      cachedRaw = null;
      cachedBooking = null;
      window.localStorage.removeItem(BOOKING_STORAGE_KEY);
    } else {
      const serialized = JSON.stringify(booking);
      cachedRaw = serialized;
      cachedBooking = booking;
      window.localStorage.setItem(BOOKING_STORAGE_KEY, serialized);
    }
    listeners.forEach((l) => l());
    window.dispatchEvent(new Event("tabi:booking-updated"));
  } catch {
    // Ignore storage errors cleanly
  }
}

function addDaysISO(baseISO: string, days: number): string {
  const [y, m, d] = baseISO.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

function diffNights(startISO: string, endISO: string): number {
  const start = Date.parse(startISO);
  const end = Date.parse(endISO);
  if (Number.isNaN(start) || Number.isNaN(end)) return 0;
  return Math.round((end - start) / (1000 * 60 * 60 * 24));
}

function formatShortDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

interface BookingSidebarCardProps {
  stay: StayListing;
}

export function BookingSidebarCard({ stay }: BookingSidebarCardProps) {
  const {
    user,
    isAuthenticated,
    isAuthLoading,
    requireAuth,
    refreshSession,
    handleSessionExpired,
    pendingPostAuthAction,
    consumePendingAction,
  } = useAuth();
  const todayISO = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const [checkIn, setCheckIn] = useState<string>(() => addDaysISO(todayISO, 7));
  const [checkOut, setCheckOut] = useState<string>(() => addDaysISO(todayISO, 10));
  const [guests, setGuests] = useState<number>(Math.min(2, stay.maxGuests));
  const [guestName, setGuestName] = useState(() => user?.fullName || "Tabi Guest");
  const [guestEmail, setGuestEmail] = useState(() => user?.email || "guest@tabi.travel");

  const [liveAvailability, setLiveAvailability] =
    useState<AvailabilityResult | null>(null);
  const [checkedDateKey, setCheckedDateKey] = useState<string>("");
  const currentDateKey = `${stay.slug}:${checkIn}:${checkOut}`;

  const [unitsByRoomId, setUnitsByRoomId] = useState<Record<string, number>>({});
  const [allocationsByRoomId, setAllocationsByRoomId] = useState<Record<string, number>>({});

  const [isReviewing, setIsReviewing] = useState(false);
  const [checkingSession, setCheckingSession] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [restoredNotice, setRestoredNotice] = useState<string | null>(null);
  const [canRetryNetwork, setCanRetryNetwork] = useState(false);

  // Pending restored draft waiting for fresh availability before applying room selections
  const pendingRestoredDraftRef = useRef<{
    checkIn: string;
    checkOut: string;
    guests: number;
    unitsByRoomId?: Record<string, number>;
    allocationsByRoomId?: Record<string, number>;
  } | null>(null);

  // Stable idempotency key + in-memory recovery secret tied to current booking intent
  const intentSigRef = useRef<string>("");
  const idempotencyKeyRef = useRef<string>(generateIdempotencyKey("web"));
  const recoverySecretRef = useRef<string>(generateRecoverySecret());

  const buildBookingDraft = useCallback(
    (overrides?: {
      checkIn?: string;
      checkOut?: string;
      guests?: number;
      unitsByRoomId?: Record<string, number>;
      allocationsByRoomId?: Record<string, number>;
    }): BookingDraft => {
      const nextCheckIn = overrides?.checkIn ?? checkIn;
      const nextCheckOut = overrides?.checkOut ?? checkOut;
      const nextGuests = overrides?.guests ?? guests;
      const nextUnits = overrides?.unitsByRoomId ?? unitsByRoomId;
      const nextAllocs = overrides?.allocationsByRoomId ?? allocationsByRoomId;
      return {
        staySlug: stay.slug,
        checkIn: nextCheckIn,
        checkOut: nextCheckOut,
        guests: nextGuests,
        ...(Object.keys(nextUnits).length > 0 ? { unitsByRoomId: nextUnits } : {}),
        ...(Object.keys(nextAllocs).length > 0
          ? { allocationsByRoomId: nextAllocs }
          : {}),
      };
    },
    [stay.slug, checkIn, checkOut, guests, unitsByRoomId, allocationsByRoomId]
  );

  const buildResumeBookingIntent = useCallback(
    (overrides?: {
      checkIn?: string;
      checkOut?: string;
      guests?: number;
      unitsByRoomId?: Record<string, number>;
      allocationsByRoomId?: Record<string, number>;
    }) => {
      return {
        type: "resume_booking" as const,
        returnTo: `/stays/${stay.slug}`,
        ...buildBookingDraft(overrides),
      };
    },
    [stay.slug, buildBookingDraft]
  );

  // Step 1 of booking restoration: consume resume_booking once after login (or read active session draft fallback) and restore dates/guests
  const restoredInitialDraftRef = useRef(false);
  useEffect(() => {
    if (!isAuthenticated || isAuthLoading) return;

    if (
      pendingPostAuthAction?.type === "resume_booking" &&
      pendingPostAuthAction.staySlug === stay.slug
    ) {
      const action = consumePendingAction("resume_booking");
      if (!action) return;
      restoredInitialDraftRef.current = true;
      pendingRestoredDraftRef.current = {
        checkIn: action.checkIn,
        checkOut: action.checkOut,
        guests: action.guests,
        unitsByRoomId: action.unitsByRoomId,
        allocationsByRoomId: action.allocationsByRoomId,
      };

      queueMicrotask(() => {
        setSubmitError(null);
        setRestoredNotice(null);
        setIsReviewing(false);
        setCheckedDateKey("");
        setCheckIn(action.checkIn);
        setCheckOut(action.checkOut);
        setGuests(action.guests);
      });
      return;
    }

    if (!restoredInitialDraftRef.current && !pendingPostAuthAction) {
      restoredInitialDraftRef.current = true;
      const storedDraft = readBookingDraft(stay.slug);
      if (storedDraft) {
        pendingRestoredDraftRef.current = {
          checkIn: storedDraft.checkIn,
          checkOut: storedDraft.checkOut,
          guests: storedDraft.guests,
          unitsByRoomId: storedDraft.unitsByRoomId,
          allocationsByRoomId: storedDraft.allocationsByRoomId,
        };
        queueMicrotask(() => {
          setSubmitError(null);
          setRestoredNotice(null);
          setIsReviewing(false);
          setCheckedDateKey("");
          setCheckIn(storedDraft.checkIn);
          setCheckOut(storedDraft.checkOut);
          setGuests(storedDraft.guests);
        });
      }
    }
  }, [
    isAuthenticated,
    isAuthLoading,
    pendingPostAuthAction,
    consumePendingAction,
    stay.slug,
  ]);

  const confirmedBooking = useSyncExternalStore(
    subscribeBooking,
    getBookingSnapshot,
    getServerBookingSnapshot
  );

  const isReservedForThisStay = confirmedBooking?.stayId === stay.id;
  const nights = diffNights(checkIn, checkOut);
  const loadingAvailability = nights > 0 && checkedDateKey !== currentDateKey;

  const applyDefaultRoomSelection = useCallback(
    (roomTypes: RoomTypeAvailability[], currentUnits: Record<string, number>, guestCount: number) => {
      if (!roomTypes || roomTypes.length === 0) return;

      // Preserve existing valid selections if still available
      const nextUnits: Record<string, number> = {};
      for (const rt of roomTypes) {
        const prev = currentUnits[rt.room_type_id] ?? 0;
        if (prev > 0 && rt.available_units > 0) {
          nextUnits[rt.room_type_id] = Math.min(prev, rt.available_units);
        }
      }

      // Legacy single entire-property auto-selection when nothing is selected yet
      if (Object.keys(nextUnits).length === 0) {
        const entire = roomTypes.find((r) => r.is_entire_property && r.available_units >= 1);
        if (entire && roomTypes.length === 1) {
          nextUnits[entire.room_type_id] = 1;
        }
      }

      setUnitsByRoomId(nextUnits);
      setAllocationsByRoomId(autoAllocateGuests(roomTypes, nextUnits, guestCount));
    },
    []
  );

  const refreshAvailability = useCallback(async () => {
    if (nights <= 0) return null;
    setCheckedDateKey("");
    const result = await checkStayAvailability(
      stay.slug,
      checkIn,
      checkOut,
      user?.currencyCode
    );
    setCheckedDateKey(`${stay.slug}:${checkIn}:${checkOut}`);
    setLiveAvailability(result);
    if (result?.room_types) {
      setUnitsByRoomId((prev) => {
        const next: Record<string, number> = {};
        for (const rt of result.room_types) {
          const prevQty = prev[rt.room_type_id] ?? 0;
          if (prevQty > 0 && rt.available_units > 0) {
            next[rt.room_type_id] = Math.min(prevQty, rt.available_units);
          }
        }
        if (Object.keys(next).length === 0 && result.room_types.length === 1) {
          const only = result.room_types[0];
          if (only.is_entire_property && only.available_units >= 1) {
            next[only.room_type_id] = 1;
          }
        }
        setAllocationsByRoomId(autoAllocateGuests(result.room_types, next, guests));
        return next;
      });
    }
    return result;
  }, [stay.slug, checkIn, checkOut, nights, guests, user?.currencyCode]);

  // Sync live availability with FastAPI when dates change
  useEffect(() => {
    if (nights <= 0) return;
    let cancelled = false;
    checkStayAvailability(
      stay.slug,
      checkIn,
      checkOut,
      user?.currencyCode
    ).then((result) => {
      if (cancelled) return;
      setCheckedDateKey(`${stay.slug}:${checkIn}:${checkOut}`);
      setLiveAvailability(result);

      const pendingDraft = pendingRestoredDraftRef.current;
      if (
        pendingDraft &&
        pendingDraft.checkIn === checkIn &&
        pendingDraft.checkOut === checkOut
      ) {
        pendingRestoredDraftRef.current = null;
        if (!result?.room_types) {
          setRestoredNotice(
            "Your booking dates and guest count were restored, but live room availability could not be verified. Please refresh before confirming."
          );
          return;
        }

        const requestedUnits = pendingDraft.unitsByRoomId ?? {};
        const requestedAllocs = pendingDraft.allocationsByRoomId ?? {};
        const restoredUnits: Record<string, number> = {};
        const restoredAllocs: Record<string, number> = {};
        let inventoryChanged = !result.available;

        for (const [roomTypeId, reqQty] of Object.entries(requestedUnits)) {
          if (reqQty <= 0) continue;
          const rt = result.room_types.find((r) => r.room_type_id === roomTypeId);
          if (!rt || rt.available_units <= 0) {
            // Never silently substitute an unavailable/deleted room type
            inventoryChanged = true;
            continue;
          }
          if (rt.available_units < reqQty) {
            inventoryChanged = true;
          }
          const safeQty = Math.min(reqQty, rt.available_units);
          restoredUnits[roomTypeId] = safeQty;

          const reqAlloc = requestedAllocs[roomTypeId] ?? safeQty;
          const maxCap = rt.max_guests * safeQty;
          const safeAlloc = Math.max(1, Math.min(maxCap, reqAlloc));
          if (safeAlloc !== reqAlloc) {
            inventoryChanged = true;
          }
          restoredAllocs[roomTypeId] = safeAlloc;
        }

        setUnitsByRoomId(restoredUnits);
        setAllocationsByRoomId(restoredAllocs);
        setRestoredNotice(
          inventoryChanged
            ? "Room availability or capacity changed while you were away. Please review your selections and updated pricing before confirming."
            : "Your booking draft has been restored with fresh availability. Review the total below before confirming."
        );
        return;
      }

      if (result?.room_types) {
        setUnitsByRoomId((prev) => {
          const next: Record<string, number> = {};
          for (const rt of result.room_types) {
            const prevQty = prev[rt.room_type_id] ?? 0;
            if (prevQty > 0 && rt.available_units > 0) {
              next[rt.room_type_id] = Math.min(prevQty, rt.available_units);
            }
          }
          if (Object.keys(next).length === 0 && result.room_types.length === 1) {
            const only = result.room_types[0];
            if (only.is_entire_property && only.available_units >= 1) {
              next[only.room_type_id] = 1;
            }
          }
          setAllocationsByRoomId(autoAllocateGuests(result.room_types, next, guests));
          return next;
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [stay.slug, checkIn, checkOut, nights, guests, user?.currencyCode]);

  const roomTypes = useMemo(
    () => liveAvailability?.room_types ?? [],
    [liveAvailability]
  );
  const maxBookableGuests = useMemo(
    () => computeMaxBookableGuests(roomTypes, stay.maxGuests),
    [roomTypes, stay.maxGuests]
  );

  const selectionSummary = useMemo(
    () => computeSelectionCapacity(roomTypes, unitsByRoomId),
    [roomTypes, unitsByRoomId]
  );

  const guestAllocationCheck = useMemo(() => {
    if (roomTypes.length === 0) {
      return {
        valid: guests >= 1 && guests <= stay.maxGuests,
        totalAllocated: guests,
        totalCapacity: stay.maxGuests,
        error:
          guests > stay.maxGuests
            ? `Maximum capacity for this stay is ${stay.maxGuests} guests.`
            : null,
      };
    }
    return validateGuestAllocations(
      roomTypes,
      unitsByRoomId,
      allocationsByRoomId,
      guests
    );
  }, [roomTypes, unitsByRoomId, allocationsByRoomId, guests, stay.maxGuests]);

  const roomSelectionsPayload = useMemo(
    () => buildRoomSelectionsPayload(roomTypes, unitsByRoomId, allocationsByRoomId),
    [roomTypes, unitsByRoomId, allocationsByRoomId]
  );

  // Refresh idempotency key only when booking intent changes (not on retries)
  useEffect(() => {
    const sig = buildBookingIntentSignature({
      stayId: stay.id,
      checkIn,
      checkOut,
      guests,
      roomSelections: roomSelectionsPayload,
    });
    if (sig !== intentSigRef.current) {
      intentSigRef.current = sig;
      idempotencyKeyRef.current = generateIdempotencyKey("web");
      recoverySecretRef.current = generateRecoverySecret();
    }
  }, [stay.id, checkIn, checkOut, guests, roomSelectionsPayload]);

  const [previewState, setPreviewState] = useState<{
    key: string;
    data: PricePreviewResponse | null;
    error: string | null;
  }>({ key: "", data: null, error: null });

  const hasConflict =
    liveAvailability !== null ? !liveAvailability.available : false;
  const backendReachable = liveAvailability !== null;

  const shouldFetchPreview =
    nights > 0 &&
    backendReachable &&
    !hasConflict &&
    roomSelectionsPayload.length > 0 &&
    guestAllocationCheck.valid;

  const previewKey = shouldFetchPreview
    ? `${stay.slug}:${checkIn}:${checkOut}:${user?.currencyCode || ""}:${JSON.stringify(roomSelectionsPayload)}`
    : "";

  useEffect(() => {
    if (!shouldFetchPreview || !previewKey) {
      return;
    }
    let active = true;
    previewStayPrice(stay.slug, {
      check_in: checkIn,
      check_out: checkOut,
      room_selections: roomSelectionsPayload,
      currency: user?.currencyCode,
    }).then((res) => {
      if (!active) return;
      if (res.ok) {
        setPreviewState({ key: previewKey, data: res.data, error: null });
      } else {
        setPreviewState({
          key: previewKey,
          data: null,
          error: res.error || "Could not load authoritative price preview.",
        });
      }
    });

    return () => {
      active = false;
    };
  }, [
    shouldFetchPreview,
    previewKey,
    stay.slug,
    checkIn,
    checkOut,
    roomSelectionsPayload,
    user?.currencyCode,
  ]);

  const pricePreview =
    shouldFetchPreview && previewState.key === previewKey
      ? previewState.data
      : null;
  const previewError =
    shouldFetchPreview && previewState.key === previewKey
      ? previewState.error
      : null;
  const loadingPreview =
    shouldFetchPreview && previewState.key !== previewKey;

  const isContactValid =
    guestName.trim().length > 0 && isValidEmail(guestEmail);

  const canProceedToReview =
    nights > 0 &&
    backendReachable &&
    !hasConflict &&
    selectionSummary.totalUnits > 0 &&
    guestAllocationCheck.valid &&
    isContactValid &&
    pricePreview !== null &&
    !loadingPreview &&
    !previewError;

  const handleCheckInChange = (nextCheckIn: string) => {
    const nextOut =
      nextCheckIn && checkOut <= nextCheckIn
        ? addDaysISO(nextCheckIn, 3)
        : checkOut;
    if (
      !requireAuth(
        buildResumeBookingIntent({
          checkIn: nextCheckIn,
          checkOut: nextOut,
        })
      )
    ) {
      return;
    }
    setSubmitError(null);
    setRestoredNotice(null);
    setCanRetryNetwork(false);
    setIsReviewing(false);
    setCheckIn(nextCheckIn);
    if (nextOut !== checkOut) {
      setCheckOut(nextOut);
    }
    saveBookingDraft(buildBookingDraft({ checkIn: nextCheckIn, checkOut: nextOut }));
  };

  const handleGuestsChange = (nextGuests: number) => {
    if (!requireAuth(buildResumeBookingIntent({ guests: nextGuests }))) {
      return;
    }
    setSubmitError(null);
    setRestoredNotice(null);
    setCanRetryNetwork(false);
    setIsReviewing(false);
    setGuests(nextGuests);
    const nextAllocs =
      roomTypes.length > 0
        ? autoAllocateGuests(roomTypes, unitsByRoomId, nextGuests)
        : allocationsByRoomId;
    if (roomTypes.length > 0) {
      setAllocationsByRoomId(nextAllocs);
    }
    saveBookingDraft(
      buildBookingDraft({
        guests: nextGuests,
        ...(roomTypes.length > 0 ? { allocationsByRoomId: nextAllocs } : {}),
      })
    );
  };

  const handleRoomUnitDelta = (roomTypeId: string, delta: number) => {
    const current = unitsByRoomId[roomTypeId] ?? 0;
    const nextUnits = updateRoomUnitSelection(
      roomTypes,
      unitsByRoomId,
      roomTypeId,
      current + delta
    );
    const nextAllocs = autoAllocateGuests(roomTypes, nextUnits, guests);
    if (
      !requireAuth(
        buildResumeBookingIntent({
          unitsByRoomId: nextUnits,
          allocationsByRoomId: nextAllocs,
        })
      )
    ) {
      return;
    }
    setSubmitError(null);
    setRestoredNotice(null);
    setCanRetryNetwork(false);
    setIsReviewing(false);
    setUnitsByRoomId(nextUnits);
    setAllocationsByRoomId(nextAllocs);
    saveBookingDraft(
      buildBookingDraft({
        unitsByRoomId: nextUnits,
        allocationsByRoomId: nextAllocs,
      })
    );
  };

  const handleAllocationDelta = (roomTypeId: string, delta: number) => {
    const rt = roomTypes.find((r) => r.room_type_id === roomTypeId);
    const units = unitsByRoomId[roomTypeId] ?? 0;
    if (!rt || units <= 0) return;
    const maxCap = rt.max_guests * units;
    const current = allocationsByRoomId[roomTypeId] ?? 0;
    const nextVal = Math.max(1, Math.min(maxCap, current + delta));
    const nextAllocs = {
      ...allocationsByRoomId,
      [roomTypeId]: nextVal,
    };
    if (
      !requireAuth(
        buildResumeBookingIntent({
          allocationsByRoomId: nextAllocs,
        })
      )
    ) {
      return;
    }
    setSubmitError(null);
    setRestoredNotice(null);
    setIsReviewing(false);
    setAllocationsByRoomId(nextAllocs);
    saveBookingDraft(buildBookingDraft({ allocationsByRoomId: nextAllocs }));
  };

  const handleOpenReview = async () => {
    if (checkingSession || submitting) return;
    if (!requireAuth(buildResumeBookingIntent())) {
      return;
    }
    setSubmitError(null);
    setCanRetryNetwork(false);
    if (!isContactValid) {
      setSubmitError("Please enter a valid guest name and email address.");
      return;
    }
    if (!guestAllocationCheck.valid) {
      setSubmitError(guestAllocationCheck.error || "Please check your room and guest allocation.");
      return;
    }
    if (!canProceedToReview) return;

    setCheckingSession(true);
    const activeUser = await refreshSession();
    setCheckingSession(false);
    if (!activeUser) {
      const draft = buildBookingDraft();
      saveBookingDraft(draft);
      handleSessionExpired(`/stays/${stay.slug}`, {
        type: "resume_booking",
        returnTo: `/stays/${stay.slug}`,
        ...draft,
      });
      return;
    }

    setIsReviewing(true);
  };

  const handleConfirmBooking = async () => {
    if (!requireAuth(buildResumeBookingIntent())) {
      return;
    }
    if (!canProceedToReview || submitting || checkingSession) return;
    setSubmitting(true);
    setSubmitError(null);
    setCanRetryNetwork(false);

    const activeUser = await refreshSession();
    if (!activeUser) {
      setSubmitting(false);
      setIsReviewing(false);
      const draft = buildBookingDraft();
      saveBookingDraft(draft);
      handleSessionExpired(`/stays/${stay.slug}`, {
        type: "resume_booking",
        returnTo: `/stays/${stay.slug}`,
        ...draft,
      });
      return;
    }

    const result = await createBooking(
      {
        stay_id: stay.id,
        stay_slug: stay.slug,
        guest_name: guestName.trim(),
        guest_email: guestEmail.trim().toLowerCase(),
        check_in: checkIn,
        check_out: checkOut,
        guests,
        room_selections:
          roomSelectionsPayload.length > 0 ? roomSelectionsPayload : undefined,
        idempotency_key: idempotencyKeyRef.current,
        display_currency: user?.currencyCode,
      },
      recoverySecretRef.current
    );

    setSubmitting(false);

    if (result.ok && hasConfirmedBackendBooking(result.data)) {
      const rtNameMap = new Map(roomTypes.map((r) => [r.room_type_id, r.name]));
      const mappedRooms: ConfirmedBookingRoomSummary[] = (
        result.data.rooms || []
      ).map((r: BackendBookingRoomOut) => ({
        roomTypeId: r.room_type_id,
        name: rtNameMap.get(r.room_type_id) || "Room",
        unitsBooked: r.units_booked,
        guestsAllocated: r.guests_allocated,
        nightlyRate: r.nightly_rate_snapshot,
      }));

      setIsReviewing(false);
      clearBookingDraft();
      writeBooking({
        bookingId: result.data.id,
        stayId: stay.id,
        staySlug: stay.slug,
        stayTitle: stay.title,
        location: stay.location,
        checkIn: result.data.check_in,
        checkOut: result.data.check_out,
        nights: result.data.nights,
        guests: result.data.guests,
        cleaningFee: result.data.cleaning_fee_snapshot,
        cleaningFeeSource: result.data.cleaning_fee_source || "demo",
        serviceFee: result.data.service_fee_snapshot,
        totalPrice: result.data.total_price,
        currency: result.data.currency || "USD",
        priceSource: result.data.price_source || "demo",
        totalPriceInfo: result.data.total_price_info ?? null,
        rooms: mappedRooms,
        accessToken: result.data.access_token || undefined,
        reservedAt: result.data.created_at,
      });
      return;
    }

    if (!result.ok) {
      // Stale inventory or price conflict -> refresh availability, never silently substitute or confirm
      if (result.status === 409 || result.status === 400) {
        const refreshed = await refreshAvailability();
        const lowerErr = result.error.toLowerCase();
        if (lowerErr.includes("pricing")) {
          setSubmitError(
            "Pricing updated by server. Please review the updated total before confirming."
          );
        } else {
          setIsReviewing(false);
          setSubmitError(
            `${result.error} Availability has been refreshed — please select available rooms.`
          );
          if (refreshed?.room_types) {
            applyDefaultRoomSelection(refreshed.room_types, unitsByRoomId, guests);
          }
        }
        return;
      }

      // Network or 5xx error: preserve idempotency key and allow safe retry
      setCanRetryNetwork(true);
      setSubmitError(
        `${result.error}. Your booking was NOT confirmed — retry safely without duplicate charges.`
      );
    }
  };

  const handleModifyBooking = () => {
    setSubmitError(null);
    setCanRetryNetwork(false);
    setIsReviewing(false);
    idempotencyKeyRef.current = generateIdempotencyKey("web");
    recoverySecretRef.current = generateRecoverySecret();
    writeBooking(null);
  };

  if (isReservedForThisStay && confirmedBooking) {
    return (
      <div className="rounded-2xl border border-[#E84C3D]/35 bg-white p-6 shadow-[0_16px_40px_-16px_rgba(17,24,39,0.12)]">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#10B981]/12 text-[#059669]">
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <p className="font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-[0.14em] text-[#059669]">
              STAY RESERVED
            </p>
            <h3 className="font-[family-name:var(--font-display)] text-base font-bold text-[#1C1917]">
              {confirmedBooking.stayTitle}
            </h3>
          </div>
        </div>

        <div className="mt-4 space-y-2.5 rounded-xl border border-[#E5E0D8] bg-[#FAF8F5] p-4 text-xs">
          <div className="flex justify-between">
            <span className="text-[#6B7280]">Booking ID</span>
            <span className="font-[family-name:var(--font-mono)] text-[11px] font-semibold text-[#1C1917]">
              {confirmedBooking.bookingId.slice(0, 8).toUpperCase()}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#6B7280]">Dates</span>
            <span className="font-semibold text-[#1C1917]">
              {formatShortDate(confirmedBooking.checkIn)} →{" "}
              {formatShortDate(confirmedBooking.checkOut)} ({confirmedBooking.nights}{" "}
              {confirmedBooking.nights === 1 ? "night" : "nights"})
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#6B7280]">Guests</span>
            <span className="font-semibold text-[#1C1917]">
              {confirmedBooking.guests}{" "}
              {confirmedBooking.guests === 1 ? "Guest" : "Guests"}
            </span>
          </div>
          {confirmedBooking.rooms && confirmedBooking.rooms.length > 0 && (
            <div className="border-t border-[#E5E0D8] pt-2">
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                Reserved Rooms
              </p>
              <div className="space-y-1">
                {confirmedBooking.rooms.map((r) => (
                  <div key={r.roomTypeId} className="flex justify-between text-[11px]">
                    <span className="text-[#1C1917]">
                      {r.unitsBooked}× {r.name}
                    </span>
                    <span className="text-[#6B7280]">
                      {r.guestsAllocated} {r.guestsAllocated === 1 ? "guest" : "guests"} ·{" "}
                      {formatMoney(r.nightlyRate, confirmedBooking.currency || "USD")}{" "}
                      {confirmedBooking.currency || "USD"}/nt
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="flex justify-between border-t border-[#E5E0D8] pt-2.5 text-sm">
            <span className="font-semibold text-[#1C1917]">
              Confirmed Total ({confirmedBooking.currency || "USD"})
            </span>
            <span className="font-bold text-[#E84C3D]">
              {formatMoney(confirmedBooking.totalPrice, confirmedBooking.currency || "USD")}
            </span>
          </div>
          {confirmedBooking.totalPriceInfo?.is_converted && (
            <div className="flex justify-between text-[11px] text-[#6B7280]">
              <span>Estimated display</span>
              <span>
                {
                  formatPriceDisplay(
                    confirmedBooking.totalPriceInfo,
                    confirmedBooking.totalPrice,
                    confirmedBooking.currency || "USD",
                    confirmedBooking.priceSource || "demo"
                  ).primary
                }
              </span>
            </div>
          )}
        </div>

        <Link
          href="/#itinerary"
          className="mt-4 flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-[#E84C3D] text-xs font-bold uppercase tracking-[0.06em] text-white shadow-xs transition-colors hover:bg-[#D63D2E]"
        >
          Preview Day-by-Day Itinerary
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>

        <button
          type="button"
          onClick={handleModifyBooking}
          className="mt-2.5 flex h-10 w-full items-center justify-center rounded-xl border border-[#E5E0D8] bg-white text-xs font-semibold text-[#1C1917] transition-colors hover:border-[#1C1917] cursor-pointer"
        >
          Modify Dates / Change Stay
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-[#E5E0D8] bg-white p-6 shadow-[0_16px_40px_-16px_rgba(17,24,39,0.12)]">
      {/* Price & Rating Header */}
      <div className="flex items-baseline justify-between">
        <div>
          {(() => {
            const headerPrice = formatPriceDisplay(
              liveAvailability?.nightly_rate_info ?? stay.priceInfo,
              liveAvailability?.nightly_rate ?? stay.pricePerNight,
              liveAvailability?.currency ?? stay.currency ?? "USD",
              liveAvailability?.price_source ?? stay.priceSource ?? "demo"
            );
            return (
              <div>
                <p className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#1C1917]">
                  {headerPrice.primary}{" "}
                  <span className="text-sm font-normal text-[#6B7280]">
                    / night{roomTypes.length > 1 ? " from" : ""}
                  </span>
                </p>
                {headerPrice.secondary && (
                  <p className="text-[11px] text-[#6B7280]">{headerPrice.secondary}</p>
                )}
              </div>
            );
          })()}
        </div>
        <span className="inline-flex items-center gap-1 text-sm font-semibold text-[#1C1917]">
          <Star
            className="h-3.5 w-3.5 fill-[#E84C3D] text-[#E84C3D]"
            aria-hidden="true"
          />
          {stay.rating.toFixed(2)}
        </span>
      </div>

      {/* Date, Guest & Contact Inputs */}
      <div className="mt-4 overflow-hidden rounded-xl border border-[#E5E0D8] bg-[#FAF8F5]">
        <div className="grid grid-cols-2 divide-x divide-[#E5E0D8]">
          <div className="p-3">
            <label
              htmlFor="booking-checkin"
              className="block text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]"
            >
              Check-in
            </label>
            <input
              id="booking-checkin"
              type="date"
              min={todayISO}
              value={checkIn}
              onChange={(e) => handleCheckInChange(e.target.value)}
              className="mt-1 w-full bg-transparent text-xs font-semibold text-[#1C1917] focus:outline-none"
            />
          </div>

          <div className="p-3">
            <label
              htmlFor="booking-checkout"
              className="block text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]"
            >
              Check-out
            </label>
            <input
              id="booking-checkout"
              type="date"
              min={addDaysISO(checkIn || todayISO, 1)}
              value={checkOut}
              onChange={(e) => {
                const nextOut = e.target.value;
                if (!requireAuth(buildResumeBookingIntent({ checkOut: nextOut }))) {
                  return;
                }
                setSubmitError(null);
                setRestoredNotice(null);
                setCanRetryNetwork(false);
                setIsReviewing(false);
                setCheckOut(nextOut);
                saveBookingDraft(buildBookingDraft({ checkOut: nextOut }));
              }}
              className="mt-1 w-full bg-transparent text-xs font-semibold text-[#1C1917] focus:outline-none"
            />
          </div>
        </div>

        {/* Guests Selector */}
        <div className="border-t border-[#E5E0D8] p-3">
          <div className="flex items-center justify-between">
            <label
              htmlFor="booking-guests"
              className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]"
            >
              <Users className="h-3.5 w-3.5 text-[#E84C3D]" aria-hidden="true" />
              Guests (Max {maxBookableGuests})
            </label>
            <select
              id="booking-guests"
              value={guests}
              onChange={(e) => handleGuestsChange(Number(e.target.value))}
              className="bg-transparent text-xs font-semibold text-[#1C1917] focus:outline-none cursor-pointer"
            >
              {Array.from({ length: maxBookableGuests }, (_, i) => i + 1).map(
                (num) => (
                  <option key={num} value={num}>
                    {num} {num === 1 ? "Guest" : "Guests"}
                  </option>
                )
              )}
            </select>
          </div>
        </div>

        {/* Guest Contact Inputs */}
        <div className="grid grid-cols-2 divide-x divide-[#E5E0D8] border-t border-[#E5E0D8]">
          <div className="p-2.5">
            <label
              htmlFor="booking-guest-name"
              className="block text-[9px] font-semibold uppercase tracking-wider text-[#6B7280]"
            >
              Guest Name
            </label>
            <input
              id="booking-guest-name"
              type="text"
              value={guestName}
              onChange={(e) => {
                if (!requireAuth(buildResumeBookingIntent())) return;
                setSubmitError(null);
                setGuestName(e.target.value);
              }}
              className="mt-0.5 w-full bg-transparent text-xs font-medium text-[#1C1917] focus:outline-none"
            />
          </div>
          <div className="p-2.5">
            <label
              htmlFor="booking-guest-email"
              className="block text-[9px] font-semibold uppercase tracking-wider text-[#6B7280]"
            >
              Email
            </label>
            <input
              id="booking-guest-email"
              type="email"
              value={guestEmail}
              onChange={(e) => {
                if (!requireAuth(buildResumeBookingIntent())) return;
                setSubmitError(null);
                setGuestEmail(e.target.value);
              }}
              className="mt-0.5 w-full bg-transparent text-xs font-medium text-[#1C1917] focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Availability Status */}
      {restoredNotice && (
        <p
          role="status"
          className="mt-3 rounded-xl border border-[#E84C3D]/30 bg-[#E84C3D]/8 px-3 py-2 text-xs font-medium text-[#1C1917]"
        >
          {restoredNotice}
        </p>
      )}
      <div className="mt-3">
        {nights <= 0 ? (
          <p className="flex items-center gap-1.5 text-xs font-medium text-[#DC2626]">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Check-out date must be after check-in.
          </p>
        ) : loadingAvailability ? (
          <p className="text-xs text-[#6B7280]">Checking live room availability...</p>
        ) : !backendReachable ? (
          <div className="flex items-center justify-between gap-2 text-xs text-[#DC2626]">
            <span className="flex items-center gap-1.5">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Live availability unavailable (backend offline).
            </span>
            <button
              type="button"
              onClick={() => {
                if (!requireAuth(buildResumeBookingIntent())) return;
                void refreshAvailability();
              }}
              className="inline-flex items-center gap-1 font-semibold underline cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              Retry
            </button>
          </div>
        ) : hasConflict ? (
          <p className="flex items-center gap-1.5 text-xs font-medium text-[#DC2626]">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Unavailable for selected dates.
          </p>
        ) : (
          <p className="flex items-center gap-1.5 text-xs font-medium text-[#059669]">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Available for selected dates ({nights}{" "}
            {nights === 1 ? "night" : "nights"})
          </p>
        )}
      </div>

      {/* Room Types Selector */}
      {nights > 0 && roomTypes.length > 0 && !isReviewing && (
        <div className="mt-4 space-y-2.5 border-t border-[#E5E0D8] pt-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-[0.12em] text-[#1C1917]">
              <BedDouble className="h-3.5 w-3.5 text-[#E84C3D]" aria-hidden="true" />
              Select Rooms
            </span>
            {selectionSummary.totalUnits > 0 && (
              <span className="text-[11px] font-semibold text-[#4B5563]">
                {selectionSummary.totalUnits} room{selectionSummary.totalUnits === 1 ? "" : "s"} ·{" "}
                Cap {selectionSummary.totalCapacity}
              </span>
            )}
          </div>

          <div className="space-y-2">
            {roomTypes.map((rt) => {
              const units = unitsByRoomId[rt.room_type_id] ?? 0;
              const allocated = allocationsByRoomId[rt.room_type_id] ?? 0;
              const canAdd = canIncrementRoomUnit(rt, roomTypes, unitsByRoomId);
              const blockedByExclusivity =
                (rt.is_entire_property && selectionSummary.hasIndividualRoomsSelected) ||
                (!rt.is_entire_property && selectionSummary.hasEntirePropertySelected);
              const isUnavailable = rt.available_units <= 0;

              return (
                <div
                  key={rt.room_type_id}
                  className={`rounded-xl border p-3 transition-colors ${
                    units > 0
                      ? "border-[#E84C3D]/50 bg-[#FAF8F5]"
                      : isUnavailable
                        ? "border-[#E5E0D8] bg-[#FAF8F5]/60 opacity-65"
                        : "border-[#E5E0D8] bg-white"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-xs font-bold text-[#1C1917]">
                          {rt.name}
                        </p>
                        {rt.is_entire_property && (
                          <span className="rounded-full bg-[#F3EFE8] px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-[#4B5563]">
                            Entire Property
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[11px] text-[#6B7280]">
                        {rt.description}
                      </p>
                      <p className="mt-1 text-[11px] font-medium text-[#4B5563]">
                        Up to {rt.max_guests} guests/unit ·{" "}
                        <span
                          className={
                            isUnavailable ? "text-[#DC2626]" : "text-[#059669]"
                          }
                        >
                          {isUnavailable
                            ? "Unavailable"
                            : `${rt.available_units} available`}
                        </span>
                      </p>
                      {rt.amenities.length > 0 && (
                        <p className="mt-1 truncate text-[10px] text-[#6B7280]">
                          {rt.amenities.slice(0, 3).join(" · ")}
                        </p>
                      )}
                    </div>

                    <div className="shrink-0 text-right">
                      {(() => {
                        const rtPrice = formatPriceDisplay(
                          rt.price_info,
                          rt.price_per_night,
                          rt.currency || "USD",
                          rt.price_source || "demo"
                        );
                        return (
                          <div>
                            <p className="text-xs font-bold text-[#1C1917]">
                              {rtPrice.primary}
                              <span className="font-normal text-[#6B7280]">/nt</span>
                            </p>
                            {rtPrice.secondary && (
                              <p className="text-[9px] text-[#6B7280]">{rtPrice.secondary}</p>
                            )}
                          </div>
                        );
                      })()}

                      <div className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-[#E5E0D8] bg-white px-1.5 py-0.5">
                        <button
                          type="button"
                          disabled={units <= 0}
                          onClick={() => handleRoomUnitDelta(rt.room_type_id, -1)}
                          aria-label={`Decrease ${rt.name} quantity`}
                          className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[#1C1917] hover:bg-[#F3EFE8] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <Minus className="h-3 w-3" aria-hidden="true" />
                        </button>
                        <span className="min-w-[14px] text-center text-xs font-bold text-[#1C1917]">
                          {units}
                        </span>
                        <button
                          type="button"
                          disabled={!canAdd}
                          onClick={() => handleRoomUnitDelta(rt.room_type_id, 1)}
                          aria-label={`Increase ${rt.name} quantity`}
                          className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[#1C1917] hover:bg-[#F3EFE8] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <Plus className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {blockedByExclusivity && !isUnavailable && (
                    <p className="mt-1.5 text-[10px] text-[#6B7280]">
                      {rt.is_entire_property
                        ? "Deselect individual rooms to book the entire property."
                        : "Deselect entire property to pick individual rooms."}
                    </p>
                  )}

                  {units > 0 && (
                    <div className="mt-2 flex items-center justify-between border-t border-[#E5E0D8] pt-2 text-[11px]">
                      <span className="text-[#4B5563]">
                        Selected capacity:{" "}
                        <strong className="text-[#1C1917]">
                          {rt.max_guests * units} guests
                        </strong>
                      </span>

                      {selectionSummary.selectedRoomTypeIds.length > 1 ? (
                        <div className="flex items-center gap-1.5">
                          <span className="text-[#6B7280]">Guests:</span>
                          <button
                            type="button"
                            disabled={allocated <= 1}
                            onClick={() => handleAllocationDelta(rt.room_type_id, -1)}
                            aria-label={`Decrease guests in ${rt.name}`}
                            className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-[#E5E0D8] bg-white text-[#1C1917] disabled:opacity-35 cursor-pointer"
                          >
                            <Minus className="h-2.5 w-2.5" aria-hidden="true" />
                          </button>
                          <span className="min-w-[14px] text-center font-bold text-[#1C1917]">
                            {allocated}
                          </span>
                          <button
                            type="button"
                            disabled={allocated >= rt.max_guests * units}
                            onClick={() => handleAllocationDelta(rt.room_type_id, 1)}
                            aria-label={`Increase guests in ${rt.name}`}
                            className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-[#E5E0D8] bg-white text-[#1C1917] disabled:opacity-35 cursor-pointer"
                          >
                            <Plus className="h-2.5 w-2.5" aria-hidden="true" />
                          </button>
                        </div>
                      ) : (
                        <span className="font-medium text-[#1C1917]">
                          {allocated} {allocated === 1 ? "guest" : "guests"} assigned
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {!guestAllocationCheck.valid && guestAllocationCheck.error && (
            <p className="flex items-start gap-1.5 text-xs font-medium text-[#DC2626]">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{guestAllocationCheck.error}</span>
            </p>
          )}
        </div>
      )}

      {/* Review Step Summary */}
      {isReviewing && pricePreview && (
        <div className="mt-4 space-y-2.5 rounded-xl border border-[#E84C3D]/40 bg-[#FAF8F5] p-4 text-xs">
          <p className="font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-[0.12em] text-[#E84C3D]">
            REVIEW BOOKING DETAILS
          </p>
          <div className="space-y-1.5">
            <div className="flex justify-between">
              <span className="text-[#6B7280]">Stay</span>
              <span className="font-semibold text-[#1C1917]">{stay.title}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B7280]">Dates</span>
              <span className="font-semibold text-[#1C1917]">
                {formatShortDate(checkIn)} → {formatShortDate(checkOut)} ({nights} nights)
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B7280]">Guest</span>
              <span className="font-semibold text-[#1C1917]">
                {guestName.trim()} ({guests} {guests === 1 ? "guest" : "guests"})
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B7280]">Email</span>
              <span className="font-medium text-[#1C1917]">{guestEmail.trim()}</span>
            </div>
            <div className="border-t border-[#E5E0D8] pt-2">
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                Selected Rooms & Allocation
              </p>
              {roomSelectionsPayload.map((sel) => {
                const rt = roomTypes.find((r) => r.room_type_id === sel.room_type_id);
                return (
                  <div key={sel.room_type_id} className="flex justify-between text-[11px]">
                    <span className="text-[#1C1917]">
                      {sel.units}× {rt?.name ?? sel.room_type_id}
                    </span>
                    <span className="text-[#6B7280]">
                      {sel.guests_allocated} {sel.guests_allocated === 1 ? "guest" : "guests"}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {submitError && (
        <div role="alert" className="mt-3 rounded-xl bg-[#DC2626]/8 p-3 text-xs font-medium text-[#DC2626]">
          <p>{submitError}</p>
          {canRetryNetwork && (
            <button
              type="button"
              onClick={handleConfirmBooking}
              disabled={submitting}
              className="mt-2 inline-flex items-center gap-1 font-bold underline cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              Retry Confirmation
            </button>
          )}
        </div>
      )}

      {/* Live Itemized Price Breakdown (Backend Price Preview) */}
      {loadingPreview && nights > 0 && !hasConflict && (
        <div className="mt-4 border-t border-[#E5E0D8] pt-4 text-xs text-[#6B7280]">
          Calculating authoritative room pricing...
        </div>
      )}
      {previewError && (
        <div className="mt-4 rounded-xl border border-[#DC2626]/25 bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
          {previewError}
        </div>
      )}
      {pricePreview && !loadingPreview && nights > 0 && !hasConflict && (
        <div className="mt-4 space-y-2 border-t border-[#E5E0D8] pt-4 text-xs text-[#4B5563]">
          <div className="flex justify-between">
            <span>
              Rooms ({pricePreview.nights}{" "}
              {pricePreview.nights === 1 ? "night" : "nights"})
            </span>
            <span className="font-medium text-[#1C1917]">
              {
                formatPriceDisplay(
                  pricePreview.subtotal_price_info,
                  pricePreview.subtotal,
                  pricePreview.currency,
                  pricePreview.price_source
                ).primary
              }
            </span>
          </div>
          <div className="flex justify-between">
            <span>
              Cleaning fee
              {pricePreview.cleaning_fee_source !== "actual"
                ? ` (${pricePreview.cleaning_fee_source})`
                : ""}
            </span>
            <span className="font-medium text-[#1C1917]">
              {
                formatPriceDisplay(
                  pricePreview.cleaning_fee_price_info,
                  pricePreview.cleaning_fee,
                  pricePreview.currency,
                  pricePreview.cleaning_fee_source
                ).primary
              }
            </span>
          </div>
          <div className="flex justify-between">
            <span>Tabi service fee</span>
            <span className="font-medium text-[#1C1917]">
              {
                formatPriceDisplay(
                  pricePreview.service_fee_price_info,
                  pricePreview.service_fee,
                  pricePreview.currency,
                  pricePreview.price_source
                ).primary
              }
            </span>
          </div>
          {pricePreview.tax_amount > 0 && (
            <div className="flex justify-between">
              <span>Taxes</span>
              <span className="font-medium text-[#1C1917]">
                {formatMoney(pricePreview.tax_amount, pricePreview.currency)}
              </span>
            </div>
          )}
          <div className="flex justify-between border-t border-[#E5E0D8] pt-2.5 text-sm font-bold text-[#1C1917]">
            <span>Total ({pricePreview.currency})</span>
            <span>
              {formatMoney(pricePreview.total_price, pricePreview.currency)}
            </span>
          </div>
          {pricePreview.total_price_info.is_converted && (
            <div className="flex justify-between text-[10px] text-[#6B7280]">
              <span>
                Estimated ({pricePreview.total_price_info.display_currency} ·{" "}
                {pricePreview.total_price_info.price_source})
              </span>
              <span>
                {
                  formatPriceDisplay(
                    pricePreview.total_price_info,
                    pricePreview.total_price,
                    pricePreview.currency,
                    pricePreview.price_source
                  ).primary
                }
              </span>
            </div>
          )}
        </div>
      )}

      {/* Review or Confirm Buttons */}
      {!isReviewing ? (
        <button
          type="button"
          disabled={!canProceedToReview || loadingAvailability || checkingSession}
          onClick={() => void handleOpenReview()}
          className="mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#E84C3D] text-xs font-bold uppercase tracking-[0.08em] text-white shadow-sm transition-all duration-200 hover:bg-[#D63D2E] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
        >
          <CalendarCheck className="h-4 w-4" aria-hidden="true" />
          {checkingSession ? "Verifying Session..." : "Review Booking"}
        </button>
      ) : (
        <div className="mt-4 space-y-2">
          <button
            type="button"
            disabled={!canProceedToReview || submitting}
            onClick={handleConfirmBooking}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#E84C3D] text-xs font-bold uppercase tracking-[0.08em] text-white shadow-sm transition-all duration-200 hover:bg-[#D63D2E] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            <CalendarCheck className="h-4 w-4" aria-hidden="true" />
            {submitting ? "Confirming..." : "Confirm & Reserve"}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              setSubmitError(null);
              setIsReviewing(false);
            }}
            className="flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-[#E5E0D8] bg-white text-xs font-semibold text-[#1C1917] transition-colors hover:border-[#1C1917] cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Edit
          </button>
        </div>
      )}

      <p className="mt-3 text-center text-xs text-[#6B7280]">
        {stay.checkInOut.cancellation}
      </p>
    </div>
  );
}

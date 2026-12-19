"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Circle,
  Clock,
  MapPin,
  Plus,
  Sparkles,
  Users,
} from "lucide-react";
import { Container } from "@/components/ui/Container";
import { STAY_LISTINGS, type StayListing } from "@/data/stays";
import type { ConfirmedBooking } from "@/components/stays/BookingSidebarCard";
import { useAuth } from "@/context/AuthContext";

const BOOKING_STORAGE_KEY = "tabi_confirmed_booking_v1";

let cachedRaw: string | null = null;
let cachedBooking: ConfirmedBooking | null = null;

function subscribeToBooking(listener: () => void) {
  const onUpdate = () => {
    cachedRaw = null;
    listener();
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === BOOKING_STORAGE_KEY) {
      cachedRaw = null;
      listener();
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener("tabi:booking-updated", onUpdate);
    window.addEventListener("storage", onStorage);
  }
  return () => {
    if (typeof window !== "undefined") {
      window.removeEventListener("tabi:booking-updated", onUpdate);
      window.removeEventListener("storage", onStorage);
    }
  };
}

function getSnapshot(): ConfirmedBooking | null {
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
    if (parsed && typeof parsed.stayId === "string") {
      cachedBooking = parsed;
      return parsed;
    }
    cachedBooking = null;
    return null;
  } catch {
    return null;
  }
}

function getServerSnapshot(): ConfirmedBooking | null {
  return null;
}

interface DaySlot {
  id: string;
  period: "Morning" | "Afternoon" | "Evening" | "Custom";
  title: string;
  note: string;
}

interface ItineraryDay {
  dayNumber: number;
  theme: string;
  slots: DaySlot[];
}

function buildItineraryDays(stay: StayListing, dayCount: number): ItineraryDay[] {
  const area = stay.location.split(",")[0]?.trim() || stay.location;
  const act0 = stay.suggestedActivities[0];
  const act1 = stay.suggestedActivities[1];
  const act2 = stay.suggestedActivities[2];
  const topAmenity = stay.amenities[0] ?? "curated welcome";
  const secondAmenity = stay.amenities[1] ?? "scenic terrace";

  const templates: ItineraryDay[] = [
    {
      dayNumber: 1,
      theme: `Arrival & First Impressions in ${area}`,
      slots: [
        {
          id: "d1-m",
          period: "Morning",
          title: `Arrive & Settle into ${stay.title}`,
          note: `Check-in from ${stay.checkInOut.checkIn}; enjoy ${topAmenity} and unpack at an unhurried pace.`,
        },
        {
          id: "d1-a",
          period: "Afternoon",
          title: act0 ? act0.title : `Neighborhood Walk in ${area}`,
          note: act0
            ? `${act0.distance} · ${act0.duration} — gentle introduction to ${area}.`
            : `Stroll nearby lanes and local cafés around ${area}.`,
        },
        {
          id: "d1-e",
          period: "Evening",
          title: `Golden Hour & Unwind`,
          note: `Return for sunset views and ${secondAmenity} back at the stay.`,
        },
      ],
    },
    {
      dayNumber: 2,
      theme: `Signature ${stay.category} Exploration`,
      slots: [
        {
          id: "d2-m",
          period: "Morning",
          title: `Slow Morning & Local Breakfast`,
          note: `Start early with coffee and fresh regional plates before crowds build.`,
        },
        {
          id: "d2-a",
          period: "Afternoon",
          title: act1 ? act1.title : `${area} Scenic Trail`,
          note: act1
            ? `${act1.distance} · ${act1.duration} — highlight of the ${stay.category.toLowerCase()} corridor.`
            : `Dedicated half-day exploring the surrounding landscape.`,
        },
        {
          id: "d2-e",
          period: "Evening",
          title: act2 ? act2.title : `Local Dining in ${area}`,
          note: act2
            ? `${act2.distance} · ${act2.duration} — curated evening spot recommended by ${stay.host.name}.`
            : `Dinner at a quiet neighborhood kitchen.`,
        },
      ],
    },
    {
      dayNumber: 3,
      theme: `Hidden Corners & Slow Rhythm`,
      slots: [
        {
          id: "d3-m",
          period: "Morning",
          title: `Artisan Roastery & Morning Market`,
          note: `Pick up local crafts, pastries, and fresh fruit near ${area}.`,
        },
        {
          id: "d3-a",
          period: "Afternoon",
          title: `Unscheduled Stay Time`,
          note: `Read, recharge, or catch up on creative work with ${topAmenity}.`,
        },
        {
          id: "d3-e",
          period: "Evening",
          title: `Twilight Viewpoint & Nightcap`,
          note: `Golden-hour overlook walk followed by a relaxed evening indoors.`,
        },
      ],
    },
    {
      dayNumber: 4,
      theme: `Deeper Local Immersion`,
      slots: [
        {
          id: "d4-m",
          period: "Morning",
          title: `Sunrise Photography & Quiet Lanes`,
          note: `Experience ${area} at its calmest hour before mid-morning.`,
        },
        {
          id: "d4-a",
          period: "Afternoon",
          title: `Craft Studio or Cultural Excursion`,
          note: `Half-day visit to a nearby heritage site or coastal/mountain ridge.`,
        },
        {
          id: "d4-e",
          period: "Evening",
          title: `Farewell Tasting Dinner`,
          note: `Celebrate your final full evening with regional seasonal dishes.`,
        },
      ],
    },
    {
      dayNumber: 5,
      theme: `Unrushed Departure`,
      slots: [
        {
          id: "d5-m",
          period: "Morning",
          title: `Final Morning Walk & Pack`,
          note: `Last coffee on-site before ${stay.checkInOut.checkOut} check-out.`,
        },
        {
          id: "d5-a",
          period: "Afternoon",
          title: `Airport / Next-Leg Transfer`,
          note: `Smooth departure with curated route notes saved for your next trip.`,
        },
        {
          id: "d5-e",
          period: "Evening",
          title: `Homeward Bound`,
          note: `Trip wrap-up and highlights logged in your Tabi travel journal.`,
        },
      ],
    },
  ];

  return templates.slice(0, dayCount);
}

const DAY_LENGTH_OPTIONS = [2, 3, 4, 5] as const;

export function ItineraryPreviewSection() {
  const {
    isAuthenticated,
    isAuthLoading,
    requireAuth,
    pendingPostAuthAction,
    consumePendingAction,
  } = useAuth();
  const confirmedBooking = useSyncExternalStore(
    subscribeToBooking,
    getSnapshot,
    getServerSnapshot
  );

  const [manualStayId, setManualStayId] = useState<string>(STAY_LISTINGS[0].id);
  const [manualDays, setManualDays] = useState<number>(3);
  const [completedSlots, setCompletedSlots] = useState<Record<string, boolean>>({});
  const [customNotesByDay, setCustomNotesByDay] = useState<
    Record<number, DaySlot[]>
  >({});
  const [noteInputs, setNoteInputs] = useState<Record<number, string>>({});
  const customIdCounterRef = useRef(0);

  const activeStay = useMemo(() => {
    if (confirmedBooking) {
      const matched = STAY_LISTINGS.find((s) => s.id === confirmedBooking.stayId);
      if (matched) return matched;
    }
    return STAY_LISTINGS.find((s) => s.id === manualStayId) ?? STAY_LISTINGS[0];
  }, [confirmedBooking, manualStayId]);

  const effectiveDays = confirmedBooking
    ? Math.max(2, Math.min(5, confirmedBooking.nights))
    : manualDays;

  const days = useMemo(
    () => buildItineraryDays(activeStay, effectiveDays),
    [activeStay, effectiveDays]
  );

  const toggleSlot = (slotKey: string) => {
    setCompletedSlots((prev) => ({
      ...prev,
      [slotKey]: !prev[slotKey],
    }));
  };

  useEffect(() => {
    if (!isAuthenticated || isAuthLoading || !pendingPostAuthAction) return;
    if (pendingPostAuthAction.type !== "customize_itinerary") return;

    const action = consumePendingAction("customize_itinerary");
    if (!action) return;

    queueMicrotask(() => {
      if (action.stayId && !confirmedBooking) {
        setManualStayId(action.stayId);
      }
      if (action.operation === "select_days" && action.dayCount) {
        setManualDays(action.dayCount);
      } else if (
        action.operation === "toggle_activity" &&
        action.stayId &&
        action.dayNumber &&
        action.activityId
      ) {
        const key = `${action.stayId}-${action.dayNumber}-${action.activityId}`;
        setCompletedSlots((prev) => ({
          ...prev,
          [key]: !prev[key],
        }));
      } else if (
        action.operation === "add_activity" &&
        action.dayNumber &&
        action.activityTitle
      ) {
        const dayNum = action.dayNumber;
        const title = action.activityTitle;
        customIdCounterRef.current += 1;
        const newSlot: DaySlot = {
          id: `custom-${dayNum}-${customIdCounterRef.current}`,
          period: "Custom",
          title,
          note: "Added by you for this trip preview.",
        };
        setCustomNotesByDay((prev) => ({
          ...prev,
          [dayNum]: [...(prev[dayNum] ?? []), newSlot],
        }));
        setNoteInputs((prev) => ({ ...prev, [dayNum]: "" }));
      }
      document.getElementById("itinerary")?.scrollIntoView({ behavior: "smooth" });
    });
  }, [
    isAuthenticated,
    isAuthLoading,
    pendingPostAuthAction,
    consumePendingAction,
    confirmedBooking,
  ]);

  const handleAddCustomNote = (
    e: FormEvent<HTMLFormElement>,
    dayNumber: number
  ) => {
    e.preventDefault();
    const text = (noteInputs[dayNumber] ?? "").trim();
    if (!text) return;
    if (
      !requireAuth({
        type: "customize_itinerary",
        returnTo: "/#itinerary",
        operation: "add_activity",
        stayId: activeStay.id,
        dayNumber,
        activityTitle: text.slice(0, 160),
      })
    ) {
      return;
    }

    customIdCounterRef.current += 1;
    const newSlot: DaySlot = {
      id: `custom-${dayNumber}-${customIdCounterRef.current}`,
      period: "Custom",
      title: text,
      note: "Added by you for this trip preview.",
    };

    setCustomNotesByDay((prev) => ({
      ...prev,
      [dayNumber]: [...(prev[dayNumber] ?? []), newSlot],
    }));
    setNoteInputs((prev) => ({ ...prev, [dayNumber]: "" }));
  };

  return (
    <section
      id="itinerary"
      className="border-t border-[#E5E0D8] bg-[#FAF8F5] py-16 text-[#1C1917] sm:py-24"
      aria-labelledby="itinerary-heading"
    >
      <Container>
        {/* Header & Stay / Day Controls */}
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-[family-name:var(--font-mono)] text-xs font-semibold uppercase tracking-[0.14em] text-[#E84C3D]">
                ITINERARY PREVIEW
              </p>
              {confirmedBooking && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#10B981]/12 px-2.5 py-0.5 font-[family-name:var(--font-mono)] text-[10px] font-semibold text-[#059669]">
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  SYNCED FROM CONFIRMED STAY
                </span>
              )}
            </div>
            <h2
              id="itinerary-heading"
              className="mt-2 font-[family-name:var(--font-condensed)] text-4xl tracking-[0.02em] text-[#1C1917] sm:text-5xl"
            >
              DAY-BY-DAY TRIP PLANNER
            </h2>
          </div>

          {/* Controls: Stay Picker + Trip Length (when not locked to confirmed booking) */}
          <div className="flex flex-wrap items-center gap-3">
            {!confirmedBooking && (
              <div className="flex items-center gap-2">
                <label htmlFor="itinerary-stay-select" className="sr-only">
                  Choose a stay for itinerary preview
                </label>
                <select
                  id="itinerary-stay-select"
                  value={manualStayId}
                  onChange={(e) => {
                    const nextStayId = e.target.value;
                    if (
                      !requireAuth({
                        type: "customize_itinerary",
                        returnTo: "/#itinerary",
                        operation: "select_stay",
                        stayId: nextStayId,
                      })
                    ) {
                      return;
                    }
                    setManualStayId(nextStayId);
                  }}
                  className="h-10 max-w-[240px] rounded-full border border-[#E5E0D8] bg-white px-4 text-xs font-semibold text-[#1C1917] shadow-2xs focus:border-[#E84C3D] focus:outline-none cursor-pointer"
                >
                  {STAY_LISTINGS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {!confirmedBooking && (
              <div
                className="flex items-center gap-1 rounded-full border border-[#E5E0D8] bg-white p-1"
                role="group"
                aria-label="Trip length in days"
              >
                {DAY_LENGTH_OPTIONS.map((num) => {
                  const active = manualDays === num;
                  return (
                    <button
                      key={num}
                      type="button"
                      onClick={() => {
                        if (
                          !requireAuth({
                            type: "customize_itinerary",
                            returnTo: "/#itinerary",
                            operation: "select_days",
                            stayId: activeStay.id,
                            dayCount: num,
                          })
                        ) {
                          return;
                        }
                        setManualDays(num);
                      }}
                      className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                        active
                          ? "bg-[#E84C3D] text-white"
                          : "text-[#4B5563] hover:text-[#1C1917]"
                      }`}
                    >
                      {num} Days
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Summary Strip */}
        <div className="mt-8 flex flex-col justify-between gap-4 rounded-2xl border border-[#E5E0D8] bg-white p-5 shadow-2xs sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
            <div className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-[#E84C3D]" aria-hidden="true" />
              <span className="font-bold text-[#1C1917]">{activeStay.title}</span>
              <span className="text-[#6B7280]">· {activeStay.location}</span>
            </div>

            <div className="flex items-center gap-1.5 text-[#4B5563]">
              <Calendar className="h-3.5 w-3.5 text-[#E84C3D]" aria-hidden="true" />
              <span>
                {confirmedBooking
                  ? `${confirmedBooking.checkIn} → ${confirmedBooking.checkOut} (${confirmedBooking.nights} nights)`
                  : `${effectiveDays}-day sample route`}
              </span>
            </div>

            <div className="flex items-center gap-1.5 text-[#4B5563]">
              <Users className="h-3.5 w-3.5 text-[#E84C3D]" aria-hidden="true" />
              <span>
                {confirmedBooking
                  ? `${confirmedBooking.guests} Guests`
                  : `Up to ${activeStay.maxGuests} Guests`}
              </span>
            </div>

            <div className="flex items-center gap-1.5 text-[#4B5563]">
              <Clock className="h-3.5 w-3.5 text-[#E84C3D]" aria-hidden="true" />
              <span>Rhythm: Balanced · Local-First</span>
            </div>
          </div>

          <Link
            href={`/stays/${activeStay.slug}`}
            onClick={(e) => {
              if (!requireAuth(`/stays/${activeStay.slug}`)) {
                e.preventDefault();
              }
            }}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#1C1917] px-4 py-2 text-xs font-semibold text-[#FAF8F5] transition-colors hover:bg-[#E84C3D]"
          >
            View Stay
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>

        {/* Day-by-Day Cards Grid */}
        <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {days.map((day) => {
            const customSlots = customNotesByDay[day.dayNumber] ?? [];
            const allSlots = [...day.slots, ...customSlots];

            return (
              <div
                key={day.dayNumber}
                className="flex flex-col justify-between rounded-2xl border border-[#E5E0D8] bg-white p-5 shadow-2xs"
              >
                <div>
                  <div className="flex items-center justify-between border-b border-[#E5E0D8] pb-3">
                    <span className="rounded-full bg-[#E84C3D]/10 px-3 py-1 font-[family-name:var(--font-mono)] text-[11px] font-bold text-[#E84C3D]">
                      DAY 0{day.dayNumber}
                    </span>
                    <span className="text-[11px] font-medium text-[#6B7280]">
                      {allSlots.length} stops
                    </span>
                  </div>

                  <h3 className="mt-3 font-[family-name:var(--font-display)] text-base font-bold text-[#1C1917]">
                    {day.theme}
                  </h3>

                  <ul className="mt-4 space-y-3">
                    {allSlots.map((slot) => {
                      const slotKey = `${activeStay.id}-${day.dayNumber}-${slot.id}`;
                      const checked = Boolean(completedSlots[slotKey]);
                      return (
                        <li key={slot.id}>
                          <button
                            type="button"
                            onClick={() => {
                              if (
                                !requireAuth({
                                  type: "customize_itinerary",
                                  returnTo: "/#itinerary",
                                  operation: "toggle_activity",
                                  stayId: activeStay.id,
                                  dayNumber: day.dayNumber,
                                  activityId: slot.id,
                                })
                              ) {
                                return;
                              }
                              toggleSlot(slotKey);
                            }}
                            className={`flex w-full items-start gap-2.5 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                              checked
                                ? "border-[#10B981]/40 bg-[#10B981]/5"
                                : "border-[#E5E0D8] bg-[#FAF8F5] hover:border-[#E84C3D]/40"
                            }`}
                            aria-pressed={checked}
                          >
                            {checked ? (
                              <CheckCircle2
                                className="mt-0.5 h-4 w-4 shrink-0 text-[#059669]"
                                aria-hidden="true"
                              />
                            ) : (
                              <Circle
                                className="mt-0.5 h-4 w-4 shrink-0 text-[#9CA3AF]"
                                aria-hidden="true"
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              <span className="block font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-wider text-[#E84C3D]">
                                {slot.period}
                              </span>
                              <p
                                className={`mt-0.5 text-xs font-bold ${
                                  checked
                                    ? "text-[#6B7280] line-through"
                                    : "text-[#1C1917]"
                                }`}
                              >
                                {slot.title}
                              </p>
                              <p className="mt-0.5 text-[11px] leading-relaxed text-[#6B7280]">
                                {slot.note}
                              </p>
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                {/* Add Custom Activity Note */}
                <form
                  onSubmit={(e) => handleAddCustomNote(e, day.dayNumber)}
                  className="mt-4 flex items-center gap-2 border-t border-[#E5E0D8] pt-3"
                >
                  <label
                    htmlFor={`custom-note-day-${day.dayNumber}`}
                    className="sr-only"
                  >
                    Add custom activity for Day {day.dayNumber}
                  </label>
                  <input
                    id={`custom-note-day-${day.dayNumber}`}
                    type="text"
                    value={noteInputs[day.dayNumber] ?? ""}
                    onChange={(e) => {
                      const nextNote = e.target.value;
                      if (
                        !requireAuth(
                          nextNote.trim()
                            ? {
                                type: "customize_itinerary",
                                returnTo: "/#itinerary",
                                operation: "add_activity",
                                stayId: activeStay.id,
                                dayNumber: day.dayNumber,
                                activityTitle: nextNote.trim().slice(0, 160),
                              }
                            : {
                                type: "customize_itinerary",
                                returnTo: "/#itinerary",
                                operation: "select_stay",
                                stayId: activeStay.id,
                              }
                        )
                      ) {
                        return;
                      }
                      setNoteInputs((prev) => ({
                        ...prev,
                        [day.dayNumber]: nextNote,
                      }));
                    }}
                    placeholder="Add custom activity..."
                    className="h-9 flex-1 rounded-full border border-[#E5E0D8] bg-[#FAF8F5] px-3 text-xs text-[#1C1917] placeholder-[#9CA3AF] focus:border-[#E84C3D] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="inline-flex h-9 items-center gap-1 rounded-full bg-[#1C1917] px-3 text-[11px] font-semibold text-white transition-colors hover:bg-[#E84C3D] cursor-pointer"
                    aria-label={`Add activity to Day ${day.dayNumber}`}
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Add
                  </button>
                </form>
              </div>
            );
          })}
        </div>

        {/* Future AI Note */}
        <div className="mt-6 flex items-center gap-2.5 rounded-2xl border border-[#E5E0D8] bg-white px-4 py-3 text-xs text-[#6B7280]">
          <Sparkles className="h-4 w-4 shrink-0 text-[#E84C3D]" aria-hidden="true" />
          <p>
            Preview itinerary — autonomous multi-step AI planning &amp; email
            delivery will connect to this structure next.
          </p>
        </div>
      </Container>
    </section>
  );
}

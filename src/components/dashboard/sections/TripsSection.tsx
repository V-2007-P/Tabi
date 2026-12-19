"use client";

import { useState, type FormEvent } from "react";
import Image from "next/image";
import {
  Calendar,
  Edit3,
  MapPin,
  Plus,
  Sparkles,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { STAY_LISTINGS } from "@/data/stays";
import type { BackendItineraryCreatePayload } from "@/lib/tabiApi";
import {
  openConciergeWithContext,
  type SavedItinerary,
} from "@/lib/dashboardStore";

interface TripsSectionProps {
  itineraries: SavedItinerary[];
  onSaveItinerary: (updated: SavedItinerary) => Promise<void> | void;
  onCreateItinerary?: (payload: BackendItineraryCreatePayload) => Promise<void>;
  onDeleteItinerary: (id: string) => Promise<void> | void;
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  savingId?: string | null;
  deletingId?: string | null;
}

export function TripsSection({
  itineraries,
  onSaveItinerary,
  onCreateItinerary,
  onDeleteItinerary,
  isLoading = false,
  error = null,
  onRetry,
  savingId = null,
  deletingId = null,
}: TripsSectionProps) {
  const [viewing, setViewing] = useState<SavedItinerary | null>(null);
  const [editing, setEditing] = useState<SavedItinerary | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreatingSubmitting, setIsCreatingSubmitting] = useState(false);
  const [newStayId, setNewStayId] = useState(STAY_LISTINGS[0]?.id || "stay-01");
  const [newTitle, setNewTitle] = useState("");
  const [newCheckIn, setNewCheckIn] = useState("");
  const [newCheckOut, setNewCheckOut] = useState("");
  const [newTravellers, setNewTravellers] = useState(2);
  const [newSummary, setNewSummary] = useState("");
  const [newDayTitle, setNewDayTitle] = useState("Arrival & Sanctuary Unwind");
  const [newDayMorning, setNewDayMorning] = useState(
    "Check in and slow morning walk around the grounds."
  );

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setEditError(null);
    try {
      await onSaveItinerary({
        ...editing,
        updatedAt: new Date().toISOString(),
      });
      setEditing(null);
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : "Unable to update itinerary."
      );
    }
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!onCreateItinerary) return;
    setCreateError(null);
    setIsCreatingSubmitting(true);
    try {
      const selectedStay = STAY_LISTINGS.find((s) => s.id === newStayId);
      await onCreateItinerary({
        stay_id: newStayId,
        title: newTitle.trim() || selectedStay?.title || "Curated Retreat",
        check_in: newCheckIn || null,
        check_out: newCheckOut || null,
        travellers: newTravellers,
        summary: newSummary.trim() || null,
        days: [
          {
            day: 1,
            title: newDayTitle.trim() || "Arrival & Sanctuary Unwind",
            morning: newDayMorning.trim() || "Check in and settle into the sanctuary.",
            afternoon: "Local exploration and regional lunch.",
            evening: "Golden-hour relaxation and dinner.",
          },
        ],
        estimated_budget: (selectedStay?.pricePerNight || 200) * 2,
      });
      setCreating(false);
      setNewTitle("");
      setNewSummary("");
      setNewCheckIn("");
      setNewCheckOut("");
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : "Unable to create itinerary."
      );
    } finally {
      setIsCreatingSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E84C3D]">
            ITINERARIES
          </p>
          <h1 className="mt-1 font-[family-name:var(--font-condensed)] text-3xl text-[#1C1917] sm:text-4xl">
            My Trips &amp; Saved Itineraries
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onCreateItinerary && (
            <button
              type="button"
              onClick={() => {
                setCreateError(null);
                setCreating(true);
              }}
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#E7E5E4] bg-white px-4 text-xs font-semibold text-[#1C1917] transition-colors hover:border-[#1C1917] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              New Itinerary
            </button>
          )}
          <button
            type="button"
            onClick={() => openConciergeWithContext()}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#E84C3D] px-4 text-xs font-bold text-white shadow-xs transition-colors hover:bg-[#D63D2E] cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Plan New Trip with AI
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DC2626]/30 bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B]"
        >
          <span>{error}</span>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="rounded-lg border border-[#DC2626]/30 bg-white px-3 py-1 font-semibold text-[#991B1B] hover:bg-[#FEE2E2] cursor-pointer"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {isLoading ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {[1, 2].map((n) => (
            <div
              key={n}
              className="h-72 animate-pulse rounded-3xl border border-[#E7E5E4] bg-white"
            />
          ))}
        </div>
      ) : itineraries.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[#E7E5E4] bg-white p-10 text-center text-sm text-[#6B7280]">
          No saved itineraries yet. Ask Tabi AI Concierge to build a day-by-day plan!
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {itineraries.map((trip) => (
            <div
              key={trip.id}
              className="flex flex-col overflow-hidden rounded-3xl border border-[#E7E5E4] bg-white shadow-2xs"
            >
              <div className="relative aspect-[16/9] w-full bg-[#EDE6DC]">
                <Image
                  src={trip.heroImage}
                  alt={trip.stayTitle}
                  fill
                  sizes="(max-width: 768px) 100vw, 50vw"
                  className="object-cover"
                />
                <div className="absolute left-3.5 top-3.5 flex gap-1.5">
                  <span className="rounded-full bg-white/95 px-3 py-1 text-[11px] font-semibold text-[#1C1917] shadow-xs">
                    {trip.nights} Nights / {trip.daysCount} Days
                  </span>
                  {trip.isDemo && (
                    <span className="rounded-full bg-[#1C1917]/85 px-2.5 py-1 text-[10px] font-semibold text-white">
                      Sample Preview
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-1 flex-col justify-between p-5">
                <div>
                  <h2 className="font-[family-name:var(--font-display)] text-lg font-bold text-[#1C1917]">
                    {trip.stayTitle}
                  </h2>
                  <p className="mt-0.5 flex items-center gap-1 text-xs text-[#6B7280]">
                    <MapPin className="h-3.5 w-3.5 text-[#E84C3D]" aria-hidden="true" />
                    {trip.destination}
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-3 text-xs text-[#4B5563]">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5 text-[#E84C3D]" aria-hidden="true" />
                      {trip.checkIn} → {trip.checkOut}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-3.5 w-3.5 text-[#E84C3D]" aria-hidden="true" />
                      {trip.travellers} travellers
                    </span>
                  </div>
                  <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-[#6B7280]">
                    {trip.summary}
                  </p>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#E7E5E4] pt-3.5">
                  <button
                    type="button"
                    onClick={() => setViewing(trip)}
                    className="inline-flex h-8 items-center rounded-xl bg-[#1C1917] px-3 text-[11px] font-semibold text-white hover:bg-[#E84C3D] cursor-pointer"
                  >
                    View Itinerary
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing(structuredClone(trip))}
                    className="inline-flex h-8 items-center gap-1 rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 text-[11px] font-semibold text-[#1C1917] hover:border-[#1C1917] cursor-pointer"
                  >
                    <Edit3 className="h-3 w-3" aria-hidden="true" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      openConciergeWithContext(
                        `Continue planning my ${trip.nights}-night trip to ${trip.stayTitle} in ${trip.destination}`
                      )
                    }
                    className="inline-flex h-8 items-center gap-1 rounded-xl border border-[#E84C3D]/30 bg-[#E84C3D]/8 px-3 text-[11px] font-semibold text-[#E84C3D] hover:bg-[#E84C3D]/15 cursor-pointer"
                  >
                    <Sparkles className="h-3 w-3" aria-hidden="true" />
                    AI Concierge
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(trip.id)}
                    aria-label={`Delete ${trip.stayTitle} itinerary`}
                    className="ml-auto inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[#E7E5E4] text-[#6B7280] hover:border-[#DC2626] hover:text-[#DC2626] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* View Day-by-Day Modal */}
      {viewing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Full itinerary view"
          onClick={() => setViewing(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-[#E7E5E4] bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#E7E5E4] pb-3">
              <div>
                <p className="font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-wider text-[#E84C3D]">
                  {viewing.nights} NIGHTS / {viewing.daysCount} DAYS
                </p>
                <h3 className="font-[family-name:var(--font-display)] text-xl font-bold text-[#1C1917]">
                  {viewing.stayTitle}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setViewing(null)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#6B7280] hover:bg-[#FAF8F5] cursor-pointer"
                aria-label="Close itinerary modal"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {viewing.days.map((d) => (
                <div
                  key={d.day}
                  className="rounded-2xl border border-[#E7E5E4] bg-[#FAF8F5] p-4 text-xs"
                >
                  <p className="font-bold text-[#1C1917]">
                    Day {d.day}: {d.title}
                  </p>
                  <p className="mt-1.5 text-[#4B5563]">
                    <strong className="text-[#E84C3D]">Morning:</strong> {d.morning}
                  </p>
                  <p className="mt-1 text-[#4B5563]">
                    <strong className="text-[#E84C3D]">Afternoon:</strong> {d.afternoon}
                  </p>
                  <p className="mt-1 text-[#4B5563]">
                    <strong className="text-[#E84C3D]">Evening:</strong> {d.evening}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Edit Itinerary Modal */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Edit saved itinerary"
          onClick={() => setEditing(null)}
        >
          <form
            onSubmit={handleSaveEdit}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-[#E7E5E4] bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#E7E5E4] pb-3">
              <h3 className="font-[family-name:var(--font-display)] text-lg font-bold text-[#1C1917]">
                Edit Itinerary
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#6B7280] hover:bg-[#FAF8F5] cursor-pointer"
                aria-label="Close edit modal"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-[#4B5563]">Trip Title</label>
                <input
                  type="text"
                  value={editing.stayTitle}
                  onChange={(e) =>
                    setEditing({ ...editing, stayTitle: e.target.value })
                  }
                  className="mt-1 h-10 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 text-sm text-[#1C1917]"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-semibold text-[#4B5563]">Check-in</label>
                  <input
                    type="date"
                    value={editing.checkIn}
                    onChange={(e) =>
                      setEditing({ ...editing, checkIn: e.target.value })
                    }
                    className="mt-1 h-10 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-2.5 text-xs text-[#1C1917]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#4B5563]">Check-out</label>
                  <input
                    type="date"
                    value={editing.checkOut}
                    onChange={(e) =>
                      setEditing({ ...editing, checkOut: e.target.value })
                    }
                    className="mt-1 h-10 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-2.5 text-xs text-[#1C1917]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#4B5563]">Travellers</label>
                  <input
                    type="number"
                    min={1}
                    max={12}
                    value={editing.travellers}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        travellers: Math.max(1, Number(e.target.value) || 1),
                      })
                    }
                    className="mt-1 h-10 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-2.5 text-xs text-[#1C1917]"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#4B5563]">Notes / Summary</label>
                <textarea
                  rows={2}
                  value={editing.summary}
                  onChange={(e) =>
                    setEditing({ ...editing, summary: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] p-2.5 text-xs text-[#1C1917]"
                />
              </div>

              {editing.days.map((d, idx) => (
                <div
                  key={d.day}
                  className="rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] p-3"
                >
                  <p className="font-bold text-[#1C1917]">Day {d.day}</p>
                  <input
                    type="text"
                    value={d.title}
                    onChange={(e) => {
                      const nextDays = [...editing.days];
                      nextDays[idx] = { ...d, title: e.target.value };
                      setEditing({ ...editing, days: nextDays });
                    }}
                    className="mt-1.5 h-8 w-full rounded-lg border border-[#E7E5E4] bg-white px-2.5 text-xs text-[#1C1917]"
                  />
                </div>
              ))}
            </div>

            <div className="mt-5 flex gap-2.5">
              <button
                type="submit"
                disabled={savingId === editing.id}
                className="flex h-10 flex-1 items-center justify-center rounded-xl bg-[#E84C3D] text-xs font-bold text-white hover:bg-[#D63D2E] disabled:opacity-60 cursor-pointer"
              >
                {savingId === editing.id ? "Saving..." : "Save Changes"}
              </button>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="flex h-10 items-center justify-center rounded-xl border border-[#E7E5E4] bg-white px-4 text-xs font-semibold text-[#1C1917] cursor-pointer"
              >
                Cancel
              </button>
            </div>
            {editError && (
              <p className="mt-3 rounded-lg bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
                {editError}
              </p>
            )}
          </form>
        </div>
      )}

      {/* Create Itinerary Modal */}
      {creating && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Create saved itinerary"
          onClick={() => setCreating(false)}
        >
          <form
            onSubmit={handleCreateSubmit}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-[#E7E5E4] bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#E7E5E4] pb-3">
              <h3 className="font-[family-name:var(--font-display)] text-lg font-bold text-[#1C1917]">
                Create Saved Itinerary
              </h3>
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#6B7280] hover:bg-[#FAF8F5] cursor-pointer"
                aria-label="Close create modal"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-[#4B5563]">Sanctuary</label>
                <select
                  value={newStayId}
                  onChange={(e) => setNewStayId(e.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 text-xs text-[#1C1917]"
                >
                  {STAY_LISTINGS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title} — {s.location}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-[#4B5563]">Trip Title</label>
                <input
                  type="text"
                  placeholder="e.g. Monsoon Coastal Escape"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 text-sm text-[#1C1917]"
                />
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-semibold text-[#4B5563]">Check-in</label>
                  <input
                    type="date"
                    value={newCheckIn}
                    onChange={(e) => setNewCheckIn(e.target.value)}
                    className="mt-1 h-10 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-2.5 text-xs text-[#1C1917]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#4B5563]">Check-out</label>
                  <input
                    type="date"
                    value={newCheckOut}
                    onChange={(e) => setNewCheckOut(e.target.value)}
                    className="mt-1 h-10 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-2.5 text-xs text-[#1C1917]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#4B5563]">Travellers</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={newTravellers}
                    onChange={(e) =>
                      setNewTravellers(Math.max(1, Number(e.target.value) || 1))
                    }
                    className="mt-1 h-10 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-2.5 text-xs text-[#1C1917]"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[#4B5563]">Notes / Summary</label>
                <textarea
                  rows={2}
                  placeholder="Optional trip focus or preferences..."
                  value={newSummary}
                  onChange={(e) => setNewSummary(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] p-2.5 text-xs text-[#1C1917]"
                />
              </div>
              <div className="rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] p-3 space-y-2">
                <p className="font-bold text-[#1C1917]">Day 1 Plan</p>
                <input
                  type="text"
                  value={newDayTitle}
                  onChange={(e) => setNewDayTitle(e.target.value)}
                  className="h-8 w-full rounded-lg border border-[#E7E5E4] bg-white px-2.5 text-xs text-[#1C1917]"
                />
                <input
                  type="text"
                  value={newDayMorning}
                  onChange={(e) => setNewDayMorning(e.target.value)}
                  className="h-8 w-full rounded-lg border border-[#E7E5E4] bg-white px-2.5 text-xs text-[#1C1917]"
                />
              </div>
            </div>

            {createError && (
              <p className="mt-3 rounded-lg bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
                {createError}
              </p>
            )}

            <div className="mt-5 flex gap-2.5">
              <button
                type="submit"
                disabled={isCreatingSubmitting}
                className="flex h-10 flex-1 items-center justify-center rounded-xl bg-[#E84C3D] text-xs font-bold text-white hover:bg-[#D63D2E] disabled:opacity-60 cursor-pointer"
              >
                {isCreatingSubmitting ? "Creating..." : "Create Itinerary"}
              </button>
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="flex h-10 items-center justify-center rounded-xl border border-[#E7E5E4] bg-white px-4 text-xs font-semibold text-[#1C1917] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation */}
      {confirmDeleteId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Delete saved trip"
          onClick={() => setConfirmDeleteId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl border border-[#E7E5E4] bg-white p-6 shadow-2xl"
          >
            <h3 className="font-[family-name:var(--font-display)] text-lg font-bold text-[#1C1917]">
              Delete this saved trip?
            </h3>
            <p className="mt-1 text-xs text-[#6B7280]">
              This removes the saved itinerary from your dashboard.
            </p>
            {deleteError && (
              <p className="mt-2 rounded-lg bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
                {deleteError}
              </p>
            )}
            <div className="mt-5 flex gap-2.5">
              <button
                type="button"
                disabled={deletingId === confirmDeleteId}
                onClick={async () => {
                  if (!confirmDeleteId) return;
                  setDeleteError(null);
                  try {
                    await onDeleteItinerary(confirmDeleteId);
                    setConfirmDeleteId(null);
                  } catch (err) {
                    setDeleteError(
                      err instanceof Error
                        ? err.message
                        : "Unable to delete itinerary."
                    );
                  }
                }}
                className="flex h-10 flex-1 items-center justify-center rounded-xl bg-[#DC2626] text-xs font-bold text-white hover:bg-[#B91C1C] disabled:opacity-60 cursor-pointer"
              >
                {deletingId === confirmDeleteId ? "Deleting..." : "Delete"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="flex h-10 flex-1 items-center justify-center rounded-xl border border-[#E7E5E4] bg-white text-xs font-semibold text-[#1C1917] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

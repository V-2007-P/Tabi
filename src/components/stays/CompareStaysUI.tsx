"use client";

import { useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowLeftRight,
  ArrowUpRight,
  Check,
  Star,
  X,
} from "lucide-react";
import { STAY_LISTINGS } from "@/data/stays";
import {
  MAX_COMPARE_STAYS,
  useCompareStays,
} from "@/context/CompareStaysContext";
import { useAuth } from "@/context/AuthContext";
import { sanitizeReturnPath } from "@/lib/authIntent";

export function CompareStaysUI() {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const pathname = usePathname();
  const safeReturnTo =
    sanitizeReturnPath(pathname === "/" ? "/#discover" : pathname || "/") ??
    "/#discover";
  const {
    isAuthenticated,
    isAuthLoading,
    requireAuth,
    pendingPostAuthAction,
    consumePendingAction,
  } = useAuth();
  const {
    compareIds,
    compareCount,
    limitNotice,
    removeCompareStay,
    clearCompareStays,
    isCompareModalOpen,
    setIsCompareModalOpen,
  } = useCompareStays();

  useEffect(() => {
    if (!isAuthenticated || isAuthLoading || !pendingPostAuthAction) return;

    if (pendingPostAuthAction.type === "open_compare_modal") {
      const action = consumePendingAction("open_compare_modal");
      if (!action) return;
      queueMicrotask(() => {
        setIsCompareModalOpen(true);
      });
      return;
    }

    if (pendingPostAuthAction.type === "remove_compare") {
      const action = consumePendingAction("remove_compare");
      if (!action) return;
      queueMicrotask(() => {
        removeCompareStay(action.stayId);
      });
      return;
    }

    if (pendingPostAuthAction.type === "clear_compare") {
      const action = consumePendingAction("clear_compare");
      if (!action) return;
      queueMicrotask(() => {
        clearCompareStays();
        setIsCompareModalOpen(false);
      });
    }
  }, [
    isAuthenticated,
    isAuthLoading,
    pendingPostAuthAction,
    consumePendingAction,
    removeCompareStay,
    clearCompareStays,
    setIsCompareModalOpen,
  ]);

  const selectedStays = compareIds
    .map((id) => STAY_LISTINGS.find((stay) => stay.id === id))
    .filter((stay): stay is NonNullable<typeof stay> => Boolean(stay));

  return (
    <>
      {/* 1. Floating / Docked Compare Bar */}
      <AnimatePresence>
        {(compareCount > 0 || limitNotice) && !isCompareModalOpen && (
          <motion.div
            initial={
              prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 18 }
            }
            animate={{ opacity: 1, y: 0 }}
            exit={
              prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 18 }
            }
            transition={{ duration: 0.22 }}
            className="fixed bottom-20 left-4 right-4 z-40 mx-auto max-w-xl sm:bottom-6 sm:left-6 sm:right-auto"
          >
            {limitNotice && (
              <div
                role="status"
                className="mb-2 rounded-full bg-[#1C1917] px-4 py-1.5 text-center text-xs font-medium text-[#FAF8F5] shadow-md"
              >
                {limitNotice}
              </div>
            )}

            {compareCount > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5E0D8] bg-white/95 p-3 text-[#1C1917] shadow-[0_18px_40px_-10px_rgba(28,25,23,0.22)] backdrop-blur-md">
                <div className="flex items-center gap-2.5">
                  <div className="flex -space-x-2">
                    {selectedStays.map((stay) => (
                      <div
                        key={stay.id}
                        className="relative h-9 w-9 overflow-hidden rounded-full border-2 border-white bg-[#EDE6DC] shadow-xs"
                      >
                        <Image
                          src={stay.heroImage}
                          alt={stay.title}
                          fill
                          sizes="40px"
                          className="object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (
                              !requireAuth({
                                type: "remove_compare",
                                returnTo: safeReturnTo,
                                stayId: stay.id,
                              })
                            ) {
                              return;
                            }
                            removeCompareStay(stay.id);
                          }}
                          className="absolute inset-0 flex items-center justify-center bg-black/45 text-white opacity-0 transition-opacity hover:opacity-100 cursor-pointer"
                          aria-label={`Remove ${stay.title} from compare`}
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="text-xs">
                    <p className="font-bold text-[#1C1917]">
                      {compareCount}/{MAX_COMPARE_STAYS} selected
                    </p>
                    <p className="text-[11px] text-[#6B7280]">
                      {compareCount < 2
                        ? "Pick 1 more to compare"
                        : "Ready to compare"}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        !requireAuth({
                          type: "clear_compare",
                          returnTo: safeReturnTo,
                        })
                      ) {
                        return;
                      }
                      clearCompareStays();
                    }}
                    className="rounded-full px-3 py-1.5 text-xs font-semibold text-[#6B7280] transition-colors hover:bg-[#F3EFE8] hover:text-[#1C1917] cursor-pointer"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    disabled={compareCount < 2}
                    onClick={() => {
                      if (
                        !requireAuth({
                          type: "open_compare_modal",
                          returnTo: safeReturnTo,
                        })
                      ) {
                        return;
                      }
                      setIsCompareModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#E84C3D] px-4 py-2 text-xs font-bold text-white shadow-xs transition-colors hover:bg-[#D63D2E] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                    Compare Now
                  </button>
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* 2. Side-by-Side Comparison Modal */}
      <AnimatePresence>
        {isAuthenticated && isCompareModalOpen && selectedStays.length >= 2 && (
          <div className="fixed inset-0 z-[65] flex items-center justify-center p-3 sm:p-6">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: prefersReducedMotion ? 0.1 : 0.2 }}
              onClick={() => setIsCompareModalOpen(false)}
              className="fixed inset-0 bg-[#1C1917]/55 backdrop-blur-xs"
              aria-hidden="true"
            />

            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Compare Stays"
              initial={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, scale: 0.97, y: 12 }
              }
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, scale: 0.97, y: 12 }
              }
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="relative z-10 flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-[#E5E0D8] bg-[#FAF8F5] text-[#1C1917] shadow-2xl"
            >
              {/* Modal Header */}
              <div className="flex items-center justify-between border-b border-[#E5E0D8] bg-white px-5 py-4 sm:px-7">
                <div>
                  <p className="font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-[0.14em] text-[#E84C3D]">
                    SIDE-BY-SIDE COMPARISON
                  </p>
                  <h2 className="font-[family-name:var(--font-display)] text-lg font-bold text-[#1C1917] sm:text-xl">
                    Comparing {selectedStays.length} Stays
                  </h2>
                </div>

                <button
                  type="button"
                  onClick={() => setIsCompareModalOpen(false)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[#6B7280] transition-colors hover:bg-[#F3EFE8] hover:text-[#1C1917] cursor-pointer"
                  aria-label="Close comparison modal"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>

              {/* Scrollable Comparison Grid */}
              <div className="flex-1 overflow-auto p-4 sm:p-6">
                <div
                  className={`grid min-w-[620px] gap-4 ${
                    selectedStays.length === 2 ? "grid-cols-2" : "grid-cols-3"
                  }`}
                >
                  {selectedStays.map((stay) => (
                    <div
                      key={stay.id}
                      className="flex flex-col rounded-2xl border border-[#E5E0D8] bg-white p-4 shadow-2xs"
                    >
                      {/* Photo & Remove */}
                      <div className="relative aspect-[16/10] w-full overflow-hidden rounded-xl bg-[#EDE6DC]">
                        <Image
                          src={stay.heroImage}
                          alt={stay.title}
                          fill
                          sizes="320px"
                          className="object-cover"
                        />
                        <span className="absolute left-2.5 top-2.5 rounded-full bg-white/95 px-2.5 py-0.5 text-[10px] font-semibold text-[#1C1917]">
                          {stay.category} · {stay.badge}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (
                              !requireAuth({
                                type: "remove_compare",
                                returnTo: safeReturnTo,
                                stayId: stay.id,
                              })
                            ) {
                              return;
                            }
                            removeCompareStay(stay.id);
                          }}
                          className="absolute right-2.5 top-2.5 inline-flex h-7 w-7 items-center justify-center rounded-full bg-white/90 text-[#1C1917] shadow-xs hover:bg-[#E84C3D] hover:text-white cursor-pointer"
                          aria-label={`Remove ${stay.title} from comparison`}
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>

                      {/* Title & Location */}
                      <div className="mt-3.5">
                        <h3 className="font-[family-name:var(--font-display)] text-base font-bold text-[#1C1917]">
                          {stay.title}
                        </h3>
                        <p className="mt-0.5 text-xs text-[#6B7280]">
                          {stay.location}
                        </p>
                      </div>

                      {/* Attributes Table */}
                      <dl className="mt-4 divide-y divide-[#E5E0D8] border-t border-[#E5E0D8] text-xs">
                        <div className="flex justify-between py-2.5">
                          <dt className="text-[#6B7280]">Nightly Rate</dt>
                          <dd className="font-bold text-[#E84C3D]">
                            ${stay.pricePerNight} / night
                          </dd>
                        </div>
                        <div className="flex justify-between py-2.5">
                          <dt className="text-[#6B7280]">Rating</dt>
                          <dd className="inline-flex items-center gap-1 font-semibold text-[#1C1917]">
                            <Star
                              className="h-3.5 w-3.5 fill-[#E84C3D] text-[#E84C3D]"
                              aria-hidden="true"
                            />
                            {stay.rating.toFixed(2)} ({stay.reviewCount})
                          </dd>
                        </div>
                        <div className="flex justify-between py-2.5">
                          <dt className="text-[#6B7280]">Capacity</dt>
                          <dd className="font-medium text-[#1C1917]">
                            {stay.maxGuests} Guests · {stay.bedrooms} BR ·{" "}
                            {stay.bathrooms} BA
                          </dd>
                        </div>
                      </dl>

                      {/* Key Amenities */}
                      <div className="mt-3 border-t border-[#E5E0D8] pt-3">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                          Key Amenities
                        </p>
                        <ul className="mt-2 space-y-1.5">
                          {stay.amenities.slice(0, 4).map((amenity) => (
                            <li
                              key={amenity}
                              className="flex items-center gap-1.5 text-xs text-[#4B5563]"
                            >
                              <Check
                                className="h-3.5 w-3.5 shrink-0 text-[#E84C3D]"
                                aria-hidden="true"
                              />
                              <span className="truncate">{amenity}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      {/* View / Book Link */}
                      <Link
                        href={`/stays/${stay.slug}`}
                        onClick={(e) => {
                          setIsCompareModalOpen(false);
                          if (!requireAuth(`/stays/${stay.slug}`)) {
                            e.preventDefault();
                          }
                        }}
                        className="mt-5 inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-[#1C1917] text-xs font-bold text-[#FAF8F5] transition-colors hover:bg-[#E84C3D]"
                      >
                        View &amp; Book Stay
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </div>
                  ))}
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}

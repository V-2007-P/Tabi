"use client";

import { useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowUpRight, Heart, Lock, Trash2, X } from "lucide-react";
import { useSavedStays } from "@/context/SavedStaysContext";
import { useAuth } from "@/context/AuthContext";
import { sanitizeReturnPath } from "@/lib/authIntent";
import { formatPriceDisplay } from "@/lib/dashboardStore";

export function SavedStaysDrawer() {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const pathname = usePathname();
  const safeReturnTo =
    sanitizeReturnPath(pathname === "/" ? "/#discover" : pathname || "/") ??
    "/#discover";
  const {
    isAuthenticated,
    isAuthLoading,
    openAuthModal,
    requireAuth,
    pendingPostAuthAction,
    consumePendingAction,
  } = useAuth();
  const {
    savedItems,
    savedCount,
    isWishlistLoading,
    wishlistError,
    removeSavedStay,
    clearSavedStays,
    isSavedDrawerOpen,
    setIsSavedDrawerOpen,
  } = useSavedStays();

  useEffect(() => {
    if (!isAuthenticated || isAuthLoading || !pendingPostAuthAction) return;

    if (pendingPostAuthAction.type === "open_saved_drawer") {
      const action = consumePendingAction("open_saved_drawer");
      if (!action) return;
      queueMicrotask(() => {
        setIsSavedDrawerOpen(true);
      });
      return;
    }

    if (pendingPostAuthAction.type === "remove_saved") {
      const action = consumePendingAction("remove_saved");
      if (!action) return;
      queueMicrotask(() => {
        void removeSavedStay(action.stayId);
        setIsSavedDrawerOpen(true);
      });
      return;
    }

    if (pendingPostAuthAction.type === "clear_saved") {
      const action = consumePendingAction("clear_saved");
      if (!action) return;
      queueMicrotask(() => {
        void clearSavedStays();
        setIsSavedDrawerOpen(true);
      });
    }
  }, [
    isAuthenticated,
    isAuthLoading,
    pendingPostAuthAction,
    consumePendingAction,
    removeSavedStay,
    clearSavedStays,
    setIsSavedDrawerOpen,
  ]);

  return (
    <AnimatePresence>
      {isSavedDrawerOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-end sm:items-stretch">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0.1 : 0.25 }}
            onClick={() => setIsSavedDrawerOpen(false)}
            className="fixed inset-0 bg-[#1C1917]/40 backdrop-blur-[2px]"
            aria-hidden="true"
          />

          {/* Drawer Panel */}
          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-label="Saved Stays"
            initial={
              prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 24 }
            }
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 24 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 flex h-[85vh] w-full flex-col overflow-hidden rounded-t-3xl border-t border-[#E5E0D8] bg-[#FAF8F5] text-[#1C1917] shadow-2xl sm:h-full sm:max-w-[420px] sm:rounded-none sm:border-l sm:border-t-0"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-[#E5E0D8] bg-white px-5 py-4">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#E84C3D]/10 text-[#E84C3D]">
                  <Heart className="h-4 w-4 fill-[#E84C3D]" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="font-[family-name:var(--font-display)] text-base font-bold text-[#1C1917]">
                    Saved Stays
                  </h2>
                  <p className="text-xs text-[#6B7280]">
                    {savedCount} {savedCount === 1 ? "property" : "properties"} bookmarked
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {isAuthenticated && savedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!requireAuth({ type: "clear_saved", returnTo: safeReturnTo })) {
                        return;
                      }
                      void clearSavedStays();
                    }}
                    className="rounded-full px-3 py-1 text-xs font-semibold text-[#6B7280] transition-colors hover:bg-[#F3EFE8] hover:text-[#E84C3D] cursor-pointer"
                  >
                    Clear all
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsSavedDrawerOpen(false)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#6B7280] transition-colors hover:bg-[#F3EFE8] hover:text-[#1C1917] cursor-pointer"
                  aria-label="Close Saved Stays drawer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5">
              {!isAuthenticated ? (
                <div className="flex h-full flex-col items-center justify-center rounded-2xl border border-[#E5E0D8] bg-white px-6 py-14 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#FAF8F5] text-[#E84C3D] ring-1 ring-[#E5E0D8]">
                    <Lock className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h3 className="mt-4 font-[family-name:var(--font-display)] text-base font-bold text-[#1C1917]">
                    Sign in to manage saved stays
                  </h3>
                  <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-[#6B7280]">
                    Your wishlist is protected. Sign in to view, remove, or clear your saved stays.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setIsSavedDrawerOpen(false);
                      openAuthModal("login", safeReturnTo);
                    }}
                    className="mt-5 inline-flex h-10 items-center justify-center rounded-full bg-[#E84C3D] px-5 text-xs font-bold uppercase tracking-[0.06em] text-white shadow-xs transition-colors hover:bg-[#D63D2E] cursor-pointer"
                  >
                    Sign In
                  </button>
                </div>
              ) : isWishlistLoading ? (
                <div className="space-y-3">
                  {[1, 2].map((n) => (
                    <div
                      key={n}
                      className="h-24 animate-pulse rounded-2xl border border-[#E5E0D8] bg-white"
                    />
                  ))}
                </div>
              ) : savedItems.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center rounded-2xl border border-[#E5E0D8] bg-white px-6 py-14 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#FAF8F5] text-[#E84C3D] ring-1 ring-[#E5E0D8]">
                    <Heart className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h3 className="mt-4 font-[family-name:var(--font-display)] text-base font-bold text-[#1C1917]">
                    No saved stays yet
                  </h3>
                  <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-[#6B7280]">
                    No saved stays yet. Tap the heart icon on any stay to bookmark it.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {wishlistError && (
                    <p role="alert" className="rounded-xl border border-[#DC2626]/25 bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#DC2626]">
                      {wishlistError}
                    </p>
                  )}
                  {savedItems.map((stay) => (
                    <div
                      key={stay.stay_id}
                      className="flex items-center gap-3 rounded-2xl border border-[#E5E0D8] bg-white p-3 shadow-2xs transition-colors hover:border-[#E84C3D]/45"
                    >
                      <Link
                        href={`/stays/${stay.slug}`}
                        onClick={(e) => {
                          setIsSavedDrawerOpen(false);
                          if (!requireAuth(`/stays/${stay.slug}`)) {
                            e.preventDefault();
                          }
                        }}
                        className="relative h-20 w-24 shrink-0 overflow-hidden rounded-xl bg-[#EDE6DC]"
                      >
                        <Image
                          src={stay.hero_image || "/images/dest-beach.jpg"}
                          alt={stay.title}
                          fill
                          sizes="112px"
                          className="object-cover"
                        />
                      </Link>

                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/stays/${stay.slug}`}
                          onClick={(e) => {
                            setIsSavedDrawerOpen(false);
                            if (!requireAuth(`/stays/${stay.slug}`)) {
                              e.preventDefault();
                            }
                          }}
                          className="group inline-flex max-w-full items-center gap-1"
                        >
                          <p className="truncate text-sm font-bold text-[#1C1917] group-hover:text-[#E84C3D]">
                            {stay.title}
                          </p>
                          <ArrowUpRight
                            className="h-3.5 w-3.5 shrink-0 text-[#9CA3AF] group-hover:text-[#E84C3D]"
                            aria-hidden="true"
                          />
                        </Link>
                        <p className="truncate text-xs text-[#6B7280]">
                          {stay.location}
                        </p>
                        {(() => {
                          const p = formatPriceDisplay(
                            stay.price_info,
                            stay.price_per_night,
                            stay.currency || "USD",
                            stay.price_source || "demo"
                          );
                          return (
                            <div className="mt-1.5">
                              <p className="text-xs font-semibold text-[#1C1917]">
                                {p.primary}{" "}
                                <span className="font-normal text-[#6B7280]">/ night</span>
                              </p>
                              {p.secondary && (
                                <p className="text-[10px] text-[#6B7280]">{p.secondary}</p>
                              )}
                            </div>
                          );
                        })()}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          if (
                            !requireAuth({
                              type: "remove_saved",
                              returnTo: safeReturnTo,
                              stayId: stay.stay_id,
                            })
                          ) {
                            return;
                          }
                          void removeSavedStay(stay.stay_id);
                        }}
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#9CA3AF] transition-colors hover:bg-[#FAF8F5] hover:text-[#E84C3D] cursor-pointer"
                        aria-label={`Remove ${stay.title} from saved stays`}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}

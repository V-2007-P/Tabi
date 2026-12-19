"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, Compass, Heart, MapPin, Star, Trash2 } from "lucide-react";
import { useSavedStays } from "@/context/SavedStaysContext";
import type { AuthUser } from "@/context/AuthContext";
import { formatPriceDisplay } from "@/lib/dashboardStore";

interface WishlistSectionProps {
  user: AuthUser;
}

export function WishlistSection({}: WishlistSectionProps) {
  const {
    savedItems,
    isWishlistLoading,
    wishlistError,
    removeSavedStay,
    clearSavedStays,
  } = useSavedStays();

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E84C3D]">
            SAVED SANCTUARIES
          </p>
          <h1 className="mt-1 font-[family-name:var(--font-condensed)] text-3xl text-[#1C1917] sm:text-4xl">
            Wishlist ({savedItems.length})
          </h1>
        </div>
        <div className="flex items-center gap-2">
          {savedItems.length > 0 && (
            <button
              type="button"
              onClick={() => void clearSavedStays()}
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#E7E5E4] bg-white px-4 text-xs font-semibold text-[#6B7280] hover:border-[#DC2626] hover:text-[#DC2626] cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Clear All
            </button>
          )}
          <Link
            href="/#discover"
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#E7E5E4] bg-white px-4 text-xs font-semibold text-[#1C1917] hover:border-[#1C1917]"
          >
            <Compass className="h-3.5 w-3.5 text-[#E84C3D]" aria-hidden="true" />
            Discover More Stays
          </Link>
        </div>
      </div>

      {wishlistError && (
        <p
          role="alert"
          className="rounded-2xl border border-[#DC2626]/25 bg-[#FEF2F2] px-4 py-3 text-xs font-medium text-[#DC2626]"
        >
          {wishlistError}
        </p>
      )}

      {isWishlistLoading ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {[1, 2].map((n) => (
            <div
              key={n}
              className="h-64 animate-pulse rounded-3xl border border-[#E7E5E4] bg-white"
            />
          ))}
        </div>
      ) : savedItems.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[#E7E5E4] bg-white p-10 text-center">
          <Heart className="mx-auto h-8 w-8 text-[#E84C3D]/60" aria-hidden="true" />
          <p className="mt-3 text-sm font-semibold text-[#1C1917]">
            Your wishlist is empty
          </p>
          <p className="mt-1 text-xs text-[#6B7280]">
            Tap the heart icon on any stay in Discovery to save it here.
          </p>
          <Link
            href="/#discover"
            className="mt-4 inline-flex h-10 items-center rounded-full bg-[#E84C3D] px-5 text-xs font-bold text-white hover:bg-[#D63D2E]"
          >
            Browse Stays
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {savedItems.map((stay) => (
            <div
              key={stay.stay_id}
              className="flex flex-col overflow-hidden rounded-3xl border border-[#E7E5E4] bg-white shadow-2xs"
            >
              <div className="relative aspect-[16/10] w-full bg-[#EDE6DC]">
                <Image
                  src={stay.hero_image || "/images/dest-beach.jpg"}
                  alt={stay.title}
                  fill
                  sizes="(max-width: 768px) 100vw, 50vw"
                  className="object-cover"
                />
                <span className="absolute left-3.5 top-3.5 rounded-full bg-white/95 px-3 py-1 text-[11px] font-semibold text-[#1C1917] shadow-xs">
                  {stay.badge}
                </span>
                <button
                  type="button"
                  onClick={() => void removeSavedStay(stay.stay_id)}
                  aria-label={`Remove ${stay.title} from wishlist`}
                  className="absolute right-3.5 top-3.5 inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/95 text-[#E84C3D] shadow-sm transition-transform hover:scale-105 cursor-pointer"
                >
                  <Heart className="h-4 w-4 fill-[#E84C3D]" aria-hidden="true" />
                </button>
              </div>

              <div className="flex flex-1 flex-col justify-between p-5">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="font-[family-name:var(--font-display)] text-base font-bold text-[#1C1917]">
                      {stay.title}
                    </h2>
                    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#1C1917]">
                      <Star className="h-3.5 w-3.5 fill-[#E84C3D] text-[#E84C3D]" aria-hidden="true" />
                      {stay.rating.toFixed(2)}
                    </span>
                  </div>
                  <p className="mt-1 flex items-center gap-1 text-xs text-[#6B7280]">
                    <MapPin className="h-3.5 w-3.5 text-[#E84C3D]" aria-hidden="true" />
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
                      <div className="mt-2">
                        <p className="text-sm font-bold text-[#1C1917]">
                          {p.primary}{" "}
                          <span className="text-xs font-normal text-[#6B7280]">/ night</span>
                        </p>
                        {p.secondary && (
                          <p className="text-[10px] text-[#6B7280]">{p.secondary}</p>
                        )}
                      </div>
                    );
                  })()}
                </div>

                <div className="mt-4 flex items-center gap-2 border-t border-[#E7E5E4] pt-3">
                  <Link
                    href={`/stays/${stay.slug}`}
                    className="inline-flex h-9 flex-1 items-center justify-center gap-1 rounded-xl bg-[#1C1917] text-xs font-semibold text-white transition-colors hover:bg-[#E84C3D]"
                  >
                    Open Property Details
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                  <button
                    type="button"
                    onClick={() => void removeSavedStay(stay.stay_id)}
                    className="inline-flex h-9 items-center gap-1 rounded-xl border border-[#E7E5E4] bg-white px-3 text-xs font-semibold text-[#6B7280] hover:border-[#DC2626] hover:text-[#DC2626] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Remove
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

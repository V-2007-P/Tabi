"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowLeftRight,
  Bath,
  BedDouble,
  CheckCircle2,
  Clock,
  Heart,
  Images,
  Lock,
  MapPin,
  ShieldCheck,
  Sparkles,
  Star,
  Users,
  Wifi,
} from "lucide-react";
import { Container } from "@/components/ui/Container";
import { useSavedStays } from "@/context/SavedStaysContext";
import { useCompareStays } from "@/context/CompareStaysContext";
import { useAuth } from "@/context/AuthContext";
import { formatPriceDisplay } from "@/lib/dashboardStore";
import { fetchStayBySlug } from "@/lib/tabiApi";
import { readBookingDraft } from "@/lib/bookingDraft";
import { GalleryLightbox } from "@/components/stays/GalleryLightbox";
import { BookingSidebarCard } from "@/components/stays/BookingSidebarCard";
import { NearbyPlacesMap } from "@/components/stays/NearbyPlacesMap";
import { GuestReviewsSection } from "@/components/stays/GuestReviewsSection";
import type { StayListing } from "@/data/stays";

interface StayDetailViewProps {
  stay: StayListing;
}

export function StayDetailView({ stay }: StayDetailViewProps) {
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const [livePricing, setLivePricing] = useState<{
    priceInfo?: StayListing["priceInfo"];
    pricePerNight: number;
    currency?: string;
    priceSource?: StayListing["priceSource"];
  } | null>(null);
  const { isSaved, toggleSavedStay, savedCount, setIsSavedDrawerOpen } =
    useSavedStays();
  const { isCompared, toggleCompareStay } = useCompareStays();
  const { isAuthenticated, isAuthLoading, openAuthModal, requireAuth, user } = useAuth();

  useEffect(() => {
    if (isAuthLoading) return;
    let cancelled = false;
    fetchStayBySlug(stay.slug, user?.currencyCode).then((fetched) => {
      if (cancelled || !fetched) return;
      setLivePricing({
        priceInfo: fetched.priceInfo,
        pricePerNight: fetched.pricePerNight,
        currency: fetched.currency,
        priceSource: fetched.priceSource,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [stay.slug, user?.currencyCode, isAuthLoading]);
  const saved = isSaved(stay.id);
  const compared = isCompared(stay.id);

  const uniqueImages = useMemo(
    () => Array.from(new Set([stay.heroImage, ...stay.galleryImages])),
    [stay.heroImage, stay.galleryImages]
  );

  const mainImage = uniqueImages[activeImageIdx] ?? uniqueImages[0];

  const openLightboxAt = (index: number) => {
    setActiveImageIdx(index);
    setIsLightboxOpen(true);
  };

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#1C1917]">
      {/* Clean Top Bar for Details Page */}
      <header className="sticky top-0 z-40 border-b border-[#E5E0D8] bg-[#FAF8F5]/90 backdrop-blur-md">
        <Container className="flex h-16 items-center justify-between sm:h-20">
          <Link
            href="/#discover"
            className="inline-flex items-center gap-2 rounded-full border border-[#E5E0D8] bg-white px-4 py-2 text-xs font-semibold text-[#1C1917] transition-colors hover:border-[#1C1917]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to Stays
          </Link>

          <Link
            href="/"
            className="font-[family-name:var(--font-condensed)] text-2xl tracking-[0.06em] text-[#1C1917] sm:text-[28px]"
          >
            Tabi
          </Link>

          <button
            type="button"
            onClick={() => {
              if (
                !requireAuth({
                  type: "open_saved_drawer",
                  returnTo: `/stays/${stay.slug}`,
                })
              ) {
                return;
              }
              setIsSavedDrawerOpen(true);
            }}
            className="inline-flex items-center gap-2 rounded-full border border-[#E5E0D8] bg-white px-3.5 py-2 text-xs font-semibold text-[#1C1917] transition-colors hover:border-[#E84C3D] cursor-pointer"
            aria-label="Open saved stays"
          >
            <Heart
              className={`h-3.5 w-3.5 ${
                savedCount > 0 ? "fill-[#E84C3D] text-[#E84C3D]" : "text-[#E84C3D]"
              }`}
              aria-hidden="true"
            />
            <span>Saved</span>
            <span className="rounded-full bg-[#F3EFE8] px-1.5 py-0.5 text-[10px] font-bold">
              {savedCount}
            </span>
          </button>
        </Container>
      </header>

      <main className="py-8 sm:py-12">
        <Container>
          {isAuthLoading ? (
            <div className="mx-auto my-8 max-w-xl animate-pulse rounded-3xl border border-[#E5E0D8] bg-white p-8 sm:p-10">
              <div className="mx-auto h-12 w-12 rounded-full bg-[#F3EFE8]" />
              <div className="mx-auto mt-4 h-3 w-40 rounded-full bg-[#F3EFE8]" />
              <div className="mx-auto mt-3 h-8 w-2/3 rounded-xl bg-[#F3EFE8]" />
              <div className="mx-auto mt-4 h-4 w-5/6 rounded-lg bg-[#F3EFE8]" />
            </div>
          ) : !isAuthenticated ? (
            <div className="mx-auto my-8 max-w-xl rounded-3xl border border-[#E5E0D8] bg-white p-8 text-center shadow-[0_20px_50px_-20px_rgba(28,25,23,0.12)] sm:p-10">
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#E84C3D]/10 text-[#E84C3D]">
                <Lock className="h-5 w-5" aria-hidden="true" />
              </span>
              <p className="mt-4 font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E84C3D]">
                MEMBERS-ONLY SANCTUARY ACCESS
              </p>
              <h1 className="mt-1.5 font-[family-name:var(--font-condensed)] text-4xl tracking-[0.02em] text-[#1C1917]">
                {stay.title}
              </h1>
              <p className="mt-1 text-sm text-[#6B7280]">{stay.location}</p>
              <p className="mt-4 text-sm leading-relaxed text-[#4B5563]">
                Sign in or create a free Tabi profile to view the full property
                gallery, room availability, and localized travel preferences.
              </p>
              <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
                <button
                  type="button"
                  onClick={() => {
                    const draft = readBookingDraft(stay.slug);
                    openAuthModal(
                      "login",
                      `/stays/${stay.slug}`,
                      undefined,
                      draft
                        ? {
                            type: "resume_booking",
                            returnTo: `/stays/${stay.slug}`,
                            ...draft,
                          }
                        : undefined
                    );
                  }}
                  className="inline-flex h-11 items-center justify-center rounded-xl bg-[#E84C3D] px-6 text-xs font-bold uppercase tracking-[0.08em] text-white shadow-sm transition-colors hover:bg-[#D63D2E] cursor-pointer"
                >
                  Sign In to Explore
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const draft = readBookingDraft(stay.slug);
                    openAuthModal(
                      "signup",
                      `/stays/${stay.slug}`,
                      undefined,
                      draft
                        ? {
                            type: "resume_booking",
                            returnTo: `/stays/${stay.slug}`,
                            ...draft,
                          }
                        : undefined
                    );
                  }}
                  className="inline-flex h-11 items-center justify-center rounded-xl border border-[#E5E0D8] bg-[#FAF8F5] px-6 text-xs font-bold uppercase tracking-[0.08em] text-[#1C1917] transition-colors hover:border-[#1C1917] cursor-pointer"
                >
                  Create Account
                </button>
              </div>
            </div>
          ) : (
            <>
          {/* Header Metadata */}
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-[#E84C3D] px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-white">
                  {stay.category}
                </span>
                <span className="rounded-full border border-[#E5E0D8] bg-white px-3 py-1 text-[11px] font-semibold text-[#1C1917]">
                  {stay.badge}
                </span>
                <span className="font-[family-name:var(--font-mono)] text-[11px] text-[#6B7280]">
                  {stay.coordinates.lat.toFixed(4)}°, {stay.coordinates.lng.toFixed(4)}°
                </span>
              </div>

              <h1 className="mt-3 font-[family-name:var(--font-condensed)] text-4xl tracking-[0.02em] text-[#1C1917] sm:text-6xl">
                {stay.title}
              </h1>

              <div className="mt-2 flex flex-wrap items-center gap-4 text-sm text-[#4B5563]">
                <span className="inline-flex items-center gap-1.5 font-medium text-[#1C1917]">
                  <MapPin className="h-4 w-4 text-[#E84C3D]" aria-hidden="true" />
                  {stay.location}
                </span>
                <span className="inline-flex items-center gap-1 font-semibold text-[#1C1917]">
                  <Star className="h-4 w-4 fill-[#E84C3D] text-[#E84C3D]" aria-hidden="true" />
                  {stay.rating.toFixed(2)}
                  <span className="font-normal text-[#6B7280]">
                    ({stay.reviewCount} reviews)
                  </span>
                </span>
              </div>
            </div>

            <div className="flex flex-col items-start gap-3 sm:items-end">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => toggleCompareStay(stay.id)}
                  className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    compared
                      ? "border-[#E84C3D] bg-[#E84C3D] text-white"
                      : "border-[#E5E0D8] bg-white text-[#1C1917] hover:border-[#1C1917]"
                  }`}
                  aria-label={compared ? "Remove from compare" : "Add to compare"}
                  aria-pressed={compared}
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{compared ? "Comparing" : "Compare"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => toggleSavedStay(stay.id)}
                  className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    saved
                      ? "border-[#E84C3D] bg-[#E84C3D]/10 text-[#E84C3D]"
                      : "border-[#E5E0D8] bg-white text-[#1C1917] hover:border-[#1C1917]"
                  }`}
                  aria-label={saved ? "Remove from saved stays" : "Save stay"}
                  aria-pressed={saved}
                >
                  <Heart
                    className={`h-4 w-4 ${saved ? "fill-[#E84C3D] text-[#E84C3D]" : ""}`}
                    aria-hidden="true"
                  />
                  <span>{saved ? "Saved" : "Save"}</span>
                </button>
              </div>

              <div className="text-left sm:text-right">
                {(() => {
                  const headerPrice = formatPriceDisplay(
                    livePricing?.priceInfo ?? stay.priceInfo,
                    livePricing?.pricePerNight ?? stay.pricePerNight,
                    livePricing?.currency || stay.currency || "USD",
                    livePricing?.priceSource || stay.priceSource || "demo"
                  );
                  return (
                    <div>
                      <p className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#1C1917] sm:text-3xl">
                        {headerPrice.primary}{" "}
                        <span className="text-sm font-normal text-[#6B7280]">/ night</span>
                      </p>
                      {headerPrice.secondary && (
                        <p className="mt-0.5 text-[11px] text-[#6B7280]">
                          {headerPrice.secondary}
                        </p>
                      )}
                    </div>
                  );
                })()}
                <p className="mt-0.5 text-xs text-[#6B7280]">
                  {stay.checkInOut.cancellation}
                </p>
              </div>
            </div>
          </div>

          {/* Editorial Image Gallery Collage */}
          <div className="mt-6 grid grid-cols-1 gap-3 lg:grid-cols-12">
            <div className="group relative aspect-[16/10] w-full overflow-hidden rounded-2xl bg-[#EDE6DC] lg:col-span-9">
              <button
                type="button"
                onClick={() => openLightboxAt(activeImageIdx)}
                className="relative block h-full w-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E84C3D]"
                aria-label={`Open full-screen gallery for ${stay.title}`}
              >
                <Image
                  src={mainImage}
                  alt={`${stay.title} — photo ${activeImageIdx + 1}`}
                  fill
                  priority
                  sizes="(max-width: 1024px) 100vw, 75vw"
                  className="object-cover transition-transform duration-500 group-hover:scale-[1.02]"
                />
              </button>

              <button
                type="button"
                onClick={() => openLightboxAt(activeImageIdx)}
                className="absolute bottom-3.5 right-3.5 inline-flex items-center gap-2 rounded-full border border-[#E5E0D8] bg-white/95 px-4 py-2 text-xs font-semibold text-[#1C1917] shadow-md backdrop-blur-xs transition-transform duration-200 hover:scale-[1.03] cursor-pointer"
              >
                <Images className="h-3.5 w-3.5 text-[#E84C3D]" aria-hidden="true" />
                <span>View all photos ({uniqueImages.length})</span>
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3 lg:col-span-3 lg:grid-cols-1">
              {uniqueImages.map((imgSrc, idx) => {
                const isActive = idx === activeImageIdx;
                return (
                  <button
                    key={`${imgSrc}-${idx}`}
                    type="button"
                    onClick={() => openLightboxAt(idx)}
                    className={`relative aspect-[4/3] w-full overflow-hidden rounded-xl border-2 transition-all cursor-pointer lg:aspect-[16/10] ${
                      isActive
                        ? "border-[#E84C3D] shadow-md"
                        : "border-transparent opacity-85 hover:opacity-100"
                    }`}
                    aria-label={`Open photo ${idx + 1} of ${stay.title} in lightbox`}
                  >
                    <Image
                      src={imgSrc}
                      alt={`${stay.title} thumbnail ${idx + 1}`}
                      fill
                      sizes="(max-width: 1024px) 33vw, 25vw"
                      className="object-cover transition-transform duration-300 hover:scale-105"
                    />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Two-Column Main Details & Reservation Sidebar */}
          <div className="mt-10 grid grid-cols-1 gap-10 lg:grid-cols-12">
            {/* Left Details Column */}
            <div className="space-y-8 lg:col-span-8">
              {/* Key Specs Strip */}
              <div className="grid grid-cols-2 gap-3 rounded-2xl border border-[#E5E0D8] bg-white p-4 sm:grid-cols-4 sm:p-5">
                <div className="flex items-center gap-2.5">
                  <Users className="h-4 w-4 text-[#E84C3D]" aria-hidden="true" />
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-[#6B7280]">Guests</p>
                    <p className="text-sm font-semibold text-[#1C1917]">{stay.maxGuests} Max</p>
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <BedDouble className="h-4 w-4 text-[#E84C3D]" aria-hidden="true" />
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-[#6B7280]">Bedrooms</p>
                    <p className="text-sm font-semibold text-[#1C1917]">{stay.bedrooms}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <Bath className="h-4 w-4 text-[#E84C3D]" aria-hidden="true" />
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-[#6B7280]">Bathrooms</p>
                    <p className="text-sm font-semibold text-[#1C1917]">{stay.bathrooms}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <Clock className="h-4 w-4 text-[#E84C3D]" aria-hidden="true" />
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-[#6B7280]">Check-in / Out</p>
                    <p className="text-sm font-semibold text-[#1C1917]">
                      {stay.checkInOut.checkIn} / {stay.checkInOut.checkOut}
                    </p>
                  </div>
                </div>
              </div>

              {/* Overview */}
              <section aria-labelledby="overview-heading">
                <h2
                  id="overview-heading"
                  className="font-[family-name:var(--font-display)] text-xl font-bold text-[#1C1917]"
                >
                  About this stay
                </h2>
                <p className="mt-3 text-base leading-relaxed text-[#4B5563]">
                  {stay.detailedDescription}
                </p>

                {/* AI Context Vibe Tags */}
                <div className="mt-4 flex flex-wrap gap-2">
                  {stay.aiContextTags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full bg-[#F3EFE8] px-3 py-1 font-[family-name:var(--font-mono)] text-[11px] text-[#4B5563]"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              </section>

              {/* Highlights */}
              <section className="border-t border-[#E5E0D8] pt-7" aria-labelledby="highlights-heading">
                <h2
                  id="highlights-heading"
                  className="font-[family-name:var(--font-display)] text-xl font-bold text-[#1C1917]"
                >
                  Standout Highlights
                </h2>
                <ul className="mt-3 space-y-2.5">
                  {stay.highlights.map((highlight) => (
                    <li key={highlight} className="flex items-start gap-2.5 text-sm text-[#4B5563]">
                      <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#E84C3D]" aria-hidden="true" />
                      <span>{highlight}</span>
                    </li>
                  ))}
                </ul>
              </section>

              {/* Amenities */}
              <section className="border-t border-[#E5E0D8] pt-7" aria-labelledby="amenities-heading">
                <h2
                  id="amenities-heading"
                  className="font-[family-name:var(--font-display)] text-xl font-bold text-[#1C1917]"
                >
                  Amenities
                </h2>
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {stay.amenities.map((amenity) => (
                    <div
                      key={amenity}
                      className="flex items-center gap-3 rounded-xl border border-[#E5E0D8] bg-white px-4 py-3 text-sm font-medium text-[#1C1917]"
                    >
                      {amenity.toLowerCase().includes("wi-fi") ? (
                        <Wifi className="h-4 w-4 shrink-0 text-[#E84C3D]" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-[#E84C3D]" aria-hidden="true" />
                      )}
                      <span>{amenity}</span>
                    </div>
                  ))}
                </div>
              </section>

              {/* Nearby Places & Interactive Property Map */}
              <NearbyPlacesMap stay={stay} />

              {/* Guest Reviews & Write a Review */}
              <GuestReviewsSection stay={stay} />

              {/* House Rules */}
              <section className="border-t border-[#E5E0D8] pt-7" aria-labelledby="rules-heading">
                <h2
                  id="rules-heading"
                  className="font-[family-name:var(--font-display)] text-xl font-bold text-[#1C1917]"
                >
                  House Rules &amp; Policies
                </h2>
                <ul className="mt-3 space-y-2">
                  {stay.houseRules.map((rule) => (
                    <li key={rule} className="flex items-start gap-2.5 text-sm text-[#4B5563]">
                      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#6B7280]" aria-hidden="true" />
                      <span>{rule}</span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>

            {/* Right Sidebar: Availability, Pricing & Host Card */}
            <aside className="lg:col-span-4">
              <div className="sticky top-24 space-y-5">
                <BookingSidebarCard stay={stay} />

                {/* Host Card */}
                <div className="rounded-2xl border border-[#E5E0D8] bg-white p-5">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs uppercase tracking-wider text-[#6B7280]">Hosted by</p>
                      <p className="mt-0.5 font-[family-name:var(--font-display)] text-base font-bold text-[#1C1917]">
                        {stay.host.name}
                      </p>
                      <p className="text-xs text-[#6B7280]">{stay.host.role}</p>
                    </div>
                    {stay.host.superhost && (
                      <span className="rounded-full bg-[#FAF8F5] px-3 py-1 text-[11px] font-semibold text-[#E84C3D] ring-1 ring-[#E84C3D]/25">
                        Superhost
                      </span>
                    )}
                  </div>
                  <p className="mt-3 border-t border-[#E5E0D8] pt-3 text-xs text-[#4B5563]">
                    Typical response time:{" "}
                    <strong className="text-[#1C1917]">{stay.host.responseTime}</strong>
                  </p>
                </div>
              </div>
            </aside>
          </div>
      <GalleryLightbox
        images={uniqueImages}
        title={stay.title}
        isOpen={isLightboxOpen}
        activeIndex={activeImageIdx}
        onSelectIndex={setActiveImageIdx}
        onClose={() => setIsLightboxOpen(false)}
      />
            </>
          )}
        </Container>
      </main>
    </div>
  );
}

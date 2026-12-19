"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  AnimatePresence,
  motion,
  useAnimationFrame,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from "framer-motion";
import { ArrowRight, ArrowUpRight, Compass, MapPin, Sparkles } from "lucide-react";
import { Container } from "@/components/ui/Container";
import { useAuth } from "@/context/AuthContext";
import type { StayCategory } from "@/data/stays";

interface CollectionItem {
  id: string;
  title: string;
  subtitle: string;
  vibeTag: string;
  countLabel: string;
  image: string;
  category: "All" | StayCategory;
  searchQuery?: string;
}

const COLLECTIONS: CollectionItem[] = [
  {
    id: "coastal-sanctuaries",
    title: "Coastal Sanctuaries",
    subtitle: "Cliffside infinity pools & quiet ocean coves.",
    vibeTag: "Oceanfront & Sun",
    countLabel: "5 Stays",
    image: "/images/stay-bali-villa.jpg",
    category: "Beach",
  },
  {
    id: "high-altitude-escapes",
    title: "High-Altitude Escapes",
    subtitle: "Timber chalets & glacier-view mountain retreats.",
    vibeTag: "Alpine Peaks",
    countLabel: "5 Stays",
    image: "/images/dest-mountains.jpg",
    category: "Alpine",
  },
  {
    id: "slow-architectural-stays",
    title: "Slow Architectural Stays",
    subtitle: "Restored machiyas, lofts & heritage suites.",
    vibeTag: "Design & Craft",
    countLabel: "4 Stays",
    image: "/images/stay-paris-loft.jpg",
    category: "City",
  },
  {
    id: "quiet-workcation-edits",
    title: "Quiet Workcation Edits",
    subtitle: "Fiber-fast retreats built for deep creative focus.",
    vibeTag: "Remote Ready",
    countLabel: "Vibe Edit",
    image: "/images/stay-tokyo-suite.jpg",
    category: "All",
    searchQuery: "quiet-workcation",
  },
  {
    id: "sunset-cliff-villas",
    title: "Sunset Cliff Villas",
    subtitle: "Golden-hour terraces perched above the sea.",
    vibeTag: "Golden Hour",
    countLabel: "Sunset Edit",
    image: "/images/stay-santorini-terrace.jpg",
    category: "Beach",
    searchQuery: "romantic-sunset",
  },
  {
    id: "forest-mist-retreats",
    title: "Forest & Mist Retreats",
    subtitle: "A-frame timber cabins in deep pine valleys.",
    vibeTag: "Pine & Hearth",
    countLabel: "Cabin Edit",
    image: "/images/stay-dolomites-cabin.jpg",
    category: "Alpine",
    searchQuery: "cabin",
  },
  {
    id: "heritage-courtyards",
    title: "Heritage Courtyards",
    subtitle: "Historic quarters & lantern-lit evening lanes.",
    vibeTag: "Old Quarter",
    countLabel: "Cultural",
    image: "/images/dest-city.jpg",
    category: "City",
    searchQuery: "heritage",
  },
  {
    id: "weekend-getaways",
    title: "Weekend Getaways",
    subtitle: "Easy coastal & mountain escapes for 2–3 nights.",
    vibeTag: "Short Escape",
    countLabel: "Short Escapes",
    image: "/images/dest-beach.jpg",
    category: "All",
    searchQuery: "slow-travel",
  },
];

const BRAND_PILLARS = [
  {
    id: "architecture",
    title: "Handpicked Architecture",
    chip: "100% Vetted",
    description:
      "Every stay is vetted for natural light, material craft, and a genuine sense of place—never generic inventory.",
    icon: Compass,
  },
  {
    id: "local-context",
    title: "Local-First Context",
    chip: "Neighborhood Maps",
    description:
      "Walkable neighborhood maps, seasonal timing, and curated dining spots built directly into every listing.",
    icon: MapPin,
  },
  {
    id: "effortless-flow",
    title: "Effortless Trip Flow",
    chip: "Zero Friction",
    description:
      "From saved wishlists and transparent nightly pricing to multi-city route planning in one calm workspace.",
    icon: Sparkles,
  },
] as const;

const TRACK_ITEMS = [...COLLECTIONS, ...COLLECTIONS];

export function TrendingCollectionsSection() {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const { requireAuth } = useAuth();
  const isHoveredRef = useRef(false);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [activePillarId, setActivePillarId] = useState<string | null>(null);
  const [isDesktop, setIsDesktop] = useState(true);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  const progressPct = useMotionValue(-50);
  const trackX = useTransform(progressPct, (v) => `${v}%`);

  // Continuous rightward seamless train loop (-50% -> 0%), pausing smoothly on hover
  useAnimationFrame((_, delta) => {
    if (prefersReducedMotion || isHoveredRef.current) return;
    const step = (50 / 38000) * delta;
    let next = progressPct.get() + step;
    if (next >= 0) {
      next -= 50;
    }
    progressPct.set(next);
  });

  const handleSelectCollection = (collection: CollectionItem) => {
    if (
      !requireAuth({
        type: "apply_filter",
        returnTo: "/#discover",
        category: collection.category,
        ...(collection.searchQuery ? { searchQuery: collection.searchQuery } : {}),
      })
    ) {
      return;
    }
    window.dispatchEvent(
      new CustomEvent("tabi:apply-discovery-filter", {
        detail: {
          category: collection.category,
          searchQuery: collection.searchQuery ?? "",
        },
      })
    );

    const target = document.getElementById("discover");
    target?.scrollIntoView({ behavior: "smooth" });
  };

  const expandedScale = isDesktop ? 1.4 : 1.18;

  return (
    <section
      id="collections"
      className="overflow-x-clip border-t border-[#E5E0D8] bg-[#FAF8F5] py-16 text-[#1C1917] sm:py-24"
      aria-labelledby="collections-heading"
    >
      <Container>
        {/* 1. Trending Collections Header */}
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="font-[family-name:var(--font-mono)] text-xs font-semibold uppercase tracking-[0.14em] text-[#E84C3D]">
              EDITORIAL EDITS
            </p>
            <h2
              id="collections-heading"
              className="mt-2 font-[family-name:var(--font-condensed)] text-4xl tracking-[0.02em] text-[#1C1917] sm:text-5xl"
            >
              TRENDING COLLECTIONS
            </h2>
          </div>
          <p className="max-w-md text-sm text-[#6B7280]">
            Hover any edit to inspect details, or click to filter the discovery
            grid by setting, architecture, or pace.
          </p>
        </div>
      </Container>

      {/* Single-Row Seamless Rightward Train Loop with Generous Vertical Room for 2x Hover */}
      <div
        className="relative mt-2 w-full overflow-x-clip overflow-y-visible py-16 sm:py-24"
        onMouseEnter={() => {
          isHoveredRef.current = true;
        }}
        onMouseLeave={() => {
          isHoveredRef.current = false;
          setHoveredIdx(null);
        }}
      >
        {/* Subtle Edge Fades matching #FAF8F5 */}
        <div
          className="pointer-events-none absolute inset-y-0 left-0 z-20 w-8 bg-gradient-to-r from-[#FAF8F5] to-transparent sm:w-16"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute inset-y-0 right-0 z-20 w-8 bg-gradient-to-l from-[#FAF8F5] to-transparent sm:w-16"
          aria-hidden="true"
        />

        {prefersReducedMotion ? (
          <div className="flex gap-5 overflow-x-auto px-5 py-4 sm:px-8 lg:px-12">
            {COLLECTIONS.map((col) => (
              <button
                key={col.id}
                type="button"
                onClick={() => handleSelectCollection(col)}
                className="group relative aspect-[4/5] w-[240px] shrink-0 overflow-hidden rounded-2xl bg-[#EDE6DC] text-left shadow-sm transition-transform duration-200 hover:-translate-y-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E84C3D] sm:w-[260px]"
              >
                <Image
                  src={col.image}
                  alt={col.title}
                  fill
                  sizes="260px"
                  className="object-cover"
                />
                <div
                  className="absolute inset-0 bg-gradient-to-t from-[#1C1917]/85 via-[#1C1917]/25 to-transparent"
                  aria-hidden="true"
                />
                <span className="absolute left-4 top-4 rounded-full bg-white/95 px-3 py-1 text-[11px] font-semibold text-[#1C1917] shadow-xs">
                  {col.countLabel}
                </span>
                <div className="absolute inset-x-0 bottom-0 p-5 text-white">
                  <h3 className="font-[family-name:var(--font-display)] text-lg font-bold tracking-tight">
                    {col.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-white/85">
                    {col.subtitle}
                  </p>
                </div>
              </button>
            ))}
          </div>
        ) : (
          <motion.div
            style={{ x: trackX }}
            className="flex w-max gap-5 pr-5 will-change-transform"
          >
            {TRACK_ITEMS.map((col, idx) => {
              const isCardHovered = hoveredIdx === idx;
              const isAnyHovered = hoveredIdx !== null;

              return (
                <motion.button
                  key={`${col.id}-${idx}`}
                  type="button"
                  onMouseEnter={() => {
                    isHoveredRef.current = true;
                    setHoveredIdx(idx);
                  }}
                  onMouseLeave={() => {
                    setHoveredIdx((prev) => (prev === idx ? null : prev));
                  }}
                  onFocus={() => {
                    isHoveredRef.current = true;
                    setHoveredIdx(idx);
                  }}
                  onBlur={() => {
                    isHoveredRef.current = false;
                    setHoveredIdx(null);
                  }}
                  onClick={() => handleSelectCollection(col)}
                  animate={{
                    scale: isCardHovered
                      ? expandedScale
                      : isAnyHovered
                        ? 0.96
                        : 1,
                    opacity: isCardHovered ? 1 : isAnyHovered ? 0.65 : 1,
                  }}
                  transition={{
                    type: "spring",
                    stiffness: 240,
                    damping: 24,
                  }}
                  style={{ transformOrigin: "center center" }}
                  className={`group relative aspect-[4/5] w-[210px] shrink-0 overflow-hidden rounded-2xl bg-[#EDE6DC] text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E84C3D] sm:w-[235px] ${
                    isCardHovered
                      ? "z-30 shadow-[0_32px_64px_-12px_rgba(28,25,23,0.45)] ring-2 ring-[#E84C3D]/70"
                      : "z-10 shadow-sm"
                  }`}
                >
                  <Image
                    src={col.image}
                    alt={col.title}
                    fill
                    sizes="420px"
                    className="object-cover"
                  />
                  <div
                    className={`absolute inset-0 transition-opacity duration-300 ${
                      isCardHovered
                        ? "bg-gradient-to-t from-[#1C1917]/95 via-[#1C1917]/40 to-transparent"
                        : "bg-gradient-to-t from-[#1C1917]/85 via-[#1C1917]/20 to-transparent"
                    }`}
                    aria-hidden="true"
                  />

                  {/* Top Badges */}
                  <div className="absolute inset-x-3.5 top-3.5 flex items-center justify-between gap-2">
                    <span className="rounded-full bg-white/95 px-2.5 py-0.5 text-[10px] font-semibold text-[#1C1917] shadow-xs">
                      {col.countLabel}
                    </span>
                    {isCardHovered && (
                      <span className="rounded-full bg-[#E84C3D] px-2.5 py-0.5 font-[family-name:var(--font-mono)] text-[9px] font-semibold uppercase tracking-wider text-white shadow-xs">
                        {col.vibeTag}
                      </span>
                    )}
                  </div>

                  {/* Bottom Editorial Details */}
                  <div className="absolute inset-x-0 bottom-0 p-4 text-white">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-[family-name:var(--font-display)] text-base font-bold tracking-tight">
                        {col.title}
                      </h3>
                      <span
                        className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full backdrop-blur-xs transition-colors ${
                          isCardHovered ? "bg-[#E84C3D]" : "bg-white/15"
                        }`}
                      >
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                    </div>

                    <p className="mt-1 text-[11px] leading-snug text-white/85">
                      {col.subtitle}
                    </p>

                    <AnimatePresence>
                      {isCardHovered && (
                        <motion.div
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: 4 }}
                          transition={{ duration: 0.18 }}
                          className="mt-2.5 inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[10px] font-bold text-[#1C1917]"
                        >
                          <span>Explore Collection</span>
                          <ArrowRight className="h-3 w-3 text-[#E84C3D]" aria-hidden="true" />
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </motion.button>
              );
            })}
          </motion.div>
        )}
      </div>

      {/* 2. Why Tabi / Interactive Layered UI Cards */}
      <Container>
        <div className="mt-4 border-t border-[#E5E0D8] pt-16">
          <div className="max-w-xl">
            <p className="font-[family-name:var(--font-mono)] text-xs font-semibold uppercase tracking-[0.14em] text-[#E84C3D]">
              WHY TABI
            </p>
            <h2 className="mt-2 font-[family-name:var(--font-condensed)] text-3xl tracking-[0.02em] text-[#1C1917] sm:text-4xl">
              DESIGNED FOR THOUGHTFUL TRAVELERS
            </h2>
          </div>

          <div
            className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-3"
            onMouseLeave={() => setActivePillarId(null)}
          >
            {BRAND_PILLARS.map((pillar, idx) => {
              const Icon = pillar.icon;
              const isActive = activePillarId === pillar.id;
              const isAnyActive = activePillarId !== null;

              return (
                <motion.div
                  key={pillar.id}
                  initial={
                    prefersReducedMotion ? false : { opacity: 0, y: 28 }
                  }
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.25 }}
                  transition={{
                    type: "spring",
                    stiffness: 220,
                    damping: 24,
                    delay: prefersReducedMotion ? 0 : idx * 0.08,
                  }}
                  className="relative"
                >
                  {/* Layered Backing Card Offset */}
                  <motion.div
                    aria-hidden="true"
                    animate={
                      prefersReducedMotion
                        ? undefined
                        : {
                            x: isActive ? 8 : 0,
                            y: isActive ? 10 : 0,
                            opacity: isActive ? 1 : 0.4,
                          }
                    }
                    transition={{ type: "spring", stiffness: 260, damping: 24 }}
                    className="pointer-events-none absolute inset-0 rounded-2xl border border-[#E84C3D]/25 bg-[#EDE6DC]"
                  />

                  {/* Foreground Interactive Card */}
                  <motion.button
                    type="button"
                    onMouseEnter={() => setActivePillarId(pillar.id)}
                    onFocus={() => setActivePillarId(pillar.id)}
                    onBlur={() => setActivePillarId(null)}
                    onClick={() => setActivePillarId(pillar.id)}
                    animate={
                      prefersReducedMotion
                        ? undefined
                        : {
                            y: isActive ? -10 : 0,
                            opacity: isAnyActive && !isActive ? 0.78 : 1,
                          }
                    }
                    transition={{ type: "spring", stiffness: 260, damping: 22 }}
                    className={`relative z-10 flex h-full w-full flex-col justify-between overflow-hidden rounded-2xl border bg-white p-6 text-left shadow-2xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E84C3D] ${
                      isActive
                        ? "border-[#E84C3D]/60 shadow-[0_20px_40px_-14px_rgba(28,25,23,0.14)]"
                        : "border-[#E5E0D8]"
                    }`}
                  >
                    {/* Expanding Coral Accent Bar */}
                    <motion.span
                      aria-hidden="true"
                      animate={
                        prefersReducedMotion
                          ? undefined
                          : { scaleX: isActive ? 1 : 0.22 }
                      }
                      transition={{ type: "spring", stiffness: 280, damping: 24 }}
                      style={{ transformOrigin: "left" }}
                      className="absolute inset-x-0 top-0 h-1 bg-[#E84C3D]"
                    />

                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex h-10 w-10 items-center justify-center rounded-xl ring-1 transition-colors ${
                            isActive
                              ? "bg-[#E84C3D] text-white ring-[#E84C3D]"
                              : "bg-[#FAF8F5] text-[#E84C3D] ring-[#E5E0D8]"
                          }`}
                        >
                          <Icon className="h-5 w-5" aria-hidden="true" />
                        </span>

                        <motion.span
                          animate={
                            prefersReducedMotion
                              ? undefined
                              : {
                                  opacity: isActive ? 1 : 0.7,
                                  y: isActive ? 0 : 2,
                                }
                          }
                          className={`rounded-full px-2.5 py-1 font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-wider ${
                            isActive
                              ? "bg-[#E84C3D]/10 text-[#E84C3D]"
                              : "bg-[#FAF8F5] text-[#6B7280]"
                          }`}
                        >
                          {pillar.chip}
                        </motion.span>
                      </div>

                      <h3 className="mt-4 font-[family-name:var(--font-display)] text-base font-bold text-[#1C1917]">
                        {pillar.title}
                      </h3>
                      <p className="mt-2 text-sm leading-relaxed text-[#6B7280]">
                        {pillar.description}
                      </p>
                    </div>
                  </motion.button>
                </motion.div>
              );
            })}
          </div>
        </div>
      </Container>
    </section>
  );
}

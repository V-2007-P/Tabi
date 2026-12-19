"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowLeftRight, ArrowUpDown, ChevronDown, Heart, MapPin, Search, Star, X } from "lucide-react";
import { Container } from "@/components/ui/Container";
import { useSavedStays } from "@/context/SavedStaysContext";
import { useCompareStays } from "@/context/CompareStaysContext";
import { useAuth } from "@/context/AuthContext";
import { formatPriceDisplay } from "@/lib/dashboardStore";
import {
  STAY_LISTINGS,
  type StayCategory,
  type StayListing,
} from "@/data/stays";
import { fetchStays } from "@/lib/tabiApi";

type FilterTab = "All" | StayCategory;
type SortOption = "recommended" | "price_asc" | "price_desc" | "top_rated";

const CATEGORIES: FilterTab[] = ["All", "Beach", "Alpine", "City"];
const PAGE_SIZE = 12;

function extractStateFromLocation(location: string): string {
  const parts = location.split(",").map((p) => p.trim());
  if (parts.length >= 2) {
    return parts[parts.length - 2];
  }
  return location;
}

const SORT_OPTIONS: Array<{ value: SortOption; label: string }> = [
  { value: "recommended", label: "Recommended" },
  { value: "price_asc", label: "Price: Low to High" },
  { value: "price_desc", label: "Price: High to Low" },
  { value: "top_rated", label: "Top Rated" },
];

export function DiscoveryGrid() {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const [stays, setStays] = useState<StayListing[]>(STAY_LISTINGS);
  const [activeCategory, setActiveCategory] = useState<FilterTab>("All");
  const [selectedState, setSelectedState] = useState<string>("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortOption>("recommended");
  const [visibleCount, setVisibleCount] = useState<number>(PAGE_SIZE);
  const { isSaved, toggleSavedStay, savedCount, setIsSavedDrawerOpen } =
    useSavedStays();
  const { isCompared, toggleCompareStay } = useCompareStays();
  const { user, isAuthenticated, isAuthLoading, requireAuth, pendingPostAuthAction, consumePendingAction } = useAuth();

  useEffect(() => {
    let active = true;
    fetchStays({ currency: user?.currencyCode }).then((liveStays) => {
      if (active && liveStays.length > 0) {
        setStays(liveStays);
      }
    });
    return () => {
      active = false;
    };
  }, [user?.currencyCode]);

  useEffect(() => {
    const handleApplyFilter = (event: Event) => {
      const detail = (
        event as CustomEvent<{ category?: FilterTab; searchQuery?: string }>
      ).detail;
      if (!detail) return;
      if (detail.category) {
        setActiveCategory(detail.category);
        setVisibleCount(PAGE_SIZE);
      }
      if (typeof detail.searchQuery === "string") {
        setSearchQuery(detail.searchQuery);
        setVisibleCount(PAGE_SIZE);
      }
    };

    window.addEventListener("tabi:apply-discovery-filter", handleApplyFilter);
    return () => {
      window.removeEventListener(
        "tabi:apply-discovery-filter",
        handleApplyFilter
      );
    };
  }, []);

  // Restore Discovery, Save, Compare, or Saved Drawer actions queued prior to login
  useEffect(() => {
    if (!isAuthenticated || isAuthLoading || !pendingPostAuthAction) return;

    if (pendingPostAuthAction.type === "apply_filter") {
      const action = consumePendingAction("apply_filter");
      if (!action) return;
      queueMicrotask(() => {
        if (action.category) {
          setActiveCategory(action.category);
        }
        if (typeof action.state === "string") {
          setSelectedState(action.state || "All");
        }
        if (typeof action.searchQuery === "string") {
          setSearchQuery(action.searchQuery);
        }
        if (action.sortBy) {
          setSortBy(action.sortBy);
        }
        setVisibleCount(PAGE_SIZE);
        document.getElementById("discover")?.scrollIntoView({ behavior: "smooth" });
      });
      return;
    }

    if (pendingPostAuthAction.type === "toggle_save") {
      const action = consumePendingAction("toggle_save");
      if (!action) return;
      queueMicrotask(() => {
        toggleSavedStay(action.stayId);
      });
      return;
    }

    if (pendingPostAuthAction.type === "toggle_compare") {
      const action = consumePendingAction("toggle_compare");
      if (!action) return;
      queueMicrotask(() => {
        toggleCompareStay(action.stayId);
      });
    }
  }, [
    isAuthenticated,
    isAuthLoading,
    pendingPostAuthAction,
    consumePendingAction,
    toggleSavedStay,
    toggleCompareStay,
  ]);

  const stateOptions = useMemo(() => {
    const unique = Array.from(
      new Set(stays.map((s) => extractStateFromLocation(s.location)))
    ).sort((a, b) => a.localeCompare(b));
    return unique;
  }, [stays]);

  const trimmedQuery = searchQuery.trim();

  const filteredAndSorted = useMemo(() => {
    const byCategory =
      activeCategory === "All"
        ? stays
        : stays.filter((s) => s.category === activeCategory);

    const byState =
      selectedState === "All"
        ? byCategory
        : byCategory.filter(
            (s) => extractStateFromLocation(s.location) === selectedState
          );

    const normalized = trimmedQuery.toLowerCase();
    const matched = normalized
      ? byState.filter((stay) => {
          const haystack = [
            stay.title,
            stay.location,
            stay.category,
            stay.badge,
            stay.shortSummary,
            ...stay.aiContextTags,
          ]
            .join(" ")
            .toLowerCase();
          return haystack.includes(normalized);
        })
      : byState;

    if (sortBy === "recommended") {
      return matched;
    }

    return [...matched].sort((a, b) => {
      if (sortBy === "price_asc") {
        return a.pricePerNight - b.pricePerNight;
      }
      if (sortBy === "price_desc") {
        return b.pricePerNight - a.pricePerNight;
      }
      // top_rated: highest rating, tie-broken by reviewCount
      if (b.rating !== a.rating) {
        return b.rating - a.rating;
      }
      return b.reviewCount - a.reviewCount;
    });
  }, [stays, activeCategory, selectedState, trimmedQuery, sortBy]);

  const visibleStays = useMemo(
    () => filteredAndSorted.slice(0, visibleCount),
    [filteredAndSorted, visibleCount]
  );

  const getCategoryCount = (cat: FilterTab) =>
    cat === "All"
      ? stays.length
      : stays.filter((s) => s.category === cat).length;

  const handleResetFilters = () => {
    if (
      !requireAuth({
        type: "apply_filter",
        returnTo: "/#discover",
        category: "All",
        state: "All",
        searchQuery: "",
        sortBy: "recommended",
      })
    ) {
      return;
    }
    setSearchQuery("");
    setActiveCategory("All");
    setSelectedState("All");
    setSortBy("recommended");
    setVisibleCount(PAGE_SIZE);
  };

  const countLabel =
    visibleStays.length < filteredAndSorted.length
      ? `${visibleStays.length} of ${filteredAndSorted.length} stays`
      : `${filteredAndSorted.length} ${
          filteredAndSorted.length === 1 ? "stay" : "stays"
        }`;

  return (
    <section
      id="discover"
      className="bg-[#FAF8F5] py-16 text-[#1C1917] sm:py-24"
      aria-labelledby="discover-heading"
    >
      <Container>
        {/* Header & Category Tabs */}
        <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
          <div>
            <p className="font-[family-name:var(--font-mono)] text-xs font-semibold uppercase tracking-[0.14em] text-[#E84C3D]">
              CURATED DISCOVERY
            </p>
            <h2
              id="discover-heading"
              className="mt-2 font-[family-name:var(--font-condensed)] text-4xl tracking-[0.02em] text-[#1C1917] sm:text-5xl"
            >
              DESTINATIONS &amp; SIGNATURE STAYS
            </h2>
          </div>

          <div
            className="flex flex-wrap gap-2"
            role="tablist"
            aria-label="Filter stays by category"
          >
            {CATEGORIES.map((category) => {
              const active = activeCategory === category;
              const count = getCategoryCount(category);
              return (
                <button
                  key={category}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    if (
                      !requireAuth({
                        type: "apply_filter",
                        returnTo: "/#discover",
                        category,
                        ...(selectedState !== "All" ? { state: selectedState } : {}),
                        ...(searchQuery.trim() ? { searchQuery: searchQuery.trim() } : {}),
                        sortBy,
                      })
                    ) {
                      return;
                    }
                    setActiveCategory(category);
                    setVisibleCount(PAGE_SIZE);
                  }}
                  className={`relative inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? "text-white"
                      : "border border-[#E5E0D8] bg-white text-[#4B5563] hover:border-[#1C1917] hover:text-[#1C1917]"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="discovery-active-pill"
                      transition={
                        prefersReducedMotion
                          ? { duration: 0 }
                          : { type: "spring", stiffness: 360, damping: 30 }
                      }
                      className="absolute inset-0 rounded-full bg-[#E84C3D] shadow-sm"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10">{category}</span>
                  <span
                    className={`relative z-10 rounded-full px-1.5 py-0.5 text-[10px] ${
                      active
                        ? "bg-white/20 text-white"
                        : "bg-[#F3EFE8] text-[#6B7280]"
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Search & Sort Toolbar */}
        <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          {/* Live Search Input */}
          <div className="relative flex-1 sm:max-w-md">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]"
              aria-hidden="true"
            />
            <label htmlFor="stays-search" className="sr-only">
              Search stays by place, city, or vibe
            </label>
            <input
              id="stays-search"
              type="text"
              value={searchQuery}
              onChange={(e) => {
                const nextQuery = e.target.value;
                if (
                  !requireAuth({
                    type: "apply_filter",
                    returnTo: "/#discover",
                    category: activeCategory,
                    ...(selectedState !== "All" ? { state: selectedState } : {}),
                    ...(nextQuery.trim() ? { searchQuery: nextQuery.trim() } : {}),
                    sortBy,
                  })
                ) {
                  return;
                }
                setSearchQuery(nextQuery);
                setVisibleCount(PAGE_SIZE);
              }}
              placeholder="Search by state, city, or vibe (e.g. Munnar, Heritage, Goa)..."
              className="h-11 w-full rounded-full border border-[#E5E0D8] bg-white pl-10 pr-10 text-sm text-[#1C1917] placeholder-[#9CA3AF] shadow-2xs transition-colors focus:border-[#E84C3D] focus:outline-none"
            />
            {searchQuery.length > 0 && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-[#6B7280] transition-colors hover:bg-[#F3EFE8] hover:text-[#1C1917] cursor-pointer"
                aria-label="Clear search"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Result Count + Sort Selector */}
          <div className="flex flex-wrap items-center justify-between gap-4 sm:justify-end">
            <p
              role="status"
              className="text-xs font-medium text-[#6B7280]"
            >
              Showing <strong className="text-[#1C1917]">{countLabel}</strong>
              {trimmedQuery ? (
                <>
                  {" "}
                  for <strong className="text-[#1C1917]">&ldquo;{trimmedQuery}&rdquo;</strong>
                </>
              ) : null}
            </p>

            <div className="relative inline-flex items-center">
              <MapPin
                className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#E84C3D]"
                aria-hidden="true"
              />
              <label htmlFor="stays-state-filter" className="sr-only">
                Filter by Indian state or territory
              </label>
              <select
                id="stays-state-filter"
                value={selectedState}
                onChange={(e) => {
                  const nextState = e.target.value;
                  if (
                    !requireAuth({
                      type: "apply_filter",
                      returnTo: "/#discover",
                      category: activeCategory,
                      state: nextState,
                      ...(searchQuery.trim() ? { searchQuery: searchQuery.trim() } : {}),
                      sortBy,
                    })
                  ) {
                    return;
                  }
                  setSelectedState(nextState);
                  setVisibleCount(PAGE_SIZE);
                }}
                className="h-10 max-w-[190px] appearance-none rounded-full border border-[#E5E0D8] bg-white pl-9 pr-8 text-xs font-semibold text-[#1C1917] shadow-2xs transition-colors hover:border-[#1C1917] focus:border-[#E84C3D] focus:outline-none cursor-pointer"
              >
                <option value="All">All States ({stateOptions.length})</option>
                {stateOptions.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B7280]"
                aria-hidden="true"
              />
            </div>

            <div className="relative inline-flex items-center">
              <ArrowUpDown
                className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#E84C3D]"
                aria-hidden="true"
              />
              <label htmlFor="stays-sort" className="sr-only">
                Sort stays
              </label>
              <select
                id="stays-sort"
                value={sortBy}
                onChange={(e) => {
                  const nextSort = e.target.value as SortOption;
                  if (
                    !requireAuth({
                      type: "apply_filter",
                      returnTo: "/#discover",
                      category: activeCategory,
                      ...(selectedState !== "All" ? { state: selectedState } : {}),
                      ...(searchQuery.trim() ? { searchQuery: searchQuery.trim() } : {}),
                      sortBy: nextSort,
                    })
                  ) {
                    return;
                  }
                  setSortBy(nextSort);
                }}
                className="h-10 appearance-none rounded-full border border-[#E5E0D8] bg-white pl-9 pr-9 text-xs font-semibold text-[#1C1917] shadow-2xs transition-colors hover:border-[#1C1917] focus:border-[#E84C3D] focus:outline-none cursor-pointer"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B7280]"
                aria-hidden="true"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                if (
                  !requireAuth({
                    type: "open_saved_drawer",
                    returnTo: "/#discover",
                  })
                ) {
                  return;
                }
                setIsSavedDrawerOpen(true);
              }}
              className="inline-flex h-10 items-center gap-2 rounded-full border border-[#E5E0D8] bg-white px-4 text-xs font-semibold text-[#1C1917] shadow-2xs transition-colors hover:border-[#E84C3D] cursor-pointer"
              aria-label="Open saved stays"
            >
              <Heart
                className={`h-3.5 w-3.5 ${
                  savedCount > 0
                    ? "fill-[#E84C3D] text-[#E84C3D]"
                    : "text-[#E84C3D]"
                }`}
                aria-hidden="true"
              />
              <span>Saved</span>
              <span className="rounded-full bg-[#F3EFE8] px-1.5 py-0.5 text-[10px] font-bold text-[#1C1917]">
                {savedCount}
              </span>
            </button>
          </div>
        </div>

        {/* Grid or Empty State */}
        {filteredAndSorted.length === 0 ? (
          <div
            id="stays"
            className="mt-10 flex flex-col items-center justify-center rounded-2xl border border-[#E5E0D8] bg-white px-6 py-16 text-center"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#FAF8F5] text-[#E84C3D] ring-1 ring-[#E5E0D8]">
              <Search className="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 className="mt-4 font-[family-name:var(--font-display)] text-lg font-bold text-[#1C1917]">
              No matching stays found
            </h3>
            <p className="mt-1.5 max-w-md text-sm text-[#6B7280]">
              We couldn&apos;t find any stays matching{" "}
              {trimmedQuery ? `"${trimmedQuery}"` : "your current selection"}
              {activeCategory !== "All" ? ` in ${activeCategory}` : ""}.
            </p>
            <button
              type="button"
              onClick={handleResetFilters}
              className="mt-5 inline-flex h-10 items-center justify-center rounded-full bg-[#E84C3D] px-5 text-xs font-bold uppercase tracking-[0.06em] text-white shadow-xs transition-colors hover:bg-[#D63D2E] cursor-pointer"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <>
          <div
            id="stays"
            className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3"
          >
            {visibleStays.map((item, idx) => {
              const saved = isSaved(item.id);
              const compared = isCompared(item.id);
              return (
                <motion.div
                  key={item.id}
                  initial={
                    prefersReducedMotion ? false : { opacity: 0, y: 18 }
                  }
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: "some" }}
                  transition={{
                    duration: prefersReducedMotion ? 0 : 0.4,
                    delay: prefersReducedMotion ? 0 : (idx % 3) * 0.06,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  whileHover={prefersReducedMotion ? undefined : { y: -4 }}
                >
                  <Link
                    href={`/stays/${item.slug}`}
                    onClick={(e) => {
                      if (!requireAuth(`/stays/${item.slug}`)) {
                        e.preventDefault();
                      }
                    }}
                    className="group block rounded-2xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E84C3D] focus-visible:ring-offset-4 focus-visible:ring-offset-[#FAF8F5]"
                  >
                    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-[#EDE6DC]">
                      <Image
                        src={item.heroImage}
                        alt={item.title}
                        fill
                        sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                        className="object-cover transition-transform duration-500 ease-out group-hover:scale-105"
                      />
                    <span className="absolute left-3.5 top-3.5 rounded-full bg-white/95 px-3 py-1 text-[11px] font-semibold text-[#1C1917] shadow-sm">
                      {item.badge}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (
                          !requireAuth({
                            type: "toggle_save",
                            returnTo: "/#discover",
                            stayId: item.id,
                          })
                        ) {
                          return;
                        }
                        toggleSavedStay(item.id);
                      }}
                      className="absolute right-3.5 top-3.5 z-10 inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-[#1C1917] shadow-sm backdrop-blur-xs transition-transform duration-200 hover:scale-105 active:scale-95 cursor-pointer"
                      aria-label={saved ? "Remove from saved stays" : "Save stay"}
                      aria-pressed={saved}
                    >
                      <Heart
                        className={`h-4 w-4 transition-colors ${
                          saved
                            ? "fill-[#E84C3D] text-[#E84C3D]"
                            : "text-[#1C1917]"
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                  </div>

                <div className="mt-3.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate font-[family-name:var(--font-display)] text-base font-bold text-[#1C1917]">
                      {item.title}
                    </h3>
                    <p className="mt-0.5 flex items-center gap-1 truncate text-sm text-[#6B7280]">
                      <MapPin
                        className="h-3.5 w-3.5 shrink-0 text-[#E84C3D]"
                        aria-hidden="true"
                      />
                      <span className="truncate">{item.location}</span>
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1 text-sm font-semibold text-[#1C1917]">
                    <Star
                      className="h-3.5 w-3.5 fill-[#E84C3D] text-[#E84C3D]"
                      aria-hidden="true"
                    />
                    <span>{item.rating.toFixed(2)}</span>
                    <span className="text-xs font-normal text-[#6B7280]">
                      ({item.reviewCount})
                    </span>
                  </div>
                </div>

                <p className="mt-1.5 line-clamp-1 text-xs text-[#6B7280]">
                  {item.shortSummary}
                </p>

                <div className="mt-2 flex items-center justify-between gap-2">
                  {(() => {
                    const p = formatPriceDisplay(
                      item.priceInfo,
                      item.pricePerNight,
                      item.currency || "USD",
                      item.priceSource || "demo"
                    );
                    return (
                      <div>
                        <p className="text-sm font-semibold text-[#1C1917]">
                          {p.primary}{" "}
                          <span className="font-normal text-[#6B7280]">/ night</span>
                        </p>
                        {p.secondary && (
                          <p className="text-[10px] text-[#6B7280]">{p.secondary}</p>
                        )}
                      </div>
                    );
                  })()}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (
                        !requireAuth({
                          type: "toggle_compare",
                          returnTo: "/#discover",
                          stayId: item.id,
                        })
                      ) {
                        return;
                      }
                      toggleCompareStay(item.id);
                    }}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                      compared
                        ? "border-[#E84C3D] bg-[#E84C3D] text-white"
                        : "border-[#E5E0D8] bg-white text-[#4B5563] hover:border-[#1C1917] hover:text-[#1C1917]"
                    }`}
                    aria-label={compared ? `Remove ${item.title} from compare` : `Compare ${item.title}`}
                    aria-pressed={compared}
                  >
                    <ArrowLeftRight className="h-3 w-3" aria-hidden="true" />
                    <span>{compared ? "Comparing" : "Compare"}</span>
                  </button>
                </div>
              </Link>
                </motion.div>
              );
            })}
          </div>
          {visibleStays.length < filteredAndSorted.length && (
            <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  if (!requireAuth("/#discover")) return;
                  setVisibleCount((prev) =>
                    Math.min(prev + PAGE_SIZE, filteredAndSorted.length)
                  );
                }}
                className="inline-flex h-11 items-center justify-center rounded-full bg-[#1C1917] px-6 text-xs font-bold uppercase tracking-[0.08em] text-white shadow-sm transition-colors hover:bg-[#E84C3D] cursor-pointer"
              >
                Show {Math.min(PAGE_SIZE, filteredAndSorted.length - visibleStays.length)} More Stays ({filteredAndSorted.length - visibleStays.length} remaining)
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!requireAuth("/#discover")) return;
                  setVisibleCount(filteredAndSorted.length);
                }}
                className="inline-flex h-11 items-center justify-center rounded-full border border-[#E5E0D8] bg-white px-5 text-xs font-semibold text-[#1C1917] transition-colors hover:border-[#1C1917] cursor-pointer"
              >
                View All {filteredAndSorted.length}
              </button>
            </div>
          )}
          </>
        )}
      </Container>
    </section>
  );
}

"use client";

import { useMemo, useState } from "react";
import {
  Coffee,
  Compass,
  Eye,
  Home,
  MapPin,
  Navigation,
} from "lucide-react";
import type { StayListing } from "@/data/stays";

type SpotCategory = "All" | "Dining & Cafes" | "Sightseeing" | "Experiences";

interface NearbySpot {
  id: string;
  name: string;
  category: Exclude<SpotCategory, "All">;
  distance: string;
  duration: string;
  description: string;
  x: number; // percentage 14..86
  y: number; // percentage 16..82
}

const SPOT_CATEGORIES: SpotCategory[] = [
  "All",
  "Dining & Cafes",
  "Sightseeing",
  "Experiences",
];

const PIN_POSITIONS: Array<{ x: number; y: number }> = [
  { x: 24, y: 28 },
  { x: 76, y: 26 },
  { x: 22, y: 52 },
  { x: 78, y: 54 },
  { x: 52, y: 20 },
];

function classifyActivity(title: string): Exclude<SpotCategory, "All"> {
  const lower = title.toLowerCase();
  if (
    lower.includes("dinner") ||
    lower.includes("cafe") ||
    lower.includes("coffee") ||
    lower.includes("wine") ||
    lower.includes("fondue") ||
    lower.includes("matcha") ||
    lower.includes("market") ||
    lower.includes("lunch") ||
    lower.includes("bistro") ||
    lower.includes("izakaya")
  ) {
    return "Dining & Cafes";
  }
  if (
    lower.includes("surf") ||
    lower.includes("kayak") ||
    lower.includes("sail") ||
    lower.includes("snorkel") ||
    lower.includes("paragliding") ||
    lower.includes("boat") ||
    lower.includes("paddle") ||
    lower.includes("workshop") ||
    lower.includes("soak") ||
    lower.includes("springs")
  ) {
    return "Experiences";
  }
  return "Sightseeing";
}

function SpotCategoryIcon({
  category,
  className = "h-3.5 w-3.5",
}: {
  category: Exclude<SpotCategory, "All">;
  className?: string;
}) {
  if (category === "Dining & Cafes") {
    return <Coffee className={className} aria-hidden="true" />;
  }
  if (category === "Sightseeing") {
    return <Eye className={className} aria-hidden="true" />;
  }
  return <Compass className={className} aria-hidden="true" />;
}

interface NearbyPlacesMapProps {
  stay: StayListing;
}

export function NearbyPlacesMap({ stay }: NearbyPlacesMapProps) {
  const [activeCategory, setActiveCategory] = useState<SpotCategory>("All");

  const spots = useMemo<NearbySpot[]>(() => {
    const areaName = stay.location.split(",")[0]?.trim() || "Neighborhood";

    const fromActivities: NearbySpot[] = stay.suggestedActivities.map(
      (act, idx) => {
        const category = classifyActivity(act.title);
        const pos = PIN_POSITIONS[idx % PIN_POSITIONS.length];
        return {
          id: `spot-act-${idx}`,
          name: act.title,
          category,
          distance: act.distance,
          duration: act.duration,
          description: `Curated ${category.toLowerCase()} highlight in ${areaName} (${act.duration}).`,
          x: pos.x,
          y: pos.y,
        };
      }
    );

    const hasDining = fromActivities.some((s) => s.category === "Dining & Cafes");
    const hasSight = fromActivities.some((s) => s.category === "Sightseeing");
    const hasExp = fromActivities.some((s) => s.category === "Experiences");

    const extras: NearbySpot[] = [];
    if (!hasDining) {
      extras.push({
        id: "spot-extra-dining",
        name: `${areaName} Artisan Roastery & Bakery`,
        category: "Dining & Cafes",
        distance: "6 min walk",
        duration: "1 hour",
        description: `Morning espresso, sourdough, and local seasonal plates near ${stay.title}.`,
        x: PIN_POSITIONS[3].x,
        y: PIN_POSITIONS[3].y,
      });
    }
    if (!hasSight) {
      extras.push({
        id: "spot-extra-sight",
        name: `${areaName} Panoramic Overlook`,
        category: "Sightseeing",
        distance: "10 min walk",
        duration: "1.5 hours",
        description: `Quiet golden-hour viewpoint overlooking the ${areaName} landscape.`,
        x: PIN_POSITIONS[4].x,
        y: PIN_POSITIONS[4].y,
      });
    }
    if (!hasExp) {
      extras.push({
        id: "spot-extra-exp",
        name: `${areaName} Guided Heritage Walk`,
        category: "Experiences",
        distance: "8 min walk",
        duration: "2 hours",
        description: `Local architecture, craft studios, and hidden lanes around ${areaName}.`,
        x: PIN_POSITIONS[4].x,
        y: PIN_POSITIONS[4].y,
      });
    }

    return [...fromActivities, ...extras];
  }, [stay]);

  const filteredSpots = useMemo(() => {
    if (activeCategory === "All") return spots;
    return spots.filter((spot) => spot.category === activeCategory);
  }, [spots, activeCategory]);

  const [selectedSpotId, setSelectedSpotId] = useState<string>(
    () => spots[0]?.id ?? ""
  );

  const activeSpot =
    filteredSpots.find((s) => s.id === selectedSpotId) ?? filteredSpots[0] ?? null;

  return (
    <section
      className="border-t border-[#E5E0D8] pt-7"
      aria-labelledby="nearby-map-heading"
    >
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="font-[family-name:var(--font-mono)] text-[11px] font-semibold uppercase tracking-[0.14em] text-[#E84C3D]">
            NEIGHBORHOOD &amp; LOCATION
          </p>
          <h2
            id="nearby-map-heading"
            className="mt-1 font-[family-name:var(--font-display)] text-xl font-bold text-[#1C1917]"
          >
            Nearby Places &amp; Property Map
          </h2>
        </div>

        {/* Category Filter Pills */}
        <div
          className="flex flex-wrap gap-1.5"
          role="tablist"
          aria-label="Filter nearby places"
        >
          {SPOT_CATEGORIES.map((category) => {
            const active = activeCategory === category;
            return (
              <button
                key={category}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setActiveCategory(category);
                  const firstMatch =
                    category === "All"
                      ? spots[0]
                      : spots.find((s) => s.category === category);
                  if (firstMatch) {
                    setSelectedSpotId(firstMatch.id);
                  }
                }}
                className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                  active
                    ? "bg-[#E84C3D] text-white"
                    : "border border-[#E5E0D8] bg-white text-[#4B5563] hover:border-[#1C1917] hover:text-[#1C1917]"
                }`}
              >
                {category}
              </button>
            );
          })}
        </div>
      </div>

      {/* Interactive Stylized Map */}
      <div className="relative mt-5 h-[320px] w-full overflow-hidden rounded-2xl border border-[#E5E0D8] bg-[#F3EFE8] sm:h-[360px]">
        {/* Editorial Cartographic Grid & Topographic Rings */}
        <svg
          viewBox="0 0 800 400"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 h-full w-full"
          aria-hidden="true"
        >
          {/* Subtle Street / Meridian Grid */}
          <g stroke="#E2DBD0" strokeWidth="1">
            <line x1="160" y1="0" x2="160" y2="400" />
            <line x1="320" y1="0" x2="320" y2="400" />
            <line x1="480" y1="0" x2="480" y2="400" />
            <line x1="640" y1="0" x2="640" y2="400" />
            <line x1="0" y1="100" x2="800" y2="100" />
            <line x1="0" y1="200" x2="800" y2="200" />
            <line x1="0" y1="300" x2="800" y2="300" />
          </g>

          {/* Stylized Topographic Radius Rings around Property (50%, 50%) */}
          <circle
            cx="400"
            cy="200"
            r="78"
            fill="none"
            stroke="#DFD6C7"
            strokeWidth="1.2"
            strokeDasharray="4 4"
          />
          <circle
            cx="400"
            cy="200"
            r="148"
            fill="none"
            stroke="#DFD6C7"
            strokeWidth="1.2"
            strokeDasharray="4 4"
          />

          {/* Connector Line from Property (50%, 50%) to Active Spot */}
          {activeSpot && (
            <line
              x1="400"
              y1="200"
              x2={(activeSpot.x / 100) * 800}
              y2={(activeSpot.y / 100) * 400}
              stroke="#E84C3D"
              strokeWidth="2.2"
              strokeDasharray="6 5"
            />
          )}
        </svg>

        {/* Top-Left Coordinate Pill */}
        <div className="absolute left-3.5 top-3.5 z-10 inline-flex items-center gap-2 rounded-full border border-[#E5E0D8] bg-white/95 px-3 py-1.5 text-[11px] font-medium text-[#1C1917] shadow-2xs backdrop-blur-xs">
          <MapPin className="h-3.5 w-3.5 text-[#E84C3D]" aria-hidden="true" />
          <span className="max-w-[160px] truncate font-semibold sm:max-w-none">
            {stay.location}
          </span>
          <span className="hidden font-[family-name:var(--font-mono)] text-[10px] text-[#6B7280] sm:inline">
            {stay.coordinates.lat.toFixed(4)}°, {stay.coordinates.lng.toFixed(4)}°
          </span>
        </div>

        {/* Top-Right Compass Badge */}
        <div
          className="absolute right-3.5 top-3.5 z-10 flex h-8 w-8 items-center justify-center rounded-full border border-[#E5E0D8] bg-white/95 font-[family-name:var(--font-mono)] text-[10px] font-bold text-[#1C1917] shadow-2xs"
          aria-hidden="true"
        >
          N
        </div>

        {/* Center Main Property Pin */}
        <div
          style={{ left: "50%", top: "50%" }}
          className="absolute z-20 -translate-x-1/2 -translate-y-1/2"
        >
          <span className="relative flex h-10 w-10 items-center justify-center">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#E84C3D] opacity-30" />
            <span className="relative flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-[#E84C3D] text-white shadow-md">
              <Home className="h-4 w-4" aria-hidden="true" />
            </span>
          </span>
        </div>

        {/* Interactive Nearby Spot Pins */}
        {filteredSpots.map((spot) => {
          const isSelected = activeSpot?.id === spot.id;
          return (
            <button
              key={spot.id}
              type="button"
              onClick={() => setSelectedSpotId(spot.id)}
              style={{ left: `${spot.x}%`, top: `${spot.y}%` }}
              className={`absolute z-20 -translate-x-1/2 -translate-y-1/2 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold shadow-sm transition-all cursor-pointer ${
                isSelected
                  ? "scale-110 border-[#E84C3D] bg-[#1C1917] text-white ring-2 ring-[#E84C3D]/35"
                  : "border-[#E5E0D8] bg-white/95 text-[#1C1917] hover:border-[#E84C3D]"
              }`}
              aria-label={`Inspect ${spot.name}`}
              aria-pressed={isSelected}
            >
              <SpotCategoryIcon
                category={spot.category}
                className={`h-3 w-3 shrink-0 ${
                  isSelected ? "text-[#E84C3D]" : "text-[#E84C3D]"
                }`}
              />
              <span className="hidden max-w-[110px] truncate sm:inline">
                {spot.name}
              </span>
            </button>
          );
        })}

        {/* Active Spot Inspector Card */}
        {activeSpot && (
          <div className="absolute bottom-3 left-3 right-3 z-20 rounded-xl border border-[#E5E0D8] bg-white/95 p-3 shadow-md backdrop-blur-xs sm:left-3.5 sm:right-auto sm:max-w-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FAF8F5] px-2 py-0.5 text-[10px] font-semibold text-[#E84C3D]">
                <SpotCategoryIcon category={activeSpot.category} className="h-3 w-3" />
                {activeSpot.category}
              </span>
              <span className="inline-flex items-center gap-1 font-[family-name:var(--font-mono)] text-[10px] text-[#6B7280]">
                <Navigation className="h-3 w-3 text-[#E84C3D]" aria-hidden="true" />
                {activeSpot.distance}
              </span>
            </div>
            <p className="mt-1.5 text-xs font-bold text-[#1C1917]">
              {activeSpot.name}
            </p>
            <p className="mt-0.5 line-clamp-1 text-[11px] text-[#6B7280]">
              {activeSpot.description}
            </p>
          </div>
        )}
      </div>

      {/* Clickable Nearby Spots List */}
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {filteredSpots.map((spot) => {
          const isSelected = activeSpot?.id === spot.id;
          return (
            <button
              key={spot.id}
              type="button"
              onClick={() => setSelectedSpotId(spot.id)}
              className={`rounded-xl border p-4 text-left transition-all cursor-pointer ${
                isSelected
                  ? "border-[#E84C3D] bg-white shadow-sm ring-1 ring-[#E84C3D]/25"
                  : "border-[#E5E0D8] bg-white hover:border-[#1C1917]/40"
              }`}
              aria-pressed={isSelected}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#E84C3D]">
                  <SpotCategoryIcon category={spot.category} className="h-3.5 w-3.5" />
                  {spot.category}
                </span>
                <span className="font-[family-name:var(--font-mono)] text-[11px] text-[#6B7280]">
                  {spot.distance} · {spot.duration}
                </span>
              </div>
              <h3 className="mt-1.5 text-sm font-bold text-[#1C1917]">
                {spot.name}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#6B7280]">
                {spot.description}
              </p>
            </button>
          );
        })}
      </div>
    </section>
  );
}

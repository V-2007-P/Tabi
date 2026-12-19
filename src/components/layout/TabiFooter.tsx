"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowUpRight, Compass, Heart } from "lucide-react";
import { Container } from "@/components/ui/Container";
import { useSavedStays } from "@/context/SavedStaysContext";
import { useAuth } from "@/context/AuthContext";
import type { StayCategory } from "@/data/stays";

const CATEGORY_LINKS: StayCategory[] = ["Beach", "Alpine", "City"];

export function TabiFooter() {
  const pathname = usePathname();
  const router = useRouter();
  const { savedCount, setIsSavedDrawerOpen } = useSavedStays();
  const { requireAuth } = useAuth();

  const handleCategoryClick = (category: StayCategory) => {
    if (
      !requireAuth({
        type: "apply_filter",
        returnTo: "/#discover",
        category,
        searchQuery: "",
      })
    ) {
      return;
    }
    window.dispatchEvent(
      new CustomEvent("tabi:apply-discovery-filter", {
        detail: { category, searchQuery: "" },
      })
    );
    if (pathname === "/") {
      document.getElementById("discover")?.scrollIntoView({ behavior: "smooth" });
    } else {
      router.push("/#discover");
    }
  };

  return (
    <footer className="border-t border-[#292524] bg-[#1C1917] pt-14 pb-24 text-[#FAF8F5] sm:pt-16 sm:pb-24">
      <Container>
        <div className="grid grid-cols-1 gap-10 md:grid-cols-12 md:gap-8">
          {/* 1. Brand Column */}
          <div className="md:col-span-5">
            <Link
              href="/"
              className="inline-flex items-center gap-2 font-[family-name:var(--font-condensed)] text-3xl tracking-[0.06em] text-[#FAF8F5]"
            >
              Tabi
            </Link>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-[#A8A29E]">
              Curated architectural stays, walkable neighborhood context, and calm
              day-by-day trip planning—built for unhurried travel.
            </p>
          </div>

          {/* 2. Navigation & Categories */}
          <div className="grid grid-cols-2 gap-8 md:col-span-4">
            <div>
              <p className="font-[family-name:var(--font-mono)] text-[11px] font-semibold uppercase tracking-[0.14em] text-[#E84C3D]">
                EXPLORE
              </p>
              <ul className="mt-4 space-y-2.5 text-sm text-[#D6D3D1]">
                <li>
                  <Link
                    href="/#discover"
                    className="transition-colors hover:text-white"
                  >
                    Discover Stays
                  </Link>
                </li>
                <li>
                  <Link
                    href="/#collections"
                    className="transition-colors hover:text-white"
                  >
                    Trending Collections
                  </Link>
                </li>
                <li>
                  <Link
                    href="/#itinerary"
                    className="transition-colors hover:text-white"
                  >
                    Itinerary Preview
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <p className="font-[family-name:var(--font-mono)] text-[11px] font-semibold uppercase tracking-[0.14em] text-[#E84C3D]">
                SETTINGS
              </p>
              <ul className="mt-4 space-y-2.5 text-sm text-[#D6D3D1]">
                {CATEGORY_LINKS.map((cat) => (
                  <li key={cat}>
                    <button
                      type="button"
                      onClick={() => handleCategoryClick(cat)}
                      className="transition-colors hover:text-white cursor-pointer"
                    >
                      {cat} Stays
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* 3. Saved & Trip Shortcuts */}
          <div className="md:col-span-3">
            <p className="font-[family-name:var(--font-mono)] text-[11px] font-semibold uppercase tracking-[0.14em] text-[#E84C3D]">
              YOUR TRIP
            </p>
            <div className="mt-4 flex flex-col items-start gap-3">
              <button
                type="button"
                onClick={() => {
                  if (
                    !requireAuth({
                      type: "open_saved_drawer",
                      returnTo: pathname === "/" ? "/#discover" : pathname || "/",
                    })
                  ) {
                    return;
                  }
                  setIsSavedDrawerOpen(true);
                }}
                className="inline-flex items-center gap-2 rounded-full border border-[#44403C] bg-[#292524] px-4 py-2 text-xs font-semibold text-[#FAF8F5] transition-colors hover:border-[#E84C3D] cursor-pointer"
              >
                <Heart
                  className={`h-3.5 w-3.5 ${
                    savedCount > 0 ? "fill-[#E84C3D] text-[#E84C3D]" : "text-[#E84C3D]"
                  }`}
                  aria-hidden="true"
                />
                <span>Saved Stays</span>
                <span className="rounded-full bg-[#1C1917] px-1.5 py-0.5 text-[10px] font-bold">
                  {savedCount}
                </span>
              </button>

              <Link
                href="/#itinerary"
                className="inline-flex items-center gap-1.5 text-sm text-[#D6D3D1] transition-colors hover:text-white"
              >
                <Compass className="h-3.5 w-3.5 text-[#E84C3D]" aria-hidden="true" />
                <span>Jump to Trip Planner</span>
                <ArrowUpRight className="h-3.5 w-3.5 opacity-65" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="mt-12 flex flex-col justify-between gap-3 border-t border-[#292524] pt-6 text-xs text-[#A8A29E] sm:flex-row sm:items-center">
          <p>© 2026 Tabi. Crafted for thoughtful travel.</p>
          <p className="font-[family-name:var(--font-mono)] text-[11px] text-[#78716C]">
            Editorial Discovery · Interactive Preview
          </p>
        </div>
      </Container>
    </footer>
  );
}

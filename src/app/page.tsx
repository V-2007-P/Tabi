import { Navbar } from "@/components/layout/Navbar";
import { TimelessHero } from "@/components/hero/TimelessHero";
import { DiscoveryGrid } from "@/components/discovery/DiscoveryGrid";
import { TrendingCollectionsSection } from "@/components/home/TrendingCollectionsSection";
import { ItineraryPreviewSection } from "@/components/itinerary/ItineraryPreviewSection";

export default function HomePage() {
  return (
    <div className="flex min-h-screen flex-col bg-[#FAF8F5] text-[#111827]">
      <Navbar />
      <main className="flex-1">
        <TimelessHero />
        <DiscoveryGrid />
        <TrendingCollectionsSection />
        <ItineraryPreviewSection />
      </main>
    </div>
  );
}

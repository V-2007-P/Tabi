import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { STAY_LISTINGS, getStayBySlug } from "@/data/stays";
import { StayDetailView } from "@/components/stays/StayDetailView";

export function generateStaticParams() {
  return STAY_LISTINGS.map((stay) => ({ slug: stay.slug }));
}

export async function generateMetadata({
  params,
}: PageProps<"/stays/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const stay = getStayBySlug(slug);

  if (!stay) {
    return {
      title: "Stay Not Found — Tabi",
    };
  }

  return {
    title: `${stay.title} · ${stay.location} — Tabi`,
    description: stay.shortSummary,
  };
}

async function StayDetailContent({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const stay = getStayBySlug(slug);

  if (!stay) {
    notFound();
  }

  return <StayDetailView stay={stay} />;
}

function StayDetailFallback() {
  return (
    <div className="min-h-screen bg-[#FAF8F5] px-6 py-24 text-center text-sm text-[#6B7280]">
      Loading stay details...
    </div>
  );
}

export default function StayDetailPage({
  params,
}: PageProps<"/stays/[slug]">) {
  return (
    <Suspense fallback={<StayDetailFallback />}>
      <StayDetailContent params={params} />
    </Suspense>
  );
}

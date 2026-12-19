"use client";

import { useMemo, useState, type FormEvent } from "react";
import { MessageSquarePlus, Star } from "lucide-react";
import type { StayListing } from "@/data/stays";

interface GuestReview {
  id: string;
  reviewerName: string;
  tripLabel: string;
  rating: number;
  comment: string;
}

interface GuestReviewsSectionProps {
  stay: StayListing;
}

export function GuestReviewsSection({ stay }: GuestReviewsSectionProps) {
  const initialReviews = useMemo<GuestReview[]>(() => {
    const area = stay.location.split(",")[0]?.trim() || stay.location;
    const topHighlight = stay.highlights[0] ?? stay.shortSummary;
    const topAmenity = stay.amenities[0] ?? "high-speed Wi-Fi";
    const activity =
      stay.suggestedActivities[0]?.title ?? `exploring ${area}`;

    return [
      {
        id: `${stay.id}-rev-1`,
        reviewerName: "Aarav Mehta",
        tripLabel: "Solo Workcation · Nov 2026",
        rating: 5,
        comment: `Stayed 4 nights at ${stay.title} and worked effortlessly thanks to ${topAmenity}. ${topHighlight}. ${stay.host.name} gave spot-on local recommendations in ${area}.`,
      },
      {
        id: `${stay.id}-rev-2`,
        reviewerName: "Elena Rostova",
        tripLabel: "Couple Getaway · Oct 2026",
        rating: 5,
        comment: `Everything matched the photos—calm architectural details, thoughtful lighting, and effortless check-in. Our favorite afternoon was ${activity} just nearby.`,
      },
      {
        id: `${stay.id}-rev-3`,
        reviewerName: "Marcus Chen",
        tripLabel: "Weekend Escape · Sep 2026",
        rating: 4.8,
        comment: `Clean, serene, and thoughtfully stocked for a ${stay.category.toLowerCase()} stay. Would gladly return to ${area} and book this place again.`,
      },
    ];
  }, [stay]);

  const [submittedReviews, setSubmittedReviews] = useState<GuestReview[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [reviewerName, setReviewerName] = useState("");
  const [rating, setRating] = useState<number>(5);
  const [comment, setComment] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const allReviews = [...submittedReviews, ...initialReviews];
  const displayedReviewCount = stay.reviewCount + submittedReviews.length;

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleanName = reviewerName.trim();
    const cleanComment = comment.trim();
    if (!cleanName || !cleanComment) {
      setFormError("Please enter your name and a short review comment.");
      return;
    }

    const newReview: GuestReview = {
      id: `user-rev-${Date.now()}`,
      reviewerName: cleanName,
      tripLabel: "Verified Guest · Just now",
      rating,
      comment: cleanComment,
    };

    setSubmittedReviews((prev) => [newReview, ...prev]);
    setReviewerName("");
    setRating(5);
    setComment("");
    setFormError(null);
    setShowForm(false);
  };

  return (
    <section
      className="border-t border-[#E5E0D8] pt-7"
      aria-labelledby="reviews-heading"
    >
      {/* Header & Summary */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <p className="font-[family-name:var(--font-mono)] text-[11px] font-semibold uppercase tracking-[0.14em] text-[#E84C3D]">
            GUEST REVIEWS
          </p>
          <div className="mt-1 flex items-center gap-2.5">
            <h2
              id="reviews-heading"
              className="font-[family-name:var(--font-display)] text-xl font-bold text-[#1C1917]"
            >
              {stay.rating.toFixed(2)}
            </h2>
            <Star
              className="h-5 w-5 fill-[#E84C3D] text-[#E84C3D]"
              aria-hidden="true"
            />
            <span className="text-sm text-[#6B7280]">
              · {displayedReviewCount} reviews
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowForm((prev) => !prev)}
          className="inline-flex items-center gap-2 self-start rounded-full border border-[#E5E0D8] bg-white px-4 py-2 text-xs font-semibold text-[#1C1917] shadow-2xs transition-colors hover:border-[#E84C3D] hover:text-[#E84C3D] cursor-pointer sm:self-auto"
        >
          <MessageSquarePlus className="h-4 w-4 text-[#E84C3D]" aria-hidden="true" />
          {showForm ? "Cancel" : "Write a Review"}
        </button>
      </div>

      {/* Write a Review Form */}
      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="mt-5 rounded-2xl border border-[#E5E0D8] bg-white p-5 shadow-xs"
        >
          <h3 className="font-[family-name:var(--font-display)] text-sm font-bold text-[#1C1917]">
            Share your experience at {stay.title}
          </h3>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="review-name"
                className="block text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]"
              >
                Your Name
              </label>
              <input
                id="review-name"
                type="text"
                value={reviewerName}
                onChange={(e) => setReviewerName(e.target.value)}
                placeholder="e.g. Priya Sharma"
                className="mt-1.5 h-10 w-full rounded-xl border border-[#E5E0D8] bg-[#FAF8F5] px-3 text-sm text-[#1C1917] placeholder-[#9CA3AF] focus:border-[#E84C3D] focus:outline-none"
              />
            </div>

            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
                Rating (1–5)
              </span>
              <div
                className="mt-1.5 flex h-10 items-center gap-1.5"
                role="radiogroup"
                aria-label="Select rating"
              >
                {[1, 2, 3, 4, 5].map((starValue) => (
                  <button
                    key={starValue}
                    type="button"
                    role="radio"
                    aria-checked={rating === starValue}
                    aria-label={`${starValue} ${starValue === 1 ? "star" : "stars"}`}
                    onClick={() => setRating(starValue)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full transition-transform hover:scale-110 cursor-pointer"
                  >
                    <Star
                      className={`h-5 w-5 ${
                        starValue <= rating
                          ? "fill-[#E84C3D] text-[#E84C3D]"
                          : "text-[#D1D5DB]"
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                ))}
                <span className="ml-1 text-xs font-semibold text-[#1C1917]">
                  {rating}.0
                </span>
              </div>
            </div>
          </div>

          <div className="mt-4">
            <label
              htmlFor="review-comment"
              className="block text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]"
            >
              Your Review
            </label>
            <textarea
              id="review-comment"
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="What stood out about the stay, location, or host?"
              className="mt-1.5 w-full rounded-xl border border-[#E5E0D8] bg-[#FAF8F5] p-3 text-sm text-[#1C1917] placeholder-[#9CA3AF] focus:border-[#E84C3D] focus:outline-none"
            />
          </div>

          {formError && (
            <p role="alert" className="mt-2 text-xs font-medium text-[#DC2626]">
              {formError}
            </p>
          )}

          <div className="mt-4 flex justify-end">
            <button
              type="submit"
              className="inline-flex h-10 items-center justify-center rounded-full bg-[#E84C3D] px-5 text-xs font-bold uppercase tracking-[0.06em] text-white shadow-xs transition-colors hover:bg-[#D63D2E] cursor-pointer"
            >
              Post Review
            </button>
          </div>
        </form>
      )}

      {/* Reviews List */}
      <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
        {allReviews.map((review) => (
          <article
            key={review.id}
            className="rounded-2xl border border-[#E5E0D8] bg-white p-5 shadow-2xs"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#1C1917]">
                  {review.reviewerName}
                </h3>
                <p className="text-[11px] text-[#6B7280]">{review.tripLabel}</p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FAF8F5] px-2.5 py-1 text-xs font-semibold text-[#1C1917] ring-1 ring-[#E5E0D8]">
                <Star
                  className="h-3 w-3 fill-[#E84C3D] text-[#E84C3D]"
                  aria-hidden="true"
                />
                {review.rating.toFixed(1)}
              </span>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-[#4B5563] sm:text-sm">
              {review.comment}
            </p>
          </article>
        ))}
      </div>
    </section>
  );
}

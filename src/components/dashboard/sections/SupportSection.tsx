"use client";

import { useState, type FormEvent } from "react";
import { CheckCircle2, ChevronDown, HelpCircle, LifeBuoy, ShieldCheck } from "lucide-react";

const FAQS = [
  {
    q: "How does Tabi handle localized currency display?",
    a: "Your preferred currency (such as INR ₹ for India) is automatically set from your profile country and can be overridden anytime in Account Settings. Stay rates and booking summaries convert transparently into your selected currency.",
  },
  {
    q: "Can I cancel or modify an upcoming sanctuary booking?",
    a: "Yes. Open My Bookings in your dashboard to inspect cancellation terms and cancel upcoming reservations with one click.",
  },
  {
    q: "How does the Tabi AI Concierge work with my saved trips?",
    a: "You can launch the Tabi AI Concierge from any dashboard trip card to check live room availability, compare combinations for larger groups, or refine your day-by-day itinerary.",
  },
  {
    q: "Are sample bookings and sample previews real reservations?",
    a: "No. Entries labelled 'Sample Booking' or 'Sample Preview' are curated demonstration records so you can explore the dashboard before making a live reservation.",
  },
];

export function SupportSection() {
  const [topic, setTopic] = useState("Booking Assistance");
  const [bookingRef, setBookingRef] = useState("");
  const [message, setMessage] = useState("");
  const [ticketId, setTicketId] = useState<string | null>(null);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    setTicketId(`SUP-${Math.floor(100000 + Math.random() * 900000)}`);
    setMessage("");
    setBookingRef("");
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E84C3D]">
          CONCIERGE DESK
        </p>
        <h1 className="mt-1 font-[family-name:var(--font-condensed)] text-3xl text-[#1C1917] sm:text-4xl">
          Help &amp; Support
        </h1>
      </div>

      {/* Booking Help Quick Guides */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          {
            title: "Check-in Concierge",
            body: "Direct host coordination for arrival windows, airport transfers, and local key handoff.",
          },
          {
            title: "Modifying Dates",
            body: "Check live room availability on the stay page before shifting check-in or check-out dates.",
          },
          {
            title: "Group & Workcation Stays",
            body: "Select multiple rooms or entire properties with verified fiber speeds and dedicated desks.",
          },
        ].map((card) => (
          <div
            key={card.title}
            className="rounded-2xl border border-[#E7E5E4] bg-white p-5"
          >
            <LifeBuoy className="h-4 w-4 text-[#E84C3D]" aria-hidden="true" />
            <h2 className="mt-2.5 font-[family-name:var(--font-display)] text-sm font-bold text-[#1C1917]">
              {card.title}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#6B7280]">{card.body}</p>
          </div>
        ))}
      </div>

      {/* Contact Support + Cancellation Policy */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form
          onSubmit={handleSubmit}
          className="rounded-3xl border border-[#E7E5E4] bg-white p-6 lg:col-span-7"
        >
          <h2 className="font-[family-name:var(--font-display)] text-base font-bold text-[#1C1917]">
            Contact Support
          </h2>
          <div className="mt-4 space-y-3 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block font-semibold text-[#4B5563]">Topic</label>
                <select
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 text-sm text-[#1C1917]"
                >
                  <option>Booking Assistance</option>
                  <option>Cancellation &amp; Refunds</option>
                  <option>Currency &amp; Pricing</option>
                  <option>AI Concierge Feedback</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-[#4B5563]">
                  Booking Reference (optional)
                </label>
                <input
                  type="text"
                  value={bookingRef}
                  onChange={(e) => setBookingRef(e.target.value)}
                  placeholder="#TB-9041A2"
                  className="mt-1 h-10 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 text-sm text-[#1C1917]"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-[#4B5563]">Message</label>
              <textarea
                rows={3}
                required
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Tell us how our concierge team can help..."
                className="mt-1 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] p-3 text-sm text-[#1C1917]"
              />
            </div>
          </div>

          {ticketId && (
            <div
              role="status"
              className="mt-3 flex items-center gap-2 rounded-xl bg-[#10B981]/10 px-3.5 py-2.5 text-xs font-semibold text-[#059669]"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              Inquiry received — Ticket {ticketId}. Our team will respond shortly.
            </div>
          )}

          <button
            type="submit"
            className="mt-4 inline-flex h-10 items-center rounded-xl bg-[#E84C3D] px-5 text-xs font-bold text-white hover:bg-[#D63D2E] cursor-pointer"
          >
            Send Support Inquiry
          </button>
        </form>

        <div className="rounded-3xl border border-[#E7E5E4] bg-white p-6 lg:col-span-5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#E84C3D]" aria-hidden="true" />
            <h2 className="font-[family-name:var(--font-display)] text-base font-bold text-[#1C1917]">
              Cancellation &amp; Refund Policy
            </h2>
          </div>
          <ul className="mt-4 space-y-3 text-xs leading-relaxed text-[#4B5563]">
            <li>
              <strong className="text-[#1C1917]">Flexible 7-Day Refund:</strong> Full
              refund on eligible villas and chalets cancelled at least 7 days prior to
              check-in.
            </li>
            <li>
              <strong className="text-[#1C1917]">48-Hour Partial Credit:</strong>{" "}
              Cancellations within 48 hours of flexible check-in retain a 50% stay
              credit for future travel.
            </li>
            <li>
              <strong className="text-[#1C1917]">Self-Service Cancellation:</strong>{" "}
              Cancel upcoming bookings directly from the My Bookings tab.
            </li>
          </ul>
        </div>
      </div>

      {/* Expandable FAQs */}
      <div className="rounded-3xl border border-[#E7E5E4] bg-white p-6">
        <div className="flex items-center gap-2">
          <HelpCircle className="h-4 w-4 text-[#E84C3D]" aria-hidden="true" />
          <h2 className="font-[family-name:var(--font-display)] text-base font-bold text-[#1C1917]">
            Frequently Asked Questions
          </h2>
        </div>

        <div className="mt-4 divide-y divide-[#E7E5E4]">
          {FAQS.map((item, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div key={item.q} className="py-3">
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  aria-expanded={isOpen}
                  className="flex w-full items-center justify-between gap-3 text-left text-xs font-bold text-[#1C1917] cursor-pointer"
                >
                  <span>{item.q}</span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-[#6B7280] transition-transform ${
                      isOpen ? "rotate-180 text-[#E84C3D]" : ""
                    }`}
                    aria-hidden="true"
                  />
                </button>
                {isOpen && (
                  <p className="mt-2 text-xs leading-relaxed text-[#6B7280]">
                    {item.a}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

"use client";

import Image from "next/image";
import { useMemo, useState } from "react";
import { Pencil, Plus, Star, X } from "lucide-react";
import {
  formatAdminMoney,
  paginateRecords,
  type AdminCurrency,
  type AdminStayCreatePayload,
  type AdminStayRecord,
} from "@/lib/adminStore";

interface AdminPropertiesSectionProps {
  stays: AdminStayRecord[];
  displayCurrency: AdminCurrency;
  globalQuery: string;
  pageSize: number;
  onCreateStay?: (payload: AdminStayCreatePayload) => Promise<void>;
  onUpdateStay?: (stayId: string, payload: Partial<AdminStayCreatePayload>) => Promise<void>;
  onArchiveStay?: (stay: AdminStayRecord, archived: boolean) => void;
}

export function AdminPropertiesSection({
  stays,
  displayCurrency,
  globalQuery,
  pageSize,
  onCreateStay,
  onUpdateStay,
  onArchiveStay,
}: AdminPropertiesSectionProps) {
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [page, setPage] = useState(1);
  const [editorMode, setEditorMode] = useState<"create" | "edit" | null>(null);
  const [editingStay, setEditingStay] = useState<AdminStayRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [location, setLocation] = useState("");
  const [category, setCategory] = useState("Heritage");
  const [pricePerNight, setPricePerNight] = useState("250");
  const [currency, setCurrency] = useState<AdminCurrency>("USD");
  const [maxGuests, setMaxGuests] = useState("2");
  const [bedrooms, setBedrooms] = useState("1");
  const [bathrooms, setBathrooms] = useState("1");
  const [summary, setSummary] = useState("");
  const [description, setDescription] = useState("");
  const [amenitiesText, setAmenitiesText] = useState("");
  const [availabilityStatus, setAvailabilityStatus] = useState<"available" | "unavailable">("available");
  const [listingStatus, setListingStatus] = useState<"published" | "draft">("published");

  const openCreateModal = () => {
    setEditorMode("create");
    setEditingStay(null);
    setTitle("");
    setSlug("");
    setLocation("");
    setCategory("Heritage");
    setPricePerNight("250");
    setCurrency("USD");
    setMaxGuests("2");
    setBedrooms("1");
    setBathrooms("1");
    setSummary("");
    setDescription("");
    setAmenitiesText("Wi-Fi, Breakfast");
    setAvailabilityStatus("available");
    setListingStatus("published");
    setFormError(null);
  };

  const openEditModal = (s: AdminStayRecord) => {
    setEditorMode("edit");
    setEditingStay(s);
    setTitle(s.title);
    setSlug(s.slug);
    setLocation(s.location);
    setCategory(s.category);
    setPricePerNight(String(s.nightlyRate));
    setCurrency(s.currency);
    setMaxGuests(String(s.maxGuests));
    setBedrooms(String(s.bedrooms || 1));
    setBathrooms(String(s.bathrooms || 1));
    setSummary(s.summary || s.title);
    setDescription(s.description || s.summary || s.title);
    setAmenitiesText(s.amenities.join(", "));
    setAvailabilityStatus(s.availabilityStatus);
    setListingStatus(s.listingStatus);
    setFormError(null);
  };

  const handleSaveProperty = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const parsedPrice = Number(pricePerNight);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 1) {
      setFormError("Price per night must be at least 1.");
      return;
    }
    const payload: AdminStayCreatePayload = {
      title: title.trim(),
      slug: slug.trim().toLowerCase(),
      location: location.trim(),
      category: category.trim(),
      price_per_night: Math.round(parsedPrice),
      currency,
      max_guests: Math.max(1, Number(maxGuests) || 2),
      bedrooms: Math.max(1, Number(bedrooms) || 1),
      bathrooms: Math.max(1, Number(bathrooms) || 1),
      summary: summary.trim(),
      description: description.trim(),
      amenities: amenitiesText
        .split(",")
        .map((a) => a.trim())
        .filter(Boolean),
      availability_status: availabilityStatus,
      listing_status: listingStatus,
    };

    setSaving(true);
    try {
      if (editorMode === "create" && onCreateStay) {
        await onCreateStay(payload);
      } else if (editorMode === "edit" && editingStay && onUpdateStay) {
        await onUpdateStay(editingStay.id, {
          title: payload.title,
          location: payload.location,
          category: payload.category,
          price_per_night: payload.price_per_night,
          currency: payload.currency,
          max_guests: payload.max_guests,
          bedrooms: payload.bedrooms,
          bathrooms: payload.bathrooms,
          summary: payload.summary,
          description: payload.description,
          amenities: payload.amenities,
          availability_status: payload.availability_status,
          listing_status: payload.listing_status,
        });
      }
      setEditorMode(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to save property.");
    } finally {
      setSaving(false);
    }
  };

  const categories = useMemo(
    () => Array.from(new Set(stays.map((s) => s.category))).sort(),
    [stays]
  );

  const filtered = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    return stays.filter((s) => {
      if (categoryFilter !== "all" && s.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.location.toLowerCase().includes(q) ||
        s.slug.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q)
      );
    });
  }, [stays, categoryFilter, globalQuery]);

  const { slice, totalPages, safePage } = paginateRecords(filtered, page, pageSize);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E7E5E4] bg-white p-4">
        <select
          value={categoryFilter}
          onChange={(e) => {
            setCategoryFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter properties by category"
          className="rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-1.5 text-xs font-medium text-[#1C1917]"
        >
          <option value="all">All Categories ({stays.length})</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-3">
          <span className="text-xs text-[#78716C]">
            Showing <strong className="text-[#1C1917]">{filtered.length}</strong> curated stays
          </span>
          {onCreateStay && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#1C1917] px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider text-white transition-colors hover:bg-[#E84C3D] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Add Property
            </button>
          )}
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-[#E7E5E4] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1080px] text-left text-xs">
            <thead className="border-b border-[#E7E5E4] bg-[#FAF8F5] text-[11px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
              <tr>
                <th className="px-4 py-3">Property</th>
                <th className="px-4 py-3">Location / Country</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Price / Night</th>
                <th className="px-4 py-3">Currency</th>
                <th className="px-4 py-3">Max Guests</th>
                <th className="px-4 py-3">Amenities</th>
                <th className="px-4 py-3">Rating</th>
                <th className="px-4 py-3">Availability</th>
                <th className="px-4 py-3">Listing</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F5F5F4]">
              {slice.map((s) => (
                <tr key={s.id} className="transition-colors hover:bg-[#FAF8F5]">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      {s.coverImage ? (
                        <Image
                          src={s.coverImage}
                          alt={s.title}
                          width={56}
                          height={40}
                          unoptimized
                          className="h-10 w-14 rounded-lg object-cover ring-1 ring-[#E7E5E4]"
                        />
                      ) : (
                        <div className="h-10 w-14 rounded-lg bg-[#FAF8F5] ring-1 ring-[#E7E5E4]" />
                      )}
                      <div>
                        <p className="font-semibold text-[#1C1917]">{s.title}</p>
                        <p className="font-[family-name:var(--font-mono)] text-[10px] text-[#78716C]">
                          {s.id}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-[#44403C]">
                    <p>{s.location}</p>
                    <p className="text-[10px] text-[#78716C]">{s.country}</p>
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-full bg-[#FAF8F5] px-2.5 py-0.5 text-[10px] font-semibold text-[#1C1917] ring-1 ring-[#E7E5E4]">
                      {s.category}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-semibold text-[#1C1917]">
                    {formatAdminMoney(s.nightlyRate, s.currency, displayCurrency)}
                  </td>
                  <td className="px-4 py-3 font-[family-name:var(--font-mono)]">{s.currency}</td>
                  <td className="px-4 py-3">{s.maxGuests}</td>
                  <td className="px-4 py-3">
                    <div className="flex max-w-[200px] flex-wrap gap-1">
                      {s.amenities.slice(0, 3).map((a) => (
                        <span
                          key={a}
                          className="rounded-full bg-[#FAF8F5] px-2 py-0.5 text-[10px] text-[#57534E] ring-1 ring-[#E7E5E4]"
                        >
                          {a}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-1 font-semibold text-[#1C1917]">
                      <Star className="h-3 w-3 fill-[#E84C3D] text-[#E84C3D]" />
                      {s.rating.toFixed(2)}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      disabled={!onUpdateStay}
                      onClick={() =>
                        onUpdateStay?.(s.id, {
                          availability_status:
                            s.availabilityStatus === "available" ? "unavailable" : "available",
                        })
                      }
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-semibold cursor-pointer ${
                        s.availabilityStatus === "available"
                          ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                          : "bg-rose-50 text-rose-700 ring-1 ring-rose-200"
                      }`}
                    >
                      {s.availabilityStatus === "available" ? "Available" : "Unavailable"}
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        disabled={!onUpdateStay}
                        onClick={() =>
                          onUpdateStay?.(s.id, {
                            listing_status: s.listingStatus === "published" ? "draft" : "published",
                          })
                        }
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-semibold cursor-pointer ${
                          s.listingStatus === "published"
                            ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                            : "bg-amber-50 text-amber-700 ring-1 ring-amber-200"
                        }`}
                      >
                        {s.listingStatus === "published" ? "Published" : "Draft"}
                      </button>
                      {s.archivedAt && (
                        <span className="inline-flex rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-semibold text-stone-700 ring-1 ring-stone-200">
                          Archived
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      {onUpdateStay && (
                        <button
                          type="button"
                          onClick={() => openEditModal(s)}
                          className="inline-flex items-center gap-1 rounded-full border border-[#E7E5E4] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1C1917] hover:border-[#E84C3D] hover:text-[#E84C3D] cursor-pointer"
                        >
                          <Pencil className="h-3 w-3" /> Edit
                        </button>
                      )}
                      {onArchiveStay && (
                        <button
                          type="button"
                          onClick={() => onArchiveStay(s, !s.archivedAt)}
                          className="rounded-full border border-[#E7E5E4] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#57534E] hover:border-[#1C1917] hover:text-[#1C1917] cursor-pointer"
                        >
                          {s.archivedAt ? "Restore" : "Archive"}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between border-t border-[#E7E5E4] bg-[#FAF8F5] px-4 py-2.5 text-xs text-[#57534E]">
          <span>
            Page {safePage} of {totalPages}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-[#E7E5E4] bg-white px-2.5 py-1 disabled:opacity-40 cursor-pointer"
            >
              Prev
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded-lg border border-[#E7E5E4] bg-white px-2.5 py-1 disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {editorMode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/45 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label={editorMode === "create" ? "Add Property" : "Edit Property"}
        >
          <form
            onSubmit={handleSaveProperty}
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-[#E7E5E4] bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#E7E5E4] pb-3">
              <h3 className="font-[family-name:var(--font-serif)] text-lg font-bold text-[#1C1917]">
                {editorMode === "create" ? "Add New Curated Property" : `Edit ${editingStay?.title}`}
              </h3>
              <button
                type="button"
                onClick={() => setEditorMode(null)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#E7E5E4] text-[#57534E] hover:text-[#1C1917] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {formError && (
              <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                {formError}
              </p>
            )}

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-[#57534E]">Title</label>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-2 text-xs text-[#1C1917]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#57534E]">Slug</label>
                <input
                  required
                  disabled={editorMode === "edit"}
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="e.g. ladakh-ridge-villa"
                  className="mt-1 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-2 text-xs text-[#1C1917] disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#57534E]">Location</label>
                <input
                  required
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Leh, Ladakh, India"
                  className="mt-1 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-2 text-xs text-[#1C1917]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#57534E]">Category</label>
                <input
                  required
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-2 text-xs text-[#1C1917]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#57534E]">Nightly Rate</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={pricePerNight}
                  onChange={(e) => setPricePerNight(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-2 text-xs text-[#1C1917]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#57534E]">Currency</label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as AdminCurrency)}
                  className="mt-1 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-2 text-xs text-[#1C1917]"
                >
                  <option value="USD">USD</option>
                  <option value="INR">INR</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#57534E]">Max Guests</label>
                <input
                  type="number"
                  min={1}
                  value={maxGuests}
                  onChange={(e) => setMaxGuests(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-2 text-xs text-[#1C1917]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-[#57534E]">Bedrooms</label>
                  <input
                    type="number"
                    min={1}
                    value={bedrooms}
                    onChange={(e) => setBedrooms(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-2 text-xs text-[#1C1917]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#57534E]">Bathrooms</label>
                  <input
                    type="number"
                    min={1}
                    value={bathrooms}
                    onChange={(e) => setBathrooms(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-2 text-xs text-[#1C1917]"
                  />
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#57534E]">Summary</label>
                <input
                  required
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-2 text-xs text-[#1C1917]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#57534E]">Description</label>
                <textarea
                  required
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-2 text-xs text-[#1C1917]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#57534E]">
                  Amenities (comma-separated)
                </label>
                <input
                  value={amenitiesText}
                  onChange={(e) => setAmenitiesText(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-2 text-xs text-[#1C1917]"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-[#E7E5E4] pt-4">
              <button
                type="button"
                onClick={() => setEditorMode(null)}
                className="rounded-full border border-[#E7E5E4] px-4 py-2 text-xs font-semibold text-[#57534E] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-full bg-[#1C1917] px-5 py-2 text-xs font-bold uppercase tracking-wider text-white hover:bg-[#E84C3D] disabled:opacity-50 cursor-pointer"
              >
                {saving ? "Saving…" : editorMode === "create" ? "Create Property" : "Save Changes"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

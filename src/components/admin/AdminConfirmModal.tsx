"use client";

import { AlertTriangle, X } from "lucide-react";

interface AdminConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  tone?: "danger" | "default";
  isBusy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function AdminConfirmModal({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  tone = "danger",
  isBusy = false,
  onConfirm,
  onCancel,
}: AdminConfirmModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-[#1C1917]/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full max-w-md rounded-3xl border border-[#E7E5E4] bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className={`inline-flex h-9 w-9 items-center justify-center rounded-full ${
                tone === "danger"
                  ? "bg-rose-50 text-rose-600"
                  : "bg-[#FAF8F5] text-[#E84C3D]"
              }`}
            >
              <AlertTriangle className="h-4 w-4" />
            </span>
            <h2 className="font-[family-name:var(--font-serif)] text-lg font-bold text-[#1C1917]">
              {title}
            </h2>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onCancel}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#E7E5E4] text-[#57534E] hover:text-[#1C1917] cursor-pointer"
            aria-label="Close confirmation dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-[#57534E]">{description}</p>

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={isBusy}
            onClick={onCancel}
            className="rounded-full border border-[#E7E5E4] bg-white px-4 py-2 text-xs font-semibold text-[#57534E] hover:text-[#1C1917] disabled:opacity-50 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={onConfirm}
            className={`rounded-full px-5 py-2 text-xs font-bold uppercase tracking-wider text-white transition-colors disabled:opacity-50 cursor-pointer ${
              tone === "danger"
                ? "bg-rose-600 hover:bg-rose-700"
                : "bg-[#1C1917] hover:bg-[#E84C3D]"
            }`}
          >
            {isBusy ? "Processing…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

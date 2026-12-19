"use client";

import { useEffect } from "react";
import Image from "next/image";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

interface GalleryLightboxProps {
  images: string[];
  title: string;
  isOpen: boolean;
  activeIndex: number;
  onSelectIndex: (index: number) => void;
  onClose: () => void;
}

export function GalleryLightbox({
  images,
  title,
  isOpen,
  activeIndex,
  onSelectIndex,
  onClose,
}: GalleryLightboxProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const total = images.length;

  useEffect(() => {
    if (!isOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowRight" && total > 1) {
        onSelectIndex((activeIndex + 1) % total);
      } else if (e.key === "ArrowLeft" && total > 1) {
        onSelectIndex((activeIndex - 1 + total) % total);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, activeIndex, total, onClose, onSelectIndex]);

  const handlePrev = () => {
    if (total <= 1) return;
    onSelectIndex((activeIndex - 1 + total) % total);
  };

  const handleNext = () => {
    if (total <= 1) return;
    onSelectIndex((activeIndex + 1) % total);
  };

  const currentSrc = images[activeIndex] ?? images[0];

  return (
    <AnimatePresence>
      {isOpen && total > 0 && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={`${title} photo gallery`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: prefersReducedMotion ? 0.1 : 0.22 }}
          className="fixed inset-0 z-[70] flex flex-col justify-between bg-black/95 text-white backdrop-blur-md"
        >
          {/* Top Bar: Counter + Title + Close */}
          <div className="flex items-center justify-between gap-4 px-4 py-4 sm:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <span className="shrink-0 rounded-full bg-white/15 px-3 py-1 font-[family-name:var(--font-mono)] text-xs font-semibold text-white">
                {activeIndex + 1} / {total}
              </span>
              <p className="truncate font-[family-name:var(--font-display)] text-sm font-semibold text-white/90 sm:text-base">
                {title}
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E84C3D]"
              aria-label="Close photo gallery"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          {/* Center Image Stage (clicking outside image frame closes modal) */}
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                onClose();
              }
            }}
            className="relative flex flex-1 items-center justify-center px-3 py-2 sm:px-16"
          >
            {total > 1 && (
              <button
                type="button"
                onClick={handlePrev}
                className="absolute left-2 z-20 inline-flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white ring-1 ring-white/25 transition-all hover:bg-[#E84C3D] hover:ring-[#E84C3D] cursor-pointer sm:left-6 sm:h-11 sm:w-11"
                aria-label="Previous photo"
              >
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              </button>
            )}

            <AnimatePresence mode="wait">
              <motion.div
                key={currentSrc}
                initial={
                  prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98 }
                }
                animate={{ opacity: 1, scale: 1 }}
                exit={
                  prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98 }
                }
                transition={{ duration: prefersReducedMotion ? 0.1 : 0.2 }}
                className="relative flex max-h-[75vh] w-full max-w-5xl items-center justify-center"
              >
                <Image
                  src={currentSrc}
                  alt={`${title} — photo ${activeIndex + 1} of ${total}`}
                  width={1600}
                  height={1067}
                  priority
                  className="max-h-[75vh] w-auto max-w-full rounded-xl object-contain shadow-2xl"
                />
              </motion.div>
            </AnimatePresence>

            {total > 1 && (
              <button
                type="button"
                onClick={handleNext}
                className="absolute right-2 z-20 inline-flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white ring-1 ring-white/25 transition-all hover:bg-[#E84C3D] hover:ring-[#E84C3D] cursor-pointer sm:right-6 sm:h-11 sm:w-11"
                aria-label="Next photo"
              >
                <ChevronRight className="h-5 w-5" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Bottom Thumbnail Strip */}
          <div className="flex items-center justify-center gap-2.5 overflow-x-auto px-4 py-4 sm:px-8">
            {images.map((imgSrc, idx) => {
              const active = idx === activeIndex;
              return (
                <button
                  key={`${imgSrc}-lb-${idx}`}
                  type="button"
                  onClick={() => onSelectIndex(idx)}
                  className={`relative h-14 w-20 shrink-0 overflow-hidden rounded-lg transition-all cursor-pointer sm:h-16 sm:w-24 ${
                    active
                      ? "ring-2 ring-[#E84C3D] opacity-100 scale-105"
                      : "opacity-55 hover:opacity-90"
                  }`}
                  aria-label={`Jump to photo ${idx + 1}`}
                  aria-current={active ? "true" : undefined}
                >
                  <Image
                    src={imgSrc}
                    alt={`${title} thumbnail ${idx + 1}`}
                    fill
                    sizes="96px"
                    className="object-cover"
                  />
                </button>
              );
            })}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

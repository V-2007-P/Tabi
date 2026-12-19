"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { motion, useScroll, useTransform } from "framer-motion";
import { Calendar, MapPin, Mic, Users } from "lucide-react";
import { FlatWorldMap } from "./FlatWorldMap";
import { useAuth } from "@/context/AuthContext";

const DESTINATION_CARDS = [
  {
    id: "beach",
    title: "Bali Coast",
    src: "/images/dest-beach.jpg",
    rotate: "-rotate-6",
    offset: "translate-y-2",
  },
  {
    id: "mountains",
    title: "Swiss Alps",
    src: "/images/dest-mountains.jpg",
    rotate: "rotate-3",
    offset: "-translate-y-3",
  },
  {
    id: "city",
    title: "Kyoto Dusk",
    src: "/images/dest-city.jpg",
    rotate: "rotate-6",
    offset: "translate-y-1",
  },
] as const;

export function TimelessHero() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [voiceActive, setVoiceActive] = useState(false);
  const [destinationInput, setDestinationInput] = useState("Bali, Indonesia");
  const { requireAuth } = useAuth();

  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ["start start", "end end"],
  });

  // Canvas background transition: Coral #E84C3D -> Editorial Cream #FAF8F5
  const canvasBg = useTransform(
    scrollYProgress,
    [0, 0.52, 0.72, 1],
    ["#E84C3D", "#E84C3D", "#FAF8F5", "#FAF8F5"]
  );

  // Act 1 (0% -> 30%): Giant headline scales & fades back
  const headlineScale = useTransform(scrollYProgress, [0, 0.3], [1, 1.14]);
  const headlineOpacity = useTransform(scrollYProgress, [0, 0.25, 0.38], [0.96, 0.15, 0]);

  // Act 1 (0% -> 24%): Side UI cards slide outward
  const leftCardX = useTransform(scrollYProgress, [0, 0.24], [0, -180]);
  const leftCardOpacity = useTransform(scrollYProgress, [0, 0.2], [1, 0]);
  const rightCardsX = useTransform(scrollYProgress, [0, 0.24], [0, 180]);
  const rightCardsOpacity = useTransform(scrollYProgress, [0, 0.2], [1, 0]);

  // Act 1 (0% -> 30%): Foreground traveler smoothly shrinks & tucks into boarding airplane
  const travelerScale = useTransform(scrollYProgress, [0, 0.18, 0.29], [1, 0.65, 0.2]);
  const travelerY = useTransform(scrollYProgress, [0, 0.18, 0.29], ["0vh", "8vh", "12vh"]);
  const travelerX = useTransform(scrollYProgress, [0, 0.29], ["0vw", "-4vw"]);
  const travelerOpacity = useTransform(scrollYProgress, [0, 0.23, 0.31], [1, 1, 0]);

  // Runway horizon appears during boarding & fades on takeoff
  const runwayOpacity = useTransform(scrollYProgress, [0.12, 0.24, 0.38, 0.48], [0, 0.7, 0.7, 0]);

  // Act 1 -> Act 2 -> Act 3: Commercial Airplane Arrival, Takeoff & Morph
  const planeX = useTransform(
    scrollYProgress,
    [0.12, 0.28, 0.42, 0.6, 0.7],
    ["-55vw", "-4vw", "4vw", "26vw", "4vw"]
  );
  const planeY = useTransform(
    scrollYProgress,
    [0.12, 0.28, 0.42, 0.6, 0.7],
    ["14vh", "14vh", "6vh", "-26vh", "-14vh"]
  );
  const planeRotate = useTransform(
    scrollYProgress,
    [0.26, 0.34, 0.56, 0.68],
    [0, -18, -20, -8]
  );
  const planeScale = useTransform(
    scrollYProgress,
    [0.12, 0.28, 0.56, 0.7],
    [0.85, 1, 0.92, 0.18]
  );
  const planeOpacity = useTransform(
    scrollYProgress,
    [0.1, 0.18, 0.64, 0.72],
    [0, 1, 1, 0]
  );

  // Act 2: Contrail & Clouds parallax
  const contrailLength = useTransform(scrollYProgress, [0.33, 0.6], [0, 1]);
  const contrailOpacity = useTransform(scrollYProgress, [0.32, 0.38, 0.6, 0.67], [0, 0.85, 0.85, 0]);

  const cloud1X = useTransform(scrollYProgress, [0.28, 0.68], ["15vw", "-30vw"]);
  const cloud1Y = useTransform(scrollYProgress, [0.28, 0.68], ["-6vh", "12vh"]);
  const cloud2X = useTransform(scrollYProgress, [0.28, 0.68], ["30vw", "-22vw"]);
  const cloud2Y = useTransform(scrollYProgress, [0.28, 0.68], ["10vh", "24vh"]);
  const cloudsOpacity = useTransform(scrollYProgress, [0.26, 0.35, 0.58, 0.68], [0, 0.9, 0.9, 0]);

  const handleExploreClick = () => {
    const el = document.getElementById("discover");
    el?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <section
      id="hero-story"
      ref={containerRef}
      className="relative h-[350vh] w-full"
      aria-label="Timeless Travel Interactive Hero"
    >
      <motion.div
        style={{ backgroundColor: canvasBg }}
        className="sticky top-0 flex h-screen w-full flex-col justify-between overflow-hidden"
      >
        {/* Subtle Warm Editorial Vignette during Coral Acts */}
        <motion.div
          style={{ opacity: useTransform(scrollYProgress, [0, 0.55, 0.7], [1, 1, 0]) }}
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_42%,rgba(255,255,255,0.12)_0%,transparent_62%)]"
          aria-hidden="true"
        />

        {/* ACT 1: Giant Background Condensed Headline */}
        <motion.div
          style={{ scale: headlineScale, opacity: headlineOpacity }}
          className="pointer-events-none absolute inset-x-0 top-[14%] z-10 flex items-center justify-center px-4 text-center sm:top-[16%]"
        >
          <h1 className="select-none font-[family-name:var(--font-condensed)] text-[17.5vw] leading-[0.88] tracking-[0.02em] text-white/95 sm:text-[13.5vw] lg:text-[11.5vw]">
            TIMELESS TRAVEL
          </h1>
        </motion.div>

        {/* ACT 1: Foreground Traveler Image overlapping the Headline */}
        <motion.div
          style={{
            scale: travelerScale,
            y: travelerY,
            x: travelerX,
            opacity: travelerOpacity,
          }}
          className="pointer-events-none absolute inset-x-0 bottom-[26%] z-20 flex justify-center sm:bottom-[4%]"
        >
          <div className="relative h-[40vh] w-[30vh] sm:h-[62vh] sm:w-[46vh] lg:h-[68vh] lg:w-[50vh]">
            <Image
              src="/images/hero-traveler.png"
              alt="Joyful traveler sitting on a silver suitcase holding passport and boarding pass"
              fill
              priority
              sizes="(max-width: 640px) 300px, 480px"
              className="object-contain drop-shadow-[0_24px_38px_rgba(0,0,0,0.28)]"
            />
          </div>
        </motion.div>

        {/* ACT 1 & 2: Runway Horizon */}
        <motion.div
          style={{ opacity: runwayOpacity }}
          className="pointer-events-none absolute inset-x-0 bottom-[22%] z-10 flex items-center justify-center"
          aria-hidden="true"
        >
          <div className="h-[1.5px] w-[88%] max-w-4xl bg-gradient-to-r from-transparent via-white/75 to-transparent" />
        </motion.div>

        {/* ACT 2: Parallax Passing Cloud Layers */}
        <motion.div
          style={{ opacity: cloudsOpacity }}
          className="pointer-events-none absolute inset-0 z-10"
          aria-hidden="true"
        >
          <motion.svg
            style={{ x: cloud1X, y: cloud1Y }}
            viewBox="0 0 220 90"
            className="absolute left-[18%] top-[24%] w-40 text-white/25 sm:w-56"
          >
            <path
              d="M35 72 H175 C192 72 204 60 204 46 C204 33 193 23 180 23 C174 10 158 2 140 2 C119 2 101 14 96 31 C90 27 82 25 74 25 C55 25 40 39 39 56 C26 57 18 65 35 72 Z"
              fill="currentColor"
            />
          </motion.svg>

          <motion.svg
            style={{ x: cloud2X, y: cloud2Y }}
            viewBox="0 0 220 90"
            className="absolute right-[12%] top-[44%] w-48 text-white/20 sm:w-64"
          >
            <path
              d="M35 72 H175 C192 72 204 60 204 46 C204 33 193 23 180 23 C174 10 158 2 140 2 C119 2 101 14 96 31 C90 27 82 25 74 25 C55 25 40 39 39 56 C26 57 18 65 35 72 Z"
              fill="currentColor"
            />
          </motion.svg>
        </motion.div>

        {/* ACT 2: Diagonal Takeoff Contrail */}
        <motion.svg
          style={{ opacity: contrailOpacity }}
          viewBox="0 0 1200 700"
          className="pointer-events-none absolute inset-0 z-10 h-full w-full"
          aria-hidden="true"
        >
          <motion.path
            d="M 280 510 Q 580 420 920 185"
            fill="none"
            stroke="rgba(255,255,255,0.65)"
            strokeWidth="3"
            strokeDasharray="10 10"
            strokeLinecap="round"
            style={{ pathLength: contrailLength }}
          />
        </motion.svg>

        {/* ACT 1 & 2: Stylized Commercial Airplane SVG */}
        <motion.div
          style={{
            x: planeX,
            y: planeY,
            rotate: planeRotate,
            scale: planeScale,
            opacity: planeOpacity,
          }}
          className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
        >
          <svg
            viewBox="0 0 420 160"
            className="w-[290px] drop-shadow-[0_24px_30px_rgba(0,0,0,0.22)] sm:w-[420px]"
            role="img"
            aria-label="Stylized commercial airplane taking off"
          >
            <defs>
              <linearGradient id="hero-plane-body" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#FFFFFF" />
                <stop offset="68%" stopColor="#F1F5F9" />
                <stop offset="100%" stopColor="#CBD5E1" />
              </linearGradient>
            </defs>
            {/* Tail Fin */}
            <path d="M 64 78 L 28 22 L 56 22 L 96 76 Z" fill="#111827" />
            <path d="M 48 76 L 18 68 L 32 82 L 74 82 Z" fill="#E2E8F0" />
            {/* Fuselage */}
            <path
              d="M 48 82 C 48 68, 72 60, 120 60 L 315 60 C 355 60, 392 72, 405 84 C 392 96, 355 104, 310 104 L 106 104 C 70 104, 48 94, 48 82 Z"
              fill="url(#hero-plane-body)"
            />
            {/* Coral Accent Stripe */}
            <line x1="68" y1="84" x2="375" y2="84" stroke="#E84C3D" strokeWidth="3" />
            {/* Cockpit */}
            <path d="M 352 65 L 380 73 L 380 80 L 352 78 Z" fill="#111827" />
            {/* Cabin Windows */}
            <g fill="#1E293B" opacity="0.85">
              {[128, 144, 160, 176, 192, 208, 224, 240, 256, 272, 288, 304, 320].map((wx) => (
                <rect key={wx} x={wx} y="70" width="7" height="7" rx="2.5" />
              ))}
            </g>
            {/* Swept Main Wing */}
            <path d="M 190 88 L 128 124 L 164 124 L 245 90 Z" fill="#E2E8F0" />
            {/* Turbofan Engine */}
            <rect x="178" y="106" width="38" height="15" rx="7" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1" />
            <ellipse cx="214" cy="113.5" rx="3.5" ry="6.5" fill="#111827" />
          </svg>
        </motion.div>

        {/* ACT 3: Seamless Morph into Flat 2D World Map */}
        <FlatWorldMap scrollYProgress={scrollYProgress} />

        {/* INITIAL HERO FLOATING UI (Bottom-Left Concierge & Bottom-Right Cards) */}
        <div className="pointer-events-none relative z-30 mt-auto w-full px-4 pb-20 sm:px-8 sm:pb-10 lg:px-12">
          <div className="mx-auto flex max-w-7xl flex-col items-stretch justify-between gap-6 lg:flex-row lg:items-end">
            {/* Bottom-Left: TOUR & PACKAGE AI Concierge Glass Card */}
            <motion.div
              style={{ x: leftCardX, opacity: leftCardOpacity }}
              className="pointer-events-auto w-full max-w-[390px] rounded-2xl border border-white/25 bg-white/15 p-4 text-white shadow-[0_24px_48px_-12px_rgba(0,0,0,0.22)] backdrop-blur-md sm:p-5"
            >
              <div className="mb-3 flex items-center justify-between">
                <span className="font-[family-name:var(--font-mono)] text-[11px] font-semibold uppercase tracking-[0.14em] text-white/95">
                  TOUR &amp; PACKAGE
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (
                      !requireAuth({
                        type: "open_concierge",
                        returnTo: "/",
                        mode: "voice",
                        ...(destinationInput.trim()
                          ? { prompt: destinationInput.trim() }
                          : {}),
                      })
                    ) {
                      return;
                    }
                    setVoiceActive((prev) => !prev);
                    window.dispatchEvent(
                      new CustomEvent("tabi:open-concierge", {
                        detail: {
                          mode: "voice",
                          ...(destinationInput.trim()
                            ? { prompt: destinationInput.trim() }
                            : {}),
                        },
                      })
                    );
                  }}
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition-all cursor-pointer ${
                    voiceActive
                      ? "border-white bg-white text-[#E84C3D] shadow-[0_0_16px_rgba(255,255,255,0.65)]"
                      : "border-white/30 bg-white/10 text-white hover:bg-white/20"
                  }`}
                  aria-label="Toggle voice-driven travel search"
                  aria-pressed={voiceActive}
                >
                  <Mic className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="col-span-2 rounded-xl border border-white/20 bg-white/10 px-3 py-2">
                  <label htmlFor="concierge-dest" className="block text-[10px] uppercase tracking-wider text-white/75">
                    Destination or AI Prompt
                  </label>
                  <div className="mt-0.5 flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-white/85" aria-hidden="true" />
                    <input
                      id="concierge-dest"
                      type="text"
                      value={destinationInput}
                      onChange={(e) => setDestinationInput(e.target.value)}
                      className="w-full bg-transparent text-xs font-medium text-white placeholder-white/60 focus:outline-none sm:text-sm"
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-white/20 bg-white/10 px-3 py-2">
                  <span className="block text-[10px] uppercase tracking-wider text-white/75">
                    Departure
                  </span>
                  <div className="mt-0.5 flex items-center gap-1.5 text-xs font-medium">
                    <Calendar className="h-3.5 w-3.5 text-white/85" aria-hidden="true" />
                    <span>May 14</span>
                  </div>
                </div>

                <div className="rounded-xl border border-white/20 bg-white/10 px-3 py-2">
                  <span className="block text-[10px] uppercase tracking-wider text-white/75">
                    Travelers
                  </span>
                  <div className="mt-0.5 flex items-center gap-1.5 text-xs font-medium">
                    <Users className="h-3.5 w-3.5 text-white/85" aria-hidden="true" />
                    <span>2 Guests</span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleExploreClick}
                className="mt-3.5 flex h-10 w-full items-center justify-center rounded-xl bg-white text-xs font-bold uppercase tracking-[0.08em] text-[#E84C3D] shadow-sm transition-transform duration-200 hover:scale-[1.01] active:scale-[0.99] cursor-pointer"
              >
                EXPLORE NOW
              </button>
            </motion.div>

            {/* Bottom-Right: Tilted Floating Destination Cards + 50K+ Happy Travelers */}
            <motion.div
              style={{ x: rightCardsX, opacity: rightCardsOpacity }}
              className="pointer-events-auto hidden flex-col items-end gap-4 md:flex"
            >
              <div className="flex items-center gap-3">
                {DESTINATION_CARDS.map((card) => (
                  <div
                    key={card.id}
                    className={`group relative h-28 w-24 overflow-hidden rounded-2xl border-2 border-white/70 bg-white/10 shadow-xl transition-transform duration-300 hover:rotate-0 hover:scale-105 ${card.rotate} ${card.offset}`}
                  >
                    <Image
                      src={card.src}
                      alt={card.title}
                      fill
                      sizes="112px"
                      className="object-cover"
                    />
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-2 py-1.5">
                      <p className="text-[10px] font-semibold text-white">{card.title}</p>
                    </div>
                  </div>
                ))}
              </div>

              {/* 50K+ Happy Travelers Avatar Badge */}
              <div className="flex items-center gap-3 rounded-full border border-white/25 bg-white/15 px-3.5 py-1.5 backdrop-blur-md">
                <div className="flex -space-x-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full border border-white bg-[#1E293B] text-[9px] font-bold text-white">
                    AR
                  </span>
                  <span className="flex h-6 w-6 items-center justify-center rounded-full border border-white bg-[#0F766E] text-[9px] font-bold text-white">
                    MK
                  </span>
                  <span className="flex h-6 w-6 items-center justify-center rounded-full border border-white bg-[#B45309] text-[9px] font-bold text-white">
                    SL
                  </span>
                </div>
                <div className="text-left leading-tight">
                  <p className="text-xs font-bold text-white">50K+</p>
                  <p className="text-[10px] text-white/85">Happy Travelers</p>
                </div>
              </div>
            </motion.div>
          </div>
        </div>
      </motion.div>
    </section>
  );
}

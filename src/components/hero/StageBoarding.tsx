"use client";

import { useEffect, useRef } from "react";
import { createBoardingTakeoffTimeline } from "@/lib/animations/hero-sequences";

interface StageBoardingProps {
  reducedMotion: boolean;
}

export function StageBoarding({ reducedMotion }: StageBoardingProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const environmentRef = useRef<SVGGElement | null>(null);
  const towerBeaconRef = useRef<SVGCircleElement | null>(null);
  const passengerRef = useRef<SVGGElement | null>(null);
  const legFrontRef = useRef<SVGGElement | null>(null);
  const legBackRef = useRef<SVGGElement | null>(null);
  const armFrontRef = useRef<SVGGElement | null>(null);
  const armBackRef = useRef<SVGGElement | null>(null);
  const luggageRef = useRef<SVGGElement | null>(null);
  const stairsRef = useRef<SVGGElement | null>(null);
  const cabinDoorRef = useRef<SVGRectElement | null>(null);
  const airplaneRef = useRef<SVGGElement | null>(null);
  const landingGearRef = useRef<SVGGElement | null>(null);
  const groundShadowRef = useRef<SVGEllipseElement | null>(null);
  const trail1Ref = useRef<SVGPathElement | null>(null);
  const trail2Ref = useRef<SVGPathElement | null>(null);
  const atmosphericFlashRef = useRef<SVGEllipseElement | null>(null);

  useEffect(() => {
    if (
      !svgRef.current ||
      !environmentRef.current ||
      !towerBeaconRef.current ||
      !passengerRef.current ||
      !legFrontRef.current ||
      !legBackRef.current ||
      !armFrontRef.current ||
      !armBackRef.current ||
      !luggageRef.current ||
      !stairsRef.current ||
      !cabinDoorRef.current ||
      !airplaneRef.current ||
      !landingGearRef.current ||
      !groundShadowRef.current ||
      !trail1Ref.current ||
      !trail2Ref.current ||
      !atmosphericFlashRef.current
    ) {
      return;
    }

    const ctx = createBoardingTakeoffTimeline(
      {
        root: svgRef.current,
        environment: environmentRef.current,
        towerBeacon: towerBeaconRef.current,
        passenger: passengerRef.current,
        legFront: legFrontRef.current,
        legBack: legBackRef.current,
        armFront: armFrontRef.current,
        armBack: armBackRef.current,
        luggage: luggageRef.current,
        stairs: stairsRef.current,
        cabinDoor: cabinDoorRef.current,
        airplane: airplaneRef.current,
        landingGear: landingGearRef.current,
        groundShadow: groundShadowRef.current,
        contrails: [trail1Ref.current, trail2Ref.current],
        atmosphericFlash: atmosphericFlashRef.current,
      },
      reducedMotion
    );

    return () => {
      ctx.revert();
    };
  }, [reducedMotion]);

  return (
    <div className="relative flex h-full w-full flex-col items-center justify-center bg-transparent">
      <svg
        ref={svgRef}
        viewBox="0 0 640 420"
        className="h-auto w-full max-w-[640px] overflow-visible bg-transparent"
        role="img"
        aria-label="Cinematic airport boarding and diagonal takeoff animation"
      >
        <defs>
          {/* Atmospheric horizon & sky glow */}
          <radialGradient id="sky-atmosphere" cx="56%" cy="62%" r="52%">
            <stop offset="0%" stopColor="#FB923C" stopOpacity="0.18" />
            <stop offset="42%" stopColor="#F472B6" stopOpacity="0.1" />
            <stop offset="72%" stopColor="#1E3A8A" stopOpacity="0.08" />
            <stop offset="100%" stopColor="#060B16" stopOpacity="0" />
          </radialGradient>

          <radialGradient id="departure-flash" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#060B16" stopOpacity="0" />
          </radialGradient>

          {/* Fuselage metallic-ivory shading */}
          <linearGradient id="fuselage-grad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#F8FAFC" />
            <stop offset="55%" stopColor="#E2E8F0" />
            <stop offset="100%" stopColor="#94A3B8" />
          </linearGradient>

          {/* Wing & Tail gradients */}
          <linearGradient id="wing-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#E2E8F0" />
            <stop offset="100%" stopColor="#64748B" />
          </linearGradient>

          <linearGradient id="tail-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#22D3EE" />
            <stop offset="55%" stopColor="#0284C7" />
            <stop offset="100%" stopColor="#0F172A" />
          </linearGradient>

          <linearGradient id="runway-surface" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#060B16" stopOpacity="0" />
            <stop offset="20%" stopColor="#0F172A" stopOpacity="0.7" />
            <stop offset="80%" stopColor="#0F172A" stopOpacity="0.7" />
            <stop offset="100%" stopColor="#060B16" stopOpacity="0" />
          </linearGradient>

          <linearGradient id="contrail-grad" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#22D3EE" stopOpacity="0" />
            <stop offset="45%" stopColor="#38BDF8" stopOpacity="0.65" />
            <stop offset="100%" stopColor="#F8FAFC" stopOpacity="0.9" />
          </linearGradient>

          <filter id="soft-glow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Soft atmospheric backdrop blending into hero canvas */}
        <circle cx="340" cy="235" r="210" fill="url(#sky-atmosphere)" />
        <ellipse
          ref={atmosphericFlashRef}
          cx="455"
          cy="115"
          rx="145"
          ry="95"
          fill="url(#departure-flash)"
        />

        {/* Airport Environment */}
        <g ref={environmentRef}>
          {/* Distant Terminal Silhouette */}
          <path
            d="M 48 296 L 70 272 L 220 272 L 236 296 Z"
            fill="#0B1324"
            opacity="0.85"
          />
          {/* Terminal architectural glass strip */}
          <line
            x1="78"
            y1="283"
            x2="214"
            y2="283"
            stroke="#38BDF8"
            strokeWidth="2"
            opacity="0.35"
          />

          {/* Air Traffic Control Tower */}
          <g transform="translate(248, 212)">
            <path d="M 8 84 L 12 22 L 20 22 L 24 84 Z" fill="#0D1629" />
            <path d="M 2 22 L 6 10 L 26 10 L 30 22 Z" fill="#1E293B" />
            <line x1="7" y1="15" x2="25" y2="15" stroke="#22D3EE" strokeWidth="1.5" opacity="0.6" />
            <line x1="16" y1="10" x2="16" y2="2" stroke="#94A3B8" strokeWidth="1.2" />
            <circle
              ref={towerBeaconRef}
              cx="16"
              cy="2"
              r="2.4"
              fill="#22D3EE"
              filter="url(#soft-glow)"
            />
          </g>

          {/* Runway Surface */}
          <path
            d="M 10 318 L 630 318 L 605 344 L 35 344 Z"
            fill="url(#runway-surface)"
          />
          <line
            x1="28"
            y1="318"
            x2="612"
            y2="318"
            stroke="rgba(148, 163, 184, 0.2)"
            strokeWidth="1"
          />
          {/* Runway Centerline Markings */}
          <line
            x1="60"
            y1="330"
            x2="580"
            y2="330"
            stroke="rgba(226, 232, 240, 0.24)"
            strokeWidth="1.8"
            strokeDasharray="18 22"
          />
          {/* Subtle Runway Edge Lights */}
          {[90, 175, 260, 345, 430, 515].map((lx) => (
            <circle
              key={lx}
              cx={lx}
              cy="318"
              r="1.6"
              fill="#38BDF8"
              opacity="0.55"
            />
          ))}
        </g>

        {/* Ground Contact Shadow under Airplane */}
        <ellipse
          ref={groundShadowRef}
          cx="332"
          cy="322"
          rx="125"
          ry="7"
          fill="#020617"
          opacity="0.55"
        />

        {/* Smooth Aerodynamic Contrails */}
        <g filter="url(#soft-glow)">
          <path
            ref={trail1Ref}
            d="M 275 278 Q 410 220 578 72"
            fill="none"
            stroke="url(#contrail-grad)"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <path
            ref={trail2Ref}
            d="M 295 292 Q 430 236 595 92"
            fill="none"
            stroke="url(#contrail-grad)"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </g>

        {/* Commercial Aircraft (Realistic Proportions & Shading) */}
        <g ref={airplaneRef}>
          {/* Landing Gear Bogies */}
          <g ref={landingGearRef}>
            {/* Nose Gear */}
            <line x1="422" y1="292" x2="422" y2="315" stroke="#94A3B8" strokeWidth="2.4" />
            <circle cx="422" cy="316" r="4.5" fill="#0F172A" stroke="#CBD5E1" strokeWidth="1.5" />
            {/* Main Gear */}
            <line x1="305" y1="293" x2="305" y2="315" stroke="#94A3B8" strokeWidth="3" />
            <circle cx="299" cy="316" r="5" fill="#0F172A" stroke="#CBD5E1" strokeWidth="1.5" />
            <circle cx="310" cy="316" r="5" fill="#0F172A" stroke="#CBD5E1" strokeWidth="1.5" />
          </g>

          {/* Far Wing (subtle depth) */}
          <path
            d="M 332 272 L 368 242 L 385 242 L 352 272 Z"
            fill="#475569"
            opacity="0.7"
          />

          {/* Vertical Tailfin */}
          <path
            d="M 205 268 L 176 208 L 204 208 L 236 266 Z"
            fill="url(#tail-grad)"
          />
          {/* Horizontal Tail Stabilizer */}
          <path
            d="M 192 274 L 166 266 L 178 279 L 214 279 Z"
            fill="#CBD5E1"
          />

          {/* Sculpted Fuselage */}
          <path
            d="M 192 273 C 192 259, 214 252, 260 252 L 404 252 C 436 252, 468 263, 478 276 C 466 289, 434 294, 398 294 L 240 294 C 210 294, 192 284, 192 273 Z"
            fill="url(#fuselage-grad)"
          />

          {/* Subtle fuselage belly shading */}
          <path
            d="M 218 286 L 444 286 C 428 292, 412 294, 398 294 L 240 294 C 228 294, 222 290, 218 286 Z"
            fill="#64748B"
            opacity="0.45"
          />

          {/* Cyan livery accent stripe */}
          <path
            d="M 206 276 L 456 276"
            stroke="#0EA5E9"
            strokeWidth="2"
            opacity="0.7"
          />

          {/* Cockpit Glazing */}
          <path
            d="M 432 257 L 456 265 L 456 272 L 432 270 Z"
            fill="#0F172A"
            stroke="#38BDF8"
            strokeWidth="0.9"
          />

          {/* Open Cabin Door (seals after boarding) */}
          <rect
            ref={cabinDoorRef}
            x="246"
            y="259"
            width="13"
            height="25"
            rx="2.5"
            fill="#09111F"
            stroke="#38BDF8"
            strokeWidth="1.2"
          />

          {/* Cabin Windows */}
          <g fill="#0F172A" opacity="0.85">
            {[272, 285, 298, 311, 324, 337, 350, 363, 376, 389, 402, 415].map((wx) => (
              <rect key={wx} x={wx} y="263" width="6.5" height="6" rx="2" />
            ))}
          </g>

          {/* Swept Main Wing with Winglet */}
          <path
            d="M 316 278 L 260 307 L 288 307 L 362 280 Z"
            fill="url(#wing-grad)"
          />
          <path
            d="M 260 307 L 254 297 L 264 305 Z"
            fill="#22D3EE"
          />

          {/* Turbofan Engine Nacelle */}
          <g transform="translate(300, 292)">
            <rect x="0" y="0" width="34" height="14" rx="6" fill="#E2E8F0" />
            <ellipse cx="32" cy="7" rx="3.5" ry="6.5" fill="#0F172A" stroke="#94A3B8" strokeWidth="1" />
            <rect x="0" y="3" width="8" height="8" rx="2" fill="#475569" />
          </g>
        </g>

        {/* Detailed Mobile Boarding Stairs */}
        <g ref={stairsRef}>
          {/* Stair Ground Shadow */}
          <ellipse cx="212" cy="321" rx="38" ry="3.5" fill="#020617" opacity="0.5" />
          {/* Support Chassis */}
          <rect x="178" y="311" width="68" height="6" rx="2" fill="#1E293B" />
          <circle cx="188" cy="318" r="4" fill="#0F172A" stroke="#64748B" strokeWidth="1.4" />
          <circle cx="236" cy="318" r="4" fill="#0F172A" stroke="#64748B" strokeWidth="1.4" />
          {/* Angled Stair Stringer */}
          <path
            d="M 182 311 L 238 259 L 252 259 L 252 267 L 198 311 Z"
            fill="#1E293B"
            stroke="#334155"
            strokeWidth="1"
          />
          {/* Individual Stair Treads */}
          {[0, 1, 2, 3, 4, 5].map((step) => (
            <line
              key={step}
              x1={188 + step * 8.5}
              y1={305 - step * 8.5}
              x2={198 + step * 8.5}
              y2={305 - step * 8.5}
              stroke="#94A3B8"
              strokeWidth="1.6"
            />
          ))}
          {/* Safety Handrail */}
          <line x1="180" y1="296" x2="238" y2="244" stroke="#38BDF8" strokeWidth="1.4" opacity="0.8" />
          <line x1="182" y1="311" x2="182" y2="296" stroke="#64748B" strokeWidth="1.2" />
          <line x1="238" y1="259" x2="238" y2="244" stroke="#64748B" strokeWidth="1.2" />
        </g>

        {/* Detailed Articulated Human Passenger + Rolling Carry-On */}
        <g transform="translate(72, 266)">
          <g ref={passengerRef}>
            {/* Rolling Carry-On Suitcase */}
          <g ref={luggageRef} transform="translate(-14, 24)">
            <rect x="0" y="4" width="11" height="17" rx="2" fill="#1E293B" stroke="#38BDF8" strokeWidth="1.1" />
            <line x1="5.5" y1="4" x2="9" y2="-4" stroke="#94A3B8" strokeWidth="1.3" />
            <circle cx="2.5" cy="22" r="1.8" fill="#64748B" />
            <circle cx="8.5" cy="22" r="1.8" fill="#64748B" />
          </g>

          {/* Back Arm */}
          <g ref={armBackRef} transform="translate(0, 15)">
            <path d="M 0 0 L -5 13" stroke="#94A3B8" strokeWidth="3.2" strokeLinecap="round" />
          </g>

          {/* Back Leg */}
          <g ref={legBackRef} transform="translate(0, 29)">
            <path d="M 0 0 L -4 11 L -6 21" fill="none" stroke="#475569" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M -7 21 L -2 21" stroke="#E2E8F0" strokeWidth="2.5" strokeLinecap="round" />
          </g>

          {/* Coat / Torso */}
          <path
            d="M -4 12 C -4 10, 4 10, 5 12 L 6 30 L -5 30 Z"
            fill="#E2E8F0"
          />

          {/* Front Leg */}
          <g ref={legFrontRef} transform="translate(1, 29)">
            <path d="M 0 0 L 4 11 L 5 21" fill="none" stroke="#64748B" strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M 4 21 L 9 21" stroke="#F8FAFC" strokeWidth="2.5" strokeLinecap="round" />
          </g>

          {/* Front Arm */}
          <g ref={armFrontRef} transform="translate(1, 15)">
            <path d="M 0 0 L 5 13" stroke="#CBD5E1" strokeWidth="3.2" strokeLinecap="round" />
          </g>

          {/* Head & Hair Silhouette */}
          <circle cx="0.5" cy="5.5" r="4.5" fill="#F8FAFC" />
          <path d="M -3.5 4.5 C -3 0.5, 4 0.5, 4.8 4" fill="#1E293B" />
          </g>
        </g>
      </svg>

      {/* Subtle Editorial Caption — No Card Border */}
      <p className="mt-2 text-center font-[family-name:var(--font-display)] text-sm font-medium tracking-[-0.01em] text-[#CBD5E1] sm:text-[15px]">
        Your journey, cleared for takeoff in minutes.
      </p>
    </div>
  );
}

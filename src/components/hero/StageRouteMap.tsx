"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { geoGraticule10, geoOrthographic, geoPath } from "d3-geo";
import { feature } from "topojson-client";
import countriesAtlas from "world-atlas/countries-110m.json";

interface StageRouteMapProps {
  reducedMotion: boolean;
}

interface Destination {
  id: string;
  city: string;
  code: string;
  coords: [number, number]; // [lon, lat]
  labelOffset: [number, number];
  delay: number;
}

const DESTINATIONS: Destination[] = [
  { id: "zrh", city: "Zurich", code: "ZRH", coords: [8.5417, 47.3769], labelOffset: [-10, -14], delay: 0.15 },
  { id: "dxb", city: "Dubai", code: "DXB", coords: [55.2708, 25.2048], labelOffset: [-12, 18], delay: 0.45 },
  { id: "kuu", city: "Manali", code: "KUU", coords: [77.1892, 32.2432], labelOffset: [12, -10], delay: 0.75 },
  { id: "goi", city: "Goa", code: "GOI", coords: [73.8278, 15.4909], labelOffset: [-12, 20], delay: 1.05 },
  { id: "dps", city: "Bali", code: "DPS", coords: [115.1889, -8.4095], labelOffset: [-10, 18], delay: 1.35 },
];

const SECONDARY_ROUTES: Array<[string, string]> = [
  ["zrh", "dxb"],
  ["dxb", "kuu"],
  ["kuu", "goi"],
];

const GLOBE_SIZE = 440;
const GLOBE_CENTER = GLOBE_SIZE / 2;

export function StageRouteMap({ reducedMotion }: StageRouteMapProps) {
  const activeRouteRef = useRef<SVGPathElement | null>(null);
  const [planeTransform, setPlaneTransform] = useState<{
    x: number;
    y: number;
    angle: number;
  } | null>(null);

  const globeData = useMemo(() => {
    const projection = geoOrthographic()
      .scale(205)
      .translate([GLOBE_CENTER, GLOBE_CENTER])
      .rotate([-56, -20, 0])
      .clipAngle(90);

    const pathGen = geoPath(projection);

    // Convert TopoJSON countries to GeoJSON FeatureCollection
    const topology = countriesAtlas as unknown as Parameters<typeof feature>[0];
    const countriesObject = (
      countriesAtlas as unknown as { objects: { countries: Parameters<typeof feature>[1] } }
    ).objects.countries;
    const landGeo = feature(topology, countriesObject);

    const landPath = pathGen(landGeo) ?? "";
    const graticulePath = pathGen(geoGraticule10()) ?? "";
    const spherePath = pathGen({ type: "Sphere" }) ?? "";

    const destinationMap = new Map(DESTINATIONS.map((d) => [d.id, d]));

    const secondaryPaths = SECONDARY_ROUTES.map(([fromId, toId]) => {
      const from = destinationMap.get(fromId)!;
      const to = destinationMap.get(toId)!;
      const d =
        pathGen({
          type: "LineString",
          coordinates: [from.coords, to.coords],
        }) ?? "";
      return { id: `${fromId}-${toId}`, d };
    });

    // Primary multi-leg great-circle corridor: Zurich -> Dubai -> Goa -> Bali
    const primaryCorridor =
      pathGen({
        type: "LineString",
        coordinates: [
          destinationMap.get("zrh")!.coords,
          destinationMap.get("dxb")!.coords,
          destinationMap.get("goi")!.coords,
          destinationMap.get("dps")!.coords,
        ],
      }) ?? "";

    const projectedNodes = DESTINATIONS.map((dest) => {
      const pt = projection(dest.coords);
      return {
        ...dest,
        x: pt ? pt[0] : GLOBE_CENTER,
        y: pt ? pt[1] : GLOBE_CENTER,
        visible: pt !== null,
      };
    });

    return {
      landPath,
      graticulePath,
      spherePath,
      secondaryPaths,
      primaryCorridor,
      projectedNodes,
    };
  }, []);

  useEffect(() => {
    if (reducedMotion) return;

    const pathEl = activeRouteRef.current;
    if (!pathEl) return;

    const totalLen = pathEl.getTotalLength();
    if (!totalLen) return;

    let rafId = 0;
    let startTime: number | null = null;
    const durationMs = 5200;

    const tick = (ts: number) => {
      if (startTime === null) startTime = ts;
      const elapsed = (ts - startTime) % durationMs;
      const progress = elapsed / durationMs;
      const dist = progress * totalLen;
      const nextDist = Math.min(totalLen, dist + 2);

      const pt = pathEl.getPointAtLength(dist);
      const nextPt = pathEl.getPointAtLength(nextDist);
      const angle = (Math.atan2(nextPt.y - pt.y, nextPt.x - pt.x) * 180) / Math.PI;

      setPlaneTransform({ x: pt.x, y: pt.y, angle });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [reducedMotion]);

  const fallbackNode = globeData.projectedNodes[1]; // Dubai
  const activePlane = reducedMotion
    ? { x: fallbackNode.x, y: fallbackNode.y, angle: 28 }
    : planeTransform ?? { x: fallbackNode.x, y: fallbackNode.y, angle: 28 };

  return (
    <div className="relative flex h-full w-full flex-col items-center justify-center bg-transparent">
      <div className="relative flex w-full max-w-[460px] items-center justify-center">
        {/* Atmospheric Outer Halo */}
        <div
          className="pointer-events-none absolute inset-4 rounded-full bg-[#22D3EE] opacity-[0.07] blur-3xl"
          aria-hidden="true"
        />

        <svg
          viewBox={`0 0 ${GLOBE_SIZE} ${GLOBE_SIZE}`}
          className="h-auto w-full overflow-visible bg-transparent"
          role="img"
          aria-label="3D global flight route visualization connecting Zurich, Dubai, Manali, Goa, and Bali"
        >
          <defs>
            {/* 3D Globe Ocean Shading */}
            <radialGradient id="globe-ocean" cx="38%" cy="32%" r="68%">
              <stop offset="0%" stopColor="#132544" />
              <stop offset="55%" stopColor="#0A1428" />
              <stop offset="100%" stopColor="#040812" />
            </radialGradient>

            {/* Atmospheric Rim Light */}
            <radialGradient id="globe-rim" cx="50%" cy="50%" r="50%">
              <stop offset="82%" stopColor="#22D3EE" stopOpacity="0" />
              <stop offset="96%" stopColor="#38BDF8" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#22D3EE" stopOpacity="0.35" />
            </radialGradient>

            <filter id="city-glow" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="2.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>

            <filter id="plane-pop" x="-60%" y="-60%" width="220%" height="220%">
              <feGaussianBlur stdDeviation="3" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* 3D Globe Sphere */}
          <path d={globeData.spherePath} fill="url(#globe-ocean)" />

          {/* Subtle Latitude/Longitude Graticule */}
          <path
            d={globeData.graticulePath}
            fill="none"
            stroke="rgba(148, 163, 184, 0.08)"
            strokeWidth="0.7"
          />

          {/* Real Geographical Landmasses */}
          <path
            d={globeData.landPath}
            fill="#132642"
            stroke="rgba(56, 189, 248, 0.28)"
            strokeWidth="0.7"
          />

          {/* Atmospheric Rim Overlay */}
          <path
            d={globeData.spherePath}
            fill="url(#globe-rim)"
            stroke="rgba(56, 189, 248, 0.25)"
            strokeWidth="1"
          />

          {/* Secondary Curved Flight Paths */}
          {globeData.secondaryPaths.map((route, idx) => (
            <motion.path
              key={route.id}
              d={route.d}
              fill="none"
              stroke="rgba(226, 232, 240, 0.35)"
              strokeWidth="1.3"
              strokeDasharray="4 5"
              initial={reducedMotion ? false : { pathLength: 0, opacity: 0 }}
              animate={{ pathLength: 1, opacity: 1 }}
              transition={{ duration: 1.1, delay: idx * 0.2, ease: "easeOut" }}
            />
          ))}

          {/* Primary Great-Circle Flight Corridor */}
          <motion.path
            ref={activeRouteRef}
            d={globeData.primaryCorridor}
            fill="none"
            stroke="#22D3EE"
            strokeWidth="2.1"
            strokeLinecap="round"
            filter="url(#city-glow)"
            initial={reducedMotion ? false : { pathLength: 0, opacity: 0 }}
            animate={{ pathLength: 1, opacity: 0.95 }}
            transition={{ duration: 1.5, ease: [0.22, 1, 0.36, 1] }}
          />

          {/* Destination Markers & Subtle Glowing City Labels */}
          {globeData.projectedNodes.map(
            (node) =>
              node.visible && (
                <g key={node.id} transform={`translate(${node.x}, ${node.y})`}>
                  {!reducedMotion && (
                    <motion.circle
                      r="11"
                      fill="none"
                      stroke="#22D3EE"
                      strokeWidth="1"
                      initial={{ scale: 0.5, opacity: 0.7 }}
                      animate={{ scale: 1.8, opacity: 0 }}
                      transition={{
                        duration: 2.4,
                        repeat: Infinity,
                        delay: node.delay,
                        ease: "easeOut",
                      }}
                    />
                  )}
                  <circle
                    r="4.2"
                    fill="#22D3EE"
                    fillOpacity="0.25"
                    stroke="#22D3EE"
                    strokeWidth="1.2"
                    filter="url(#city-glow)"
                  />
                  <circle r="2" fill="#F8FAFC" />

                  <g transform={`translate(${node.labelOffset[0]}, ${node.labelOffset[1]})`}>
                    <text
                      x="0"
                      y="0"
                      fill="#F8FAFC"
                      fontSize="11.5"
                      fontFamily="var(--font-display)"
                      fontWeight="600"
                      style={{
                        textShadow: "0 2px 10px rgba(6, 11, 22, 0.95)",
                      }}
                    >
                      {node.city}
                    </text>
                  </g>
                </g>
              )
          )}

          {/* Animated Aircraft Indicator Travelling Along Great-Circle Route */}
          <g
            transform={`translate(${activePlane.x}, ${activePlane.y}) rotate(${activePlane.angle})`}
          >
            {/* Subtle white dot beacon so it never merges with the route */}
            <circle r="10" fill="rgba(255, 255, 255, 0.16)" />
            <circle cx="-11" cy="0" r="2.2" fill="#FFFFFF" opacity="0.9" />
            {/* Distinct warm sunset-amber aircraft silhouette */}
            <path
              d="M 11 0 L -2 -2.2 L -6 -8.5 L -8.5 -8.5 L -5.8 -1.8 L -10 -1.2 L -12.5 -4 L -14 -4 L -12.5 0 L -14 4 L -12.5 4 L -10 1.2 L -5.8 1.8 L -8.5 8.5 L -6 8.5 L -2 2.2 Z"
              fill="#FB923C"
              stroke="#060B16"
              strokeWidth="0.9"
              strokeLinejoin="round"
              filter="url(#plane-pop)"
            />
          </g>
        </svg>
      </div>

      {/* Subtle Editorial Caption — No Card Border */}
      <p className="mt-2 text-center font-[family-name:var(--font-display)] text-sm font-medium tracking-[-0.01em] text-[#CBD5E1] sm:text-[15px]">
        Seamless multi-city routes across the world&apos;s finest escapes.
      </p>
    </div>
  );
}

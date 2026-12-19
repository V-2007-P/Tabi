"use client";

import { useMemo } from "react";
import { motion, useTransform, type MotionValue } from "framer-motion";
import { geoNaturalEarth1, geoPath } from "d3-geo";
import { feature } from "topojson-client";
import countriesAtlas from "world-atlas/countries-110m.json";
import { Plane } from "lucide-react";

interface FlatWorldMapProps {
  scrollYProgress: MotionValue<number>;
}

interface MapDestination {
  id: string;
  city: string;
  price: string;
  coords: [number, number]; // [lon, lat]
  cardPosition: string; // relative placement from the exact pin
  popStart: number;
}

const MAP_DESTINATIONS: MapDestination[] = [
  {
    id: "del",
    city: "New Delhi",
    price: "Origin Hub",
    coords: [77.209, 28.6139],
    cardPosition: "-translate-x-1/2 translate-y-4",
    popStart: 0.68,
  },
  {
    id: "zrh",
    city: "Zurich",
    price: "From $1,240",
    coords: [8.5417, 47.3769],
    cardPosition: "-translate-x-[85%] -translate-y-[125%]",
    popStart: 0.74,
  },
  {
    id: "dps",
    city: "Bali",
    price: "From $780",
    coords: [115.1889, -8.4095],
    cardPosition: "-translate-x-1/2 translate-y-4",
    popStart: 0.8,
  },
  {
    id: "tyo",
    city: "Tokyo",
    price: "From $1,120",
    coords: [139.6917, 35.6895],
    cardPosition: "-translate-x-[15%] -translate-y-[125%]",
    popStart: 0.85,
  },
];

const MAP_WIDTH = 1100;
const MAP_HEIGHT = 540;

function FloatingCityCard({
  dest,
  xPct,
  yPct,
  scrollYProgress,
}: {
  dest: MapDestination;
  xPct: number;
  yPct: number;
  scrollYProgress: MotionValue<number>;
}) {
  const opacity = useTransform(
    scrollYProgress,
    [dest.popStart, dest.popStart + 0.06],
    [0, 1]
  );
  const scale = useTransform(
    scrollYProgress,
    [dest.popStart, dest.popStart + 0.06],
    [0.82, 1]
  );

  return (
    <motion.div
      style={{
        left: `${xPct}%`,
        top: `${yPct}%`,
        opacity,
        scale,
      }}
      className={`pointer-events-none absolute z-20 ${dest.cardPosition}`}
    >
      <div className="whitespace-nowrap rounded-lg border border-[#E5E0D8] bg-white/95 px-2 py-1 shadow-[0_10px_24px_-8px_rgba(17,24,39,0.16)] backdrop-blur-sm sm:rounded-xl sm:px-3 sm:py-1.5">
        <p className="text-[9px] font-bold tracking-tight text-[#111827] sm:text-[11px]">
          {dest.city}
        </p>
        <p className="text-[8px] font-semibold text-[#E84C3D] sm:text-[10px]">
          {dest.price}
        </p>
      </div>
    </motion.div>
  );
}

export function FlatWorldMap({ scrollYProgress }: FlatWorldMapProps) {
  const mapOpacity = useTransform(scrollYProgress, [0.62, 0.74], [0, 1]);
  const mapScale = useTransform(scrollYProgress, [0.62, 0.78], [0.95, 1]);

  // Dashed SVG route drawing via strokeDashoffset (keeps dashes crisp!)
  const route1DashOffset = useTransform(scrollYProgress, [0.68, 0.8], [520, 0]);
  const route2DashOffset = useTransform(scrollYProgress, [0.74, 0.86], [520, 0]);
  const route3DashOffset = useTransform(scrollYProgress, [0.8, 0.92], [520, 0]);

  const originPinOpacity = useTransform(scrollYProgress, [0.66, 0.73], [0, 1]);
  const originPinScale = useTransform(scrollYProgress, [0.66, 0.75], [1.45, 1]);

  const mapData = useMemo(() => {
    const projection = geoNaturalEarth1()
      .scale(205)
      .translate([MAP_WIDTH / 2, MAP_HEIGHT / 2 + 24]);

    const pathGen = geoPath(projection);
    const topology = countriesAtlas as unknown as Parameters<typeof feature>[0];
    const countriesObject = (
      countriesAtlas as unknown as { objects: { countries: Parameters<typeof feature>[1] } }
    ).objects.countries;
    const landGeo = feature(topology, countriesObject);
    const landPath = pathGen(landGeo) ?? "";

    const byId = new Map(MAP_DESTINATIONS.map((d) => [d.id, d]));
    const buildCurve = (fromId: string, toId: string, arcLift: number) => {
      const p1 = projection(byId.get(fromId)!.coords) ?? [0, 0];
      const p2 = projection(byId.get(toId)!.coords) ?? [0, 0];
      const mx = (p1[0] + p2[0]) / 2;
      const my = (p1[1] + p2[1]) / 2 - arcLift;
      return `M ${p1[0]} ${p1[1]} Q ${mx} ${my} ${p2[0]} ${p2[1]}`;
    };

    const routePaths = [
      buildCurve("del", "zrh", 68),
      buildCurve("del", "dps", 55),
      buildCurve("dps", "tyo", 45),
    ];

    const nodes = MAP_DESTINATIONS.map((dest) => {
      const pt = projection(dest.coords) ?? [MAP_WIDTH / 2, MAP_HEIGHT / 2];
      return {
        ...dest,
        x: pt[0],
        y: pt[1],
        xPct: (pt[0] / MAP_WIDTH) * 100,
        yPct: (pt[1] / MAP_HEIGHT) * 100,
      };
    });

    return { landPath, routePaths, nodes };
  }, []);

  const originNode = mapData.nodes[0]; // New Delhi

  return (
    <motion.div
      style={{ opacity: mapOpacity, scale: mapScale }}
      className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-4 pt-16 sm:px-8"
    >
      {/* Editorial Header for Act 3 */}
      <div className="mb-6 text-center sm:mb-8">
        <p className="font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E84C3D] sm:text-[11px]">
          GLOBAL ROUTE INTELLIGENCE
        </p>
        <h2 className="mt-1 font-[family-name:var(--font-condensed)] text-3xl tracking-[0.02em] text-[#111827] sm:text-5xl">
          ONE JOURNEY. ENDLESS HORIZONS.
        </h2>
      </div>

      {/* Flat 2D Vector World Map Container */}
      <div className="relative w-full max-w-[1060px] aspect-[1100/540]">
        <svg
          viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
          className="h-full w-full overflow-visible"
          role="img"
          aria-label="Flat 2D stylized world map showing curved dashed flight routes from New Delhi to Zurich, Bali, and Tokyo"
        >
          {/* Crisp Flat 2D Continents */}
          <path
            d={mapData.landPath}
            fill="#EDE6DC"
            stroke="#DFD6C9"
            strokeWidth="0.9"
          />

          {/* Animated Dashed Curved Flight Paths */}
          <motion.path
            d={mapData.routePaths[0]}
            fill="none"
            stroke="#E84C3D"
            strokeWidth="2.6"
            strokeDasharray="8 8"
            strokeLinecap="round"
            style={{ strokeDashoffset: route1DashOffset }}
          />
          <motion.path
            d={mapData.routePaths[1]}
            fill="none"
            stroke="#E84C3D"
            strokeWidth="2.6"
            strokeDasharray="8 8"
            strokeLinecap="round"
            style={{ strokeDashoffset: route2DashOffset }}
          />
          <motion.path
            d={mapData.routePaths[2]}
            fill="none"
            stroke="#111827"
            strokeWidth="2.2"
            strokeDasharray="7 7"
            strokeLinecap="round"
            opacity="0.75"
            style={{ strokeDashoffset: route3DashOffset }}
          />

          {/* Exact SVG Pin Dots Anchored on Route Endpoints */}
          {mapData.nodes.map((node) => (
            <g key={node.id} transform={`translate(${node.x}, ${node.y})`}>
              <circle r="11" fill="#E84C3D" opacity="0.18" />
              <circle
                r="5.5"
                fill="#E84C3D"
                stroke="#FFFFFF"
                strokeWidth="2.2"
              />
            </g>
          ))}
        </svg>

        {/* Glowing Aircraft Origin Pin (morph target) */}
        <motion.div
          style={{
            left: `${originNode.xPct}%`,
            top: `${originNode.yPct}%`,
            opacity: originPinOpacity,
            scale: originPinScale,
          }}
          className="absolute z-10 -translate-x-1/2 -translate-y-1/2"
        >
          <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#E84C3D] text-white shadow-[0_0_24px_rgba(232,76,61,0.55)] ring-2 ring-white sm:h-9 sm:w-9 sm:ring-4">
            <Plane className="h-3.5 w-3.5 -rotate-12 sm:h-4 sm:w-4" aria-hidden="true" />
          </div>
        </motion.div>

        {/* Floating Mini Price/Place Preview Cards */}
        {mapData.nodes.map((node) => (
          <FloatingCityCard
            key={node.id}
            dest={node}
            xPct={node.xPct}
            yPct={node.yPct}
            scrollYProgress={scrollYProgress}
          />
        ))}
      </div>
    </motion.div>
  );
}

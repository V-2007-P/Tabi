"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { RotateCcw } from "lucide-react";
import {
  SCENE_DURATIONS,
  reducedSceneVariants,
  sceneTransitionVariants,
  type HeroScene,
} from "@/lib/animations/hero-sequences";
import { StageBoarding } from "./StageBoarding";
import { StageRouteMap } from "./StageRouteMap";

export function HeroShowcase() {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const [scene, setScene] = useState<HeroScene>(1);
  const [cycleKey, setCycleKey] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setScene(2);
    }, SCENE_DURATIONS.scene1DurationMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [cycleKey]);

  const handleReplay = () => {
    setScene(1);
    setCycleKey((prev) => prev + 1);
  };

  const variants = prefersReducedMotion ? reducedSceneVariants : sceneTransitionVariants;

  return (
    <div className="relative flex min-h-[360px] w-full flex-col items-center justify-center bg-transparent sm:min-h-[450px]">
      <div className="relative w-full">
        <AnimatePresence mode="wait">
          {scene === 1 ? (
            <motion.div
              key={`scene-1-${cycleKey}`}
              variants={variants}
              initial="initial"
              animate="animate"
              exit="exit"
              className="w-full"
            >
              <StageBoarding reducedMotion={prefersReducedMotion} />
            </motion.div>
          ) : (
            <motion.div
              key={`scene-2-${cycleKey}`}
              variants={variants}
              initial="initial"
              animate="animate"
              exit="exit"
              className="w-full"
            >
              <StageRouteMap reducedMotion={prefersReducedMotion} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Subtle, non-dashboard replay control */}
      {scene === 2 && (
        <motion.button
          type="button"
          onClick={handleReplay}
          initial={prefersReducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.4, delay: 0.4 }}
          className="mt-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium text-[#64748B] transition-colors hover:text-[#22D3EE] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE]"
          aria-label="Replay departure and route animation"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Replay departure
        </motion.button>
      )}
    </div>
  );
}

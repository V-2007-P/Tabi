"use client";

import { motion, useReducedMotion } from "framer-motion";
import { Sparkles } from "lucide-react";
import { Container } from "@/components/ui/Container";
import { Heading, Overline, Text } from "@/components/ui/Typography";
import { heroLeftItem, heroLeftStagger } from "@/lib/animations/hero-sequences";
import { HeroShowcase } from "./HeroShowcase";

export function HeroSection() {
  const prefersReducedMotion = Boolean(useReducedMotion());

  return (
    <section
      id="hero-search"
      className="relative overflow-hidden py-14 sm:py-20 lg:py-24"
      aria-labelledby="hero-heading"
    >
      {/* Subtle atmospheric sunset sky backdrop */}
      <div
        className="pointer-events-none absolute inset-0"
        aria-hidden="true"
        style={{
          background:
            "linear-gradient(180deg, rgba(13, 22, 48, 0.92) 0%, rgba(30, 27, 62, 0.85) 38%, rgba(69, 34, 62, 0.58) 68%, rgba(120, 53, 52, 0.24) 84%, #060B16 100%)",
        }}
      />
      <div
        className="pointer-events-none absolute -bottom-16 left-1/2 h-[340px] w-[960px] -translate-x-1/2 rounded-full opacity-35 blur-3xl"
        aria-hidden="true"
        style={{
          background:
            "radial-gradient(ellipse at center, rgba(251, 146, 60, 0.42) 0%, rgba(244, 114, 182, 0.22) 45%, transparent 75%)",
        }}
      />

      <Container className="relative z-10">
        <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12 lg:gap-12">
          {/* LEFT COLUMN */}
          <motion.div
            className="lg:col-span-6"
            variants={prefersReducedMotion ? undefined : heroLeftStagger}
            initial={prefersReducedMotion ? false : "hidden"}
            animate="visible"
          >
            <motion.div variants={prefersReducedMotion ? undefined : heroLeftItem}>
              <Overline className="border-[rgba(251,191,36,0.32)] bg-[rgba(251,146,60,0.1)] text-[#FCD34D]">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                AI-First Travel Discovery
              </Overline>
            </motion.div>

            <motion.div
              variants={prefersReducedMotion ? undefined : heroLeftItem}
              className="mt-5"
            >
              <Heading id="hero-heading" as="h1" size="hero">
                Design journeys that{" "}
                <span className="text-[#FDBA74]">move at your pace.</span>
              </Heading>
            </motion.div>

            <motion.div
              variants={prefersReducedMotion ? undefined : heroLeftItem}
              className="mt-5 max-w-xl"
            >
              <Text size="lg" tone="secondary">
                Discover hand-picked stays, multi-city flight routes, and intelligent
                day-by-day itineraries—crafted in seconds around your style, budget,
                and season.
              </Text>
            </motion.div>
          </motion.div>

          {/* RIGHT COLUMN — Two-scene cinematic showcase */}
          <div className="lg:col-span-6">
            <HeroShowcase />
          </div>
        </div>
      </Container>
    </section>
  );
}

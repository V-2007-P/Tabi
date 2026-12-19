"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { motion, useScroll, useTransform } from "framer-motion";
import { LogOut, Menu, ShieldCheck, User, X } from "lucide-react";
import { Container } from "@/components/ui/Container";
import { useAuth } from "@/context/AuthContext";

export function Navbar() {
  const { user, logout, openAuthModal } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrollRange, setScrollRange] = useState<[number, number]>([1100, 1600]);

  useEffect(() => {
    const updateRange = () => {
      const vh = window.innerHeight || 900;
      setScrollRange([vh * 1.25, vh * 1.75]);
    };

    updateRange();
    window.addEventListener("resize", updateRange, { passive: true });
    return () => window.removeEventListener("resize", updateRange);
  }, []);

  const { scrollY } = useScroll();
  const progress = useTransform(scrollY, scrollRange, [0, 1], { clamp: true });

  // Smooth scrubbed position: Top-Center -> Top-Left beside hamburger
  const logoLeft = useTransform(progress, [0, 1], ["50%", "0%"]);
  const logoX = useTransform(progress, [0, 1], ["-50%", "0%"]);
  const logoMarginLeft = useTransform(progress, [0, 1], ["0px", "52px"]);

  // Smooth scrubbed colors & frosted backdrop
  const textColor = useTransform(progress, [0, 1], ["#FFFFFF", "#1C1917"]);
  const headerBg = useTransform(
    progress,
    [0, 1],
    ["rgba(250, 248, 245, 0)", "rgba(250, 248, 245, 0.85)"]
  );
  const borderColor = useTransform(
    progress,
    [0, 1],
    ["rgba(229, 224, 216, 0)", "rgba(229, 224, 216, 1)"]
  );
  const ctaBg = useTransform(progress, [0, 1], ["#FFFFFF", "#E84C3D"]);
  const ctaColor = useTransform(progress, [0, 1], ["#111827", "#FFFFFF"]);

  return (
    <motion.header
      style={{
        backgroundColor: headerBg,
        borderBottomColor: borderColor,
      }}
      className="fixed top-0 left-0 right-0 z-50 border-b backdrop-blur-md"
    >
      <Container>
        <div className="relative flex h-16 w-full items-center justify-between sm:h-20">
          {/* Left: Hamburger Menu */}
          <motion.button
            type="button"
            style={{ color: textColor }}
            onClick={() => setMenuOpen((prev) => !prev)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full transition-opacity hover:opacity-75 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E84C3D]"
            aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={menuOpen}
          >
            {menuOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
          </motion.button>

          {/* Brand Logo: Glides smoothly from Top-Center -> Top-Left */}
          <motion.div
            style={{
              left: logoLeft,
              x: logoX,
              marginLeft: logoMarginLeft,
              color: textColor,
            }}
            className="absolute top-1/2 -translate-y-1/2"
          >
            <Link
              href="/"
              className="font-[family-name:var(--font-condensed)] text-xl tracking-[0.06em] sm:text-[28px]"
            >
              Tabi
            </Link>
          </motion.div>

          {/* Right: Auth Pill + Crisp GET STARTED Pill */}
          <div className="flex items-center gap-1.5 sm:gap-2.5">
            {user ? (
              <div className="hidden items-center gap-2 rounded-full border border-[#E5E0D8]/80 bg-white/90 px-3 py-1.5 text-xs font-semibold text-[#1C1917] shadow-xs backdrop-blur-xs sm:inline-flex">
                <Link
                  href="/dashboard"
                  className="inline-flex items-center gap-2 transition-colors hover:text-[#E84C3D]"
                  title="Open your Tabi Dashboard"
                >
                  <User className="h-3.5 w-3.5 text-[#E84C3D]" aria-hidden="true" />
                  <span className="max-w-[100px] truncate">
                    {user.fullName.split(" ")[0]}
                  </span>
                  <span className="rounded-full bg-[#FAF8F5] px-2 py-0.5 font-[family-name:var(--font-mono)] text-[10px] font-bold text-[#E84C3D] ring-1 ring-[#E5E0D8]">
                    {user.currencyCode} {user.currencySymbol}
                  </span>
                </Link>
                {user.isAdmin && (
                  <Link
                    href="/admin"
                    className="inline-flex items-center gap-1 rounded-full bg-[#1C1917] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.06em] text-white transition-colors hover:bg-[#E84C3D]"
                    title="Open Admin Console"
                  >
                    <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                    <span>Admin Console</span>
                  </Link>
                )}
                <button
                  type="button"
                  onClick={logout}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[#6B7280] transition-colors hover:bg-[#F3EFE8] hover:text-[#1C1917] cursor-pointer"
                  aria-label="Sign out"
                  title="Sign Out"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <motion.button
                type="button"
                onClick={() => openAuthModal("login")}
                style={{ color: textColor, borderColor }}
                className="inline-flex h-8 items-center justify-center rounded-full border px-2.5 text-[11px] font-semibold whitespace-nowrap transition-opacity hover:opacity-80 cursor-pointer sm:h-10 sm:px-4 sm:text-xs"
              >
                Sign In
              </motion.button>
            )}

            <motion.a
              href="#discover"
              style={{
                backgroundColor: ctaBg,
                color: ctaColor,
              }}
              className="hidden h-9 items-center justify-center rounded-full px-4 text-xs font-bold uppercase tracking-[0.06em] whitespace-nowrap shadow-sm transition-transform duration-200 hover:scale-[1.03] active:scale-[0.98] sm:inline-flex sm:h-10 sm:px-5 sm:text-[13px]"
            >
              GET STARTED
            </motion.a>
          </div>
        </div>
      </Container>

      {/* Lightweight Toggleable Menu Drawer */}
      {menuOpen && (
        <div className="border-t border-white/15 bg-[#141416]/95 backdrop-blur-md">
          <Container className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-center sm:gap-8">
            <a
              href="#hero-story"
              onClick={() => setMenuOpen(false)}
              className="text-sm font-medium text-white/90 hover:text-white"
            >
              Timeless Travel
            </a>
            <a
              href="#discover"
              onClick={() => setMenuOpen(false)}
              className="text-sm font-medium text-white/90 hover:text-white"
            >
              Explore Destinations
            </a>
            <a
              href="#stays"
              onClick={() => setMenuOpen(false)}
              className="text-sm font-medium text-white/90 hover:text-white"
            >
              Curated Stays
            </a>
            {user && (
              <>
                {user.isAdmin && (
                  <Link
                    href="/admin"
                    onClick={() => setMenuOpen(false)}
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-white hover:text-[#E84C3D]"
                  >
                    <ShieldCheck className="h-3.5 w-3.5 text-[#E84C3D]" aria-hidden="true" />
                    Admin Console
                  </Link>
                )}
                <Link
                  href="/dashboard"
                  onClick={() => setMenuOpen(false)}
                  className="text-sm font-semibold text-[#E84C3D] hover:text-white"
                >
                  Dashboard
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    void logout();
                  }}
                  className="inline-flex items-center gap-1.5 self-start text-sm font-semibold text-white/90 hover:text-white cursor-pointer sm:self-auto"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Sign Out
                </button>
              </>
            )}
          </Container>
        </div>
      )}
    </motion.header>
  );
}

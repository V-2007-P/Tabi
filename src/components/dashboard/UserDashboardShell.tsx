"use client";

import Image from "next/image";
import Link from "next/link";
import {
  ArrowLeft,
  CalendarCheck,
  Compass,
  Heart,
  HelpCircle,
  LayoutDashboard,
  Map,
  Settings,
  ShieldCheck,
  User,
} from "lucide-react";
import type { AuthUser } from "@/context/AuthContext";
import { Container } from "@/components/ui/Container";

export type DashboardTabId =
  | "overview"
  | "bookings"
  | "trips"
  | "wishlist"
  | "profile"
  | "settings"
  | "support";

export const DASHBOARD_TABS: Array<{
  id: DashboardTabId;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "bookings", label: "My Bookings", icon: CalendarCheck },
  { id: "trips", label: "My Trips", icon: Map },
  { id: "wishlist", label: "Wishlist", icon: Heart },
  { id: "profile", label: "My Profile", icon: User },
  { id: "settings", label: "Account Settings", icon: Settings },
  { id: "support", label: "Help & Support", icon: HelpCircle },
];

interface UserDashboardShellProps {
  user: AuthUser;
  activeTab: DashboardTabId;
  onSelectTab: (tab: DashboardTabId) => void;
  children: React.ReactNode;
}

export function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length === 0) return "T";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`.toUpperCase();
}

export function UserDashboardShell({
  user,
  activeTab,
  onSelectTab,
  children,
}: UserDashboardShellProps) {
  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#1C1917]">
      {/* Top Editorial Bar */}
      <header className="sticky top-0 z-40 border-b border-[#E7E5E4] bg-[#FAF8F5]/90 backdrop-blur-md">
        <Container className="flex h-16 items-center justify-between sm:h-20">
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-full border border-[#E7E5E4] bg-white px-4 py-2 text-xs font-semibold text-[#1C1917] transition-colors hover:border-[#1C1917]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to Discovery</span>
          </Link>

          <Link
            href="/"
            className="font-[family-name:var(--font-condensed)] text-2xl tracking-[0.06em] text-[#1C1917] sm:text-[28px]"
          >
            Tabi
          </Link>

          <Link
            href="/#discover"
            className="inline-flex items-center gap-1.5 rounded-full bg-[#E84C3D] px-4 py-2 text-xs font-bold uppercase tracking-[0.06em] text-white shadow-xs transition-colors hover:bg-[#D63D2E]"
          >
            <Compass className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Explore Stays</span>
            <span className="sm:hidden">Explore</span>
          </Link>
        </Container>
      </header>

      <Container className="py-6 sm:py-10">
        {/* Mobile Horizontal Scrollable Pill Tab Bar */}
        <nav
          aria-label="Dashboard sections"
          className="-mx-5 mb-6 overflow-x-auto px-5 pb-2 lg:hidden"
        >
          <div className="flex w-max items-center gap-2">
            {DASHBOARD_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onSelectTab(tab.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    isActive
                      ? "border-[#E84C3D] bg-[#E84C3D] text-white shadow-xs"
                      : "border-[#E7E5E4] bg-white text-[#4B5563] hover:border-[#1C1917] hover:text-[#1C1917]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
            {user.isAdmin && (
              <Link
                href="/admin"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#1C1917] bg-[#1C1917] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#E84C3D] hover:border-[#E84C3D]"
              >
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Admin Console</span>
              </Link>
            )}
          </div>
        </nav>

        <div className="flex flex-col gap-8 lg:flex-row lg:items-start">
          {/* Desktop Left Sticky Editorial Sidebar Rail (260px) */}
          <aside className="hidden w-[260px] shrink-0 lg:block">
            <div className="sticky top-28 space-y-5 rounded-3xl border border-[#E7E5E4] bg-white p-5 shadow-[0_16px_40px_-20px_rgba(28,25,23,0.08)]">
              {/* User Card */}
              <div className="flex items-center gap-3 border-b border-[#E7E5E4] pb-4">
                {user.avatarUrl ? (
                  <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-full border border-[#E7E5E4]">
                    <Image
                      src={user.avatarUrl}
                      alt={user.fullName}
                      fill
                      sizes="44px"
                      className="object-cover"
                    />
                  </div>
                ) : (
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#1C1917] font-[family-name:var(--font-display)] text-sm font-bold text-[#FAF8F5]">
                    {getInitials(user.fullName)}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-[family-name:var(--font-display)] text-sm font-bold text-[#1C1917]">
                    {user.fullName}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#6B7280]">
                    <span>{user.countryFlag}</span>
                    <span className="truncate">{user.country}</span>
                    <span className="rounded-full bg-[#FAF8F5] px-1.5 py-0.5 font-[family-name:var(--font-mono)] text-[10px] font-semibold text-[#E84C3D] ring-1 ring-[#E7E5E4]">
                      {user.currencyCode} {user.currencySymbol}
                    </span>
                  </p>
                </div>
              </div>

              {/* Vertical Navigation */}
              <nav aria-label="Dashboard navigation" className="space-y-1">
                {DASHBOARD_TABS.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => onSelectTab(tab.id)}
                      className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-xs font-semibold transition-colors cursor-pointer ${
                        isActive
                          ? "bg-[#E84C3D] text-white shadow-xs"
                          : "text-[#4B5563] hover:bg-[#FAF8F5] hover:text-[#1C1917]"
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </nav>

              {user.isAdmin && (
                <div className="border-t border-[#E7E5E4] pt-4">
                  <Link
                    href="/admin"
                    className="flex w-full items-center gap-3 rounded-xl bg-[#1C1917] px-3.5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#E84C3D]"
                  >
                    <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Admin Console</span>
                  </Link>
                </div>
              )}
            </div>
          </aside>

          {/* Main Content Canvas */}
          <main className="min-w-0 flex-1">{children}</main>
        </div>
      </Container>
    </div>
  );
}

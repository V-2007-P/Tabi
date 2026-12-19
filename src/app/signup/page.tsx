"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Container } from "@/components/ui/Container";
import { SignupFormView } from "@/components/auth/AuthFormViews";
import { useAuth } from "@/context/AuthContext";
import { sanitizeReturnPath } from "@/lib/authIntent";

function SignupPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const safeRedirect = sanitizeReturnPath(searchParams.get("redirect"));
  const { user, isAuthLoading, logout } = useAuth();

  const loginHref = safeRedirect
    ? `/login?redirect=${encodeURIComponent(safeRedirect)}`
    : "/login";

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#1C1917]">
      <header className="border-b border-[#E5E0D8] bg-[#FAF8F5]/90 backdrop-blur-md">
        <Container className="flex h-16 items-center justify-between sm:h-20">
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-full border border-[#E5E0D8] bg-white px-4 py-2 text-xs font-semibold text-[#1C1917] transition-colors hover:border-[#1C1917]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to Tabi
          </Link>
          <Link
            href="/"
            className="font-[family-name:var(--font-condensed)] text-2xl tracking-[0.06em] text-[#1C1917] sm:text-[28px]"
          >
            Tabi
          </Link>
          <div className="w-24" aria-hidden="true" />
        </Container>
      </header>

      <main className="py-10 sm:py-14">
        <Container className="flex justify-center">
          <div className="w-full max-w-lg rounded-3xl border border-[#E5E0D8] bg-white p-6 shadow-[0_20px_50px_-20px_rgba(28,25,23,0.12)] sm:p-8">
            {isAuthLoading ? (
              <div className="py-12 text-center text-sm text-[#6B7280]">
                Checking session...
              </div>
            ) : user ? (
              <div className="space-y-4 text-center">
                <p className="font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E84C3D]">
                  SIGNED IN
                </p>
                <h1 className="font-[family-name:var(--font-condensed)] text-3xl text-[#1C1917]">
                  Welcome, {user.fullName}
                </h1>
                <p className="text-sm text-[#6B7280]">
                  {user.email} · {user.countryFlag} {user.country} ({user.currencyCode}{" "}
                  {user.currencySymbol})
                </p>
                <div className="flex flex-col gap-2.5 pt-2">
                  <Link
                    href={safeRedirect || "/#discover"}
                    className="flex h-11 w-full items-center justify-center rounded-xl bg-[#E84C3D] text-xs font-bold uppercase tracking-[0.08em] text-white hover:bg-[#D63D2E]"
                  >
                    Continue to Stays
                  </Link>
                  <button
                    type="button"
                    onClick={() => void logout()}
                    className="flex h-10 w-full items-center justify-center rounded-xl border border-[#E5E0D8] bg-white text-xs font-semibold text-[#1C1917] hover:border-[#1C1917] cursor-pointer"
                  >
                    Sign Out
                  </button>
                </div>
              </div>
            ) : (
              <SignupFormView
                loginHref={loginHref}
                onSuccess={() => router.push(loginHref)}
              />
            )}
          </div>
        </Container>
      </main>
    </div>
  );
}

export default function SignupPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#FAF8F5] px-6 py-24 text-center text-sm text-[#6B7280]">
          Loading sign up...
        </div>
      }
    >
      <SignupPageContent />
    </Suspense>
  );
}

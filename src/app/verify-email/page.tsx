"use client";

import { Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, Mail, XCircle } from "lucide-react";
import { Container } from "@/components/ui/Container";
import { sanitizeReturnPath } from "@/lib/authIntent";
import {
  AuthApiError,
  resendVerificationApi,
  verifyEmailApi,
} from "@/lib/tabiApi";

function VerifyEmailContent() {
  const searchParams = useSearchParams();
  const token = (searchParams.get("token") || "").trim();
  const safeRedirect = sanitizeReturnPath(searchParams.get("redirect"));
  const loginHref = safeRedirect
    ? `/login?redirect=${encodeURIComponent(safeRedirect)}`
    : "/login";

  const verifiedOnceRef = useRef(false);
  const [status, setStatus] = useState<"verifying" | "success" | "error">(
    token ? "verifying" : "error"
  );
  const [message, setMessage] = useState<string>(
    token ? "Verifying your email address..." : "Missing verification token."
  );

  const [resendEmail, setResendEmail] = useState("");
  const [resending, setResending] = useState(false);
  const [resendResult, setResendResult] = useState<string | null>(null);

  useEffect(() => {
    if (!token || verifiedOnceRef.current) return;
    verifiedOnceRef.current = true;

    verifyEmailApi(token)
      .then((res) => {
        setStatus("success");
        setMessage(res.message || "Email verified. You may now sign in.");
      })
      .catch((err) => {
        setStatus("error");
        setMessage(
          err instanceof AuthApiError
            ? err.detail
            : "This verification link is invalid or has expired."
        );
      });
  }, [token]);

  const handleResend = async (e: FormEvent) => {
    e.preventDefault();
    if (!resendEmail.trim()) return;
    setResending(true);
    setResendResult(null);
    try {
      const res = await resendVerificationApi(resendEmail.trim());
      setResendResult(res.message);
    } catch (err) {
      setResendResult(
        err instanceof AuthApiError
          ? err.detail
          : "Unable to resend verification email right now."
      );
    } finally {
      setResending(false);
    }
  };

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

      <main className="py-12 sm:py-16">
        <Container className="flex justify-center">
          <div className="w-full max-w-md rounded-3xl border border-[#E5E0D8] bg-white p-6 text-center shadow-[0_20px_50px_-20px_rgba(28,25,23,0.12)] sm:p-8">
            {status === "verifying" && (
              <div className="space-y-3 py-6">
                <Mail className="mx-auto h-10 w-10 animate-pulse text-[#E84C3D]" />
                <h1 className="font-[family-name:var(--font-condensed)] text-3xl">
                  Verifying Email
                </h1>
                <p className="text-sm text-[#6B7280]">{message}</p>
              </div>
            )}

            {status === "success" && (
              <div className="space-y-4">
                <CheckCircle2 className="mx-auto h-11 w-11 text-[#059669]" />
                <p className="font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-[0.16em] text-[#059669]">
                  EMAIL VERIFIED
                </p>
                <h1 className="font-[family-name:var(--font-condensed)] text-3xl">
                  Account Activated
                </h1>
                <p className="text-sm text-[#4B5563]">{message}</p>
                <Link
                  href={loginHref}
                  className="mt-2 flex h-11 w-full items-center justify-center rounded-xl bg-[#E84C3D] text-xs font-bold uppercase tracking-[0.08em] text-white hover:bg-[#D63D2E]"
                >
                  Sign In to Continue
                </Link>
              </div>
            )}

            {status === "error" && (
              <div className="space-y-4">
                <XCircle className="mx-auto h-11 w-11 text-[#DC2626]" />
                <p className="font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-[0.16em] text-[#DC2626]">
                  VERIFICATION FAILED
                </p>
                <h1 className="font-[family-name:var(--font-condensed)] text-3xl">
                  Link Invalid or Expired
                </h1>
                <p className="text-sm text-[#4B5563]">{message}</p>

                <form
                  onSubmit={handleResend}
                  className="mt-4 space-y-3 rounded-2xl border border-[#E5E0D8] bg-[#FAF8F5] p-4 text-left"
                >
                  <label
                    htmlFor="resend-verify-email"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-[#4B5563]"
                  >
                    Request a New Verification Link
                  </label>
                  <input
                    id="resend-verify-email"
                    type="email"
                    required
                    value={resendEmail}
                    onChange={(e) => setResendEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="h-10 w-full rounded-xl border border-[#E5E0D8] bg-white px-3 text-sm text-[#1C1917] focus:border-[#E84C3D] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={resending}
                    className="flex h-10 w-full items-center justify-center rounded-xl bg-[#1C1917] text-xs font-bold uppercase tracking-[0.08em] text-white hover:bg-[#E84C3D] disabled:opacity-60 cursor-pointer"
                  >
                    {resending ? "Sending..." : "Resend Verification Email"}
                  </button>
                  {resendResult && (
                    <p className="text-xs font-medium text-[#059669]">
                      {resendResult}
                    </p>
                  )}
                </form>

                <Link
                  href={loginHref}
                  className="inline-block pt-2 text-xs font-semibold text-[#E84C3D] hover:underline"
                >
                  Back to Sign In
                </Link>
              </div>
            )}
          </div>
        </Container>
      </main>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#FAF8F5] px-6 py-24 text-center text-sm text-[#6B7280]">
          Verifying email...
        </div>
      }
    >
      <VerifyEmailContent />
    </Suspense>
  );
}

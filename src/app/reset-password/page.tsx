"use client";

import { Suspense, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, Eye, EyeOff, Lock } from "lucide-react";
import { Container } from "@/components/ui/Container";
import { AuthApiError, resetPasswordApi } from "@/lib/tabiApi";

function ResetPasswordContent() {
  const searchParams = useSearchParams();
  const token = (searchParams.get("token") || "").trim();

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!token) {
      setError("Missing or invalid password reset token.");
      return;
    }
    if (newPassword.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      await resetPasswordApi({
        token,
        new_password: newPassword,
        confirm_password: confirmPassword,
      });
      setDone(true);
    } catch (err) {
      setError(
        err instanceof AuthApiError
          ? err.detail
          : "Unable to reset password. The link may have expired."
      );
    } finally {
      setSubmitting(false);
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
          <div className="w-full max-w-md rounded-3xl border border-[#E5E0D8] bg-white p-6 shadow-[0_20px_50px_-20px_rgba(28,25,23,0.12)] sm:p-8">
            {done ? (
              <div className="space-y-4 text-center">
                <CheckCircle2 className="mx-auto h-11 w-11 text-[#059669]" />
                <p className="font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-[0.16em] text-[#059669]">
                  PASSWORD UPDATED
                </p>
                <h1 className="font-[family-name:var(--font-condensed)] text-3xl">
                  Reset Complete
                </h1>
                <p className="text-sm text-[#4B5563]">
                  Your password has been updated and previous sessions have been signed out.
                </p>
                <Link
                  href="/login"
                  className="flex h-11 w-full items-center justify-center rounded-xl bg-[#E84C3D] text-xs font-bold uppercase tracking-[0.08em] text-white hover:bg-[#D63D2E]"
                >
                  Sign In with New Password
                </Link>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                <div>
                  <p className="font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E84C3D]">
                    ACCOUNT SECURITY
                  </p>
                  <h1 className="mt-1 font-[family-name:var(--font-condensed)] text-3xl text-[#1C1917]">
                    Choose a New Password
                  </h1>
                  <p className="mt-1 text-sm text-[#6B7280]">
                    Enter a new password for your Tabi account.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="reset-new-password"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-[#4B5563]"
                  >
                    New Password
                  </label>
                  <div className="relative mt-1.5">
                    <Lock
                      className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]"
                      aria-hidden="true"
                    />
                    <input
                      id="reset-new-password"
                      type={showPassword ? "text" : "password"}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Min 6 characters"
                      className="h-11 w-full rounded-xl border border-[#E5E0D8] bg-[#FAF8F5] pl-10 pr-11 text-sm text-[#1C1917] focus:border-[#E84C3D] focus:bg-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((p) => !p)}
                      className="absolute right-2.5 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-[#6B7280] hover:bg-[#EDE6DC] cursor-pointer"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="reset-confirm-password"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-[#4B5563]"
                  >
                    Confirm New Password
                  </label>
                  <div className="relative mt-1.5">
                    <Lock
                      className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]"
                      aria-hidden="true"
                    />
                    <input
                      id="reset-confirm-password"
                      type={showPassword ? "text" : "password"}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="h-11 w-full rounded-xl border border-[#E5E0D8] bg-[#FAF8F5] pl-10 pr-3.5 text-sm text-[#1C1917] focus:border-[#E84C3D] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                {error && (
                  <p
                    role="alert"
                    className="rounded-xl bg-[#DC2626]/8 px-3.5 py-2.5 text-xs font-medium text-[#DC2626]"
                  >
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="flex h-11 w-full items-center justify-center rounded-xl bg-[#E84C3D] text-xs font-bold uppercase tracking-[0.08em] text-white shadow-sm hover:bg-[#D63D2E] disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? "Updating Password..." : "Reset Password"}
                </button>
              </form>
            )}
          </div>
        </Container>
      </main>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#FAF8F5] px-6 py-24 text-center text-sm text-[#6B7280]">
          Loading password reset...
        </div>
      }
    >
      <ResetPasswordContent />
    </Suspense>
  );
}

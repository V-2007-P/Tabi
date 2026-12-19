"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  Globe,
  Lock,
  Mail,
  Phone,
  Search,
  Sparkles,
  User,
  X,
} from "lucide-react";
import {
  COUNTRIES,
  DEFAULT_COUNTRY,
  SUPPORTED_CURRENCIES,
  getCountryByName,
  getCurrencyByCode,
  type CountryOption,
} from "@/data/countries";
import { useAuth, type AuthUser } from "@/context/AuthContext";
import {
  AuthApiError,
  forgotPasswordApi,
  resendVerificationApi,
} from "@/lib/tabiApi";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface LegalDocModalProps {
  docType: "terms" | "privacy" | null;
  onClose: () => void;
}

function LegalDocSummaryModal({ docType, onClose }: LegalDocModalProps) {
  if (!docType) return null;
  const isTerms = docType === "terms";

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-[#1C1917]/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={isTerms ? "Terms and Conditions" : "Privacy Policy"}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-[#E5E0D8] bg-[#FAF8F5] p-6 text-[#1C1917] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[#E5E0D8] pb-3">
          <h3 className="font-[family-name:var(--font-display)] text-lg font-bold">
            {isTerms ? "Tabi Terms & Conditions" : "Tabi Privacy Policy"}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#6B7280] hover:bg-[#EDE6DC] hover:text-[#1C1917] cursor-pointer"
            aria-label="Close legal summary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 space-y-2.5 text-xs leading-relaxed text-[#4B5563]">
          {isTerms ? (
            <>
              <p>
                Tabi provides curated stay discovery, itinerary previews, and
                transparent reservation workflows.
              </p>
              <p>
                In this frontend preview, your account preferences (country and
                preferred currency) are stored locally in your browser so you
                can explore sanctuaries seamlessly.
              </p>
              <p>
                Cancellation policies and house rules vary by property and are
                displayed clearly before reservation confirmation.
              </p>
            </>
          ) : (
            <>
              <p>
                Your name, email, country, and currency preferences are stored
                locally on your device (`localStorage`) in this frontend
                preview.
              </p>
              <p>
                We never share or sell personal details to third-party
                advertisers. You can sign out or clear your session anytime.
              </p>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-5 inline-flex h-10 w-full items-center justify-center rounded-xl bg-[#1C1917] text-xs font-bold uppercase tracking-[0.06em] text-white transition-colors hover:bg-[#E84C3D] cursor-pointer"
        >
          Got it
        </button>
      </div>
    </div>
  );
}

interface LoginFormViewProps {
  onSwitchToSignup?: () => void;
  signupHref?: string;
  onSuccess?: (user: AuthUser) => void;
  subtitle?: string;
  notice?: string | null;
}

export function LoginFormView({
  onSwitchToSignup,
  signupHref = "/signup",
  onSuccess,
  subtitle = "Sign in to explore curated sanctuaries and save your travel preferences.",
  notice = null,
}: LoginFormViewProps) {
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showResendHint, setShowResendHint] = useState(false);
  const [resendStatus, setResendStatus] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [showForgotReset, setShowForgotReset] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [resetLoading, setResetLoading] = useState(false);
  const [resetNotice, setResetNotice] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setResendStatus(null);
    setShowResendHint(false);
    if (!EMAIL_RE.test(email.trim())) {
      setError("Please enter a valid email address.");
      return;
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await login(email, password, rememberMe, {
        skipDefaultRedirect: Boolean(onSuccess),
      });
      if (!res.ok) {
        setError(res.error);
        if (res.status === 401) {
          setShowResendHint(true);
        }
        return;
      }
      onSuccess?.(res.user);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    const target = email.trim();
    if (!EMAIL_RE.test(target)) {
      setResendStatus("Enter your email address above to resend verification.");
      return;
    }
    setResending(true);
    setResendStatus(null);
    try {
      const res = await resendVerificationApi(target);
      setResendStatus(res.message);
    } catch (err) {
      setResendStatus(
        err instanceof AuthApiError
          ? err.detail
          : "Unable to resend verification email right now."
      );
    } finally {
      setResending(false);
    }
  };

  const handleForgotSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setResetError(null);
    setResetNotice(null);
    const target = (resetEmail || email).trim();
    if (!EMAIL_RE.test(target)) {
      setResetError("Enter a valid email address to receive reset instructions.");
      return;
    }
    setResetLoading(true);
    try {
      const res = await forgotPasswordApi(target);
      setResetNotice(res.message);
    } catch (err) {
      setResetError(
        err instanceof AuthApiError
          ? err.detail
          : "Unable to process password reset request right now."
      );
    } finally {
      setResetLoading(false);
    }
  };

  return (
    <div className="w-full">
      <div className="mb-6">
        <p className="font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E84C3D]">
          WELCOME BACK
        </p>
        <h2 className="mt-1 font-[family-name:var(--font-condensed)] text-3xl tracking-[0.02em] text-[#1C1917] sm:text-4xl">
          Sign In to Tabi
        </h2>
        <p className="mt-1.5 text-sm text-[#6B7280]">{subtitle}</p>
        {notice && (
          <p
            role="status"
            className="mt-3 rounded-xl border border-[#E84C3D]/30 bg-[#E84C3D]/8 px-3.5 py-2.5 text-xs font-medium text-[#1C1917]"
          >
            {notice}
          </p>
        )}
      </div>

      {showForgotReset ? (
        <form onSubmit={handleForgotSubmit} className="space-y-4">
          <div className="rounded-xl border border-[#E5E0D8] bg-[#FAF8F5] p-4">
            <p className="text-xs font-semibold text-[#1C1917]">
              Reset your password
            </p>
            <p className="mt-1 text-xs text-[#6B7280]">
              Enter the email associated with your Tabi account.
            </p>
            <div className="mt-3 relative">
              <Mail
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]"
                aria-hidden="true"
              />
              <input
                type="email"
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
                placeholder="you@example.com"
                aria-label="Reset email address"
                className="h-11 w-full rounded-xl border border-[#E5E0D8] bg-white pl-10 pr-3.5 text-sm text-[#1C1917] placeholder-[#9CA3AF] focus:border-[#E84C3D] focus:outline-none"
              />
            </div>
            {resetNotice && (
              <p className="mt-2.5 text-xs font-medium text-[#059669]">
                {resetNotice}
              </p>
            )}
            {resetError && (
              <p role="alert" className="mt-2.5 text-xs font-medium text-[#DC2626]">
                {resetError}
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={resetLoading}
            className="flex h-11 w-full items-center justify-center rounded-xl bg-[#E84C3D] text-xs font-bold uppercase tracking-[0.08em] text-white shadow-sm transition-colors hover:bg-[#D63D2E] disabled:opacity-60 cursor-pointer"
          >
            {resetLoading ? "Sending..." : "Send Reset Link"}
          </button>

          <button
            type="button"
            onClick={() => {
              setShowForgotReset(false);
              setResetNotice(null);
            }}
            className="flex h-9 w-full items-center justify-center text-xs font-semibold text-[#4B5563] hover:text-[#1C1917] cursor-pointer"
          >
            Back to Login
          </button>
        </form>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label
              htmlFor="login-email"
              className="block text-[11px] font-semibold uppercase tracking-wider text-[#4B5563]"
            >
              Email Address
            </label>
            <div className="relative mt-1.5">
              <Mail
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]"
                aria-hidden="true"
              />
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setError(null);
                  setEmail(e.target.value);
                }}
                placeholder="you@example.com"
                className="h-11 w-full rounded-xl border border-[#E5E0D8] bg-[#FAF8F5] pl-10 pr-3.5 text-sm text-[#1C1917] placeholder-[#9CA3AF] transition-colors focus:border-[#E84C3D] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="block text-[11px] font-semibold uppercase tracking-wider text-[#4B5563]"
            >
              Password
            </label>
            <div className="relative mt-1.5">
              <Lock
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]"
                aria-hidden="true"
              />
              <input
                id="login-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setError(null);
                  setPassword(e.target.value);
                }}
                placeholder="Enter your password"
                className="h-11 w-full rounded-xl border border-[#E5E0D8] bg-[#FAF8F5] pl-10 pr-11 text-sm text-[#1C1917] placeholder-[#9CA3AF] transition-colors focus:border-[#E84C3D] focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-[#6B7280] hover:bg-[#EDE6DC] hover:text-[#1C1917] cursor-pointer"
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

          <div className="flex items-center justify-between text-xs">
            <label className="inline-flex items-center gap-2 text-[#4B5563] cursor-pointer">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="h-4 w-4 rounded border-[#E5E0D8] accent-[#E84C3D] cursor-pointer"
              />
              <span>Remember me</span>
            </label>

            <button
              type="button"
              onClick={() => {
                setResetEmail(email);
                setShowForgotReset(true);
              }}
              className="font-semibold text-[#E84C3D] hover:underline cursor-pointer"
            >
              Forgot password?
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-[#DC2626]/8 px-3.5 py-2.5 text-xs font-medium text-[#DC2626]"
            >
              <p>{error}</p>
              {showResendHint && (
                <button
                  type="button"
                  disabled={resending}
                  onClick={handleResendVerification}
                  className="mt-1.5 font-semibold text-[#E84C3D] underline underline-offset-2 hover:text-[#1C1917] cursor-pointer"
                >
                  {resending
                    ? "Sending verification link..."
                    : "Unverified account? Resend verification email"}
                </button>
              )}
              {resendStatus && (
                <p className="mt-1.5 font-medium text-[#059669]">{resendStatus}</p>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="flex h-11 w-full items-center justify-center rounded-xl bg-[#E84C3D] text-xs font-bold uppercase tracking-[0.08em] text-white shadow-sm transition-all duration-200 hover:bg-[#D63D2E] active:scale-[0.99] disabled:opacity-60 cursor-pointer"
          >
            {submitting ? "Signing In..." : "Login"}
          </button>
        </form>
      )}

      <p className="mt-5 text-center text-xs text-[#6B7280]">
        Don&apos;t have an account?{" "}
        {onSwitchToSignup ? (
          <button
            type="button"
            onClick={onSwitchToSignup}
            className="font-semibold text-[#E84C3D] hover:underline cursor-pointer"
          >
            Sign up
          </button>
        ) : (
          <Link
            href={signupHref}
            className="font-semibold text-[#E84C3D] hover:underline"
          >
            Sign up
          </Link>
        )}
      </p>
    </div>
  );
}

interface SignupFormViewProps {
  onSwitchToLogin?: () => void;
  loginHref?: string;
  onSuccess?: () => void;
  subtitle?: string;
}

export function SignupFormView({
  onSwitchToLogin,
  loginHref = "/login",
  onSuccess,
  subtitle = "Create your Tabi profile to unlock curated sanctuaries in your preferred currency.",
}: SignupFormViewProps) {
  const { signup } = useAuth();

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [selectedCountry, setSelectedCountry] =
    useState<CountryOption>(DEFAULT_COUNTRY);
  const [currencyCode, setCurrencyCode] = useState(DEFAULT_COUNTRY.currencyCode);
  const [phone, setPhone] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  const [countryDropdownOpen, setCountryDropdownOpen] = useState(false);
  const [countryQuery, setCountryQuery] = useState("");
  const countryDropdownRef = useRef<HTMLDivElement | null>(null);

  const [legalDoc, setLegalDoc] = useState<"terms" | "privacy" | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verificationPendingEmail, setVerificationPendingEmail] = useState<string | null>(null);
  const [verificationMessage, setVerificationMessage] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [resendNotice, setResendNotice] = useState<string | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (
        countryDropdownRef.current &&
        !countryDropdownRef.current.contains(e.target as Node)
      ) {
        setCountryDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const filteredCountries = useMemo(() => {
    const q = countryQuery.trim().toLowerCase();
    if (!q) return COUNTRIES;
    return COUNTRIES.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        c.currencyCode.toLowerCase().includes(q)
    );
  }, [countryQuery]);

  const activeCurrency = useMemo(
    () => getCurrencyByCode(currencyCode),
    [currencyCode]
  );

  const handleSelectCountry = (country: CountryOption) => {
    setSelectedCountry(country);
    setCurrencyCode(country.currencyCode);
    setCountryDropdownOpen(false);
    setCountryQuery("");
    setError(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (fullName.trim().length < 2) {
      setError("Please enter your full name.");
      return;
    }
    if (!EMAIL_RE.test(email.trim())) {
      setError("Please enter a valid email address.");
      return;
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    if (!acceptedTerms) {
      setError("Please accept the Terms & Conditions to create your account.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await signup({
        fullName: fullName.trim(),
        email: email.trim(),
        password,
        country: getCountryByName(selectedCountry.name).name,
        currencyCode: activeCurrency.code,
        phone: phone.trim() || undefined,
      });

      if (!res.ok) {
        setError(res.error);
        return;
      }
      void onSuccess;
      setVerificationPendingEmail(email.trim().toLowerCase());
      setVerificationMessage(res.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (!verificationPendingEmail) return;
    setResending(true);
    setResendNotice(null);
    try {
      const res = await resendVerificationApi(verificationPendingEmail);
      setResendNotice(res.message);
    } catch (err) {
      setResendNotice(
        err instanceof AuthApiError
          ? err.detail
          : "Unable to resend verification email right now."
      );
    } finally {
      setResending(false);
    }
  };

  if (verificationPendingEmail) {
    return (
      <div className="w-full space-y-4 text-center">
        <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-[#E84C3D]/10 text-[#E84C3D]">
          <Mail className="h-5 w-5" aria-hidden="true" />
        </span>
        <p className="font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E84C3D]">
          VERIFY YOUR EMAIL
        </p>
        <h2 className="font-[family-name:var(--font-condensed)] text-3xl text-[#1C1917]">
          Check Your Inbox
        </h2>
        <p className="text-sm text-[#4B5563]">
          {verificationMessage ||
            `We sent a verification link to ${verificationPendingEmail}.`}
        </p>
        <p className="rounded-xl border border-[#E5E0D8] bg-[#FAF8F5] px-3.5 py-2.5 text-xs text-[#6B7280]">
          Sent to <strong className="text-[#1C1917]">{verificationPendingEmail}</strong>. Open the link in your email to activate your account before signing in.
        </p>
        {resendNotice && (
          <p role="status" className="text-xs font-medium text-[#059669]">
            {resendNotice}
          </p>
        )}
        <div className="flex flex-col gap-2.5 pt-2">
          {onSwitchToLogin ? (
            <button
              type="button"
              onClick={onSwitchToLogin}
              className="flex h-11 w-full items-center justify-center rounded-xl bg-[#E84C3D] text-xs font-bold uppercase tracking-[0.08em] text-white hover:bg-[#D63D2E] cursor-pointer"
            >
              Continue to Sign In
            </button>
          ) : (
            <Link
              href={loginHref}
              className="flex h-11 w-full items-center justify-center rounded-xl bg-[#E84C3D] text-xs font-bold uppercase tracking-[0.08em] text-white hover:bg-[#D63D2E]"
            >
              Continue to Sign In
            </Link>
          )}
          <button
            type="button"
            disabled={resending}
            onClick={handleResend}
            className="flex h-10 w-full items-center justify-center rounded-xl border border-[#E5E0D8] bg-white text-xs font-semibold text-[#1C1917] hover:border-[#1C1917] disabled:opacity-60 cursor-pointer"
          >
            {resending ? "Resending..." : "Resend Verification Email"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full">
      <div className="mb-5">
        <p className="font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E84C3D]">
          JOIN TABI
        </p>
        <h2 className="mt-1 font-[family-name:var(--font-condensed)] text-3xl tracking-[0.02em] text-[#1C1917] sm:text-4xl">
          Create Your Account
        </h2>
        <p className="mt-1 text-sm text-[#6B7280]">{subtitle}</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
        {/* Full Name */}
        <div>
          <label
            htmlFor="signup-name"
            className="block text-[11px] font-semibold uppercase tracking-wider text-[#4B5563]"
          >
            Full Name
          </label>
          <div className="relative mt-1">
            <User
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]"
              aria-hidden="true"
            />
            <input
              id="signup-name"
              type="text"
              autoComplete="name"
              value={fullName}
              onChange={(e) => {
                setError(null);
                setFullName(e.target.value);
              }}
              placeholder="Aarav Sharma"
              className="h-10 w-full rounded-xl border border-[#E5E0D8] bg-[#FAF8F5] pl-10 pr-3.5 text-sm text-[#1C1917] placeholder-[#9CA3AF] focus:border-[#E84C3D] focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        {/* Email */}
        <div>
          <label
            htmlFor="signup-email"
            className="block text-[11px] font-semibold uppercase tracking-wider text-[#4B5563]"
          >
            Email Address
          </label>
          <div className="relative mt-1">
            <Mail
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]"
              aria-hidden="true"
            />
            <input
              id="signup-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setError(null);
                setEmail(e.target.value);
              }}
              placeholder="you@example.com"
              className="h-10 w-full rounded-xl border border-[#E5E0D8] bg-[#FAF8F5] pl-10 pr-3.5 text-sm text-[#1C1917] placeholder-[#9CA3AF] focus:border-[#E84C3D] focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        {/* Password & Confirm Password */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="signup-password"
              className="block text-[11px] font-semibold uppercase tracking-wider text-[#4B5563]"
            >
              Password
            </label>
            <div className="relative mt-1">
              <Lock
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]"
                aria-hidden="true"
              />
              <input
                id="signup-password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                value={password}
                onChange={(e) => {
                  setError(null);
                  setPassword(e.target.value);
                }}
                placeholder="Min 6 chars"
                className="h-10 w-full rounded-xl border border-[#E5E0D8] bg-[#FAF8F5] pl-9 pr-10 text-sm text-[#1C1917] placeholder-[#9CA3AF] focus:border-[#E84C3D] focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((p) => !p)}
                className="absolute right-2 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-[#6B7280] hover:bg-[#EDE6DC] cursor-pointer"
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? (
                  <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="signup-confirm-password"
              className="block text-[11px] font-semibold uppercase tracking-wider text-[#4B5563]"
            >
              Confirm Password
            </label>
            <div className="relative mt-1">
              <Lock
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]"
                aria-hidden="true"
              />
              <input
                id="signup-confirm-password"
                type={showConfirmPassword ? "text" : "password"}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => {
                  setError(null);
                  setConfirmPassword(e.target.value);
                }}
                placeholder="Re-enter"
                className="h-10 w-full rounded-xl border border-[#E5E0D8] bg-[#FAF8F5] pl-9 pr-10 text-sm text-[#1C1917] placeholder-[#9CA3AF] focus:border-[#E84C3D] focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((p) => !p)}
                className="absolute right-2 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-[#6B7280] hover:bg-[#EDE6DC] cursor-pointer"
                aria-label={
                  showConfirmPassword
                    ? "Hide confirm password"
                    : "Show confirm password"
                }
              >
                {showConfirmPassword ? (
                  <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Searchable Country Dropdown + Editable Currency */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div ref={countryDropdownRef} className="relative">
            <label
              htmlFor="signup-country-trigger"
              className="block text-[11px] font-semibold uppercase tracking-wider text-[#4B5563]"
            >
              Country
            </label>
            <button
              id="signup-country-trigger"
              type="button"
              onClick={() => setCountryDropdownOpen((prev) => !prev)}
              aria-expanded={countryDropdownOpen}
              aria-haspopup="listbox"
              className="mt-1 flex h-10 w-full items-center justify-between rounded-xl border border-[#E5E0D8] bg-[#FAF8F5] px-3 text-left text-sm text-[#1C1917] transition-colors hover:border-[#1C1917]/40 focus:border-[#E84C3D] focus:outline-none cursor-pointer"
            >
              <span className="flex items-center gap-2 truncate">
                <span aria-hidden="true">{selectedCountry.flag}</span>
                <span className="truncate font-medium">
                  {selectedCountry.name}
                </span>
              </span>
              <ChevronDown
                className="h-4 w-4 shrink-0 text-[#6B7280]"
                aria-hidden="true"
              />
            </button>

            {countryDropdownOpen && (
              <div className="absolute left-0 right-0 top-full z-40 mt-1.5 overflow-hidden rounded-xl border border-[#E5E0D8] bg-white shadow-xl">
                <div className="border-b border-[#E5E0D8] p-2">
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B7280]"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={countryQuery}
                      onChange={(e) => setCountryQuery(e.target.value)}
                      placeholder="Search country..."
                      aria-label="Search country"
                      autoFocus
                      className="h-8 w-full rounded-lg border border-[#E5E0D8] bg-[#FAF8F5] pl-8 pr-2.5 text-xs text-[#1C1917] placeholder-[#9CA3AF] focus:border-[#E84C3D] focus:outline-none"
                    />
                  </div>
                </div>
                <ul
                  role="listbox"
                  aria-label="Countries"
                  className="max-h-48 overflow-y-auto py-1"
                >
                  {filteredCountries.length === 0 ? (
                    <li className="px-3 py-2 text-xs text-[#6B7280]">
                      No countries match &ldquo;{countryQuery}&rdquo;
                    </li>
                  ) : (
                    filteredCountries.map((country) => {
                      const isSelected = country.code === selectedCountry.code;
                      return (
                        <li key={country.code}>
                          <button
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            onClick={() => handleSelectCountry(country)}
                            className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                              isSelected
                                ? "bg-[#FAF8F5] font-semibold text-[#E84C3D]"
                                : "text-[#1C1917] hover:bg-[#FAF8F5]"
                            }`}
                          >
                            <span className="flex items-center gap-2 truncate">
                              <span aria-hidden="true">{country.flag}</span>
                              <span className="truncate">{country.name}</span>
                            </span>
                            <span className="ml-2 flex items-center gap-1.5 text-[11px] text-[#6B7280]">
                              <span>
                                {country.currencyCode} ({country.currencySymbol})
                              </span>
                              {isSelected && (
                                <Check
                                  className="h-3.5 w-3.5 text-[#E84C3D]"
                                  aria-hidden="true"
                                />
                              )}
                            </span>
                          </button>
                        </li>
                      );
                    })
                  )}
                </ul>
              </div>
            )}
          </div>

          {/* Preferred Currency */}
          <div>
            <label
              htmlFor="signup-currency"
              className="block text-[11px] font-semibold uppercase tracking-wider text-[#4B5563]"
            >
              Preferred Currency
            </label>
            <div className="relative mt-1">
              <Globe
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#E84C3D]"
                aria-hidden="true"
              />
              <select
                id="signup-currency"
                value={currencyCode}
                onChange={(e) => setCurrencyCode(e.target.value)}
                className="h-10 w-full appearance-none rounded-xl border border-[#E5E0D8] bg-[#FAF8F5] pl-9 pr-8 text-sm font-medium text-[#1C1917] focus:border-[#E84C3D] focus:bg-white focus:outline-none cursor-pointer"
              >
                {SUPPORTED_CURRENCIES.map((curr) => (
                  <option key={curr.code} value={curr.code}>
                    {curr.code} ({curr.symbol}) — {curr.name}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]"
                aria-hidden="true"
              />
            </div>
          </div>
        </div>

        {/* Your travel preferences preview */}
        <div className="flex items-center justify-between rounded-xl border border-[#E5E0D8] bg-[#FAF8F5] px-3.5 py-2.5 text-xs">
          <span className="flex items-center gap-1.5 text-[#4B5563]">
            <Sparkles className="h-3.5 w-3.5 text-[#E84C3D]" aria-hidden="true" />
            Your travel preferences:
          </span>
          <span className="font-semibold text-[#1C1917]">
            {selectedCountry.flag} {selectedCountry.name} ·{" "}
            <span className="text-[#E84C3D]">
              {activeCurrency.code} ({activeCurrency.symbol})
            </span>
          </span>
        </div>

        {/* Optional Phone */}
        <div>
          <label
            htmlFor="signup-phone"
            className="block text-[11px] font-semibold uppercase tracking-wider text-[#4B5563]"
          >
            Phone number <span className="font-normal text-[#9CA3AF]">(optional)</span>
          </label>
          <div className="relative mt-1 flex items-center">
            <Phone
              className="pointer-events-none absolute left-3.5 h-4 w-4 text-[#6B7280]"
              aria-hidden="true"
            />
            <span className="pointer-events-none absolute left-9 text-xs font-semibold text-[#6B7280]">
              {selectedCountry.dialCode}
            </span>
            <input
              id="signup-phone"
              type="tel"
              autoComplete="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="98765 43210"
              className="h-10 w-full rounded-xl border border-[#E5E0D8] bg-[#FAF8F5] pl-20 pr-3.5 text-sm text-[#1C1917] placeholder-[#9CA3AF] focus:border-[#E84C3D] focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        {/* Terms & Conditions */}
        <div className="pt-0.5">
          <label className="flex items-start gap-2.5 text-xs text-[#4B5563] cursor-pointer">
            <input
              type="checkbox"
              checked={acceptedTerms}
              onChange={(e) => {
                setError(null);
                setAcceptedTerms(e.target.checked);
              }}
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-[#E5E0D8] accent-[#E84C3D] cursor-pointer"
            />
            <span>
              I agree to the{" "}
              <button
                type="button"
                onClick={() => setLegalDoc("terms")}
                className="font-semibold text-[#1C1917] underline hover:text-[#E84C3D] cursor-pointer"
              >
                Terms &amp; Conditions
              </button>{" "}
              and{" "}
              <button
                type="button"
                onClick={() => setLegalDoc("privacy")}
                className="font-semibold text-[#1C1917] underline hover:text-[#E84C3D] cursor-pointer"
              >
                Privacy Policy
              </button>
              .
            </span>
          </label>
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
          className="flex h-11 w-full items-center justify-center rounded-xl bg-[#E84C3D] text-xs font-bold uppercase tracking-[0.08em] text-white shadow-sm transition-all duration-200 hover:bg-[#D63D2E] active:scale-[0.99] disabled:opacity-60 cursor-pointer"
        >
          {submitting ? "Creating Account..." : "Create Account"}
        </button>
      </form>

      <p className="mt-4 text-center text-xs text-[#6B7280]">
        Already have an account?{" "}
        {onSwitchToLogin ? (
          <button
            type="button"
            onClick={onSwitchToLogin}
            className="font-semibold text-[#E84C3D] hover:underline cursor-pointer"
          >
            Login
          </button>
        ) : (
          <Link
            href={loginHref}
            className="font-semibold text-[#E84C3D] hover:underline"
          >
            Login
          </Link>
        )}
      </p>

      <LegalDocSummaryModal docType={legalDoc} onClose={() => setLegalDoc(null)} />
    </div>
  );
}

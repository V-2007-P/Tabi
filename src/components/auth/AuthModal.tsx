"use client";

import { useEffect } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { X } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { LoginFormView, SignupFormView } from "@/components/auth/AuthFormViews";

export function AuthModal() {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const {
    isAuthModalOpen,
    authModalView,
    pendingRedirectUrl,
    authNotice,
    setAuthModalView,
    closeAuthModal,
  } = useAuth();

  useEffect(() => {
    if (!isAuthModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeAuthModal();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [isAuthModalOpen, closeAuthModal]);

  const subtitle = pendingRedirectUrl
    ? "Sign in to explore this sanctuary and view full gallery & room availability."
    : undefined;

  return (
    <AnimatePresence>
      {isAuthModalOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0.1 : 0.2 }}
            onClick={closeAuthModal}
            className="fixed inset-0 bg-[#1C1917]/55 backdrop-blur-xs"
            aria-hidden="true"
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={
              authModalView === "login" ? "Sign in to Tabi" : "Create Tabi account"
            }
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.97, y: 12 }
            }
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.97, y: 12 }
            }
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-[#E5E0D8] bg-white p-6 shadow-2xl sm:p-8"
          >
            <div className="mb-4 flex items-center justify-between">
              <span className="font-[family-name:var(--font-condensed)] text-2xl tracking-[0.06em] text-[#1C1917]">
                Tabi
              </span>
              <button
                type="button"
                onClick={closeAuthModal}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#E5E0D8] bg-[#FAF8F5] text-[#6B7280] transition-colors hover:border-[#1C1917] hover:text-[#1C1917] cursor-pointer"
                aria-label="Close authentication modal"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {authModalView === "login" ? (
              <LoginFormView
                subtitle={subtitle}
                notice={authNotice}
                onSwitchToSignup={() => setAuthModalView("signup")}
              />
            ) : (
              <SignupFormView
                subtitle={subtitle}
                onSwitchToLogin={() => setAuthModalView("login")}
              />
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

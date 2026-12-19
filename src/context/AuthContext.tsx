"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { getCountryByName, getCurrencyByCode } from "@/data/countries";
import {
  clearAuthIntent,
  clearPendingPostAuthAction,
  consumeAuthIntent,
  consumePendingPostAuthAction,
  isNonNavigationIntent,
  peekAuthIntent,
  peekPendingPostAuthAction,
  sanitizeReturnPath,
  saveAuthIntent,
  savePendingPostAuthAction,
  validateAuthIntent,
  type AuthIntent,
  type NonNavigationAuthIntent,
} from "@/lib/authIntent";
import { clearBookingDraft } from "@/lib/bookingDraft";
import {
  AuthApiError,
  deleteAccountApi,
  fetchCurrentUserApi,
  loginApi,
  logoutApi,
  signupApi,
  updateProfileApi,
  type BackendUserOut,
} from "@/lib/tabiApi";

const LEGACY_AUTH_USER_KEY = "tabi_auth_user_v1";
const LEGACY_REGISTERED_USERS_KEY = "tabi_registered_users_v1";
const AUTH_SYNC_CHANNEL = "tabi_auth_sync_v1";
const AUTH_SYNC_PING_KEY = "tabi_auth_sync_ping_v1";

export interface AuthUser {
  id?: string;
  fullName: string;
  email: string;
  country: string;
  countryFlag: string;
  currencyCode: string;
  currencySymbol: string;
  phone?: string;
  avatarUrl?: string;
  emailVerified?: boolean;
  accountStatus?: string;
  isAdmin?: boolean;
}

export interface SignupInput {
  fullName: string;
  email: string;
  password: string;
  country: string;
  currencyCode: string;
  phone?: string;
}

export type AuthModalView = "login" | "signup";

interface AuthContextValue {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isAuthLoading: boolean;
  isAuthModalOpen: boolean;
  authModalView: AuthModalView;
  pendingRedirectUrl: string | null;
  pendingPostAuthAction: NonNavigationAuthIntent | null;
  authNotice: string | null;
  setAuthModalView: (view: AuthModalView) => void;
  openAuthModal: (
    view?: AuthModalView,
    redirectUrl?: string,
    notice?: string,
    intentOverride?: AuthIntent
  ) => void;
  closeAuthModal: () => void;
  requireAuth: (redirectOrIntent?: string | AuthIntent) => boolean;
  consumePendingAction: <
    T extends NonNavigationAuthIntent["type"] = NonNavigationAuthIntent["type"],
  >(
    expectedType?: T
  ) => Extract<NonNavigationAuthIntent, { type: T }> | null;
  signup: (
    data: SignupInput
  ) => Promise<
    { ok: true; message: string } | { ok: false; error: string; status?: number }
  >;
  login: (
    email: string,
    password: string,
    rememberMe?: boolean,
    options?: { skipDefaultRedirect?: boolean }
  ) => Promise<
    { ok: true; user: AuthUser } | { ok: false; error: string; status?: number }
  >;
  refreshSession: () => Promise<AuthUser | null>;
  handleSessionExpired: (returnTo?: string, intentOverride?: AuthIntent) => void;
  updateProfile: (
    updates: Partial<AuthUser>
  ) => Promise<{ ok: true; user: AuthUser } | { ok: false; error: string }>;
  changePassword: (
    currentPassword: string,
    newPassword: string
  ) => { ok: true } | { ok: false; error: string };
  deleteAccount: (
    password: string,
    confirmation: string
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function mapBackendUserToAuthUser(u: BackendUserOut): AuthUser {
  const countryObj = getCountryByName(u.country);
  const currencyObj = getCurrencyByCode(u.preferred_currency);
  return {
    id: u.id,
    fullName: u.full_name,
    email: u.email,
    country: countryObj.name,
    countryFlag: countryObj.flag,
    currencyCode: currencyObj.code,
    currencySymbol: currencyObj.symbol,
    ...(u.phone ? { phone: u.phone } : {}),
    emailVerified: u.email_verified,
    accountStatus: u.account_status,
    isAdmin: Boolean(u.is_admin),
  };
}

function purgeLegacyMockStorage(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(LEGACY_REGISTERED_USERS_KEY);
    window.localStorage.removeItem(LEGACY_AUTH_USER_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalView, setAuthModalView] = useState<AuthModalView>("login");
  const [pendingRedirectUrl, setPendingRedirectUrl] = useState<string | null>(
    null
  );
  const [pendingPostAuthAction, setPendingPostAuthAction] =
    useState<NonNavigationAuthIntent | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const isAuthModalOpenRef = useRef(isAuthModalOpen);
  useEffect(() => {
    isAuthModalOpenRef.current = isAuthModalOpen;
  }, [isAuthModalOpen]);

  const broadcastAuthEvent = useCallback((type: "login" | "logout") => {
    if (typeof window === "undefined") return;
    try {
      channelRef.current?.postMessage({ type, ts: Date.now() });
    } catch {
      // Ignore BroadcastChannel errors
    }
    try {
      window.localStorage.setItem(
        AUTH_SYNC_PING_KEY,
        JSON.stringify({ type, ts: Date.now() })
      );
      window.localStorage.removeItem(AUTH_SYNC_PING_KEY);
    } catch {
      // Ignore localStorage ping errors
    }
  }, []);

  const refreshSession = useCallback(async (): Promise<AuthUser | null> => {
    try {
      const backendUser = await fetchCurrentUserApi();
      const mapped = backendUser ? mapBackendUserToAuthUser(backendUser) : null;
      setUser(mapped);
      return mapped;
    } catch {
      return null;
    } finally {
      setIsAuthLoading(false);
    }
  }, []);

  // Hydrate session on mount from /api/auth/me and purge legacy plaintext localStorage
  useEffect(() => {
    let active = true;
    purgeLegacyMockStorage();
    peekAuthIntent();
    fetchCurrentUserApi()
      .then((backendUser) => {
        if (!active) return;
        setUser(backendUser ? mapBackendUserToAuthUser(backendUser) : null);
        if (backendUser) {
          setPendingPostAuthAction(peekPendingPostAuthAction()?.intent ?? null);
        } else {
          clearPendingPostAuthAction();
          setPendingPostAuthAction(null);
        }
      })
      .catch(() => {
        // Keep current session state on transient network errors
      })
      .finally(() => {
        if (active) setIsAuthLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Cross-tab login/logout synchronization
  useEffect(() => {
    if (typeof window === "undefined") return;

    let channel: BroadcastChannel | null = null;
    if ("BroadcastChannel" in window) {
      channel = new BroadcastChannel(AUTH_SYNC_CHANNEL);
      channelRef.current = channel;
      channel.onmessage = (event) => {
        const msg = event.data as { type?: string } | null;
        if (msg?.type === "logout") {
          clearAuthIntent();
          clearPendingPostAuthAction();
          clearBookingDraft();
          setPendingPostAuthAction(null);
          setUser(null);
        } else if (msg?.type === "login") {
          void refreshSession();
        }
      };
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === AUTH_SYNC_PING_KEY && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue) as { type?: string };
          if (parsed.type === "logout") {
            clearAuthIntent();
            clearPendingPostAuthAction();
            clearBookingDraft();
            setPendingPostAuthAction(null);
            setUser(null);
          } else if (parsed.type === "login") {
            void refreshSession();
          }
        } catch {
          // Ignore malformed ping
        }
      }
    };
    window.addEventListener("storage", onStorage);

    return () => {
      window.removeEventListener("storage", onStorage);
      if (channel) {
        channel.close();
        channelRef.current = null;
      }
    };
  }, [refreshSession]);

  const openAuthModal = useCallback(
    (
      view: AuthModalView = "login",
      redirectUrl?: string,
      notice?: string,
      intentOverride?: AuthIntent
    ) => {
      setAuthModalView(view);
      setAuthNotice(notice ?? null);
      const validatedOverride = intentOverride
        ? validateAuthIntent(intentOverride)
        : null;
      if (validatedOverride) {
        setPendingRedirectUrl(validatedOverride.returnTo);
        saveAuthIntent(validatedOverride);
      } else if (redirectUrl) {
        const safe = sanitizeReturnPath(redirectUrl);
        if (safe) {
          setPendingRedirectUrl(safe);
          saveAuthIntent({ type: "navigate", returnTo: safe });
        }
      }
      setIsAuthModalOpen(true);
    },
    []
  );

  const closeAuthModal = useCallback(() => {
    setIsAuthModalOpen(false);
    setPendingRedirectUrl(null);
    setAuthNotice(null);
  }, []);

  const requireAuth = useCallback(
    (redirectOrIntent?: string | AuthIntent): boolean => {
      if (user) return true;
      if (typeof redirectOrIntent === "string") {
        const safe = sanitizeReturnPath(redirectOrIntent);
        if (safe) {
          setPendingRedirectUrl(safe);
          saveAuthIntent({ type: "navigate", returnTo: safe });
        }
      } else if (redirectOrIntent) {
        const saved = saveAuthIntent(redirectOrIntent);
        if (saved) {
          setPendingRedirectUrl(saved.intent.returnTo);
        }
      }
      setAuthNotice(null);
      setAuthModalView("login");
      setIsAuthModalOpen(true);
      return false;
    },
    [user]
  );

  const handleSessionExpired = useCallback(
    (returnTo?: string, intentOverride?: AuthIntent) => {
      setUser(null);
      clearPendingPostAuthAction();
      setPendingPostAuthAction(null);

      const validatedOverride = intentOverride
        ? validateAuthIntent(intentOverride)
        : null;
      if (validatedOverride) {
        setPendingRedirectUrl(validatedOverride.returnTo);
        saveAuthIntent(validatedOverride);
      } else if (!isAuthModalOpenRef.current) {
        const currentPath =
          returnTo ??
          (typeof window !== "undefined"
            ? `${window.location.pathname}${window.location.search}${window.location.hash}`
            : "/");
        const safe = sanitizeReturnPath(currentPath) ?? "/";
        setPendingRedirectUrl(safe);
        if (peekAuthIntent()?.type !== "resume_booking") {
          saveAuthIntent({ type: "navigate", returnTo: safe });
        }
      }

      setAuthNotice("Your session expired. Sign in to continue.");
      setAuthModalView("login");
      setIsAuthModalOpen(true);
    },
    []
  );

  const signup = useCallback(
    async (
      data: SignupInput
    ): Promise<
      { ok: true; message: string } | { ok: false; error: string; status?: number }
    > => {
      const email = data.email.trim().toLowerCase();
      const fullName = data.fullName.trim();
      if (!fullName || !email || !data.password) {
        return { ok: false, error: "Please fill in all required fields." };
      }

      const countryObj = getCountryByName(data.country);
      const currencyObj = getCurrencyByCode(data.currencyCode);
      const cleanPhone = data.phone?.trim();

      try {
        const res = await signupApi({
          full_name: fullName,
          email,
          password: data.password,
          country: countryObj.name,
          preferred_currency: currencyObj.code,
          ...(cleanPhone ? { phone: cleanPhone } : {}),
        });
        return { ok: true, message: res.message };
      } catch (err) {
        if (err instanceof AuthApiError) {
          if (err.status === 429) {
            return {
              ok: false,
              status: 429,
              error: "Too many signup attempts. Please wait a moment and try again.",
            };
          }
          if (err.status === 502 || err.status === 503) {
            return {
              ok: false,
              status: err.status,
              error:
                "Verification email service is temporarily unavailable. Please try again shortly.",
            };
          }
          return { ok: false, status: err.status, error: err.detail };
        }
        return { ok: false, error: "Unable to create account right now." };
      }
    },
    []
  );

  const login = useCallback(
    async (
      emailInput: string,
      passwordInput: string,
      rememberMe = true,
      options?: { skipDefaultRedirect?: boolean }
    ): Promise<
      { ok: true; user: AuthUser } | { ok: false; error: string; status?: number }
    > => {
      const email = emailInput.trim().toLowerCase();
      if (!email || !passwordInput) {
        return { ok: false, error: "Please enter your email and password." };
      }

      try {
        const backendUser = await loginApi({
          email,
          password: passwordInput,
          remember_me: rememberMe,
        });
        const authUser = mapBackendUserToAuthUser(backendUser);
        setUser(authUser);
        setAuthNotice(null);
        broadcastAuthEvent("login");

        // Consume any stored intent atomically across tabs via Web Locks
        const consumed = await consumeAuthIntent();
        if (consumed && isNonNavigationIntent(consumed)) {
          const queued = savePendingPostAuthAction(consumed);
          setPendingPostAuthAction(queued ? queued.intent : null);
        }
        const safeTarget =
          consumed?.returnTo ?? sanitizeReturnPath(pendingRedirectUrl);

        setIsAuthModalOpen(false);
        setPendingRedirectUrl(null);

        if (safeTarget) {
          router.push(safeTarget);
        } else if (!options?.skipDefaultRedirect) {
          router.push(authUser.isAdmin ? "/admin" : "/dashboard");
        }
        return { ok: true, user: authUser };
      } catch (err) {
        if (err instanceof AuthApiError) {
          if (err.status === 429) {
            return {
              ok: false,
              status: 429,
              error: "Too many login attempts. Please wait a moment and try again.",
            };
          }
          return { ok: false, status: err.status, error: err.detail };
        }
        return { ok: false, error: "Unable to sign in right now." };
      }
    },
    [broadcastAuthEvent, pendingRedirectUrl, router]
  );

  const consumePendingAction = useCallback(
    <T extends NonNavigationAuthIntent["type"] = NonNavigationAuthIntent["type"]>(
      expectedType?: T
    ): Extract<NonNavigationAuthIntent, { type: T }> | null => {
      const action = consumePendingPostAuthAction(expectedType);
      if (action) {
        setPendingPostAuthAction(null);
      }
      return action;
    },
    []
  );

  const logout = useCallback(async () => {
    try {
      await logoutApi();
    } catch {
      // Clear client state even if network fails
    } finally {
      clearAuthIntent();
      clearPendingPostAuthAction();
      clearBookingDraft();
      setUser(null);
      setPendingRedirectUrl(null);
      setPendingPostAuthAction(null);
      setAuthNotice(null);
      broadcastAuthEvent("logout");
    }
  }, [broadcastAuthEvent]);

  const updateProfile = useCallback(
    async (
      updates: Partial<AuthUser>
    ): Promise<{ ok: true; user: AuthUser } | { ok: false; error: string }> => {
      try {
        const updated = await updateProfileApi({
          ...(updates.fullName !== undefined
            ? { full_name: updates.fullName.trim() }
            : {}),
          ...(updates.phone !== undefined
            ? { phone: updates.phone.trim() }
            : {}),
          ...(updates.country !== undefined
            ? { country: updates.country.trim() }
            : {}),
          ...(updates.currencyCode !== undefined
            ? { preferred_currency: updates.currencyCode.trim().toUpperCase() }
            : {}),
        });
        const mapped = mapBackendUserToAuthUser(updated);
        setUser(mapped);
        return { ok: true, user: mapped };
      } catch (err) {
        if (err instanceof AuthApiError) {
          if (err.status === 401) {
            handleSessionExpired();
          }
          return { ok: false, error: err.detail };
        }
        return { ok: false, error: "Unable to update profile right now." };
      }
    },
    [handleSessionExpired]
  );

  const changePassword = useCallback(
    (): { ok: true } | { ok: false; error: string } => {
      return {
        ok: false,
        error: "Please use the password reset flow to change your password securely.",
      };
    },
    []
  );

  const deleteAccount = useCallback(
    async (
      password: string,
      confirmation: string
    ): Promise<{ ok: true } | { ok: false; error: string }> => {
      try {
        await deleteAccountApi({ password, confirmation });
        clearAuthIntent();
        clearPendingPostAuthAction();
        clearBookingDraft();
        setUser(null);
        setPendingRedirectUrl(null);
        setPendingPostAuthAction(null);
        setAuthNotice(null);
        broadcastAuthEvent("logout");
        return { ok: true };
      } catch (err) {
        if (err instanceof AuthApiError) {
          if (err.status === 401) {
            handleSessionExpired();
          }
          return { ok: false, error: err.detail };
        }
        return { ok: false, error: "Unable to delete account right now." };
      }
    },
    [broadcastAuthEvent, handleSessionExpired]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: Boolean(user),
      isAuthLoading,
      isAuthModalOpen,
      authModalView,
      pendingRedirectUrl,
      pendingPostAuthAction,
      authNotice,
      setAuthModalView,
      openAuthModal,
      closeAuthModal,
      requireAuth,
      consumePendingAction,
      signup,
      login,
      refreshSession,
      handleSessionExpired,
      updateProfile,
      changePassword,
      deleteAccount,
      logout,
    }),
    [
      user,
      isAuthLoading,
      isAuthModalOpen,
      authModalView,
      pendingRedirectUrl,
      pendingPostAuthAction,
      authNotice,
      openAuthModal,
      closeAuthModal,
      requireAuth,
      consumePendingAction,
      signup,
      login,
      refreshSession,
      handleSessionExpired,
      updateProfile,
      changePassword,
      deleteAccount,
      logout,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside <AuthProvider>");
  }
  return ctx;
}

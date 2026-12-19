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
import { useAuth } from "@/context/AuthContext";
import {
  AuthApiError,
  addWishlistStayApi,
  clearWishlistApi,
  fetchWishlistApi,
  removeWishlistStayApi,
  type BackendWishlistItemOut,
} from "@/lib/tabiApi";

interface SavedStaysContextValue {
  savedIds: string[];
  savedItems: BackendWishlistItemOut[];
  isWishlistLoading: boolean;
  wishlistError: string | null;
  refreshWishlist: () => Promise<void>;
  toggleSavedStay: (stayId: string) => Promise<void>;
  removeSavedStay: (stayId: string) => Promise<void>;
  clearSavedStays: () => Promise<void>;
  isSaved: (stayId: string) => boolean;
  savedCount: number;
  isSavedDrawerOpen: boolean;
  setIsSavedDrawerOpen: (open: boolean) => void;
}

const SavedStaysContext = createContext<SavedStaysContextValue | undefined>(
  undefined
);

export function SavedStaysProvider({ children }: { children: ReactNode }) {
  const { user, isAuthenticated, isAuthLoading, handleSessionExpired } = useAuth();
  const activeUserId = isAuthenticated && user?.id ? user.id : null;

  const [savedItems, setSavedItems] = useState<BackendWishlistItemOut[]>([]);
  const [isWishlistLoading, setIsWishlistLoading] = useState(false);
  const [wishlistError, setWishlistError] = useState<string | null>(null);
  const [isSavedDrawerOpen, setIsSavedDrawerOpen] = useState(false);

  const requestSeqRef = useRef(0);
  const activeUserIdRef = useRef<string | null>(activeUserId);

  const refreshWishlist = useCallback(async () => {
    const uid = activeUserIdRef.current;
    if (!uid) return;
    const seq = ++requestSeqRef.current;
    setIsWishlistLoading(true);
    setWishlistError(null);
    try {
      const res = await fetchWishlistApi();
      if (seq !== requestSeqRef.current || activeUserIdRef.current !== uid) {
        return;
      }
      setSavedItems(res.items);
    } catch (err) {
      if (seq !== requestSeqRef.current || activeUserIdRef.current !== uid) {
        return;
      }
      if (err instanceof AuthApiError && err.status === 401) {
        handleSessionExpired();
        return;
      }
      setWishlistError(
        err instanceof AuthApiError
          ? err.detail
          : "Unable to load saved stays right now."
      );
    } finally {
      if (seq === requestSeqRef.current && activeUserIdRef.current === uid) {
        setIsWishlistLoading(false);
      }
    }
  }, [handleSessionExpired]);

  // Synchronize wishlist with authenticated user; clear immediately on logout or account switch
  useEffect(() => {
    activeUserIdRef.current = activeUserId;
    const seq = ++requestSeqRef.current;

    if (isAuthLoading) return;

    if (!activeUserId) {
      queueMicrotask(() => {
        if (seq !== requestSeqRef.current) return;
        setSavedItems([]);
        setWishlistError(null);
        setIsWishlistLoading(false);
        setIsSavedDrawerOpen(false);
      });
      return;
    }

    queueMicrotask(() => {
      if (seq !== requestSeqRef.current || activeUserIdRef.current !== activeUserId) {
        return;
      }
      setSavedItems([]);
      setWishlistError(null);
      setIsWishlistLoading(true);
    });

    fetchWishlistApi()
      .then((res) => {
        if (seq !== requestSeqRef.current || activeUserIdRef.current !== activeUserId) {
          return;
        }
        setSavedItems(res.items);
      })
      .catch((err) => {
        if (seq !== requestSeqRef.current || activeUserIdRef.current !== activeUserId) {
          return;
        }
        if (err instanceof AuthApiError && err.status === 401) {
          handleSessionExpired();
          return;
        }
        setWishlistError(
          err instanceof AuthApiError
            ? err.detail
            : "Unable to load saved stays right now."
        );
      })
      .finally(() => {
        if (seq === requestSeqRef.current && activeUserIdRef.current === activeUserId) {
          setIsWishlistLoading(false);
        }
      });
  }, [activeUserId, isAuthLoading, handleSessionExpired, user?.currencyCode]);

  const savedIds = useMemo(
    () => savedItems.map((item) => item.stay_id),
    [savedItems]
  );

  const toggleSavedStay = useCallback(
    async (stayId: string) => {
      const uid = activeUserIdRef.current;
      if (!uid) return;
      const seq = ++requestSeqRef.current;
      const currentlySaved = savedItems.some((item) => item.stay_id === stayId);
      setWishlistError(null);
      try {
        if (currentlySaved) {
          await removeWishlistStayApi(stayId);
        } else {
          await addWishlistStayApi(stayId);
        }
        const latest = await fetchWishlistApi();
        if (seq !== requestSeqRef.current || activeUserIdRef.current !== uid) {
          return;
        }
        setSavedItems(latest.items);
      } catch (err) {
        if (seq !== requestSeqRef.current || activeUserIdRef.current !== uid) {
          return;
        }
        if (err instanceof AuthApiError && err.status === 401) {
          handleSessionExpired();
          return;
        }
        setWishlistError(
          err instanceof AuthApiError
            ? err.detail
            : "Unable to update saved stays right now."
        );
      }
    },
    [savedItems, handleSessionExpired]
  );

  const removeSavedStay = useCallback(
    async (stayId: string) => {
      const uid = activeUserIdRef.current;
      if (!uid) return;
      const seq = ++requestSeqRef.current;
      setWishlistError(null);
      try {
        await removeWishlistStayApi(stayId);
        if (seq !== requestSeqRef.current || activeUserIdRef.current !== uid) {
          return;
        }
        setSavedItems((prev) => prev.filter((item) => item.stay_id !== stayId));
      } catch (err) {
        if (seq !== requestSeqRef.current || activeUserIdRef.current !== uid) {
          return;
        }
        if (err instanceof AuthApiError && err.status === 401) {
          handleSessionExpired();
          return;
        }
        setWishlistError(
          err instanceof AuthApiError
            ? err.detail
            : "Unable to remove saved stay right now."
        );
      }
    },
    [handleSessionExpired]
  );

  const clearSavedStays = useCallback(async () => {
    const uid = activeUserIdRef.current;
    if (!uid) return;
    const seq = ++requestSeqRef.current;
    setWishlistError(null);
    try {
      await clearWishlistApi();
      if (seq !== requestSeqRef.current || activeUserIdRef.current !== uid) {
        return;
      }
      setSavedItems([]);
    } catch (err) {
      if (seq !== requestSeqRef.current || activeUserIdRef.current !== uid) {
        return;
      }
      if (err instanceof AuthApiError && err.status === 401) {
        handleSessionExpired();
        return;
      }
      setWishlistError(
        err instanceof AuthApiError
          ? err.detail
          : "Unable to clear saved stays right now."
      );
    }
  }, [handleSessionExpired]);

  const isSaved = useCallback(
    (stayId: string) => savedIds.includes(stayId),
    [savedIds]
  );

  const value = useMemo<SavedStaysContextValue>(
    () => ({
      savedIds,
      savedItems,
      isWishlistLoading,
      wishlistError,
      refreshWishlist,
      toggleSavedStay,
      removeSavedStay,
      clearSavedStays,
      isSaved,
      savedCount: savedIds.length,
      isSavedDrawerOpen,
      setIsSavedDrawerOpen,
    }),
    [
      savedIds,
      savedItems,
      isWishlistLoading,
      wishlistError,
      refreshWishlist,
      toggleSavedStay,
      removeSavedStay,
      clearSavedStays,
      isSaved,
      isSavedDrawerOpen,
    ]
  );

  return (
    <SavedStaysContext.Provider value={value}>
      {children}
    </SavedStaysContext.Provider>
  );
}

export function useSavedStays(): SavedStaysContextValue {
  const ctx = useContext(SavedStaysContext);
  if (!ctx) {
    throw new Error("useSavedStays must be used within a SavedStaysProvider");
  }
  return ctx;
}

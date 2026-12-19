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

export const MAX_COMPARE_STAYS = 3;

interface CompareStaysContextValue {
  compareIds: string[];
  toggleCompareStay: (stayId: string) => void;
  removeCompareStay: (stayId: string) => void;
  clearCompareStays: () => void;
  isCompared: (stayId: string) => boolean;
  compareCount: number;
  limitNotice: string | null;
  isCompareModalOpen: boolean;
  setIsCompareModalOpen: (open: boolean) => void;
}

const CompareStaysContext = createContext<CompareStaysContextValue | undefined>(
  undefined
);

export function CompareStaysProvider({ children }: { children: ReactNode }) {
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [limitNotice, setLimitNotice] = useState<string | null>(null);
  const [isCompareModalOpen, setIsCompareModalOpen] = useState(false);
  const noticeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  const showLimitNotice = useCallback(() => {
    setLimitNotice("You can compare up to 3 stays at a time.");
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setLimitNotice(null);
    }, 3200);
  }, []);

  const toggleCompareStay = useCallback(
    (stayId: string) => {
      setCompareIds((prev) => {
        if (prev.includes(stayId)) {
          setLimitNotice(null);
          return prev.filter((id) => id !== stayId);
        }
        if (prev.length >= MAX_COMPARE_STAYS) {
          showLimitNotice();
          return prev;
        }
        setLimitNotice(null);
        return [...prev, stayId];
      });
    },
    [showLimitNotice]
  );

  const removeCompareStay = useCallback((stayId: string) => {
    setLimitNotice(null);
    setCompareIds((prev) => prev.filter((id) => id !== stayId));
  }, []);

  const clearCompareStays = useCallback(() => {
    setLimitNotice(null);
    setCompareIds([]);
    setIsCompareModalOpen(false);
  }, []);

  const isCompared = useCallback(
    (stayId: string) => compareIds.includes(stayId),
    [compareIds]
  );

  const value = useMemo<CompareStaysContextValue>(
    () => ({
      compareIds,
      toggleCompareStay,
      removeCompareStay,
      clearCompareStays,
      isCompared,
      compareCount: compareIds.length,
      limitNotice,
      isCompareModalOpen,
      setIsCompareModalOpen,
    }),
    [
      compareIds,
      toggleCompareStay,
      removeCompareStay,
      clearCompareStays,
      isCompared,
      limitNotice,
      isCompareModalOpen,
    ]
  );

  return (
    <CompareStaysContext.Provider value={value}>
      {children}
    </CompareStaysContext.Provider>
  );
}

export function useCompareStays(): CompareStaysContextValue {
  const ctx = useContext(CompareStaysContext);
  if (!ctx) {
    throw new Error(
      "useCompareStays must be used within a CompareStaysProvider"
    );
  }
  return ctx;
}

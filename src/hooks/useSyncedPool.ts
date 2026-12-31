"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_TOMATO_POOL } from "@/constants/crops-and-mandis";
import { calculateTruckPool } from "@/lib/finance/truck-pool";
import type {
  FarmerChannel,
  QualityGrade,
  TruckBid,
  TruckPoolConfig,
  TruckPoolResult,
} from "@/types/harvestpool";

const STORAGE_KEY = "harvestpool_pool_v1";

function saveLocal(config: TruckPoolConfig): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota/privacy mode failures
  }
}

function loadLocal(): TruckPoolConfig | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TruckPoolConfig;
    if (parsed && Array.isArray(parsed.entries) && Array.isArray(parsed.bids)) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function useSyncedPool() {
  const [config, setConfig] = useState<TruckPoolConfig>(DEFAULT_TOMATO_POOL);
  const [isOffline, setIsOffline] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const abortRef = useRef<AbortController | null>(null);

  // Derived deterministically during render (no redundant duplicated state)
  const result: TruckPoolResult = useMemo(() => calculateTruckPool(config), [config]);

  const applyState = useCallback((nextConfig: TruckPoolConfig) => {
    setConfig(nextConfig);
    saveLocal(nextConfig);
  }, []);

  const refreshPool = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/pool", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        config: TruckPoolConfig;
      };
      if (controller.signal.aborted) return;
      applyState(data.config);
      setIsOffline(false);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      const cached = loadLocal();
      if (cached) {
        setConfig(cached);
      }
      setIsOffline(true);
    } finally {
      if (!controller.signal.aborted) {
        setIsLoading(false);
      }
    }
  }, [applyState]);

  useEffect(() => {
    void refreshPool();
    return () => {
      abortRef.current?.abort();
    };
  }, [refreshPool]);

  const mutatePool = useCallback(
    async (
      payload: Record<string, unknown>,
      offlineUpdater: (prev: TruckPoolConfig) => TruckPoolConfig
    ) => {
      try {
        const res = await fetch("/api/pool", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as {
          config: TruckPoolConfig;
        };
        applyState(data.config);
        setIsOffline(false);
      } catch {
        setConfig((prev) => {
          const next = offlineUpdater(prev);
          saveLocal(next);
          return next;
        });
        setIsOffline(true);
      }
    },
    [applyState]
  );

  const addFarmer = useCallback(
    (farmer: {
      name: string;
      phone: string;
      village: string;
      weightKg: number;
      grade: QualityGrade;
      channel: FarmerChannel;
    }) =>
      mutatePool({ action: "add_farmer", farmer }, (prev) => ({
        ...prev,
        entries: [
          ...prev.entries,
          {
            id: `f-local-${Date.now()}`,
            ...farmer,
            joinedAt: new Date().toISOString(),
          },
        ],
      })),
    [mutatePool]
  );

  const updateFarmer = useCallback(
    (
      id: string,
      patch: Partial<{
        name: string;
        phone: string;
        village: string;
        weightKg: number;
        grade: QualityGrade;
        channel: FarmerChannel;
      }>
    ) =>
      mutatePool({ action: "update_farmer", id, patch }, (prev) => ({
        ...prev,
        entries: prev.entries.map((e) => (e.id === id ? { ...e, ...patch } : e)),
      })),
    [mutatePool]
  );

  const removeFarmer = useCallback(
    (id: string) =>
      mutatePool({ action: "remove_farmer", id }, (prev) => ({
        ...prev,
        entries: prev.entries.filter((e) => e.id !== id),
      })),
    [mutatePool]
  );

  const selectBid = useCallback(
    (bidId: string) =>
      mutatePool({ action: "select_bid", bidId }, (prev) => {
        const bid = prev.bids.find((b) => b.id === bidId);
        if (!bid) return prev;
        return {
          ...prev,
          selectedBidId: bid.id,
          truckHireCost: bid.quotedHireCost,
          truckCapacityKg: bid.capacityKg,
        };
      }),
    [mutatePool]
  );

  const addBid = useCallback(
    (bid: Omit<TruckBid, "id">) =>
      mutatePool({ action: "add_bid", bid }, (prev) => ({
        ...prev,
        bids: [...prev.bids, { id: `bid-local-${Date.now()}`, ...bid }],
      })),
    [mutatePool]
  );

  const updatePool = useCallback(
    (
      patch: Partial<
        Pick<
          TruckPoolConfig,
          | "gradeARatePerKg"
          | "gradeBRatePerKg"
          | "localBrokerRatePerKg"
          | "apmcFeePct"
          | "targetMandiName"
          | "targetMandiNameMl"
        >
      >
    ) =>
      mutatePool({ action: "update_pool", patch }, (prev) => ({
        ...prev,
        ...patch,
      })),
    [mutatePool]
  );

  const resetPool = useCallback(
    () => mutatePool({ action: "reset" }, () => DEFAULT_TOMATO_POOL),
    [mutatePool]
  );

  return {
    config,
    result,
    isOffline,
    isLoading,
    refreshPool,
    applyState,
    addFarmer,
    updateFarmer,
    removeFarmer,
    selectBid,
    addBid,
    updatePool,
    resetPool,
  };
}

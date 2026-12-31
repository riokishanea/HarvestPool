"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_TOMATO_POOL } from "@/constants/crops-and-mandis";
import { calculateTruckPool } from "@/lib/finance/truck-pool";
import type {
  CropId,
  FarmerChannel,
  FarmerRecord,
  QualityGrade,
  StorageMode,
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
  const [farmers, setFarmers] = useState<FarmerRecord[]>([]);
  const [storageMode, setStorageMode] = useState<StorageMode>("memory-demo");
  const [isOffline, setIsOffline] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const abortRef = useRef<AbortController | null>(null);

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
      const [poolRes, farmersRes] = await Promise.all([
        fetch("/api/pool", { cache: "no-store", signal: controller.signal }),
        fetch("/api/farmers", { cache: "no-store", signal: controller.signal }),
      ]);
      if (!poolRes.ok) throw new Error(`HTTP ${poolRes.status}`);
      const poolData = (await poolRes.json()) as {
        config: TruckPoolConfig;
        storageMode?: StorageMode;
      };
      if (controller.signal.aborted) return;
      applyState(poolData.config);
      if (poolData.storageMode) setStorageMode(poolData.storageMode);

      if (farmersRes.ok) {
        const farmerData = (await farmersRes.json()) as {
          farmers: FarmerRecord[];
          storageMode?: StorageMode;
        };
        if (!controller.signal.aborted) {
          setFarmers(farmerData.farmers);
          if (farmerData.storageMode) setStorageMode(farmerData.storageMode);
        }
      }
      setIsOffline(false);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      const cached = loadLocal();
      if (cached) setConfig(cached);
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
          storageMode?: StorageMode;
        };
        applyState(data.config);
        if (data.storageMode) setStorageMode(data.storageMode);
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

  const createFarmerProfile = useCallback(
    async (input: {
      name: string;
      phone: string;
      village: string;
      primaryCrop: CropId;
      landAcres: number;
      channel: FarmerChannel;
      weightKg?: number;
      grade?: QualityGrade;
    }) => {
      try {
        const res = await fetch("/api/farmers", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as {
          farmers: FarmerRecord[];
          config: TruckPoolConfig;
          storageMode?: StorageMode;
        };
        setFarmers(data.farmers);
        applyState(data.config);
        if (data.storageMode) setStorageMode(data.storageMode);
        setIsOffline(false);
      } catch {
        setIsOffline(true);
      }
    },
    [applyState]
  );

  const updateFarmerProfile = useCallback(
    async (
      id: string,
      patch: Partial<{
        name: string;
        village: string;
        primaryCrop: CropId;
        landAcres: number;
        channel: FarmerChannel;
        weightKg: number;
        grade: QualityGrade;
      }>
    ) => {
      try {
        const res = await fetch("/api/farmers", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, ...patch }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as {
          farmers: FarmerRecord[];
          config: TruckPoolConfig;
          storageMode?: StorageMode;
        };
        setFarmers(data.farmers);
        applyState(data.config);
        if (data.storageMode) setStorageMode(data.storageMode);
        setIsOffline(false);
      } catch {
        setIsOffline(true);
      }
    },
    [applyState]
  );

  const deleteFarmerProfile = useCallback(
    async (id: string) => {
      try {
        const res = await fetch(`/api/farmers?id=${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as {
          farmers: FarmerRecord[];
          config: TruckPoolConfig;
          storageMode?: StorageMode;
        };
        setFarmers(data.farmers);
        applyState(data.config);
        if (data.storageMode) setStorageMode(data.storageMode);
        setIsOffline(false);
      } catch {
        setIsOffline(true);
      }
    },
    [applyState]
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

  const resetPool = useCallback(async () => {
    await mutatePool({ action: "reset" }, () => DEFAULT_TOMATO_POOL);
    await refreshPool();
  }, [mutatePool, refreshPool]);

  return {
    config,
    result,
    farmers,
    storageMode,
    isOffline,
    isLoading,
    refreshPool,
    applyState,
    createFarmerProfile,
    updateFarmerProfile,
    deleteFarmerProfile,
    selectBid,
    addBid,
    resetPool,
  };
}

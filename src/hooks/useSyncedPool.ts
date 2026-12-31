"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CROP_PRESETS, DEFAULT_TOMATO_POOL } from "@/constants/crops-and-mandis";
import { calculateTruckPool } from "@/lib/finance/truck-pool";
import type {
  BillAuditInput,
  BillAuditRecord,
  BillAuditSummary,
  CropId,
  CropMarketSnapshot,
  FarmerChannel,
  FarmerRecord,
  QualityGrade,
  StorageMode,
  TruckBid,
  TruckPoolConfig,
  TruckPoolResult,
} from "@/types/harvestpool";

const STORAGE_KEY = "harvestpool_pool_v1";

function isAbortError(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return (
    typeof err === "object" &&
    err !== null &&
    "name" in err &&
    (err as { name?: string }).name === "AbortError"
  );
}

async function readErrorMessage(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: unknown };
    if (typeof data.error === "string" && data.error.trim()) {
      return data.error.trim();
    }
  } catch {
    // Non-JSON error body
  }
  return `HTTP ${res.status}`;
}

function isValidCachedPool(value: unknown): value is TruckPoolConfig {
  if (!value || typeof value !== "object") return false;
  const parsed = value as Partial<TruckPoolConfig>;
  return (
    typeof parsed.id === "string" &&
    typeof parsed.cropId === "string" &&
    Object.hasOwn(CROP_PRESETS, parsed.cropId) &&
    typeof parsed.targetMandiName === "string" &&
    typeof parsed.targetMandiNameMl === "string" &&
    Number.isFinite(parsed.truckHireCost) &&
    Number.isFinite(parsed.truckCapacityKg) &&
    Number.isFinite(parsed.gradeARatePerKg) &&
    Number.isFinite(parsed.gradeBRatePerKg) &&
    Number.isFinite(parsed.localBrokerRatePerKg) &&
    Number.isFinite(parsed.cityRetailRatePerKg) &&
    Number.isFinite(parsed.apmcFeePct) &&
    Array.isArray(parsed.entries) &&
    Array.isArray(parsed.bids)
  );
}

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
    const parsed: unknown = JSON.parse(raw);
    return isValidCachedPool(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function useSyncedPool() {
  const [config, setConfig] = useState<TruckPoolConfig>(DEFAULT_TOMATO_POOL);
  const [farmers, setFarmers] = useState<FarmerRecord[]>([]);
  const [audits, setAudits] = useState<BillAuditRecord[]>([]);
  const [auditSummary, setAuditSummary] = useState<BillAuditSummary>({
    totalAudits: 0,
    overchargedCount: 0,
    totalOverchargesFlaggedInr: 0,
  });
  const [storageMode, setStorageMode] = useState<StorageMode>("memory-demo");
  const [isOffline, setIsOffline] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [lastError, setLastError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const mutationVersionRef = useRef(0);

  const result: TruckPoolResult = useMemo(() => calculateTruckPool(config), [config]);

  const clearError = useCallback(() => {
    if (mountedRef.current) setLastError(null);
  }, []);

  const applyState = useCallback((nextConfig: TruckPoolConfig) => {
    if (!mountedRef.current) return;
    setConfig(nextConfig);
    saveLocal(nextConfig);
  }, []);

  const refreshPool = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const versionAtStart = mutationVersionRef.current;

    try {
      const [poolRes, farmersRes, auditsRes] = await Promise.all([
        fetch("/api/pool", { cache: "no-store", signal: controller.signal }),
        fetch("/api/farmers", { cache: "no-store", signal: controller.signal }),
        fetch("/api/audits", { cache: "no-store", signal: controller.signal }),
      ]);
      if (controller.signal.aborted || !mountedRef.current) return;
      if (mutationVersionRef.current !== versionAtStart) return;

      if (!poolRes.ok) {
        const message = await readErrorMessage(poolRes);
        if (poolRes.status >= 500) {
          throw new Error(message);
        }
        setLastError(message);
        return;
      }

      const poolData = (await poolRes.json()) as {
        config: TruckPoolConfig;
        storageMode?: StorageMode;
      };
      if (
        controller.signal.aborted ||
        !mountedRef.current ||
        mutationVersionRef.current !== versionAtStart
      ) {
        return;
      }
      applyState(poolData.config);
      if (poolData.storageMode) setStorageMode(poolData.storageMode);

      const degradedErrors: string[] = [];
      let serverError = false;

      if (farmersRes.ok) {
        try {
          const farmerData = (await farmersRes.json()) as {
            farmers: FarmerRecord[];
            storageMode?: StorageMode;
          };
          if (
            !controller.signal.aborted &&
            mountedRef.current &&
            mutationVersionRef.current === versionAtStart &&
            Array.isArray(farmerData.farmers)
          ) {
            setFarmers(farmerData.farmers);
            if (farmerData.storageMode) setStorageMode(farmerData.storageMode);
          }
        } catch {
          degradedErrors.push("Failed to parse farmers response");
          serverError = true;
        }
      } else {
        degradedErrors.push(`Farmers sync failed (${farmersRes.status})`);
        if (farmersRes.status >= 500) serverError = true;
      }

      if (auditsRes.ok) {
        try {
          const auditData = (await auditsRes.json()) as {
            audits: BillAuditRecord[];
            summary: BillAuditSummary;
          };
          if (
            !controller.signal.aborted &&
            mountedRef.current &&
            mutationVersionRef.current === versionAtStart &&
            Array.isArray(auditData.audits) &&
            auditData.summary
          ) {
            setAudits(auditData.audits);
            setAuditSummary(auditData.summary);
          }
        } catch {
          degradedErrors.push("Failed to parse audits response");
          serverError = true;
        }
      } else {
        degradedErrors.push(`Audits sync failed (${auditsRes.status})`);
        if (auditsRes.status >= 500) serverError = true;
      }

      if (
        !controller.signal.aborted &&
        mountedRef.current &&
        mutationVersionRef.current === versionAtStart
      ) {
        if (degradedErrors.length > 0) {
          setLastError(degradedErrors.join("; "));
          setIsOffline(serverError);
        } else {
          setLastError(null);
          setIsOffline(false);
        }
      }
    } catch (err) {
      if (isAbortError(err, controller.signal) || !mountedRef.current) return;
      if (mutationVersionRef.current !== versionAtStart) return;
      const cached = loadLocal();
      if (cached) setConfig(cached);
      setIsOffline(true);
      setLastError(err instanceof Error ? err.message : "Network error");
    } finally {
      if (!controller.signal.aborted && mountedRef.current) {
        setIsLoading(false);
      }
    }
  }, [applyState]);

  useEffect(() => {
    mountedRef.current = true;
    void refreshPool();
    const handleOnline = () => {
      void refreshPool();
    };
    window.addEventListener("online", handleOnline);
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      window.removeEventListener("online", handleOnline);
    };
  }, [refreshPool]);

  const mutatePool = useCallback(
    async (
      payload: Record<string, unknown>,
      offlineUpdater: (prev: TruckPoolConfig) => TruckPoolConfig
    ): Promise<boolean> => {
      mutationVersionRef.current += 1;
      try {
        const res = await fetch("/api/pool", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          const message = await readErrorMessage(res);
          if (!mountedRef.current) return false;
          if (res.status >= 400 && res.status < 500) {
            setLastError(message);
            return false;
          }
          throw new Error(message);
        }
        const data = (await res.json()) as {
          config: TruckPoolConfig;
          storageMode?: StorageMode;
        };
        if (!mountedRef.current) return false;
        applyState(data.config);
        if (data.storageMode) setStorageMode(data.storageMode);
        setIsOffline(false);
        setLastError(null);
        return true;
      } catch (err) {
        if (!mountedRef.current) return false;
        setConfig((prev) => {
          const next = offlineUpdater(prev);
          saveLocal(next);
          return next;
        });
        setIsOffline(true);
        setLastError(err instanceof Error ? err.message : "Network error");
        return false;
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
    }): Promise<boolean> => {
      mutationVersionRef.current += 1;
      try {
        const res = await fetch("/api/farmers", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        });
        if (!res.ok) {
          const message = await readErrorMessage(res);
          if (!mountedRef.current) return false;
          setLastError(message);
          if (res.status >= 500) setIsOffline(true);
          return false;
        }
        const data = (await res.json()) as {
          farmers: FarmerRecord[];
          config: TruckPoolConfig;
          storageMode?: StorageMode;
        };
        if (!mountedRef.current) return false;
        setFarmers(data.farmers);
        applyState(data.config);
        if (data.storageMode) setStorageMode(data.storageMode);
        setIsOffline(false);
        setLastError(null);
        return true;
      } catch (err) {
        if (!mountedRef.current) return false;
        setIsOffline(true);
        setLastError(err instanceof Error ? err.message : "Network error");
        return false;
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
    ): Promise<boolean> => {
      mutationVersionRef.current += 1;
      try {
        const res = await fetch("/api/farmers", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, ...patch }),
        });
        if (!res.ok) {
          const message = await readErrorMessage(res);
          if (!mountedRef.current) return false;
          setLastError(message);
          if (res.status >= 500) setIsOffline(true);
          return false;
        }
        const data = (await res.json()) as {
          farmers: FarmerRecord[];
          config: TruckPoolConfig;
          storageMode?: StorageMode;
        };
        if (!mountedRef.current) return false;
        setFarmers(data.farmers);
        applyState(data.config);
        if (data.storageMode) setStorageMode(data.storageMode);
        setIsOffline(false);
        setLastError(null);
        return true;
      } catch (err) {
        if (!mountedRef.current) return false;
        setIsOffline(true);
        setLastError(err instanceof Error ? err.message : "Network error");
        return false;
      }
    },
    [applyState]
  );

  const deleteFarmerProfile = useCallback(
    async (id: string): Promise<boolean> => {
      mutationVersionRef.current += 1;
      try {
        const res = await fetch(`/api/farmers?id=${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
        if (!res.ok) {
          const message = await readErrorMessage(res);
          if (!mountedRef.current) return false;
          setLastError(message);
          if (res.status >= 500) setIsOffline(true);
          return false;
        }
        const data = (await res.json()) as {
          farmers: FarmerRecord[];
          config: TruckPoolConfig;
          storageMode?: StorageMode;
        };
        if (!mountedRef.current) return false;
        setFarmers(data.farmers);
        applyState(data.config);
        if (data.storageMode) setStorageMode(data.storageMode);
        setIsOffline(false);
        setLastError(null);
        return true;
      } catch (err) {
        if (!mountedRef.current) return false;
        setIsOffline(true);
        setLastError(err instanceof Error ? err.message : "Network error");
        return false;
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

  const assignFarmerToPool = useCallback(
    (farmerId: string, weightKg: number, grade: QualityGrade) =>
      mutatePool({ action: "assign_farmer", farmerId, weightKg, grade }, (prev) => {
        const farmer = farmers.find((f) => f.id === farmerId);
        if (!farmer || !Number.isFinite(weightKg) || weightKg <= 0) return prev;
        return {
          ...prev,
          entries: [
            ...prev.entries,
            {
              id: `f-local-${Date.now()}`,
              farmerId: farmer.id,
              name: farmer.name,
              phone: farmer.phoneMasked,
              village: farmer.village,
              weightKg: Math.round(weightKg),
              grade,
              channel: farmer.channel,
              joinedAt: new Date().toISOString(),
            },
          ],
        };
      }),
    [farmers, mutatePool]
  );

  const applyLiveMarketToPool = useCallback(
    async (payload: {
      cropId: CropId;
      mandiId?: string;
      gradeARatePerKg?: number;
      gradeBRatePerKg?: number;
      localBrokerRatePerKg?: number;
      cityRetailRatePerKg?: number;
      targetMandiName?: string;
      targetMandiNameMl?: string;
    }): Promise<CropMarketSnapshot | null> => {
      mutationVersionRef.current += 1;
      try {
        const res = await fetch("/api/market-rates", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "apply_to_pool", ...payload }),
        });
        if (!res.ok) {
          const message = await readErrorMessage(res);
          if (!mountedRef.current) return null;
          setLastError(message);
          if (res.status >= 500) setIsOffline(true);
          return null;
        }
        const data = (await res.json()) as {
          config: TruckPoolConfig;
          storageMode?: StorageMode;
          snapshot?: CropMarketSnapshot;
        };
        if (!mountedRef.current) return null;
        applyState(data.config);
        if (data.storageMode) setStorageMode(data.storageMode);
        setIsOffline(false);
        setLastError(null);
        return data.snapshot ?? null;
      } catch (err) {
        if (!mountedRef.current) return null;
        setIsOffline(true);
        setLastError(err instanceof Error ? err.message : "Network error");
        return null;
      }
    },
    [applyState]
  );

  const saveBillAudit = useCallback(
    async (
      input: BillAuditInput & { farmerName?: string; channel?: FarmerChannel }
    ): Promise<boolean> => {
      mutationVersionRef.current += 1;
      try {
        const res = await fetch("/api/audits", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        });
        if (!res.ok) {
          const message = await readErrorMessage(res);
          if (!mountedRef.current) return false;
          setLastError(message);
          if (res.status >= 500) setIsOffline(true);
          return false;
        }
        const data = (await res.json()) as {
          audits: BillAuditRecord[];
          summary: BillAuditSummary;
          storageMode?: StorageMode;
        };
        if (!mountedRef.current) return false;
        setAudits(data.audits);
        setAuditSummary(data.summary);
        if (data.storageMode) setStorageMode(data.storageMode);
        setIsOffline(false);
        setLastError(null);
        return true;
      } catch (err) {
        if (!mountedRef.current) return false;
        setIsOffline(true);
        setLastError(err instanceof Error ? err.message : "Network error");
        return false;
      }
    },
    []
  );

  const resetPool = useCallback(async () => {
    await mutatePool({ action: "reset" }, () => DEFAULT_TOMATO_POOL);
    await refreshPool();
  }, [mutatePool, refreshPool]);

  return {
    config,
    result,
    farmers,
    audits,
    auditSummary,
    storageMode,
    isOffline,
    isLoading,
    lastError,
    clearError,
    refreshPool,
    applyState,
    createFarmerProfile,
    updateFarmerProfile,
    deleteFarmerProfile,
    assignFarmerToPool,
    applyLiveMarketToPool,
    saveBillAudit,
    selectBid,
    addBid,
    resetPool,
  };
}

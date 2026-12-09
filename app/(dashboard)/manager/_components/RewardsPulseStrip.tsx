"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import { SupabaseClient } from "@supabase/supabase-js";
import { getFulfillmentOrders, RedemptionRecord, UserProfile } from "@/lib/db/operations";
import { PackageCheck, Coins } from "lucide-react";

interface RewardsPulseStripProps {
  supabase: SupabaseClient;
  employees: UserProfile[];
  selectedLocation: string;
}

export default function RewardsPulseStrip({
  supabase,
  employees = [],
  selectedLocation,
}: RewardsPulseStripProps) {
  const [orders, setOrders] = useState<RedemptionRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getFulfillmentOrders(supabase);
      setOrders(data || []);
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const openOrders = useMemo(() => {
    const locUserIds = new Set(employees.map((e) => e.id));
    return orders.filter((o) => {
      if (o.status === "fulfilled" || o.status === "cancelled") return false;
      if (selectedLocation !== "ALL" && locUserIds.size > 0 && !locUserIds.has(o.employee_id)) {
        return false;
      }
      return true;
    });
  }, [orders, employees, selectedLocation]);

  const highBalanceCrew = useMemo(() => {
    return employees
      .filter((e) => (e.points_balance || 0) >= 100)
      .sort((a, b) => (b.points_balance || 0) - (a.points_balance || 0))
      .slice(0, 5);
  }, [employees]);

  const totalUnspentPoints = useMemo(() => {
    return employees.reduce((sum, e) => sum + Math.max(0, e.points_balance || 0), 0);
  }, [employees]);

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4 font-mono text-slate-100 select-none">
      {/* LEFT: OPEN FULFILLMENT QUEUE */}
      <div
        className={`border p-4 rounded-sm shadow-xl ${
          openOrders.length > 0
            ? "bg-amber-950/20 border-amber-500/40"
            : "bg-[var(--color-brand-card)] border-[var(--color-brand-border)]"
        }`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-9 h-9 rounded-sm flex items-center justify-center border ${
                openOrders.length > 0
                  ? "bg-amber-500/15 border-amber-500/40 text-amber-400"
                  : "bg-emerald-500/15 border-emerald-500/40 text-emerald-400"
              }`}
            >
              <PackageCheck className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                Rewards Fulfillment Queue
              </div>
              <div className="text-sm sm:text-base font-black uppercase text-slate-100 mt-0.5">
                {loading ? (
                  <span className="text-xs text-slate-400">Checking Orders...</span>
                ) : openOrders.length === 0 ? (
                  <span className="text-emerald-400">0 OPEN ORDERS (ALL FULFILLED)</span>
                ) : (
                  <span className="text-amber-300">
                    {openOrders.length} {openOrders.length === 1 ? "ORDER" : "ORDERS"} AWAITING FULFILLMENT
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {!loading && openOrders.length > 0 && (
          <div className="mt-3 pt-2.5 border-t border-amber-500/30 space-y-1.5 text-xs">
            {openOrders.slice(0, 4).map((ord) => {
              const emp = ord.employee || employees.find((e) => e.id === ord.employee_id);
              const empName = emp
                ? `${emp.nickname?.trim() || emp.first_name} ${emp.last_name || ""}`.trim()
                : "Crew Member";
              return (
                <div
                  key={ord.id}
                  className="flex items-center justify-between gap-2 bg-slate-950/70 px-2.5 py-1.5 rounded-sm border border-amber-500/20"
                >
                  <div className="truncate">
                    <span className="font-black text-white uppercase">{empName}</span>
                    <span className="text-slate-400 ml-2">
                      • {ord.item?.item_name || "Reward Item"}
                    </span>
                  </div>
                  <span className="px-2 py-0.5 text-[9px] font-black uppercase bg-amber-500/20 border border-amber-500/40 text-amber-300 rounded-xs shrink-0">
                    {ord.status.replace(/_/g, " ")}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* RIGHT: UNCLAIMED POINTS PULSE */}
      <div className="border p-4 rounded-sm bg-[var(--color-brand-card)] border-[var(--color-brand-border)] shadow-xl">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-sm flex items-center justify-center border bg-cyan-500/15 border-cyan-500/40 text-cyan-400">
              <Coins className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                Unclaimed Crew Points Pulse
              </div>
              <div className="text-sm sm:text-base font-black uppercase text-slate-100 mt-0.5">
                <span className="text-cyan-300">{totalUnspentPoints.toLocaleString()} PTS</span>{" "}
                <span className="text-xs text-slate-400 font-bold">
                  ({highBalanceCrew.length} Crew ≥100 pts)
                </span>
              </div>
            </div>
          </div>
        </div>

        {highBalanceCrew.length > 0 && (
          <div className="mt-3 pt-2.5 border-t border-slate-800 flex flex-wrap gap-1.5">
            {highBalanceCrew.map((emp) => {
              const name = `${emp.nickname?.trim() || emp.first_name} ${emp.last_name || ""}`.trim();
              return (
                <span
                  key={emp.id}
                  className="px-2.5 py-1 text-[10px] font-black uppercase bg-slate-950/80 border border-cyan-500/30 text-slate-200 rounded-sm"
                >
                  {name}: <span className="text-cyan-300">{emp.points_balance} pts</span>
                </span>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

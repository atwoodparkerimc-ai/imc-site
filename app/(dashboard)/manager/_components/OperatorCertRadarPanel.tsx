"use client";

import { useState, useEffect, useCallback } from "react";
import { SupabaseClient } from "@supabase/supabase-js";
import { BASE_EMPLOYEE_CERTS, MANAGER_ADDITIONAL_CERTS } from "@/lib/db/operations";
import { getSiteDateStr } from "@/lib/time/siteTime";
import { ShieldAlert, Award, CheckCircle2, ArrowDownRight } from "lucide-react";

interface OperatorCertRadarPanelProps {
  supabase: SupabaseClient;
  selectedLocation: string;
  onJumpToCertManager?: () => void;
}

interface RadarAlertItem {
  key: string;
  employeeId: string;
  employeeName: string;
  location: string;
  certTitle: string;
  expirationDate: string;
  daysRemaining: number;
  source: "CERT_LEDGER" | "INSPECTION_LOG";
}

const CERT_LABELS = new Map<string, string>(
  [...BASE_EMPLOYEE_CERTS, ...MANAGER_ADDITIONAL_CERTS].map((c) => [c.key, c.title])
);

function diffDaysFromToday(expDateStr: string, location?: string): number | null {
  if (!expDateStr) return null;
  const clean = expDateStr.trim().slice(0, 10);
  const [ey, em, ed] = clean.split("-").map(Number);
  if (!ey || !em || !ed) return null;

  const todayStr = getSiteDateStr(location && location !== "ALL" ? location : undefined);
  const [ty, tm, td] = todayStr.split("-").map(Number);
  if (!ty || !tm || !td) return null;

  return Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(ty, tm - 1, td)) / 86400000);
}

export default function OperatorCertRadarPanel({
  supabase,
  selectedLocation,
  onJumpToCertManager,
}: OperatorCertRadarPanelProps) {
  const [loading, setLoading] = useState(true);
  const [alerts, setAlerts] = useState<RadarAlertItem[]>([]);

  const loadRadar = useCallback(async () => {
    setLoading(true);
    try {
      const locFilter =
        selectedLocation && selectedLocation !== "ALL"
          ? selectedLocation.trim().toLowerCase()
          : null;

      const [profilesRes, certsRes, flRes, slRes, blRes] = await Promise.all([
        supabase
          .from("profiles")
          .select("id, first_name, last_name, nickname, location, role, is_active")
          .neq("is_active", false),
        supabase.from("employee_certifications").select("*"),
        supabase
          .from("daily_fork_truck_inspections")
          .select("employee_id, operator_name, location, license_expiration_date, inspection_date")
          .order("inspection_date", { ascending: false })
          .limit(200),
        supabase
          .from("daily_scissor_lift_inspections")
          .select("employee_id, operator_name, location, license_expiration_date, inspection_date")
          .order("inspection_date", { ascending: false })
          .limit(200),
        supabase
          .from("daily_boom_lift_inspections")
          .select("employee_id, operator_name, location, license_expiration_date, inspection_date")
          .order("inspection_date", { ascending: false })
          .limit(200),
      ]);

      const activeUsers = new Map<
        string,
        { id: string; name: string; location: string; role: string }
      >();

      (profilesRes.data || []).forEach((p: any) => {
        const role = (p.role || "").toLowerCase();
        if (role === "subcontractor" || role === "client") return;
        const first = p.nickname?.trim() || p.first_name?.trim() || "Employee";
        const last = p.last_name?.trim() || "";
        activeUsers.set(p.id, {
          id: p.id,
          name: last ? `${first} ${last}` : first,
          location: p.location || "Unassigned",
          role,
        });
      });

      const alertMap = new Map<string, RadarAlertItem>();

      // 1. Official employee_certifications table
      (certsRes.data || []).forEach((c: any) => {
        if (!c.expiration_date) return;
        const user = activeUsers.get(c.employee_id);
        if (!user) return;
        if (locFilter && !user.location.toLowerCase().includes(locFilter)) return;

        const days = diffDaysFromToday(c.expiration_date, user.location);
        if (days === null || days > 30) return;

        const title = CERT_LABELS.get(c.cert_type) || c.cert_type.replace(/_/g, " ");
        const dedupKey = `${user.id}_${c.cert_type}`;
        alertMap.set(dedupKey, {
          key: dedupKey,
          employeeId: user.id,
          employeeName: user.name,
          location: user.location,
          certTitle: title,
          expirationDate: c.expiration_date.slice(0, 10),
          daysRemaining: days,
          source: "CERT_LEDGER",
        });
      });

      // 2. Latest license_expiration_date submitted on equipment inspections
      const scanInspectionLicenses = (
        rows: any[] | null,
        certKey: string,
        certTitle: string
      ) => {
        const seenEmp = new Set<string>();
        (rows || []).forEach((r) => {
          const empId = r.employee_id;
          if (!empId || seenEmp.has(empId)) return;
          seenEmp.add(empId);

          if (!r.license_expiration_date) return;
          const user = activeUsers.get(empId);
          if (!user) return;
          if (locFilter && !user.location.toLowerCase().includes(locFilter)) return;

          const dedupKey = `${empId}_${certKey}`;
          if (alertMap.has(dedupKey)) return; // Official ledger takes precedence

          const days = diffDaysFromToday(r.license_expiration_date, user.location);
          if (days === null || days > 30) return;

          alertMap.set(dedupKey, {
            key: dedupKey,
            employeeId: empId,
            employeeName: user.name,
            location: user.location,
            certTitle,
            expirationDate: r.license_expiration_date.slice(0, 10),
            daysRemaining: days,
            source: "INSPECTION_LOG",
          });
        });
      };

      scanInspectionLicenses(flRes.data, "forklift", "Forklift Operator");
      scanInspectionLicenses(slRes.data, "scissor_lift", "Scissor Lift Operator");
      scanInspectionLicenses(blRes.data, "boom_lift", "Boom Lift Operator");

      const list = Array.from(alertMap.values()).sort(
        (a, b) => a.daysRemaining - b.daysRemaining
      );
      setAlerts(list);
    } catch (err) {
      console.error("Failed loading operator cert radar:", err);
    } finally {
      setLoading(false);
    }
  }, [supabase, selectedLocation]);

  useEffect(() => {
    loadRadar();
  }, [loadRadar]);

  const expiredCount = alerts.filter((a) => a.daysRemaining < 0).length;
  const expiringCount = alerts.filter((a) => a.daysRemaining >= 0).length;

  return (
    <div
      className={`border p-4 rounded-sm font-mono text-slate-100 select-none shadow-xl ${
        expiredCount > 0
          ? "bg-red-950/20 border-red-500/40"
          : expiringCount > 0
          ? "bg-amber-950/20 border-amber-500/40"
          : "bg-[var(--color-brand-card)] border-[var(--color-brand-border)]"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className={`w-9 h-9 rounded-sm flex items-center justify-center border ${
              expiredCount > 0
                ? "bg-red-500/15 border-red-500/40 text-red-400"
                : expiringCount > 0
                ? "bg-amber-500/15 border-amber-500/40 text-amber-400"
                : "bg-emerald-500/15 border-emerald-500/40 text-emerald-400"
            }`}
          >
            {alerts.length > 0 ? (
              <ShieldAlert className="w-4 h-4" />
            ) : (
              <Award className="w-4 h-4" />
            )}
          </div>
          <div>
            <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
              Operator License &amp; Cert Expiration Radar (30-Day Window)
            </div>
            <div className="text-xs sm:text-sm font-black uppercase text-slate-100 mt-0.5 flex flex-wrap items-center gap-2">
              {loading ? (
                <span className="text-slate-400 text-xs">Scanning Operator Cards...</span>
              ) : alerts.length === 0 ? (
                <span className="text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  All Active Operator Licenses &amp; Certs Current (&gt;30d)
                </span>
              ) : (
                <>
                  {expiredCount > 0 && (
                    <span className="text-red-400">
                      {expiredCount} EXPIRED
                    </span>
                  )}
                  {expiredCount > 0 && expiringCount > 0 && (
                    <span className="text-slate-500">•</span>
                  )}
                  {expiringCount > 0 && (
                    <span className="text-amber-300">
                      {expiringCount} EXPIRING ≤30 DAYS
                    </span>
                  )}
                </>
              )}
            </div>
          </div>
        </div>

        {onJumpToCertManager && alerts.length > 0 && (
          <button
            type="button"
            onClick={onJumpToCertManager}
            className="px-2.5 py-1 text-[10px] font-black uppercase bg-slate-900 border border-slate-700 hover:border-white text-slate-200 rounded-sm flex items-center gap-1 cursor-pointer"
          >
            <span>Update Certs</span>
            <ArrowDownRight className="w-3 h-3" />
          </button>
        )}
      </div>

      {!loading && alerts.length > 0 && (
        <div className="mt-3 pt-3 border-t border-slate-800 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 max-h-56 overflow-y-auto pr-1">
          {alerts.map((item) => {
            const isExpired = item.daysRemaining < 0;
            return (
              <div
                key={item.key}
                className={`p-2.5 rounded-sm border flex items-center justify-between gap-2 text-xs ${
                  isExpired
                    ? "bg-red-950/30 border-red-500/40"
                    : "bg-slate-950/70 border-amber-500/30"
                }`}
              >
                <div className="min-w-0">
                  <div className="font-black text-white uppercase truncate">
                    {item.employeeName}
                  </div>
                  <div className="text-[11px] font-bold text-cyan-300 truncate">
                    {item.certTitle}
                  </div>
                  <div className="text-[9px] text-slate-400 uppercase">
                    Exp: {item.expirationDate} • {item.location}
                  </div>
                </div>
                <span
                  className={`px-2 py-0.5 text-[9px] font-black uppercase rounded-xs border shrink-0 ${
                    isExpired
                      ? "bg-red-500/20 border-red-500/60 text-red-300"
                      : "bg-amber-500/20 border-amber-500/50 text-amber-300"
                  }`}
                >
                  {isExpired
                    ? `EXPIRED ${Math.abs(item.daysRemaining)}D`
                    : item.daysRemaining === 0
                    ? "EXPIRES TODAY"
                    : `${item.daysRemaining}D LEFT`}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

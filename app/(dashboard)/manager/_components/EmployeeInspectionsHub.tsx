"use client";

// app/(dashboard)/manager/_components/EmployeeInspectionsHub.tsx
import { useState, useEffect, useCallback } from "react";
import {
  Truck,
  ChevronsUp,
  Maximize2,
  ShieldAlert,
  UtilityPole,
  Wrench,
  AlertTriangle,
  CheckCircle2,
  Loader2,
} from "lucide-react";
import { evaluatePermitRecord, PermitEvalDocType } from "@/lib/db/permitEvaluation";
import { getSiteDateStr } from "@/lib/time/siteTime";

import ForkTruckAuditPanel from "./ForkTruckAuditPanel";
import ScissorLiftAuditPanel from "./ScissorLiftAuditPanel";
import BoomLiftAuditPanel from "./BoomLiftAuditPanel";
import FallProtectionAuditPanel from "./FallProtectionAuditPanel";
import LadderAuditPanel from "./LadderAuditPanel";
import OperatorCertRadarPanel from "./OperatorCertRadarPanel";
import ToolInspectionAuditPanel from "./ToolInspectionAuditPanel";

interface EmployeeInspectionsHubProps {
  supabase: any;
  selectedLocation: string;
  currentUserName?: string;
}

type InspectionSubTab =
  | "forklift"
  | "scissor_lift"
  | "boom_lift"
  | "fall_protection"
  | "ladders"
  | "tools";

interface FailedAgingItem {
  id: string;
  table: string;
  docType: PermitEvalDocType;
  subTab: InspectionSubTab;
  categoryLabel: string;
  employeeName: string;
  assetLabel: string;
  location: string;
  inspectionDate: string;
  daysOpen: number;
  failedSummary: string;
  rawComments: string;
}

function calcDaysOpen(inspectionDate: string, location?: string): number {
  const todayStr = getSiteDateStr(location || undefined);
  const [ty, tm, td] = todayStr.split("-").map(Number);
  const [iy, im, id] = (inspectionDate || "").split("-").map(Number);
  if (!ty || !iy) return 0;
  const todayMs = Date.UTC(ty, tm - 1, td);
  const inspMs = Date.UTC(iy, im - 1, id);
  return Math.max(0, Math.round((todayMs - inspMs) / (1000 * 60 * 60 * 24)));
}

export default function EmployeeInspectionsHub({
  supabase,
  selectedLocation,
  currentUserName = "Safety Manager",
}: EmployeeInspectionsHubProps) {
  const [subTab, setSubTab] = useState<InspectionSubTab>("forklift");
  const [agingQueue, setAgingQueue] = useState<FailedAgingItem[]>([]);
  const [loadingQueue, setLoadingQueue] = useState(true);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>({});

  const tabs = [
    { id: "forklift", label: "Forklift / PIT", icon: Truck },
    { id: "scissor_lift", label: "Scissor Lift", icon: ChevronsUp },
    { id: "boom_lift", label: "Boom Lift", icon: Maximize2 },
    { id: "fall_protection", label: "Fall Protection", icon: ShieldAlert },
    { id: "ladders", label: "Ladders", icon: UtilityPole },
    { id: "tools", label: "Hand & Power Tools", icon: Wrench },
  ] as const;

  const loadFailedAgingQueue = useCallback(async () => {
    setLoadingQueue(true);
    try {
      const applyLoc = (q: any) =>
        selectedLocation && selectedLocation !== "ALL"
          ? q.ilike("location", `%${selectedLocation.trim()}%`)
          : q;

      const [flRes, slRes, blRes, fpRes, ldRes, tlRes] = await Promise.all([
        applyLoc(supabase.from("daily_fork_truck_inspections").select("*").order("inspection_date", { ascending: false }).limit(80)),
        applyLoc(supabase.from("daily_scissor_lift_inspections").select("*").order("inspection_date", { ascending: false }).limit(80)),
        applyLoc(supabase.from("daily_boom_lift_inspections").select("*").order("inspection_date", { ascending: false }).limit(80)),
        applyLoc(supabase.from("daily_fall_protection_inspections").select("*").order("inspection_date", { ascending: false }).limit(80)),
        applyLoc(supabase.from("daily_ladder_inspections").select("*").order("inspection_date", { ascending: false }).limit(80)),
        applyLoc(supabase.from("daily_tool_inspections").select("*").order("inspection_date", { ascending: false }).limit(80)),
      ]);

      const collected: FailedAgingItem[] = [];

      const scanRows = (
        rows: any[] | null,
        table: string,
        docType: PermitEvalDocType,
        targetTab: InspectionSubTab,
        categoryLabel: string,
        getName: (r: any) => string,
        getAsset: (r: any) => string
      ) => {
        (rows || []).forEach((r) => {
          const comments = String(r.comments || "");
          if (comments.includes("[RESOLVED")) return;

          const evalRes = evaluatePermitRecord(docType, r);
          if (!evalRes.passed) {
            collected.push({
              id: r.id,
              table,
              docType,
              subTab: targetTab,
              categoryLabel,
              employeeName: getName(r) || "Employee",
              assetLabel: getAsset(r) || "",
              location: r.location || "",
              inspectionDate: r.inspection_date || "",
              daysOpen: calcDaysOpen(r.inspection_date, r.location),
              failedSummary: evalRes.failedItems.join("; "),
              rawComments: comments,
            });
          }
        });
      };

      scanRows(
        flRes.data,
        "daily_fork_truck_inspections",
        "forklifts",
        "forklift",
        "Forklift / PIT",
        (r) => r.operator_name,
        (r) => (r.lift_number ? `Unit #${r.lift_number}` : "")
      );
      scanRows(
        slRes.data,
        "daily_scissor_lift_inspections",
        "scissor_lifts",
        "scissor_lift",
        "Scissor Lift",
        (r) => r.operator_name,
        (r) => [r.model, r.serial_number].filter(Boolean).join(" / ")
      );
      scanRows(
        blRes.data,
        "daily_boom_lift_inspections",
        "boom_lifts",
        "boom_lift",
        "Boom Lift",
        (r) => r.operator_name,
        (r) => [r.model, r.serial_number].filter(Boolean).join(" / ")
      );
      scanRows(
        fpRes.data,
        "daily_fall_protection_inspections",
        "fall_protection",
        "fall_protection",
        "Fall Protection",
        (r) => r.employee_name,
        (r) => (r.equipment_number ? `Gear #${r.equipment_number}` : "")
      );
      scanRows(
        ldRes.data,
        "daily_ladder_inspections",
        "ladders",
        "ladders",
        "Ladder",
        (r) => r.employee_name,
        (r) => (r.ladder_id_number ? `Ladder #${r.ladder_id_number}` : "")
      );
      scanRows(
        tlRes.data,
        "daily_tool_inspections",
        "tool_checks",
        "tools",
        "Hand & Power Tools",
        (r) => r.employee_name,
        (r) => (r.tape_color_verified ? `Tape: ${r.tape_color_verified}` : "")
      );

      collected.sort((a, b) => b.daysOpen - a.daysOpen);
      setAgingQueue(collected);
    } catch (err) {
      console.error("Error loading failed inspection aging queue:", err);
    } finally {
      setLoadingQueue(false);
    }
  }, [supabase, selectedLocation]);

  useEffect(() => {
    loadFailedAgingQueue();
  }, [loadFailedAgingQueue]);

  const handleMarkCorrected = async (item: FailedAgingItem) => {
    setResolvingId(item.id);
    try {
      const todayStr = getSiteDateStr(item.location || selectedLocation);
      const noteText = (resolutionNotes[item.id] || "Corrected & verified safe").trim();
      const stamp = `[RESOLVED ${todayStr} by ${currentUserName}: ${noteText}]`;
      const updatedComments = item.rawComments ? `${item.rawComments} | ${stamp}` : stamp;

      const { error } = await supabase
        .from(item.table)
        .update({ comments: updatedComments })
        .eq("id", item.id);

      if (error) {
        alert(`Failed to sign off item: ${error.message}`);
      } else {
        await loadFailedAgingQueue();
      }
    } finally {
      setResolvingId(null);
    }
  };

  const getAgeBadge = (days: number) => {
    if (days >= 4) {
      return {
        label: `OVERDUE ${days}D`,
        cls: "bg-red-500/20 border-red-500/60 text-red-300 animate-pulse",
      };
    }
    if (days >= 2) {
      return {
        label: `OPEN ${days}D`,
        cls: "bg-orange-500/20 border-orange-500/60 text-orange-300",
      };
    }
    return {
      label: days === 0 ? "OPEN TODAY" : "OPEN 1D",
      cls: "bg-amber-500/20 border-amber-500/60 text-amber-300",
    };
  };

  return (
    <div className="space-y-4 font-mono text-slate-100 select-none">
      {/* NEEDS RESOLUTION — FAILED ITEM AGING QUEUE (EMPLOYEE INSPECTIONS ONLY) */}
      {!loadingQueue && agingQueue.length > 0 && (
        <div className="border border-red-500/50 bg-red-950/20 p-4 rounded-sm shadow-xl space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-red-500/30 pb-2.5">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
              <div>
                <h3 className="text-xs sm:text-sm font-black uppercase tracking-widest text-red-300">
                  Needs Resolution — Failed Inspection Items ({agingQueue.length})
                </h3>
                <p className="text-[10px] text-slate-300 uppercase font-bold">
                  Unresolved equipment &amp; pre-use inspection deficiencies awaiting manager corrective sign-off
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
            {agingQueue.map((item) => {
              const badge = getAgeBadge(item.daysOpen);
              return (
                <div
                  key={`${item.table}-${item.id}`}
                  className="bg-slate-950/80 border border-red-500/30 p-3 rounded-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`px-2 py-0.5 text-[9px] font-black uppercase border rounded-xs ${badge.cls}`}>
                        {badge.label}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSubTab(item.subTab)}
                        className="px-2 py-0.5 text-[9px] font-black uppercase bg-slate-800 hover:bg-[var(--color-brand-blue)] text-cyan-300 hover:text-white rounded-xs cursor-pointer transition-colors"
                      >
                        {item.categoryLabel} {item.assetLabel ? `(${item.assetLabel})` : ""} ↗
                      </button>
                      <span className="font-black text-white uppercase">{item.employeeName}</span>
                      <span className="text-[10px] text-slate-400">
                        • {item.inspectionDate} ({item.location})
                      </span>
                    </div>
                    <div className="text-red-300 font-bold text-[11px]">
                      Failed: {item.failedSummary}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <input
                      type="text"
                      value={resolutionNotes[item.id] || ""}
                      onChange={(e) =>
                        setResolutionNotes((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      placeholder="Corrective action note..."
                      className="px-2.5 py-1.5 bg-[var(--color-brand-bg)] border border-[var(--color-brand-border)] focus:border-emerald-500 text-white text-xs rounded-sm outline-none w-48"
                    />
                    <button
                      type="button"
                      disabled={resolvingId === item.id}
                      onClick={() => handleMarkCorrected(item)}
                      className="px-3 py-1.5 text-[10px] font-black uppercase bg-emerald-600 hover:bg-emerald-500 text-white rounded-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {resolvingId === item.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      <span>Mark Corrected</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <OperatorCertRadarPanel
        supabase={supabase}
        selectedLocation={selectedLocation}
      />

      {/* SUB-NAVIGATION BAR WITH VECTOR ICONS */}
      <div className="flex items-center gap-2 border-b border-[var(--color-brand-border)] pb-2 overflow-x-auto no-scrollbar">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id as any)}
              className={`flex items-center gap-2 px-3.5 py-2 text-xs font-black uppercase tracking-wider rounded-sm transition-all cursor-pointer whitespace-nowrap ${
                isActive
                  ? "bg-[var(--color-brand-blue)] text-white shadow-md"
                  : "bg-[var(--color-brand-card)] border border-[var(--color-brand-border)] text-slate-400 hover:text-white"
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${isActive ? "text-white" : "text-slate-400"}`} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {subTab === "forklift" && (
        <ForkTruckAuditPanel
          supabase={supabase}
          selectedLocation={selectedLocation}
        />
      )}

      {subTab === "scissor_lift" && (
        <ScissorLiftAuditPanel
          supabase={supabase}
          selectedLocation={selectedLocation}
        />
      )}

      {subTab === "boom_lift" && (
        <BoomLiftAuditPanel
          supabase={supabase}
          selectedLocation={selectedLocation}
        />
      )}

      {subTab === "fall_protection" && (
        <FallProtectionAuditPanel
          supabase={supabase}
          selectedLocation={selectedLocation}
        />
      )}

      {subTab === "ladders" && (
        <LadderAuditPanel
          supabase={supabase}
          selectedLocation={selectedLocation}
        />
      )}

      {subTab === "tools" && (
        <ToolInspectionAuditPanel
          supabase={supabase}
          selectedLocation={selectedLocation}
        />
      )}
    </div>
  );
}

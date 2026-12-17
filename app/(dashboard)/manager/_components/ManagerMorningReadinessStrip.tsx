"use client";

import { useState, useEffect, useCallback } from "react";
import { SupabaseClient } from "@supabase/supabase-js";
import { getSiteDateStr } from "@/lib/time/siteTime";
import {
  fetchSubcontractorTrainingLedger,
  evaluateDateWindow,
} from "@/lib/db/subcontractorTrainingOperations";
import { Flame, ChevronDown, ChevronUp, Users, ArrowRight } from "lucide-react";

interface ManagerMorningReadinessStripProps {
  supabase: SupabaseClient;
  selectedLocation: string;
  onNavigateTab: (tabId: string, anchorId?: string) => void;
}

interface HighHazardJhaItem {
  id: string;
  title: string;
  location: string;
  supervisor: string;
  matchedHazards: string[];
}

interface SubGateIssue {
  company: string;
  location: string;
  reason: string;
  severity: "OVERDUE" | "UNREGISTERED";
}

function classifyHighHazards(jha: any): string[] {
  const found = new Set<string>();
  const permits = Array.isArray(jha.permits_required) ? jha.permits_required : [];
  const equip = Array.isArray(jha.equipment_used) ? jha.equipment_used : [];
  const certs = Array.isArray(jha.certifications_required) ? jha.certifications_required : [];
  const blob = [jha.title || "", ...permits, ...equip, ...certs].join(" ").toLowerCase();

  if (blob.includes("loto") || blob.includes("lockout") || blob.includes("tagout") || blob.includes("isolation")) {
    found.add("LOTO");
  }
  if (blob.includes("hot work") || blob.includes("welder") || blob.includes("torch") || blob.includes("plasma") || blob.includes("grinder")) {
    found.add("Hot Work");
  }
  if (blob.includes("confined space")) {
    found.add("Confined Space");
  }
  if (
    blob.includes("elevated") ||
    blob.includes("scissor lift") ||
    blob.includes("boom lift") ||
    blob.includes("fall protection") ||
    blob.includes("working at height") ||
    blob.includes("aerial")
  ) {
    found.add("Elevated Work");
  }
  return Array.from(found);
}

export default function ManagerMorningReadinessStrip({
  supabase,
  selectedLocation,
  onNavigateTab,
}: ManagerMorningReadinessStripProps) {
  const [loading, setLoading] = useState(true);
  const [subIssues, setSubIssues] = useState<SubGateIssue[]>([]);
  const [highHazardJhas, setHighHazardJhas] = useState<HighHazardJhaItem[]>([]);
  const [expandedPanel, setExpandedPanel] = useState<"SUBS" | "HAZARDS" | null>(null);

  const loadReadiness = useCallback(async () => {
    setLoading(true);
    try {
      const todayStr = getSiteDateStr(selectedLocation !== "ALL" ? selectedLocation : undefined);
      const locFilter = selectedLocation && selectedLocation !== "ALL" ? selectedLocation.trim() : null;

      // 1. Subcontractor Training Ledger (Host 12m & IMC 6m clocks + approved worker names)
      const ledger = await fetchSubcontractorTrainingLedger(supabase, {
        location: locFilter,
      });

      const issues: SubGateIssue[] = [];
      const approvedNames = new Set<string>();

      ledger.trainings.forEach((t) => {
        const expEval = evaluateDateWindow(t.expiration_date, t.location);
        if (expEval.status !== "OVERDUE" && t.worker_name) {
          approvedNames.add(t.worker_name.trim().toLowerCase());
        }
      });

      ledger.companies.forEach((comp) => {
        if (!comp.isActive) return;
        const compReviews = ledger.reviews.filter((r) => r.subcontractor_profile_id === comp.id);
        const latestHost = compReviews.find((r) => r.review_type === "HOST_ANNUAL");
        const latestImc = compReviews.find((r) => r.review_type === "IMC_SEMI_ANNUAL");

        const hostEval = evaluateDateWindow(latestHost?.next_due_date, comp.location);
        const imcEval = evaluateDateWindow(latestImc?.next_due_date, comp.location);

        if (hostEval.status === "OVERDUE") {
          issues.push({
            company: comp.companyName,
            location: comp.location,
            reason: `Host 12-Month Review Overdue (${Math.abs(hostEval.daysRemaining || 0)}d)`,
            severity: "OVERDUE",
          });
        }
        if (imcEval.status === "OVERDUE") {
          issues.push({
            company: comp.companyName,
            location: comp.location,
            reason: `IMC 6-Month Audit Overdue (${Math.abs(imcEval.daysRemaining || 0)}d)`,
            severity: "OVERDUE",
          });
        }
      });

      // 2. Active JHAs today + Morning Subcontractor Roster Cross-Check
      let jhaQuery = supabase
        .from("daily_jhas")
        .select("*")
        .in("status", ["ACTIVE", "PENDING"]);

      if (locFilter) {
        jhaQuery = jhaQuery.ilike("location", `%${locFilter}%`);
      }

      const [jhasRes, acksRes, meetingsRes, profilesRes] = await Promise.all([
        jhaQuery,
        supabase
          .from("jha_acknowledgments")
          .select("*")
          .gte("signed_at", `${todayStr}T00:00:00`),
        supabase
          .from("briefing_completions")
          .select("*")
          .gte("completed_at", `${todayStr}T00:00:00`),
        supabase
          .from("profiles")
          .select("id, first_name, last_name, nickname, role"),
      ]);

      const activeJhas = (jhasRes.data || []).filter((jha: any) => {
        if (jha.status === "ACTIVE") return true;
        if (jha.status === "PENDING" && !jha.is_manual_activation && jha.activation_date && jha.activation_date <= todayStr) {
          return true;
        }
        return false;
      });

      // High-Hazard Permits Active Today
      const hhList: HighHazardJhaItem[] = [];
      activeJhas.forEach((jha: any) => {
        const matched = classifyHighHazards(jha);
        if (matched.length > 0) {
          hhList.push({
            id: jha.id,
            title: jha.title || "Active JHA",
            location: jha.location || "",
            supervisor: jha.supervisor || "Unassigned",
            matchedHazards: matched,
          });
        }
      });
      setHighHazardJhas(hhList);

      // Build internal employee user_id + name sets so internal staff/managers never trigger false sub holds
      const internalNames = new Set<string>();
      const internalUserIds = new Set<string>();
      const subProfileIds = new Set<string>();

      (profilesRes.data || []).forEach((p: any) => {
        if ((p.role || "").toLowerCase() === "subcontractor") {
          if (p.id) subProfileIds.add(p.id);
        } else {
          if (p.id) internalUserIds.add(p.id);
          const full = `${p.first_name || ""} ${p.last_name || ""}`.trim().toLowerCase();
          const nick = `${p.nickname || ""} ${p.last_name || ""}`.trim().toLowerCase();
          if (full) internalNames.add(full);
          if (nick) internalNames.add(nick);
        }
      });

      // Only check subcontractor JHA acknowledgments & subcontractor meeting attendees against approved ledger
      const seenUnreg = new Set<string>();
      (acksRes.data || []).forEach((ack: any) => {
        if (locFilter && ack.location && !ack.location.toLowerCase().includes(locFilter.toLowerCase())) {
          return;
        }
        if (ack.user_id && internalUserIds.has(ack.user_id)) return;
        const rawName = (ack.employee_name || "").trim();
        const baseName = rawName.replace(/\s*\([^)]*\)\s*$/, "").trim();
        const lower = baseName.toLowerCase();
        if (!lower || internalNames.has(lower)) return;

        const isSubAck = Boolean(ack.user_id && subProfileIds.has(ack.user_id)) || Boolean(ack.is_subcontractor);
        if (isSubAck && !approvedNames.has(lower) && !approvedNames.has(rawName.toLowerCase()) && !seenUnreg.has(lower)) {
          seenUnreg.add(lower);
          issues.push({
            company: "Morning JHA Sign-In",
            location: ack.location || selectedLocation,
            reason: `Unregistered Subcontractor on JHA: ${rawName}`,
            severity: "UNREGISTERED",
          });
        }
      });

      (meetingsRes.data || []).forEach((m: any) => {
        if (!m.is_subcontractor && !(m.user_id && subProfileIds.has(m.user_id))) return;
        if (locFilter && m.location && !m.location.toLowerCase().includes(locFilter.toLowerCase())) {
          return;
        }
        const attendees = Array.isArray(m.attendee_names) ? m.attendee_names : [];
        attendees.forEach((att: string) => {
          const clean = (att || "").trim();
          const baseClean = clean.replace(/\s*\([^)]*\)\s*$/, "").trim();
          const lower = baseClean.toLowerCase();
          if (clean && !internalNames.has(lower) && !approvedNames.has(lower) && !approvedNames.has(clean.toLowerCase()) && !seenUnreg.has(lower)) {
            seenUnreg.add(lower);
            issues.push({
              company: m.company_name || "Subcontractor Crew",
              location: m.location || selectedLocation,
              reason: `Unregistered Meeting Attendee: ${clean}`,
              severity: "UNREGISTERED",
            });
          }
        });
      });

      setSubIssues(issues);
    } catch (err) {
      console.error("Failed loading morning readiness strip:", err);
    } finally {
      setLoading(false);
    }
  }, [supabase, selectedLocation]);

  useEffect(() => {
    loadReadiness();
  }, [loadReadiness]);

  return (
    <div className="mb-4 sm:mb-5 font-mono select-none">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {/* CARD 1: SUBCONTRACTOR GATE STATUS */}
        <div
          onClick={() => setExpandedPanel(expandedPanel === "SUBS" ? null : "SUBS")}
          className={`border p-3.5 rounded-sm transition-all cursor-pointer ${
            subIssues.length > 0
              ? "bg-red-950/20 border-red-500/40 hover:border-red-400"
              : "bg-[var(--color-brand-card)] border-[var(--color-brand-border)] hover:border-emerald-500/50"
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className={`w-9 h-9 rounded-sm flex items-center justify-center border ${
                  subIssues.length > 0
                    ? "bg-red-500/15 border-red-500/40 text-red-400"
                    : "bg-emerald-500/15 border-emerald-500/40 text-emerald-400"
                }`}
              >
                <Users className="w-4 h-4" />
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                  Subcontractor Gate Status
                </div>
                <div className="text-sm sm:text-base font-black uppercase text-slate-100 mt-0.5 flex items-center gap-2">
                  {loading ? (
                    <span className="text-xs text-slate-400">Checking Gate Clocks...</span>
                  ) : subIssues.length === 0 ? (
                    <span className="text-emerald-400">ALL CLEAR (0 GATE HOLDS)</span>
                  ) : (
                    <span className="text-red-400">
                      {subIssues.length} GATE {subIssues.length === 1 ? "HOLD" : "HOLDS"} FLAGGED
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onNavigateTab("users", "subcontractor-training-section");
                }}
                className="px-2.5 py-1 text-[10px] font-black uppercase bg-slate-900 border border-slate-700 hover:border-white text-slate-200 rounded-sm flex items-center gap-1 cursor-pointer"
              >
                <span>Manage</span>
                <ArrowRight className="w-3 h-3" />
              </button>
              {subIssues.length > 0 &&
                (expandedPanel === "SUBS" ? (
                  <ChevronUp className="w-4 h-4 text-slate-400" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-400" />
                ))}
            </div>
          </div>

          {expandedPanel === "SUBS" && subIssues.length > 0 && (
            <div className="mt-3 pt-2.5 border-t border-red-500/30 space-y-1.5 text-xs">
              {subIssues.map((iss, idx) => (
                <div
                  key={idx}
                  className="flex flex-wrap items-center justify-between gap-2 bg-slate-950/70 px-2.5 py-1.5 rounded-sm border border-red-500/20"
                >
                  <div>
                    <span className="font-black text-white uppercase">{iss.company}</span>
                    <span className="text-slate-400 text-[10px] ml-2">({iss.location})</span>
                    <div className="text-red-300 text-[11px] font-bold">{iss.reason}</div>
                  </div>
                  <span className="px-2 py-0.5 text-[9px] font-black uppercase bg-red-500/20 border border-red-500/40 text-red-300 rounded-xs">
                    {iss.severity}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* CARD 2: HIGH-HAZARD PERMITS ACTIVE TODAY */}
        <div
          onClick={() => setExpandedPanel(expandedPanel === "HAZARDS" ? null : "HAZARDS")}
          className={`border p-3.5 rounded-sm transition-all cursor-pointer ${
            highHazardJhas.length > 0
              ? "bg-amber-950/15 border-amber-500/40 hover:border-amber-400"
              : "bg-[var(--color-brand-card)] border-[var(--color-brand-border)] hover:border-slate-500"
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className={`w-9 h-9 rounded-sm flex items-center justify-center border ${
                  highHazardJhas.length > 0
                    ? "bg-amber-500/15 border-amber-500/40 text-amber-400"
                    : "bg-slate-800 border-slate-700 text-slate-400"
                }`}
              >
                <Flame className="w-4 h-4" />
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                  High-Hazard Permits Active Today
                </div>
                <div className="text-sm sm:text-base font-black uppercase text-slate-100 mt-0.5 flex items-center gap-2">
                  {loading ? (
                    <span className="text-xs text-slate-400">Scanning Active JHAs...</span>
                  ) : highHazardJhas.length === 0 ? (
                    <span className="text-slate-300">0 HIGH-HAZARD JHAs ACTIVE</span>
                  ) : (
                    <span className="text-amber-300">
                      {highHazardJhas.length} ACTIVE {highHazardJhas.length === 1 ? "PERMIT / JHA" : "PERMITS / JHAs"}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onNavigateTab("jha");
                }}
                className="px-2.5 py-1 text-[10px] font-black uppercase bg-slate-900 border border-slate-700 hover:border-white text-slate-200 rounded-sm flex items-center gap-1 cursor-pointer"
              >
                <span>JHAs</span>
                <ArrowRight className="w-3 h-3" />
              </button>
              {highHazardJhas.length > 0 &&
                (expandedPanel === "HAZARDS" ? (
                  <ChevronUp className="w-4 h-4 text-slate-400" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-400" />
                ))}
            </div>
          </div>

          {expandedPanel === "HAZARDS" && highHazardJhas.length > 0 && (
            <div className="mt-3 pt-2.5 border-t border-amber-500/30 space-y-1.5 text-xs">
              {highHazardJhas.map((jha) => (
                <div
                  key={jha.id}
                  className="flex flex-wrap items-center justify-between gap-2 bg-slate-950/70 px-2.5 py-1.5 rounded-sm border border-amber-500/20"
                >
                  <div>
                    <div className="font-black text-white uppercase">{jha.title}</div>
                    <div className="text-[10px] text-slate-400">
                      {jha.location} • Lead: <span className="text-slate-200">{jha.supervisor}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {jha.matchedHazards.map((h) => (
                      <span
                        key={h}
                        className="px-2 py-0.5 text-[9px] font-black uppercase bg-amber-500/20 border border-amber-500/40 text-amber-300 rounded-xs"
                      >
                        {h}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

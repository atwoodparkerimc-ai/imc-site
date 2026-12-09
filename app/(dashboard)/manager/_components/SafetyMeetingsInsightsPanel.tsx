"use client";

import { useMemo } from "react";
import { SAFETY_BRIEFINGS, SafetyBriefing } from "@/lib/data/safetyBriefings";
import { AlertTriangle, Clock, Flame, Sparkles } from "lucide-react";

interface UserSubset {
  id: string;
  first_name?: string | null;
  last_name?: string | null;
  nickname?: string | null;
  role?: string | null;
  location?: string | null;
  is_active?: boolean;
}

interface SafetyMeetingsInsightsPanelProps {
  allUsers: UserSubset[];
  briefingCompletions: any[];
  safeActs: any[];
  selectedLocation: string;
}

function getLocalHourAndMinute(isoStr: string, location?: string): { dateStr: string; hour: number; minute: number } {
  const dt = new Date(isoStr);
  if (isNaN(dt.getTime())) return { dateStr: "", hour: 0, minute: 0 };
  const isEastern = (location || "").toLowerCase().includes("gaffney");
  const tz = isEastern ? "America/New_York" : "America/Denver";

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(dt);

  const getPart = (type: string) => parts.find((p) => p.type === type)?.value || "00";
  const dateStr = `${getPart("year")}-${getPart("month")}-${getPart("day")}`;
  const hour = Number(getPart("hour")) % 24;
  const minute = Number(getPart("minute"));
  return { dateStr, hour, minute };
}

function formatName(u: UserSubset): string {
  const first = u.nickname?.trim() || u.first_name?.trim() || "Employee";
  const last = u.last_name?.trim() || "";
  return last ? `${first} ${last}` : first;
}

const HAZARD_TOPIC_RULES: Array<{
  label: string;
  keywords: string[];
  briefingIds: string[];
}> = [
  {
    label: "Grinder, Eye & Face Protection",
    keywords: ["grinder", "wheel", "guard", "face shield", "eye", "glasses", "spark", "cutting"],
    briefingIds: ["briefing-001", "tbt-ppe"],
  },
  {
    label: "Ladders, Scissor/Boom Lifts & Fall Protection",
    keywords: ["ladder", "harness", "lanyard", "fall", "scissor", "boom", "lift", "elevation", "height"],
    briefingIds: ["tbt-ladder", "tbt-fall"],
  },
  {
    label: "Lockout/Tagout & Electrical Isolation",
    keywords: ["loto", "lockout", "tagout", "electrical", "panel", "breaker", "arc", "cord", "voltage"],
    briefingIds: ["tbt-loto", "tbt-electrical"],
  },
  {
    label: "Rigging, Hoisting & Material Handling",
    keywords: ["rigging", "strap", "chain fall", "hoist", "crane", "pinch", "forklift", "load", "lift"],
    briefingIds: ["tbt-rigging", "tbt-forklift"],
  },
  {
    label: "Housekeeping, Slips, Trips & Barricades",
    keywords: ["housekeeping", "trip", "slip", "cord", "hose", "barricade", "clutter", "walkway", "spill"],
    briefingIds: ["tbt-housekeeping"],
  },
  {
    label: "Hot Work, Welding & Fire Prevention",
    keywords: ["weld", "torch", "hot work", "fire", "extinguisher", "burn", "slag", "plasma"],
    briefingIds: ["tbt-hotwork"],
  },
  {
    label: "Hand Safety, Gloves & PPE Compliance",
    keywords: ["glove", "hand", "cut", "ppe", "hearing", "earplug", "vest", "hard hat"],
    briefingIds: ["tbt-hand", "tbt-ppe"],
  },
];

export default function SafetyMeetingsInsightsPanel({
  allUsers = [],
  briefingCompletions = [],
  safeActs = [],
  selectedLocation,
}: SafetyMeetingsInsightsPanelProps) {
  const activeCrew = useMemo(() => {
    return allUsers.filter(
      (u) =>
        u.is_active !== false &&
        u.role !== "subcontractor" &&
        u.role !== "client"
    );
  }, [allUsers]);

  // 1. Consecutive Misses & After-the-Fact Sign-Offs
  const { consecutiveMisses, lateSignOffs } = useMemo(() => {
    // Identify the most recent 6 active briefing dates at this site
    const byDate = new Map<string, Set<string>>();
    const lateList: Array<{
      id: string;
      employeeName: string;
      dateStr: string;
      timeLabel: string;
      title: string;
      flagReason: string;
    }> = [];

    const userMap = new Map<string, UserSubset>();
    activeCrew.forEach((u) => userMap.set(u.id, u));

    // Track same-minute bulk clusters
    const minuteCounts = new Map<string, number>();
    briefingCompletions.forEach((c) => {
      if (!c.completed_at) return;
      const local = getLocalHourAndMinute(c.completed_at, c.location || selectedLocation);
      if (!local.dateStr) return;
      const minKey = `${local.dateStr}_${local.hour}:${String(local.minute).padStart(2, "0")}`;
      minuteCounts.set(minKey, (minuteCounts.get(minKey) || 0) + 1);
    });

    briefingCompletions.forEach((c) => {
      if (!c.completed_at) return;
      const local = getLocalHourAndMinute(c.completed_at, c.location || selectedLocation);
      if (!local.dateStr) return;

      if (!byDate.has(local.dateStr)) {
        byDate.set(local.dateStr, new Set<string>());
      }
      if (c.user_id) {
        byDate.get(local.dateStr)!.add(c.user_id);
      }

      const emp = userMap.get(c.user_id);
      if (!emp) return;

      const minKey = `${local.dateStr}_${local.hour}:${String(local.minute).padStart(2, "0")}`;
      const isBulk = (minuteCounts.get(minKey) || 0) >= 4;
      const isAfterCutoff = local.hour > 7 || (local.hour === 7 && local.minute > 30);

      if (isAfterCutoff || isBulk) {
        const hh = local.hour % 12 || 12;
        const ampm = local.hour >= 12 ? "PM" : "AM";
        const mm = String(local.minute).padStart(2, "0");
        lateList.push({
          id: c.id || `${c.user_id}-${c.completed_at}`,
          employeeName: formatName(emp),
          dateStr: local.dateStr,
          timeLabel: `${hh}:${mm} ${ampm}`,
          title: c.briefing_title || c.briefing_id || "Safety Briefing",
          flagReason: isBulk ? "Bulk Batch Sign-Off" : "Post-07:30 AM Sign-Off",
        });
      }
    });

    // Only consider dates where at least 2 crew members completed a briefing (real shift days)
    const activeShiftDates = Array.from(byDate.entries())
      .filter(([, users]) => users.size >= 2)
      .map(([d]) => d)
      .sort((a, b) => b.localeCompare(a))
      .slice(0, 6);

    const misses: Array<{ userId: string; name: string; streak: number; lastMissedDate: string }> = [];

    if (activeShiftDates.length >= 2) {
      activeCrew.forEach((emp) => {
        let streak = 0;
        for (const d of activeShiftDates) {
          const attendees = byDate.get(d);
          if (attendees && !attendees.has(emp.id)) {
            streak++;
          } else {
            break;
          }
        }
        if (streak >= 2) {
          misses.push({
            userId: emp.id,
            name: formatName(emp),
            streak,
            lastMissedDate: activeShiftDates[0],
          });
        }
      });
    }

    misses.sort((a, b) => b.streak - a.streak);
    lateList.sort((a, b) => b.dateStr.localeCompare(a.dateStr));

    return {
      consecutiveMisses: misses,
      lateSignOffs: lateList.slice(0, 8),
    };
  }, [activeCrew, briefingCompletions, selectedLocation]);

  // 2. Hazard-to-Topic Match from recent Safe Acts
  const recommendedTopics = useMemo(() => {
    const cutoffMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const recentActs = safeActs.filter((a) => {
      if (!a.created_at) return true;
      return new Date(a.created_at).getTime() >= cutoffMs;
    });

    const scored = HAZARD_TOPIC_RULES.map((rule) => {
      let hits = 0;
      recentActs.forEach((act) => {
        const text = `${act.category || ""} ${act.description || ""} ${act.action_taken || ""}`.toLowerCase();
        if (rule.keywords.some((kw) => text.includes(kw))) {
          hits++;
        }
      });

      const matchedBriefing: SafetyBriefing | undefined =
        SAFETY_BRIEFINGS.find((b) => rule.briefingIds.includes(b.id)) ||
        SAFETY_BRIEFINGS.find((b) =>
          rule.keywords.some((kw) => `${b.title} ${b.category}`.toLowerCase().includes(kw))
        ) ||
        SAFETY_BRIEFINGS[0];

      return {
        ...rule,
        hits,
        briefing: matchedBriefing,
      };
    })
      .filter((r) => r.hits > 0 && r.briefing)
      .sort((a, b) => b.hits - a.hits)
      .slice(0, 3);

    return scored;
  }, [safeActs]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 font-mono text-slate-100 select-none">
      {/* LEFT CARD: STREAK & LATE-SIGN-OFF TRACKER */}
      <div className="border p-4 sm:p-5 rounded-sm bg-[var(--color-brand-card)] border-[var(--color-brand-border)] space-y-4">
        <div className="flex items-center justify-between border-b border-[var(--color-brand-border)] pb-3">
          <div>
            <h3 className="text-xs sm:text-sm font-black uppercase tracking-widest text-slate-100 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              Streak &amp; Late-Sign-Off Tracker
            </h3>
            <p className="text-[10px] text-slate-400 uppercase font-bold mt-0.5">
              Consecutive Briefing Misses &amp; Post-07:30 AM Submissions
            </p>
          </div>
          <span className="px-2 py-0.5 text-[10px] font-black uppercase bg-slate-900 border border-slate-700 text-slate-300 rounded-xs">
            {selectedLocation === "ALL" ? "ALL SITES" : selectedLocation}
          </span>
        </div>

        {/* Consecutive Misses */}
        <div>
          <div className="text-[10px] font-black uppercase tracking-wider text-red-400 mb-2">
            Consecutive Misses (2+ Briefings in a Row)
          </div>
          {consecutiveMisses.length === 0 ? (
            <div className="p-2.5 text-[11px] text-emerald-400 bg-emerald-950/20 border border-emerald-500/30 rounded-sm font-bold">
              ✓ Zero employees with 2+ consecutive briefing misses.
            </div>
          ) : (
            <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
              {consecutiveMisses.map((m) => (
                <div
                  key={m.userId}
                  className="flex items-center justify-between bg-red-950/20 border border-red-500/30 px-3 py-1.5 rounded-sm text-xs"
                >
                  <span className="font-black text-white uppercase">{m.name}</span>
                  <span className="px-2 py-0.5 text-[10px] font-black uppercase bg-red-500/20 border border-red-500/50 text-red-300 rounded-xs">
                    MISSED {m.streak} STRAIGHT
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* After-the-Fact Sign-Offs */}
        <div>
          <div className="text-[10px] font-black uppercase tracking-wider text-amber-400 mb-2 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5" />
            After-the-Fact &amp; Bulk Sign-Offs
          </div>
          {lateSignOffs.length === 0 ? (
            <div className="p-2.5 text-[11px] text-slate-400 bg-slate-950/50 border border-[var(--color-brand-border)] rounded-sm">
              All recent briefing sign-offs completed before the 07:30 AM shift cutoff.
            </div>
          ) : (
            <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
              {lateSignOffs.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 bg-slate-950/60 border border-amber-500/25 px-3 py-1.5 rounded-sm text-xs"
                >
                  <div>
                    <span className="font-black text-white uppercase">{item.employeeName}</span>
                    <span className="text-slate-400 text-[10px] ml-2">
                      {item.dateStr} @ {item.timeLabel}
                    </span>
                  </div>
                  <span className="px-2 py-0.5 text-[9px] font-black uppercase bg-amber-500/15 border border-amber-500/40 text-amber-300 rounded-xs">
                    {item.flagReason}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* RIGHT CARD: HAZARD-TO-TOPIC MATCH */}
      <div className="border p-4 sm:p-5 rounded-sm bg-[var(--color-brand-card)] border-[var(--color-brand-border)] space-y-4">
        <div className="flex items-center justify-between border-b border-[var(--color-brand-border)] pb-3">
          <div>
            <h3 className="text-xs sm:text-sm font-black uppercase tracking-widest text-slate-100 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-cyan-400" />
              Hazard-to-Topic Match
            </h3>
            <p className="text-[10px] text-slate-400 uppercase font-bold mt-0.5">
              Recommended Safety Briefings Based on 30-Day Field Observations
            </p>
          </div>
          <Flame className="w-4 h-4 text-amber-400" />
        </div>

        {recommendedTopics.length === 0 ? (
          <div className="p-4 text-xs text-slate-400 bg-slate-950/50 border border-[var(--color-brand-border)] rounded-sm leading-relaxed">
            No concentrated hazard clusters detected in the past 30 days. Continue standard calendar rotation in <strong className="text-white">Site-Specific Briefing Control</strong> above.
          </div>
        ) : (
          <div className="space-y-2.5">
            {recommendedTopics.map((rec, idx) => (
              <div
                key={rec.label}
                className={`p-3 rounded-sm border ${
                  idx === 0
                    ? "bg-cyan-950/20 border-cyan-500/40"
                    : "bg-slate-950/50 border-[var(--color-brand-border)]"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-[10px] font-black uppercase tracking-wider text-cyan-300">
                    {idx === 0 ? "★ #1 Recommended Next Topic" : `#${idx + 1} Field Trend`} • {rec.label}
                  </span>
                  <span className="px-2 py-0.5 text-[9px] font-black uppercase bg-amber-500/20 border border-amber-500/40 text-amber-300 rounded-xs">
                    {rec.hits} {rec.hits === 1 ? "Observation" : "Observations"}
                  </span>
                </div>
                {rec.briefing && (
                  <div className="text-xs font-black text-white uppercase">
                    [{rec.briefing.id.toUpperCase()}] {rec.briefing.title}
                    <span className="block text-[10px] font-normal text-slate-400 mt-0.5">
                      Category: {rec.briefing.category} — Queue this in Site-Specific Briefing Control above.
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { SAFETY_BRIEFINGS } from "@/lib/data/safetyBriefings";
import {
  setSiteBriefingOverride,
  getScheduledSiteBriefings,
  deleteScheduledSiteBriefing,
  SiteBriefingSchedule,
} from "@/lib/db/operations";
import { getSiteDateStr } from "@/lib/time/siteTime";
import { createClient } from "@/utils/supabase/client";
import { CalendarCheck, CalendarPlus, Loader2, Trash2 } from "lucide-react";

interface ManagerBriefingSelectorProps {
  locations: string[];
}

function addDaysToDateStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  return new Date(Date.UTC(y, m - 1, d + days, 12, 0, 0)).toISOString().slice(0, 10);
}

function formatReadableDate(dateStr: string): string {
  if (!dateStr) return "";
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return dt.toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export default function ManagerBriefingSelector({ locations }: ManagerBriefingSelectorProps) {
  const [supabase] = useState(() => createClient());
  const [selectedId, setSelectedId] = useState(SAFETY_BRIEFINGS[0].id);
  const [selectedLoc, setSelectedLoc] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [schedules, setSchedules] = useState<SiteBriefingSchedule[]>([]);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const policies = SAFETY_BRIEFINGS.filter((b) => !b.id.startsWith("tbt-"));
  const toolboxTalks = SAFETY_BRIEFINGS.filter((b) => b.id.startsWith("tbt-"));

  useEffect(() => {
    if (locations && locations.length > 0 && !selectedLoc) {
      const initialLoc = locations[0];
      setSelectedLoc(initialLoc);
      setTargetDate(addDaysToDateStr(getSiteDateStr(initialLoc), 1));
    }
  }, [locations, selectedLoc]);

  const loadSchedules = useCallback(async () => {
    const rows = await getScheduledSiteBriefings(supabase, "ALL");
    // Filter to locations visible to this user
    const allowed = new Set(locations.map((l) => l.trim().toLowerCase()));
    setSchedules(rows.filter((r) => allowed.has(r.location_name.trim().toLowerCase())));
  }, [supabase, locations]);

  useEffect(() => {
    if (locations && locations.length > 0) {
      loadSchedules();
    }
  }, [loadSchedules, locations]);

  const siteToday = useMemo(() => getSiteDateStr(selectedLoc || undefined), [selectedLoc]);
  const siteTomorrow = useMemo(() => addDaysToDateStr(siteToday, 1), [siteToday]);

  const handleLocationChange = (newLoc: string) => {
    setSelectedLoc(newLoc);
    const newSiteToday = getSiteDateStr(newLoc);
    if (!targetDate || targetDate < newSiteToday) {
      setTargetDate(addDaysToDateStr(newSiteToday, 1));
    }
  };

  const handleSaveOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLoc || !targetDate) return;

    setIsSubmitting(true);
    setSavedBanner(null);

    try {
      const { data: { user } } = await supabase.auth.getUser();
      const chosen = SAFETY_BRIEFINGS.find((b) => b.id === selectedId);
      const title = chosen ? `${chosen.id.toUpperCase()} — ${chosen.title}` : selectedId.toUpperCase();

      const result = await setSiteBriefingOverride(
        supabase,
        selectedLoc,
        selectedId,
        targetDate,
        title,
        user?.id || null
      );

      if (result.success) {
        await loadSchedules();
        const isToday = targetDate === siteToday;
        setSavedBanner(
          isToday
            ? `Live now across all devices at ${selectedLoc} for today (${formatReadableDate(targetDate)}).`
            : `Scheduled for ${selectedLoc} — activates automatically at 12:00 AM on ${formatReadableDate(targetDate)}.`
        );
        setTimeout(() => setSavedBanner(null), 5000);
      } else {
        alert(`DATABASE REJECTION: ${result.error}`);
      }
    } catch (error: any) {
      alert(`CRITICAL FAULT: ${error.message}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRemoveSchedule = async (item: SiteBriefingSchedule) => {
    setDeletingId(item.id);
    const res = await deleteScheduledSiteBriefing(supabase, item);
    if (res.success) {
      await loadSchedules();
    } else {
      alert(`ERROR: ${res.error}`);
    }
    setDeletingId(null);
  };

  const isTargetingToday = targetDate === siteToday;

  return (
    <div className="bg-[var(--color-brand-card)] border border-[var(--color-brand-border)] p-4 sm:p-6 rounded-sm shadow-xl w-full font-mono text-slate-100 select-none space-y-6">
      <div>
        <div className="flex items-center gap-2 mb-2">
          <span className="w-2 h-2 rounded-none animate-pulse bg-[var(--color-brand-blue)] flex-shrink-0" />
          <h3 className="font-mono text-xs sm:text-base font-black text-slate-100 uppercase tracking-widest flex items-center gap-2">
            Site-Specific Briefing Control
          </h3>
        </div>

        <p className="text-slate-400 text-xs uppercase tracking-wider font-mono leading-relaxed">
          Assign a safety meeting for today or schedule upcoming days in advance. Overrides activate automatically at 12:00 AM local site time and revert to standard calendar rotation the next day.
        </p>
      </div>

      <form onSubmit={handleSaveOverride} className="space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          {/* Location */}
          <div className="md:col-span-4">
            <label className="block font-mono text-[10px] sm:text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-2">
              IMC Work Location
            </label>
            <select
              value={selectedLoc}
              onChange={(e) => handleLocationChange(e.target.value)}
              className="w-full min-h-[44px] bg-[var(--color-brand-bg)] border border-[var(--color-brand-border)] focus:border-[var(--color-brand-blue)] rounded-sm px-3 py-2.5 text-xs text-white font-mono uppercase tracking-wide focus:outline-none transition-all cursor-pointer touch-manipulation"
            >
              {locations.map((loc) => (
                <option key={loc} value={loc} className="bg-[var(--color-brand-card)] text-white">
                  {loc}
                </option>
              ))}
            </select>
          </div>

          {/* Target Date + Quick Presets */}
          <div className="md:col-span-4">
            <div className="flex items-center justify-between mb-2">
              <label className="font-mono text-[10px] sm:text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                Target Date
              </label>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setTargetDate(siteToday)}
                  className={`px-1.5 py-0.5 text-[9px] font-black uppercase rounded-sm border cursor-pointer transition-colors ${
                    targetDate === siteToday
                      ? "bg-[var(--color-brand-blue)] border-[var(--color-brand-blue)] text-white"
                      : "bg-[var(--color-brand-bg)] border-[var(--color-brand-border)] text-slate-400 hover:text-white"
                  }`}
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setTargetDate(siteTomorrow)}
                  className={`px-1.5 py-0.5 text-[9px] font-black uppercase rounded-sm border cursor-pointer transition-colors ${
                    targetDate === siteTomorrow
                      ? "bg-[var(--color-brand-blue)] border-[var(--color-brand-blue)] text-white"
                      : "bg-[var(--color-brand-bg)] border-[var(--color-brand-border)] text-slate-400 hover:text-white"
                  }`}
                >
                  Tomorrow
                </button>
              </div>
            </div>
            <input
              type="date"
              required
              min={siteToday}
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className="w-full min-h-[44px] bg-[var(--color-brand-bg)] border border-[var(--color-brand-border)] focus:border-[var(--color-brand-blue)] rounded-sm px-3 py-2 text-xs text-white font-mono font-bold focus:outline-none transition-all"
            />
          </div>

          {/* Safety Policy Module */}
          <div className="md:col-span-4">
            <label className="block font-mono text-[10px] sm:text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-2">
              Safety Policy Module
            </label>
            <select
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
              className="w-full min-h-[44px] bg-[var(--color-brand-bg)] border border-[var(--color-brand-border)] focus:border-[var(--color-brand-blue)] rounded-sm px-3 py-2.5 text-xs text-white font-mono uppercase tracking-wide focus:outline-none transition-all cursor-pointer touch-manipulation"
            >
              <optgroup label="Company Safety Policies" className="bg-[var(--color-brand-bg)] text-[var(--color-brand-blue)] font-black uppercase">
                {policies.map((briefing) => (
                  <option key={briefing.id} value={briefing.id} className="bg-[var(--color-brand-card)] text-white font-normal">
                    {briefing.id.toUpperCase()} — {briefing.title}
                  </option>
                ))}
              </optgroup>

              {toolboxTalks.length > 0 && (
                <optgroup label="Toolbox Talks" className="bg-[var(--color-brand-bg)] text-[#eab308] font-black uppercase mt-2">
                  {toolboxTalks.map((briefing) => (
                    <option key={briefing.id} value={briefing.id} className="bg-[var(--color-brand-card)] text-white font-normal">
                      {briefing.id.toUpperCase()} — {briefing.title}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>
        </div>

        {/* Activation Preview Line */}
        {selectedLoc && targetDate && (
          <div className="p-2.5 rounded-sm bg-[var(--color-brand-bg)] border border-[var(--color-brand-border)] text-[10px] sm:text-[11px] text-slate-300 flex items-center gap-2">
            <CalendarPlus className="w-3.5 h-3.5 text-[var(--color-brand-blue)] shrink-0" />
            <span>
              {isTargetingToday ? (
                <>
                  Activates <strong className="text-white">immediately</strong> for{" "}
                  <strong className="text-sky-300">{selectedLoc}</strong> and reverts to automatic rotation at{" "}
                  <strong className="text-white">12:00 AM on {formatReadableDate(addDaysToDateStr(targetDate, 1))}</strong>.
                </>
              ) : (
                <>
                  Activates automatically at <strong className="text-white">12:00 AM ({selectedLoc} time)</strong> on{" "}
                  <strong className="text-amber-300">{formatReadableDate(targetDate)}</strong>, and reverts at{" "}
                  <strong className="text-white">12:00 AM on {formatReadableDate(addDaysToDateStr(targetDate, 1))}</strong>.
                </>
              )}
            </span>
          </div>
        )}

        <div>
          <button
            type="submit"
            disabled={isSubmitting || !selectedLoc || !targetDate}
            className="w-full min-h-[44px] bg-[var(--color-brand-blue)] hover:bg-white active:bg-slate-200 hover:text-black disabled:bg-slate-800 disabled:text-slate-500 text-white font-mono text-xs sm:text-sm font-black uppercase tracking-widest py-3 px-6 rounded-sm transition-all shadow-[0_0_20px_rgba(0,136,255,0.25)] flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed active:scale-[0.98] touch-manipulation focus:outline-none"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                {isTargetingToday ? "Broadcasting Module..." : "Scheduling Module..."}
              </>
            ) : isTargetingToday ? (
              "Broadcast To Site Now ↗"
            ) : (
              `Schedule Briefing For ${formatReadableDate(targetDate)} ↗`
            )}
          </button>
        </div>

        {savedBanner && (
          <div className="flex items-center gap-2 text-xs font-mono text-[var(--color-brand-green,#00ff9d)] pt-1">
            <CalendarCheck className="w-4 h-4 text-[var(--color-brand-green,#00ff9d)] shrink-0" />
            <span>{savedBanner}</span>
          </div>
        )}
      </form>

      {/* ACTIVE & SCHEDULED BRIEFINGS QUEUE */}
      {schedules.length > 0 && (
        <div className="pt-4 border-t border-[var(--color-brand-border)] space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">
              Active &amp; Scheduled Site Overrides ({schedules.length})
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {schedules.map((item) => {
              const locToday = getSiteDateStr(item.location_name);
              const isLiveToday = item.scheduled_date === locToday;

              return (
                <div
                  key={item.id}
                  className={`p-2.5 rounded-sm border flex items-center justify-between gap-3 bg-[var(--color-brand-bg)] ${
                    isLiveToday ? "border-[var(--color-brand-green,#00ff9d)]/50" : "border-[var(--color-brand-border)]"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded-sm border ${
                          isLiveToday
                            ? "bg-emerald-500/10 border-emerald-500/40 text-emerald-300"
                            : "bg-amber-500/10 border-amber-500/40 text-amber-300"
                        }`}
                      >
                        {isLiveToday ? "LIVE TODAY" : formatReadableDate(item.scheduled_date)}
                      </span>
                      <span className="text-[10px] font-black uppercase text-sky-300 truncate">
                        {item.location_name}
                      </span>
                    </div>
                    <p className="text-[11px] font-bold text-slate-200 uppercase truncate mt-1">
                      {item.briefing_title}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={deletingId === item.id}
                    onClick={() => handleRemoveSchedule(item)}
                    className="shrink-0 p-1.5 text-slate-400 hover:text-red-400 hover:bg-red-500/10 border border-transparent hover:border-red-500/30 rounded-sm transition-colors cursor-pointer disabled:opacity-40"
                    title="Remove scheduled override"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

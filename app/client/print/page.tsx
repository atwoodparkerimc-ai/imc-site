"use client";

import { getSiteDateStr, getSiteOffsetDateStr, getSitePreviousMonthRange } from "@/lib/time/siteTime";
// app/client/print/page.tsx
import { useEffect, useState, useMemo } from "react";
import { createClient } from "@/utils/supabase/client";
import { useClientPortal } from "../layout";
import {
  fetchClientPortalDocuments,
  getHostLiveDataEnabled,
  getMountainTodayDateStr,
  getMountainCurrentMonthStartStr,
  logClientActivity,
  CLIENT_DOC_TYPE_LABELS,
  ClientDocType,
  ClientNormalizedDocument,
} from "@/lib/db/clientOperations";
import { printClientFilteredBinder } from "@/lib/reports/clientSingleDocPrint";
import { JhaSignatureScope } from "@/lib/reports/masterBinderPrint";

const PRINTABLE_TYPES: ClientDocType[] = [
  "jhas",
  "grinders",
  "tool_checks",
  "forklifts",
  "scissor_lifts",
  "boom_lifts",
  "ladders",
  "fall_protection",
  "risk_predictions",
];

function getYesterdaySiteStr(loc?: string | null): string {
  return getSiteOffsetDateStr(-1, loc || "Nestle Springville");
}

export default function ClientPrintCenterPage() {
  const [supabase] = useState(() => createClient());
  const { profile, userEmail, displayName } = useClientPortal();

  const siteLoc = profile?.location || "Nestle Springville";
  const todaySiteMt = useMemo(() => getSiteDateStr(siteLoc), [siteLoc]);
  const yesterdayMt = useMemo(() => getYesterdaySiteStr(siteLoc), [siteLoc]);
  const [allDocs, setAllDocs] = useState<ClientNormalizedDocument[]>([]);
  const [hostLiveMode, setHostLiveMode] = useState<boolean>(false);
  const [loadingDocs, setLoadingDocs] = useState<boolean>(true);

  const [startDate, setStartDate] = useState<string>(yesterdayMt);
  const [endDate, setEndDate] = useState<string>(yesterdayMt);
  const [selectedTypes, setSelectedTypes] = useState<ClientDocType[]>(PRINTABLE_TYPES);
  const [jhaSignatureScope, setJhaSignatureScope] = useState<JhaSignatureScope>("WINDOW");

  const [isCompiling, setIsCompiling] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ message: string; isError: boolean } | null>(null);

  useEffect(() => {
    async function load() {
      try {
        const [items, liveEnabled] = await Promise.all([
          fetchClientPortalDocuments(supabase, siteLoc),
          getHostLiveDataEnabled(supabase),
        ]);
        setAllDocs(items);
        const isLive = liveEnabled || items.some((d) => Boolean(d.hostLiveMode));
        setHostLiveMode(isLive);
        if (isLive) {
          setEndDate(todaySiteMt);
        }
      } catch (err) {
        console.error("Failed to load printable records:", err);
      } finally {
        setLoadingDocs(false);
      }
    }
    load();
  }, [supabase, siteLoc, todaySiteMt]);

  const effectiveMaxDate = hostLiveMode ? todaySiteMt : yesterdayMt;

  const handlePreset = (preset: "YESTERDAY" | "LAST_7" | "LAST_30" | "PRIOR_MONTH") => {
    const now = new Date();
    if (preset === "YESTERDAY") {
      setStartDate(yesterdayMt);
      setEndDate(yesterdayMt);
    } else if (preset === "LAST_7") {
      setStartDate(getSiteOffsetDateStr(-7, siteLoc));
      setEndDate(effectiveMaxDate);
    } else if (preset === "LAST_30") {
      setStartDate(getSiteOffsetDateStr(-30, siteLoc));
      setEndDate(effectiveMaxDate);
    } else if (preset === "PRIOR_MONTH") {
      const firstOfThisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      const lastOfPrevMonth = new Date(firstOfThisMonth.getTime() - 86400000);
      const firstOfPrevMonth = new Date(
        lastOfPrevMonth.getFullYear(),
        lastOfPrevMonth.getMonth(),
        1
      );
      const prev = getSitePreviousMonthRange(siteLoc);
      setStartDate(prev.startDate);
      setEndDate(prev.endDate);
    }
  };

  const toggleType = (id: ClientDocType) => {
    setSelectedTypes((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const allowLiveData = useMemo(
    () => hostLiveMode || allDocs.some((d) => Boolean(d.hostLiveMode)),
    [hostLiveMode, allDocs]
  );

  const matchingCount = useMemo(() => {
    const todayMt = getMountainTodayDateStr();
    const currentMonthStartMt = getMountainCurrentMonthStartStr();

    return allDocs.filter((doc) => {
      if (!selectedTypes.includes(doc.docType)) return false;
      if (doc.date < startDate || doc.date > endDate) return false;
      if (!allowLiveData && doc.date >= todayMt) return false;
      if (!allowLiveData && doc.docType === "risk_predictions" && doc.date >= currentMonthStartMt) return false;
      return true;
    }).length;
  }, [allDocs, selectedTypes, startDate, endDate, allowLiveData]);

  const handleCompilePdf = async () => {
    if (selectedTypes.length === 0) {
      setFeedback({ message: "Select at least one document type to print.", isError: true });
      return;
    }

    setIsCompiling(true);
    setFeedback(null);

    try {
      const compiledCount = await printClientFilteredBinder({
        allDocs,
        selectedFormTypes: selectedTypes,
        startDate,
        endDate,
        jhaSignatureScope,
        clientUserName: displayName,
        allowLiveData,
      });

      setFeedback({
        message: `Compiled ${compiledCount} verified record(s) into PDF binder.`,
        isError: false,
      });

      if (profile) {
        await logClientActivity(supabase, {
          userId: profile.id,
          userName: displayName,
          userEmail,
          actionType: "PRINT_BINDER",
          details: `Printed binder (${startDate} to ${endDate}) • ${compiledCount} records • Types: ${selectedTypes.join(", ")}`,
        });
      }
    } catch (err: any) {
      setFeedback({
        message: `Print compilation error: ${err?.message || "Please try again."}`,
        isError: true,
      });
    } finally {
      setIsCompiling(false);
    }
  };

  return (
    <div className="border border-slate-800 bg-[#131720] p-5 sm:p-8 rounded-sm space-y-6 shadow-xl relative overflow-hidden">
      <div className="absolute top-0 left-0 w-full h-[3px] bg-[#117AE0]" />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <span className="text-[10px] font-black uppercase tracking-widest text-[#38bdf8]">
            Nestlé Springville • Multi-Document PDF Compiler
          </span>
          <h1 className="text-xl sm:text-3xl font-black uppercase tracking-tight text-white mt-0.5">
            Compliance Print Center
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Select specific IMC forms and a custom date window to download a compiled PDF packet.
          </p>
        </div>

        <div className="px-3.5 py-2 border border-slate-700 bg-[#0F1115] rounded-sm text-right">
          <span className="text-[10px] font-bold uppercase text-slate-400 block">
            Matching Records
          </span>
          <span className="text-lg font-black text-emerald-400 tabular-nums">
            {loadingDocs ? "—" : `${matchingCount} Forms`}
          </span>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 text-xs font-bold uppercase rounded-sm border ${
            feedback.isError
              ? "bg-red-500/10 border-red-500/40 text-red-300"
              : "bg-emerald-500/10 border-emerald-500/40 text-emerald-300"
          }`}
        >
          {feedback.message}
        </div>
      )}

      {/* DATE WINDOW & JHA SCOPE */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-4 border border-slate-800 bg-[#0F1115] rounded-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-black uppercase text-white">
              1. Date Range
            </label>
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => handlePreset("YESTERDAY")}
                className="px-2 py-1 text-[10px] font-bold uppercase bg-[#131720] border border-slate-700 hover:border-white text-slate-200 rounded-xs cursor-pointer"
              >
                Yesterday
              </button>
              <button
                type="button"
                onClick={() => handlePreset("LAST_7")}
                className="px-2 py-1 text-[10px] font-bold uppercase bg-[#131720] border border-slate-700 hover:border-white text-slate-200 rounded-xs cursor-pointer"
              >
                Last 7 Days
              </button>
              <button
                type="button"
                onClick={() => handlePreset("LAST_30")}
                className="px-2 py-1 text-[10px] font-bold uppercase bg-[#131720] border border-slate-700 hover:border-white text-slate-200 rounded-xs cursor-pointer"
              >
                Last 30 Days
              </button>
              <button
                type="button"
                onClick={() => handlePreset("PRIOR_MONTH")}
                className="px-2 py-1 text-[10px] font-bold uppercase bg-[#131720] border border-slate-700 hover:border-white text-slate-200 rounded-xs cursor-pointer"
              >
                Prior Month
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <span className="text-[10px] uppercase text-slate-400 block mb-1">From Date</span>
              <input
                type="date"
                max={effectiveMaxDate}
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full min-h-[40px] px-3 bg-[#131720] border border-slate-700 text-xs text-white rounded-sm"
              />
            </div>
            <div>
              <span className="text-[10px] uppercase text-slate-400 block mb-1">To Date</span>
              <input
                type="date"
                max={effectiveMaxDate}
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full min-h-[40px] px-3 bg-[#131720] border border-slate-700 text-xs text-white rounded-sm"
              />
            </div>
          </div>
        </div>

        <div className="p-4 border border-slate-800 bg-[#0F1115] rounded-sm space-y-3">
          <label className="text-xs font-black uppercase text-white block">
            2. JHA Crew Signature Grouping
          </label>
          <p className="text-[11px] text-slate-400 font-sans">
            Choose whether multi-day JHAs consolidate all signatures in the date window onto one sheet or split day-by-day.
          </p>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={() => setJhaSignatureScope("WINDOW")}
              className={`py-2 px-3 text-xs font-black uppercase rounded-sm border cursor-pointer ${
                jhaSignatureScope === "WINDOW"
                  ? "bg-amber-400 border-amber-400 text-black"
                  : "bg-[#131720] border-slate-700 text-slate-300 hover:text-white"
              }`}
            >
              Consolidated Window
            </button>
            <button
              type="button"
              onClick={() => setJhaSignatureScope("DAILY")}
              className={`py-2 px-3 text-xs font-black uppercase rounded-sm border cursor-pointer ${
                jhaSignatureScope === "DAILY"
                  ? "bg-amber-400 border-amber-400 text-black"
                  : "bg-[#131720] border-slate-700 text-slate-300 hover:text-white"
              }`}
            >
              Daily Shift Split
            </button>
          </div>
        </div>
      </div>

      {/* DOCUMENT TYPE SELECTION */}
      <div className="space-y-3">
        <div className="flex justify-between items-center border-b border-slate-800 pb-2">
          <span className="text-xs font-black uppercase text-white">
            3. Select Document Types ({selectedTypes.length} of {PRINTABLE_TYPES.length})
          </span>
          <button
            type="button"
            onClick={() =>
              setSelectedTypes(
                selectedTypes.length === PRINTABLE_TYPES.length ? [] : PRINTABLE_TYPES
              )
            }
            className="text-xs font-bold uppercase text-[#38bdf8] hover:text-white underline cursor-pointer"
          >
            {selectedTypes.length === PRINTABLE_TYPES.length ? "Deselect All" : "Select All"}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {PRINTABLE_TYPES.map((type) => {
            const checked = selectedTypes.includes(type);
            return (
              <button
                key={type}
                type="button"
                onClick={() => toggleType(type)}
                className={`p-3 rounded-sm border text-left flex items-center gap-2.5 cursor-pointer transition-colors ${
                  checked
                    ? "border-[#117AE0] bg-[#117AE0]/15 text-white"
                    : "border-slate-800 bg-[#0F1115] text-slate-400 hover:border-slate-600"
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-xs border flex items-center justify-center shrink-0 text-[10px] font-black ${
                    checked
                      ? "bg-[#117AE0] border-[#117AE0] text-white"
                      : "border-slate-600"
                  }`}
                >
                  {checked && "✓"}
                </span>
                <span className="text-xs font-bold uppercase leading-snug">
                  {CLIENT_DOC_TYPE_LABELS[type]}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* PRINT ACTION */}
      <div className="pt-4 border-t border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <span className="text-xs text-slate-400">
          Window: <strong className="text-white">{startDate}</strong> to{" "}
          <strong className="text-white">{endDate}</strong> ({matchingCount} matching records)
        </span>

        <button
          type="button"
          disabled={isCompiling || selectedTypes.length === 0 || matchingCount === 0}
          onClick={handleCompilePdf}
          className="min-h-[46px] px-8 bg-[#117AE0] hover:bg-white hover:text-black text-white font-black uppercase text-xs tracking-wider rounded-sm cursor-pointer transition-colors disabled:opacity-40"
        >
          {isCompiling ? "Compiling PDF Binder..." : "🖨 Download PDF Binder ➔"}
        </button>
      </div>
    </div>
  );
}
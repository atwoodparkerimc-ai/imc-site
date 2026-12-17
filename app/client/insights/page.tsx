"use client";

import { getSiteDateStr, formatSiteDate } from "@/lib/time/siteTime";
import { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import { createClient } from "@/utils/supabase/client";
import { useClientPortal } from "../layout";
import {
  fetchClientPortalDocuments,
  buildClientJobPackets,
  upsertClientDocumentFiling,
  logClientActivity,
  CLIENT_DOC_TYPE_LABELS,
  ClientDocType,
  ClientNormalizedDocument,
} from "@/lib/db/clientOperations";
import {
  fetchHostLiveCredentialBoard,
  extractHostDefectExceptions,
  HOST_CREDENTIAL_COLUMNS,
  HostPersonnelCredentialRow,
} from "@/lib/db/clientHostInsights";
import { openSingleClientDocumentPdf } from "@/lib/reports/clientSingleDocPrint";
import SubcontractorHostTrainingPanel from "@/components/subcontractors/SubcontractorHostTrainingPanel";

const ALL_DOC_TYPES: ClientDocType[] = [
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

function toSiteDateStr(dateInput: Date | string, loc?: string | null): string {
  return getSiteDateStr(loc || "Nestle Springville", dateInput);
}

export default function ClientInsightsPage() {
  const [supabase] = useState(() => createClient());
  const { profile, userEmail, displayName } = useClientPortal();

  const [docs, setDocs] = useState<ClientNormalizedDocument[]>([]);
  const [credentialRows, setCredentialRows] = useState<HostPersonnelCredentialRow[]>([]);
  const [jhaSignOffDates, setJhaSignOffDates] = useState<string[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [timeframeDays, setTimeframeDays] = useState<7 | 30 | 90 | 365>(30);

  // Credential Board Filter
  const [credFilter, setCredFilter] = useState<"ALL" | "SUB_ONLY" | "ISSUES_ONLY">("ALL");
  // Host Verification Stamp busy key
  const [verifyingKey, setVerifyingKey] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      try {
        const [items, creds] = await Promise.all([
          fetchClientPortalDocuments(supabase, profile?.location || "Nestle Springville"),
          fetchHostLiveCredentialBoard(supabase),
        ]);
        setDocs(items);
        setCredentialRows(creds);

        const todayMt = toSiteDateStr(new Date(), profile?.location);
        const hostLiveEnabled = items.some((d) => Boolean(d.hostLiveMode));
        const jhaIds = items.filter((d) => d.docType === "jhas").map((d) => d.sourceId);
        if (jhaIds.length > 0) {
          const { data: ackRows } = await supabase
            .from("jha_acknowledgments")
            .select("signed_at, sign_date, jha_id")
            .in("jha_id", jhaIds);

          const validDates: string[] = [];
          (ackRows || []).forEach((row: { signed_at?: string | null; sign_date?: string | null }) => {
            const mtDate = row.signed_at
              ? toSiteDateStr(row.signed_at, profile?.location)
              : row.sign_date || "";
            if (mtDate && (hostLiveEnabled || mtDate < todayMt)) {
              validDates.push(mtDate);
            }
          });
          setJhaSignOffDates(validDates);
        }
      } catch (err) {
        console.error("Failed to load client insights:", err);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [supabase, profile?.location]);

  const personnelLookup = useMemo(() => {
    const map = new Map<string, { companyName: string; isSubTier: boolean }>();
    credentialRows.forEach((r) => {
      map.set(r.fullName.toLowerCase().trim(), {
        companyName: r.companyName,
        isSubTier: r.isSubTier,
      });
    });
    return map;
  }, [credentialRows]);

  const cutoffDateStr = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - timeframeDays);
    return toSiteDateStr(d, profile?.location);
  }, [timeframeDays, profile?.location]);

  const filteredDocs = useMemo(() => {
    return docs.filter((d) => d.date >= cutoffDateStr);
  }, [docs, cutoffDateStr]);

  // Job Packet Telemetry
  const packetTelemetry = useMemo(() => {
    const { packets } = buildClientJobPackets(filteredDocs);
    const fullyFiled = packets.filter((p) => p.isFullyFiled).length;
    return {
      totalPackets: packets.length,
      fullyFiled,
      unfiledPackets: packets.length - fullyFiled,
    };
  }, [filteredDocs]);

  // Exception-First Defect Feed
  const defectExceptions = useMemo(() => {
    return extractHostDefectExceptions(docs, personnelLookup);
  }, [docs, personnelLookup]);

  // Filtered Live Credential Board
  const visibleCredentialRows = useMemo(() => {
    return credentialRows.filter((row) => {
      if (credFilter === "SUB_ONLY" && !row.isSubTier) return false;
      if (credFilter === "ISSUES_ONLY") {
        const hasIssue = Object.values(row.certs).some(
          (c) => c.status === "EXPIRED" || c.status === "EXPIRING_SOON"
        );
        if (!hasIssue) return false;
      }
      return true;
    });
  }, [credentialRows, credFilter]);

  // Host Verification Stamp handler
  const handleHostVerifyStamp = async (doc: ClientNormalizedDocument) => {
    if (!profile) return;
    setVerifyingKey(doc.key);
    try {
      const stampText = `[HOST VERIFIED: ${displayName} • ${formatSiteDate(new Date(), profile?.location || "Nestle Springville")}]`;
      const existingNotes = doc.filing?.notes || "";
      const nextNotes = existingNotes.includes("HOST VERIFIED")
        ? existingNotes
        : `${existingNotes ? existingNotes + " " : ""}${stampText}`;

      const res = await upsertClientDocumentFiling(supabase, {
        docType: doc.docType,
        sourceRecordId: doc.sourceId,
        docDate: doc.date,
        docTitle: doc.title,
        isFiled: true,
        nestleReference: doc.filing?.nestle_reference || "HOST-VERIFIED",
        notes: nextNotes,
        userId: profile.id,
        userName: displayName,
      });

      if (res.success && res.data) {
        setDocs((prev) =>
          prev.map((item) => (item.key === doc.key ? { ...item, filing: res.data! } : item))
        );
        await logClientActivity(supabase, {
          userId: profile.id,
          userName: displayName,
          userEmail,
          actionType: "UPDATE_FILING",
          docType: doc.docType,
          sourceRecordId: doc.sourceId,
          docTitle: doc.title,
          details: `Applied Nestlé Host Verification Stamp (${doc.date})`,
        });
      }
    } finally {
      setVerifyingKey(null);
    }
  };

  const filingSummary = useMemo(() => {
    const totalAll = docs.length;
    const filedAll = docs.filter((d) => d.filing?.is_filed).length;
    const unfiledAll = totalAll - filedAll;

    const totalWindow = filteredDocs.length;
    const filedWindow = filteredDocs.filter((d) => d.filing?.is_filed).length;
    const unfiledWindow = totalWindow - filedWindow;
    const pctWindow = totalWindow > 0 ? Math.round((filedWindow / totalWindow) * 100) : 100;

    return {
      totalAll,
      filedAll,
      unfiledAll,
      totalWindow,
      filedWindow,
      unfiledWindow,
      pctWindow,
    };
  }, [docs, filteredDocs]);

  const breakdownByType = useMemo(() => {
    return ALL_DOC_TYPES.map((type) => {
      const matching = filteredDocs.filter((d) => d.docType === type);
      const filed = matching.filter((d) => d.filing?.is_filed).length;
      const unfiled = matching.length - filed;
      const pct = matching.length > 0 ? Math.round((filed / matching.length) * 100) : 100;
      return {
        type,
        label: CLIENT_DOC_TYPE_LABELS[type],
        total: matching.length,
        filed,
        unfiled,
        pct,
      };
    });
  }, [filteredDocs]);

  const dailyCrewSeries = useMemo(() => {
    const countsByDate = new Map<string, number>();
    jhaSignOffDates.forEach((dt) => {
      if (dt >= cutoffDateStr) {
        countsByDate.set(dt, (countsByDate.get(dt) || 0) + 1);
      }
    });
    return Array.from(countsByDate.entries())
      .map(([date, crewSignOffs]) => ({ date, crewSignOffs }))
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-14);
  }, [jhaSignOffDates, cutoffDateStr]);

  const dailyInspectionSeries = useMemo(() => {
    const countsByDate = new Map<string, number>();
    filteredDocs.forEach((doc) => {
      if (doc.docType !== "jhas") {
        countsByDate.set(doc.date, (countsByDate.get(doc.date) || 0) + 1);
      }
    });
    return Array.from(countsByDate.entries())
      .map(([date, inspectionsAndAudits]) => ({ date, inspectionsAndAudits }))
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-14);
  }, [filteredDocs]);

  const maxDailyCrew = useMemo(
    () => Math.max(1, ...dailyCrewSeries.map((d) => d.crewSignOffs)),
    [dailyCrewSeries]
  );
  const maxDailyInspections = useMemo(
    () => Math.max(1, ...dailyInspectionSeries.map((d) => d.inspectionsAndAudits)),
    [dailyInspectionSeries]
  );

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* 1. HEADER & TIMEFRAME FILTER */}
      <div className="border border-slate-800 bg-[#131720] p-5 sm:p-6 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative overflow-hidden">
        <div className="absolute top-0 left-0 w-full h-[3px] bg-[#117AE0]" />
        <div>
          <span className="text-[10px] font-black uppercase tracking-widest text-[#38bdf8]">
            Bridge-Site V2 • Nestlé Springville Host Command &amp; Telemetry
          </span>
          <h1 className="text-xl sm:text-3xl font-black uppercase tracking-tight text-white mt-0.5">
            Host Oversight, Credentials &amp; Telemetry
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Exception-first defect monitoring, filing progress, shift sign-offs, subcontractor training, and PIT/Aerial/Arc Flash qualifications.
          </p>
        </div>

        <div className="flex items-center gap-1.5 bg-[#0F1115] p-1 border border-slate-800 rounded-sm self-start sm:self-auto">
          {([
            { days: 7, label: "7 Days" },
            { days: 30, label: "30 Days" },
            { days: 90, label: "90 Days" },
            { days: 365, label: "1 Year" },
          ] as const).map((opt) => (
            <button
              key={opt.days}
              type="button"
              onClick={() => setTimeframeDays(opt.days)}
              className={`px-3 py-1.5 text-[11px] font-black uppercase rounded-xs cursor-pointer transition-colors ${
                timeframeDays === opt.days
                  ? "bg-[#117AE0] text-white"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* 2. EXCEPTION-FIRST SAFETY DEFECT FEED */}
      <section
        className={`border rounded-sm p-5 sm:p-6 space-y-4 shadow-xl ${
          defectExceptions.length > 0
            ? "border-red-500/60 bg-red-500/5"
            : "border-emerald-500/40 bg-[#131720]"
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2.5">
            <span
              className={`px-2.5 py-0.5 text-[10px] font-black uppercase rounded-xs ${
                defectExceptions.length > 0
                  ? "bg-red-500 text-white"
                  : "bg-emerald-500 text-black"
              }`}
            >
              {defectExceptions.length > 0
                ? `⚠ ${defectExceptions.length} Defect Exception${defectExceptions.length === 1 ? "" : "s"}`
                : "✓ 0 Equipment Defects"}
            </span>
            <h2 className="text-sm sm:text-base font-black uppercase text-white">
              Exception-First Equipment &amp; Safety Defect Feed
            </h2>
          </div>
          <span className="text-[11px] text-slate-400">
            Automatically surfaces any NO / WORN / FAIL inspection across all shifts
          </span>
        </div>

        {defectExceptions.length === 0 ? (
          <p className="text-xs text-emerald-300 font-sans">
            All logged forklift, scissor lift, boom lift, ladder, grinder, and fall protection inspections passed with zero flagged defects.
          </p>
        ) : (
          <div className="divide-y divide-red-500/20 border border-red-500/30 rounded-sm bg-[#0F1115]">
            {defectExceptions.map((ex) => {
              const hasHostStamp = Boolean(ex.doc.filing?.notes?.includes("HOST VERIFIED"));
              return (
                <div
                  key={ex.key}
                  className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 text-[10px] font-black uppercase bg-red-500/20 border border-red-500/50 text-red-300 rounded-xs">
                        {ex.bridgeRefNumber}
                      </span>
                      <span className="text-xs font-black uppercase text-white">
                        {ex.title}
                      </span>
                      <span className="text-xs text-slate-400">• {ex.date}</span>
                      <span
                        className={`px-2 py-0.5 text-[9px] font-black uppercase rounded-xs border ${
                          ex.isSubTier
                            ? "bg-amber-500/15 border-amber-500/40 text-amber-300"
                            : "bg-[#117AE0]/15 border-[#117AE0]/40 text-[#38bdf8]"
                        }`}
                      >
                        {ex.isSubTier ? `SUB-TIER: ${ex.companyName}` : "IMC PRIME"}
                      </span>
                      {hasHostStamp && (
                        <span className="px-2 py-0.5 text-[9px] font-black uppercase bg-emerald-500/20 border border-emerald-500/50 text-emerald-300 rounded-xs">
                          ✓ Host Verified Stamp
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-red-200 font-mono">
                      Flagged Items: {ex.defectItems.join(" • ")}
                    </p>
                    {ex.comments && (
                      <p className="text-xs text-slate-300 font-sans">
                        Operator Note: &ldquo;{ex.comments}&rdquo;
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={verifyingKey === ex.key || hasHostStamp}
                      onClick={() => handleHostVerifyStamp(ex.doc)}
                      className="px-3 py-1.5 text-[11px] font-black uppercase rounded-sm bg-emerald-500 hover:bg-white text-black cursor-pointer disabled:opacity-50"
                    >
                      {hasHostStamp
                        ? "✓ Host Verified"
                        : verifyingKey === ex.key
                        ? "Stamping..."
                        : "Apply Host Verification Stamp ✓"}
                    </button>
                    <button
                      type="button"
                      onClick={() => openSingleClientDocumentPdf(ex.doc)}
                      className="px-3 py-1.5 text-[11px] font-black uppercase rounded-sm border border-slate-700 bg-[#131720] hover:border-white text-white cursor-pointer"
                    >
                      📄 PDF ↗
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. NESTLÉ SYSTEM FILING & JOB PACKET PROGRESS */}
      <section className="border border-slate-800 bg-[#131720] p-5 sm:p-6 rounded-sm space-y-5 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div>
            <h2 className="text-sm sm:text-base font-black uppercase text-white">
              Nestlé System Filing &amp; Job Packet Progress (Last {timeframeDays} Days)
            </h2>
            <p className="text-xs text-slate-400">
              Shared filing status across all Nestlé Springville representatives.
            </p>
          </div>
          <Link
            href="/client/documents"
            className="text-xs font-black uppercase text-[#38bdf8] hover:text-white"
          >
            Manage Unfiled Queue ({filingSummary.unfiledAll} Total) ➔
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 rounded-sm border border-[#117AE0]/40 bg-[#117AE0]/5">
            <span className="text-[10px] font-bold uppercase tracking-widest text-[#38bdf8] block">
              Job Packets ({timeframeDays}d Window)
            </span>
            <span className="text-3xl font-black text-white mt-1 block tabular-nums">
              {loading ? "—" : `${packetTelemetry.fullyFiled}/${packetTelemetry.totalPackets}`}
            </span>
            <span className="text-[11px] text-slate-400 mt-1 block">
              {packetTelemetry.unfiledPackets} packet{packetTelemetry.unfiledPackets === 1 ? "" : "s"} awaiting 1-click filing
            </span>
          </div>

          <div className="p-4 rounded-sm border border-amber-500/40 bg-amber-500/5">
            <span className="text-[10px] font-bold uppercase tracking-widest text-amber-300 block">
              Unfiled Forms ({timeframeDays}d Window)
            </span>
            <span className="text-3xl font-black text-amber-300 mt-1 block tabular-nums">
              {loading ? "—" : filingSummary.unfiledWindow}
            </span>
            <span className="text-[11px] text-slate-400 mt-1 block">
              {filingSummary.unfiledAll} unfiled across all dates
            </span>
          </div>

          <div className="p-4 rounded-sm border border-emerald-500/40 bg-emerald-500/5">
            <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-300 block">
              Filed Forms ({timeframeDays}d Window)
            </span>
            <span className="text-3xl font-black text-emerald-400 mt-1 block tabular-nums">
              {loading ? "—" : filingSummary.filedWindow}
            </span>
            <span className="text-[11px] text-slate-400 mt-1 block">
              {filingSummary.filedAll} filed across all dates
            </span>
          </div>

          <div className="p-4 rounded-sm border border-slate-800 bg-[#0F1115] flex flex-col justify-between">
            <div className="flex justify-between items-baseline">
              <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                Window Completion
              </span>
              <span className="text-2xl font-black text-[#38bdf8] tabular-nums">
                {loading ? "—" : `${filingSummary.pctWindow}%`}
              </span>
            </div>
            <div className="w-full h-3 bg-slate-800 rounded-xs overflow-hidden mt-3 flex">
              <div
                className="bg-emerald-500 h-full transition-all duration-500"
                style={{ width: `${filingSummary.pctWindow}%` }}
              />
              <div
                className="bg-amber-500/70 h-full transition-all duration-500"
                style={{ width: `${100 - filingSummary.pctWindow}%` }}
              />
            </div>
            <div className="flex justify-between text-[10px] text-slate-400 mt-2">
              <span className="text-emerald-400">■ Filed ({filingSummary.filedWindow})</span>
              <span className="text-amber-300">■ Unfiled ({filingSummary.unfiledWindow})</span>
            </div>
          </div>
        </div>

        {/* FILED VS UNFILED BY DOCUMENT TYPE */}
        <div className="pt-2 space-y-3">
          <h3 className="text-xs font-black uppercase tracking-wider text-slate-300">
            Breakdown By IMC Form Type
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {breakdownByType.map((item) => (
              <div
                key={item.type}
                className="p-3.5 rounded-sm border border-slate-800 bg-[#0F1115] space-y-2"
              >
                <div className="flex justify-between items-start gap-2">
                  <span className="text-xs font-black uppercase text-white leading-snug">
                    {item.label}
                  </span>
                  <span className="text-xs font-black text-slate-300 tabular-nums shrink-0">
                    {item.filed}/{item.total}
                  </span>
                </div>

                <div className="w-full h-2 bg-slate-800 rounded-xs overflow-hidden flex">
                  <div
                    className="bg-emerald-500 h-full"
                    style={{ width: `${item.total > 0 ? item.pct : 0}%` }}
                  />
                  {item.unfiled > 0 && (
                    <div
                      className="bg-amber-500 h-full"
                      style={{ width: `${100 - item.pct}%` }}
                    />
                  )}
                </div>

                <div className="flex justify-between text-[10px] font-bold uppercase">
                  <span className="text-emerald-400">Filed: {item.filed}</span>
                  <span className={item.unfiled > 0 ? "text-amber-300" : "text-slate-500"}>
                    Unfiled: {item.unfiled}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4. DAILY JHA + DAILY EQUIPMENT & GRINDER INSPECTIONS LOGGED */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="border border-slate-800 bg-[#131720] p-5 sm:p-6 rounded-sm space-y-4">
          <div className="border-b border-slate-800 pb-3">
            <h3 className="text-xs sm:text-sm font-black uppercase text-white">
              Daily JHA Crew &amp; Subcontractor Sign-Offs
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Total workers signed onto active IMC JHAs per shift (last 14 active sign-off days).
            </p>
          </div>

          {dailyCrewSeries.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              No JHA crew sign-offs recorded in this timeframe.
            </div>
          ) : (
            <div className="space-y-2.5">
              {dailyCrewSeries.map((day) => {
                const widthPct = Math.max(4, Math.round((day.crewSignOffs / maxDailyCrew) * 100));
                return (
                  <div key={day.date} className="flex items-center gap-3 text-xs">
                    <span className="w-24 text-slate-400 shrink-0 tabular-nums">{day.date}</span>
                    <div className="flex-1 h-5 bg-[#0F1115] border border-slate-800 rounded-xs overflow-hidden">
                      <div
                        className="h-full bg-[#117AE0] transition-all duration-300"
                        style={{ width: `${day.crewSignOffs > 0 ? widthPct : 0}%` }}
                      />
                    </div>
                    <span className="w-16 text-right font-black text-white tabular-nums shrink-0">
                      {day.crewSignOffs} crew
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="border border-slate-800 bg-[#131720] p-5 sm:p-6 rounded-sm space-y-4">
          <div className="border-b border-slate-800 pb-3">
            <h3 className="text-xs sm:text-sm font-black uppercase text-white">
              Daily Equipment &amp; Grinder Inspections Logged
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Completed tool, lift, forklift, harness, ladder, and grinder forms per day.
            </p>
          </div>

          {dailyInspectionSeries.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              No inspection records found in this timeframe.
            </div>
          ) : (
            <div className="space-y-2.5">
              {dailyInspectionSeries.map((day) => {
                const widthPct = Math.max(
                  4,
                  Math.round((day.inspectionsAndAudits / maxDailyInspections) * 100)
                );
                return (
                  <div key={day.date} className="flex items-center gap-3 text-xs">
                    <span className="w-24 text-slate-400 shrink-0 tabular-nums">{day.date}</span>
                    <div className="flex-1 h-5 bg-[#0F1115] border border-slate-800 rounded-xs overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 transition-all duration-300"
                        style={{ width: `${day.inspectionsAndAudits > 0 ? widthPct : 0}%` }}
                      />
                    </div>
                    <span className="w-16 text-right font-black text-emerald-300 tabular-nums shrink-0">
                      {day.inspectionsAndAudits} forms
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* 5. SUBCONTRACTOR TRAINING & DUAL-CADENCE REVIEWS */}
      {profile && (
        <SubcontractorHostTrainingPanel
          supabase={supabase}
          mode="HOST"
          locationFilter={profile.location || "Nestle Springville"}
          currentUserId={profile.id}
          currentUserName={displayName}
        />
      )}

      {/* 6. EMPLOYEE CERT TRACKER / LIVE CREDENTIAL BOARD */}
      <section className="border border-slate-800 bg-[#131720] p-5 sm:p-6 rounded-sm space-y-4 shadow-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div>
            <span className="text-[10px] font-black uppercase tracking-widest text-[#38bdf8]">
              Active Site Roster • Sub-Tier Attribution &amp; Equipment Qualifications
            </span>
            <h2 className="text-sm sm:text-base font-black uppercase text-white mt-0.5">
              Live Credential Board (PIT / Forklift, Aerial Lifts &amp; Arc Flash)
            </h2>
          </div>

          <div className="flex flex-wrap gap-1.5 bg-[#0F1115] p-1 border border-slate-800 rounded-sm self-start lg:self-auto">
            <button
              type="button"
              onClick={() => setCredFilter("ALL")}
              className={`px-3 py-1 text-[10px] font-black uppercase rounded-xs cursor-pointer ${
                credFilter === "ALL" ? "bg-[#117AE0] text-white" : "text-slate-400 hover:text-white"
              }`}
            >
              All Crew ({credentialRows.length})
            </button>
            <button
              type="button"
              onClick={() => setCredFilter("SUB_ONLY")}
              className={`px-3 py-1 text-[10px] font-black uppercase rounded-xs cursor-pointer ${
                credFilter === "SUB_ONLY"
                  ? "bg-amber-400 text-black"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              Sub-Tier Contractors ({credentialRows.filter((r) => r.isSubTier).length})
            </button>
            <button
              type="button"
              onClick={() => setCredFilter("ISSUES_ONLY")}
              className={`px-3 py-1 text-[10px] font-black uppercase rounded-xs cursor-pointer ${
                credFilter === "ISSUES_ONLY"
                  ? "bg-red-500 text-white"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              Expiring / Expired
            </button>
          </div>
        </div>

        <div className="overflow-x-auto border border-slate-800 rounded-sm bg-[#0F1115]">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-[#0A0C10] text-[10px] font-black uppercase text-slate-400">
                <th className="p-3">Personnel</th>
                <th className="p-3">Contractor Tier</th>
                {HOST_CREDENTIAL_COLUMNS.map((col) => (
                  <th key={col.key} className="p-3">
                    {col.shortLabel}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {visibleCredentialRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-slate-500">
                    No personnel match the selected credential filter.
                  </td>
                </tr>
              ) : (
                visibleCredentialRows.map((row) => (
                  <tr key={row.userId} className="hover:bg-white/[0.02]">
                    <td className="p-3 font-black uppercase text-white">{row.fullName}</td>
                    <td className="p-3">
                      <span
                        className={`px-2 py-0.5 text-[10px] font-black uppercase rounded-xs border ${
                          row.isSubTier
                            ? "bg-amber-500/15 border-amber-500/40 text-amber-300"
                            : "bg-[#117AE0]/15 border-[#117AE0]/40 text-[#38bdf8]"
                        }`}
                      >
                        {row.isSubTier ? `SUB-TIER • ${row.companyName}` : "IMC PRIME"}
                      </span>
                    </td>
                    {HOST_CREDENTIAL_COLUMNS.map((col) => {
                      const c = row.certs[col.key];
                      let badgeClass = "bg-slate-800/70 text-slate-500";
                      let label = "Not Listed";
                      if (c.status === "VALID") {
                        badgeClass = "bg-emerald-500/15 border border-emerald-500/40 text-emerald-300";
                        label = c.expirationDate ? `Valid (${c.expirationDate})` : "Valid ✓";
                      } else if (c.status === "EXPIRING_SOON") {
                        badgeClass = "bg-amber-500/20 border border-amber-500/50 text-amber-300";
                        label = `Exp ${c.expirationDate} (${c.daysRemaining}d)`;
                      } else if (c.status === "EXPIRED") {
                        badgeClass = "bg-red-500/20 border border-red-500/50 text-red-300";
                        label = `EXPIRED (${c.expirationDate})`;
                      }
                      return (
                        <td key={col.key} className="p-3">
                          <span className={`px-2 py-0.5 text-[10px] font-bold uppercase rounded-xs inline-block ${badgeClass}`}>
                            {label}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

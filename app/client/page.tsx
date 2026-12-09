"use client";

// app/client/page.tsx
import { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import { createClient } from "@/utils/supabase/client";
import { useClientPortal } from "./layout";
import {
  fetchClientPortalDocuments,
  formatClientDocumentFullText,
  logClientActivity,
  ClientNormalizedDocument,
} from "@/lib/db/clientOperations";
import { openSingleClientDocumentPdf } from "@/lib/reports/clientSingleDocPrint";
import ClientFilingActionModal from "@/components/client/ClientFilingActionModal";
import { ALL_CLIENT_DOC_TYPES } from "@/components/client/ClientFormPreferencesModal";
import HazardControlPanel from "@/app/(dashboard)/manager/_components/HazardControlPanel";

export default function ClientWelcomePage() {
  const [supabase] = useState(() => createClient());
  const {
    profile,
    userEmail,
    displayName,
    trackedDocTypes,
    openFormPreferences,
    openObserverSafetyMeeting,
  } = useClientPortal();

  const [docs, setDocs] = useState<ClientNormalizedDocument[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [busyPdfKey, setBusyPdfKey] = useState<string | null>(null);
  const [quickFileDoc, setQuickFileDoc] = useState<ClientNormalizedDocument | null>(null);

  useEffect(() => {
    async function load() {
      try {
        const items = await fetchClientPortalDocuments(supabase, profile?.location || "Nestle Springville");
        setDocs(items);
      } catch (err) {
        console.error("Failed to load client welcome overview:", err);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [supabase]);

  const trackedDocs = useMemo(() => {
    return docs.filter((d) => trackedDocTypes.includes(d.docType));
  }, [docs, trackedDocTypes]);

  const stats = useMemo(() => {
    const total = trackedDocs.length;
    const filed = trackedDocs.filter((d) => d.filing?.is_filed).length;
    const unfiled = total - filed;
    const completionPct = total > 0 ? Math.round((filed / total) * 100) : 100;
    return { total, filed, unfiled, completionPct };
  }, [trackedDocs]);

  const recentUnfiled = useMemo(() => {
    return trackedDocs.filter((d) => !d.filing?.is_filed).slice(0, 6);
  }, [trackedDocs]);

  const handleQuickCopy = async (doc: ClientNormalizedDocument) => {
    try {
      const fullText = formatClientDocumentFullText(doc);
      await navigator.clipboard.writeText(fullText);
      setCopiedKey(doc.key);
      setTimeout(() => setCopiedKey(null), 2500);

      if (profile) {
        await logClientActivity(supabase, {
          userId: profile.id,
          userName: displayName,
          userEmail,
          actionType: "COPY_FULL_FORM",
          docType: doc.docType,
          sourceRecordId: doc.sourceId,
          docTitle: doc.title,
          details: `Copied full form (${doc.date})`,
        });
      }
    } catch (err) {
      console.error("Clipboard copy failed:", err);
    }
  };

  const handleQuickViewPdf = async (doc: ClientNormalizedDocument) => {
    setBusyPdfKey(doc.key);
    try {
      await openSingleClientDocumentPdf(doc);
      if (profile) {
        await logClientActivity(supabase, {
          userId: profile.id,
          userName: displayName,
          userEmail,
          actionType: "VIEW_PDF",
          docType: doc.docType,
          sourceRecordId: doc.sourceId,
          docTitle: doc.title,
          details: `Opened PDF view (${doc.date})`,
        });
      }
    } catch (err) {
      console.error("PDF preview failed:", err);
    } finally {
      setBusyPdfKey(null);
    }
  };

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* SITE-LOCKED HAZARD CONTROL FOR HOST FACILITY */}
      {profile?.location && (
        <HazardControlPanel
          selectedLocation={profile.location}
          locations={[profile.location]}
          lockToSite={true}
        />
      )}

      {/* WELCOME HERO BANNER */}
      <section className="border border-slate-800 bg-[#131720] p-6 sm:p-8 rounded-sm shadow-xl relative overflow-hidden">
        <div className="absolute top-0 left-0 w-full h-[3px] bg-[#117AE0]" />
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-black uppercase tracking-[0.2em] text-[#38bdf8]">
                Interwest Mechanical Contractors • Host Safety Review
              </span>
              {profile?.nickname && (
                <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-xs bg-[#117AE0]/15 border border-[#117AE0]/40 text-[#38bdf8]">
                  {profile.nickname}
                </span>
              )}
            </div>

            <h1 className="text-2xl sm:text-4xl font-black uppercase tracking-tight text-white">
              Welcome,{" "}
              {[profile?.first_name, profile?.last_name].filter(Boolean).join(" ") ||
                displayName}
            </h1>

            <p className="text-xs sm:text-sm text-slate-300 font-sans leading-relaxed">
              Review verified IMC field safety forms, Job Hazard Analyses, equipment inspections, and monthly risk prediction audits for <strong className="text-white">Nestlé Springville</strong>. Copy full records directly into Nestlé&apos;s compliance system and track filed documentation across your team.
            </p>
          </div>

          <div className="flex flex-wrap gap-3 shrink-0">
            <Link
              href="/client/documents"
              className="min-h-[44px] px-5 py-2.5 bg-[#117AE0] hover:bg-white hover:text-black text-white font-black uppercase text-xs tracking-wider rounded-sm flex items-center justify-center transition-colors"
            >
              Open Documents &amp; Filing ➔
            </Link>
            <Link
              href="/client/print"
              className="min-h-[44px] px-5 py-2.5 border border-slate-700 hover:border-white bg-[#0F1115] text-slate-200 font-bold uppercase text-xs tracking-wider rounded-sm flex items-center justify-center transition-colors"
            >
              🖨 Print Center
            </Link>
          </div>
        </div>
      </section>

      {/* FILING & COMPLIANCE KPI CARDS */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="border border-amber-500/40 bg-[#131720] p-5 rounded-sm">
          <span className="text-[10px] font-bold uppercase tracking-widest text-amber-300 block">
            Unfiled Forms Waiting
          </span>
          <span className="text-3xl sm:text-4xl font-black text-amber-300 mt-2 block tabular-nums">
            {loading ? "—" : stats.unfiled}
          </span>
          <span className="text-[11px] text-slate-400 mt-1 block">
            {trackedDocTypes.length < ALL_CLIENT_DOC_TYPES.length
              ? `Filtered to ${trackedDocTypes.length} of ${ALL_CLIENT_DOC_TYPES.length} form types`
              : "Ready for Nestlé system entry"}
          </span>
        </div>

        <div className="border border-emerald-500/40 bg-[#131720] p-5 rounded-sm">
          <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-300 block">
            Filed In Nestlé System
          </span>
          <span className="text-3xl sm:text-4xl font-black text-emerald-400 mt-2 block tabular-nums">
            {loading ? "—" : stats.filed}
          </span>
          <span className="text-[11px] text-slate-400 mt-1 block">
            Synced across all Nestlé reps
          </span>
        </div>

        <div className="border border-slate-800 bg-[#131720] p-5 rounded-sm">
          <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400 block">
            Filing Completion Rate
          </span>
          <span className="text-3xl sm:text-4xl font-black text-[#38bdf8] mt-2 block tabular-nums">
            {loading ? "—" : `${stats.completionPct}%`}
          </span>
          <span className="text-[11px] text-slate-400 mt-1 block">
            {stats.total} tracked IMC records
          </span>
        </div>

        <div className="border border-slate-800 bg-[#131720] p-5 rounded-sm flex flex-col justify-between">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400 block">
              Daily Field Briefing
            </span>
            <p className="text-xs text-slate-300 font-sans mt-1.5 leading-snug">
              Join today&apos;s IMC crew safety topic in observer mode.
            </p>
          </div>
          <button
            type="button"
            onClick={openObserverSafetyMeeting}
            className="mt-3 w-full py-2 px-3 bg-[#0F1115] border border-[#117AE0] hover:bg-[#117AE0] text-[#38bdf8] hover:text-white text-[11px] font-black uppercase tracking-wider rounded-sm transition-colors cursor-pointer"
          >
            Review Briefing ↗
          </button>
        </div>
      </section>

      {/* PRIORITY QUEUE: UNFILED DOCUMENTS */}
      <section className="border border-slate-800 bg-[#131720] rounded-sm overflow-hidden shadow-lg">
        <div className="p-4 sm:p-5 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-[#0F1115]">
          <div>
            <h2 className="text-sm sm:text-base font-black uppercase text-white">
              Unfiled IMC Forms Queue
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Most recent tracked IMC forms not yet marked as filed in Nestlé&apos;s system.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={openFormPreferences}
              className="text-xs font-bold uppercase text-slate-300 hover:text-[#38bdf8] underline cursor-pointer"
            >
              ⚙ Customize Forms ({trackedDocTypes.length}/{ALL_CLIENT_DOC_TYPES.length})
            </button>
            <Link
              href="/client/documents"
              className="text-xs font-black uppercase text-[#38bdf8] hover:text-white"
            >
              View All Documents ({stats.total}) ➔
            </Link>
          </div>
        </div>

        {loading ? (
          <div className="p-10 text-center text-xs text-slate-400 animate-pulse">
            LOADING VERIFIED RECORDS...
          </div>
        ) : recentUnfiled.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-black uppercase text-emerald-400">
              ✓ All Tracked IMC Forms Have Been Filed
            </p>
            <p className="text-xs text-slate-400">
              You can still view, re-copy, or update any record in{" "}
              <Link href="/client/documents" className="text-[#38bdf8] underline">
                Documents &amp; Filing
              </Link>
              .
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-800">
            {recentUnfiled.map((doc) => (
              <div
                key={doc.key}
                className="p-4 sm:px-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-white/[0.02]"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-xs bg-amber-500/10 border border-amber-500/40 text-amber-300">
                      Unfiled
                    </span>
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-xs bg-slate-800 text-slate-300">
                      {doc.docTypeLabel}
                    </span>
                    <span className="text-xs font-bold text-slate-400">{doc.date}</span>
                  </div>
                  <h3 className="text-sm font-black uppercase text-white truncate">
                    {doc.title}
                  </h3>
                  <p className="text-xs text-slate-400 truncate">{doc.subtitle}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleQuickCopy(doc)}
                    className="px-3 py-2 text-[11px] font-black uppercase rounded-sm border border-slate-700 bg-[#0F1115] hover:border-[#38bdf8] text-slate-200 cursor-pointer transition-colors"
                  >
                    {copiedKey === doc.key ? "✓ Copied Full Form" : "📋 Copy Full Form"}
                  </button>

                  <button
                    type="button"
                    disabled={busyPdfKey === doc.key}
                    onClick={() => handleQuickViewPdf(doc)}
                    className="px-3 py-2 text-[11px] font-black uppercase rounded-sm border border-slate-700 bg-[#0F1115] hover:border-white text-slate-200 cursor-pointer transition-colors disabled:opacity-50"
                  >
                    {busyPdfKey === doc.key ? "Opening PDF..." : "📄 View PDF"}
                  </button>

                  <button
                    type="button"
                    onClick={() => setQuickFileDoc(doc)}
                    className="px-3.5 py-2 text-[11px] font-black uppercase rounded-sm bg-emerald-500 hover:bg-white text-black cursor-pointer transition-colors"
                  >
                    ✓ Mark Filed
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* QUICK MARK AS FILED POPUP (ENTER PERMIT # & NOTES) */}
      {profile && (
        <ClientFilingActionModal
          doc={quickFileDoc}
          mode="QUICK_FILE"
          supabase={supabase}
          userId={profile.id}
          userName={displayName}
          userEmail={userEmail}
          onClose={() => setQuickFileDoc(null)}
          onSuccess={(updatedFiling) => {
            if (!quickFileDoc) return;
            setDocs((prev) =>
              prev.map((item) =>
                item.key === quickFileDoc.key ? { ...item, filing: updatedFiling } : item
              )
            );
          }}
        />
      )}
    </div>
  );
}
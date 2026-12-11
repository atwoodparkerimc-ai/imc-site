"use client";

// app/client/page.tsx
import { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import { createClient } from "@/utils/supabase/client";
import { useClientPortal } from "./layout";
import {
  fetchClientPortalDocuments,
  buildClientJobPackets,
  fileEntireJobPacket,
  parsePermitReferences,
  formatJobPacketFullText,
  logClientActivity,
  CLIENT_DOC_TYPE_LABELS,
  ClientDocType,
  ClientNormalizedDocument,
  ClientJobPacketGroup,
} from "@/lib/db/clientOperations";
import { openClientJobPacketPdf } from "@/lib/reports/clientSingleDocPrint";
import { ALL_CLIENT_DOC_TYPES } from "@/components/client/ClientFormPreferencesModal";
import {
  ArrowRight,
  Printer,
  Clock,
  CheckCircle2,
  ShieldCheck,
  BookOpen,
  SlidersHorizontal,
  Copy,
  Check,
  FileText,
  Ticket,
  RotateCcw,
  X,
  ExternalLink,
  FolderKanban,
} from "lucide-react";

const SHORT_DOC_LABELS: Record<string, string> = {
  jhas: "JHA",
  tools: "Tools",
  forklifts: "Forklifts",
  scissor_lifts: "Scissor",
  boom_lifts: "Boom",
  ladders: "Ladders",
  fall_protection: "Fall Prot",
  grinders: "Grinders",
  risk_predictions: "Risk Audits",
};

function getShortDocLabel(docType: ClientDocType): string {
  return SHORT_DOC_LABELS[docType] || CLIENT_DOC_TYPE_LABELS[docType] || docType;
}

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

  const siteLocation = profile?.location || "Nestle Springville";

  const [docs, setDocs] = useState<ClientNormalizedDocument[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [busyPdfKey, setBusyPdfKey] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const [filingPacket, setFilingPacket] = useState<ClientJobPacketGroup | null>(null);
  const [packetPermitsList, setPacketPermitsList] = useState<string[]>([]);
  const [packetRefInput, setPacketRefInput] = useState<string>("");
  const [packetNotes, setPacketNotes] = useState<string>("");
  const [isFilingPacket, setIsFilingPacket] = useState<boolean>(false);
  const [filingError, setFilingError] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      setLoading(true);
      try {
        const items = await fetchClientPortalDocuments(supabase, siteLocation);
        setDocs(items);
      } catch (err) {
        console.error("Failed to load client welcome overview:", err);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [supabase, siteLocation]);

  const packets = useMemo<ClientJobPacketGroup[]>(() => {
    const { packets: rawPackets } = buildClientJobPackets(docs);
    return rawPackets
      .map((pkt) => {
        const filteredAll = pkt.allDocs.filter((d) =>
          trackedDocTypes.includes(d.docType)
        );
        const filteredChildren = pkt.children.filter((d) =>
          trackedDocTypes.includes(d.docType)
        );
        const filedCount = filteredAll.filter((d) => Boolean(d.filing?.is_filed)).length;
        const unfiledCount = filteredAll.length - filedCount;
        return {
          ...pkt,
          children: filteredChildren,
          allDocs: filteredAll,
          totalCount: filteredAll.length,
          filedCount,
          unfiledCount,
          isPartiallyFiled: filedCount > 0 && unfiledCount > 0,
          isFullyFiled: filedCount === filteredAll.length && filteredAll.length > 0,
        };
      })
      .filter((pkt) => pkt.totalCount > 0);
  }, [docs, trackedDocTypes]);

  const stats = useMemo(() => {
    const totalPackets = packets.length;
    const filedPackets = packets.filter((p) => p.isFullyFiled).length;
    const unfiledPackets = totalPackets - filedPackets;
    const totalForms = packets.reduce((sum, p) => sum + p.totalCount, 0);
    const filedForms = packets.reduce((sum, p) => sum + p.filedCount, 0);
    const unfiledForms = totalForms - filedForms;
    const completionPct =
      totalPackets > 0 ? Math.round((filedPackets / totalPackets) * 100) : 100;

    return {
      totalPackets,
      filedPackets,
      unfiledPackets,
      totalForms,
      filedForms,
      unfiledForms,
      completionPct,
    };
  }, [packets]);

  const unfiledPackets = useMemo(() => {
    return packets.filter((p) => !p.isFullyFiled);
  }, [packets]);

  const visibleUnfiledPackets = useMemo(() => {
    return unfiledPackets.slice(0, 8);
  }, [unfiledPackets]);

  const handleCopyPacket = async (pkt: ClientJobPacketGroup) => {
    const key = `pkt:${pkt.packetId}`;
    try {
      const fullText = formatJobPacketFullText(pkt);
      await navigator.clipboard.writeText(fullText);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2500);

      if (profile) {
        await logClientActivity(supabase, {
          userId: profile.id,
          userName: displayName,
          userEmail,
          actionType: "COPY_FULL_FORM",
          docType: pkt.jhaDoc?.docType || "jhas",
          sourceRecordId: pkt.packetId,
          docTitle: `${pkt.bridgeRefNumber} — ${pkt.title}`,
          details: `Copied full packet (${pkt.totalCount} forms, ${pkt.date})`,
        });
      }
    } catch (err) {
      console.error("Packet clipboard copy failed:", err);
    }
  };

  const handleViewPacketPdf = async (pkt: ClientJobPacketGroup) => {
    const key = `pkt:${pkt.packetId}`;
    setBusyPdfKey(key);
    try {
      await openClientJobPacketPdf(pkt);
      if (profile) {
        await logClientActivity(supabase, {
          userId: profile.id,
          userName: displayName,
          userEmail,
          actionType: "VIEW_PDF",
          docType: pkt.jhaDoc?.docType || "jhas",
          sourceRecordId: pkt.packetId,
          docTitle: `${pkt.bridgeRefNumber} — ${pkt.title}`,
          details: `Opened combined Job Packet PDF (${pkt.totalCount} forms, ${pkt.date})`,
        });
      }
    } catch (err) {
      console.error("Packet PDF preview failed:", err);
    } finally {
      setBusyPdfKey(null);
    }
  };

  const openFilePacketModal = (pkt: ClientJobPacketGroup) => {
    setFilingPacket(pkt);
    setPacketPermitsList(pkt.sharedReferences || []);
    setPacketRefInput("");
    setPacketNotes("");
    setFilingError(null);
  };

  const handleAddPermitRef = () => {
    const parsed = parsePermitReferences(packetRefInput);
    if (parsed.length === 0) return;
    setPacketPermitsList((prev) => Array.from(new Set([...prev, ...parsed])));
    setPacketRefInput("");
  };

  const handleRemovePermitRef = (target: string) => {
    setPacketPermitsList((prev) => prev.filter((item) => item !== target));
  };

  const handleConfirmPacketFiling = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!filingPacket || !profile) return;

    setIsFilingPacket(true);
    setFilingError(null);
    try {
      const pendingRefs = parsePermitReferences(packetRefInput);
      const allRefs = Array.from(new Set([...packetPermitsList, ...pendingRefs]));

      const res = await fileEntireJobPacket(supabase, {
        packet: filingPacket,
        nestleReferences: allRefs,
        notes: packetNotes,
        userId: profile.id,
        userName: displayName,
      });

      if (!res.success) {
        setFilingError(res.error || "Failed to mark packet as filed.");
        return;
      }

      setDocs((prev) =>
        prev.map((item) => {
          const updated = res.updatedFilings.get(item.key);
          return updated ? { ...item, filing: updated } : item;
        })
      );

      setStatusBanner(
        `Filed packet ${filingPacket.bridgeRefNumber} (${res.updatedFilings.size} form${
          res.updatedFilings.size === 1 ? "" : "s"
        } marked filed).`
      );
      setFilingPacket(null);
    } catch (err: any) {
      setFilingError(err?.message || "Unexpected error while filing packet.");
    } finally {
      setIsFilingPacket(false);
    }
  };

  const getPacketInventorySummary = (pkt: ClientJobPacketGroup) => {
    const counts = new Map<ClientDocType, number>();
    for (const doc of pkt.allDocs) {
      counts.set(doc.docType, (counts.get(doc.docType) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([dt, count]) => `${count} ${getShortDocLabel(dt)}`)
      .join(" · ");
  };

  return (
    <div className="space-y-6">
      {/* WELCOME HERO */}
      <section className="rounded-sm border border-slate-800 bg-[#0E131D] shadow-xl overflow-hidden">
        <div className="h-[2px] w-full bg-gradient-to-r from-[#117AE0] via-[#38bdf8] to-transparent" />
        <div className="p-6 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-[#38bdf8]">
                Interwest Mechanical Contractors • Host Safety Review
              </span>
              {profile?.nickname && (
                <span className="font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded-xs bg-[#117AE0]/15 border border-[#117AE0]/40 text-[#38bdf8]">
                  {profile.nickname}
                </span>
              )}
            </div>

            <h1 className="font-sans text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Welcome,{" "}
              {[profile?.first_name, profile?.last_name].filter(Boolean).join(" ") ||
                displayName}
            </h1>

            <p className="font-sans text-xs sm:text-sm text-slate-400 leading-relaxed">
              Review verified IMC permit packets, Job Hazard Analyses, equipment inspections, and monthly risk prediction audits for{" "}
              <strong className="text-slate-200">{siteLocation}</strong>.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5 shrink-0">
            <Link
              href="/client/documents"
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#117AE0] hover:bg-white hover:text-black text-white font-semibold text-xs rounded-sm transition-colors"
            >
              <FolderKanban className="w-4 h-4" />
              <span>Open Permit Workspace</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <Link
              href="/client/print"
              className="inline-flex items-center gap-2 px-4 py-2.5 border border-slate-700 hover:border-slate-500 bg-[#0A0E16] text-slate-200 hover:text-white font-semibold text-xs rounded-sm transition-colors"
            >
              <Printer className="w-4 h-4 text-slate-400" />
              <span>Print Center</span>
            </Link>
          </div>
        </div>
      </section>

      {statusBanner && (
        <div className="px-4 py-3 rounded-sm bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="text-emerald-200 hover:text-white cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPI STRIP */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-sm border border-slate-800 border-l-4 border-l-amber-400 bg-[#0E131D] p-5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-amber-300">
              Unfiled Packets
            </span>
            <Clock className="w-4 h-4 text-amber-400/80" />
          </div>
          <span className="font-mono text-3xl sm:text-4xl font-bold text-white mt-2 block tabular-nums">
            {loading ? "—" : stats.unfiledPackets}
          </span>
          <span className="font-sans text-[11px] text-slate-400 mt-1 block">
            {loading
              ? "Checking packet queue..."
              : `${stats.unfiledForms} form${stats.unfiledForms === 1 ? "" : "s"} awaiting entry`}
          </span>
        </div>

        <div className="rounded-sm border border-slate-800 border-l-4 border-l-emerald-500 bg-[#0E131D] p-5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-emerald-400">
              Filed Packets
            </span>
            <CheckCircle2 className="w-4 h-4 text-emerald-400/80" />
          </div>
          <span className="font-mono text-3xl sm:text-4xl font-bold text-white mt-2 block tabular-nums">
            {loading ? "—" : stats.filedPackets}
          </span>
          <span className="font-sans text-[11px] text-slate-400 mt-1 block">
            {loading
              ? "Synced across team"
              : `${stats.filedForms} of ${stats.totalForms} tracked forms logged`}
          </span>
        </div>

        <div className="rounded-sm border border-slate-800 bg-[#0E131D] p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-400">
                Completion Rate
              </span>
              <ShieldCheck className="w-4 h-4 text-[#38bdf8]" />
            </div>
            <span className="font-mono text-3xl sm:text-4xl font-bold text-[#38bdf8] mt-2 block tabular-nums">
              {loading ? "—" : `${stats.completionPct}%`}
            </span>
          </div>
          <div className="mt-2 space-y-1">
            <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#38bdf8] transition-all"
                style={{ width: `${loading ? 0 : stats.completionPct}%` }}
              />
            </div>
            <span className="font-sans text-[11px] text-slate-400 block">
              {stats.totalPackets} verified IMC packet{stats.totalPackets === 1 ? "" : "s"}
            </span>
          </div>
        </div>

        <div className="rounded-sm border border-slate-800 bg-[#0E131D] p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-400">
                Daily Briefing
              </span>
              <BookOpen className="w-4 h-4 text-slate-400" />
            </div>
            <p className="font-sans text-xs text-slate-300 mt-2 leading-relaxed">
              Review today&apos;s IMC crew safety topic in read-only observer mode.
            </p>
          </div>
          <button
            type="button"
            onClick={openObserverSafetyMeeting}
            className="mt-3 w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 bg-[#0A0E16] border border-slate-700 hover:border-[#38bdf8] text-slate-200 hover:text-white text-xs font-semibold rounded-sm transition-colors cursor-pointer"
          >
            <span>Open Briefing</span>
            <ExternalLink className="w-3.5 h-3.5 text-[#38bdf8]" />
          </button>
        </div>
      </section>

      {/* PRIORITY QUEUE: UNFILED IMC PERMIT PACKETS */}
      <section className="rounded-sm border border-slate-800 bg-[#0E131D] overflow-hidden shadow-xl">
        <div className="px-5 py-4 border-b border-slate-800 bg-[#0A0E16] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-sans text-base font-bold text-white">
              Unfiled IMC Packets Queue
            </h2>
            <p className="font-sans text-xs text-slate-400 mt-0.5">
              Verified permit packets awaiting entry into Nestlé&apos;s compliance system.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={openFormPreferences}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300 hover:text-white cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
              <span>
                Form Scope ({trackedDocTypes.length}/{ALL_CLIENT_DOC_TYPES.length})
              </span>
            </button>
            <Link
              href="/client/documents"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#38bdf8] hover:text-white"
            >
              <span>All Packets ({stats.totalPackets})</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>

        {loading ? (
          <div className="p-12 text-center font-mono text-xs uppercase tracking-widest text-slate-400 animate-pulse">
            Loading verified packets...
          </div>
        ) : visibleUnfiledPackets.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <CheckCircle2 className="w-7 h-7 text-emerald-400 mx-auto" />
            <p className="font-sans text-sm font-bold text-white">
              All Verified IMC Packets Are Filed
            </p>
            <p className="font-sans text-xs text-slate-400">
              Review, re-copy, or update any packet inside{" "}
              <Link href="/client/documents" className="text-[#38bdf8] hover:underline">
                Documents &amp; Filing
              </Link>
              .
            </p>
          </div>
        ) : (
          <>
            <div className="divide-y divide-slate-800/80">
              {visibleUnfiledPackets.map((pkt) => {
                const pktKey = `pkt:${pkt.packetId}`;
                const isReopened = pkt.jhaStatus === "REOPENED";

                return (
                  <div
                    key={pkt.packetId}
                    className="p-4 sm:px-6 border-l-4 border-l-amber-400/90 flex flex-col xl:flex-row xl:items-center justify-between gap-4 hover:bg-white/[0.02] transition-colors"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                        <span className="text-[#38bdf8] font-bold">{pkt.bridgeRefNumber}</span>
                        <span className="text-slate-600">•</span>
                        <span className="text-slate-400">{pkt.date}</span>
                        <span className="text-slate-600">•</span>
                        {isReopened ? (
                          <span className="inline-flex items-center gap-1 text-amber-300 font-bold uppercase text-[10px]">
                            <RotateCcw className="w-3 h-3" />
                            Reopened ({pkt.unfiledCount} New)
                          </span>
                        ) : (
                          <span className="text-amber-400 font-bold uppercase text-[10px]">
                            Unfiled ({pkt.filedCount}/{pkt.totalCount})
                          </span>
                        )}
                        {pkt.sharedReferences.map((ptw) => (
                          <span
                            key={ptw}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs bg-slate-900 border border-slate-700 text-[10px] text-cyan-200"
                          >
                            <Ticket className="w-3 h-3 text-cyan-400" />
                            PTW #{ptw}
                          </span>
                        ))}
                      </div>

                      <h3 className="font-sans text-base font-semibold text-white truncate">
                        {pkt.title}
                      </h3>

                      <p className="font-sans text-xs text-slate-400 truncate">
                        Sup: <strong className="text-slate-300">{pkt.supervisor || "IMC"}</strong>
                        <span className="mx-2 text-slate-600">|</span>
                        <span className="font-mono text-[11px] text-slate-300">
                          {pkt.totalCount} Form{pkt.totalCount === 1 ? "" : "s"}
                        </span>
                        <span className="mx-2 text-slate-600">•</span>
                        <span>{getPacketInventorySummary(pkt)}</span>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Link
                        href={`/client/documents?packet=${encodeURIComponent(pkt.packetId)}`}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-sm border border-slate-700 bg-[#0A0E16] hover:border-[#38bdf8] text-slate-200 hover:text-white transition-colors"
                      >
                        <span>Open Dossier</span>
                        <ArrowRight className="w-3.5 h-3.5 text-[#38bdf8]" />
                      </Link>

                      <button
                        type="button"
                        disabled={busyPdfKey === pktKey}
                        onClick={() => handleViewPacketPdf(pkt)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-sm border border-slate-800 bg-[#0A0E16] hover:border-slate-600 text-slate-300 hover:text-white cursor-pointer transition-colors disabled:opacity-50"
                      >
                        <FileText className="w-3.5 h-3.5 text-slate-400" />
                        <span>{busyPdfKey === pktKey ? "PDF..." : "PDF"}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCopyPacket(pkt)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-sm border border-slate-800 bg-[#0A0E16] hover:border-slate-600 text-slate-300 hover:text-white cursor-pointer transition-colors"
                      >
                        {copiedKey === pktKey ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                            <span className="text-emerald-300">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5 text-slate-400" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => openFilePacketModal(pkt)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-sm bg-emerald-500 hover:bg-emerald-400 text-black cursor-pointer transition-colors"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>
                          {pkt.isPartiallyFiled
                            ? `File ${pkt.unfiledCount} Left`
                            : "Mark Filed"}
                        </span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {unfiledPackets.length > visibleUnfiledPackets.length && (
              <div className="px-6 py-3 bg-[#0A0E16] border-t border-slate-800 flex items-center justify-between text-xs">
                <span className="text-slate-400">
                  Showing {visibleUnfiledPackets.length} of {unfiledPackets.length} unfiled packets
                </span>
                <Link
                  href="/client/documents"
                  className="inline-flex items-center gap-1 font-semibold text-[#38bdf8] hover:text-white"
                >
                  <span>Open Full Packet Workspace</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            )}
          </>
        )}
      </section>

      {/* PACKET FILING MODAL */}
      {filingPacket && profile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4"
          onClick={() => {
            if (!isFilingPacket) setFilingPacket(null);
          }}
        >
          <div
            className="w-full max-w-lg rounded-sm border border-emerald-500/50 bg-[#0E131D] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-[#0A0E16] border-b border-slate-800 flex items-start justify-between gap-3">
              <div>
                <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-emerald-400 block">
                  Nestlé Host Filing • {filingPacket.bridgeRefNumber}
                </span>
                <h3 className="font-sans text-base font-bold text-white mt-0.5">
                  File Entire Packet ({filingPacket.unfiledCount} Unfiled Form
                  {filingPacket.unfiledCount === 1 ? "" : "s"})
                </h3>
              </div>
              <button
                type="button"
                disabled={isFilingPacket}
                onClick={() => setFilingPacket(null)}
                className="text-slate-400 hover:text-white cursor-pointer disabled:opacity-40"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmPacketFiling} className="p-5 space-y-4">
              {filingError && (
                <div className="p-3 rounded-sm bg-red-500/15 border border-red-500/50 text-xs font-semibold text-red-300">
                  {filingError}
                </div>
              )}

              <div className="p-3 rounded-sm bg-[#080B11] border border-slate-800 space-y-0.5">
                <p className="font-sans text-xs font-semibold text-white">{filingPacket.title}</p>
                <p className="font-mono text-[11px] text-slate-400">
                  {filingPacket.date} • {filingPacket.supervisor || "IMC"} • {filingPacket.totalCount}{" "}
                  form{filingPacket.totalCount === 1 ? "" : "s"}
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-300 block">
                  Nestlé Permit / PTW Reference # (Optional)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={packetRefInput}
                    onChange={(e) => setPacketRefInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAddPermitRef();
                      }
                    }}
                    placeholder="e.g. PTW-2026-4812"
                    className="flex-1 px-3 py-2 rounded-sm bg-[#080B11] border border-slate-700 focus:border-[#38bdf8] text-xs text-white outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddPermitRef}
                    className="px-3 py-2 rounded-sm bg-slate-200 hover:bg-white text-xs font-bold text-black cursor-pointer"
                  >
                    + Add
                  </button>
                </div>

                {packetPermitsList.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {packetPermitsList.map((ref) => (
                      <span
                        key={ref}
                        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-xs bg-cyan-500/15 border border-cyan-400/40 font-mono text-[11px] font-bold text-cyan-200"
                      >
                        <Ticket className="w-3 h-3 text-cyan-400" />
                        {ref}
                        <button
                          type="button"
                          onClick={() => handleRemovePermitRef(ref)}
                          className="text-cyan-300 hover:text-white cursor-pointer"
                          aria-label={`Remove ${ref}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-300 block">
                  Filing Notes (Optional)
                </label>
                <textarea
                  rows={2}
                  value={packetNotes}
                  onChange={(e) => setPacketNotes(e.target.value)}
                  placeholder="Optional reference notes for your Nestlé compliance team..."
                  className="w-full px-3 py-2 rounded-sm bg-[#080B11] border border-slate-700 focus:border-[#38bdf8] text-xs text-white outline-none resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  disabled={isFilingPacket}
                  onClick={() => setFilingPacket(null)}
                  className="px-4 py-2 rounded-sm border border-slate-700 text-xs font-semibold text-slate-300 hover:text-white cursor-pointer disabled:opacity-40"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isFilingPacket}
                  className="px-4 py-2 rounded-sm bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-bold cursor-pointer transition-colors disabled:opacity-50"
                >
                  {isFilingPacket ? "Filing Packet..." : "Confirm & Mark Packet Filed"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

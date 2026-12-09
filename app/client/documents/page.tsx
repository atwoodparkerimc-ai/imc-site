"use client";

// app/client/documents/page.tsx
import { useEffect, useState, useMemo } from "react";
import { createClient } from "@/utils/supabase/client";
import { useClientPortal } from "../layout";
import {
  fetchClientPortalDocuments,
  upsertClientDocumentFiling,
  formatClientDocumentFullText,
  buildClientJobPackets,
  fileEntireJobPacket,
  parsePermitReferences,
  formatPermitReferences,
  formatJobPacketFullText,
  logClientActivity,
  CLIENT_DOC_TYPE_LABELS,
  ClientDocType,
  ClientNormalizedDocument,
  ClientJobPacketGroup,
} from "@/lib/db/clientOperations";
import {
  openSingleClientDocumentPdf,
  openClientJobPacketPdf,
} from "@/lib/reports/clientSingleDocPrint";
import ClientDigitalFormView from "@/components/client/ClientDigitalFormView";
import ClientFilingActionModal, {
  FilingModalMode,
} from "@/components/client/ClientFilingActionModal";
import { ALL_CLIENT_DOC_TYPES } from "@/components/client/ClientFormPreferencesModal";

export default function ClientDocumentsPage() {
  const [supabase] = useState(() => createClient());
  const {
    profile,
    userEmail,
    displayName,
    trackedDocTypes,
    openFormPreferences,
  } = useClientPortal();

  const [docs, setDocs] = useState<ClientNormalizedDocument[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  const [viewMode, setViewMode] = useState<"PACKETS" | "INDIVIDUAL">("PACKETS");
  const [expandedPacketIds, setExpandedPacketIds] = useState<Record<string, boolean>>({});
  const [packetTypeFilters, setPacketTypeFilters] = useState<Record<string, string>>({});

  const [filingPacket, setFilingPacket] = useState<ClientJobPacketGroup | null>(null);
  const [packetPermitsList, setPacketPermitsList] = useState<string[]>([]);
  const [packetRefInput, setPacketRefInput] = useState<string>("");
  const [packetNotesInput, setPacketNotesInput] = useState<string>("");
  const [isFilingPacket, setIsFilingPacket] = useState<boolean>(false);

  const [statusFilter, setStatusFilter] = useState<"ALL" | "UNFILED" | "FILED">("UNFILED");
  const [typeFilter, setTypeFilter] = useState<"ALL" | ClientDocType>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [includeUntracked, setIncludeUntracked] = useState<boolean>(false);

  const [actionModalDoc, setActionModalDoc] = useState<ClientNormalizedDocument | null>(null);
  const [actionModalMode, setActionModalMode] = useState<FilingModalMode>("QUICK_FILE");

  const [activeDoc, setActiveDoc] = useState<ClientNormalizedDocument | null>(null);
  const [editIsFiled, setEditIsFiled] = useState<boolean>(true);
  const [editReference, setEditReference] = useState<string>("");
  const [editNotes, setEditNotes] = useState<string>("");
  const [isSavingFiling, setIsSavingFiling] = useState<boolean>(false);
  const [modalFeedback, setModalFeedback] = useState<string | null>(null);
  const [confirmDigitalEditOpen, setConfirmDigitalEditOpen] = useState<boolean>(false);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [busyPdfKey, setBusyPdfKey] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      try {
        const items = await fetchClientPortalDocuments(supabase, profile?.location || "Nestle Springville");
        setDocs(items);
      } catch (err) {
        console.error("Failed to load client documents:", err);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [supabase]);

  const scopedDocs = useMemo(() => {
    if (includeUntracked || typeFilter !== "ALL") return docs;
    return docs.filter((d) => trackedDocTypes.includes(d.docType));
  }, [docs, trackedDocTypes, includeUntracked, typeFilter]);

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedDocs.filter((doc) => {
      const isFiled = Boolean(doc.filing?.is_filed);
      if (statusFilter === "UNFILED" && isFiled) return false;
      if (statusFilter === "FILED" && !isFiled) return false;
      if (typeFilter !== "ALL" && doc.docType !== typeFilter) return false;

      if (q) {
        const haystack = [
          doc.bridgeRefNumber || "",
          doc.title,
          doc.subtitle,
          doc.date,
          doc.docTypeLabel,
          doc.filing?.nestle_reference || "",
          doc.filing?.notes || "",
          doc.filing?.filed_by_name || "",
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [scopedDocs, statusFilter, typeFilter, searchQuery]);

  const { filteredPackets, standaloneFilteredDocs } = useMemo(() => {
    const { packets, standaloneDocs } = buildClientJobPackets(docs);
    const q = searchQuery.trim().toLowerCase();

    const matchingPackets = packets.filter((pkt) => {
      if (statusFilter === "UNFILED" && pkt.isFullyFiled) return false;
      if (statusFilter === "FILED" && !pkt.isFullyFiled) return false;

      if (q) {
        const blob = [
          pkt.bridgeRefNumber,
          pkt.title,
          pkt.date,
          pkt.supervisor,
          pkt.sharedReference,
          ...pkt.allDocs.map((d) => `${d.bridgeRefNumber || ""} ${d.title} ${d.subtitle}`),
        ]
          .join(" ")
          .toLowerCase();
        if (!blob.includes(q)) return false;
      }
      return true;
    });

    const matchingStandalone = standaloneDocs.filter((doc) => {
      const isFiled = Boolean(doc.filing?.is_filed);
      if (statusFilter === "UNFILED" && isFiled) return false;
      if (statusFilter === "FILED" && !isFiled) return false;
      if (q) {
        const blob = `${doc.bridgeRefNumber || ""} ${doc.title} ${doc.subtitle} ${doc.date}`.toLowerCase();
        if (!blob.includes(q)) return false;
      }
      return true;
    });

    return {
      filteredPackets: matchingPackets,
      standaloneFilteredDocs: matchingStandalone,
    };
  }, [docs, statusFilter, searchQuery]);

  const counts = useMemo(() => {
    const filed = scopedDocs.filter((d) => d.filing?.is_filed).length;
    return {
      all: scopedDocs.length,
      filed,
      unfiled: scopedDocs.length - filed,
    };
  }, [scopedDocs]);

  const handleOpenDigitalViewer = async (doc: ClientNormalizedDocument) => {
    setActiveDoc(doc);
    setEditIsFiled(doc.filing ? doc.filing.is_filed : true);
    setEditReference(doc.filing?.nestle_reference || "");
    setEditNotes(doc.filing?.notes || "");
    setModalFeedback(null);
    setConfirmDigitalEditOpen(false);

    if (profile) {
      await logClientActivity(supabase, {
        userId: profile.id,
        userName: displayName,
        userEmail,
        actionType: "VIEW_DIGITAL",
        docType: doc.docType,
        sourceRecordId: doc.sourceId,
        docTitle: doc.title,
        details: `Opened digital view (${doc.date})`,
      });
    }
  };

  const handleCopyFullForm = async (doc: ClientNormalizedDocument) => {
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
          details: `Copied full form text (${doc.date})`,
        });
      }
    } catch (err) {
      console.error("Clipboard copy failed:", err);
    }
  };

  const handleCopyFullPacket = async (pkt: ClientJobPacketGroup) => {
    try {
      const fullText = formatJobPacketFullText(pkt);
      await navigator.clipboard.writeText(fullText);
      setCopiedKey(`pkt:${pkt.packetId}`);
      setTimeout(() => setCopiedKey(null), 2500);

      if (profile) {
        await logClientActivity(supabase, {
          userId: profile.id,
          userName: displayName,
          userEmail,
          actionType: "COPY_FULL_FORM",
          docType: "jhas",
          sourceRecordId: pkt.packetId,
          docTitle: `${pkt.bridgeRefNumber} — ${pkt.title}`,
          details: `Copied entire Job Packet (${pkt.totalCount} forms, ${pkt.date})`,
        });
      }
    } catch (err) {
      console.error("Packet clipboard copy failed:", err);
    }
  };

  const handleViewPdf = async (doc: ClientNormalizedDocument) => {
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
      console.error("PDF generation failed:", err);
    } finally {
      setBusyPdfKey(null);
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
          docType: "jhas",
          sourceRecordId: pkt.packetId,
          docTitle: `${pkt.bridgeRefNumber} — ${pkt.title}`,
          details: `Opened combined Job Packet PDF (${pkt.totalCount} forms, ${pkt.date})`,
        });
      }
    } catch (err) {
      console.error("Packet PDF generation failed:", err);
    } finally {
      setBusyPdfKey(null);
    }
  };

  const openPacketPermitModal = (pkt: ClientJobPacketGroup) => {
    setFilingPacket(pkt);
    setPacketPermitsList(parsePermitReferences(pkt.sharedReferences || pkt.sharedReference));
    setPacketRefInput("");
    setPacketNotesInput("");
  };

  const handleAddPermitToPacketList = () => {
    const incoming = parsePermitReferences(packetRefInput);
    if (incoming.length === 0) return;
    setPacketPermitsList((prev) => parsePermitReferences([...prev, ...incoming]));
    setPacketRefInput("");
  };

  const handleRemovePermitFromPacketList = (target: string) => {
    setPacketPermitsList((prev) => prev.filter((item) => item !== target));
  };

  const handleConfirmPacketFiling = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!filingPacket || !profile) return;

    const finalPermits = parsePermitReferences([
      ...packetPermitsList,
      ...parsePermitReferences(packetRefInput),
    ]);
    const formattedPermits = formatPermitReferences(finalPermits);

    setIsFilingPacket(true);
    const res = await fileEntireJobPacket(supabase, {
      packet: filingPacket,
      nestleReferences: finalPermits,
      notes: packetNotesInput,
      userId: profile.id,
      userName: displayName,
      syncAllDocs: true,
    });
    setIsFilingPacket(false);

    if (!res.success) {
      alert("Error filing Job Packet: " + res.error);
      return;
    }

    setDocs((prev) =>
      prev.map((d) => {
        const updated = res.updatedFilings.get(d.key);
        if (updated) return { ...d, filing: updated };
        if (d.docType === "jhas" && (d.rawRecord?.host_packet_id === filingPacket.packetId || d.sourceId === filingPacket.packetId)) {
          return {
            ...d,
            rawRecord: {
              ...d.rawRecord,
              host_permit_packets: d.rawRecord?.host_permit_packets
                ? { ...d.rawRecord.host_permit_packets, host_permit_ref: formattedPermits }
                : d.rawRecord?.host_permit_packets,
            },
          };
        }
        return d;
      })
    );

    await logClientActivity(supabase, {
      userId: profile.id,
      userName: displayName,
      userEmail,
      actionType: "UPDATE_FILING",
      docType: "jhas",
      sourceRecordId: filingPacket.packetId,
      docTitle: `${filingPacket.bridgeRefNumber} — ${filingPacket.title}`,
      details: `Updated Job Packet Permits (${filingPacket.totalCount} forms)${formattedPermits ? ` • Permits (${finalPermits.length}): ${formattedPermits}` : ""}`,
    });

    setFilingPacket(null);
    setPacketPermitsList([]);
    setPacketRefInput("");
    setPacketNotesInput("");
  };

  const executeSaveFilingDetails = async () => {
    if (!activeDoc || !profile) return;

    setIsSavingFiling(true);
    setModalFeedback(null);
    setConfirmDigitalEditOpen(false);

    try {
      const res = await upsertClientDocumentFiling(supabase, {
        docType: activeDoc.docType,
        sourceRecordId: activeDoc.sourceId,
        docDate: activeDoc.date,
        docTitle: activeDoc.title,
        isFiled: editIsFiled,
        nestleReference: editReference,
        notes: editNotes,
        userId: profile.id,
        userName: displayName,
      });

      if (!res.success || !res.data) {
        setModalFeedback(`Error: ${res.error || "Could not save filing status."}`);
        return;
      }

      const updatedDoc: ClientNormalizedDocument = {
        ...activeDoc,
        filing: res.data,
      };

      setDocs((prev) => prev.map((d) => (d.key === activeDoc.key ? updatedDoc : d)));
      setActiveDoc(updatedDoc);
      setModalFeedback(
        editIsFiled
          ? "Saved! Shared status updated for all Nestlé representatives."
          : "Document reverted to Unfiled and returned to the queue."
      );

      await logClientActivity(supabase, {
        userId: profile.id,
        userName: displayName,
        userEmail,
        actionType: "UPDATE_FILING",
        docType: activeDoc.docType,
        sourceRecordId: activeDoc.sourceId,
        docTitle: activeDoc.title,
        details: `${editIsFiled ? "Filed" : "Unfiled"}${
          editReference.trim() ? ` • Ref: ${editReference.trim()}` : ""
        }`,
      });
    } finally {
      setIsSavingFiling(false);
    }
  };

  const handleSaveFilingFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDoc) return;

    if (activeDoc.filing?.is_filed) {
      setConfirmDigitalEditOpen(true);
      return;
    }

    await executeSaveFilingDetails();
  };

  return (
    <div className="space-y-6">
      <div className="border border-slate-800 bg-[#131720] p-5 sm:p-6 rounded-sm space-y-4 relative overflow-hidden">
        <div className="absolute top-0 left-0 w-full h-[3px] bg-[#117AE0]" />
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <span className="text-[10px] font-black uppercase tracking-widest text-[#38bdf8]">
              Bridge-Site V2 • Grouped Job Packets &amp; Nestlé Filing Tracker
            </span>
            <h1 className="text-xl sm:text-3xl font-black uppercase tracking-tight text-white mt-0.5">
              IMC Safety Job Packets &amp; Audits
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex bg-[#0F1115] p-1 border border-slate-800 rounded-sm">
              <button
                type="button"
                onClick={() => setViewMode("PACKETS")}
                className={`px-3 py-1.5 text-xs font-black uppercase rounded-xs cursor-pointer transition-colors ${
                  viewMode === "PACKETS"
                    ? "bg-[#117AE0] text-white"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                📦 Job Packets ({filteredPackets.length})
              </button>
              <button
                type="button"
                onClick={() => setViewMode("INDIVIDUAL")}
                className={`px-3 py-1.5 text-xs font-black uppercase rounded-xs cursor-pointer transition-colors ${
                  viewMode === "INDIVIDUAL"
                    ? "bg-[#117AE0] text-white"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                📄 Individual Forms ({counts.all})
              </button>
            </div>

            <div className="flex flex-wrap gap-1 bg-[#0F1115] p-1 border border-slate-800 rounded-sm">
              <button
                type="button"
                onClick={() => setStatusFilter("UNFILED")}
                className={`px-3 py-1.5 text-xs font-black uppercase rounded-xs cursor-pointer transition-colors ${
                  statusFilter === "UNFILED"
                    ? "bg-amber-500 text-black"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Unfiled ({counts.unfiled})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter("FILED")}
                className={`px-3 py-1.5 text-xs font-black uppercase rounded-xs cursor-pointer transition-colors ${
                  statusFilter === "FILED"
                    ? "bg-emerald-500 text-black"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Filed ({counts.filed})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter("ALL")}
                className={`px-3 py-1.5 text-xs font-black uppercase rounded-xs cursor-pointer transition-colors ${
                  statusFilter === "ALL"
                    ? "bg-slate-700 text-white"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                All ({counts.all})
              </button>
            </div>
          </div>
        </div>

        <div className={`grid grid-cols-1 ${viewMode === "INDIVIDUAL" ? "md:grid-cols-2" : ""} gap-3 pt-2 border-t border-slate-800`}>
          {viewMode === "INDIVIDUAL" && (
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as any)}
              className="w-full min-h-[42px] px-3 bg-[#0F1115] border border-slate-800 text-xs font-bold uppercase text-white rounded-sm outline-none focus:border-[#117AE0]"
            >
              <option value="ALL">
                -- {includeUntracked ? "All Document Types" : "All Tracked Form Types"} ({counts.all}) --
              </option>
              {(Object.keys(CLIENT_DOC_TYPE_LABELS) as ClientDocType[]).map((key) => (
                <option key={key} value={key}>
                  {CLIENT_DOC_TYPE_LABELS[key]}
                </option>
              ))}
            </select>
          )}

          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by JHA-YYYYMMDD-Seq, job title, worker, equipment #, date, or Nestlé Permit #..."
            className="w-full min-h-[42px] px-3.5 bg-[#0F1115] border border-slate-800 text-xs text-white rounded-sm outline-none focus:border-[#117AE0]"
          />
        </div>

        {viewMode === "INDIVIDUAL" && trackedDocTypes.length < ALL_CLIENT_DOC_TYPES.length && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80 text-[11px]">
            <span className="text-slate-400">
              Showing your <strong className="text-white">{trackedDocTypes.length}</strong> of{" "}
              {ALL_CLIENT_DOC_TYPES.length} selected form types.
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setIncludeUntracked((prev) => !prev)}
                className="font-bold uppercase text-[#38bdf8] hover:text-white underline cursor-pointer"
              >
                {includeUntracked
                  ? "Hide Untracked Forms"
                  : `Temporarily Show All ${ALL_CLIENT_DOC_TYPES.length} Types`}
              </button>
              <button
                type="button"
                onClick={openFormPreferences}
                className="font-bold uppercase text-amber-300 hover:text-white underline cursor-pointer"
              >
                ⚙ Edit Preferences
              </button>
            </div>
          </div>
        )}
      </div>

      {viewMode === "PACKETS" && (
        <div className="space-y-4">
          {loading ? (
            <div className="border border-slate-800 bg-[#131720] p-12 text-center text-xs text-slate-400 animate-pulse rounded-sm">
              ASSEMBLING VERIFIED JOB PACKETS...
            </div>
          ) : filteredPackets.length === 0 ? (
            <div className="border border-slate-800 bg-[#131720] p-12 text-center text-xs text-slate-400 uppercase font-bold rounded-sm">
              [ No matching Job Packets found for the current filters ]
            </div>
          ) : (
            filteredPackets.map((pkt) => {
              const isExpanded = Boolean(expandedPacketIds[pkt.packetId]);
              const pktCopyKey = `pkt:${pkt.packetId}`;
              const activeDocTypeFilter = packetTypeFilters[pkt.packetId] || "ALL";

              // Compute date span and grouped form-type breakdown counts
              const allDates = pkt.allDocs.map((d) => d.date).filter(Boolean).sort();
              const startDate = allDates[0] || pkt.date;
              const endDate = allDates[allDates.length - 1] || pkt.date;
              const dateRangeText = startDate === endDate ? startDate : `${startDate} → ${endDate}`;

              const childTypeGroups = new Map<string, { label: string; count: number; pill: string }>();
              const pillStyles: Record<string, string> = {
                tool_checks: "bg-cyan-500/15 border-cyan-500/40 text-cyan-300",
                forklifts: "bg-amber-500/15 border-amber-500/40 text-amber-300",
                scissor_lifts: "bg-purple-500/15 border-purple-500/40 text-purple-300",
                boom_lifts: "bg-indigo-500/15 border-indigo-500/40 text-indigo-300",
                ladders: "bg-emerald-500/15 border-emerald-500/40 text-emerald-300",
                fall_protection: "bg-rose-500/15 border-rose-500/40 text-rose-300",
                grinder_audits: "bg-orange-500/15 border-orange-500/40 text-orange-300",
              };

              for (const c of pkt.children) {
                const prev = childTypeGroups.get(c.docType);
                if (prev) {
                  prev.count += 1;
                } else {
                  childTypeGroups.set(c.docType, {
                    label: c.docTypeLabel,
                    count: 1,
                    pill: pillStyles[c.docType] || "bg-cyan-500/10 border-cyan-500/30 text-cyan-300",
                  });
                }
              }

              const isImcSignedActive = pkt.imcSignoff?.status === "ACTIVE";
              const isReopenedPacket = Boolean(pkt.reopenReason) || pkt.isPartiallyFiled;
              const drawerDocs =
                activeDocTypeFilter === "UNFILED_ONLY"
                  ? pkt.allDocs.filter((d) => !d.filing?.is_filed)
                  : activeDocTypeFilter === "ALL"
                  ? pkt.allDocs
                  : pkt.allDocs.filter((d) => d.docType === activeDocTypeFilter);

              return (
                <div
                  key={pkt.packetId}
                  className={`border rounded-sm bg-[#131720] overflow-hidden shadow-xl ${
                    pkt.isFullyFiled ? "border-emerald-500/40" : "border-slate-800"
                  }`}
                >
                  <div className="p-4 sm:p-5 bg-[#0F1115] flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2.5 py-0.5 text-xs font-black uppercase rounded-xs bg-[#117AE0]/20 border border-[#117AE0] text-[#38bdf8]">
                          {pkt.bridgeRefNumber}
                        </span>

                        {pkt.isFullyFiled ? (
                          <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-xs bg-emerald-500/15 border border-emerald-500/40 text-emerald-300">
                            ✓ Packet Filed ({pkt.filedCount}/{pkt.totalCount})
                          </span>
                        ) : pkt.isPartiallyFiled ? (
                          <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-xs bg-cyan-500/20 border border-cyan-400/50 text-cyan-200">
                            🔄 Reopened • {pkt.unfiledCount} New Unfiled ({pkt.filedCount} Already Filed)
                          </span>
                        ) : (
                          <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-xs bg-amber-500/15 border border-amber-500/40 text-amber-300">
                            Unfiled ({pkt.filedCount}/{pkt.totalCount} Filed)
                          </span>
                        )}

                        {(pkt.sharedReferences || []).map((permitRef) => (
                          <span
                            key={permitRef}
                            className="text-[10px] font-black uppercase px-2 py-0.5 rounded-xs bg-amber-500/15 border border-amber-400/50 text-amber-200"
                          >
                            🎫 PTW #{permitRef}
                          </span>
                        ))}

                        {(pkt as any).isMonthlyAuditPacket ? (
                          <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-xs bg-purple-500/20 border border-purple-400/50 text-purple-200">
                            ✓ Monthly Audit Bundle
                          </span>
                        ) : isImcSignedActive ? (
                          <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-xs bg-emerald-500/20 border border-emerald-400/50 text-emerald-300">
                            ✓ IMC Signed Off ({pkt.imcSignoff?.signedOffByName})
                          </span>
                        ) : isReopenedPacket ? (
                          <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-xs bg-amber-500/20 border border-amber-400/50 text-amber-200">
                            ⚠ Reopened — Pending IMC Re-Signoff
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-xs bg-slate-800 border border-slate-700 text-slate-300">
                            ⏳ In Progress (Pending IMC Sign-Off)
                          </span>
                        )}

                        <span className="px-2 py-0.5 text-[10px] font-bold bg-slate-900 border border-slate-700 text-slate-300 rounded-xs">
                          📅 {dateRangeText}
                        </span>
                        <span className="text-xs text-slate-400">
                          • Sup: <strong className="text-white">{pkt.supervisor}</strong>
                        </span>
                      </div>

                      <h2 className="text-base sm:text-lg font-black uppercase text-white">
                        {pkt.title}
                      </h2>

                      {isReopenedPacket && pkt.reopenReason && (
                        <div className="px-2.5 py-1 rounded-xs bg-cyan-500/10 border border-cyan-500/40 text-xs text-cyan-200">
                          <strong>🔄 Change Order / Reopen Notice{pkt.reopenedByName ? ` (${pkt.reopenedByName})` : ""}:</strong> {pkt.reopenReason}
                        </div>
                      )}

                      {/* Clean Scannable Form-Type Breakdown Pills */}
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {((pkt as any).jhaDocs || [pkt.jhaDoc]).map((jDoc: any) => (
                          <span
                            key={jDoc.key}
                            className="text-[10px] font-black uppercase px-2 py-0.5 rounded-xs bg-[#117AE0]/20 border border-[#117AE0]/50 text-[#38bdf8]"
                          >
                            {jDoc.bridgeRefNumber} ({jDoc.rosterCount || 0} Crew)
                          </span>
                        ))}
                        <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-xs bg-slate-800 border border-slate-700 text-white">
                          📦 {pkt.children.length} Linked Inspection{pkt.children.length === 1 ? "" : "s"}
                        </span>
                        {Array.from(childTypeGroups.entries()).map(([docType, meta]) => (
                          <span
                            key={docType}
                            className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-xs border ${meta.pill}`}
                          >
                            {meta.count} {meta.label}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {!pkt.isFullyFiled ? (
                        <button
                          type="button"
                          onClick={() => openPacketPermitModal(pkt)}
                          className="px-3.5 py-2 text-[11px] font-black uppercase rounded-sm bg-emerald-500 hover:bg-white text-black cursor-pointer transition-colors"
                        >
                          {pkt.isPartiallyFiled
                            ? `✓ File ${pkt.unfiledCount} New Form${pkt.unfiledCount === 1 ? "" : "s"} & Permits`
                            : `✓ File Packet & Add Permits (${pkt.totalCount})`}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openPacketPermitModal(pkt)}
                          className="px-3.5 py-2 text-[11px] font-black uppercase rounded-sm border border-amber-400/60 bg-amber-500/15 hover:bg-amber-400 hover:text-black text-amber-200 cursor-pointer transition-colors"
                        >
                          + Add / Manage Permits ({(pkt.sharedReferences || []).length})
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={busyPdfKey === pktCopyKey}
                        onClick={() => handleViewPacketPdf(pkt)}
                        className="px-3.5 py-2 text-[11px] font-black uppercase rounded-sm bg-[#117AE0] hover:bg-white hover:text-black text-white cursor-pointer transition-colors disabled:opacity-50"
                      >
                        {busyPdfKey === pktCopyKey ? "Building Packet PDF..." : "📄 Packet PDF ↗"}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCopyFullPacket(pkt)}
                        className="px-3 py-2 text-[11px] font-black uppercase rounded-sm border border-slate-700 bg-[#131720] hover:border-[#38bdf8] text-slate-200 cursor-pointer transition-colors"
                      >
                        {copiedKey === pktCopyKey ? "✓ Copied Packet" : "📋 Copy Full Packet"}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedPacketIds((prev) => ({
                            ...prev,
                            [pkt.packetId]: !prev[pkt.packetId],
                          }))
                        }
                        className="px-3 py-2 text-[11px] font-black uppercase rounded-sm border border-slate-700 bg-[#131720] hover:border-white text-slate-200 cursor-pointer"
                      >
                        {isExpanded ? "▲ Hide Forms" : `▼ Inspect ${pkt.totalCount} Forms`}
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="border-t border-slate-800 bg-[#131720]">
                      {/* Form-Type Filter Strip inside Drawer */}
                      <div className="p-3 sm:px-6 bg-[#0F1115]/70 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                          Showing {drawerDocs.length} of {pkt.totalCount} Packet Documents
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {pkt.unfiledCount > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setPacketTypeFilters((prev) => ({
                                  ...prev,
                                  [pkt.packetId]: "UNFILED_ONLY",
                                }))
                              }
                              className={`px-2.5 py-1 text-[10px] font-black uppercase rounded-xs border cursor-pointer ${
                                activeDocTypeFilter === "UNFILED_ONLY"
                                  ? "bg-amber-400 text-black border-amber-400"
                                  : "bg-amber-500/15 text-amber-300 border-amber-500/40 hover:text-white"
                              }`}
                            >
                              Unfiled Only ({pkt.unfiledCount})
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setPacketTypeFilters((prev) => ({ ...prev, [pkt.packetId]: "ALL" }))
                            }
                            className={`px-2.5 py-1 text-[10px] font-black uppercase rounded-xs border cursor-pointer ${
                              activeDocTypeFilter === "ALL"
                                ? "bg-white text-black border-white"
                                : "bg-[#0F1115] text-slate-400 border-slate-700 hover:text-white"
                            }`}
                          >
                            All ({pkt.totalCount})
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setPacketTypeFilters((prev) => ({ ...prev, [pkt.packetId]: "jhas" }))
                            }
                            className={`px-2.5 py-1 text-[10px] font-black uppercase rounded-xs border cursor-pointer ${
                              activeDocTypeFilter === "jhas"
                                ? "bg-[#117AE0] text-white border-[#117AE0]"
                                : "bg-[#0F1115] text-slate-300 border-slate-700 hover:text-white"
                            }`}
                          >
                            JHA (1)
                          </button>
                          {Array.from(childTypeGroups.entries()).map(([docType, meta]) => (
                            <button
                              key={docType}
                              type="button"
                              onClick={() =>
                                setPacketTypeFilters((prev) => ({
                                  ...prev,
                                  [pkt.packetId]: docType,
                                }))
                              }
                              className={`px-2.5 py-1 text-[10px] font-black uppercase rounded-xs border cursor-pointer ${
                                activeDocTypeFilter === docType
                                  ? "bg-[#117AE0] text-white border-[#117AE0]"
                                  : "bg-[#0F1115] text-slate-300 border-slate-700 hover:text-white"
                              }`}
                            >
                              {meta.label} ({meta.count})
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="max-h-[32rem] overflow-y-auto divide-y divide-slate-800">
                        {drawerDocs.map((doc) => {
                        const isFiled = Boolean(doc.filing?.is_filed);
                        return (
                          <div
                            key={doc.key}
                            className="p-3.5 sm:px-6 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-white/[0.02]"
                          >
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-xs bg-slate-800 text-cyan-300">
                                  {doc.bridgeRefNumber}
                                </span>
                                {isFiled ? (
                                  <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-xs bg-emerald-500/15 border border-emerald-500/40 text-emerald-300">
                                    ✓ Filed
                                  </span>
                                ) : (
                                  <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-xs bg-amber-500/15 border border-amber-500/40 text-amber-300">
                                    Unfiled
                                  </span>
                                )}
                                <span className="text-xs font-black uppercase text-white">
                                  {doc.title}
                                </span>
                              </div>
                              <p className="text-xs text-slate-400">{doc.subtitle}</p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleOpenDigitalViewer(doc)}
                                className="px-3 py-1.5 text-[11px] font-black uppercase rounded-sm bg-[#117AE0] hover:bg-white hover:text-black text-white cursor-pointer"
                              >
                                👁 Digital View
                              </button>
                              <button
                                type="button"
                                disabled={busyPdfKey === doc.key}
                                onClick={() => handleViewPdf(doc)}
                                className="px-3 py-1.5 text-[11px] font-black uppercase rounded-sm border border-slate-700 bg-[#0F1115] hover:border-white text-slate-200 cursor-pointer"
                              >
                                {busyPdfKey === doc.key ? "PDF..." : "📄 PDF"}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCopyFullForm(doc)}
                                className="px-3 py-1.5 text-[11px] font-black uppercase rounded-sm border border-slate-700 bg-[#0F1115] hover:border-[#38bdf8] text-slate-200 cursor-pointer"
                              >
                                {copiedKey === doc.key ? "✓ Copied" : "📋 Copy"}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}

          {standaloneFilteredDocs.length > 0 && (
            <div className="border border-slate-800 bg-[#131720] rounded-sm overflow-hidden shadow-xl">
              <div className="p-4 sm:px-6 bg-[#0F1115] border-b border-slate-800">
                <h3 className="text-xs sm:text-sm font-black uppercase text-slate-200">
                  Standalone &amp; Monthly Safety Packet Records ({standaloneFilteredDocs.length})
                </h3>
              </div>
              <div className="divide-y divide-slate-800">
                {standaloneFilteredDocs.map((doc) => {
                  const isFiled = Boolean(doc.filing?.is_filed);
                  return (
                    <div
                      key={doc.key}
                      className="p-4 sm:px-6 flex flex-col xl:flex-row xl:items-center justify-between gap-4 hover:bg-white/[0.02]"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-xs bg-slate-800 text-cyan-300">
                            {doc.bridgeRefNumber}
                          </span>
                          {isFiled ? (
                            <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-xs bg-emerald-500/15 border border-emerald-500/40 text-emerald-300">
                              ✓ Filed
                            </span>
                          ) : (
                            <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-xs bg-amber-500/15 border border-amber-500/40 text-amber-300">
                              Unfiled
                            </span>
                          )}
                          <span className="text-xs font-bold text-slate-400">{doc.date}</span>
                        </div>
                        <h4 className="text-sm font-black uppercase text-white truncate">
                          {doc.title}
                        </h4>
                        <p className="text-xs text-slate-400 truncate">{doc.subtitle}</p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setActionModalDoc(doc);
                            setActionModalMode(isFiled ? "EDIT_OR_UNFILE" : "QUICK_FILE");
                          }}
                          className="px-3.5 py-2 text-[11px] font-black uppercase rounded-sm bg-emerald-500 hover:bg-white text-black cursor-pointer"
                        >
                          {isFiled ? "✎ Edit / Unfile" : "✓ Mark Filed"}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenDigitalViewer(doc)}
                          className="px-3.5 py-2 text-[11px] font-black uppercase rounded-sm bg-[#117AE0] hover:bg-white hover:text-black text-white cursor-pointer"
                        >
                          👁 Digital View
                        </button>
                        <button
                          type="button"
                          disabled={busyPdfKey === doc.key}
                          onClick={() => handleViewPdf(doc)}
                          className="px-3 py-2 text-[11px] font-black uppercase rounded-sm border border-slate-700 bg-[#0F1115] hover:border-white text-slate-200 cursor-pointer"
                        >
                          {busyPdfKey === doc.key ? "Rendering..." : "📄 View PDF"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {viewMode === "INDIVIDUAL" && (
        <div className="border border-slate-800 bg-[#131720] rounded-sm overflow-hidden shadow-xl">
          {loading ? (
            <div className="p-12 text-center text-xs text-slate-400 animate-pulse">
              LOADING VERIFIED IMC RECORDS...
            </div>
          ) : filteredDocs.length === 0 ? (
            <div className="p-12 text-center text-xs text-slate-400 uppercase font-bold">
              [ No matching records found for the current filters ]
            </div>
          ) : (
            <div className="divide-y divide-slate-800">
              {filteredDocs.map((doc) => {
                const isFiled = Boolean(doc.filing?.is_filed);
                return (
                  <div
                    key={doc.key}
                    className="p-4 sm:px-6 flex flex-col xl:flex-row xl:items-center justify-between gap-4 hover:bg-white/[0.02]"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        {doc.bridgeRefNumber && (
                          <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-xs bg-slate-800 text-cyan-300">
                            {doc.bridgeRefNumber}
                          </span>
                        )}
                        {isFiled ? (
                          <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-xs bg-emerald-500/15 border border-emerald-500/40 text-emerald-300">
                            ✓ Filed{doc.filing?.nestle_reference ? ` • Ref #${doc.filing.nestle_reference}` : ""}
                          </span>
                        ) : (
                          <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-xs bg-amber-500/15 border border-amber-500/40 text-amber-300">
                            Unfiled
                          </span>
                        )}

                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-xs bg-slate-800 text-slate-300">
                          {doc.docTypeLabel}
                        </span>

                        <span className="text-xs font-bold text-slate-400">{doc.date}</span>
                      </div>

                      <h2 className="text-sm sm:text-base font-black uppercase text-white truncate">
                        {doc.title}
                      </h2>
                      <p className="text-xs text-slate-400 truncate">{doc.subtitle}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {isFiled ? (
                        <button
                          type="button"
                          onClick={() => {
                            setActionModalDoc(doc);
                            setActionModalMode("EDIT_OR_UNFILE");
                          }}
                          className="px-3.5 py-2 text-[11px] font-black uppercase rounded-sm border border-amber-500/50 bg-amber-500/15 hover:bg-amber-400 text-amber-300 hover:text-black cursor-pointer transition-colors"
                        >
                          ✎ Edit / Unfile
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setActionModalDoc(doc);
                            setActionModalMode("QUICK_FILE");
                          }}
                          className="px-3.5 py-2 text-[11px] font-black uppercase rounded-sm bg-emerald-500 hover:bg-white text-black cursor-pointer transition-colors"
                        >
                          ✓ Mark Filed
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleOpenDigitalViewer(doc)}
                        className="px-3.5 py-2 text-[11px] font-black uppercase rounded-sm bg-[#117AE0] hover:bg-white hover:text-black text-white cursor-pointer transition-colors"
                      >
                        👁 Digital View
                      </button>

                      <button
                        type="button"
                        disabled={busyPdfKey === doc.key}
                        onClick={() => handleViewPdf(doc)}
                        className="px-3 py-2 text-[11px] font-black uppercase rounded-sm border border-slate-700 bg-[#0F1115] hover:border-white text-slate-200 cursor-pointer transition-colors disabled:opacity-50"
                      >
                        {busyPdfKey === doc.key ? "Rendering PDF..." : "📄 View PDF"}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCopyFullForm(doc)}
                        className="px-3 py-2 text-[11px] font-black uppercase rounded-sm border border-slate-700 bg-[#0F1115] hover:border-[#38bdf8] text-slate-200 cursor-pointer transition-colors"
                      >
                        {copiedKey === doc.key ? "✓ Copied Full Form" : "📋 Copy Full Form"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {filingPacket && (
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#131720] border border-emerald-500/50 rounded-sm shadow-2xl overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-800 bg-[#0F1115] flex justify-between items-start">
              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-emerald-400 block">
                  Job Packet Permits &amp; Filing • {filingPacket.bridgeRefNumber}
                </span>
                <h3 className="text-base font-black uppercase text-white mt-0.5">
                  {filingPacket.isFullyFiled
                    ? `Manage Permits (${filingPacket.totalCount} Forms)`
                    : `File Packet & Attach Permits (${filingPacket.totalCount} Forms)`}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">{filingPacket.title}</p>
              </div>
              <button
                type="button"
                onClick={() => setFilingPacket(null)}
                className="text-slate-400 hover:text-white font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleConfirmPacketFiling} className="p-5 space-y-4">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-300 mb-1.5">
                  Attached Nestlé Permits / Work Orders / Cority #s ({packetPermitsList.length})
                </label>

                {packetPermitsList.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 mb-2.5 p-2.5 rounded-sm bg-[#0A0C10] border border-slate-800">
                    {packetPermitsList.map((permit) => (
                      <span
                        key={permit}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-black uppercase rounded-xs bg-amber-500/15 border border-amber-400/50 text-amber-200"
                      >
                        🎫 {permit}
                        <button
                          type="button"
                          onClick={() => handleRemovePermitFromPacketList(permit)}
                          className="text-amber-300 hover:text-red-400 font-bold cursor-pointer ml-0.5"
                          title="Remove permit"
                        >
                          ✕
                        </button>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-400 mb-2">
                    No permits attached yet. Add one or more permit numbers below (e.g., Hot Work, LOTO, Confined Space, or Work Order #).
                  </p>
                )}

                <div className="flex gap-2">
                  <input
                    type="text"
                    autoFocus
                    value={packetRefInput}
                    onChange={(e) => setPacketRefInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAddPermitToPacketList();
                      }
                    }}
                    placeholder="e.g., Hot Work #4412, LOTO #108, WO-88210"
                    className="flex-1 px-3 py-2 bg-[#0A0C10] border border-slate-700 text-xs text-white rounded-sm outline-none focus:border-emerald-400"
                  />
                  <button
                    type="button"
                    onClick={handleAddPermitToPacketList}
                    className="px-3.5 py-2 text-xs font-black uppercase rounded-sm bg-amber-400 hover:bg-white text-black cursor-pointer shrink-0"
                  >
                    + Add Permit
                  </button>
                </div>
                <p className="text-[10px] text-slate-400 mt-1">
                  Press Enter or click <strong>+ Add Permit</strong> to stack multiple permits onto this packet (comma-separated entries also split automatically).
                </p>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-300 mb-1">
                  Packet Filing Notes
                </label>
                <input
                  type="text"
                  value={packetNotesInput}
                  onChange={(e) => setPacketNotesInput(e.target.value)}
                  placeholder="Optional filing notes applied across all forms in packet..."
                  className="w-full px-3 py-2 bg-[#0A0C10] border border-slate-700 text-xs text-white rounded-sm outline-none focus:border-emerald-400"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setFilingPacket(null)}
                  className="px-4 py-2 text-xs font-bold uppercase rounded-sm border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isFilingPacket}
                  className="px-5 py-2 text-xs font-black uppercase rounded-sm bg-emerald-500 hover:bg-white text-black cursor-pointer disabled:opacity-50"
                >
                  {isFilingPacket
                    ? "Saving Permits..."
                    : filingPacket.isFullyFiled
                    ? `Save Permits Across All ${filingPacket.totalCount} Forms ✓`
                    : `Confirm & File All ${filingPacket.totalCount} Forms ✓`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {profile && (
        <ClientFilingActionModal
          doc={actionModalDoc}
          mode={actionModalMode}
          supabase={supabase}
          userId={profile.id}
          userName={displayName}
          userEmail={userEmail}
          onClose={() => setActionModalDoc(null)}
          onSuccess={(updatedFiling) => {
            if (!actionModalDoc) return;
            setDocs((prev) =>
              prev.map((d) =>
                d.key === actionModalDoc.key ? { ...d, filing: updatedFiling } : d
              )
            );
          }}
        />
      )}

      {activeDoc && (
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
          <div className="w-full max-w-4xl max-h-[90vh] flex flex-col bg-[#131720] border border-slate-700 rounded-sm shadow-2xl overflow-hidden relative">
            <div className="p-4 sm:p-5 border-b border-slate-800 bg-[#0F1115] flex justify-between items-start gap-4 shrink-0">
              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-[#38bdf8]">
                  {activeDoc.bridgeRefNumber ? `${activeDoc.bridgeRefNumber} • ` : ""}
                  {activeDoc.docTypeLabel} • {activeDoc.date} • Read-Only
                </span>
                <h2 className="text-base sm:text-xl font-black uppercase text-white mt-0.5">
                  {activeDoc.title}
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setActiveDoc(null)}
                className="w-9 h-9 flex items-center justify-center text-slate-400 hover:text-white text-lg font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            {confirmDigitalEditOpen && (
              <div className="fixed inset-0 z-60 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
                <div className="w-full max-w-md bg-[#131720] border border-amber-500/60 p-5 sm:p-6 rounded-sm shadow-2xl space-y-4">
                  <span className="text-[10px] font-black uppercase tracking-widest text-amber-300 block">
                    Verification Required
                  </span>
                  <h3 className="text-base font-black uppercase text-white">
                    {editIsFiled
                      ? "Confirm Changes to Filed Record?"
                      : "Confirm Unfiling This Document?"}
                  </h3>
                  <p className="text-xs text-slate-300 font-sans leading-relaxed">
                    This form is already marked as filed
                    {activeDoc.filing?.filed_by_name
                      ? ` by ${activeDoc.filing.filed_by_name}`
                      : ""}
                    . Are you sure you want to apply{" "}
                    <strong className="text-white">
                      {editIsFiled ? "these updated details" : "Unfiled status"}
                    </strong>{" "}
                    for all Nestlé accounts?
                  </p>
                  <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
                    <button
                      type="button"
                      onClick={() => setConfirmDigitalEditOpen(false)}
                      className="px-4 py-2 text-xs font-bold uppercase rounded-sm border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={isSavingFiling}
                      onClick={executeSaveFilingDetails}
                      className="px-4 py-2 text-xs font-black uppercase rounded-sm bg-amber-400 hover:bg-white text-black cursor-pointer"
                    >
                      {isSavingFiling ? "Saving..." : "Yes, Confirm & Save ✓"}
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
              <form
                onSubmit={handleSaveFilingFormSubmit}
                className="p-4 sm:p-5 rounded-sm border border-emerald-500/40 bg-emerald-500/5 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs sm:text-sm font-black uppercase text-emerald-300">
                      Nestlé System Filing &amp; Linking Status
                    </h3>
                    <p className="text-[11px] text-slate-300 font-sans">
                      Shared across all Nestlé Springville accounts. Uncheck &ldquo;Filed in Nestlé System&rdquo; and save to unfile.
                    </p>
                  </div>

                  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={editIsFiled}
                      onChange={(e) => setEditIsFiled(e.target.checked)}
                      className="w-4 h-4 accent-emerald-500"
                    />
                    <span className="text-xs font-black uppercase text-white">
                      Filed in Nestlé System
                    </span>
                  </label>
                </div>

                {modalFeedback && (
                  <div
                    className={`p-2.5 rounded-sm border text-xs font-bold ${
                      modalFeedback.startsWith("Error:")
                        ? "border-red-500/50 bg-red-500/10 text-red-300"
                        : "border-emerald-500/50 bg-emerald-500/10 text-emerald-300"
                    }`}
                  >
                    {modalFeedback}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-300 mb-1">
                      Nestlé Permit / Work Order / Reference #
                    </label>
                    <input
                      type="text"
                      value={editReference}
                      onChange={(e) => setEditReference(e.target.value)}
                      placeholder="e.g., Hot Work #4412, WO-88210"
                      className="w-full px-3 py-2 bg-[#0A0C10] border border-slate-700 text-xs text-white rounded-sm outline-none focus:border-emerald-400"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-300 mb-1">
                      Linked Forms / Filing Notes
                    </label>
                    <input
                      type="text"
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                      placeholder="e.g., Applied to Line 5 Drain JHA & LOTO packet"
                      className="w-full px-3 py-2 bg-[#0A0C10] border border-slate-700 text-xs text-white rounded-sm outline-none focus:border-emerald-400"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-slate-400">
                    {activeDoc.filing?.filed_by_name
                      ? `Last updated by ${activeDoc.filing.filed_by_name}`
                      : "Not yet filed"}
                  </span>

                  <button
                    type="submit"
                    disabled={isSavingFiling}
                    className="px-5 py-2 bg-emerald-500 hover:bg-white text-black font-black uppercase text-xs rounded-sm cursor-pointer transition-colors disabled:opacity-50"
                  >
                    {isSavingFiling
                      ? "Saving..."
                      : activeDoc.filing?.is_filed
                      ? "Verify & Update Filing ✓"
                      : "Save Filing Status ✓"}
                  </button>
                </div>
              </form>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs font-black uppercase text-slate-300">
                  Complete IMC Record (Read-Only Digital View)
                </span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopyFullForm(activeDoc)}
                    className="px-3.5 py-2 text-xs font-black uppercase rounded-sm bg-[#117AE0] hover:bg-white hover:text-black text-white cursor-pointer transition-colors"
                  >
                    {copiedKey === activeDoc.key ? "✓ Copied Full Form" : "📋 Copy Full Form Text"}
                  </button>
                  <button
                    type="button"
                    disabled={busyPdfKey === activeDoc.key}
                    onClick={() => handleViewPdf(activeDoc)}
                    className="px-3.5 py-2 text-xs font-black uppercase rounded-sm border border-slate-700 bg-[#0F1115] hover:border-white text-white cursor-pointer transition-colors disabled:opacity-50"
                  >
                    {busyPdfKey === activeDoc.key ? "Generating PDF..." : "📄 Open Official PDF ↗"}
                  </button>
                </div>
              </div>

              <ClientDigitalFormView doc={activeDoc} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

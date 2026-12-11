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
import {
  Search,
  X,
  SlidersHorizontal,
  FolderKanban,
  List,
  CheckCircle2,
  Clock,
  RotateCcw,
  ShieldCheck,
  FileText,
  Copy,
  Check,
  Eye,
  Ticket,
  Plus,
  Calendar,
  UserCheck,
  ClipboardCheck,
  AlertTriangle,
  ExternalLink,
  Layers,
} from "lucide-react";

const SHORT_DOC_LABELS: Record<string, string> = {
  jhas: "JHA",
  tools: "Tool Checks",
  forklifts: "Forklifts",
  scissor_lifts: "Scissor Lifts",
  boom_lifts: "Boom Lifts",
  ladders: "Ladders",
  fall_protection: "Fall Prot",
  grinders: "Grinder Audits",
  risk_predictions: "Risk Audits",
};

function getShortDocLabel(docType: ClientDocType): string {
  return SHORT_DOC_LABELS[docType] || CLIENT_DOC_TYPE_LABELS[docType] || docType;
}

function getPacketDateSpan(pkt: ClientJobPacketGroup): string {
  const dates = pkt.allDocs
    .map((d) => (d.date || "").slice(0, 10))
    .filter(Boolean)
    .sort();
  if (dates.length === 0) return pkt.date;
  const first = dates[0];
  const last = dates[dates.length - 1];
  return first === last ? first : `${first} → ${last}`;
}

export default function ClientDocumentsPage() {
  const [supabase] = useState(() => createClient());
  const {
    profile,
    userEmail,
    displayName,
    trackedDocTypes,
    openFormPreferences,
  } = useClientPortal();

  const siteLocation = profile?.location || "Nestle Springville";

  const [docs, setDocs] = useState<ClientNormalizedDocument[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  const [viewMode, setViewMode] = useState<"PACKETS" | "INDIVIDUAL">("PACKETS");
  const [selectedPacketId, setSelectedPacketId] = useState<string | null>(null);
  const [dossierFilter, setDossierFilter] = useState<string>("ALL");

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

  // Pick up ?packet=<id> deep-link from Overview without needing Suspense
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const targetPacket = params.get("packet");
    if (targetPacket) {
      setSelectedPacketId(targetPacket);
      setViewMode("PACKETS");
    }
  }, []);

  useEffect(() => {
    async function load() {
      setLoading(true);
      try {
        const items = await fetchClientPortalDocuments(supabase, siteLocation);
        setDocs(items);
      } catch (err) {
        console.error("Failed to load client documents:", err);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [supabase, siteLocation]);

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

  const { allPackets, filteredPackets, standaloneFilteredDocs } = useMemo(() => {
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
      allPackets: packets,
      filteredPackets: matchingPackets,
      standaloneFilteredDocs: matchingStandalone,
    };
  }, [docs, statusFilter, searchQuery]);

  // If deep-linked to a filed packet while default filter is UNFILED, switch filter to ALL automatically
  useEffect(() => {
    if (!selectedPacketId || allPackets.length === 0) return;
    const existsInAll = allPackets.some((p) => p.packetId === selectedPacketId);
    const existsInFiltered = filteredPackets.some((p) => p.packetId === selectedPacketId);
    if (existsInAll && !existsInFiltered && !searchQuery.trim() && statusFilter !== "ALL") {
      setStatusFilter("ALL");
    }
  }, [selectedPacketId, allPackets, filteredPackets, searchQuery, statusFilter]);

  const activePacket = useMemo(() => {
    if (filteredPackets.length === 0) return null;
    if (selectedPacketId) {
      const found = filteredPackets.find((p) => p.packetId === selectedPacketId);
      if (found) return found;
    }
    return filteredPackets[0];
  }, [filteredPackets, selectedPacketId]);

  const packetCounts = useMemo(() => {
    const filed = allPackets.filter((p) => p.isFullyFiled).length;
    return {
      all: allPackets.length,
      filed,
      unfiled: allPackets.length - filed,
    };
  }, [allPackets]);

  const formCounts = useMemo(() => {
    const filed = scopedDocs.filter((d) => d.filing?.is_filed).length;
    return {
      all: scopedDocs.length,
      filed,
      unfiled: scopedDocs.length - filed,
    };
  }, [scopedDocs]);

  const activeTabCounts = viewMode === "PACKETS" ? packetCounts : formCounts;

  const activePacketTypeBreakdown = useMemo(() => {
    if (!activePacket) return [];
    const map = new Map<ClientDocType, number>();
    for (const d of activePacket.allDocs) {
      map.set(d.docType, (map.get(d.docType) || 0) + 1);
    }
    return Array.from(map.entries());
  }, [activePacket]);

  const activePacketDocs = useMemo(() => {
    if (!activePacket) return [];
    if (dossierFilter === "ALL") return activePacket.allDocs;
    if (dossierFilter === "UNFILED_ONLY") {
      return activePacket.allDocs.filter((d) => !d.filing?.is_filed);
    }
    return activePacket.allDocs.filter((d) => d.docType === dossierFilter);
  }, [activePacket, dossierFilter]);

  const handleSelectPacket = (packetId: string) => {
    setSelectedPacketId(packetId);
    setDossierFilter("ALL");
  };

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
        if (
          d.docType === "jhas" &&
          (d.rawRecord?.host_packet_id === filingPacket.packetId ||
            d.sourceId === filingPacket.packetId)
        ) {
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
      details: `Updated Job Packet Permits (${filingPacket.totalCount} forms)${
        formattedPermits ? ` • Permits (${finalPermits.length}): ${formattedPermits}` : ""
      }`,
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
    <div className="space-y-5">
      {/* WORKSPACE COMMAND HEADER */}
      <section className="rounded-sm border border-slate-800 bg-[#0E131D] shadow-xl overflow-hidden">
        <div className="h-[2px] w-full bg-gradient-to-r from-[#117AE0] via-[#38bdf8] to-transparent" />
        <div className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <span className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-[#38bdf8] block">
                Bridge-Site • Host Compliance Dossier
              </span>
              <h1 className="font-sans text-xl sm:text-2xl font-bold tracking-tight text-white mt-0.5">
                Permit Packets &amp; Filing Workspace
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* View Mode Switch */}
              <div className="inline-flex rounded-sm bg-[#080B11] p-1 border border-slate-800">
                <button
                  type="button"
                  onClick={() => setViewMode("PACKETS")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs text-xs font-semibold transition-colors cursor-pointer ${
                    viewMode === "PACKETS"
                      ? "bg-[#117AE0] text-white shadow-sm"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  <FolderKanban className="w-3.5 h-3.5" />
                  <span>Permit Packets</span>
                  <span className="font-mono text-[11px] opacity-80">({packetCounts.all})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("INDIVIDUAL")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs text-xs font-semibold transition-colors cursor-pointer ${
                    viewMode === "INDIVIDUAL"
                      ? "bg-[#117AE0] text-white shadow-sm"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  <span>Individual Forms</span>
                  <span className="font-mono text-[11px] opacity-80">({formCounts.all})</span>
                </button>
              </div>

              {/* Status Filter Pills (counts always match active viewMode) */}
              <div className="inline-flex rounded-sm bg-[#080B11] p-1 border border-slate-800">
                <button
                  type="button"
                  onClick={() => setStatusFilter("UNFILED")}
                  className={`px-3 py-1.5 rounded-xs text-xs font-semibold transition-colors cursor-pointer ${
                    statusFilter === "UNFILED"
                      ? "bg-amber-400 text-black"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  Unfiled <span className="font-mono text-[11px]">({activeTabCounts.unfiled})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter("FILED")}
                  className={`px-3 py-1.5 rounded-xs text-xs font-semibold transition-colors cursor-pointer ${
                    statusFilter === "FILED"
                      ? "bg-emerald-500 text-black"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  Filed <span className="font-mono text-[11px]">({activeTabCounts.filed})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter("ALL")}
                  className={`px-3 py-1.5 rounded-xs text-xs font-semibold transition-colors cursor-pointer ${
                    statusFilter === "ALL"
                      ? "bg-slate-200 text-black"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  All <span className="font-mono text-[11px]">({activeTabCounts.all})</span>
                </button>
              </div>
            </div>
          </div>

          {/* Search + Preferences Bar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by packet code, JHA #, job title, supervisor, worker, equipment, or Nestlé PTW #..."
                className="w-full pl-9 pr-9 py-2.5 bg-[#080B11] border border-slate-800 focus:border-[#117AE0] rounded-sm text-xs text-white placeholder:text-slate-500 outline-none font-sans"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={openFormPreferences}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-sm border border-slate-800 bg-[#080B11] hover:border-slate-600 text-xs font-semibold text-slate-300 hover:text-white cursor-pointer shrink-0 transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
              <span>
                Form Scope ({trackedDocTypes.length}/{ALL_CLIENT_DOC_TYPES.length})
              </span>
            </button>
          </div>

          {/* Individual Mode Form Type Filters */}
          {viewMode === "INDIVIDUAL" && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setTypeFilter("ALL")}
                  className={`px-2.5 py-1 rounded-xs text-[11px] font-semibold cursor-pointer transition-colors ${
                    typeFilter === "ALL"
                      ? "bg-white text-black"
                      : "bg-[#080B11] border border-slate-800 text-slate-400 hover:text-white"
                  }`}
                >
                  All Types
                </button>
                {ALL_CLIENT_DOC_TYPES.map((dt) => (
                  <button
                    key={dt}
                    type="button"
                    onClick={() => setTypeFilter(dt)}
                    className={`px-2.5 py-1 rounded-xs text-[11px] font-semibold cursor-pointer transition-colors ${
                      typeFilter === dt
                        ? "bg-[#117AE0] text-white"
                        : "bg-[#080B11] border border-slate-800 text-slate-400 hover:text-white"
                    }`}
                  >
                    {getShortDocLabel(dt)}
                  </button>
                ))}
              </div>

              {trackedDocTypes.length < ALL_CLIENT_DOC_TYPES.length && (
                <label className="inline-flex items-center gap-2 text-[11px] text-slate-400 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeUntracked}
                    onChange={(e) => setIncludeUntracked(e.target.checked)}
                    className="w-3.5 h-3.5 accent-[#117AE0]"
                  />
                  <span>Show untracked form types</span>
                </label>
              )}
            </div>
          )}
        </div>
      </section>

      {/* MAIN CONTENT */}
      {loading ? (
        <div className="p-16 border border-slate-800 bg-[#0E131D] rounded-sm text-center">
          <p className="font-mono text-xs uppercase tracking-widest text-slate-400 animate-pulse">
            Loading verified host packets...
          </p>
        </div>
      ) : viewMode === "PACKETS" ? (
        <>
          {filteredPackets.length === 0 ? (
            <div className="p-14 border border-dashed border-slate-800 bg-[#0E131D] rounded-sm text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
              <p className="font-sans text-base font-bold text-white">
                {statusFilter === "UNFILED"
                  ? "All Verified Permit Packets Are Filed"
                  : "No Matching Permit Packets"}
              </p>
              <p className="font-sans text-xs text-slate-400 max-w-md mx-auto">
                {statusFilter === "UNFILED"
                  ? "Every IMC packet currently released to your portal has been logged in Nestlé's system. Switch to Filed or All to review historical packets."
                  : "Try clearing your search filter or switching status tabs above."}
              </p>
            </div>
          ) : (
            /* MASTER-DETAIL SPLIT WORKSPACE */
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* LEFT RAIL: SCANNABLE PACKET QUEUE */}
              <aside className="lg:col-span-4 rounded-sm border border-slate-800 bg-[#0E131D] overflow-hidden lg:sticky lg:top-6 flex flex-col lg:max-h-[calc(100vh-120px)]">
                <div className="px-4 py-3 bg-[#0A0E16] border-b border-slate-800 flex items-center justify-between">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-400">
                    Packet Queue
                  </span>
                  <span className="font-mono text-[11px] font-bold text-slate-300">
                    {filteredPackets.length} packet{filteredPackets.length === 1 ? "" : "s"}
                  </span>
                </div>

                <div className="divide-y divide-slate-800/80 overflow-y-auto">
                  {filteredPackets.map((pkt) => {
                    const isSelected = activePacket?.packetId === pkt.packetId;
                    const isReopened = pkt.jhaStatus === "REOPENED";
                    const pct =
                      pkt.totalCount > 0
                        ? Math.round((pkt.filedCount / pkt.totalCount) * 100)
                        : 0;
                    const dateSpan = getPacketDateSpan(pkt);

                    const railColor = pkt.isFullyFiled
                      ? "border-l-emerald-500"
                      : isReopened
                      ? "border-l-amber-400"
                      : "border-l-amber-500/80";

                    return (
                      <button
                        key={pkt.packetId}
                        type="button"
                        onClick={() => handleSelectPacket(pkt.packetId)}
                        className={`w-full text-left p-4 border-l-4 transition-all cursor-pointer relative ${railColor} ${
                          isSelected
                            ? "bg-[#162033] ring-1 ring-inset ring-[#117AE0]/50"
                            : "bg-transparent hover:bg-white/[0.025]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="font-mono text-[11px] font-bold text-[#38bdf8]">
                            {pkt.bridgeRefNumber}
                          </span>
                          <span className="font-mono text-[10px] text-slate-500 truncate">
                            {dateSpan}
                          </span>
                        </div>

                        <h3 className="font-sans text-sm font-semibold text-white leading-snug line-clamp-2">
                          {pkt.title}
                        </h3>

                        <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-slate-400 truncate">
                            {pkt.supervisor || "IMC"} • {pkt.totalCount} form
                            {pkt.totalCount === 1 ? "" : "s"}
                          </span>

                          {pkt.isFullyFiled ? (
                            <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase text-emerald-400 shrink-0">
                              <CheckCircle2 className="w-3 h-3" />
                              Filed
                            </span>
                          ) : isReopened ? (
                            <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase text-amber-300 shrink-0">
                              <RotateCcw className="w-3 h-3" />
                              +{pkt.unfiledCount} New
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase text-amber-400 shrink-0">
                              <Clock className="w-3 h-3" />
                              {pkt.filedCount}/{pkt.totalCount}
                            </span>
                          )}
                        </div>

                        {/* Thin filing progress indicator */}
                        <div className="mt-2.5 h-1 w-full bg-slate-800/90 rounded-full overflow-hidden">
                          <div
                            className={`h-full transition-all ${
                              pkt.isFullyFiled ? "bg-emerald-500" : "bg-amber-400"
                            }`}
                            style={{ width: `${Math.max(pct, pkt.isFullyFiled ? 100 : 6)}%` }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </aside>

              {/* RIGHT PANE: ACTIVE PACKET DOSSIER */}
              {activePacket && (() => {
                const pkt = activePacket;
                const pktKey = `pkt:${pkt.packetId}`;
                const isReopened = pkt.jhaStatus === "REOPENED";
                const isMonthly = Boolean((pkt as any).isMonthlyAuditPacket);
                const isStandalone = Boolean((pkt as any).isStandalonePacket);
                const jhaDocsList: ClientNormalizedDocument[] =
                  (pkt as any).jhaDocs ||
                  (pkt.jhaDoc && !isMonthly && !isStandalone ? [pkt.jhaDoc] : []);
                const dateSpan = getPacketDateSpan(pkt);
                const inspectionCount = pkt.children.length;
                const defectCount = pkt.allDocs.filter(
                  (d) => Boolean((d as any).hasDefect || (d as any).hasIssues)
                ).length;

                return (
                  <main className="lg:col-span-8 rounded-sm border border-slate-800 bg-[#0E131D] shadow-2xl overflow-hidden">
                    {/* Top Status Stripe */}
                    <div
                      className={`h-[3px] w-full ${
                        pkt.isFullyFiled ? "bg-emerald-500" : "bg-amber-400"
                      }`}
                    />

                    {/* DOSSIER HEADER */}
                    <div className="p-5 sm:p-6 bg-[#0A0E16] border-b border-slate-800 space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                            <span className="px-2 py-0.5 rounded-xs bg-[#117AE0]/15 border border-[#117AE0]/40 text-[#38bdf8] font-bold">
                              {pkt.bridgeRefNumber}
                            </span>
                            <span className="inline-flex items-center gap-1 text-slate-400">
                              <Calendar className="w-3 h-3 text-slate-500" />
                              {dateSpan}
                            </span>
                            <span className="text-slate-600">•</span>
                            <span className="text-slate-300 font-sans text-xs">
                              Supervisor: <strong className="text-white">{pkt.supervisor || "IMC"}</strong>
                            </span>
                          </div>

                          <h2 className="font-sans text-xl sm:text-2xl font-bold tracking-tight text-white">
                            {pkt.title}
                          </h2>

                          {!isMonthly && !isStandalone && jhaDocsList.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              {jhaDocsList.map((j) => (
                                <span
                                  key={j.key}
                                  className="font-mono text-[10px] px-2 py-0.5 rounded-xs bg-slate-900 border border-slate-800 text-slate-300"
                                >
                                  {j.bridgeRefNumber || "JHA"}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Single High-Contrast Workflow Status Badge */}
                        <div className="shrink-0">
                          {pkt.isFullyFiled ? (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-emerald-500/15 border border-emerald-500/40 font-mono text-[11px] font-bold uppercase text-emerald-300">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Filed ({pkt.filedCount}/{pkt.totalCount})
                            </span>
                          ) : isReopened ? (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-amber-500/15 border border-amber-400/50 font-mono text-[11px] font-bold uppercase text-amber-200">
                              <RotateCcw className="w-3.5 h-3.5" />
                              Reopened • {pkt.unfiledCount} New
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-amber-500/15 border border-amber-500/40 font-mono text-[11px] font-bold uppercase text-amber-300">
                              <Clock className="w-3.5 h-3.5" />
                              Unfiled ({pkt.filedCount}/{pkt.totalCount})
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Permit Chips Row */}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {pkt.sharedReferences.length > 0 ? (
                          pkt.sharedReferences.map((ptw) => (
                            <span
                              key={ptw}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs bg-slate-900 border border-slate-700 font-mono text-[11px] font-semibold text-cyan-200"
                            >
                              <Ticket className="w-3 h-3 text-cyan-400" />
                              PTW #{ptw}
                            </span>
                          ))
                        ) : (
                          <span className="font-sans text-xs text-slate-500">
                            No Nestlé PTW / Work Order # linked yet
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => openPacketPermitModal(pkt)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-xs text-[11px] font-semibold text-[#38bdf8] hover:text-white hover:bg-slate-800/80 cursor-pointer transition-colors"
                        >
                          <Plus className="w-3 h-3" />
                          {pkt.sharedReferences.length > 0 ? "Edit Permits" : "Attach Permit #"}
                        </button>
                      </div>

                      {/* Reopen Reason Alert (if applicable) */}
                      {isReopened && pkt.reopenReason && (
                        <div className="p-3 rounded-sm bg-amber-500/10 border border-amber-500/40 flex items-start gap-2.5 text-xs text-amber-200 font-sans">
                          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                          <div>
                            <strong className="text-amber-100">
                              Packet Reopened{pkt.reopenedByName ? ` by ${pkt.reopenedByName}` : ""}:
                            </strong>{" "}
                            {pkt.reopenReason}
                          </div>
                        </div>
                      )}

                      {/* 4-STEP CHAIN-OF-CUSTODY VERIFICATION BAR */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
                        <div className="p-2.5 rounded-sm bg-[#0E131D] border border-slate-800">
                          <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-emerald-400">
                            <ClipboardCheck className="w-3.5 h-3.5" />
                            <span>1. Scope Logged</span>
                          </div>
                          <p className="font-sans text-xs font-semibold text-white mt-1 truncate">
                            {isMonthly
                              ? "Monthly Risk Audit"
                              : isStandalone
                              ? "Standalone Approved"
                              : `${jhaDocsList.length} JHA${jhaDocsList.length === 1 ? "" : "s"} Bound`}
                          </p>
                        </div>

                        <div className="p-2.5 rounded-sm bg-[#0E131D] border border-slate-800">
                          <div
                            className={`flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider ${
                              defectCount > 0 ? "text-amber-400" : "text-emerald-400"
                            }`}
                          >
                            <Layers className="w-3.5 h-3.5" />
                            <span>2. Field Checks</span>
                          </div>
                          <p className="font-sans text-xs font-semibold text-white mt-1 truncate">
                            {inspectionCount} Record{inspectionCount === 1 ? "" : "s"}
                            {defectCount > 0 ? ` • ${defectCount} Flagged` : " • Clear"}
                          </p>
                        </div>

                        <div className="p-2.5 rounded-sm bg-[#0E131D] border border-slate-800">
                          <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-emerald-400">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>3. IMC Verified</span>
                          </div>
                          <p className="font-sans text-xs font-semibold text-white mt-1 truncate">
                            {pkt.imcSignoff?.signedOffByName || "IMC Supervisor"}
                          </p>
                        </div>

                        <div
                          className={`p-2.5 rounded-sm border ${
                            pkt.isFullyFiled
                              ? "bg-emerald-500/10 border-emerald-500/40"
                              : "bg-amber-500/5 border-amber-500/40"
                          }`}
                        >
                          <div
                            className={`flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider ${
                              pkt.isFullyFiled ? "text-emerald-400" : "text-amber-300"
                            }`}
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>4. Host Filing</span>
                          </div>
                          <p className="font-sans text-xs font-semibold text-white mt-1 truncate">
                            {pkt.isFullyFiled
                              ? `Complete (${pkt.filedCount}/${pkt.totalCount})`
                              : `${pkt.unfiledCount} Awaiting Entry`}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* ACTION BAR (Secondary Utilities Left • Single Primary CTA Right) */}
                    <div className="px-5 sm:px-6 py-3.5 bg-[#0C1018] border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={busyPdfKey === pktKey}
                          onClick={() => handleViewPacketPdf(pkt)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-sm border border-slate-700 bg-[#131926] hover:border-slate-500 hover:text-white text-xs font-semibold text-slate-200 cursor-pointer transition-colors disabled:opacity-50"
                        >
                          <FileText className="w-3.5 h-3.5 text-[#38bdf8]" />
                          <span>{busyPdfKey === pktKey ? "Building PDF..." : "Packet PDF"}</span>
                          <ExternalLink className="w-3 h-3 opacity-60" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleCopyFullPacket(pkt)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-sm border border-slate-700 bg-[#131926] hover:border-slate-500 hover:text-white text-xs font-semibold text-slate-200 cursor-pointer transition-colors"
                        >
                          {copiedKey === pktKey ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                              <span className="text-emerald-300">Copied Packet Text</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5 text-slate-400" />
                              <span>Copy Full Packet</span>
                            </>
                          )}
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => openPacketPermitModal(pkt)}
                        className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-sm text-xs font-bold cursor-pointer transition-colors ${
                          pkt.isFullyFiled
                            ? "border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300"
                            : "bg-emerald-500 hover:bg-emerald-400 text-black shadow-md shadow-emerald-950/50"
                        }`}
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>
                          {pkt.isFullyFiled
                            ? "Manage Permits & Filing"
                            : pkt.isPartiallyFiled
                            ? `File ${pkt.unfiledCount} Remaining Form${pkt.unfiledCount === 1 ? "" : "s"}`
                            : `File Packet & Add Permits (${pkt.totalCount})`}
                        </span>
                      </button>
                    </div>

                    {/* NEUTRAL INVENTORY FILTER STRIP (ZERO RAINBOW BADGES) */}
                    <div className="px-5 sm:px-6 py-3 bg-[#0E131D] border-b border-slate-800/80 flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setDossierFilter("ALL")}
                        className={`px-2.5 py-1 rounded-xs text-[11px] font-semibold cursor-pointer transition-colors ${
                          dossierFilter === "ALL"
                            ? "bg-slate-200 text-black"
                            : "bg-[#080B11] border border-slate-800 text-slate-400 hover:text-white"
                        }`}
                      >
                        All Forms <span className="font-mono">({pkt.totalCount})</span>
                      </button>

                      {pkt.unfiledCount > 0 && pkt.filedCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setDossierFilter("UNFILED_ONLY")}
                          className={`px-2.5 py-1 rounded-xs text-[11px] font-semibold cursor-pointer transition-colors ${
                            dossierFilter === "UNFILED_ONLY"
                              ? "bg-amber-400 text-black"
                              : "bg-[#080B11] border border-amber-500/40 text-amber-300 hover:bg-amber-500/10"
                          }`}
                        >
                          Unfiled Only <span className="font-mono">({pkt.unfiledCount})</span>
                        </button>
                      )}

                      {activePacketTypeBreakdown.map(([docType, count]) => (
                        <button
                          key={docType}
                          type="button"
                          onClick={() => setDossierFilter(docType)}
                          className={`px-2.5 py-1 rounded-xs text-[11px] font-semibold cursor-pointer transition-colors ${
                            dossierFilter === docType
                              ? "bg-[#117AE0] text-white"
                              : "bg-[#080B11] border border-slate-800 text-slate-400 hover:text-white"
                          }`}
                        >
                          {getShortDocLabel(docType)}{" "}
                          <span className="font-mono opacity-80">({count})</span>
                        </button>
                      ))}
                    </div>

                    {/* PACKET FORMS LEDGER */}
                    <div className="divide-y divide-slate-800/70">
                      {activePacketDocs.length === 0 ? (
                        <div className="p-8 text-center text-xs text-slate-500">
                          No forms match the selected category filter.
                        </div>
                      ) : (
                        activePacketDocs.map((doc) => {
                          const isFiled = Boolean(doc.filing?.is_filed);
                          return (
                            <div
                              key={doc.key}
                              className="px-5 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-white/[0.02] transition-colors"
                            >
                              <div className="flex items-start gap-3 min-w-0">
                                <span
                                  className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${
                                    isFiled
                                      ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.45)]"
                                      : "bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.45)]"
                                  }`}
                                  title={isFiled ? "Filed" : "Unfiled"}
                                />
                                <div className="min-w-0 space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
                                    <span className="text-slate-300 font-bold">
                                      {doc.bridgeRefNumber || getShortDocLabel(doc.docType)}
                                    </span>
                                    <span className="text-slate-600">•</span>
                                    <span className="text-slate-400 uppercase">
                                      {getShortDocLabel(doc.docType)}
                                    </span>
                                    <span className="text-slate-600">•</span>
                                    <span className="text-slate-500">{doc.date}</span>
                                    {doc.filing?.nestle_reference && (
                                      <>
                                        <span className="text-slate-600">•</span>
                                        <span className="text-cyan-300">
                                          PTW #{doc.filing.nestle_reference}
                                        </span>
                                      </>
                                    )}
                                  </div>

                                  <p className="font-sans text-sm font-medium text-white truncate">
                                    {doc.title}
                                  </p>
                                  <p className="font-sans text-xs text-slate-400 truncate">
                                    {doc.subtitle}
                                  </p>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 shrink-0 pl-5 sm:pl-0">
                                <button
                                  type="button"
                                  onClick={() => handleOpenDigitalViewer(doc)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xs border border-slate-700 bg-[#0A0E16] hover:border-[#38bdf8] hover:text-white text-[11px] font-semibold text-slate-200 cursor-pointer transition-colors"
                                >
                                  <Eye className="w-3.5 h-3.5 text-[#38bdf8]" />
                                  <span>Inspect</span>
                                </button>

                                <button
                                  type="button"
                                  disabled={busyPdfKey === doc.key}
                                  onClick={() => handleViewPdf(doc)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xs border border-slate-800 bg-[#0A0E16] hover:border-slate-600 text-[11px] font-semibold text-slate-300 hover:text-white cursor-pointer transition-colors disabled:opacity-50"
                                  title="Open Official PDF"
                                >
                                  <FileText className="w-3.5 h-3.5 text-slate-400" />
                                  <span>{busyPdfKey === doc.key ? "..." : "PDF"}</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleCopyFullForm(doc)}
                                  className="inline-flex items-center gap-1 px-2 py-1.5 rounded-xs border border-slate-800 bg-[#0A0E16] hover:border-slate-600 text-[11px] font-semibold text-slate-300 hover:text-white cursor-pointer transition-colors"
                                  title="Copy Full Form Text"
                                >
                                  {copiedKey === doc.key ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5 text-slate-400" />
                                  )}
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    setActionModalDoc(doc);
                                    setActionModalMode(isFiled ? "EDIT_OR_UNFILE" : "QUICK_FILE");
                                  }}
                                  className={`px-2.5 py-1.5 rounded-xs text-[11px] font-semibold cursor-pointer transition-colors ${
                                    isFiled
                                      ? "border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                                      : "bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500 hover:text-black"
                                  }`}
                                >
                                  {isFiled ? "Filed ✓" : "Mark Filed"}
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </main>
                );
              })()}
            </div>
          )}

          {/* STANDALONE APPROVED FORMS (IF ANY) */}
          {standaloneFilteredDocs.length > 0 && (
            <section className="rounded-sm border border-slate-800 bg-[#0E131D] overflow-hidden">
              <div className="px-5 py-3 bg-[#0A0E16] border-b border-slate-800 flex items-center justify-between">
                <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-400">
                  Standalone Verified Inspections
                </span>
                <span className="font-mono text-[11px] text-slate-400">
                  {standaloneFilteredDocs.length} record{standaloneFilteredDocs.length === 1 ? "" : "s"}
                </span>
              </div>
              <div className="divide-y divide-slate-800/70">
                {standaloneFilteredDocs.map((doc) => {
                  const isFiled = Boolean(doc.filing?.is_filed);
                  return (
                    <div
                      key={doc.key}
                      className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-white/[0.02]"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
                          <span className={isFiled ? "text-emerald-400" : "text-amber-400"}>
                            {isFiled ? "FILED" : "UNFILED"}
                          </span>
                          <span className="text-slate-600">•</span>
                          <span className="text-slate-300">
                            {doc.bridgeRefNumber || getShortDocLabel(doc.docType)}
                          </span>
                          <span className="text-slate-600">•</span>
                          <span className="text-slate-500">{doc.date}</span>
                        </div>
                        <p className="font-sans text-sm font-medium text-white truncate">
                          {doc.title}
                        </p>
                        <p className="font-sans text-xs text-slate-400 truncate">{doc.subtitle}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleOpenDigitalViewer(doc)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xs border border-slate-700 bg-[#0A0E16] hover:border-[#38bdf8] text-[11px] font-semibold text-slate-200 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5 text-[#38bdf8]" />
                          Inspect
                        </button>
                        <button
                          type="button"
                          disabled={busyPdfKey === doc.key}
                          onClick={() => handleViewPdf(doc)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xs border border-slate-800 bg-[#0A0E16] hover:border-slate-600 text-[11px] font-semibold text-slate-300 cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          PDF
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setActionModalDoc(doc);
                            setActionModalMode(isFiled ? "EDIT_OR_UNFILE" : "QUICK_FILE");
                          }}
                          className="px-2.5 py-1.5 rounded-xs bg-emerald-500 hover:bg-emerald-400 text-black text-[11px] font-bold cursor-pointer"
                        >
                          {isFiled ? "Edit Filing" : "Mark Filed"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </>
      ) : (
        /* INDIVIDUAL FORMS LEDGER VIEW */
        <section className="rounded-sm border border-slate-800 bg-[#0E131D] overflow-hidden shadow-xl">
          <div className="px-5 py-3 bg-[#0A0E16] border-b border-slate-800 flex items-center justify-between">
            <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-400">
              Individual Verified Records
            </span>
            <span className="font-mono text-[11px] text-slate-300">
              {filteredDocs.length} matching form{filteredDocs.length === 1 ? "" : "s"}
            </span>
          </div>

          {filteredDocs.length === 0 ? (
            <div className="p-12 text-center text-xs text-slate-400">
              No individual forms match your current filters.
            </div>
          ) : (
            <div className="divide-y divide-slate-800/70">
              {filteredDocs.map((doc) => {
                const isFiled = Boolean(doc.filing?.is_filed);
                return (
                  <div
                    key={doc.key}
                    className={`px-5 py-4 border-l-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-white/[0.02] transition-colors ${
                      isFiled ? "border-l-emerald-500" : "border-l-amber-500/80"
                    }`}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
                        <span
                          className={`font-bold uppercase ${
                            isFiled ? "text-emerald-400" : "text-amber-400"
                          }`}
                        >
                          {isFiled ? "Filed" : "Unfiled"}
                        </span>
                        <span className="text-slate-600">•</span>
                        <span className="text-[#38bdf8] font-bold">
                          {doc.bridgeRefNumber || getShortDocLabel(doc.docType)}
                        </span>
                        <span className="text-slate-600">•</span>
                        <span className="text-slate-400 uppercase">
                          {getShortDocLabel(doc.docType)}
                        </span>
                        <span className="text-slate-600">•</span>
                        <span className="text-slate-500">{doc.date}</span>
                        {doc.filing?.nestle_reference && (
                          <>
                            <span className="text-slate-600">•</span>
                            <span className="text-cyan-300">
                              PTW #{doc.filing.nestle_reference}
                            </span>
                          </>
                        )}
                      </div>
                      <h3 className="font-sans text-sm font-semibold text-white truncate">
                        {doc.title}
                      </h3>
                      <p className="font-sans text-xs text-slate-400 truncate">{doc.subtitle}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleOpenDigitalViewer(doc)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs border border-slate-700 bg-[#0A0E16] hover:border-[#38bdf8] text-xs font-semibold text-slate-200 cursor-pointer transition-colors"
                      >
                        <Eye className="w-3.5 h-3.5 text-[#38bdf8]" />
                        <span>Digital View</span>
                      </button>

                      <button
                        type="button"
                        disabled={busyPdfKey === doc.key}
                        onClick={() => handleViewPdf(doc)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs border border-slate-800 bg-[#0A0E16] hover:border-slate-600 text-xs font-semibold text-slate-300 hover:text-white cursor-pointer transition-colors disabled:opacity-50"
                      >
                        <FileText className="w-3.5 h-3.5 text-slate-400" />
                        <span>{busyPdfKey === doc.key ? "Rendering..." : "PDF"}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCopyFullForm(doc)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs border border-slate-800 bg-[#0A0E16] hover:border-slate-600 text-xs font-semibold text-slate-300 hover:text-white cursor-pointer transition-colors"
                      >
                        {copiedKey === doc.key ? (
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
                        onClick={() => {
                          setActionModalDoc(doc);
                          setActionModalMode(isFiled ? "EDIT_OR_UNFILE" : "QUICK_FILE");
                        }}
                        className={`px-3 py-1.5 rounded-xs text-xs font-bold cursor-pointer transition-colors ${
                          isFiled
                            ? "border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                            : "bg-emerald-500 hover:bg-emerald-400 text-black"
                        }`}
                      >
                        {isFiled ? "Edit Filing" : "Mark Filed"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* PACKET PERMITS & FILING MODAL */}
      {filingPacket && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            if (!isFilingPacket) setFilingPacket(null);
          }}
        >
          <div
            className="w-full max-w-lg bg-[#0E131D] border border-emerald-500/50 rounded-sm shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 sm:p-5 border-b border-slate-800 bg-[#0A0E16] flex justify-between items-start gap-3">
              <div>
                <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-emerald-400 block">
                  Job Packet Permits &amp; Filing • {filingPacket.bridgeRefNumber}
                </span>
                <h3 className="font-sans text-base font-bold text-white mt-0.5">
                  {filingPacket.isFullyFiled
                    ? `Manage Permits (${filingPacket.totalCount} Forms)`
                    : `File Packet & Attach Permits (${filingPacket.totalCount} Forms)`}
                </h3>
                <p className="font-sans text-xs text-slate-400 mt-0.5">{filingPacket.title}</p>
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
              <div>
                <label className="block font-mono text-[10px] font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                  Attached Nestlé Permits / Work Orders / Cority #s ({packetPermitsList.length})
                </label>

                {packetPermitsList.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 mb-2.5 p-2.5 rounded-sm bg-[#080B11] border border-slate-800">
                    {packetPermitsList.map((permit) => (
                      <span
                        key={permit}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 font-mono text-[11px] font-bold rounded-xs bg-cyan-500/15 border border-cyan-400/40 text-cyan-200"
                      >
                        <Ticket className="w-3 h-3 text-cyan-400" />
                        {permit}
                        <button
                          type="button"
                          onClick={() => handleRemovePermitFromPacketList(permit)}
                          className="text-cyan-300 hover:text-red-400 cursor-pointer ml-0.5"
                          title="Remove permit"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="font-sans text-xs text-slate-400 mb-2">
                    No permits attached yet. Add one or more permit numbers below (Hot Work, LOTO, Confined Space, or Work Order #).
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
                    className="flex-1 px-3 py-2 bg-[#080B11] border border-slate-700 text-xs text-white rounded-sm outline-none focus:border-emerald-400"
                  />
                  <button
                    type="button"
                    onClick={handleAddPermitToPacketList}
                    className="px-3.5 py-2 text-xs font-bold rounded-sm bg-slate-200 hover:bg-white text-black cursor-pointer shrink-0"
                  >
                    + Add
                  </button>
                </div>
                <p className="font-sans text-[11px] text-slate-500 mt-1">
                  Press Enter or click Add to stack multiple permits (comma-separated entries split automatically).
                </p>
              </div>

              <div>
                <label className="block font-mono text-[10px] font-bold uppercase tracking-wider text-slate-300 mb-1">
                  Packet Filing Notes
                </label>
                <input
                  type="text"
                  value={packetNotesInput}
                  onChange={(e) => setPacketNotesInput(e.target.value)}
                  placeholder="Optional filing notes applied across all forms in packet..."
                  className="w-full px-3 py-2 bg-[#080B11] border border-slate-700 text-xs text-white rounded-sm outline-none focus:border-emerald-400"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  disabled={isFilingPacket}
                  onClick={() => setFilingPacket(null)}
                  className="px-4 py-2 text-xs font-semibold rounded-sm border border-slate-700 text-slate-300 hover:text-white cursor-pointer disabled:opacity-40"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isFilingPacket}
                  className="px-5 py-2 text-xs font-bold rounded-sm bg-emerald-500 hover:bg-emerald-400 text-black cursor-pointer disabled:opacity-50"
                >
                  {isFilingPacket
                    ? "Saving Permits..."
                    : filingPacket.isFullyFiled
                    ? `Save Permits (${filingPacket.totalCount} Forms)`
                    : `Confirm & File All ${filingPacket.totalCount} Forms`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SINGLE-FORM QUICK FILING MODAL */}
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

      {/* FULL DIGITAL RECORD VIEWER MODAL */}
      {activeDoc && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
          onClick={() => setActiveDoc(null)}
        >
          <div
            className="w-full max-w-4xl max-h-[90vh] flex flex-col bg-[#0E131D] border border-slate-700 rounded-sm shadow-2xl overflow-hidden relative"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 sm:p-5 border-b border-slate-800 bg-[#0A0E16] flex justify-between items-start gap-4 shrink-0">
              <div>
                <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#38bdf8]">
                  {activeDoc.bridgeRefNumber ? `${activeDoc.bridgeRefNumber} • ` : ""}
                  {activeDoc.docTypeLabel} • {activeDoc.date} • Read-Only
                </span>
                <h2 className="font-sans text-base sm:text-xl font-bold text-white mt-0.5">
                  {activeDoc.title}
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setActiveDoc(null)}
                className="w-9 h-9 flex items-center justify-center text-slate-400 hover:text-white cursor-pointer"
                aria-label="Close digital viewer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {confirmDigitalEditOpen && (
              <div className="fixed inset-0 z-60 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
                <div className="w-full max-w-md bg-[#0E131D] border border-amber-500/60 p-5 sm:p-6 rounded-sm shadow-2xl space-y-4">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-amber-300 block">
                    Verification Required
                  </span>
                  <h3 className="font-sans text-base font-bold text-white">
                    {editIsFiled
                      ? "Confirm Changes to Filed Record?"
                      : "Confirm Unfiling This Document?"}
                  </h3>
                  <p className="text-xs text-slate-300 font-sans leading-relaxed">
                    This form is already marked as filed
                    {activeDoc.filing?.filed_by_name
                      ? ` by ${activeDoc.filing.filed_by_name}`
                      : ""}
                    . Apply{" "}
                    <strong className="text-white">
                      {editIsFiled ? "these updated details" : "Unfiled status"}
                    </strong>{" "}
                    for all Nestlé accounts?
                  </p>
                  <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
                    <button
                      type="button"
                      onClick={() => setConfirmDigitalEditOpen(false)}
                      className="px-4 py-2 text-xs font-semibold rounded-sm border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={isSavingFiling}
                      onClick={executeSaveFilingDetails}
                      className="px-4 py-2 text-xs font-bold rounded-sm bg-amber-400 hover:bg-white text-black cursor-pointer"
                    >
                      {isSavingFiling ? "Saving..." : "Confirm & Save"}
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
              <form
                onSubmit={handleSaveFilingFormSubmit}
                className="p-4 sm:p-5 rounded-sm border border-emerald-500/35 bg-emerald-500/5 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="font-sans text-xs sm:text-sm font-bold text-emerald-300">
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
                    <span className="text-xs font-semibold text-white">
                      Filed in Nestlé System
                    </span>
                  </label>
                </div>

                {modalFeedback && (
                  <div
                    className={`p-2.5 rounded-sm border text-xs font-semibold ${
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
                    <label className="block font-mono text-[10px] font-bold uppercase text-slate-300 mb-1">
                      Nestlé Permit / Work Order / Reference #
                    </label>
                    <input
                      type="text"
                      value={editReference}
                      onChange={(e) => setEditReference(e.target.value)}
                      placeholder="e.g., Hot Work #4412, WO-88210"
                      className="w-full px-3 py-2 bg-[#080B11] border border-slate-700 text-xs text-white rounded-sm outline-none focus:border-emerald-400"
                    />
                  </div>

                  <div>
                    <label className="block font-mono text-[10px] font-bold uppercase text-slate-300 mb-1">
                      Linked Forms / Filing Notes
                    </label>
                    <input
                      type="text"
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                      placeholder="e.g., Applied to Line 5 Drain JHA & LOTO packet"
                      className="w-full px-3 py-2 bg-[#080B11] border border-slate-700 text-xs text-white rounded-sm outline-none focus:border-emerald-400"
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
                    className="px-5 py-2 bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-xs rounded-sm cursor-pointer transition-colors disabled:opacity-50"
                  >
                    {isSavingFiling
                      ? "Saving..."
                      : activeDoc.filing?.is_filed
                      ? "Verify & Update Filing"
                      : "Save Filing Status"}
                  </button>
                </div>
              </form>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="font-mono text-xs font-bold uppercase tracking-wider text-slate-400">
                  Complete IMC Record (Read-Only)
                </span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopyFullForm(activeDoc)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-sm bg-[#117AE0] hover:bg-white hover:text-black text-white cursor-pointer transition-colors"
                  >
                    {copiedKey === activeDoc.key ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Copied Full Form</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Full Form Text</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={busyPdfKey === activeDoc.key}
                    onClick={() => handleViewPdf(activeDoc)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-sm border border-slate-700 bg-[#0A0E16] hover:border-white text-white cursor-pointer transition-colors disabled:opacity-50"
                  >
                    <FileText className="w-3.5 h-3.5 text-[#38bdf8]" />
                    <span>{busyPdfKey === activeDoc.key ? "Generating PDF..." : "Open Official PDF"}</span>
                    <ExternalLink className="w-3 h-3 opacity-60" />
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

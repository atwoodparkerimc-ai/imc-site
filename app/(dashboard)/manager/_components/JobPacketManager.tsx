"use client";

// app/(dashboard)/manager/_components/JobPacketManager.tsx
import { useState, useEffect, useCallback, useMemo } from "react";
import {
  DailyPacketsOverview,
  PacketChildItem,
  getDailyJobPacketsOverview,
  assignInspectionToJha,
  approveStandaloneInspection,
  bundleAndReleaseHostPacket,
} from "@/lib/db/jobPacketOperations";
import {
  Search,
  X,
  RefreshCw,
  Calendar,
  CheckCircle2,
  Clock,
  Lock,
  AlertTriangle,
  Users,
  Layers,
  ShieldCheck,
  Link2,
  ChevronRight,
  ChevronLeft,
  Ticket,
  RotateCcw,
  Inbox,
  Check,
  PanelRightOpen,
} from "lucide-react";

interface JobPacketManagerProps {
  supabase: any;
  currentUserId: string;
  currentUserName: string;
  selectedLocation?: string;
}

type PacketFilterTab =
  | "ACTIVE"
  | "CLOSED"
  | "TRIAGE"
  | "AWAITING_HOST"
  | "FILED_BY_HOST"
  | "ALL";

type JobPacketItem = DailyPacketsOverview["packets"][number];

const CODE_META: Record<string, { short: string; label: string }> = {
  TC: { short: "TC", label: "Tools" },
  FL: { short: "FL", label: "Forklifts" },
  SL: { short: "SL", label: "Scissor" },
  BL: { short: "BL", label: "Boom" },
  LI: { short: "LI", label: "Ladders" },
  FP: { short: "FP", label: "Fall Prot" },
  GA: { short: "GA", label: "Grinders" },
  RP: { short: "RP", label: "Risk Audits" },
};

function getCodeLabel(code: string): string {
  return CODE_META[code]?.label || code;
}

export default function JobPacketManager({
  supabase,
  currentUserId,
  currentUserName,
  selectedLocation = "Nestle Springville",
}: JobPacketManagerProps) {
  const [selectedDate, setSelectedDate] = useState<string>("");
  const [activeTab, setActiveTab] = useState<PacketFilterTab>("ACTIVE");
  const [searchQuery, setSearchQuery] = useState<string>("");

  // Slide-over dossier drawer state
  const [activePacketId, setActivePacketId] = useState<string | null>(null);
  const [drawerCodeFilter, setDrawerCodeFilter] = useState<string>("ALL");

  const [overview, setOverview] = useState<DailyPacketsOverview>({
    packets: [],
    triageQueue: [],
    standaloneApproved: [],
  });
  const [loading, setLoading] = useState<boolean>(true);
  const [triageTargets, setTriageTargets] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  // Multi-JHA bundle & release modal state
  const [selectedJhaIds, setSelectedJhaIds] = useState<string[]>([]);
  const [bundleModalOpen, setBundleModalOpen] = useState<boolean>(false);
  const [bundleTitle, setBundleTitle] = useState<string>("");
  const [bundlePermitRef, setBundlePermitRef] = useState<string>("");
  const [bundleNotes, setBundleNotes] = useState<string>("");
  const [isBundling, setIsBundling] = useState<boolean>(false);
  const [bundleError, setBundleError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    const data = await getDailyJobPacketsOverview(
      supabase,
      selectedDate,
      selectedLocation || "Nestle Springville"
    );
    setOverview(data);
    setLoading(false);
  }, [supabase, selectedDate, selectedLocation]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Close drawer on Escape when modal isn't open
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !bundleModalOpen && activePacketId) {
        setActivePacketId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [bundleModalOpen, activePacketId]);

  const toggleSelectJha = (jhaId: string) => {
    setSelectedJhaIds((prev) =>
      prev.includes(jhaId) ? prev.filter((id) => id !== jhaId) : [...prev, jhaId]
    );
  };

  const openBundleModal = (targetIds: string[]) => {
    const chosen = overview.packets.filter(
      (p) => !p.jha.isMonthlyAuditPacket && targetIds.includes(p.jha.id)
    );
    if (chosen.length === 0) return;
    setSelectedJhaIds(chosen.map((c) => c.jha.id));
    setBundleTitle(
      chosen.length === 1
        ? chosen[0].jha.title
        : chosen.map((c) => c.jha.title).join(" + ")
    );
    setBundlePermitRef(
      chosen.find((c) => c.jha.host_packet?.host_permit_ref)?.jha.host_packet
        ?.host_permit_ref || ""
    );
    setBundleNotes("");
    setBundleError(null);
    setBundleModalOpen(true);
  };

  const handleConfirmBundleRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosen = overview.packets.filter(
      (p) => !p.jha.isMonthlyAuditPacket && selectedJhaIds.includes(p.jha.id)
    );
    if (chosen.length === 0) return;

    setIsBundling(true);
    setBundleError(null);
    try {
      const res = await bundleAndReleaseHostPacket(supabase, {
        jhas: chosen.map((c) => ({
          id: c.jha.id,
          bridge_ref_number: c.jha.bridge_ref_number,
          title: c.jha.title,
          location: c.jha.location,
        })),
        packetTitle: bundleTitle,
        hostPermitRef: bundlePermitRef,
        location: chosen[0].jha.location,
        verifiedById: currentUserId,
        verifiedByName: currentUserName,
        notes: bundleNotes,
      });

      if (!res.success) {
        setBundleError(res.error || "Failed to verify & release Host Packet.");
        return;
      }

      setBundleModalOpen(false);
      setSelectedJhaIds([]);
      setStatusBanner(
        `Verified & Released Host Permit Packet ${res.packetCode} (${chosen.length} JHA${
          chosen.length === 1 ? "" : "s"
        }) to Host Portal.`
      );
      await loadData();
    } catch (err: any) {
      setBundleError(err?.message || "Unexpected error releasing Host Packet.");
    } finally {
      setIsBundling(false);
    }
  };

  const handleAssignToPacket = async (item: PacketChildItem) => {
    const targetJhaId = triageTargets[item.id];
    if (!targetJhaId) {
      alert("Select a target Job Packet first.");
      return;
    }
    setBusyId(item.id);
    const res = await assignInspectionToJha(supabase, item.tableName, item.id, targetJhaId);
    setBusyId(null);
    if (!res.success) {
      alert("Error assigning inspection: " + res.error);
      return;
    }
    setStatusBanner(`Assigned ${item.bridgeRefNumber} (${item.workerName}) to Job Packet.`);
    await loadData();
  };

  const handleApproveStandalone = async (item: PacketChildItem) => {
    setBusyId(item.id);
    const res = await approveStandaloneInspection(supabase, item.tableName, item.id);
    setBusyId(null);
    if (!res.success) {
      alert("Error approving standalone item: " + res.error);
      return;
    }
    setStatusBanner(`Approved & released ${item.bridgeRefNumber} to Host Portal (Monthly Standalone Packet).`);
    await loadData();
  };

  const handleSignOffPacket = (jhaId: string) => {
    openBundleModal([jhaId]);
  };

  const isOpenStatus = (status: string) => {
    const s = String(status || "").toUpperCase();
    return s === "ACTIVE" || s === "PENDING" || s === "PAUSED";
  };

  const isClosedStatus = (status: string) => {
    const s = String(status || "").toUpperCase();
    return s === "COMPLETED" || s === "CLOSED" || s === "ARCHIVED";
  };

  const counts = useMemo(() => {
    const active = overview.packets.filter(
      (p) => !p.jha.isMonthlyAuditPacket && isOpenStatus(p.jha.status)
    ).length;
    const closed = overview.packets.filter(
      (p) => !p.jha.isMonthlyAuditPacket && isClosedStatus(p.jha.status)
    ).length;
    const awaitingHost = overview.packets.filter(
      (p) => Boolean(p.jha.host_packet) && !p.jha.host_filing?.is_filed
    ).length;
    const filedByHost = overview.packets.filter(
      (p) => Boolean(p.jha.host_packet) && Boolean(p.jha.host_filing?.is_filed)
    ).length;
    return {
      active,
      closed,
      triage: overview.triageQueue.length,
      awaitingHost,
      filedByHost,
      all: overview.packets.length,
    };
  }, [overview]);

  const filteredPackets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return overview.packets.filter((pkt) => {
      if (
        activeTab === "ACTIVE" &&
        (pkt.jha.isMonthlyAuditPacket || !isOpenStatus(pkt.jha.status))
      ) {
        return false;
      }
      if (
        activeTab === "CLOSED" &&
        (pkt.jha.isMonthlyAuditPacket || !isClosedStatus(pkt.jha.status))
      ) {
        return false;
      }
      if (
        activeTab === "AWAITING_HOST" &&
        (!pkt.jha.host_packet || pkt.jha.host_filing?.is_filed)
      ) {
        return false;
      }
      if (
        activeTab === "FILED_BY_HOST" &&
        (!pkt.jha.host_packet || !pkt.jha.host_filing?.is_filed)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        pkt.jha.bridge_ref_number.toLowerCase().includes(q) ||
        pkt.jha.title.toLowerCase().includes(q) ||
        pkt.jha.supervisor.toLowerCase().includes(q) ||
        (pkt.jha.host_packet?.packet_code || "").toLowerCase().includes(q) ||
        pkt.uniqueCrew.some((c) => c.name.toLowerCase().includes(q)) ||
        pkt.children.some(
          (c) =>
            c.bridgeRefNumber.toLowerCase().includes(q) ||
            c.workerName.toLowerCase().includes(q)
        )
      );
    });
  }, [overview.packets, activeTab, searchQuery]);

  const filteredTriage = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return overview.triageQueue;
    return overview.triageQueue.filter(
      (item) =>
        item.bridgeRefNumber.toLowerCase().includes(q) ||
        item.typeLabel.toLowerCase().includes(q) ||
        item.workerName.toLowerCase().includes(q) ||
        item.assetLabel.toLowerCase().includes(q) ||
        (item.taskNote || "").toLowerCase().includes(q)
    );
  }, [overview.triageQueue, searchQuery]);

  const selectableVisibleIds = useMemo(
    () =>
      filteredPackets
        .filter((p) => !p.jha.isMonthlyAuditPacket)
        .map((p) => p.jha.id),
    [filteredPackets]
  );

  const allVisibleSelected =
    selectableVisibleIds.length > 0 &&
    selectableVisibleIds.every((id) => selectedJhaIds.includes(id));

  const handleToggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedJhaIds((prev) =>
        prev.filter((id) => !selectableVisibleIds.includes(id))
      );
    } else {
      setSelectedJhaIds((prev) =>
        Array.from(new Set([...prev, ...selectableVisibleIds]))
      );
    }
  };

  // Active drawer packet & Prev/Next indices
  const activePacketIndex = useMemo(() => {
    if (!activePacketId) return -1;
    return filteredPackets.findIndex((p) => p.jha.id === activePacketId);
  }, [filteredPackets, activePacketId]);

  const activePacket: JobPacketItem | null = useMemo(() => {
    if (!activePacketId) return null;
    return (
      filteredPackets.find((p) => p.jha.id === activePacketId) ||
      overview.packets.find((p) => p.jha.id === activePacketId) ||
      null
    );
  }, [filteredPackets, overview.packets, activePacketId]);

  const openPacketDrawer = (jhaId: string) => {
    setActivePacketId(jhaId);
    setDrawerCodeFilter("ALL");
  };

  const navigateDrawer = (delta: -1 | 1) => {
    if (activePacketIndex < 0) return;
    const nextIdx = activePacketIndex + delta;
    if (nextIdx >= 0 && nextIdx < filteredPackets.length) {
      setActivePacketId(filteredPackets[nextIdx].jha.id);
      setDrawerCodeFilter("ALL");
    }
  };

  const formatTypeSummary = (typeCounts: Record<string, number>) => {
    const entries = Object.entries(typeCounts).sort((a, b) => b[1] - a[1]);
    if (entries.length === 0) return "No linked inspections yet";
    return entries
      .map(([code, count]) => `${count} ${getCodeLabel(code)}`)
      .join(" · ");
  };

  const getRowRailColor = (pkt: JobPacketItem, defectCount: number) => {
    if (defectCount > 0) return "border-l-red-500";
    if (pkt.jha.host_packet) {
      return pkt.jha.host_filing?.is_filed
        ? "border-l-emerald-500"
        : "border-l-amber-400";
    }
    return isOpenStatus(pkt.jha.status)
      ? "border-l-[#117AE0]"
      : "border-l-slate-700";
  };

  const tabs: Array<{ id: PacketFilterTab; label: string; count: number; alert?: boolean }> = [
    { id: "ACTIVE", label: "Active / Paused", count: counts.active },
    { id: "CLOSED", label: "Closed JHAs", count: counts.closed },
    { id: "TRIAGE", label: "Needs Assign", count: counts.triage, alert: counts.triage > 0 },
    { id: "AWAITING_HOST", label: "Awaiting Host", count: counts.awaitingHost },
    { id: "FILED_BY_HOST", label: "Filed by Nestlé", count: counts.filedByHost },
    { id: "ALL", label: "All Packets", count: counts.all },
  ];

  return (
    <div className="space-y-4 text-slate-100">
      {/* COMMAND HEADER & FILTER BAR */}
      <section className="rounded-sm border border-slate-800 bg-[#0E131D] shadow-xl overflow-hidden">
        <div className="h-[2px] w-full bg-gradient-to-r from-[#117AE0] via-[#38bdf8] to-transparent" />
        <div className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-[#38bdf8]" />
                <span className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-[#38bdf8]">
                  Bridge-Site • Multi-Day Job Packet &amp; Triage Command
                </span>
              </div>
              <h2 className="font-sans text-lg sm:text-xl font-bold tracking-tight text-white mt-0.5">
                Job Packets, Crew Breakdown &amp; Supervisor Sign-Off
              </h2>
            </div>

            {/* Search + Date + Refresh */}
            <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
              <div className="relative flex-1 sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search JHA #, packet, job, sup, worker..."
                  className="w-full pl-8 pr-8 py-2 bg-[#080B11] border border-slate-800 focus:border-[#117AE0] text-white placeholder:text-slate-500 text-xs rounded-sm outline-none font-sans"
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

              <div className="flex items-center gap-1">
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  title="Optional: filter to a single shift date"
                  className="px-2.5 py-2 bg-[#080B11] border border-slate-800 text-slate-300 text-xs font-mono rounded-sm outline-none focus:border-[#117AE0]"
                />
                {selectedDate && (
                  <button
                    type="button"
                    onClick={() => setSelectedDate("")}
                    className="px-2 py-2 bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[11px] font-semibold rounded-sm cursor-pointer hover:bg-amber-500/25"
                    title="Clear date filter"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={loadData}
                disabled={loading}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#080B11] border border-slate-800 hover:border-slate-600 text-xs font-semibold text-slate-200 hover:text-white rounded-sm cursor-pointer transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-slate-400 ${loading ? "animate-spin" : ""}`} />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          {/* Workflow Filter Bar */}
          <div className="flex flex-wrap items-center gap-1.5 pt-3 border-t border-slate-800/80">
            {tabs.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xs border transition-colors cursor-pointer ${
                    isActive
                      ? "bg-[#117AE0] border-[#117AE0] text-white"
                      : tab.alert
                      ? "bg-amber-500/10 border-amber-500/40 text-amber-300 hover:bg-amber-500/20"
                      : "bg-[#080B11] border-slate-800 text-slate-400 hover:text-white hover:border-slate-700"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`font-mono text-[11px] ${
                      isActive ? "text-white/90" : tab.alert ? "text-amber-200" : "text-slate-500"
                    }`}
                  >
                    ({tab.count})
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* STATUS BANNER */}
      {statusBanner && (
        <div className="px-4 py-3 rounded-sm bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-semibold flex justify-between items-center gap-3">
          <div className="flex items-center gap-2">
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

      {/* MULTI-JHA BUNDLE BAR */}
      {selectedJhaIds.length > 0 && activeTab !== "TRIAGE" && (
        <div className="px-4 py-3 rounded-sm bg-[#117AE0]/15 border border-[#117AE0]/70 flex flex-wrap items-center justify-between gap-3 shadow-lg">
          <div className="flex items-center gap-2.5 text-xs text-white font-sans">
            <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-xs bg-[#117AE0] font-mono text-[11px] font-bold">
              {selectedJhaIds.length} Selected
            </span>
            <span className="text-slate-200">
              Link crew JHAs from the same work area under one Host Permit-to-Work packet.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedJhaIds([])}
              className="px-3 py-1.5 text-xs font-semibold rounded-sm border border-slate-600 text-slate-300 hover:text-white cursor-pointer"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => openBundleModal(selectedJhaIds)}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold rounded-sm bg-emerald-500 hover:bg-emerald-400 text-black cursor-pointer transition-colors"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>
                Bundle &amp; Release to Host ({selectedJhaIds.length} JHA
                {selectedJhaIds.length === 1 ? "" : "s"})
              </span>
            </button>
          </div>
        </div>
      )}

      {/* TRIAGE VIEW (NEEDS ASSIGN) */}
      {activeTab === "TRIAGE" && (
        <section className="rounded-sm border border-amber-500/40 bg-[#0E131D] overflow-hidden shadow-xl">
          <div className="px-5 py-3.5 bg-[#0A0E16] border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Inbox className="w-4 h-4 text-amber-400" />
              <div>
                <h3 className="font-sans text-sm font-bold text-white">
                  Unassigned Inspections &amp; Quick Site Tasks
                </h3>
                <p className="font-sans text-[11px] text-slate-400">
                  Link orphaned inspections to a Job Packet or approve as Standalone.
                </p>
              </div>
            </div>
            <span className="font-mono text-[11px] font-bold px-2.5 py-1 rounded-xs bg-amber-500/15 border border-amber-500/40 text-amber-300">
              {filteredTriage.length} Pending
            </span>
          </div>

          {filteredTriage.length === 0 ? (
            <div className="p-10 text-center space-y-1.5">
              <CheckCircle2 className="w-7 h-7 text-emerald-400 mx-auto" />
              <p className="font-sans text-sm font-bold text-white">
                Zero Unassigned Inspections Pending Triage
              </p>
              <p className="font-sans text-xs text-slate-400">
                Every field inspection is cleanly linked to a JHA packet or approved standalone.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-800/80">
              {filteredTriage.map((item) => (
                <div
                  key={`${item.tableName}-${item.id}`}
                  className="px-5 py-3.5 border-l-4 border-l-amber-400 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-white/[0.02]"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                      <span className="text-[#38bdf8] font-bold">{item.bridgeRefNumber}</span>
                      <span className="text-slate-600">•</span>
                      <span className="text-slate-400">{item.inspectionDate}</span>
                      {item.hasDefect && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs bg-red-500/15 border border-red-500/40 text-[10px] font-bold text-red-300">
                          <AlertTriangle className="w-3 h-3" />
                          Defect Flagged
                        </span>
                      )}
                    </div>
                    <p className="font-sans text-sm font-semibold text-white">
                      {item.typeLabel} — {item.workerName}
                      <span className="font-normal text-slate-400"> ({item.assetLabel})</span>
                    </p>
                    {item.taskNote && (
                      <p className="font-sans text-xs text-amber-200/90">
                        <strong>Note:</strong> {item.taskNote}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      value={triageTargets[item.id] || ""}
                      onChange={(e) =>
                        setTriageTargets((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      className="max-w-xs bg-[#080B11] border border-slate-700 text-white text-xs font-sans px-2.5 py-1.5 rounded-sm outline-none focus:border-[#117AE0] cursor-pointer"
                    >
                      <option value="">-- Select Target Job Packet --</option>
                      {overview.packets
                        .filter((p) => !p.jha.isMonthlyAuditPacket)
                        .map((p) => (
                          <option key={p.jha.id} value={p.jha.id}>
                            {p.jha.bridge_ref_number} • {p.jha.title}
                          </option>
                        ))}
                    </select>

                    <button
                      type="button"
                      disabled={busyId === item.id || !triageTargets[item.id]}
                      onClick={() => handleAssignToPacket(item)}
                      className="px-3 py-1.5 bg-[#117AE0] hover:bg-white hover:text-black text-white text-xs font-semibold rounded-sm cursor-pointer disabled:opacity-40 transition-colors"
                    >
                      Assign
                    </button>

                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => handleApproveStandalone(item)}
                      className="px-3 py-1.5 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500 hover:text-black text-xs font-semibold rounded-sm cursor-pointer disabled:opacity-40 transition-colors"
                    >
                      Approve &amp; Release
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* HIGH-DENSITY JOB PACKETS LEDGER TABLE */}
      {activeTab !== "TRIAGE" && (
        <section className="rounded-sm border border-slate-800 bg-[#0E131D] shadow-xl overflow-hidden">
          {loading ? (
            <div className="p-14 text-center font-mono text-xs uppercase tracking-widest text-slate-400 animate-pulse">
              Loading multi-day job packets...
            </div>
          ) : filteredPackets.length === 0 ? (
            <div className="p-12 text-center space-y-1.5">
              <p className="font-sans text-sm font-bold text-slate-200">
                No Matching Job Packets
              </p>
              <p className="font-sans text-xs text-slate-500">
                Try switching workflow tabs or clearing your search and date filters.
              </p>
            </div>
          ) : (
            <>
              {/* Desktop Ledger Column Headers */}
              <div className="hidden xl:grid xl:grid-cols-12 gap-4 px-5 py-2.5 bg-[#0A0E16] border-b border-slate-800 font-mono text-[10px] font-bold uppercase tracking-widest text-slate-500 items-center">
                <div className="col-span-5 flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    disabled={selectableVisibleIds.length === 0}
                    onChange={handleToggleSelectAllVisible}
                    className="w-3.5 h-3.5 accent-[#117AE0] cursor-pointer disabled:opacity-30"
                    title="Select all visible JHAs to bundle"
                  />
                  <span>Packet / Job Scope</span>
                </div>
                <div className="col-span-3">Crew &amp; Linked Forms</div>
                <div className="col-span-2">Host Release</div>
                <div className="col-span-2 text-right">Actions</div>
              </div>

              <div className="divide-y divide-slate-800/80">
                {filteredPackets.map((pkt) => {
                  const defectCount = pkt.children.filter((c) => c.hasDefect).length;
                  const isSignedOff = Boolean(pkt.supervisorSignoff);
                  const isSelectedForBundle = selectedJhaIds.includes(pkt.jha.id);
                  const isDrawerOpen = activePacketId === pkt.jha.id;
                  const dateRangeLabel =
                    pkt.jha.date === pkt.jha.lastActivityDate
                      ? pkt.jha.date
                      : `${pkt.jha.date} → ${pkt.jha.lastActivityDate}`;
                  const railColor = getRowRailColor(pkt, defectCount);

                  return (
                    <div
                      key={pkt.jha.id}
                      onClick={() => openPacketDrawer(pkt.jha.id)}
                      className={`px-4 sm:px-5 py-3.5 border-l-4 grid grid-cols-1 xl:grid-cols-12 gap-3 xl:gap-4 items-start xl:items-center cursor-pointer transition-colors ${railColor} ${
                        isDrawerOpen
                          ? "bg-[#162033]"
                          : isSelectedForBundle
                          ? "bg-[#117AE0]/10"
                          : "hover:bg-white/[0.025]"
                      }`}
                    >
                      {/* COL 1: CHECKBOX + IDENTITY + JOB TITLE */}
                      <div className="xl:col-span-5 flex items-start gap-3 min-w-0">
                        <div
                          className="pt-0.5 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {!pkt.jha.isMonthlyAuditPacket ? (
                            <input
                              type="checkbox"
                              checked={isSelectedForBundle}
                              onChange={() => toggleSelectJha(pkt.jha.id)}
                              className="w-3.5 h-3.5 accent-[#117AE0] cursor-pointer"
                              aria-label={`Select ${pkt.jha.title} for bundling`}
                            />
                          ) : (
                            <span className="inline-block w-3.5" />
                          )}
                        </div>

                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                            <span className="text-[#38bdf8] font-bold">
                              {pkt.jha.bridge_ref_number}
                            </span>
                            <span className="text-slate-600">•</span>
                            <span className="text-slate-400">{dateRangeLabel}</span>
                            <span className="text-slate-600">•</span>
                            <span
                              className={`text-[10px] font-bold uppercase ${
                                pkt.jha.status === "ACTIVE"
                                  ? "text-emerald-400"
                                  : pkt.jha.status === "PENDING" || pkt.jha.status === "PAUSED"
                                  ? "text-amber-300"
                                  : "text-slate-500"
                              }`}
                            >
                              {pkt.jha.status}
                            </span>
                          </div>

                          <h3 className="font-sans text-sm sm:text-[15px] font-semibold text-white leading-snug truncate">
                            {pkt.jha.title}
                          </h3>

                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-sans">
                            <span>
                              Sup: <strong className="text-slate-200">{pkt.jha.supervisor}</strong>
                            </span>
                            {(pkt.jha.host_filing?.nestle_references || []).map((ptw) => (
                              <span
                                key={ptw}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs bg-slate-900 border border-slate-700 font-mono text-[10px] text-cyan-200"
                              >
                                <Ticket className="w-2.5 h-2.5 text-cyan-400" />
                                PTW #{ptw}
                              </span>
                            ))}
                          </div>

                          {pkt.jha.reopen_reason && !isSignedOff && (
                            <p className="inline-flex items-center gap-1 text-[11px] text-amber-300 font-sans">
                              <RotateCcw className="w-3 h-3 shrink-0" />
                              <span className="truncate">
                                Reopened{pkt.jha.reopened_by_name ? ` (${pkt.jha.reopened_by_name})` : ""}:{" "}
                                {pkt.jha.reopen_reason}
                              </span>
                            </p>
                          )}
                        </div>
                      </div>

                      {/* COL 2: CREW & NEUTRAL FORM INVENTORY */}
                      <div className="xl:col-span-3 pl-6 xl:pl-0 space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                          <span className="inline-flex items-center gap-1 text-slate-200 font-semibold">
                            <Users className="w-3.5 h-3.5 text-slate-400" />
                            {pkt.uniqueCrew.length} Crew
                          </span>
                          <span className="text-slate-600">•</span>
                          <span className="inline-flex items-center gap-1 text-slate-200 font-semibold">
                            <Layers className="w-3.5 h-3.5 text-slate-400" />
                            {pkt.children.length} Form{pkt.children.length === 1 ? "" : "s"}
                          </span>
                          {defectCount > 0 && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs bg-red-500/15 border border-red-500/40 text-[10px] font-bold text-red-300">
                              <AlertTriangle className="w-3 h-3" />
                              {defectCount} Defect{defectCount === 1 ? "" : "s"}
                            </span>
                          )}
                        </div>
                        <p className="font-sans text-[11px] text-slate-400 truncate">
                          {formatTypeSummary(pkt.typeCounts)}
                        </p>
                      </div>

                      {/* COL 3: HOST RELEASE STATUS */}
                      <div className="xl:col-span-2 pl-6 xl:pl-0">
                        {pkt.jha.host_packet ? (
                          pkt.jha.host_filing?.is_filed ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold text-emerald-400">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                Filed by Nestlé
                              </span>
                              <p className="font-mono text-[10px] text-slate-400 truncate">
                                {pkt.jha.host_packet.packet_code}
                                {pkt.jha.host_filing.filed_by_name
                                  ? ` • ${pkt.jha.host_filing.filed_by_name}`
                                  : ""}
                              </p>
                            </div>
                          ) : (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold text-amber-300">
                                <Clock className="w-3.5 h-3.5 shrink-0" />
                                Awaiting Host
                              </span>
                              <p className="font-mono text-[10px] text-slate-400 truncate">
                                {pkt.jha.host_packet.packet_code}
                                {pkt.jha.host_filing && pkt.jha.host_filing.filed_count > 0
                                  ? ` • ${pkt.jha.host_filing.filed_count}/${pkt.jha.host_filing.total_count}`
                                  : ""}
                              </p>
                            </div>
                          )
                        ) : (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-slate-400">
                              <Lock className="w-3 h-3 shrink-0 text-slate-500" />
                              Internal Only
                            </span>
                            <p className="font-sans text-[10px] text-slate-500">
                              Not released to Host
                            </p>
                          </div>
                        )}
                      </div>

                      {/* COL 4: ACTIONS */}
                      <div
                        className="xl:col-span-2 pl-6 xl:pl-0 flex flex-wrap xl:justify-end items-center gap-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => openPacketDrawer(pkt.jha.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xs border border-slate-700 bg-[#0A0E16] hover:border-slate-500 text-xs font-semibold text-slate-200 hover:text-white cursor-pointer transition-colors"
                          title="Open Packet Dossier Drawer"
                        >
                          <PanelRightOpen className="w-3.5 h-3.5 text-[#38bdf8]" />
                          <span>Inspect</span>
                        </button>

                        {isSignedOff && pkt.supervisorSignoff ? (
                          <span
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xs bg-emerald-500/10 border border-emerald-500/35 font-mono text-[10px] font-bold text-emerald-300"
                            title={`Signed by ${pkt.supervisorSignoff.signed_off_by_name} on ${new Date(
                              pkt.supervisorSignoff.signed_off_at
                            ).toLocaleDateString()}`}
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            Verified
                          </span>
                        ) : pkt.jha.isMonthlyAuditPacket ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xs bg-slate-900 border border-slate-700 font-mono text-[10px] font-bold text-slate-300">
                            Auto-Bundled
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={busyId === pkt.jha.id}
                            onClick={() => handleSignOffPacket(pkt.jha.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xs bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-bold cursor-pointer transition-colors disabled:opacity-50"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Sign Off</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="px-5 py-2.5 bg-[#0A0E16] border-t border-slate-800 flex items-center justify-between text-[11px] font-mono text-slate-500">
                <span>
                  Showing {filteredPackets.length} of {overview.packets.length} total packets
                </span>
                <span>Click any row to open the slide-over dossier</span>
              </div>
            </>
          )}
        </section>
      )}

      {/* STANDALONE APPROVED SECTION */}
      {overview.standaloneApproved.length > 0 && (
        <section className="rounded-sm border border-slate-800 bg-[#0E131D] overflow-hidden">
          <div className="px-5 py-3 bg-[#0A0E16] border-b border-slate-800 flex items-center justify-between">
            <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-emerald-400">
              Standalone Approved &amp; Released to Host ({overview.standaloneApproved.length})
            </span>
          </div>
          <div className="divide-y divide-slate-800/70">
            {overview.standaloneApproved.map((item) => (
              <div
                key={`${item.tableName}-${item.id}`}
                className="px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs hover:bg-white/[0.02]"
              >
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="font-mono text-[11px] font-bold text-emerald-300">
                    {item.bridgeRefNumber}
                  </span>
                  <span className="text-slate-600">•</span>
                  <span className="font-mono text-[11px] text-slate-400">
                    {item.inspectionDate}
                  </span>
                  <span className="text-slate-600">•</span>
                  <span className="font-sans font-semibold text-white">
                    {item.typeLabel} — {item.workerName}
                  </span>
                  <span className="font-sans text-slate-400">({item.assetLabel})</span>
                  {item.taskNote && (
                    <span className="font-sans text-slate-300">• {item.taskNote}</span>
                  )}
                </div>
                <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase text-emerald-400">
                  <CheckCircle2 className="w-3 h-3" />
                  Released (SA-{String(item.inspectionDate || "").slice(0, 7)})
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* SLIDE-OVER PACKET DOSSIER DRAWER */}
      {activePacket && (() => {
        const pkt = activePacket;
        const defectCount = pkt.children.filter((c) => c.hasDefect).length;
        const isSignedOff = Boolean(pkt.supervisorSignoff);
        const isSelectedForBundle = selectedJhaIds.includes(pkt.jha.id);
        const dateRangeLabel =
          pkt.jha.date === pkt.jha.lastActivityDate
            ? pkt.jha.date
            : `${pkt.jha.date} → ${pkt.jha.lastActivityDate}`;

        const visibleChildren =
          drawerCodeFilter === "ALL"
            ? pkt.children
            : drawerCodeFilter === "DEFECTS"
            ? pkt.children.filter((c) => c.hasDefect)
            : pkt.children.filter((c) => c.code === drawerCodeFilter);

        return (
          <div
            className="fixed inset-0 z-40 flex justify-end bg-black/70 backdrop-blur-xs"
            onClick={() => setActivePacketId(null)}
          >
            <aside
              className="w-full max-w-2xl h-full bg-[#0E131D] border-l border-slate-700 shadow-2xl flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Top Accent Bar */}
              <div
                className={`h-[3px] w-full shrink-0 ${
                  defectCount > 0
                    ? "bg-red-500"
                    : pkt.jha.host_filing?.is_filed
                    ? "bg-emerald-500"
                    : pkt.jha.host_packet
                    ? "bg-amber-400"
                    : "bg-[#117AE0]"
                }`}
              />

              {/* Drawer Header */}
              <div className="px-5 py-4 bg-[#0A0E16] border-b border-slate-800 space-y-3 shrink-0">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                      <span className="px-2 py-0.5 rounded-xs bg-[#117AE0]/15 border border-[#117AE0]/40 text-[#38bdf8] font-bold">
                        {pkt.jha.bridge_ref_number}
                      </span>
                      {pkt.jha.host_packet && (
                        <span className="px-2 py-0.5 rounded-xs bg-slate-900 border border-slate-700 text-slate-200 font-bold">
                          {pkt.jha.host_packet.packet_code}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 text-slate-400">
                        <Calendar className="w-3 h-3 text-slate-500" />
                        {dateRangeLabel}
                      </span>
                    </div>

                    <h3 className="font-sans text-lg font-bold text-white leading-snug">
                      {pkt.jha.title}
                    </h3>

                    <p className="font-sans text-xs text-slate-400">
                      Supervisor: <strong className="text-slate-200">{pkt.jha.supervisor}</strong>
                      <span className="mx-2 text-slate-600">•</span>
                      <span>{pkt.jha.location}</span>
                    </p>
                  </div>

                  {/* Prev / Next + Close */}
                  <div className="flex items-center gap-1 shrink-0">
                    {activePacketIndex >= 0 && (
                      <>
                        <button
                          type="button"
                          disabled={activePacketIndex <= 0}
                          onClick={() => navigateDrawer(-1)}
                          className="p-1.5 rounded-xs border border-slate-800 bg-[#0E131D] text-slate-300 hover:text-white hover:border-slate-600 cursor-pointer disabled:opacity-30"
                          title="Previous packet"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={activePacketIndex >= filteredPackets.length - 1}
                          onClick={() => navigateDrawer(1)}
                          className="p-1.5 rounded-xs border border-slate-800 bg-[#0E131D] text-slate-300 hover:text-white hover:border-slate-600 cursor-pointer disabled:opacity-30"
                          title="Next packet"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setActivePacketId(null)}
                      className="p-1.5 ml-1 rounded-xs text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                      aria-label="Close dossier"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* 4-Tile Audit Telemetry Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="p-2.5 rounded-sm bg-[#0E131D] border border-slate-800">
                    <span className="font-mono text-[10px] uppercase text-slate-400 block">
                      Crew Roster
                    </span>
                    <span className="font-sans text-xs font-bold text-white mt-0.5 block">
                      {pkt.uniqueCrew.length} Unique ({pkt.crewSignoffs.length} in)
                    </span>
                  </div>

                  <div className="p-2.5 rounded-sm bg-[#0E131D] border border-slate-800">
                    <span className="font-mono text-[10px] uppercase text-slate-400 block">
                      Linked Forms
                    </span>
                    <span className="font-sans text-xs font-bold text-white mt-0.5 block">
                      {pkt.children.length} Record{pkt.children.length === 1 ? "" : "s"}
                    </span>
                  </div>

                  <div
                    className={`p-2.5 rounded-sm border ${
                      defectCount > 0
                        ? "bg-red-500/10 border-red-500/40"
                        : "bg-[#0E131D] border-slate-800"
                    }`}
                  >
                    <span
                      className={`font-mono text-[10px] uppercase block ${
                        defectCount > 0 ? "text-red-300" : "text-emerald-400"
                      }`}
                    >
                      Defect Audit
                    </span>
                    <span className="font-sans text-xs font-bold text-white mt-0.5 block">
                      {defectCount > 0
                        ? `${defectCount} Flagged`
                        : "All Clear"}
                    </span>
                  </div>

                  <div className="p-2.5 rounded-sm bg-[#0E131D] border border-slate-800">
                    <span className="font-mono text-[10px] uppercase text-slate-400 block">
                      Host Status
                    </span>
                    <span
                      className={`font-sans text-xs font-bold mt-0.5 block truncate ${
                        pkt.jha.host_filing?.is_filed
                          ? "text-emerald-400"
                          : pkt.jha.host_packet
                          ? "text-amber-300"
                          : "text-slate-300"
                      }`}
                    >
                      {pkt.jha.host_filing?.is_filed
                        ? "Filed by Nestlé"
                        : pkt.jha.host_packet
                        ? "Awaiting Host"
                        : "Internal Only"}
                    </span>
                  </div>
                </div>

                {/* Drawer Action Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  {!pkt.jha.isMonthlyAuditPacket ? (
                    <button
                      type="button"
                      onClick={() => toggleSelectJha(pkt.jha.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs text-xs font-semibold border cursor-pointer transition-colors ${
                        isSelectedForBundle
                          ? "bg-[#117AE0]/20 border-[#117AE0] text-[#38bdf8]"
                          : "bg-[#0E131D] border-slate-700 text-slate-300 hover:text-white"
                      }`}
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>
                        {isSelectedForBundle ? "Selected for Bundle ✓" : "Select to Multi-Bundle"}
                      </span>
                    </button>
                  ) : (
                    <span className="font-mono text-[11px] text-slate-400">
                      Monthly Risk Prediction Audit Bundle
                    </span>
                  )}

                  {isSignedOff && pkt.supervisorSignoff ? (
                    <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xs bg-emerald-500/10 border border-emerald-500/35 text-xs">
                      <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span className="text-emerald-300 font-semibold">
                        Verified by {pkt.supervisorSignoff.signed_off_by_name}
                      </span>
                      <span className="font-mono text-[10px] text-slate-400">
                        ({new Date(pkt.supervisorSignoff.signed_off_at).toLocaleDateString()})
                      </span>
                    </div>
                  ) : !pkt.jha.isMonthlyAuditPacket ? (
                    <button
                      type="button"
                      onClick={() => handleSignOffPacket(pkt.jha.id)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xs bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-bold cursor-pointer transition-colors"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      <span>Verify &amp; Release to Host</span>
                    </button>
                  ) : null}
                </div>
              </div>

              {/* Drawer Scrollable Body */}
              <div className="flex-1 overflow-y-auto p-5 space-y-6">
                {pkt.jha.reopen_reason && !isSignedOff && (
                  <div className="p-3 rounded-sm bg-amber-500/10 border border-amber-500/40 flex items-start gap-2.5 text-xs text-amber-200 font-sans">
                    <RotateCcw className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <strong>
                        Reopened{pkt.jha.reopened_by_name ? ` by ${pkt.jha.reopened_by_name}` : ""}:
                      </strong>{" "}
                      {pkt.jha.reopen_reason}
                    </div>
                  </div>
                )}

                {/* Linked Nestlé Permits (if present) */}
                {(pkt.jha.host_filing?.nestle_references || []).length > 0 && (
                  <div className="space-y-2">
                    <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-400 block">
                      Linked Host Permits / PTW #s
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {(pkt.jha.host_filing?.nestle_references || []).map((ptw) => (
                        <span
                          key={ptw}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs bg-slate-900 border border-slate-700 font-mono text-[11px] font-bold text-cyan-200"
                        >
                          <Ticket className="w-3 h-3 text-cyan-400" />
                          PTW #{ptw}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Section 1: Deduplicated Crew Roster */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-400">
                      Crew Roster ({pkt.uniqueCrew.length} Unique • {pkt.crewSignoffs.length} Daily Sign-Ins)
                    </span>
                  </div>
                  {pkt.uniqueCrew.length === 0 ? (
                    <p className="font-sans text-xs text-slate-500">
                      No crew signatures recorded yet.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {pkt.uniqueCrew.map((member) => (
                        <span
                          key={member.name}
                          title={`Signed on: ${member.dates.join(", ")}`}
                          className="px-2.5 py-1 rounded-xs bg-[#0A0E16] border border-slate-800 text-xs font-sans font-medium text-slate-200 inline-flex items-center gap-1.5"
                        >
                          <Check className="w-3 h-3 text-emerald-400" />
                          <span>{member.name}</span>
                          {member.shiftCount > 1 && (
                            <span className="px-1.5 py-0.2 bg-slate-800 font-mono text-[10px] font-bold text-[#38bdf8] rounded-xs">
                              {member.shiftCount}d
                            </span>
                          )}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Section 2: Linked Safety Forms */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-400">
                      Linked Safety Forms ({visibleChildren.length} of {pkt.children.length})
                    </span>
                  </div>

                  {/* Neutral Filter Chips */}
                  {pkt.children.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setDrawerCodeFilter("ALL")}
                        className={`px-2.5 py-1 rounded-xs text-[11px] font-semibold cursor-pointer transition-colors ${
                          drawerCodeFilter === "ALL"
                            ? "bg-slate-200 text-black"
                            : "bg-[#0A0E16] border border-slate-800 text-slate-400 hover:text-white"
                        }`}
                      >
                        All <span className="font-mono">({pkt.children.length})</span>
                      </button>

                      {defectCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setDrawerCodeFilter("DEFECTS")}
                          className={`px-2.5 py-1 rounded-xs text-[11px] font-semibold cursor-pointer transition-colors ${
                            drawerCodeFilter === "DEFECTS"
                              ? "bg-red-500 text-white"
                              : "bg-red-500/10 border border-red-500/40 text-red-300 hover:bg-red-500/20"
                          }`}
                        >
                          Defects Only <span className="font-mono">({defectCount})</span>
                        </button>
                      )}

                      {Object.entries(pkt.typeCounts).map(([code, count]) => (
                        <button
                          key={code}
                          type="button"
                          onClick={() => setDrawerCodeFilter(code)}
                          className={`px-2.5 py-1 rounded-xs text-[11px] font-semibold cursor-pointer transition-colors ${
                            drawerCodeFilter === code
                              ? "bg-[#117AE0] text-white"
                              : "bg-[#0A0E16] border border-slate-800 text-slate-400 hover:text-white"
                          }`}
                        >
                          {getCodeLabel(code)} <span className="font-mono opacity-80">({count})</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {visibleChildren.length === 0 ? (
                    <div className="p-6 rounded-sm bg-[#0A0E16] border border-dashed border-slate-800 text-center text-xs text-slate-500">
                      No equipment or tool inspections in this category.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-800/70 border border-slate-800 rounded-sm bg-[#0A0E16]">
                      {visibleChildren.map((child) => (
                        <div
                          key={`${child.tableName}-${child.id}`}
                          className="px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
                              <span className="text-[#38bdf8] font-bold">
                                {child.bridgeRefNumber}
                              </span>
                              <span className="text-slate-600">•</span>
                              <span className="text-slate-400">{child.inspectionDate}</span>
                              <span className="text-slate-600">•</span>
                              <span className="text-slate-400 uppercase">{child.typeLabel}</span>
                            </div>
                            <p className="font-sans text-xs text-white font-medium truncate">
                              {child.workerName}{" "}
                              <span className="text-slate-400 font-normal">
                                ({child.assetLabel})
                              </span>
                            </p>
                          </div>

                          <div className="shrink-0">
                            {child.hasDefect ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-red-500/15 border border-red-500/40 font-mono text-[10px] font-bold text-red-300">
                                <AlertTriangle className="w-3 h-3" />
                                {child.defectSummary || "Defect"}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-emerald-500/10 font-mono text-[10px] font-bold text-emerald-400">
                                <Check className="w-3 h-3" />
                                Clear
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </aside>
          </div>
        );
      })()}

      {/* HOST PERMIT PACKET RELEASE MODAL */}
      {bundleModalOpen && (() => {
        const chosenPackets = overview.packets.filter(
          (p) => !p.jha.isMonthlyAuditPacket && selectedJhaIds.includes(p.jha.id)
        );
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4"
            onClick={() => {
              if (!isBundling) setBundleModalOpen(false);
            }}
          >
            <div
              className="w-full max-w-xl rounded-sm border border-[#117AE0] bg-[#0E131D] shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 bg-[#0A0E16] border-b border-slate-800 flex items-start justify-between gap-3">
                <div>
                  <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#38bdf8] block">
                    Bridge-Site • Host Permit Packet Release
                  </span>
                  <h3 className="font-sans text-base font-bold text-white mt-0.5">
                    Verify &amp; Release to Host ({chosenPackets.length} JHA
                    {chosenPackets.length === 1 ? "" : "s"})
                  </h3>
                </div>
                <button
                  type="button"
                  disabled={isBundling}
                  onClick={() => setBundleModalOpen(false)}
                  className="text-slate-400 hover:text-white cursor-pointer disabled:opacity-40"
                  aria-label="Close modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleConfirmBundleRelease} className="p-5 space-y-4">
                {bundleError && (
                  <div className="p-3 rounded-sm bg-red-500/15 border border-red-500/50 text-xs font-semibold text-red-300">
                    [RELEASE ERROR] {bundleError}
                  </div>
                )}

                <div className="space-y-1.5">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                    Included JHA Packet{chosenPackets.length === 1 ? "" : "s"}
                  </span>
                  <div className="max-h-36 overflow-y-auto divide-y divide-slate-800 border border-slate-800 rounded-sm bg-[#080B11]">
                    {chosenPackets.map((pkt) => (
                      <div
                        key={pkt.jha.id}
                        className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono text-[10px] font-bold text-[#38bdf8] shrink-0">
                            {pkt.jha.bridge_ref_number}
                          </span>
                          <span className="font-sans font-semibold text-white truncate">
                            {pkt.jha.title}
                          </span>
                        </div>
                        <span className="font-mono text-[10px] text-slate-400 shrink-0">
                          {pkt.uniqueCrew.length} crew • {pkt.children.length} forms
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-300 block">
                    Host Packet Title *
                  </label>
                  <input
                    type="text"
                    required
                    value={bundleTitle}
                    onChange={(e) => setBundleTitle(e.target.value)}
                    placeholder="e.g. Line 4 Ammonia Pipe Tie-In"
                    className="w-full px-3 py-2 rounded-sm bg-[#080B11] border border-slate-700 focus:border-[#38bdf8] text-xs font-sans font-semibold text-white outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-300 block">
                    Host Permit / PTW Reference # (Optional)
                  </label>
                  <input
                    type="text"
                    value={bundlePermitRef}
                    onChange={(e) => setBundlePermitRef(e.target.value)}
                    placeholder="e.g. PTW-2026-4812 (leave blank if host assigns later)"
                    className="w-full px-3 py-2 rounded-sm bg-[#080B11] border border-slate-700 focus:border-[#38bdf8] text-xs text-white outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-300 block">
                    Supervisor Verification Notes (Optional)
                  </label>
                  <textarea
                    rows={3}
                    value={bundleNotes}
                    onChange={(e) => setBundleNotes(e.target.value)}
                    placeholder="Confirm all linked inspections, crew sign-ins, and permits were reviewed..."
                    className="w-full px-3 py-2 rounded-sm bg-[#080B11] border border-slate-700 focus:border-[#38bdf8] text-xs text-white outline-none resize-none"
                  />
                </div>

                <div className="p-3 rounded-sm bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 font-sans">
                  <strong>Supervisor Sign-Off ({currentUserName}):</strong> Confirming stamps this packet as{" "}
                  <strong>VERIFIED</strong> and releases it to the Host Portal under the active Host Visibility Mode.
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
                  <button
                    type="button"
                    disabled={isBundling}
                    onClick={() => setBundleModalOpen(false)}
                    className="px-4 py-2 rounded-sm border border-slate-700 text-xs font-semibold text-slate-300 hover:text-white cursor-pointer disabled:opacity-40"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isBundling || !bundleTitle.trim()}
                    className="px-5 py-2 rounded-sm bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-bold cursor-pointer transition-colors disabled:opacity-50"
                  >
                    {isBundling ? "Releasing Packet..." : "Confirm & Release to Host"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

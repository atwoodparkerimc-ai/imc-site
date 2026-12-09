"use client";

// app/(dashboard)/manager/_components/JobPacketManager.tsx
import { useState, useEffect, useCallback, useMemo } from "react";
import {
  DailyPacketsOverview,
  PacketChildItem,
  getDailyJobPacketsOverview,
  assignInspectionToJha,
  approveStandaloneInspection,
  signOffJobPacket,
  bundleAndReleaseHostPacket,
} from "@/lib/db/jobPacketOperations";

interface JobPacketManagerProps {
  supabase: any;
  currentUserId: string;
  currentUserName: string;
  selectedLocation?: string;
}

type PacketFilterTab = "ACTIVE" | "CLOSED" | "TRIAGE" | "AWAITING_HOST" | "FILED_BY_HOST" | "ALL";

const CODE_LABELS: Record<string, { short: string; name: string; pill: string }> = {
  TC: { short: "TC", name: "Tool Checks", pill: "bg-cyan-500/15 border-cyan-500/40 text-cyan-300" },
  FL: { short: "FL", name: "Forklifts", pill: "bg-amber-500/15 border-amber-500/40 text-amber-300" },
  SL: { short: "SL", name: "Scissor Lifts", pill: "bg-purple-500/15 border-purple-500/40 text-purple-300" },
  BL: { short: "BL", name: "Boom Lifts", pill: "bg-indigo-500/15 border-indigo-500/40 text-indigo-300" },
  LI: { short: "LI", name: "Ladders", pill: "bg-emerald-500/15 border-emerald-500/40 text-emerald-300" },
  FP: { short: "FP", name: "Fall Protection", pill: "bg-rose-500/15 border-rose-500/40 text-rose-300" },
  GA: { short: "GA", name: "Grinder Audits", pill: "bg-orange-500/15 border-orange-500/40 text-orange-300" },
  RP: { short: "RP", name: "Risk Predictions", pill: "bg-purple-500/15 border-purple-500/40 text-purple-300" },
};

export default function JobPacketManager({
  supabase,
  currentUserId,
  currentUserName,
  selectedLocation = "Nestle Springville",
}: JobPacketManagerProps) {
  const [selectedDate, setSelectedDate] = useState<string>(""); // Blank = show full multi-day jobs
  const [activeTab, setActiveTab] = useState<PacketFilterTab>("ACTIVE");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [expandedPackets, setExpandedPackets] = useState<Record<string, boolean>>({});
  const [packetCodeFilter, setPacketCodeFilter] = useState<Record<string, string>>({});

  const [overview, setOverview] = useState<DailyPacketsOverview>({
    packets: [],
    triageQueue: [],
    standaloneApproved: [],
  });
  const [loading, setLoading] = useState<boolean>(true);
  const [triageTargets, setTriageTargets] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [selectedJhaIds, setSelectedJhaIds] = useState<string[]>([]);
  const [bundleModalOpen, setBundleModalOpen] = useState<boolean>(false);
  const [bundleTitle, setBundleTitle] = useState<string>("");
  const [bundlePermitRef, setBundlePermitRef] = useState<string>("");
  const [bundleNotes, setBundleNotes] = useState<string>("");
  const [isBundling, setIsBundling] = useState<boolean>(false);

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

  const toggleExpand = (jhaId: string) => {
    setExpandedPackets((prev) => ({ ...prev, [jhaId]: !prev[jhaId] }));
  };

  const toggleSelectJha = (jhaId: string) => {
    setSelectedJhaIds((prev) =>
      prev.includes(jhaId) ? prev.filter((id) => id !== jhaId) : [...prev, jhaId]
    );
  };

  const openBundleModal = (targetIds: string[]) => {
    const chosen = overview.packets.filter((p) => targetIds.includes(p.jha.id));
    if (chosen.length === 0) return;
    setSelectedJhaIds(targetIds);
    setBundleTitle(
      chosen.length === 1
        ? chosen[0].jha.title
        : chosen.map((c) => c.jha.title).join(" + ")
    );
    setBundlePermitRef(chosen.find((c) => c.jha.host_packet?.host_permit_ref)?.jha.host_packet?.host_permit_ref || "");
    setBundleNotes("");
    setBundleModalOpen(true);
  };

  const handleConfirmBundleRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosen = overview.packets.filter((p) => selectedJhaIds.includes(p.jha.id));
    if (chosen.length === 0) return;

    setIsBundling(true);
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
    setIsBundling(false);

    if (!res.success) {
      alert("Failed to verify & release Host Packet: " + res.error);
      return;
    }

    setBundleModalOpen(false);
    setSelectedJhaIds([]);
    setStatusBanner(
      `Verified & Released Host Permit Packet ${res.packetCode} (${chosen.length} JHA${chosen.length === 1 ? "" : "s"}) to Host Portal.`
    );
    await loadData();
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
    setStatusBanner(`Approved ${item.bridgeRefNumber} as verified standalone task.`);
    await loadData();
  };

  const handleSignOffPacket = async (jhaId: string, bridgeRefNumber: string, title: string) => {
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
      if (activeTab === "ACTIVE" && (pkt.jha.isMonthlyAuditPacket || !isOpenStatus(pkt.jha.status))) {
        return false;
      }
      if (activeTab === "CLOSED" && (pkt.jha.isMonthlyAuditPacket || !isClosedStatus(pkt.jha.status))) {
        return false;
      }
      if (activeTab === "AWAITING_HOST" && (!pkt.jha.host_packet || pkt.jha.host_filing?.is_filed)) {
        return false;
      }
      if (activeTab === "FILED_BY_HOST" && (!pkt.jha.host_packet || !pkt.jha.host_filing?.is_filed)) {
        return false;
      }
      if (!q) return true;
      return (
        pkt.jha.bridge_ref_number.toLowerCase().includes(q) ||
        pkt.jha.title.toLowerCase().includes(q) ||
        pkt.jha.supervisor.toLowerCase().includes(q) ||
        pkt.uniqueCrew.some((c) => c.name.toLowerCase().includes(q)) ||
        pkt.children.some(
          (c) =>
            c.bridgeRefNumber.toLowerCase().includes(q) ||
            c.workerName.toLowerCase().includes(q)
        )
      );
    });
  }, [overview.packets, activeTab, searchQuery]);

  return (
    <div className="space-y-4 font-mono text-slate-100">
      {/* COMMAND HEADER & FILTER BAR */}
      <div className="p-4 border rounded-sm bg-[var(--color-brand-card)] border-[var(--color-brand-border)] space-y-3.5">
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 bg-[var(--color-brand-blue)] animate-pulse" />
              <span className="text-[10px] font-black uppercase tracking-widest text-[var(--color-brand-blue)]">
                Bridge-Site V2 • Multi-Day Job Packet &amp; Triage Command
              </span>
            </div>
            <h2 className="text-base sm:text-lg font-black uppercase text-white mt-0.5">
              Job Packets, Crew Breakdown &amp; Supervisor Sign-Off
            </h2>
          </div>

          {/* Search + Optional Date Filter + Refresh */}
          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search JHA #, job title, supervisor, or worker..."
              className="flex-1 sm:w-64 px-3 py-1.5 bg-[var(--color-brand-bg)] border border-[var(--color-brand-border)] focus:border-[var(--color-brand-blue)] text-white text-xs rounded-sm outline-none font-sans"
            />
            <div className="flex items-center gap-1">
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                title="Optional: filter to a single shift date"
                className="px-2.5 py-1.5 bg-[var(--color-brand-bg)] border border-[var(--color-brand-border)] text-slate-300 text-xs rounded-sm outline-none focus:border-[var(--color-brand-blue)]"
              />
              {selectedDate && (
                <button
                  type="button"
                  onClick={() => setSelectedDate("")}
                  className="px-2 py-1.5 bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[10px] font-black uppercase rounded-sm cursor-pointer"
                >
                  Clear Date
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={loadData}
              className="px-3 py-1.5 bg-[var(--color-brand-bg)] border border-[var(--color-brand-border)] hover:border-white text-xs font-bold uppercase text-slate-200 rounded-sm cursor-pointer"
            >
              ↻ Refresh
            </button>
          </div>
        </div>

        {/* Status Filter Pills */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--color-brand-border)]">
          {(
            [
              { id: "ACTIVE", label: `Active / Paused JHAs (${counts.active})` },
              { id: "CLOSED", label: `Closed JHAs (${counts.closed})` },
              { id: "TRIAGE", label: `Needs Assign (${counts.triage})` },
              { id: "AWAITING_HOST", label: `Awaiting Host Filing (${counts.awaitingHost})` },
              { id: "FILED_BY_HOST", label: `Filed by Nestlé (${counts.filedByHost})` },
              { id: "ALL", label: `All Packets (${counts.all})` },
            ] as Array<{ id: PacketFilterTab; label: string }>
          ).map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 text-[11px] font-black uppercase rounded-sm border transition-all cursor-pointer ${
                  isActive
                    ? "bg-[var(--color-brand-blue)] border-[var(--color-brand-blue)] text-white"
                    : "bg-[var(--color-brand-bg)] border-[var(--color-brand-border)] text-slate-400 hover:text-white"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {statusBanner && (
        <div className="p-3 rounded-sm bg-emerald-500/10 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex justify-between items-center">
          <span>✓ {statusBanner}</span>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="text-xs text-slate-400 hover:text-white cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* UNASSIGNED INSPECTIONS & STANDALONE QUEUE (Only shown when Needs Assign tab is selected) */}
      {activeTab === "TRIAGE" && (
        <div className="p-4 border-2 border-amber-500/60 rounded-sm bg-amber-500/5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 pb-2">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 bg-amber-400 text-black text-[10px] font-black uppercase rounded-xs">
                {overview.triageQueue.length} Pending Triage
              </span>
              <h3 className="text-xs sm:text-sm font-black uppercase text-amber-300">
                Unassigned Inspections &amp; Quick Site Tasks
              </h3>
            </div>
            <span className="text-[10px] text-slate-400">
              Link to a Job Packet or approve as Standalone
            </span>
          </div>

          {overview.triageQueue.length === 0 ? (
            <p className="text-xs text-emerald-300 font-bold">
              ✓ Zero unassigned inspections pending triage.
            </p>
          ) : (
            <div className="space-y-2">
              {overview.triageQueue
                .filter((item) => {
                  const q = searchQuery.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    item.bridgeRefNumber.toLowerCase().includes(q) ||
                    item.typeLabel.toLowerCase().includes(q) ||
                    item.workerName.toLowerCase().includes(q) ||
                    item.assetLabel.toLowerCase().includes(q) ||
                    item.taskNote.toLowerCase().includes(q)
                  );
                })
                .map((item) => (
                <div
                  key={`${item.tableName}-${item.id}`}
                  className="p-3 rounded-sm bg-[var(--color-brand-card)] border border-amber-500/30 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 text-[10px] font-black uppercase bg-slate-800 text-cyan-300 border border-cyan-500/30 rounded-xs">
                        {item.bridgeRefNumber}
                      </span>
                      <span className="text-[11px] text-slate-400">{item.inspectionDate}</span>
                      <span className="text-xs font-black uppercase text-white">
                        {item.typeLabel} — {item.workerName}
                      </span>
                      <span className="text-[11px] text-slate-400">({item.assetLabel})</span>
                      {item.hasDefect && (
                        <span className="px-1.5 py-0.5 text-[9px] font-black uppercase bg-red-500/20 border border-red-500/50 text-red-300 rounded-xs">
                          ⚠ Defect Flagged
                        </span>
                      )}
                    </div>
                    {item.taskNote && (
                      <p className="text-xs text-amber-200 font-sans">
                        <strong>Quick Task Note:</strong> {item.taskNote}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      value={triageTargets[item.id] || ""}
                      onChange={(e) =>
                        setTriageTargets((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      className="max-w-xs bg-[var(--color-brand-bg)] border border-[var(--color-brand-border)] text-white text-xs px-2.5 py-1.5 rounded-sm outline-none cursor-pointer"
                    >
                      <option value="">-- Select Target Job Packet --</option>
                      {overview.packets.map((p) => (
                        <option key={p.jha.id} value={p.jha.id}>
                          {p.jha.bridge_ref_number} • {p.jha.title}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      disabled={busyId === item.id || !triageTargets[item.id]}
                      onClick={() => handleAssignToPacket(item)}
                      className="px-3 py-1.5 bg-[var(--color-brand-blue)] hover:bg-white hover:text-black text-white text-[11px] font-black uppercase rounded-sm cursor-pointer disabled:opacity-40"
                    >
                      Assign to Packet
                    </button>

                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => handleApproveStandalone(item)}
                      className="px-3 py-1.5 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500 hover:text-black text-[11px] font-black uppercase rounded-sm cursor-pointer disabled:opacity-40"
                    >
                      Approve Standalone
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* MULTI-JHA BUNDLE BAR */}
      {selectedJhaIds.length > 0 && activeTab !== "TRIAGE" && (
        <div className="p-3.5 rounded-sm bg-[#117AE0]/15 border border-[#117AE0] flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-white">
            <strong>{selectedJhaIds.length} JHA{selectedJhaIds.length === 1 ? "" : "s"} Selected</strong>{" "}
            <span className="text-slate-300 font-sans">
              — Link multiple crew JHAs from the same work area under one Host Permit-to-Work packet.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedJhaIds([])}
              className="px-3 py-1.5 text-[11px] font-black uppercase rounded-sm border border-slate-600 text-slate-300 hover:text-white cursor-pointer"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => openBundleModal(selectedJhaIds)}
              className="px-4 py-1.5 text-[11px] font-black uppercase rounded-sm bg-emerald-500 hover:bg-white text-black cursor-pointer transition-colors"
            >
              🔗 Bundle &amp; Release to Host ({selectedJhaIds.length} JHA{selectedJhaIds.length === 1 ? "" : "s"})
            </button>
          </div>
        </div>
      )}

      {/* JOB PACKETS LIST */}
      {activeTab !== "TRIAGE" && (
        <>
          {loading ? (
            <div className="p-8 border rounded-sm bg-[var(--color-brand-card)] border-[var(--color-brand-border)] text-center text-xs text-slate-400">
              Loading Multi-Day Job Packets...
            </div>
          ) : filteredPackets.length === 0 ? (
            <div className="p-8 border border-dashed rounded-sm bg-[var(--color-brand-card)] border-[var(--color-brand-border)] text-center space-y-1">
              <p className="text-xs font-bold uppercase text-slate-300">
                No Matching Job Packets Found
              </p>
              <p className="text-[11px] text-slate-500 font-sans">
                Try switching filter tabs or clearing your search query.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredPackets.map((pkt) => {
                const isExpanded = Boolean(expandedPackets[pkt.jha.id]);
                const defectCount = pkt.children.filter((c) => c.hasDefect).length;
                const isSignedOff = Boolean(pkt.supervisorSignoff);
                const selectedCode = packetCodeFilter[pkt.jha.id] || "ALL";
                const visibleChildren =
                  selectedCode === "ALL"
                    ? pkt.children
                    : pkt.children.filter((c) => c.code === selectedCode);

                const dateRangeLabel =
                  pkt.jha.date === pkt.jha.lastActivityDate
                    ? pkt.jha.date
                    : `${pkt.jha.date} → ${pkt.jha.lastActivityDate}`;

                return (
                  <div
                    key={pkt.jha.id}
                    className={`border rounded-sm bg-[var(--color-brand-card)] overflow-hidden transition-all ${
                      isSignedOff ? "border-emerald-500/50" : "border-[var(--color-brand-border)]"
                    }`}
                  >
                    {/* COMPACT SUMMARY CARD HEADER */}
                    <div className="p-4 bg-[var(--color-brand-bg)] flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                      <div className="space-y-1.5">
                        {/* Top Metadata Strip */}
                        <div className="flex flex-wrap items-center gap-2">
                          {!pkt.jha.isMonthlyAuditPacket && (
                            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none px-2 py-0.5 rounded-xs bg-slate-900 border border-slate-700 hover:border-[#38bdf8]">
                              <input
                                type="checkbox"
                                checked={selectedJhaIds.includes(pkt.jha.id)}
                                onChange={() => toggleSelectJha(pkt.jha.id)}
                                className="w-3.5 h-3.5 accent-[#117AE0] cursor-pointer"
                              />
                              <span className="text-[10px] font-black uppercase text-slate-300">Link</span>
                            </label>
                          )}
                          <span className="px-2.5 py-0.5 text-xs font-black uppercase bg-[var(--color-brand-blue)]/20 border border-[var(--color-brand-blue)] text-[var(--color-brand-blue)] rounded-xs">
                            {pkt.jha.bridge_ref_number}
                          </span>
                          {pkt.jha.host_packet ? (
                            <>
                              {pkt.jha.host_filing?.is_filed ? (
                                <span className="px-2 py-0.5 text-[10px] font-black uppercase rounded-xs bg-emerald-500/20 border border-emerald-400/50 text-emerald-300">
                                  ✅ Filed by Nestlé ({pkt.jha.host_packet.packet_code}
                                  {pkt.jha.host_filing.filed_by_name ? ` • ${pkt.jha.host_filing.filed_by_name}` : ""})
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 text-[10px] font-black uppercase rounded-xs bg-amber-500/15 border border-amber-400/50 text-amber-200">
                                  ⏳ Awaiting Host Filing ({pkt.jha.host_packet.packet_code}
                                  {pkt.jha.host_filing && pkt.jha.host_filing.filed_count > 0
                                    ? ` • ${pkt.jha.host_filing.filed_count}/${pkt.jha.host_filing.total_count} Filed`
                                    : ""})
                                </span>
                              )}
                              {(pkt.jha.host_filing?.nestle_references || []).map((ptw) => (
                                <span
                                  key={ptw}
                                  className="px-2 py-0.5 text-[10px] font-black uppercase rounded-xs bg-cyan-500/15 border border-cyan-400/50 text-cyan-200"
                                >
                                  🎫 PTW #{ptw}
                                </span>
                              ))}
                            </>
                          ) : (
                            <span className="px-2 py-0.5 text-[10px] font-black uppercase rounded-xs bg-slate-800 border border-slate-700 text-slate-400">
                              🔒 Internal Only (Not Released to Host)
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 text-[10px] font-black uppercase rounded-xs ${
                              pkt.jha.status === "ACTIVE"
                                ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/40"
                                : pkt.jha.status === "PENDING"
                                ? "bg-amber-500/15 text-amber-300 border border-amber-500/40"
                                : "bg-slate-800 text-slate-300"
                            }`}
                          >
                            {pkt.jha.status}
                          </span>
                          <span className="px-2 py-0.5 text-[10px] font-bold bg-slate-900 border border-slate-700 text-slate-300 rounded-xs">
                            📅 {dateRangeLabel}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            Sup: <strong className="text-white">{pkt.jha.supervisor}</strong>
                          </span>
                          {defectCount > 0 && (
                            <span className="px-2 py-0.5 text-[10px] font-black uppercase bg-red-500/20 border border-red-500/50 text-red-300 rounded-xs">
                              ⚠ {defectCount} Defect{defectCount === 1 ? "" : "s"}
                            </span>
                          )}
                        </div>

                        {/* Job Title */}
                        <h3 className="text-sm sm:text-base font-black uppercase text-white">
                          {pkt.jha.title}
                        </h3>
                        {pkt.jha.reopen_reason && !isSignedOff && (
                          <div className="px-2.5 py-1 rounded-xs bg-amber-500/15 border border-amber-500/40 text-[11px] text-amber-200 font-sans">
                            <strong>🔄 Reopened{pkt.jha.reopened_by_name ? ` by ${pkt.jha.reopened_by_name}` : ""}:</strong> {pkt.jha.reopen_reason}
                          </div>
                        )}

                        {/* Scannable Packet Breakdown Pills */}
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <span className="px-2 py-0.5 text-[10px] font-bold bg-slate-800/90 border border-slate-700 text-slate-200 rounded-xs">
                            👷 {pkt.uniqueCrew.length} Unique Crew ({pkt.crewSignoffs.length} check-ins)
                          </span>
                          <span className="px-2 py-0.5 text-[10px] font-black bg-slate-800/90 border border-slate-700 text-white rounded-xs">
                            📦 {pkt.children.length} Linked Form{pkt.children.length === 1 ? "" : "s"}
                          </span>

                          {Object.entries(pkt.typeCounts).map(([code, count]) => {
                            const meta = CODE_LABELS[code] || {
                              short: code,
                              name: code,
                              pill: "bg-slate-800 border-slate-600 text-slate-200",
                            };
                            return (
                              <span
                                key={code}
                                className={`px-2 py-0.5 text-[10px] font-black uppercase border rounded-xs ${meta.pill}`}
                              >
                                {count} {meta.name}
                              </span>
                            );
                          })}
                        </div>
                      </div>

                      {/* Right Action Cluster: Expand Breakdown + Sign Off */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => toggleExpand(pkt.jha.id)}
                          className="px-3.5 py-2 bg-[var(--color-brand-card)] border border-[var(--color-brand-border)] hover:border-white text-xs font-black uppercase text-white rounded-sm cursor-pointer transition-all"
                        >
                          {isExpanded ? "▲ Hide Breakdown" : "▼ Inspect Breakdown"}
                        </button>

                        {isSignedOff && pkt.supervisorSignoff ? (
                          <div className="px-3.5 py-1.5 rounded-sm bg-emerald-500/15 border border-emerald-500/40 text-right">
                            <span className="text-[11px] font-black uppercase text-emerald-300 block">
                              ✓ Verified &amp; Signed Off
                            </span>
                            <span className="text-[10px] text-slate-400 block">
                              {pkt.supervisorSignoff.signed_off_by_name} •{" "}
                              {new Date(pkt.supervisorSignoff.signed_off_at).toLocaleDateString()}
                            </span>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={busyId === pkt.jha.id}
                            onClick={() =>
                              handleSignOffPacket(
                                pkt.jha.id,
                                pkt.jha.bridge_ref_number,
                                pkt.jha.title
                              )
                            }
                            className="px-4 py-2 bg-emerald-500 hover:bg-white text-black font-black uppercase text-xs rounded-sm cursor-pointer shadow-md transition-all disabled:opacity-50"
                          >
                            {busyId === pkt.jha.id ? "Signing..." : "Verify & Sign Off ✓"}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* EXPANDED PACKET BREAKDOWN (Deduplicated Crew + Filterable Forms Table) */}
                    {isExpanded && (
                      <div className="p-4 border-t border-[var(--color-brand-border)] space-y-4 bg-[var(--color-brand-card)]">
                        {/* Section 1: Deduplicated Crew Roster */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                              Crew Roster ({pkt.uniqueCrew.length} Unique Workers • {pkt.crewSignoffs.length} Total Daily Sign-Ins)
                            </span>
                          </div>
                          {pkt.uniqueCrew.length === 0 ? (
                            <p className="text-xs text-slate-500">No crew signatures recorded yet.</p>
                          ) : (
                            <div className="flex flex-wrap gap-1.5">
                              {pkt.uniqueCrew.map((member) => (
                                <span
                                  key={member.name}
                                  title={`Signed on: ${member.dates.join(", ")}`}
                                  className="px-2.5 py-1 rounded-xs bg-[var(--color-brand-bg)] border border-[var(--color-brand-border)] text-xs text-slate-200 font-bold inline-flex items-center gap-1.5"
                                >
                                  <span className="text-emerald-400">✓</span>
                                  <span>{member.name}</span>
                                  {member.shiftCount > 1 && (
                                    <span className="px-1.5 py-0.2 bg-slate-800 text-[10px] font-black text-cyan-300 rounded-xs">
                                      {member.shiftCount}d
                                    </span>
                                  )}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Section 2: Linked Safety Inspections Breakdown */}
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                              Linked Safety Forms ({visibleChildren.length} of {pkt.children.length})
                            </span>

                            {pkt.children.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPacketCodeFilter((prev) => ({ ...prev, [pkt.jha.id]: "ALL" }))
                                  }
                                  className={`px-2 py-0.5 text-[10px] font-black uppercase rounded-xs border cursor-pointer ${
                                    selectedCode === "ALL"
                                      ? "bg-white text-black border-white"
                                      : "bg-[var(--color-brand-bg)] text-slate-400 border-[var(--color-brand-border)]"
                                  }`}
                                >
                                  All ({pkt.children.length})
                                </button>
                                {Object.entries(pkt.typeCounts).map(([code, count]) => (
                                  <button
                                    key={code}
                                    type="button"
                                    onClick={() =>
                                      setPacketCodeFilter((prev) => ({ ...prev, [pkt.jha.id]: code }))
                                    }
                                    className={`px-2 py-0.5 text-[10px] font-black uppercase rounded-xs border cursor-pointer ${
                                      selectedCode === code
                                        ? "bg-[var(--color-brand-blue)] text-white border-[var(--color-brand-blue)]"
                                        : "bg-[var(--color-brand-bg)] text-slate-300 border-[var(--color-brand-border)]"
                                    }`}
                                  >
                                    {code} ({count})
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>

                          {visibleChildren.length === 0 ? (
                            <div className="p-3 rounded-sm bg-[var(--color-brand-bg)] border border-dashed border-[var(--color-brand-border)] text-[11px] text-slate-500">
                              No equipment or tool inspections in this category.
                            </div>
                          ) : (
                            <div className="max-h-96 overflow-y-auto divide-y divide-[var(--color-brand-border)] border border-[var(--color-brand-border)] rounded-sm bg-[var(--color-brand-bg)]">
                              {visibleChildren.map((child) => {
                                const meta = CODE_LABELS[child.code] || {
                                  pill: "bg-cyan-500/15 border-cyan-500/40 text-cyan-300",
                                };
                                return (
                                  <div
                                    key={`${child.tableName}-${child.id}`}
                                    className="p-2.5 px-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                                  >
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span
                                        className={`px-2 py-0.5 text-[10px] font-black uppercase border rounded-xs ${meta.pill}`}
                                      >
                                        {child.bridgeRefNumber}
                                      </span>
                                      <span className="text-[11px] text-slate-400">
                                        {child.inspectionDate}
                                      </span>
                                      <span className="font-black uppercase text-white">
                                        {child.typeLabel}
                                      </span>
                                      <span className="text-slate-300">• {child.workerName}</span>
                                      <span className="text-slate-400">({child.assetLabel})</span>
                                    </div>

                                    <div className="flex items-center gap-2 shrink-0">
                                      {child.hasDefect ? (
                                        <span className="px-2 py-0.5 text-[10px] font-black uppercase bg-red-500/20 border border-red-500/50 text-red-300 rounded-xs">
                                          ⚠ Defect: {child.defectSummary}
                                        </span>
                                      ) : (
                                        <span className="px-2 py-0.5 text-[10px] font-bold uppercase bg-emerald-500/10 text-emerald-400 rounded-xs">
                                          Clear ✓
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* STANDALONE APPROVED SECTION */}
      {overview.standaloneApproved.length > 0 && (
        <div className="p-4 border rounded-sm bg-[var(--color-brand-card)] border-[var(--color-brand-border)] space-y-2.5">
          <h3 className="text-xs font-black uppercase text-emerald-300">
            Standalone Approved Inspections ({overview.standaloneApproved.length})
          </h3>
          <div className="divide-y divide-[var(--color-brand-border)] border border-[var(--color-brand-border)] rounded-sm bg-[var(--color-brand-bg)]">
            {overview.standaloneApproved.map((item) => (
              <div
                key={`${item.tableName}-${item.id}`}
                className="p-2.5 px-3 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2 py-0.5 text-[10px] font-black uppercase bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 rounded-xs">
                    {item.bridgeRefNumber}
                  </span>
                  <span className="text-[11px] text-slate-400">{item.inspectionDate}</span>
                  <span className="font-bold uppercase text-white">
                    {item.typeLabel} — {item.workerName}
                  </span>
                  <span className="text-slate-400">({item.assetLabel})</span>
                  {item.taskNote && (
                    <span className="text-slate-300 font-sans">• {item.taskNote}</span>
                  )}
                </div>
                <span className="text-[10px] font-black uppercase text-emerald-400">
                  Standalone Verified ✓
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

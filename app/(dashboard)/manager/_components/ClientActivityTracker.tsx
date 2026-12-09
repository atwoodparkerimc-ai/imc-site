"use client";

// app/(dashboard)/manager/_components/ClientActivityTracker.tsx
import { useEffect, useState, useMemo, useCallback } from "react";
import { SupabaseClient } from "@supabase/supabase-js";
import { ClientActivityLogRecord } from "@/lib/db/clientOperations";
import { formatEmployeeName, setEmployeeActiveStatus } from "@/lib/db/operations";

interface ClientProfileSummary {
  id: string;
  first_name: string;
  last_name?: string | null;
  nickname?: string | null;
  location?: string | null;
  is_active?: boolean;
  must_change_password?: boolean;
}

interface ClientActivityTrackerProps {
  supabase: SupabaseClient;
  onOpenProvisionModal: () => void;
}

const ACTION_BADGES: Record<string, { label: string; style: string }> = {
  LOGIN: {
    label: "Portal Login",
    style: "bg-sky-500/15 border-sky-500/40 text-sky-300",
  },
  VIEW_DIGITAL: {
    label: "Digital View",
    style: "bg-indigo-500/15 border-indigo-500/40 text-indigo-300",
  },
  VIEW_PDF: {
    label: "Viewed PDF",
    style: "bg-purple-500/15 border-purple-500/40 text-purple-300",
  },
  COPY_FULL_FORM: {
    label: "Copied Full Form",
    style: "bg-amber-500/15 border-amber-500/40 text-amber-300",
  },
  UPDATE_FILING: {
    label: "Filing Updated",
    style: "bg-emerald-500/15 border-emerald-500/40 text-emerald-300",
  },
  PRINT_BINDER: {
    label: "Printed Binder",
    style: "bg-cyan-500/15 border-cyan-500/40 text-cyan-300",
  },
  SAFETY_MEETING_OBSERVER: {
    label: "Safety Briefing",
    style: "bg-teal-500/15 border-teal-500/40 text-teal-300",
  },
};

export default function ClientActivityTracker({
  supabase,
  onOpenProvisionModal,
}: ClientActivityTrackerProps) {
  const [clientProfiles, setClientProfiles] = useState<ClientProfileSummary[]>([]);
  const [logs, setLogs] = useState<ClientActivityLogRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [selectedUserId, setSelectedUserId] = useState<string>("ALL");
  const [selectedAction, setSelectedAction] = useState<string>("ALL");
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [profilesRes, logsRes] = await Promise.all([
        supabase
          .from("profiles")
          .select("id, first_name, last_name, nickname, location, is_active, must_change_password")
          .eq("role", "client")
          .order("first_name", { ascending: true }),
        supabase
          .from("client_activity_logs")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(300),
      ]);

      setClientProfiles((profilesRes.data as ClientProfileSummary[]) || []);
      setLogs((logsRes.data as ClientActivityLogRecord[]) || []);
    } catch (err) {
      console.error("Failed to load client activity telemetry:", err);
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Per-rep rollup stats
  const repSummaries = useMemo(() => {
    return clientProfiles.map((rep) => {
      const repLogs = logs.filter((l) => l.user_id === rep.id);
      const loginCount = repLogs.filter((l) => l.action_type === "LOGIN").length;
      const viewCount = repLogs.filter(
        (l) => l.action_type === "VIEW_DIGITAL" || l.action_type === "VIEW_PDF"
      ).length;
      const copyCount = repLogs.filter((l) => l.action_type === "COPY_FULL_FORM").length;
      const filedCount = repLogs.filter((l) => l.action_type === "UPDATE_FILING").length;
      const lastActive = repLogs.length > 0 ? repLogs[0].created_at : null;

      return {
        ...rep,
        displayName: formatEmployeeName(rep) || "Nestlé Rep",
        loginCount,
        viewCount,
        copyCount,
        filedCount,
        lastActive,
      };
    });
  }, [clientProfiles, logs]);

  const filteredLogs = useMemo(() => {
    return logs.filter((l) => {
      if (selectedUserId !== "ALL" && l.user_id !== selectedUserId) return false;
      if (selectedAction !== "ALL" && l.action_type !== selectedAction) return false;
      return true;
    });
  }, [logs, selectedUserId, selectedAction]);

  const handleToggleActive = async (rep: ClientProfileSummary) => {
    setTogglingId(rep.id);
    try {
      const nextState = rep.is_active === false ? true : false;
      const res = await setEmployeeActiveStatus(supabase, rep.id, nextState);
      if (res.success) {
        setClientProfiles((prev) =>
          prev.map((p) => (p.id === rep.id ? { ...p, is_active: nextState } : p))
        );
      }
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <div className="space-y-6 font-mono text-slate-100">
      {/* HEADER */}
      <div className="border border-amber-500/40 bg-[var(--color-brand-card)] p-5 sm:p-6 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative overflow-hidden">
        <div className="absolute top-0 left-0 w-full h-[3px] bg-amber-400" />
        <div>
          <span className="text-[10px] font-black uppercase tracking-widest text-amber-300">
            Super Admin Exclusive Audit Console
          </span>
          <h2 className="text-lg sm:text-2xl font-black uppercase text-white mt-0.5">
            Nestlé Host Portal Logins &amp; Activity
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Tracks every sign-in, form view, PDF open, full-form copy, print export, and filing update made by Nestlé accounts.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={loadData}
            className="min-h-[40px] px-4 py-2 text-xs font-bold uppercase border border-[var(--color-brand-border)] hover:border-white bg-[var(--color-brand-bg)] text-slate-200 rounded-sm cursor-pointer"
          >
            ↻ Refresh
          </button>
          <button
            type="button"
            onClick={onOpenProvisionModal}
            className="min-h-[40px] px-4 py-2 text-xs font-black uppercase bg-amber-400 hover:bg-white text-black rounded-sm cursor-pointer"
          >
            + Provision Client
          </button>
        </div>
      </div>

      {/* PROVISIONED NESTLE ACCOUNTS TABLE */}
      <div className="border border-[var(--color-brand-border)] bg-[var(--color-brand-card)] rounded-sm overflow-hidden">
        <div className="p-4 border-b border-[var(--color-brand-border)] bg-[var(--color-brand-bg)] flex justify-between items-center">
          <span className="text-xs font-black uppercase text-white">
            Provisioned Nestlé Accounts ({repSummaries.length})
          </span>
          <span className="text-[10px] text-slate-400 uppercase">
            Isolated from IMC employee rosters
          </span>
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-slate-400 animate-pulse">
            LOADING CLIENT ACCOUNTS...
          </div>
        ) : repSummaries.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No Nestlé client accounts provisioned yet. Click <strong>+ Provision Client</strong> above to create one.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--color-brand-border)] bg-[var(--color-brand-bg)] text-[10px] uppercase text-slate-400">
                  <th className="p-3">Representative</th>
                  <th className="p-3">Password Setup</th>
                  <th className="p-3 text-center">Logins</th>
                  <th className="p-3 text-center">Forms Viewed</th>
                  <th className="p-3 text-center">Copied</th>
                  <th className="p-3 text-center">Filed Updates</th>
                  <th className="p-3">Last Activity</th>
                  <th className="p-3 text-right">Access</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-brand-border)]">
                {repSummaries.map((rep) => (
                  <tr key={rep.id} className="hover:bg-white/[0.02]">
                    <td className="p-3 font-bold text-white">
                      {rep.displayName}
                      <span className="block text-[10px] text-slate-400 font-normal">
                        {rep.location || "Nestle Springville"}
                      </span>
                    </td>
                    <td className="p-3">
                      {rep.must_change_password ? (
                        <span className="text-[10px] px-2 py-0.5 rounded-xs bg-amber-500/15 border border-amber-500/40 text-amber-300 font-bold uppercase">
                          Pending First Login
                        </span>
                      ) : (
                        <span className="text-[10px] px-2 py-0.5 rounded-xs bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-bold uppercase">
                          ✓ Personal Password Set
                        </span>
                      )}
                    </td>
                    <td className="p-3 text-center font-black text-sky-300 tabular-nums">
                      {rep.loginCount}
                    </td>
                    <td className="p-3 text-center font-bold text-slate-200 tabular-nums">
                      {rep.viewCount}
                    </td>
                    <td className="p-3 text-center font-bold text-amber-300 tabular-nums">
                      {rep.copyCount}
                    </td>
                    <td className="p-3 text-center font-bold text-emerald-400 tabular-nums">
                      {rep.filedCount}
                    </td>
                    <td className="p-3 text-[11px] text-slate-300">
                      {rep.lastActive ? new Date(rep.lastActive).toLocaleString() : "Never signed in"}
                    </td>
                    <td className="p-3 text-right">
                      <button
                        type="button"
                        disabled={togglingId === rep.id}
                        onClick={() => handleToggleActive(rep)}
                        className={`px-2.5 py-1 text-[10px] font-black uppercase rounded-xs border cursor-pointer ${
                          rep.is_active === false
                            ? "border-red-500/40 bg-red-500/10 text-red-300 hover:bg-emerald-500/20 hover:text-emerald-300"
                            : "border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-red-500/20 hover:text-red-300"
                        }`}
                      >
                        {rep.is_active === false ? "Revoked (Enable)" : "Active (Revoke)"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* CHRONOLOGICAL AUDIT LOG FEED */}
      <div className="border border-[var(--color-brand-border)] bg-[var(--color-brand-card)] rounded-sm overflow-hidden">
        <div className="p-4 border-b border-[var(--color-brand-border)] bg-[var(--color-brand-bg)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <span className="text-xs font-black uppercase text-white">
            Chronological Client Audit Trail ({filteredLogs.length})
          </span>

          <div className="flex flex-wrap gap-2">
            <select
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
              className="px-3 py-1.5 bg-[var(--color-brand-card)] border border-[var(--color-brand-border)] text-xs text-white rounded-sm outline-none"
            >
              <option value="ALL">All Nestlé Users</option>
              {repSummaries.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.displayName}
                </option>
              ))}
            </select>

            <select
              value={selectedAction}
              onChange={(e) => setSelectedAction(e.target.value)}
              className="px-3 py-1.5 bg-[var(--color-brand-card)] border border-[var(--color-brand-border)] text-xs text-white rounded-sm outline-none"
            >
              <option value="ALL">All Actions</option>
              {Object.entries(ACTION_BADGES).map(([key, meta]) => (
                <option key={key} value={key}>
                  {meta.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {loading ? (
          <div className="p-10 text-center text-xs text-slate-400 animate-pulse">
            LOADING AUDIT LOGS...
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-400">
            No client activity recorded yet.
          </div>
        ) : (
          <div className="divide-y divide-[var(--color-brand-border)] max-h-[540px] overflow-y-auto">
            {filteredLogs.map((log) => {
              const badge = ACTION_BADGES[log.action_type] || {
                label: log.action_type,
                style: "bg-slate-800 border-slate-700 text-slate-300",
              };
              return (
                <div
                  key={log.id}
                  className="p-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs hover:bg-white/[0.02]"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-xs border ${badge.style}`}
                      >
                        {badge.label}
                      </span>
                      <span className="font-black text-white">{log.user_name}</span>
                      {log.user_email && (
                        <span className="text-[11px] text-slate-500">({log.user_email})</span>
                      )}
                    </div>
                    <p className="text-slate-300 truncate">
                      {log.doc_title ? <strong className="text-white">{log.doc_title} — </strong> : ""}
                      {log.details}
                    </p>
                  </div>

                  <span className="text-[11px] text-slate-400 shrink-0 tabular-nums">
                    {new Date(log.created_at).toLocaleString()}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
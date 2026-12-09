"use client";

import { useState, useMemo, useEffect, useCallback } from "react";
import {
  UserProfile,
  EmployeeLocationLoan,
  updateUserLocation,
  updateUserRole,
  setEmployeeActiveStatus,
  getLocationLoans,
  scheduleEmployeeLoan,
  cancelOrEndEmployeeLoan,
} from "@/lib/db/operations";
import { getSiteDateStr } from "@/lib/time/siteTime";
import { SupabaseClient } from "@supabase/supabase-js";

interface CrewLocationManagerProps {
  supabase: SupabaseClient;
  allUsers: UserProfile[];
  locations: string[];
  currentUserId?: string;
  canManageLoans?: boolean;
  onLocationUpdated: () => void;
}

const AVAILABLE_ROLES = [
  { value: "employee", label: "Employee" },
  { value: "foreman", label: "Foreman" },
  { value: "manager", label: "Manager" },
];

function addOneDay(dateStr: string): string {
  if (!dateStr) return "";
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  return new Date(Date.UTC(y, m - 1, d + 1, 12, 0, 0)).toISOString().slice(0, 10);
}

function formatShortDate(dateStr: string): string {
  if (!dateStr) return "";
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return dt.toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  });
}

export default function CrewLocationManager({
  supabase,
  allUsers = [],
  locations = [],
  currentUserId,
  canManageLoans = true,
  onLocationUpdated,
}: CrewLocationManagerProps) {
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [employmentView, setEmploymentView] = useState<"ACTIVE" | "ARCHIVED">("ACTIVE");

  // Temporary Location Loan State
  const [loans, setLoans] = useState<EmployeeLocationLoan[]>([]);
  const [loanModalUser, setLoanModalUser] = useState<UserProfile | null>(null);
  const [loanDestination, setLoanDestination] = useState<string>("");
  const [loanStartDate, setLoanStartDate] = useState<string>("");
  const [loanEndDate, setLoanEndDate] = useState<string>("");
  const [loanNotes, setLoanNotes] = useState<string>("");
  const [loanError, setLoanError] = useState<string | null>(null);
  const [isSavingLoan, setIsSavingLoan] = useState<boolean>(false);

  const loadLoans = useCallback(async () => {
    const data = await getLocationLoans(supabase);
    setLoans(data);
  }, [supabase]);

  useEffect(() => {
    loadLoans();
  }, [loadLoans, allUsers]);

  // Separate active and archived pools
  const activeUsersPool = useMemo(() => {
    return allUsers.filter((u) => u.is_active !== false);
  }, [allUsers]);

  const archivedUsersPool = useMemo(() => {
    return allUsers.filter((u) => u.is_active === false);
  }, [allUsers]);

  // Calculate live headcount for each site based strictly on ACTIVE crew (respecting active loans)
  const siteCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: activeUsersPool.length };
    locations.forEach((loc) => {
      counts[loc] = 0;
    });

    activeUsersPool.forEach((user) => {
      const effectiveLoc = user.location || locations[0] || "Unassigned";
      counts[effectiveLoc] = (counts[effectiveLoc] || 0) + 1;
    });

    return counts;
  }, [activeUsersPool, locations]);

  // Map loans per user (active + upcoming scheduled)
  const userLoansMap = useMemo(() => {
    const map: Record<
      string,
      { active: EmployeeLocationLoan | null; upcoming: EmployeeLocationLoan[] }
    > = {};

    for (const user of allUsers) {
      const userLoans = loans.filter((l) => l.user_id === user.id && l.status === "scheduled");
      let active: EmployeeLocationLoan | null = null;
      const upcoming: EmployeeLocationLoan[] = [];

      for (const l of userLoans) {
        const siteToday = getSiteDateStr(l.loan_location);
        if (siteToday >= l.start_date && siteToday <= l.end_date) {
          active = l;
        } else if (l.start_date > siteToday) {
          upcoming.push(l);
        }
      }

      map[user.id] = { active, upcoming };
    }

    return map;
  }, [allUsers, loans]);

  // Filter users based on Active/Archived view, Location Tab, and Search Query
  const filteredUsers = useMemo(() => {
    const basePool = employmentView === "ACTIVE" ? activeUsersPool : archivedUsersPool;

    return basePool.filter((user) => {
      const effectiveLoc = user.location || locations[0] || "Unassigned";
      const homeLoc = user.primary_location || effectiveLoc;
      const matchesTab =
        activeTab === "ALL" ||
        effectiveLoc === activeTab ||
        homeLoc === activeTab;

      const primaryName = user.nickname?.trim() || user.first_name?.trim() || "";
      const last = user.last_name?.trim() || "";
      const fullName = `${primaryName} ${last}`.toLowerCase();
      const matchesSearch = !searchQuery.trim() || fullName.includes(searchQuery.trim().toLowerCase());

      return matchesTab && matchesSearch;
    });
  }, [activeUsersPool, archivedUsersPool, employmentView, activeTab, searchQuery, locations]);

  const handleTransfer = async (userId: string, newLocation: string) => {
    setUpdatingId(userId);
    const result = await updateUserLocation(supabase, userId, newLocation);
    if (result.success) {
      onLocationUpdated();
    }
    setUpdatingId(null);
  };

  const handleRoleChange = async (userId: string, newRole: string) => {
    setUpdatingId(userId);
    const result = await updateUserRole(supabase, userId, newRole);
    if (result.success) {
      onLocationUpdated();
    }
    setUpdatingId(null);
  };

  const handleToggleStatus = async (user: UserProfile, targetActive: boolean) => {
    const primaryName = user.nickname?.trim() || user.first_name?.trim() || "Employee";
    const last = user.last_name?.trim() || "";
    const fullName = `${primaryName} ${last}`.trim();

    const confirmed = window.confirm(
      targetActive
        ? `Reactivate ${fullName}? They will regain access to safety meetings and crew rosters.`
        : `Deactivate ${fullName}? Their points and meeting completions will be preserved, but they will be removed from site headcounts, future meeting logs, and portal access.`
    );

    if (!confirmed) return;

    setUpdatingId(user.id);
    const res = await setEmployeeActiveStatus(supabase, user.id, targetActive);
    if (res.success) {
      onLocationUpdated();
    }
    setUpdatingId(null);
  };

  const openLoanModal = (user: UserProfile) => {
    const homeLoc = user.primary_location || user.location || locations[0] || "Springville Shop";
    const otherLocs = locations.filter((l) => l !== homeLoc);
    const defaultTarget = otherLocs[0] || locations[0] || "";
    const todayAtTarget = getSiteDateStr(defaultTarget || homeLoc);

    setLoanModalUser(user);
    setLoanDestination(defaultTarget);
    setLoanStartDate(todayAtTarget);
    setLoanEndDate(todayAtTarget);
    setLoanNotes("");
    setLoanError(null);
  };

  const handleCreateLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loanModalUser) return;

    const homeLoc = loanModalUser.primary_location || loanModalUser.location || locations[0] || "Springville Shop";
    setIsSavingLoan(true);
    setLoanError(null);

    const res = await scheduleEmployeeLoan(supabase, {
      userId: loanModalUser.id,
      homeLocation: homeLoc,
      loanLocation: loanDestination,
      startDate: loanStartDate,
      endDate: loanEndDate,
      notes: loanNotes,
      createdBy: currentUserId || null,
    });

    setIsSavingLoan(false);

    if (!res.success) {
      setLoanError(res.error || "Unable to schedule loan.");
      return;
    }

    setLoanModalUser(null);
    await loadLoans();
    onLocationUpdated();
  };

  const handleCancelOrEndLoan = async (user: UserProfile, loan: EmployeeLocationLoan, isActive: boolean) => {
    const primaryName = user.nickname?.trim() || user.first_name?.trim() || "Employee";
    const last = user.last_name?.trim() || "";
    const fullName = `${primaryName} ${last}`.trim();

    const msg = isActive
      ? `End ${fullName}'s temporary loan to ${loan.loan_location} right now and return them to ${loan.home_location}?`
      : `Cancel ${fullName}'s scheduled loan to ${loan.loan_location} (${formatShortDate(loan.start_date)} – ${formatShortDate(loan.end_date)})?`;

    if (!window.confirm(msg)) return;

    setUpdatingId(user.id);
    const res = await cancelOrEndEmployeeLoan(supabase, loan);
    if (res.success) {
      await loadLoans();
      onLocationUpdated();
    }
    setUpdatingId(null);
  };

  return (
    <div className="border p-3.5 sm:p-6 shadow-2xl relative overflow-hidden group font-mono rounded-sm bg-[var(--color-brand-card)] border-[var(--color-brand-border)] select-none">
      {/* Top Accent Line */}
      <div className="absolute top-0 left-0 w-full h-[2px] bg-[var(--color-brand-border)] group-hover:bg-[var(--color-brand-blue)] transition-colors duration-300" />

      {/* HEADER */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4 sm:mb-6 pb-3 sm:pb-4 border-b border-[var(--color-brand-border)]">
        <div>
          <h2 className="text-slate-100 font-black uppercase tracking-widest text-xs sm:text-base flex items-center gap-2">
            <span className="w-2 h-2 rounded-none animate-pulse bg-[var(--color-brand-blue)] flex-shrink-0" />
            Crew Roster, Roles & Site Assignments
          </h2>
          <p className="text-[10px] sm:text-xs text-slate-400 font-bold uppercase tracking-wider mt-0.5">
            Manage permanent site assignments, scheduled temporary location loans, roles, and active status
          </p>
        </div>

        {/* LOANED CREW & SITE DRIFT SUMMARY */}
      {(() => {
        const activeLoanEntries = activeUsersPool
          .map((u) => ({ user: u, loan: userLoansMap[u.id]?.active }))
          .filter((item): item is { user: UserProfile; loan: EmployeeLocationLoan } => Boolean(item.loan));

        if (activeLoanEntries.length === 0) return null;

        return (
          <div className="mb-4 sm:mb-6 p-3.5 rounded-sm border border-cyan-500/40 bg-cyan-950/20 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 bg-cyan-400 animate-pulse rounded-none" />
                <span className="text-xs font-black uppercase tracking-widest text-cyan-300">
                  Loaned Crew &amp; Site Drift Summary ({activeLoanEntries.length} Active)
                </span>
              </div>
              <span className="text-[10px] font-bold uppercase text-slate-400">
                Temporarily reassigned crew counted in destination headcount
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {activeLoanEntries.map(({ user, loan }) => {
                const primaryName = user.nickname?.trim() || user.first_name?.trim() || "Employee";
                const last = user.last_name?.trim() || "";
                const fullName = `${primaryName} ${last}`.trim();
                const siteToday = getSiteDateStr(loan.loan_location);
                const [sy, sm, sd] = loan.start_date.split("-").map(Number);
                const [ey, em, ed] = loan.end_date.split("-").map(Number);
                const [ty, tm, td] = siteToday.split("-").map(Number);
                const totalDays = sy && ey ? Math.max(1, Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86400000) + 1) : 1;
                const elapsedDays = sy && ty ? Math.max(1, Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(sy, sm - 1, sd)) / 86400000) + 1) : 1;

                return (
                  <div
                    key={loan.id}
                    className="flex items-center justify-between gap-2 bg-slate-950/70 border border-cyan-500/25 px-3 py-2 rounded-sm text-xs"
                  >
                    <div>
                      <div className="font-black text-white uppercase">{fullName}</div>
                      <div className="text-[11px] text-cyan-300 font-bold">
                        {loan.home_location} → {loan.loan_location}
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="px-2 py-0.5 text-[9px] font-black uppercase bg-cyan-500/20 border border-cyan-500/40 text-cyan-200 rounded-xs">
                        DAY {Math.min(elapsedDays, totalDays)} OF {totalDays}
                      </span>
                      <div className="text-[9px] text-slate-400 mt-0.5">
                        Ends {formatShortDate(loan.end_date)}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* VIEW TOGGLE & SEARCH */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          {/* Active vs Archived Segmented Control */}
          <div className="flex items-center rounded-sm border bg-[var(--color-brand-bg)] border-[var(--color-brand-border)] p-0.5">
            <button
              type="button"
              onClick={() => setEmploymentView("ACTIVE")}
              className={`px-3 py-1.5 text-[10px] font-black uppercase tracking-wider rounded-sm transition-all cursor-pointer ${
                employmentView === "ACTIVE"
                  ? "bg-[var(--color-brand-blue)] text-white shadow-sm"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Active ({activeUsersPool.length})
            </button>
            <button
              type="button"
              onClick={() => setEmploymentView("ARCHIVED")}
              className={`px-3 py-1.5 text-[10px] font-black uppercase tracking-wider rounded-sm transition-all cursor-pointer ${
                employmentView === "ARCHIVED"
                  ? "bg-[var(--color-brand-red,#ff3b5c)] text-white shadow-sm"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Archived ({archivedUsersPool.length})
            </button>
          </div>

          {/* Search Bar */}
          <div className="w-full sm:w-56">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search employee..."
              className="w-full bg-[var(--color-brand-bg)] border border-[var(--color-brand-border)] focus:border-[var(--color-brand-blue)] px-3 py-2 text-xs text-slate-100 outline-none rounded-sm transition-all"
            />
          </div>
        </div>
      </div>

      {/* LOCATION TABS WITH HEADCOUNT BADGES */}
      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 mb-4">
        <button
          type="button"
          onClick={() => setActiveTab("ALL")}
          className={`px-3 py-1.5 min-h-[36px] text-[10px] sm:text-xs font-black uppercase tracking-wider rounded-sm transition-all flex items-center gap-2 border cursor-pointer ${
            activeTab === "ALL"
              ? "bg-[var(--color-brand-blue)] border-[var(--color-brand-blue)] text-white shadow-sm"
              : "bg-[var(--color-brand-bg)] border-[var(--color-brand-border)] text-slate-400 hover:text-slate-200 hover:border-slate-500"
          }`}
        >
          <span>All Sites</span>
          <span className={`px-1.5 py-0.2 text-[10px] font-bold rounded-sm tabular-nums ${
            activeTab === "ALL" ? "bg-black/30 text-white" : "bg-slate-800 text-slate-300"
          }`}>
            {employmentView === "ACTIVE" ? siteCounts["ALL"] || 0 : archivedUsersPool.length}
          </span>
        </button>

        {(locations || []).map((loc) => {
          const isActive = activeTab === loc;
          const count = siteCounts[loc] || 0;

          return (
            <button
              key={loc}
              type="button"
              onClick={() => setActiveTab(loc)}
              className={`px-3 py-1.5 min-h-[36px] text-[10px] sm:text-xs font-black uppercase tracking-wider rounded-sm transition-all flex items-center gap-2 border cursor-pointer ${
                isActive
                  ? "bg-[var(--color-brand-blue)] border-[var(--color-brand-blue)] text-white shadow-sm"
                  : "bg-[var(--color-brand-bg)] border-[var(--color-brand-border)] text-slate-400 hover:text-slate-200 hover:border-slate-500"
              }`}
            >
              <span className="truncate max-w-[150px] sm:max-w-none">{loc}</span>
              {employmentView === "ACTIVE" && (
                <span className={`px-1.5 py-0.2 text-[10px] font-bold rounded-sm tabular-nums ${
                  isActive ? "bg-black/30 text-white" : "bg-slate-800 text-slate-300"
                }`}>
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* CREW GRID */}
      {filteredUsers.length === 0 ? (
        <div className="p-8 text-center border border-dashed border-[var(--color-brand-border)] rounded-sm">
          <p className="text-xs text-slate-400 font-bold uppercase tracking-wider">
            {employmentView === "ACTIVE"
              ? "No active personnel found matching the selected filter."
              : "No archived personnel records found."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3 text-xs">
          {filteredUsers.map((user) => {
            const isUpdating = updatingId === user.id;
            const primaryName = user.nickname?.trim() || user.first_name?.trim() || "";
            const last = user.last_name?.trim() || "";
            const fullName = last ? `${primaryName} ${last}` : primaryName;

            const currentRole = (user.role || "employee").toLowerCase();
            const effectiveLoc = user.location || locations[0] || "Springville Shop";
            const permanentHomeLoc = user.primary_location || effectiveLoc;
            const isUserActive = user.is_active !== false;

            const loanState = userLoansMap[user.id] || { active: null, upcoming: [] };
            const activeLoan = loanState.active || user.active_loan || null;
            const nextScheduledLoan = loanState.upcoming[0] || null;
            const isLoanedAwayFromActiveTab =
              activeLoan && activeTab !== "ALL" && activeLoan.home_location === activeTab;

            return (
              <div
                key={user.id}
                className={`p-2.5 sm:p-3 border flex flex-col justify-between gap-2.5 transition-all rounded-sm bg-[var(--color-brand-bg)] ${
                  isUpdating
                    ? "border-[var(--color-brand-blue)] bg-[var(--color-brand-blue)]/5 animate-pulse"
                    : activeLoan
                    ? "border-amber-500/60"
                    : !isUserActive
                    ? "opacity-75 border-dashed border-slate-700"
                    : "border-[var(--color-brand-border)] hover:border-[var(--color-brand-blue)]/50"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {isUpdating && (
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-brand-blue)] animate-ping flex-shrink-0" />
                      )}
                      <p className={`font-bold text-[11px] sm:text-xs uppercase truncate ${!isUserActive ? "text-slate-400 line-through" : "text-slate-100"}`}>
                        {fullName}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {currentRole === "manager" && (
                        <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-sm bg-amber-500/10 border border-amber-500/40 text-amber-300">
                          Manager
                        </span>
                      )}
                      {currentRole === "foreman" && (
                        <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-sm bg-cyan-500/10 border border-cyan-500/40 text-cyan-300">
                          Foreman
                        </span>
                      )}
                      {!isUserActive && (
                        <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-sm bg-red-500/10 border border-red-500/30 text-[var(--color-brand-red,#ff3b5c)]">
                          Archived
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center flex-wrap gap-2 mt-1.5">
                    <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                      PTS: <span className="font-black tabular-nums text-[var(--color-metric-meetings)]">{user.points_balance || 0}</span>
                    </p>
                    <span className="text-[9px] px-1.5 py-0.5 bg-[var(--color-brand-card)] border border-[var(--color-brand-border)] text-slate-300 font-bold uppercase truncate max-w-[150px]">
                      Home: {permanentHomeLoc}
                    </span>
                  </div>

                  {/* ACTIVE LOAN STATUS BANNER */}
                  {activeLoan && (
                    <div className="mt-2 p-2 rounded-sm bg-amber-500/10 border border-amber-500/40 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[9px] font-black uppercase tracking-wider text-amber-300 block">
                          {isLoanedAwayFromActiveTab
                            ? `ON LOAN → ${activeLoan.loan_location}`
                            : `LOANED IN ← ${activeLoan.home_location}`}
                        </span>
                        <span className="text-[9px] text-slate-300 font-bold block">
                          {formatShortDate(activeLoan.start_date)} – {formatShortDate(activeLoan.end_date)}
                          {activeLoan.notes ? ` • ${activeLoan.notes}` : ""}
                        </span>
                      </div>
                      {canManageLoans && (
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() => handleCancelOrEndLoan(user, activeLoan, true)}
                          className="shrink-0 px-2 py-1 text-[9px] font-black uppercase tracking-wider bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-200 rounded-sm cursor-pointer"
                        >
                          End Now
                        </button>
                      )}
                    </div>
                  )}

                  {/* UPCOMING SCHEDULED LOAN BANNER */}
                  {!activeLoan && nextScheduledLoan && (
                    <div className="mt-2 p-2 rounded-sm bg-[var(--color-brand-blue)]/10 border border-[var(--color-brand-blue)]/40 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[9px] font-black uppercase tracking-wider text-sky-300 block">
                          SCHEDULED LOAN → {nextScheduledLoan.loan_location}
                        </span>
                        <span className="text-[9px] text-slate-300 font-bold block">
                          {formatShortDate(nextScheduledLoan.start_date)} – {formatShortDate(nextScheduledLoan.end_date)}
                          {nextScheduledLoan.notes ? ` • ${nextScheduledLoan.notes}` : ""}
                        </span>
                      </div>
                      {canManageLoans && (
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() => handleCancelOrEndLoan(user, nextScheduledLoan, false)}
                          className="shrink-0 px-2 py-1 text-[9px] font-black uppercase tracking-wider bg-slate-800 hover:bg-red-500/20 border border-slate-600 hover:border-red-500/40 text-slate-300 hover:text-red-300 rounded-sm cursor-pointer"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* DUAL ACTION CONTROLS: PERMANENT SITE + ROLE */}
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--color-brand-border)]/50">
                  <div className="space-y-0.5">
                    <span className="text-[8px] font-bold uppercase text-slate-400 tracking-wider block">
                      Primary Site
                    </span>
                    <select
                      value={permanentHomeLoc}
                      disabled={isUpdating || !isUserActive}
                      onChange={(e) => handleTransfer(user.id, e.target.value)}
                      className="w-full min-h-[34px] text-[10px] text-slate-200 font-bold uppercase px-2 py-1 outline-none transition-all cursor-pointer disabled:opacity-40 rounded-sm border bg-[var(--color-brand-card)] border-[var(--color-brand-border)] focus:border-[var(--color-brand-blue)]"
                    >
                      {(locations || []).map((loc) => (
                        <option key={loc} value={loc} className="bg-[var(--color-brand-card)] text-white">
                          {loc}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-0.5">
                    <span className="text-[8px] font-bold uppercase text-slate-400 tracking-wider block">
                      Access Role
                    </span>
                    <select
                      value={currentRole}
                      disabled={isUpdating || !isUserActive}
                      onChange={(e) => handleRoleChange(user.id, e.target.value)}
                      className="w-full min-h-[34px] text-[10px] text-slate-200 font-bold uppercase px-2 py-1 outline-none transition-all cursor-pointer disabled:opacity-40 rounded-sm border bg-[var(--color-brand-card)] border-[var(--color-brand-border)] focus:border-[var(--color-brand-blue)]"
                    >
                      {AVAILABLE_ROLES.map((r) => (
                        <option key={r.value} value={r.value} className="bg-[var(--color-brand-card)] text-white">
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* LOAN OUT + ARCHIVE CONTROLS */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  {isUserActive && canManageLoans && locations.length > 1 && (
                    <button
                      type="button"
                      disabled={isUpdating}
                      onClick={() => openLoanModal(user)}
                      className="w-full min-h-[28px] text-[9px] font-black uppercase tracking-wider border rounded-sm transition-all text-amber-300 border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 disabled:opacity-50 cursor-pointer text-center"
                      title="Schedule temporary site loan with automatic return"
                    >
                      Loan Out
                    </button>
                  )}

                  {isUserActive ? (
                    <button
                      type="button"
                      disabled={isUpdating}
                      onClick={() => handleToggleStatus(user, false)}
                      className={`${canManageLoans && locations.length > 1 ? "" : "col-span-2"} w-full min-h-[28px] text-[9px] font-black uppercase tracking-wider border rounded-sm transition-all text-slate-400 border-[var(--color-brand-border)] hover:border-[var(--color-brand-red,#ff3b5c)] hover:text-[var(--color-brand-red,#ff3b5c)] hover:bg-[var(--color-brand-red,#ff3b5c)]/10 disabled:opacity-50 cursor-pointer text-center`}
                      title="Deactivate employee from active roster"
                    >
                      Archive
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isUpdating}
                      onClick={() => handleToggleStatus(user, true)}
                      className="col-span-2 w-full min-h-[28px] text-[9px] font-black uppercase tracking-wider border rounded-sm transition-all text-[var(--color-brand-blue)] border-[var(--color-brand-blue)] hover:bg-[var(--color-brand-blue)] hover:text-white disabled:opacity-50 cursor-pointer text-center"
                      title="Reactivate employee to active roster"
                    >
                      Restore to Active
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* SCHEDULE TEMPORARY LOAN MODAL */}
      {loanModalUser && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[var(--color-brand-card)] border border-[var(--color-brand-border)] rounded-sm shadow-2xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-[var(--color-brand-border)]">
              <div>
                <h3 className="text-xs sm:text-sm font-black uppercase tracking-widest text-slate-100">
                  Schedule Temporary Site Loan
                </h3>
                <p className="text-[10px] text-slate-400 font-bold uppercase mt-0.5">
                  {loanModalUser.nickname || loanModalUser.first_name} {loanModalUser.last_name || ""} • Home:{" "}
                  <span className="text-slate-200">
                    {loanModalUser.primary_location || loanModalUser.location}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLoanModalUser(null)}
                className="text-slate-400 hover:text-white text-xs font-black px-2 py-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateLoan} className="space-y-3">
              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-300 mb-1">
                  Receiving Site
                </label>
                <select
                  value={loanDestination}
                  onChange={(e) => setLoanDestination(e.target.value)}
                  className="w-full bg-[var(--color-brand-bg)] border border-[var(--color-brand-border)] focus:border-[var(--color-brand-blue)] px-3 py-2 text-xs font-bold uppercase text-slate-100 rounded-sm outline-none"
                >
                  {locations
                    .filter(
                      (l) =>
                        l !== (loanModalUser.primary_location || loanModalUser.location)
                    )
                    .map((loc) => (
                      <option key={loc} value={loc}>
                        {loc}
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-300 mb-1">
                    Start Date (12:00 AM)
                  </label>
                  <input
                    type="date"
                    required
                    value={loanStartDate}
                    onChange={(e) => {
                      setLoanStartDate(e.target.value);
                      if (loanEndDate < e.target.value) {
                        setLoanEndDate(e.target.value);
                      }
                    }}
                    className="w-full bg-[var(--color-brand-bg)] border border-[var(--color-brand-border)] focus:border-[var(--color-brand-blue)] px-3 py-2 text-xs font-bold text-slate-100 rounded-sm outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-300 mb-1">
                    Last Day On Loan
                  </label>
                  <input
                    type="date"
                    required
                    min={loanStartDate}
                    value={loanEndDate}
                    onChange={(e) => setLoanEndDate(e.target.value)}
                    className="w-full bg-[var(--color-brand-bg)] border border-[var(--color-brand-border)] focus:border-[var(--color-brand-blue)] px-3 py-2 text-xs font-bold text-slate-100 rounded-sm outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-300 mb-1">
                  Reason / Assignment Note (Optional)
                </label>
                <input
                  type="text"
                  value={loanNotes}
                  onChange={(e) => setLoanNotes(e.target.value)}
                  placeholder="e.g., Line 4 shutdown support"
                  className="w-full bg-[var(--color-brand-bg)] border border-[var(--color-brand-border)] focus:border-[var(--color-brand-blue)] px-3 py-2 text-xs text-slate-100 rounded-sm outline-none"
                />
              </div>

              <div className="p-2.5 rounded-sm bg-[var(--color-brand-bg)] border border-[var(--color-brand-border)] text-[10px] text-slate-300 leading-relaxed">
                Switches automatically at <strong className="text-white">12:00 AM ({loanDestination || "target site"} time)</strong> on{" "}
                <strong className="text-amber-300">{formatShortDate(loanStartDate)}</strong>, and returns automatically to{" "}
                <strong className="text-white">{loanModalUser.primary_location || loanModalUser.location}</strong> at{" "}
                <strong className="text-white">12:00 AM</strong> on{" "}
                <strong className="text-amber-300">{formatShortDate(addOneDay(loanEndDate))}</strong>.
              </div>

              {loanError && (
                <p className="text-[10px] font-bold uppercase text-red-400 bg-red-500/10 border border-red-500/30 p-2 rounded-sm">
                  {loanError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setLoanModalUser(null)}
                  className="px-3 py-2 text-[10px] font-black uppercase tracking-wider text-slate-400 hover:text-white border border-[var(--color-brand-border)] rounded-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingLoan}
                  className="px-4 py-2 text-[10px] font-black uppercase tracking-wider bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-sm cursor-pointer disabled:opacity-50"
                >
                  {isSavingLoan ? "Scheduling..." : "Confirm Loan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

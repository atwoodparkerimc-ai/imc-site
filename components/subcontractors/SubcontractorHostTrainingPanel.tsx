"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { SupabaseClient } from "@supabase/supabase-js";
import {
  fetchSubcontractorTrainingLedger,
  addSubcontractorHostTraining,
  deleteSubcontractorHostTraining,
  updateSubcontractorHostTraining,
  updateSubcontractorComplianceReview,
  recordSubcontractorComplianceReview,
  addMonthsToDateStr,
  evaluateDateWindow,
  SubcontractorCompanySummary,
  SubcontractorHostTraining,
  SubcontractorComplianceReview,
  SubReviewType,
} from "@/lib/db/subcontractorTrainingOperations";
import { getSiteDateStr } from "@/lib/time/siteTime";
import {
  Building2,
  UserPlus,
  Trash2,
  Pencil,
  Check,
  X,
  ShieldCheck,
  CalendarClock,
  CheckCircle2,
  AlertTriangle,
  Loader2,
} from "lucide-react";

interface SubcontractorHostTrainingPanelProps {
  supabase: SupabaseClient;
  mode: "ADMIN" | "HOST" | "SUBCONTRACTOR";
  locationFilter?: string | null;
  subcontractorProfileId?: string | null;
  currentUserId?: string | null;
  currentUserName?: string;
}

function formatDisplayDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "—";
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function getStatusBadge(status: "VALID" | "DUE_SOON" | "OVERDUE" | "MISSING", days: number | null) {
  if (status === "VALID") {
    return {
      text: days !== null ? `CURRENT (${days}d left)` : "CURRENT",
      cls: "bg-emerald-500/15 border-emerald-500/40 text-emerald-300",
    };
  }
  if (status === "DUE_SOON") {
    return {
      text: `DUE SOON (${days}d)`,
      cls: "bg-amber-500/20 border-amber-500/50 text-amber-300",
    };
  }
  if (status === "OVERDUE") {
    return {
      text: `OVERDUE (${Math.abs(days || 0)}d)`,
      cls: "bg-red-500/20 border-red-500/50 text-red-300",
    };
  }
  return {
    text: "NOT LOGGED",
    cls: "bg-slate-800/80 border-slate-700 text-slate-400",
  };
}

export default function SubcontractorHostTrainingPanel({
  supabase,
  mode,
  locationFilter = "ALL",
  subcontractorProfileId = null,
  currentUserId = null,
  currentUserName = "Authorized Reviewer",
}: SubcontractorHostTrainingPanelProps) {
  const [companies, setCompanies] = useState<SubcontractorCompanySummary[]>([]);
  const [trainings, setTrainings] = useState<SubcontractorHostTraining[]>([]);
  const [reviews, setReviews] = useState<SubcontractorComplianceReview[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedSubId, setSelectedSubId] = useState<string>(subcontractorProfileId || "");
  const [workerName, setWorkerName] = useState("");
  const [trainingDate, setTrainingDate] = useState(() => getSiteDateStr(locationFilter || undefined));
  const [expirationDate, setExpirationDate] = useState(() =>
    addMonthsToDateStr(getSiteDateStr(locationFilter || undefined), 12)
  );
  const [trainingNotes, setTrainingNotes] = useState("");
  const [isSavingWorker, setIsSavingWorker] = useState(false);

  const [reviewDate, setReviewDate] = useState(() => getSiteDateStr(locationFilter || undefined));
  const [reviewNotes, setReviewNotes] = useState("");
  const [savingReviewKey, setSavingReviewKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ msg: string; isError: boolean } | null>(null);
  const [editingWorkerId, setEditingWorkerId] = useState<string | null>(null);
  const [editWorkerTrainingDate, setEditWorkerTrainingDate] = useState("");
  const [editWorkerExpDate, setEditWorkerExpDate] = useState("");
  const [savingWorkerEdit, setSavingWorkerEdit] = useState(false);

  const [editingReviewId, setEditingReviewId] = useState<string | null>(null);
  const [editingReviewDate, setEditingReviewDate] = useState("");
  const [savingReviewEdit, setSavingReviewEdit] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchSubcontractorTrainingLedger(supabase, {
        location: mode === "SUBCONTRACTOR" ? null : locationFilter,
        subcontractorProfileId: mode === "SUBCONTRACTOR" ? subcontractorProfileId : null,
      });
      setCompanies(data.companies);
      setTrainings(data.trainings);
      setReviews(data.reviews);

      if (mode === "SUBCONTRACTOR" && subcontractorProfileId) {
        setSelectedSubId(subcontractorProfileId);
      } else if (data.companies.length > 0) {
        setSelectedSubId((prev) =>
          data.companies.some((c) => c.id === prev) ? prev : data.companies[0].id
        );
      } else {
        setSelectedSubId("");
      }
    } finally {
      setLoading(false);
    }
  }, [supabase, mode, locationFilter, subcontractorProfileId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const activeCompany = useMemo(
    () => companies.find((c) => c.id === selectedSubId) || companies[0] || null,
    [companies, selectedSubId]
  );

  // Group trainings & latest reviews by subcontractor company ID
  const companyMeta = useMemo(() => {
    const map = new Map<
      string,
      {
        workers: SubcontractorHostTraining[];
        latestHostReview: SubcontractorComplianceReview | null;
        latestImcReview: SubcontractorComplianceReview | null;
      }
    >();

    companies.forEach((c) => {
      map.set(c.id, { workers: [], latestHostReview: null, latestImcReview: null });
    });

    trainings.forEach((t) => {
      const entry = map.get(t.subcontractor_profile_id);
      if (entry) entry.workers.push(t);
    });

    reviews.forEach((r) => {
      const entry = map.get(r.subcontractor_profile_id);
      if (!entry) return;
      if (r.review_type === "HOST_ANNUAL" && !entry.latestHostReview) {
        entry.latestHostReview = r;
      }
      if (r.review_type === "IMC_SEMI_ANNUAL" && !entry.latestImcReview) {
        entry.latestImcReview = r;
      }
    });

    return map;
  }, [companies, trainings, reviews]);

  const handleTrainingDateChange = (newDate: string) => {
    setTrainingDate(newDate);
    if (newDate) {
      setExpirationDate(addMonthsToDateStr(newDate, 12));
    }
  };

  const handleAddWorkerTraining = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCompany || !workerName.trim() || !trainingDate) return;

    setIsSavingWorker(true);
    setFeedback(null);

    const res = await addSubcontractorHostTraining(supabase, {
      subcontractorProfileId: activeCompany.id,
      companyName: activeCompany.companyName,
      location: activeCompany.location,
      workerName: workerName.trim(),
      trainingDate,
      expirationDate,
      notes: trainingNotes,
      loggedBy: currentUserId,
    });

    setIsSavingWorker(false);

    if (!res.success) {
      setFeedback({ msg: res.error || "Failed to log training.", isError: true });
      return;
    }

    setWorkerName("");
    setTrainingNotes("");
    setFeedback({
      msg: `Logged Host Contractor Training for ${workerName.trim()} (${activeCompany.companyName}).`,
      isError: false,
    });
    await loadData();
  };

  const handleStartWorkerEdit = (w: SubcontractorHostTraining) => {
    setEditingWorkerId(w.id);
    setEditWorkerTrainingDate(w.training_date);
    setEditWorkerExpDate(w.expiration_date);
  };

  const handleSaveWorkerEdit = async (workerId: string) => {
    if (!editWorkerTrainingDate) return;
    setSavingWorkerEdit(true);
    setFeedback(null);
    const res = await updateSubcontractorHostTraining(supabase, workerId, {
      trainingDate: editWorkerTrainingDate,
      expirationDate: editWorkerExpDate || addMonthsToDateStr(editWorkerTrainingDate, 12),
    });
    setSavingWorkerEdit(false);
    if (!res.success) {
      setFeedback({ msg: res.error || "Failed to update training dates.", isError: true });
      return;
    }
    setEditingWorkerId(null);
    setFeedback({ msg: "Updated worker training dates.", isError: false });
    await loadData();
  };

  const handleSaveReviewEdit = async (reviewId: string, reviewType: SubReviewType) => {
    if (!editingReviewDate) return;
    setSavingReviewEdit(true);
    setFeedback(null);
    const res = await updateSubcontractorComplianceReview(
      supabase,
      reviewId,
      reviewType,
      editingReviewDate
    );
    setSavingReviewEdit(false);
    if (!res.success) {
      setFeedback({ msg: res.error || "Failed to update review date.", isError: true });
      return;
    }
    setEditingReviewId(null);
    setFeedback({
      msg: `Updated ${reviewType === "HOST_ANNUAL" ? "Host Annual" : "IMC 6-Mo"} review date.`,
      isError: false,
    });
    await loadData();
  };

  const handleDeleteWorker = async (id: string) => {
    const res = await deleteSubcontractorHostTraining(supabase, id);
    if (!res.success) {
      setFeedback({ msg: res.error || "Delete failed.", isError: true });
      return;
    }
    await loadData();
  };

  const handleLogReview = async (company: SubcontractorCompanySummary, reviewType: SubReviewType) => {
    const key = `${company.id}-${reviewType}`;
    setSavingReviewKey(key);
    setFeedback(null);

    const res = await recordSubcontractorComplianceReview(supabase, {
      subcontractorProfileId: company.id,
      companyName: company.companyName,
      location: company.location,
      reviewType,
      reviewedDate: reviewDate || getSiteDateStr(company.location),
      reviewerName: currentUserName,
      reviewerId: currentUserId,
      notes: reviewNotes || null,
    });

    setSavingReviewKey(null);

    if (!res.success) {
      setFeedback({ msg: res.error || "Failed to record review.", isError: true });
      return;
    }

    setReviewNotes("");
    setFeedback({
      msg:
        reviewType === "HOST_ANNUAL"
          ? `Host Annual Review recorded for ${company.companyName} (next due in 12 months).`
          : `IMC 6-Month Review recorded for ${company.companyName} (next due in 6 months).`,
      isError: false,
    });
    await loadData();
  };

  if (loading) {
    return (
      <div className="border border-slate-800 bg-[#131720] p-6 rounded-sm font-mono text-xs text-slate-400 flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-[#38bdf8]" />
        Loading Subcontractor Host Training &amp; Review Ledger...
      </div>
    );
  }

  return (
    <section className="border border-slate-800 bg-[#131720] p-5 sm:p-6 rounded-sm space-y-5 shadow-xl font-mono text-slate-100">
      {/* HEADER */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#38bdf8]" />
            <span className="text-[10px] font-black uppercase tracking-widest text-[#38bdf8]">
              {mode === "HOST"
                ? `Host Facility Audit • ${locationFilter || "Assigned Site"}`
                : mode === "SUBCONTRACTOR"
                ? "Verified Host Facility Qualification Status"
                : "Sub-Tier Vendor Governance"}
            </span>
          </div>
          <h2 className="text-sm sm:text-base font-black uppercase text-white mt-0.5">
            Subcontractor Host (Nestlé) Contractor Training &amp; Review Cadence
          </h2>
          <p className="text-[11px] text-slate-400 mt-1">
            Tracks trained subcontractor employees per partner company • Reviewed{" "}
            <strong className="text-slate-200">Annually (12 mo)</strong> by Host &amp;{" "}
            <strong className="text-slate-200">Semi-Annually (6 mo)</strong> by IMC.
          </p>
        </div>

        {/* Company Selector for Admin / Host when multiple companies exist */}
        {mode !== "SUBCONTRACTOR" && companies.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold uppercase text-slate-400">Partner Company:</span>
            <select
              value={activeCompany?.id || ""}
              onChange={(e) => setSelectedSubId(e.target.value)}
              className="min-h-[40px] bg-[#0F1115] border border-slate-700 focus:border-[#38bdf8] rounded-sm px-3 py-1.5 text-xs font-bold uppercase text-white outline-none cursor-pointer"
            >
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.companyName} ({c.location})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-sm border text-xs font-bold flex items-center gap-2 ${
            feedback.isError
              ? "bg-red-500/10 border-red-500/40 text-red-300"
              : "bg-emerald-500/10 border-emerald-500/40 text-emerald-300"
          }`}
        >
          {feedback.isError ? (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.msg}</span>
        </div>
      )}

      {companies.length === 0 ? (
        <div className="p-6 border border-slate-800 bg-[#0F1115] rounded-sm text-center text-xs text-slate-400">
          No subcontractor company profiles registered for this facility yet.
        </div>
      ) : (
        <>
          {/* COMPANY COMPLIANCE OVERVIEW CARDS (ALL COMPANIES AT SITE) */}
          {mode !== "SUBCONTRACTOR" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {companies.map((company) => {
                const meta = companyMeta.get(company.id) || {
                  workers: [],
                  latestHostReview: null,
                  latestImcReview: null,
                };
                const hostEval = evaluateDateWindow(
                  meta.latestHostReview?.next_due_date,
                  company.location
                );
                const imcEval = evaluateDateWindow(
                  meta.latestImcReview?.next_due_date,
                  company.location
                );
                const hostBadge = getStatusBadge(hostEval.status, hostEval.daysRemaining);
                const imcBadge = getStatusBadge(imcEval.status, imcEval.daysRemaining);
                const isSelected = activeCompany?.id === company.id;

                return (
                  <div
                    key={company.id}
                    onClick={() => setSelectedSubId(company.id)}
                    className={`p-4 rounded-sm border transition-all cursor-pointer bg-[#0F1115] space-y-3 ${
                      isSelected
                        ? "border-[#38bdf8] shadow-[0_0_15px_rgba(56,189,248,0.12)]"
                        : "border-slate-800 hover:border-slate-600"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <Building2 className="w-4 h-4 text-amber-400 shrink-0" />
                          <h3 className="text-xs sm:text-sm font-black uppercase text-white">
                            {company.companyName}
                          </h3>
                        </div>
                        <p className="text-[10px] text-slate-400 uppercase mt-0.5">
                          Site: <span className="text-slate-200">{company.location}</span> •{" "}
                          <span className="text-[#38bdf8] font-bold">
                            {meta.workers.length} Trained Worker{meta.workers.length === 1 ? "" : "s"}
                          </span>
                        </p>
                      </div>
                    </div>

                    {/* Dual Review Status Clocks */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                      {/* 1. Host Annual Review */}
                      <div className="p-2.5 rounded-sm bg-[#131720] border border-slate-800 space-y-1.5">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[9px] font-black uppercase text-slate-400">
                            Host Annual Review (12m)
                          </span>
                          <span className={`px-1.5 py-0.5 text-[9px] font-black uppercase rounded-xs border ${hostBadge.cls}`}>
                            {hostBadge.text}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-300">
                          Last:{" "}
                          <strong>{formatDisplayDate(meta.latestHostReview?.reviewed_date)}</strong>
                          {" • "}Next:{" "}
                          <strong className="text-white">
                            {formatDisplayDate(meta.latestHostReview?.next_due_date)}
                          </strong>
                        </div>
                        {mode === "HOST" && (
                          <div
                            className="mt-1.5 pt-1.5 border-t border-slate-800/80 space-y-1.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {meta.latestHostReview && editingReviewId === meta.latestHostReview.id ? (
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="date"
                                  value={editingReviewDate}
                                  onChange={(e) => setEditingReviewDate(e.target.value)}
                                  style={{ colorScheme: "dark" }}
                                  className="flex-1 min-w-0 bg-[#0F1115] border border-[#38bdf8] rounded-xs px-2 py-1 text-[10px] text-white outline-none"
                                />
                                <button
                                  type="button"
                                  disabled={savingReviewEdit}
                                  onClick={() => handleSaveReviewEdit(meta.latestHostReview!.id, "HOST_ANNUAL")}
                                  className="px-2 py-1 bg-emerald-500 text-black text-[10px] font-black uppercase rounded-xs cursor-pointer"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingReviewId(null)}
                                  className="px-1.5 py-1 bg-slate-800 text-slate-300 text-[10px] font-black uppercase rounded-xs cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <>
                                <div className="flex items-center gap-2">
                                  <label className="text-[9px] font-bold uppercase text-slate-400 shrink-0">
                                    Review Date
                                  </label>
                                  <input
                                    type="date"
                                    value={reviewDate}
                                    onChange={(e) => setReviewDate(e.target.value)}
                                    style={{ colorScheme: "dark" }}
                                    className="flex-1 min-w-0 bg-[#0F1115] border border-slate-700 focus:border-[#38bdf8] rounded-xs px-2 py-1 text-[10px] text-white outline-none"
                                  />
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={savingReviewKey === `${company.id}-HOST_ANNUAL` || !reviewDate}
                                    onClick={() => handleLogReview(company, "HOST_ANNUAL")}
                                    className="flex-1 py-1.5 px-2 bg-[#117AE0] hover:bg-white text-white hover:text-black text-[10px] font-black uppercase rounded-xs transition-colors cursor-pointer disabled:opacity-50"
                                  >
                                    {savingReviewKey === `${company.id}-HOST_ANNUAL`
                                      ? "Recording..."
                                      : "✓ Log Host Annual Review"}
                                  </button>
                                  {meta.latestHostReview && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingReviewId(meta.latestHostReview!.id);
                                        setEditingReviewDate(meta.latestHostReview!.reviewed_date);
                                      }}
                                      title="Edit existing review date"
                                      className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xs cursor-pointer"
                                    >
                                      <Pencil className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              </>
                            )}
                          </div>
                        )}
                      </div>

                      {/* 2. IMC Semi-Annual Review */}
                      <div className="p-2.5 rounded-sm bg-[#131720] border border-slate-800 space-y-1.5">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[9px] font-black uppercase text-slate-400">
                            IMC Review (6m)
                          </span>
                          <span className={`px-1.5 py-0.5 text-[9px] font-black uppercase rounded-xs border ${imcBadge.cls}`}>
                            {imcBadge.text}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-300">
                          Last:{" "}
                          <strong>{formatDisplayDate(meta.latestImcReview?.reviewed_date)}</strong>
                          {" • "}Next:{" "}
                          <strong className="text-white">
                            {formatDisplayDate(meta.latestImcReview?.next_due_date)}
                          </strong>
                        </div>
                        {mode === "ADMIN" && (
                          <div
                            className="mt-1.5 pt-1.5 border-t border-slate-800/80 space-y-1.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {meta.latestImcReview && editingReviewId === meta.latestImcReview.id ? (
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="date"
                                  value={editingReviewDate}
                                  onChange={(e) => setEditingReviewDate(e.target.value)}
                                  style={{ colorScheme: "dark" }}
                                  className="flex-1 min-w-0 bg-[#0F1115] border border-amber-400 rounded-xs px-2 py-1 text-[10px] text-white outline-none"
                                />
                                <button
                                  type="button"
                                  disabled={savingReviewEdit}
                                  onClick={() => handleSaveReviewEdit(meta.latestImcReview!.id, "IMC_SEMI_ANNUAL")}
                                  className="px-2 py-1 bg-emerald-500 text-black text-[10px] font-black uppercase rounded-xs cursor-pointer"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingReviewId(null)}
                                  className="px-1.5 py-1 bg-slate-800 text-slate-300 text-[10px] font-black uppercase rounded-xs cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <>
                                <div className="flex items-center gap-2">
                                  <label className="text-[9px] font-bold uppercase text-slate-400 shrink-0">
                                    Review Date
                                  </label>
                                  <input
                                    type="date"
                                    value={reviewDate}
                                    onChange={(e) => setReviewDate(e.target.value)}
                                    style={{ colorScheme: "dark" }}
                                    className="flex-1 min-w-0 bg-[#0F1115] border border-slate-700 focus:border-amber-400 rounded-xs px-2 py-1 text-[10px] text-white outline-none"
                                  />
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={savingReviewKey === `${company.id}-IMC_SEMI_ANNUAL` || !reviewDate}
                                    onClick={() => handleLogReview(company, "IMC_SEMI_ANNUAL")}
                                    className="flex-1 py-1.5 px-2 bg-amber-400 hover:bg-white text-black text-[10px] font-black uppercase rounded-xs transition-colors cursor-pointer disabled:opacity-50"
                                  >
                                    {savingReviewKey === `${company.id}-IMC_SEMI_ANNUAL`
                                      ? "Recording..."
                                      : "✓ Log IMC 6-Mo Review"}
                                  </button>
                                  {meta.latestImcReview && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingReviewId(meta.latestImcReview!.id);
                                        setEditingReviewDate(meta.latestImcReview!.reviewed_date);
                                      }}
                                      title="Edit existing review date"
                                      className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xs cursor-pointer"
                                    >
                                      <Pencil className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* SUBCONTRACTOR SELF-VIEW REVIEW SUMMARY BANNER */}
          {mode === "SUBCONTRACTOR" && activeCompany && (() => {
            const meta = companyMeta.get(activeCompany.id) || {
              workers: [],
              latestHostReview: null,
              latestImcReview: null,
            };
            const hostEval = evaluateDateWindow(
              meta.latestHostReview?.next_due_date,
              activeCompany.location
            );
            const imcEval = evaluateDateWindow(
              meta.latestImcReview?.next_due_date,
              activeCompany.location
            );
            const hostBadge = getStatusBadge(hostEval.status, hostEval.daysRemaining);
            const imcBadge = getStatusBadge(imcEval.status, imcEval.daysRemaining);

            return (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-sm bg-[#0F1115] border border-slate-800 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase text-slate-400">
                      Host Facility Annual Review (12 Mo)
                    </span>
                    <span className={`px-2 py-0.5 text-[9px] font-black uppercase rounded-xs border ${hostBadge.cls}`}>
                      {hostBadge.text}
                    </span>
                  </div>
                  <p className="text-xs text-slate-200">
                    Last Reviewed:{" "}
                    <strong>{formatDisplayDate(meta.latestHostReview?.reviewed_date)}</strong> • Next Due:{" "}
                    <strong className="text-white">
                      {formatDisplayDate(meta.latestHostReview?.next_due_date)}
                    </strong>
                  </p>
                </div>

                <div className="p-3.5 rounded-sm bg-[#0F1115] border border-slate-800 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase text-slate-400">
                      IMC Semi-Annual Review (6 Mo)
                    </span>
                    <span className={`px-2 py-0.5 text-[9px] font-black uppercase rounded-xs border ${imcBadge.cls}`}>
                      {imcBadge.text}
                    </span>
                  </div>
                  <p className="text-xs text-slate-200">
                    Last Reviewed:{" "}
                    <strong>{formatDisplayDate(meta.latestImcReview?.reviewed_date)}</strong> • Next Due:{" "}
                    <strong className="text-white">
                      {formatDisplayDate(meta.latestImcReview?.next_due_date)}
                    </strong>
                  </p>
                </div>
              </div>
            );
          })()}

          {/* ADMIN-ONLY: ENTER TRAINED WORKER FOR SELECTED SUBCONTRACTOR COMPANY */}
          {mode === "ADMIN" && activeCompany && (
            <form
              onSubmit={handleAddWorkerTraining}
              className="p-4 rounded-sm bg-[#0F1115] border border-slate-800 space-y-3"
            >
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[#38bdf8]" />
                <span className="text-xs font-black uppercase text-white">
                  Log Host Contractor Training —{" "}
                  <span className="text-amber-300">{activeCompany.companyName}</span>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-4">
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                    Subcontractor Employee Name
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g., Carlos Mendez"
                    value={workerName}
                    onChange={(e) => setWorkerName(e.target.value)}
                    className="w-full min-h-[40px] bg-[#131720] border border-slate-700 focus:border-[#38bdf8] rounded-sm px-3 py-2 text-xs text-white outline-none"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                    Host Training Date
                  </label>
                  <input
                    type="date"
                    required
                    value={trainingDate}
                    onChange={(e) => handleTrainingDateChange(e.target.value)}
                    className="w-full min-h-[40px] bg-[#131720] border border-slate-700 focus:border-[#38bdf8] rounded-sm px-3 py-2 text-xs text-white outline-none"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                    Expiration Date (1 Yr)
                  </label>
                  <input
                    type="date"
                    required
                    value={expirationDate}
                    onChange={(e) => setExpirationDate(e.target.value)}
                    className="w-full min-h-[40px] bg-[#131720] border border-slate-700 focus:border-[#38bdf8] rounded-sm px-3 py-2 text-xs text-white outline-none"
                  />
                </div>

                <div className="sm:col-span-2 flex items-end">
                  <button
                    type="submit"
                    disabled={isSavingWorker || !workerName.trim()}
                    className="w-full min-h-[40px] bg-[#117AE0] hover:bg-white text-white hover:text-black font-black text-xs uppercase rounded-sm transition-colors cursor-pointer disabled:opacity-40"
                  >
                    {isSavingWorker ? "Saving..." : "+ Add Log"}
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* TRAINED WORKER ROSTER TABLE FOR ACTIVE SUBCONTRACTOR COMPANY */}
          {activeCompany && (() => {
            const workers = companyMeta.get(activeCompany.id)?.workers || [];
            return (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black uppercase text-slate-300 flex items-center gap-1.5">
                    <CalendarClock className="w-3.5 h-3.5 text-[#38bdf8]" />
                    Host-Trained Personnel Roster — {activeCompany.companyName} ({workers.length})
                  </span>
                </div>

                <div className="overflow-x-auto border border-slate-800 rounded-sm bg-[#0F1115]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 bg-[#0A0C10] text-[10px] font-black uppercase text-slate-400">
                        <th className="p-3">Employee Name</th>
                        <th className="p-3">Host Training Completed</th>
                        <th className="p-3">Annual Expiration</th>
                        <th className="p-3">Qualification Status</th>
                        {mode === "ADMIN" && <th className="p-3 text-right">Action</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {workers.length === 0 ? (
                        <tr>
                          <td
                            colSpan={mode === "ADMIN" ? 5 : 4}
                            className="p-5 text-center text-slate-500 text-xs"
                          >
                            No employees logged for Host Contractor Training under{" "}
                            {activeCompany.companyName} yet.
                          </td>
                        </tr>
                      ) : (
                        workers.map((w) => {
                          const evalWin = evaluateDateWindow(w.expiration_date, w.location);
                          const badge = getStatusBadge(evalWin.status, evalWin.daysRemaining);
                          return (
                            <tr key={w.id} className="hover:bg-white/[0.02]">
                              <td className="p-3 font-black uppercase text-white">{w.worker_name}</td>
                              <td className="p-3 text-slate-300">
                                {formatDisplayDate(w.training_date)}
                              </td>
                              <td className="p-3 text-slate-300">
                                {formatDisplayDate(w.expiration_date)}
                              </td>
                              <td className="p-3">
                                <span
                                  className={`px-2 py-0.5 text-[10px] font-black uppercase rounded-xs border inline-block ${badge.cls}`}
                                >
                                  {badge.text}
                                </span>
                              </td>
                              {mode === "ADMIN" && (
                                <td className="p-3 text-right">
                                  <div className="inline-flex items-center gap-1">
                                    {editingWorkerId === w.id ? (
                                      <>
                                        <button
                                          type="button"
                                          disabled={savingWorkerEdit}
                                          onClick={() => handleSaveWorkerEdit(w.id)}
                                          className="p-1.5 text-emerald-400 hover:bg-emerald-500/15 rounded-xs transition-colors cursor-pointer disabled:opacity-50"
                                          title="Save dates"
                                        >
                                          <Check className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setEditingWorkerId(null)}
                                          className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xs transition-colors cursor-pointer"
                                          title="Cancel edit"
                                        >
                                          <X className="w-3.5 h-3.5" />
                                        </button>
                                      </>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => handleStartWorkerEdit(w)}
                                        className="p-1.5 text-slate-400 hover:text-[#38bdf8] hover:bg-[#117AE0]/10 rounded-xs transition-colors cursor-pointer"
                                        title="Edit training dates"
                                      >
                                        <Pencil className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteWorker(w.id)}
                                      className="p-1.5 text-slate-400 hover:text-red-400 hover:bg-red-500/10 rounded-xs transition-colors cursor-pointer"
                                      title="Delete training record"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </td>
                              )}
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}
        </>
      )}
    </section>
  );
}

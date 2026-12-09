"use client";

// app/(dashboard)/dashboard/_components/JobPacketSelector.tsx
import { useState, useEffect, useMemo } from "react";
import {
  DailyJhaRecord,
  getActiveDailyJhas,
  getUserSignedJhaIdsToday,
  signDailyJha,
} from "@/lib/db/operations";

export interface JobPacketSelection {
  isValid: boolean;
  jhaId: string | null;
  assignmentStatus: "LINKED" | "UNASSIGNED_PENDING";
  taskNote: string;
  selectedJhaTitle?: string;
}

interface JobPacketSelectorProps {
  supabase: any;
  userId: string;
  userName: string;
  location: string;
  isReadOnly?: boolean;
  initialJhaId?: string | null;
  initialAssignmentStatus?: "LINKED" | "UNASSIGNED_PENDING" | "STANDALONE_APPROVED";
  initialTaskNote?: string;
  onChange: (selection: JobPacketSelection) => void;
}

const NO_JHA_OPTION = "__NO_ACTIVE_JHA__";

export default function JobPacketSelector({
  supabase,
  userId,
  userName,
  location,
  isReadOnly = false,
  initialJhaId = null,
  initialAssignmentStatus = "LINKED",
  initialTaskNote = "",
  onChange,
}: JobPacketSelectorProps) {
  const [activeJhas, setActiveJhas] = useState<DailyJhaRecord[]>([]);
  const [signedJhaIds, setSignedJhaIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);

  // Blank start by default in create mode so workers never auto-bypass
  const [selectedValue, setSelectedValue] = useState<string>("");
  const [taskNote, setTaskNote] = useState<string>("");

  // Inline JHA Review & Signature Gate
  const [reviewingJha, setReviewingJha] = useState<DailyJhaRecord | null>(null);
  const [reviewChecked, setReviewChecked] = useState(false);
  const [isSigningJha, setIsSigningJha] = useState(false);
  const [signError, setSignError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    async function loadJhas() {
      setLoading(true);
      const [jhas, signedIds] = await Promise.all([
        getActiveDailyJhas(supabase, location || "Nestle Springville"),
        getUserSignedJhaIdsToday(supabase, userId),
      ]);
      if (!mounted) return;
      setActiveJhas(jhas);
      setSignedJhaIds(new Set(signedIds));
      setLoading(false);

      if (isReadOnly) {
        if (initialAssignmentStatus !== "LINKED" && !initialJhaId) {
          setSelectedValue(NO_JHA_OPTION);
          setTaskNote(initialTaskNote || "");
        } else if (initialJhaId) {
          setSelectedValue(initialJhaId);
        }
      }
    }
    loadJhas();
    return () => {
      mounted = false;
    };
  }, [supabase, userId, location, isReadOnly, initialJhaId, initialAssignmentStatus, initialTaskNote]);

  const signedJhas = useMemo(
    () => activeJhas.filter((j) => signedJhaIds.has(j.id)),
    [activeJhas, signedJhaIds]
  );

  const unsignedJhas = useMemo(
    () => activeJhas.filter((j) => !signedJhaIds.has(j.id)),
    [activeJhas, signedJhaIds]
  );

  // Notify parent whenever selection or taskNote changes
  useEffect(() => {
    if (isReadOnly) return;

    if (!selectedValue) {
      onChange({
        isValid: false,
        jhaId: null,
        assignmentStatus: "LINKED",
        taskNote: "",
      });
      return;
    }

    if (selectedValue === NO_JHA_OPTION) {
      const cleanNote = taskNote.trim();
      onChange({
        isValid: cleanNote.length >= 4,
        jhaId: null,
        assignmentStatus: "UNASSIGNED_PENDING",
        taskNote: cleanNote,
      });
      return;
    }

    const isSigned = signedJhaIds.has(selectedValue);
    const matchedJha = activeJhas.find((j) => j.id === selectedValue);

    onChange({
      isValid: isSigned,
      jhaId: isSigned ? selectedValue : null,
      assignmentStatus: "LINKED",
      taskNote: "",
      selectedJhaTitle: matchedJha?.title,
    });
  }, [selectedValue, taskNote, signedJhaIds, activeJhas, isReadOnly, onChange]);

  const handleSelectChange = (val: string) => {
    setSignError(null);
    setReviewChecked(false);
    setSelectedValue(val);

    if (!val || val === NO_JHA_OPTION) {
      setReviewingJha(null);
      return;
    }

    if (!signedJhaIds.has(val)) {
      const target = activeJhas.find((j) => j.id === val) || null;
      setReviewingJha(target);
    } else {
      setReviewingJha(null);
    }
  };

  const handleConfirmInlineJhaSign = async () => {
    if (!reviewingJha || !reviewChecked) return;
    setIsSigningJha(true);
    setSignError(null);

    const res = await signDailyJha(
      supabase,
      reviewingJha.id,
      userId,
      userName,
      location || reviewingJha.location || "Nestle Springville"
    );

    setIsSigningJha(false);

    if (!res.success) {
      setSignError(res.error || "Failed to record JHA signature.");
      return;
    }

    setSignedJhaIds((prev) => {
      const next = new Set(prev);
      next.add(reviewingJha.id);
      return next;
    });
    setReviewingJha(null);
    setReviewChecked(false);
  };

  const selectedJhaObj = activeJhas.find((j) => j.id === selectedValue);

  return (
    <div className="p-3.5 rounded-sm bg-[var(--color-brand-bg)] border border-amber-500/40 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-[10px] font-black uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
          <span>📋</span>
          <span>Assigned Job Packet / Active JHA *</span>
        </label>
        {!isReadOnly && (
          <span className="text-[9px] font-mono uppercase text-slate-400">
            Required • Select the job you are performing right now
          </span>
        )}
      </div>

      {isReadOnly ? (
        <div className="text-xs font-bold text-white">
          {selectedValue === NO_JHA_OPTION ? (
            <div className="space-y-1">
              <span className="inline-block px-2 py-0.5 text-[10px] font-black uppercase rounded-xs bg-amber-500/15 border border-amber-500/40 text-amber-300">
                Quick Site Task • {initialAssignmentStatus}
              </span>
              {initialTaskNote && (
                <p className="text-xs text-slate-300 font-sans">Task: {initialTaskNote}</p>
              )}
            </div>
          ) : (
            <span className="text-emerald-300">
              {selectedJhaObj?.title || initialJhaId || "Linked Job Packet"}
            </span>
          )}
        </div>
      ) : loading ? (
        <div className="text-[11px] text-slate-400 font-mono py-1.5">
          Loading active site JHAs...
        </div>
      ) : (
        <>
          <select
            value={selectedValue}
            onChange={(e) => handleSelectChange(e.target.value)}
            className="w-full bg-[var(--color-brand-card)] border border-amber-500/50 focus:border-amber-400 text-white font-bold px-3 py-2 rounded-sm text-xs outline-none cursor-pointer"
          >
            <option value="">-- Select Job / JHA (Required) --</option>

            {signedJhas.length > 0 && (
              <optgroup label="Your Signed Active JHAs (Ready)">
                {signedJhas.map((jha) => (
                  <option key={jha.id} value={jha.id}>
                    [Signed ✓] {jha.title} — Sup: {jha.supervisor}
                  </option>
                ))}
              </optgroup>
            )}

            {unsignedJhas.length > 0 && (
              <optgroup label="Other Active Site JHAs (Signature Required)">
                {unsignedJhas.map((jha) => (
                  <option key={jha.id} value={jha.id}>
                    [Review &amp; Sign JHA Required] {jha.title} — Sup: {jha.supervisor}
                  </option>
                ))}
              </optgroup>
            )}

            <optgroup label="Unscheduled / Short-Duration Work">
              <option value={NO_JHA_OPTION}>
                No Active JHA / Quick Site Task (Routes to Supervisor Triage)
              </option>
            </optgroup>
          </select>

          {/* Path A Confirmation */}
          {selectedValue &&
            selectedValue !== NO_JHA_OPTION &&
            signedJhaIds.has(selectedValue) &&
            selectedJhaObj && (
              <div className="p-2 rounded-sm bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-300 flex items-center justify-between">
                <span>
                  ✓ Verified JHA Sign-Off on file for <strong>{selectedJhaObj.title}</strong>
                </span>
                <span className="text-[10px] font-mono text-emerald-400">PACKET LINKED</span>
              </div>
            )}

          {/* Path B: Inline JHA Review & Sign Gate */}
          {reviewingJha && (
            <div className="p-3.5 rounded-sm bg-slate-950 border border-amber-400/60 space-y-3">
              <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-2">
                <div>
                  <span className="text-[9px] font-black uppercase tracking-widest text-amber-400 block">
                    JHA Review &amp; Sign-Off Required Before Continuing
                  </span>
                  <h4 className="text-xs sm:text-sm font-black text-white uppercase mt-0.5">
                    {reviewingJha.title}
                  </h4>
                  <p className="text-[10px] text-slate-400">
                    Supervisor: {reviewingJha.supervisor} • Location: {reviewingJha.location}
                  </p>
                </div>
              </div>

              {/* Permits / Certs / Equipment summary */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[10px]">
                <div className="p-2 rounded-xs bg-[var(--color-brand-card)] border border-slate-800">
                  <span className="text-slate-400 uppercase block font-bold">Permits</span>
                  <span className="text-slate-200">
                    {(reviewingJha.permits_required || []).join(", ") || "Standard Ops"}
                  </span>
                </div>
                <div className="p-2 rounded-xs bg-[var(--color-brand-card)] border border-slate-800">
                  <span className="text-slate-400 uppercase block font-bold">Equipment</span>
                  <span className="text-slate-200">
                    {(reviewingJha.equipment_used || []).join(", ") || "Hand Tools"}
                  </span>
                </div>
                <div className="p-2 rounded-xs bg-[var(--color-brand-card)] border border-slate-800">
                  <span className="text-slate-400 uppercase block font-bold">Certifications</span>
                  <span className="text-slate-200">
                    {(reviewingJha.certifications_required || []).join(", ") || "Standard Craft"}
                  </span>
                </div>
              </div>

              {/* Job Steps, Hazards & Controls */}
              <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1 custom-scrollbar">
                {(reviewingJha.steps || []).map((step, idx) => (
                  <div
                    key={idx}
                    className="p-2 rounded-xs bg-[var(--color-brand-bg)] border border-slate-800 text-[11px] font-sans space-y-0.5"
                  >
                    <div className="font-bold text-white">
                      {idx + 1}. {step.step}
                    </div>
                    <div className="text-amber-300/90">
                      <strong>Hazards:</strong> {step.hazards}
                    </div>
                    <div className="text-emerald-300/90">
                      <strong>Controls:</strong> {step.controls}
                    </div>
                  </div>
                ))}
              </div>

              {signError && (
                <div className="p-2 bg-red-500/10 border border-red-500/40 text-red-300 text-[11px] font-bold">
                  {signError}
                </div>
              )}

              <label className="flex items-start gap-2.5 p-2 rounded-xs bg-amber-500/10 border border-amber-500/30 cursor-pointer">
                <input
                  type="checkbox"
                  checked={reviewChecked}
                  onChange={(e) => setReviewChecked(e.target.checked)}
                  className="mt-0.5 cursor-pointer"
                />
                <span className="text-[11px] text-slate-100 font-sans leading-snug">
                  I have reviewed the job steps, hazards, and control measures for{" "}
                  <strong>{reviewingJha.title}</strong> and am signing onto this JHA prior to starting work.
                </span>
              </label>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!reviewChecked || isSigningJha}
                  onClick={handleConfirmInlineJhaSign}
                  className="px-4 py-1.5 bg-amber-400 hover:bg-white text-black font-black uppercase text-[11px] rounded-sm cursor-pointer disabled:opacity-40 transition-all"
                >
                  {isSigningJha ? "Recording Signature..." : "Sign JHA & Unlock Inspection ✓"}
                </button>
              </div>
            </div>
          )}

          {/* Path C: Quick Site Task / No Active JHA */}
          {selectedValue === NO_JHA_OPTION && (
            <div className="p-3 rounded-sm bg-amber-500/10 border border-amber-500/40 space-y-2">
              <div className="flex items-center justify-between text-[10px] font-black uppercase text-amber-300">
                <span>Quick Task Description Required</span>
                <span>Routes to Supervisor Triage</span>
              </div>
              <input
                type="text"
                required
                value={taskNote}
                onChange={(e) => setTaskNote(e.target.value)}
                placeholder="Describe task & area (e.g. 10-min pallet unload at East Dock)..."
                className="w-full bg-[var(--color-brand-card)] border border-amber-500/50 focus:border-amber-300 text-white px-2.5 py-1.5 rounded-sm text-xs outline-none font-sans"
              />
              {taskNote.trim().length > 0 && taskNote.trim().length < 4 && (
                <p className="text-[10px] text-red-400">
                  Please enter at least 4 characters describing the task.
                </p>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
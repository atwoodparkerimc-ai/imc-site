"use client";

import { getSiteDateStr } from "@/lib/time/siteTime";
import { useState, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { createClient } from "@/utils/supabase/client";
import { motion, AnimatePresence } from "framer-motion";

import {
  getEmployeeProfile,
  getActiveSiteBriefingId,
  getActiveDailyJhas,
  getEmployeeToolbox,
  completeSubcontractorSafetyBriefing,
  signSubcontractorCrewDailyJha,
  EmployeeToolboxItem,
  UserProfile,
  DailyJhaRecord,
} from "@/lib/db/operations";
import { getDailyBriefing, getBriefingById, SafetyBriefing } from "@/lib/data/safetyBriefings";
import { isNestleSpringville } from "@/lib/data/toolCatalog";
import { fetchSubcontractorTrainingLedger } from "@/lib/db/subcontractorTrainingOperations";
import DailyBriefingModal from "../safety/_components/DailyBriefingModal";
import DailyToolCheckModule from "../safety/_components/DailyToolCheckModule";
import SubcontractorHostTrainingPanel from "@/components/subcontractors/SubcontractorHostTrainingPanel";

type SubWorkflowStep = "MEETING" | "TOOL_CHECK" | "JHA" | "CHECKLIST";

interface LoggedSubmission {
  id: string;
  completed_at: string;
  attendee_names: string[];
}

export default function SubcontractorSafetyPage() {
  const [supabase] = useState(() => createClient());
  const [mounted, setMounted] = useState<boolean>(false);

  // Workflow Stepper State
  const [currentStep, setCurrentStep] = useState<SubWorkflowStep>("MEETING");
  const [isLoadingStatus, setIsLoadingStatus] = useState<boolean>(true);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [showConfirmation, setShowConfirmation] = useState<boolean>(false);
  const [lastCompletedSummary, setLastCompletedSummary] = useState<{
    workers: string[];
    jhaCount: number;
    toolCount: number;
  } | null>(null);
  const [terminalFeedback, setTerminalFeedback] = useState<{ message: string; isError: boolean } | null>(null);

  // Subcontractor Company Profile & Crew Roster (Step 1)
  const [companyProfile, setCompanyProfile] = useState<UserProfile | null>(null);
  const [attendeeInput, setAttendeeInput] = useState<string>("");
  const [attendees, setAttendees] = useState<string[]>([]);
  const [knownTrainedWorkers, setKnownTrainedWorkers] = useState<string[]>([]);
  const [todaySubmissions, setTodaySubmissions] = useState<LoggedSubmission[]>([]);

  // Step 1: Daily Briefing Modal
  const [dailyBriefing, setDailyBriefing] = useState<SafetyBriefing>(() => getDailyBriefing());
  const [showBriefingModal, setShowBriefingModal] = useState<boolean>(false);
  const [hasCompletedBriefing, setHasCompletedBriefing] = useState<boolean>(false);

  // Step 2: Group Tool Check
  const [companyToolbox, setCompanyToolbox] = useState<EmployeeToolboxItem[]>([]);
  const [inspectedToolsSummary, setInspectedToolsSummary] = useState<string[]>([]);
  const [verifiedTapeColor, setVerifiedTapeColor] = useState<string>("");
  const [hasCompletedToolCheck, setHasCompletedToolCheck] = useState<boolean>(false);

  // Step 3: JHA Selection (auto-signed with Step 1 crew names)
  const [activeJhas, setActiveJhas] = useState<DailyJhaRecord[]>([]);
  const [selectedJhaIds, setSelectedJhaIds] = useState<string[]>([]);
  const [inspectedJha, setInspectedJha] = useState<DailyJhaRecord | null>(null);

  // Step 4: Final Check-Off Attestations
  const [ppeDefectsChecked, setPpeDefectsChecked] = useState<boolean>(false);
  const [permitsVerifiedChecked, setPermitsVerifiedChecked] = useState<boolean>(false);
  const [fitForDutyChecked, setFitForDutyChecked] = useState<boolean>(false);

  const isSpringvilleSite = isNestleSpringville(companyProfile?.location);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (inspectedJha) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [inspectedJha]);

  const fetchTodaySubmissions = async (userId: string, loc?: string | null) => {
    const todayStr = getSiteDateStr(loc || undefined);
    const startOfDay = `${todayStr}T00:00:00.000Z`;

    const { data, error } = await supabase
      .from("briefing_completions")
      .select("id, completed_at, attendee_names")
      .eq("user_id", userId)
      .gte("completed_at", startOfDay)
      .order("completed_at", { ascending: false });

    if (!error && data) {
      setTodaySubmissions(data as LoggedSubmission[]);
    }
  };

  useEffect(() => {
    async function initSubcontractorSession() {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;

        const profile = await getEmployeeProfile(supabase, user.id);
        setCompanyProfile(profile);

        const safeLoc = profile?.location?.trim() || "Springville Shop";
        setDailyBriefing(getDailyBriefing(safeLoc));

        const [overrideId, jhaRecords, toolboxItems, ledger] = await Promise.all([
          getActiveSiteBriefingId(supabase, safeLoc),
          getActiveDailyJhas(supabase, safeLoc),
          getEmployeeToolbox(supabase, user.id),
          fetchSubcontractorTrainingLedger(supabase, { subcontractorProfileId: user.id }),
        ]);

        if (overrideId) {
          const siteBriefing = getBriefingById(overrideId);
          if (siteBriefing) setDailyBriefing(siteBriefing);
        }

        setActiveJhas(jhaRecords);
        setCompanyToolbox(toolboxItems);

        const trainedNames = Array.from(
          new Set(ledger.trainings.map((t) => t.worker_name.trim()).filter(Boolean))
        );
        setKnownTrainedWorkers(trainedNames);

        await fetchTodaySubmissions(user.id, safeLoc);
      } catch (err) {
        console.error("Subcontractor initialization failure:", err);
      } finally {
        setIsLoadingStatus(false);
      }
    }

    initSubcontractorSession();
  }, [supabase]);

  const refreshCompanyToolbox = async () => {
    if (companyProfile?.id) {
      const updated = await getEmployeeToolbox(supabase, companyProfile.id);
      setCompanyToolbox(updated);
    }
  };

  const companyDisplayName =
    companyProfile?.nickname || companyProfile?.first_name || "Subcontractor";

  const groupToolInspectorLabel = useMemo(() => {
    if (attendees.length === 0) return `${companyDisplayName} (Crew)`;
    return `${companyDisplayName} Crew: ${attendees.join(", ")}`;
  }, [companyDisplayName, attendees]);

  // Step 1 Handlers
  const handleBriefingComplete = () => {
    setShowBriefingModal(false);
    setHasCompletedBriefing(true);
    setTerminalFeedback(null);
  };

  const handleAddAttendee = (nameOverride?: string) => {
    const trimmed = (nameOverride ?? attendeeInput).trim();
    if (!trimmed) return;
    if (!attendees.some((a) => a.toLowerCase() === trimmed.toLowerCase())) {
      setAttendees((prev) => [...prev, trimmed]);
    }
    if (!nameOverride) setAttendeeInput("");
    setTerminalFeedback(null);
  };

  const handleLoadRoster = (names: string[]) => {
    const merged = [...attendees];
    names.forEach((n) => {
      const clean = n.trim();
      if (clean && !merged.some((m) => m.toLowerCase() === clean.toLowerCase())) {
        merged.push(clean);
      }
    });
    setAttendees(merged);
    setTerminalFeedback(null);
  };

  const handleRemoveAttendee = (indexToRemove: number) => {
    setAttendees((prev) => prev.filter((_, idx) => idx !== indexToRemove));
  };

  const handleKeyDownAttendee = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleAddAttendee();
    }
  };

  const handleConfirmStep1Meeting = () => {
    if (!hasCompletedBriefing) {
      setTerminalFeedback({
        message: "Please review and complete the mandatory daily briefing first.",
        isError: true,
      });
      return;
    }
    if (attendees.length === 0) {
      setTerminalFeedback({
        message: "Add at least one crew worker name to the roster before continuing.",
        isError: true,
      });
      return;
    }
    setTerminalFeedback(null);
    setCurrentStep("TOOL_CHECK");
  };

  // Step 2 Handlers (Group Tool Check)
  const handleGroupToolCheckCompleted = (toolNames: string[], tapeColor: string) => {
    setInspectedToolsSummary(toolNames);
    setVerifiedTapeColor(tapeColor);
    setHasCompletedToolCheck(true);
    setTerminalFeedback(null);
    setCurrentStep("JHA");
  };

  // Step 3 Handlers (JHA Selection)
  const toggleJhaSelection = (id: string) => {
    setSelectedJhaIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectAllJhas = () => {
    if (selectedJhaIds.length === activeJhas.length) {
      setSelectedJhaIds([]);
    } else {
      setSelectedJhaIds(activeJhas.map((j) => j.id));
    }
  };

  const handleConfirmJhaStep = () => {
    if (isSpringvilleSite && activeJhas.length > 0 && selectedJhaIds.length === 0) {
      setTerminalFeedback({
        message: "Select at least one active JHA your subcontractor crew is working under today.",
        isError: true,
      });
      return;
    }
    setTerminalFeedback(null);
    setCurrentStep("CHECKLIST");
  };

  // Step 4 Handler (Unified Submission: Meeting Roster + JHA Crew Sign-Offs + Attestations)
  const handleFinalSubmit = async () => {
    if (!ppeDefectsChecked || !permitsVerifiedChecked || !fitForDutyChecked) {
      setTerminalFeedback({
        message: "Please check all final safety attestations before submitting.",
        isError: true,
      });
      return;
    }

    if (attendees.length === 0) {
      setTerminalFeedback({
        message: "Crew roster is empty. Return to Step 1 to enter worker names.",
        isError: true,
      });
      return;
    }

    setIsSubmitting(true);
    setTerminalFeedback(null);

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setTerminalFeedback({ message: "Session expired. Re-login required.", isError: true });
        setIsSubmitting(false);
        return;
      }

      const siteLoc = companyProfile?.location?.trim() || "Springville Shop";

      // 1. Apply EVERY crew worker from Step 1 onto EVERY selected JHA in Step 3
      if (selectedJhaIds.length > 0) {
        const jhaResults = await Promise.all(
          selectedJhaIds.map((jhaId) =>
            signSubcontractorCrewDailyJha(
              supabase,
              jhaId,
              user.id,
              companyDisplayName,
              attendees,
              siteLoc
            )
          )
        );
        const failedJha = jhaResults.find((r) => !r.success);
        if (failedJha) {
          setTerminalFeedback({
            message: `JHA Sign-Off Error: ${failedJha.error}`,
            isError: true,
          });
          setIsSubmitting(false);
          return;
        }
      }

      // 2. Record Daily Safety Briefing with full attendee roster
      const result = await completeSubcontractorSafetyBriefing(supabase, user.id, {
        briefingId: dailyBriefing?.id || "briefing-001",
        briefingTitle: dailyBriefing?.title || "Daily Safety Briefing",
        companyName: companyDisplayName,
        location: siteLoc,
        attendeeNames: attendees,
      });

      if (!result.success) {
        setTerminalFeedback({ message: `Database Exception: ${result.error}`, isError: true });
        setIsSubmitting(false);
        return;
      }

      await fetchTodaySubmissions(user.id, siteLoc);

      setLastCompletedSummary({
        workers: [...attendees],
        jhaCount: selectedJhaIds.length,
        toolCount: inspectedToolsSummary.length,
      });
      setShowConfirmation(true);
      setTerminalFeedback({
        message: `Verified: ${attendees.length} worker(s) signed onto meeting & ${selectedJhaIds.length} JHA(s).`,
        isError: false,
      });

      // Reset pipeline for next shift / crew group if needed today
      setAttendees([]);
      setSelectedJhaIds([]);
      setInspectedToolsSummary([]);
      setHasCompletedToolCheck(false);
      setPpeDefectsChecked(false);
      setPermitsVerifiedChecked(false);
      setFitForDutyChecked(false);
      setCurrentStep("MEETING");
    } catch (err: any) {
      setTerminalFeedback({ message: `Signature failure: ${err?.message}`, isError: true });
    } finally {
      setIsSubmitting(false);
    }
  };

  const stepsList: { key: SubWorkflowStep; label: string; number: number }[] = [
    { key: "MEETING", label: "1. Meeting & Roster", number: 1 },
    { key: "TOOL_CHECK", label: "2. Group Tool Check", number: 2 },
    { key: "JHA", label: "3. Select JHAs", number: 3 },
    { key: "CHECKLIST", label: "4. Final Checkoff", number: 4 },
  ];

  const currentStepIndex = stepsList.findIndex((s) => s.key === currentStep);
  const allFinalChecksComplete =
    ppeDefectsChecked && permitsVerifiedChecked && fitForDutyChecked;

  return (
    <div className="w-full relative flex-1 flex flex-col justify-start py-4 sm:py-8 pb-12 sm:pb-16 font-mono text-slate-100 select-none">
      {/* 60-SECOND MANDATORY BRIEFING MODAL */}
      <DailyBriefingModal
        briefing={dailyBriefing}
        isOpen={showBriefingModal}
        onComplete={handleBriefingComplete}
      />

      {/* Grid Background */}
      <div className="absolute inset-0 pointer-events-none opacity-5 bg-[linear-gradient(to_right,var(--color-brand-border)_1px,transparent_1px),linear-gradient(to_bottom,var(--color-brand-border)_1px,transparent_1px)] bg-[size:32px_32px] z-0" />

      <div className="flex-1 p-3.5 sm:p-6 max-w-6xl mx-auto w-full relative z-10 space-y-5">
        {/* HEADER & 4-STEP PIPELINE STEPPER */}
        <motion.header
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="border border-[var(--color-brand-border)] p-4 sm:p-6 rounded-sm relative overflow-hidden shadow-lg bg-[var(--color-brand-card)] space-y-4"
        >
          <div className="absolute top-0 left-0 w-full h-[2px] bg-[var(--color-brand-blue,#0088ff)]" />
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 animate-pulse bg-[var(--color-brand-blue,#0088ff)]" />
                <span className="text-[10px] font-black uppercase text-[var(--color-brand-blue,#0088ff)] tracking-widest">
                  Third-Party Partner Morning Safety Pipeline
                </span>
              </div>
              <h1 className="text-xl sm:text-2xl font-black text-slate-100 uppercase tracking-tight mt-1">
                {companyDisplayName}
              </h1>
              <p className="text-slate-400 text-[10px] sm:text-xs font-bold uppercase tracking-wider mt-0.5">
                Site: <span className="text-white font-bold">{companyProfile?.location || "Springville Shop"}</span> • Unified Crew Meeting, Tool Check &amp; JHA Sign-Off
              </p>
            </div>

            <div>
              {isLoadingStatus ? (
                <div className="px-3 py-1 bg-[var(--color-brand-bg)] border border-[var(--color-brand-border)] text-xs text-slate-400 font-bold uppercase rounded-sm animate-pulse">
                  Verifying...
                </div>
              ) : todaySubmissions.length > 0 ? (
                <div className="px-3 py-1 bg-[var(--color-brand-green,#00ff9d)]/10 border border-[var(--color-brand-green,#00ff9d)]/50 text-[var(--color-brand-green,#00ff9d)] text-xs font-black uppercase rounded-sm">
                  [{todaySubmissions.length} SHIFT ROSTER{todaySubmissions.length > 1 ? "S" : ""} LOGGED TODAY]
                </div>
              ) : (
                <div className="px-3 py-1 bg-[#eab308]/10 border border-[#eab308]/40 text-[#eab308] text-xs font-black uppercase rounded-sm">
                  [MORNING SIGN-OFF PENDING]
                </div>
              )}
            </div>
          </div>

          {/* 4-Step Pipeline Stepper */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 border-t border-[var(--color-brand-border)]">
            {stepsList.map((step, idx) => {
              const isPast = idx < currentStepIndex;
              const isCurrent = idx === currentStepIndex;

              return (
                <div
                  key={step.key}
                  className={`p-2.5 border rounded-sm flex items-center gap-2 transition-all ${
                    isCurrent
                      ? "border-[var(--color-brand-blue,#0088ff)] bg-[var(--color-brand-blue,#0088ff)]/10 text-white"
                      : isPast
                      ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-300"
                      : "border-[var(--color-brand-border)] bg-[var(--color-brand-bg)] text-slate-500 opacity-60"
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-xs text-[10px] font-black flex items-center justify-center shrink-0 ${
                      isPast
                        ? "bg-emerald-400 text-black"
                        : isCurrent
                        ? "bg-[var(--color-brand-blue,#0088ff)] text-white"
                        : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {isPast ? "✓" : step.number}
                  </span>
                  <span className="text-[10px] font-bold uppercase tracking-wider truncate">
                    {step.label}
                  </span>
                </div>
              );
            })}
          </div>
        </motion.header>

        {/* FEEDBACK BANNER */}
        {terminalFeedback && (
          <div
            className={`p-3 text-xs font-bold uppercase tracking-wider border rounded-sm ${
              terminalFeedback.isError
                ? "bg-red-500/10 border-red-500/40 text-red-400"
                : "bg-emerald-500/10 border-emerald-500/50 text-emerald-400"
            }`}
          >
            [{terminalFeedback.isError ? "ACTION_REQUIRED" : "CONFIRMED"}] {terminalFeedback.message}
          </div>
        )}

        {/* =========================================================================
            STEP 1: DAILY SAFETY MEETING & CREW ROSTER ENTRY
        ========================================================================= */}
        {currentStep === "MEETING" && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="border p-5 sm:p-6 rounded-sm bg-[var(--color-brand-card)] border-[var(--color-brand-border)] space-y-5 shadow-xl"
          >
            <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2 border-b border-[var(--color-brand-border)] pb-3">
              <div>
                <span className="text-[10px] font-bold uppercase text-[var(--color-brand-blue,#0088ff)] tracking-wider">
                  Step 1 of 4 • Daily Briefing &amp; Active Shift Crew
                </span>
                <h2 className="text-sm sm:text-base font-black uppercase text-white mt-0.5">
                  Review Safety Briefing &amp; Enter Working Crew Names
                </h2>
              </div>
              <span className="text-xs font-bold text-slate-400 uppercase">
                {dailyBriefing.category}
              </span>
            </div>

            {/* Briefing Summary Card */}
            <div className="p-4 border rounded-sm bg-[var(--color-brand-bg)] border-[var(--color-brand-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-black uppercase text-amber-300">
                    Today&apos;s Topic:
                  </span>
                  {hasCompletedBriefing && (
                    <span className="px-2 py-0.5 text-[9px] font-black uppercase bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 rounded-xs">
                      ✓ Briefing Reviewed
                    </span>
                  )}
                </div>
                <h3 className="text-sm sm:text-base font-black uppercase text-white">
                  {dailyBriefing.title}
                </h3>
                <p className="text-xs text-slate-300 font-sans leading-relaxed">
                  {dailyBriefing.intro}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setShowBriefingModal(true)}
                className={`shrink-0 min-h-[44px] px-5 text-xs font-black uppercase rounded-sm border cursor-pointer transition-all ${
                  hasCompletedBriefing
                    ? "bg-emerald-500/15 border-emerald-500/50 text-emerald-300 hover:bg-emerald-500 hover:text-black"
                    : "bg-[#eab308]/15 border-[#eab308]/60 text-[#eab308] hover:bg-[#eab308] hover:text-black"
                }`}
              >
                {hasCompletedBriefing ? "✓ Re-Read Briefing ↗" : "📖 Review Mandatory Briefing ↗"}
              </button>
            </div>

            {/* Crew Roster Input */}
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <label className="text-xs font-black uppercase text-white">
                  Active Subcontractor Workers On Site Today ({attendees.length})
                </label>
                <span className="text-[10px] text-[#38bdf8] font-bold uppercase">
                  Auto-applies to Tool Check &amp; Selected JHAs
                </span>
              </div>

              {/* 1-Tap Quick-Add from Host-Trained Roster or Today's Previous Roster */}
              {(knownTrainedWorkers.length > 0 || todaySubmissions.length > 0) && (
                <div className="p-3 rounded-sm bg-[var(--color-brand-bg)] border border-slate-800 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase text-slate-400">
                      Quick-Add Crew (Tap to include on today&apos;s shift):
                    </span>
                    {todaySubmissions.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleLoadRoster(todaySubmissions[0].attendee_names || [])}
                        className="text-[10px] font-black uppercase text-[#38bdf8] hover:text-white underline cursor-pointer"
                      >
                        ↻ Re-Load Last Shift Roster ({(todaySubmissions[0].attendee_names || []).length})
                      </button>
                    )}
                  </div>
                  {knownTrainedWorkers.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {knownTrainedWorkers.map((worker) => {
                        const alreadyAdded = attendees.some(
                          (a) => a.toLowerCase() === worker.toLowerCase()
                        );
                        return (
                          <button
                            key={worker}
                            type="button"
                            disabled={alreadyAdded}
                            onClick={() => handleAddAttendee(worker)}
                            className={`px-2.5 py-1 text-[10px] font-bold uppercase rounded-xs border transition-colors cursor-pointer ${
                              alreadyAdded
                                ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300 opacity-70 cursor-default"
                                : "bg-[#131720] border-slate-700 hover:border-[#38bdf8] text-slate-200"
                            }`}
                          >
                            {alreadyAdded ? `✓ ${worker}` : `+ ${worker}`}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={attendeeInput}
                  onChange={(e) => setAttendeeInput(e.target.value)}
                  onKeyDown={handleKeyDownAttendee}
                  placeholder="Type worker full name (e.g., Carlos Mendez)..."
                  className="flex-1 min-h-[42px] px-3 bg-[var(--color-brand-bg)] border border-[var(--color-brand-border)] focus:border-[var(--color-brand-blue,#0088ff)] text-slate-100 text-xs font-bold uppercase rounded-sm outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleAddAttendee()}
                  className="min-h-[42px] px-5 text-xs font-black uppercase tracking-wider bg-[var(--color-brand-blue,#0088ff)] hover:bg-white hover:text-black text-white rounded-sm transition-all cursor-pointer"
                >
                  + Add Worker
                </button>
              </div>

              {/* Active Shift Crew Pill Box */}
              <div className="p-3 border rounded-sm bg-[var(--color-brand-bg)] border-[var(--color-brand-border)] min-h-[58px] flex flex-wrap gap-2 items-center">
                {attendees.length === 0 ? (
                  <span className="text-[11px] text-slate-500 uppercase font-bold">
                    [ No crew members added yet. Add every worker signing today&apos;s meeting &amp; JHA ]
                  </span>
                ) : (
                  attendees.map((worker, idx) => (
                    <span
                      key={idx}
                      className="px-2.5 py-1 text-xs font-bold uppercase rounded-sm bg-[var(--color-brand-card)] border border-[var(--color-brand-blue,#0088ff)]/50 text-white flex items-center gap-2"
                    >
                      <span>{worker}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveAttendee(idx)}
                        className="text-slate-400 hover:text-[var(--color-brand-red,#ff3b5c)] font-black text-xs cursor-pointer"
                      >
                        ✕
                      </button>
                    </span>
                  ))
                )}
              </div>
            </div>

            <div className="flex justify-end pt-3 border-t border-[var(--color-brand-border)]">
              <button
                type="button"
                onClick={handleConfirmStep1Meeting}
                className="w-full sm:w-auto min-h-[44px] px-8 bg-[var(--color-brand-blue,#0088ff)] text-white hover:bg-white hover:text-black text-xs font-black uppercase rounded-sm cursor-pointer transition-all shadow-md active:scale-[0.98]"
              >
                Confirm Roster ({attendees.length}) &amp; Group Tool Check ➔
              </button>
            </div>
          </motion.div>
        )}

        {/* =========================================================================
            STEP 2: SUBCONTRACTOR GROUP TOOL CHECK
        ========================================================================= */}
        {currentStep === "TOOL_CHECK" && (
          <div className="space-y-3">
            <div className="p-3.5 rounded-sm bg-[#131720] border border-[#38bdf8]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div>
                <span className="text-[10px] font-black uppercase text-[#38bdf8] block">
                  Step 2 of 4 • Subcontractor Group Tool Inspection
                </span>
                <span className="text-slate-200 font-bold">
                  Inspecting group tools on behalf of:{" "}
                  <strong className="text-amber-300">{attendees.join(", ")}</strong>
                </span>
              </div>
              <span className="text-[10px] font-black uppercase px-2 py-1 rounded-xs bg-[#0F1115] border border-slate-700 text-slate-300">
                {companyDisplayName} Group Check
              </span>
            </div>

            <DailyToolCheckModule
              supabase={supabase}
              userId={companyProfile?.id || ""}
              employeeName={groupToolInspectorLabel}
              userLocation={companyProfile?.location || "Springville Shop"}
              toolbox={companyToolbox}
              onToolboxUpdated={refreshCompanyToolbox}
              onComplete={handleGroupToolCheckCompleted}
              onBack={() => setCurrentStep("MEETING")}
            />
          </div>
        )}

        {/* =========================================================================
            STEP 3: MULTI-JHA SELECTION (AUTO-APPLIES STEP 1 CREW NAMES)
        ========================================================================= */}
        {currentStep === "JHA" && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="border p-5 sm:p-6 rounded-sm bg-[var(--color-brand-card)] border-[var(--color-brand-border)] space-y-4 shadow-xl"
          >
            <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2 border-b border-[var(--color-brand-border)] pb-3">
              <div>
                <span className="text-[10px] font-bold uppercase text-[var(--color-brand-blue,#0088ff)] tracking-wider">
                  Step 3 of 4 • Pre-Task JHA Crew Sign-Off
                </span>
                <h2 className="text-sm sm:text-base font-black uppercase text-white mt-0.5">
                  Select JHAs for Your Crew ({attendees.length} Worker{attendees.length === 1 ? "" : "s"})
                </h2>
              </div>

              {activeJhas.length > 0 && (
                <button
                  type="button"
                  onClick={handleSelectAllJhas}
                  className="self-start sm:self-auto text-[11px] font-bold uppercase text-[var(--color-brand-blue,#0088ff)] hover:text-white cursor-pointer underline"
                >
                  {selectedJhaIds.length === activeJhas.length ? "Deselect All" : "Select All Active Jobs"}
                </button>
              )}
            </div>

            {/* Crew Auto-Apply Preview Banner */}
            <div className="p-3.5 rounded-sm bg-emerald-500/10 border border-emerald-500/40 space-y-1.5">
              <span className="text-[10px] font-black uppercase text-emerald-300 block">
                ✓ Automatic Roster Sync — These {attendees.length} Worker(s) Will Be Signed Onto Every Selected JHA:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {attendees.map((w, i) => (
                  <span
                    key={i}
                    className="px-2 py-0.5 text-[10px] font-black uppercase rounded-xs bg-[#0F1115] border border-emerald-500/40 text-white"
                  >
                    {w} ({companyDisplayName})
                  </span>
                ))}
              </div>
            </div>

            {activeJhas.length === 0 ? (
              <div className="p-8 border border-dashed border-[var(--color-brand-border)] text-center text-slate-500 uppercase text-xs font-bold rounded-sm space-y-2">
                <p>[ No active JHAs currently published for {companyProfile?.location || "this site"} ]</p>
                <p className="text-[10px] text-slate-400 font-normal">
                  You may proceed directly to the final checkoff step.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {activeJhas.map((jha) => {
                  const isChecked = selectedJhaIds.includes(jha.id);

                  return (
                    <div
                      key={jha.id}
                      onClick={() => toggleJhaSelection(jha.id)}
                      className={`p-4 border rounded-sm cursor-pointer transition-all flex flex-col justify-between space-y-3 ${
                        isChecked
                          ? "bg-[var(--color-brand-blue,#0088ff)]/10 border-[var(--color-brand-blue,#0088ff)]"
                          : "bg-[var(--color-brand-bg)] border-[var(--color-brand-border)] hover:border-slate-500"
                      }`}
                    >
                      <div>
                        <div className="flex justify-between items-start gap-2 mb-1.5">
                          <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-sm bg-[var(--color-brand-card)] border border-[var(--color-brand-border)] text-[var(--color-brand-blue,#0088ff)]">
                            {jha.location}
                          </span>
                          <div
                            className={`w-5 h-5 rounded-xs border-2 flex items-center justify-center transition-all ${
                              isChecked
                                ? "bg-[var(--color-brand-blue,#0088ff)] border-[var(--color-brand-blue,#0088ff)] text-white"
                                : "border-slate-500 bg-transparent"
                            }`}
                          >
                            {isChecked && <span className="text-xs font-black">✓</span>}
                          </div>
                        </div>

                        <h3 className="text-sm font-black uppercase text-white leading-snug">
                          {jha.title}
                        </h3>
                        <p className="text-[11px] text-slate-400 mt-1">
                          Lead / Supervisor: <strong className="text-slate-200">{jha.supervisor}</strong>
                        </p>
                      </div>

                      <div className="pt-2 border-t border-[var(--color-brand-border)]/60 flex justify-between items-center text-[10px]">
                        <span className="text-slate-400">
                          {jha.steps.length} Steps Sequence
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setInspectedJha(jha);
                          }}
                          className="text-[var(--color-brand-blue,#0088ff)] font-bold uppercase hover:underline cursor-pointer"
                        >
                          Inspect Controls ↗
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex flex-col sm:flex-row justify-between items-center gap-3 pt-3 border-t border-[var(--color-brand-border)]">
              <span className="text-xs text-slate-400 font-bold">
                {selectedJhaIds.length} JHA{selectedJhaIds.length === 1 ? "" : "s"} Selected • {attendees.length} Crew Member{attendees.length === 1 ? "" : "s"} Ready
              </span>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setCurrentStep("TOOL_CHECK")}
                  className="w-1/2 sm:w-auto min-h-[44px] px-5 border border-[var(--color-brand-border)] text-slate-400 hover:text-white rounded-sm font-bold uppercase text-xs cursor-pointer"
                >
                  ← Back
                </button>
                <button
                  type="button"
                  onClick={handleConfirmJhaStep}
                  className="w-1/2 sm:w-auto min-h-[44px] px-8 bg-[var(--color-brand-blue,#0088ff)] text-white hover:bg-white hover:text-black text-xs font-black uppercase rounded-sm cursor-pointer transition-all shadow-md active:scale-[0.98]"
                >
                  Confirm JHAs &amp; Final Checkoff ➔
                </button>
              </div>
            </div>
          </motion.div>
        )}

        {/* =========================================================================
            STEP 4: FINAL CHECKOFF & UNIFIED SUBMISSION
        ========================================================================= */}
        {currentStep === "CHECKLIST" && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="border p-5 sm:p-8 rounded-sm bg-[var(--color-brand-card)] border-[var(--color-brand-border)] space-y-5 shadow-xl"
          >
            <div className="flex justify-between items-center border-b border-[var(--color-brand-border)] pb-3">
              <div>
                <span className="text-[10px] font-bold uppercase text-emerald-400 tracking-wider">
                  Step 4 of 4 • Final Shift Crew Attestation
                </span>
                <h2 className="text-sm sm:text-base font-black uppercase text-white mt-0.5">
                  Confirm Daily Verifications &amp; Sign All Selected JHAs
                </h2>
              </div>
              <span className="text-xs font-bold text-[#38bdf8] uppercase">
                {attendees.length} Worker{attendees.length === 1 ? "" : "s"}
              </span>
            </div>

            <div className="space-y-3">
              {/* Completed Step 1 */}
              <div className="w-full min-h-[48px] p-3.5 border rounded-sm flex items-center gap-3.5 bg-emerald-500/10 border-emerald-500 text-emerald-300">
                <div className="w-5 h-5 flex-shrink-0 border-2 bg-emerald-500 border-emerald-500 rounded-xs flex items-center justify-center text-black font-black text-xs">
                  ✓
                </div>
                <span className="text-xs sm:text-sm font-black uppercase tracking-wide">
                  1. Daily safety briefing reviewed with {attendees.join(", ")}.
                </span>
              </div>

              {/* Completed Step 2 */}
              <div className="w-full min-h-[48px] p-3.5 border rounded-sm flex items-center gap-3.5 bg-emerald-500/10 border-emerald-500 text-emerald-300">
                <div className="w-5 h-5 flex-shrink-0 border-2 bg-emerald-500 border-emerald-500 rounded-xs flex items-center justify-center text-black font-black text-xs">
                  ✓
                </div>
                <span className="text-xs sm:text-sm font-black uppercase tracking-wide">
                  2. Group tool check completed ({inspectedToolsSummary.length} tool{inspectedToolsSummary.length === 1 ? "" : "s"} verified{verifiedTapeColor ? ` • ${verifiedTapeColor} Tape` : ""}).
                </span>
              </div>

              {/* Completed Step 3 */}
              <div className="w-full min-h-[48px] p-3.5 border rounded-sm flex items-center gap-3.5 bg-emerald-500/10 border-emerald-500 text-emerald-300">
                <div className="w-5 h-5 flex-shrink-0 border-2 bg-emerald-500 border-emerald-500 rounded-xs flex items-center justify-center text-black font-black text-xs">
                  ✓
                </div>
                <span className="text-xs sm:text-sm font-black uppercase tracking-wide">
                  3. {selectedJhaIds.length} JHA{selectedJhaIds.length === 1 ? "" : "s"} selected — all {attendees.length} crew names will be signed onto each JHA.
                </span>
              </div>

              {/* Interactive Check 4 */}
              <button
                type="button"
                onClick={() => setPpeDefectsChecked((prev) => !prev)}
                className={`w-full min-h-[48px] p-3.5 border rounded-sm flex items-center gap-3.5 text-left transition-all cursor-pointer ${
                  ppeDefectsChecked
                    ? "bg-emerald-500/10 border-emerald-500 text-emerald-300"
                    : "bg-[var(--color-brand-bg)] border-[var(--color-brand-border)] hover:border-slate-400 text-white"
                }`}
              >
                <div
                  className={`w-5 h-5 flex-shrink-0 border-2 rounded-xs flex items-center justify-center ${
                    ppeDefectsChecked
                      ? "bg-emerald-500 border-emerald-500 text-black font-black text-xs"
                      : "border-[var(--color-brand-blue,#0088ff)] bg-transparent"
                  }`}
                >
                  {ppeDefectsChecked && "✓"}
                </div>
                <span className="text-xs sm:text-sm font-black uppercase tracking-wide">
                  4. Subcontractor crew has inspected all PPE for defects.
                </span>
              </button>

              {/* Interactive Check 5 */}
              <button
                type="button"
                onClick={() => setPermitsVerifiedChecked((prev) => !prev)}
                className={`w-full min-h-[48px] p-3.5 border rounded-sm flex items-center gap-3.5 text-left transition-all cursor-pointer ${
                  permitsVerifiedChecked
                    ? "bg-emerald-500/10 border-emerald-500 text-emerald-300"
                    : "bg-[var(--color-brand-bg)] border-[var(--color-brand-border)] hover:border-slate-400 text-white"
                }`}
              >
                <div
                  className={`w-5 h-5 flex-shrink-0 border-2 rounded-xs flex items-center justify-center ${
                    permitsVerifiedChecked
                      ? "bg-emerald-500 border-emerald-500 text-black font-black text-xs"
                      : "border-[var(--color-brand-blue,#0088ff)] bg-transparent"
                  }`}
                >
                  {permitsVerifiedChecked && "✓"}
                </div>
                <span className="text-xs sm:text-sm font-black uppercase tracking-wide">
                  5. Site permits, JHA controls, and work authorizations are verified.
                </span>
              </button>

              {/* Interactive Check 6 */}
              <button
                type="button"
                onClick={() => setFitForDutyChecked((prev) => !prev)}
                className={`w-full min-h-[48px] p-3.5 border rounded-sm flex items-center gap-3.5 text-left transition-all cursor-pointer ${
                  fitForDutyChecked
                    ? "bg-emerald-500/10 border-emerald-500 text-emerald-300"
                    : "bg-[var(--color-brand-bg)] border-[var(--color-brand-border)] hover:border-slate-400 text-white"
                }`}
              >
                <div
                  className={`w-5 h-5 flex-shrink-0 border-2 rounded-xs flex items-center justify-center ${
                    fitForDutyChecked
                      ? "bg-emerald-500 border-emerald-500 text-black font-black text-xs"
                      : "border-[var(--color-brand-blue,#0088ff)] bg-transparent"
                  }`}
                >
                  {fitForDutyChecked && "✓"}
                </div>
                <span className="text-xs sm:text-sm font-black uppercase tracking-wide">
                  6. All listed subcontractor workers are fit for duty.
                </span>
              </button>
            </div>

            <div className="flex flex-col sm:flex-row justify-between items-center gap-3 pt-4 border-t border-[var(--color-brand-border)]">
              <button
                type="button"
                onClick={() => setCurrentStep("JHA")}
                className="w-full sm:w-auto min-h-[46px] px-5 border border-[var(--color-brand-border)] text-slate-400 hover:text-white rounded-sm font-bold uppercase text-xs cursor-pointer"
              >
                ← Back To JHAs
              </button>

              <button
                type="button"
                onClick={handleFinalSubmit}
                disabled={!allFinalChecksComplete || isSubmitting}
                className="w-full sm:w-auto min-h-[48px] px-8 text-xs font-black uppercase tracking-widest rounded-sm border bg-[var(--color-brand-blue,#0088ff)] border-[var(--color-brand-blue,#0088ff)] text-white hover:bg-white hover:text-black disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-all shadow-md active:scale-[0.99]"
              >
                {isSubmitting
                  ? "Recording Meeting & JHA Sign-Offs..."
                  : `Submit Crew Meeting & Sign ${selectedJhaIds.length} JHA(s) ↗`}
              </button>
            </div>
          </motion.div>
        )}

        {/* TODAY'S LOGGED SHIFT ROSTERS */}
        {todaySubmissions.length > 0 && (
          <section className="border border-slate-800 bg-[#131720] p-4 sm:p-5 rounded-sm space-y-3">
            <h3 className="text-xs font-black uppercase text-emerald-400">
              ✓ Today&apos;s Verified Shift Submissions ({todaySubmissions.length})
            </h3>
            <div className="space-y-2">
              {todaySubmissions.map((sub) => (
                <div
                  key={sub.id}
                  className="p-3 rounded-sm bg-[#0F1115] border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="flex flex-wrap gap-1.5">
                    {(sub.attendee_names || []).map((name, idx) => (
                      <span
                        key={idx}
                        className="px-2 py-0.5 text-[10px] font-bold uppercase rounded-xs bg-[#131720] border border-slate-700 text-slate-200"
                      >
                        {name}
                      </span>
                    ))}
                  </div>
                  <span className="text-[10px] text-slate-400 shrink-0">
                    Logged {new Date(sub.completed_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* HOST CONTRACTOR TRAINING & REVIEW STATUS ON SUBCONTRACTOR PROFILE */}
        {companyProfile?.id && (
          <SubcontractorHostTrainingPanel
            supabase={supabase}
            mode="SUBCONTRACTOR"
            locationFilter={companyProfile.location || "Springville Shop"}
            subcontractorProfileId={companyProfile.id}
            currentUserId={companyProfile.id}
            currentUserName={companyDisplayName}
          />
        )}
      </div>

      {/* JHA CONTROLS INSPECTION MODAL */}
      {mounted &&
        inspectedJha &&
        createPortal(
          <div className="fixed inset-0 z-[70] bg-black/85 backdrop-blur-xs flex items-center justify-center p-4 font-mono">
            <div className="bg-[var(--color-brand-card)] border border-[var(--color-brand-border)] rounded-sm max-w-2xl w-full max-h-[85vh] flex flex-col shadow-2xl">
              <div className="p-4 sm:p-5 border-b border-[var(--color-brand-border)] flex justify-between items-start gap-3">
                <div>
                  <span className="text-[10px] font-black uppercase text-[var(--color-brand-blue,#0088ff)]">
                    {inspectedJha.location} • JHA Hazard Control Sequence
                  </span>
                  <h3 className="text-base sm:text-lg font-black uppercase text-white mt-0.5">
                    {inspectedJha.title}
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Supervisor: <strong className="text-slate-200">{inspectedJha.supervisor}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectedJha(null)}
                  className="px-3 py-1.5 border border-slate-700 hover:border-white text-xs font-black text-slate-300 hover:text-white rounded-sm cursor-pointer"
                >
                  ✕ Close
                </button>
              </div>

              <div className="p-4 sm:p-5 overflow-y-auto space-y-3 text-xs">
                {inspectedJha.steps.map((step: any, index: number) => {
                  const taskText = step.task || step.step || "Task Sequence";
                  const hazardText = step.hazard || step.hazards || "";
                  const controlText = step.control || step.controls || "";

                  return (
                    <div
                      key={index}
                      className="p-3.5 rounded-sm bg-[var(--color-brand-bg)] border border-[var(--color-brand-border)] space-y-1.5"
                    >
                      <div className="font-black uppercase text-white">
                        Step {index + 1}: {taskText}
                      </div>
                      {hazardText && (
                        <div className="text-amber-300 font-sans">
                          <strong className="font-mono uppercase text-[10px]">Hazards:</strong> {hazardText}
                        </div>
                      )}
                      {controlText && (
                        <div className="text-emerald-300 font-sans">
                          <strong className="font-mono uppercase text-[10px]">Controls:</strong> {controlText}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="p-4 border-t border-[var(--color-brand-border)] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (!selectedJhaIds.includes(inspectedJha.id)) {
                      setSelectedJhaIds((prev) => [...prev, inspectedJha.id]);
                    }
                    setInspectedJha(null);
                  }}
                  className="px-5 py-2.5 bg-[var(--color-brand-blue,#0088ff)] hover:bg-white text-white hover:text-black font-black uppercase text-xs rounded-sm cursor-pointer"
                >
                  ✓ Select This JHA &amp; Close
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* CONFIRMATION MODAL */}
      <AnimatePresence>
        {showConfirmation && lastCompletedSummary && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90 backdrop-blur-md p-4"
          >
            <div className="text-center flex flex-col items-center p-6 sm:p-8 border rounded-sm shadow-2xl max-w-md w-full bg-[var(--color-brand-card)] border-[var(--color-brand-green,#00ff9d)]">
              <div className="w-16 h-16 rounded-full border-2 flex items-center justify-center mb-4 bg-[var(--color-brand-green,#00ff9d)]/15 border-[var(--color-brand-green,#00ff9d)] text-[var(--color-brand-green,#00ff9d)] text-2xl font-black">
                ✓
              </div>
              <h2 className="text-lg font-black uppercase text-white font-mono">
                Crew Meeting &amp; JHAs Signed
              </h2>
              <p className="text-slate-300 mt-2 text-xs font-sans leading-relaxed">
                Recorded morning meeting, group tool check ({lastCompletedSummary.toolCount} tools), and signed{" "}
                <strong className="text-white">{lastCompletedSummary.jhaCount} JHA(s)</strong> for all{" "}
                <strong className="text-emerald-300">{lastCompletedSummary.workers.length} worker(s)</strong>:{" "}
                {lastCompletedSummary.workers.join(", ")}.
              </p>
              <button
                type="button"
                onClick={() => setShowConfirmation(false)}
                className="mt-6 w-full py-2.5 text-xs font-bold uppercase tracking-wider bg-[var(--color-brand-green,#00ff9d)] text-black rounded-sm cursor-pointer hover:bg-white"
              >
                Dismiss &amp; Continue
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

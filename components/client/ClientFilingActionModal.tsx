// components/client/ClientFilingActionModal.tsx
"use client";

import { useState, useEffect } from "react";
import { SupabaseClient } from "@supabase/supabase-js";
import {
  ClientNormalizedDocument,
  ClientDocumentFiling,
  upsertClientDocumentFiling,
  logClientActivity,
} from "@/lib/db/clientOperations";

export type FilingModalMode = "QUICK_FILE" | "EDIT_OR_UNFILE";

interface ClientFilingActionModalProps {
  doc: ClientNormalizedDocument | null;
  mode: FilingModalMode;
  supabase: SupabaseClient;
  userId: string;
  userName: string;
  userEmail: string;
  onClose: () => void;
  onSuccess: (updatedFiling: ClientDocumentFiling) => void;
}

export default function ClientFilingActionModal({
  doc,
  mode,
  supabase,
  userId,
  userName,
  userEmail,
  onClose,
  onSuccess,
}: ClientFilingActionModalProps) {
  const [isFiled, setIsFiled] = useState<boolean>(true);
  const [nestleReference, setNestleReference] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [showVerifyStep, setShowVerifyStep] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!doc) return;
    if (mode === "QUICK_FILE") {
      setIsFiled(true);
      setNestleReference(doc.filing?.nestle_reference || "");
      setNotes(doc.filing?.notes || "");
      setShowVerifyStep(false);
    } else {
      setIsFiled(doc.filing?.is_filed ?? true);
      setNestleReference(doc.filing?.nestle_reference || "");
      setNotes(doc.filing?.notes || "");
      setShowVerifyStep(false);
    }
    setErrorMsg(null);
  }, [doc, mode]);

  if (!doc) return null;

  const commitSave = async (targetIsFiled: boolean) => {
    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      const res = await upsertClientDocumentFiling(supabase, {
        docType: doc.docType,
        sourceRecordId: doc.sourceId,
        docDate: doc.date,
        docTitle: doc.title,
        isFiled: targetIsFiled,
        nestleReference,
        notes,
        userId,
        userName,
      });

      if (!res.success || !res.data) {
        setErrorMsg(res.error || "Could not save filing status.");
        setIsSubmitting(false);
        return;
      }

      await logClientActivity(supabase, {
        userId,
        userName,
        userEmail,
        actionType: "UPDATE_FILING",
        docType: doc.docType,
        sourceRecordId: doc.sourceId,
        docTitle: doc.title,
        details: `${targetIsFiled ? "Filed" : "Unfiled"}${
          nestleReference.trim() ? ` • Ref: ${nestleReference.trim()}` : ""
        }${notes.trim() ? ` • Note: ${notes.trim()}` : ""}`,
      });

      onSuccess(res.data);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || "Unexpected error saving filing details.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePrimarySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === "QUICK_FILE") {
      await commitSave(true);
      return;
    }
    // For already-filed records, require verification step before committing changes
    setShowVerifyStep(true);
  };

  const triggerUnfileVerify = () => {
    setIsFiled(false);
    setShowVerifyStep(true);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-[#131720] border border-slate-700 rounded-sm shadow-2xl overflow-hidden relative">
        <div
          className={`h-[3px] w-full ${
            showVerifyStep
              ? "bg-amber-400"
              : mode === "QUICK_FILE"
              ? "bg-emerald-500"
              : "bg-[#117AE0]"
          }`}
        />

        {/* MODAL HEADER */}
        <div className="p-4 sm:p-5 border-b border-slate-800 bg-[#0F1115] flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span
              className={`text-[10px] font-black uppercase tracking-widest block ${
                showVerifyStep
                  ? "text-amber-300"
                  : mode === "QUICK_FILE"
                  ? "text-emerald-400"
                  : "text-[#38bdf8]"
              }`}
            >
              {showVerifyStep
                ? "Verification Required • Confirm Changes"
                : mode === "QUICK_FILE"
                ? "Quick File in Nestlé System"
                : "Edit or Unfile Filed Record"}
            </span>
            <h3 className="text-sm sm:text-base font-black uppercase text-white mt-0.5 truncate">
              {doc.title}
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {doc.docTypeLabel} • Shift Date: {doc.date}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-white font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* STEP 2: VERIFICATION CONFIRMATION POPUP */}
        {showVerifyStep ? (
          <div className="p-5 sm:p-6 space-y-5">
            <div className="p-4 rounded-sm border border-amber-500/40 bg-amber-500/10 space-y-2">
              <p className="text-xs font-black uppercase text-amber-300">
                {isFiled
                  ? "Are you sure you want to update this filed record?"
                  : "Are you sure you want to unfile this document?"}
              </p>
              <p className="text-xs text-slate-200 font-sans leading-relaxed">
                This record was previously marked as filed
                {doc.filing?.filed_by_name ? (
                  <>
                    {" "}
                    by <strong className="text-white">{doc.filing.filed_by_name}</strong>
                  </>
                ) : null}
                . Confirming will immediately update the shared status for all Nestlé Springville accounts.
              </p>
            </div>

            <div className="p-3.5 rounded-sm border border-slate-800 bg-[#0A0C10] space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-slate-400 uppercase font-bold">New Filing Status:</span>
                <span
                  className={`font-black uppercase ${
                    isFiled ? "text-emerald-400" : "text-amber-300"
                  }`}
                >
                  {isFiled ? "✓ FILED IN NESTLÉ SYSTEM" : "⚠ UNFILED (RETURN TO QUEUE)"}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400 uppercase font-bold">Nestlé Permit / Ref #:</span>
                <span className="font-bold text-white text-right">
                  {nestleReference.trim() || "None"}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400 uppercase font-bold">Filing Notes:</span>
                <span className="text-slate-200 text-right max-w-[240px] break-words">
                  {notes.trim() || "None"}
                </span>
              </div>
            </div>

            {errorMsg && (
              <div className="p-3 rounded-sm border border-red-500/40 bg-red-500/10 text-red-300 text-xs font-bold">
                {errorMsg}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-800">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setShowVerifyStep(false)}
                className="px-4 py-2.5 text-xs font-black uppercase rounded-sm border border-slate-700 bg-[#0F1115] hover:border-white text-slate-200 cursor-pointer"
              >
                ← Back to Edit
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => commitSave(isFiled)}
                className={`px-5 py-2.5 text-xs font-black uppercase rounded-sm cursor-pointer transition-colors disabled:opacity-50 ${
                  isFiled
                    ? "bg-emerald-500 hover:bg-white text-black"
                    : "bg-amber-400 hover:bg-white text-black"
                }`}
              >
                {isSubmitting
                  ? "Saving..."
                  : isFiled
                  ? "Yes, Confirm Changes ✓"
                  : "Yes, Unfile Document"}
              </button>
            </div>
          </div>
        ) : (
          /* STEP 1: ENTER PERMIT / NOTES OR CHOOSE UNFILE */
          <form onSubmit={handlePrimarySubmit} className="p-5 sm:p-6 space-y-4">
            {mode === "EDIT_OR_UNFILE" && (
              <div className="p-3 rounded-sm border border-slate-800 bg-[#0A0C10] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <span className="text-slate-300">
                  Filed by{" "}
                  <strong className="text-emerald-400">
                    {doc.filing?.filed_by_name || "Nestlé Rep"}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={triggerUnfileVerify}
                  className="px-3 py-1.5 text-[11px] font-black uppercase rounded-sm border border-amber-500/50 bg-amber-500/10 hover:bg-amber-400 hover:text-black text-amber-300 cursor-pointer transition-colors self-start sm:self-auto"
                >
                  ↩ Unfile Document
                </button>
              </div>
            )}

            {errorMsg && (
              <div className="p-3 rounded-sm border border-red-500/40 bg-red-500/10 text-red-300 text-xs font-bold">
                {errorMsg}
              </div>
            )}

            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                Nestlé Permit / Work Order / Reference #
              </label>
              <input
                type="text"
                autoFocus
                value={nestleReference}
                onChange={(e) => setNestleReference(e.target.value)}
                placeholder="e.g., Hot Work #4412, WO-88210"
                className="w-full px-3.5 py-2.5 bg-[#0A0C10] border border-slate-700 text-xs text-white rounded-sm outline-none focus:border-emerald-400"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                Linked Forms / Other Filing Info
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g., Applied to Line 5 Drain JHA & LOTO packet"
                className="w-full px-3.5 py-2.5 bg-[#0A0C10] border border-slate-700 text-xs text-white rounded-sm outline-none focus:border-emerald-400"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 text-xs font-bold uppercase rounded-sm border border-slate-700 bg-[#0F1115] hover:border-white text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className={`px-5 py-2.5 text-xs font-black uppercase rounded-sm cursor-pointer transition-colors ${
                  mode === "QUICK_FILE"
                    ? "bg-emerald-500 hover:bg-white text-black"
                    : "bg-[#117AE0] hover:bg-white hover:text-black text-white"
                }`}
              >
                {mode === "QUICK_FILE" ? "Confirm & Mark Filed ✓" : "Review & Save Changes ➔"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
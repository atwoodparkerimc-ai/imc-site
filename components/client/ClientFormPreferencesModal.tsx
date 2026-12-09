// components/client/ClientFormPreferencesModal.tsx
"use client";

import { useState, useEffect } from "react";
import {
  CLIENT_DOC_TYPE_LABELS,
  ClientDocType,
} from "@/lib/db/clientOperations";

export const ALL_CLIENT_DOC_TYPES: ClientDocType[] = [
  "jhas",
  "grinders",
  "tool_checks",
  "forklifts",
  "scissor_lifts",
  "boom_lifts",
  "ladders",
  "fall_protection",
  "risk_predictions",
];

const DOC_TYPE_DESCRIPTIONS: Record<ClientDocType, string> = {
  jhas: "Daily Job Hazard Analyses & crew sign-in rosters",
  grinders: "1.5-hour portable grinder shift monitoring logs",
  tool_checks: "Daily employee hand & power tool inspections (5959)",
  forklifts: "Driver's daily powered industrial truck checklists",
  scissor_lifts: "Pre-start scissor lift & spotter checklists",
  boom_lifts: "Pre-work aerial boom lift & watcher checklists",
  ladders: "Pre-use step & extension ladder inspections",
  fall_protection: "Daily harness & SRL equipment checks",
  risk_predictions: "Closed prior-month risk prediction quality audits",
};

interface ClientFormPreferencesModalProps {
  isOpen: boolean;
  trackedTypes: ClientDocType[];
  onClose: () => void;
  onSave: (nextTypes: ClientDocType[]) => Promise<void>;
}

export default function ClientFormPreferencesModal({
  isOpen,
  trackedTypes,
  onClose,
  onSave,
}: ClientFormPreferencesModalProps) {
  const [selected, setSelected] = useState<ClientDocType[]>(trackedTypes);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      setSelected(trackedTypes);
    }
  }, [isOpen, trackedTypes]);

  if (!isOpen) return null;

  const toggleType = (type: ClientDocType) => {
    setSelected((prev) =>
      prev.includes(type) ? prev.filter((t) => t !== type) : [...prev, type]
    );
  };

  const handleSave = async () => {
    if (selected.length === 0) return;
    setIsSaving(true);
    try {
      await onSave(selected);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-2xl bg-[#131720] border border-slate-700 rounded-sm shadow-2xl overflow-hidden relative">
        <div className="h-[3px] w-full bg-[#117AE0]" />

        {/* HEADER */}
        <div className="p-4 sm:p-5 border-b border-slate-800 bg-[#0F1115] flex items-start justify-between gap-4">
          <div>
            <span className="text-[10px] font-black uppercase tracking-widest text-[#38bdf8]">
              Personal Workspace Filter
            </span>
            <h2 className="text-base sm:text-xl font-black uppercase text-white mt-0.5">
              Customize Tracked Safety Forms
            </h2>
            <p className="text-xs text-slate-400 font-sans mt-1 leading-relaxed">
              Turn off any form types you do not need to file into Nestlé&apos;s system. Disabled forms are excluded from your <strong className="text-white">Overview KPIs</strong>, <strong className="text-white">Unfiled Queue</strong>, and <strong className="text-white">Filing Insights</strong>, while remaining viewable anytime in Documents &amp; Print Center.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-white font-bold cursor-pointer shrink-0"
          >
            ✕
          </button>
        </div>

        {/* BODY */}
        <div className="p-4 sm:p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
            <span className="text-xs font-black uppercase text-slate-300">
              Active in Your Overview: {selected.length} of {ALL_CLIENT_DOC_TYPES.length} Form Types
            </span>
            <button
              type="button"
              onClick={() => setSelected(ALL_CLIENT_DOC_TYPES)}
              className="text-xs font-bold uppercase text-[#38bdf8] hover:text-white underline cursor-pointer"
            >
              Enable All
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[55vh] overflow-y-auto pr-1">
            {ALL_CLIENT_DOC_TYPES.map((type) => {
              const active = selected.includes(type);
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => toggleType(type)}
                  className={`p-3 rounded-sm border text-left transition-colors cursor-pointer flex items-start gap-3 ${
                    active
                      ? "border-emerald-500/60 bg-emerald-500/10 text-white"
                      : "border-slate-800 bg-[#0A0C10] text-slate-400 hover:border-slate-600"
                  }`}
                >
                  <span
                    className={`mt-0.5 w-4 h-4 rounded-xs border flex items-center justify-center shrink-0 text-[10px] font-black ${
                      active
                        ? "bg-emerald-500 border-emerald-500 text-black"
                        : "border-slate-600"
                    }`}
                  >
                    {active && "✓"}
                  </span>
                  <div className="min-w-0">
                    <span className="block text-xs font-black uppercase leading-snug">
                      {CLIENT_DOC_TYPE_LABELS[type]}
                    </span>
                    <span className="block text-[11px] text-slate-400 font-sans mt-0.5 leading-tight">
                      {DOC_TYPE_DESCRIPTIONS[type]}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {selected.length === 0 && (
            <div className="p-2.5 rounded-sm border border-amber-500/40 bg-amber-500/10 text-amber-300 text-xs font-bold">
              Select at least one form type to display in your portal overview.
            </div>
          )}

          {/* FOOTER */}
          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 text-xs font-bold uppercase rounded-sm border border-slate-700 bg-[#0F1115] hover:border-white text-slate-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isSaving || selected.length === 0}
              onClick={handleSave}
              className="px-5 py-2.5 text-xs font-black uppercase rounded-sm bg-[#117AE0] hover:bg-white hover:text-black text-white cursor-pointer transition-colors disabled:opacity-40"
            >
              {isSaving ? "Saving..." : "Save My View Preferences ✓"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
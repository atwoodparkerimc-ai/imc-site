"use client";

import { useEffect, useState } from "react";
import { SupabaseClient } from "@supabase/supabase-js";

interface AdminSettingsPanelProps {
  supabase: SupabaseClient;
  currentUserId: string;
  locations: string[];
  selectedLocation: string;
  favoriteLocation: string | null;
  isGaffneyLocked?: boolean;
  onFavoriteSaved: (newFavorite: string | null) => void;
}

export default function AdminSettingsPanel({
  supabase,
  currentUserId,
  locations,
  selectedLocation,
  favoriteLocation,
  isGaffneyLocked = false,
  onFavoriteSaved,
}: AdminSettingsPanelProps) {
  const initialDraft = favoriteLocation || "ALL";
  const [draftLocation, setDraftLocation] = useState<string>(initialDraft);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    setDraftLocation(favoriteLocation || "ALL");
  }, [favoriteLocation]);

  const normalizedCurrentSaved = favoriteLocation || "ALL";
  const hasUnsavedChanges = draftLocation !== normalizedCurrentSaved;

  const handleSave = async () => {
    if (isGaffneyLocked || !currentUserId) return;

    setIsSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const valueToStore = draftLocation === "ALL" ? null : draftLocation;

      const { error } = await supabase
        .from("profiles")
        .update({ favorite_location: valueToStore })
        .eq("id", currentUserId);

      if (error) throw error;

      onFavoriteSaved(valueToStore);
      setSuccessMsg(
        valueToStore
          ? `Default location locked to ${valueToStore}. All admin views will open to this site.`
          : "Default location reset to ALL LOCATIONS (Company-Wide)."
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to save favorite location.";
      setErrorMsg(msg);
    } finally {
      setIsSaving(false);
    }
  };

  const selectableLocations = locations.filter((loc) => loc && loc !== "ALL");

  return (
    <div className="space-y-4 sm:space-y-6 font-mono text-slate-100 select-none pb-12">
      <section className="border rounded-sm bg-[var(--color-brand-card)] border-[var(--color-brand-border)] p-4 sm:p-6 shadow-md">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--color-brand-border)] pb-4 mb-5">
          <div>
            <h2 className="text-base sm:text-lg font-black uppercase tracking-wider text-white flex items-center gap-2">
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="text-[var(--color-brand-green,#00ff9d)] shrink-0"
              >
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
              </svg>
              <span>Favorite Default Location</span>
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Choose the site you want automatically loaded across Daily Safety Checks, JHAs, and portal tabs when you open the Admin Portal.
            </p>
          </div>

          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-sm border border-[var(--color-brand-blue)]/40 bg-[var(--color-brand-blue)]/10 text-[11px] font-bold uppercase tracking-wider text-[var(--color-brand-blue)] self-start sm:self-auto whitespace-nowrap">
            <span>Active View:</span>
            <span className="text-white">
              {selectedLocation === "ALL" ? "All Locations" : selectedLocation}
            </span>
          </div>
        </div>

        {/* Feedback Banners */}
        {errorMsg && (
          <div className="mb-4 p-3 rounded-sm border border-[#FF3B5C]/50 bg-[#FF3B5C]/10 text-xs font-bold text-[#FF3B5C] uppercase tracking-wider">
            [SAVE ERROR] {errorMsg}
          </div>
        )}

        {successMsg && (
          <div className="mb-4 p-3 rounded-sm border border-[var(--color-brand-green,#00ff9d)]/50 bg-[var(--color-brand-green,#00ff9d)]/10 text-xs font-bold text-[var(--color-brand-green,#00ff9d)] uppercase tracking-wider">
            [SAVED] {successMsg}
          </div>
        )}

        {/* Locked State vs Selector Grid */}
        {isGaffneyLocked ? (
          <div className="p-4 rounded-sm border border-amber-500/40 bg-[var(--color-brand-bg)] text-xs text-amber-300 font-bold uppercase tracking-wider">
            Your account is scoped strictly to {selectedLocation}. Site switching is locked for this profile.
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {/* Company-Wide Option */}
              <button
                type="button"
                onClick={() => {
                  setDraftLocation("ALL");
                  setSuccessMsg(null);
                  setErrorMsg(null);
                }}
                className={`p-4 rounded-sm border text-left transition-all cursor-pointer flex items-start justify-between gap-3 ${
                  draftLocation === "ALL"
                    ? "border-[var(--color-brand-blue)] bg-[var(--color-brand-blue)]/10 ring-1 ring-[var(--color-brand-blue)]"
                    : "border-[var(--color-brand-border)] bg-[var(--color-brand-bg)] hover:border-slate-500"
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs font-black uppercase tracking-wider text-white">
                    All Locations (Company-Wide)
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1">
                    No default site filter on load.
                  </p>
                  {!favoriteLocation && (
                    <span className="inline-block mt-2 px-2 py-0.5 rounded-sm bg-[var(--color-brand-green,#00ff9d)]/10 text-[var(--color-brand-green,#00ff9d)] text-[10px] font-bold uppercase tracking-widest">
                      Current Default
                    </span>
                  )}
                </div>

                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill={draftLocation === "ALL" ? "currentColor" : "none"}
                  stroke="currentColor"
                  strokeWidth="2"
                  className={`shrink-0 mt-0.5 ${
                    draftLocation === "ALL"
                      ? "text-[var(--color-brand-green,#00ff9d)]"
                      : "text-slate-600"
                  }`}
                >
                  <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                </svg>
              </button>

              {/* Specific Job Sites */}
              {selectableLocations.map((loc) => {
                const isSelected = draftLocation === loc;
                const isSavedDefault =
                  favoriteLocation?.toLowerCase() === loc.toLowerCase();

                return (
                  <button
                    key={loc}
                    type="button"
                    onClick={() => {
                      setDraftLocation(loc);
                      setSuccessMsg(null);
                      setErrorMsg(null);
                    }}
                    className={`p-4 rounded-sm border text-left transition-all cursor-pointer flex items-start justify-between gap-3 ${
                      isSelected
                        ? "border-[var(--color-brand-blue)] bg-[var(--color-brand-blue)]/10 ring-1 ring-[var(--color-brand-blue)]"
                        : "border-[var(--color-brand-border)] bg-[var(--color-brand-bg)] hover:border-slate-500"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-black uppercase tracking-wider text-white truncate">
                        {loc}
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1">
                        Auto-load this site on portal launch.
                      </p>
                      {isSavedDefault && (
                        <span className="inline-block mt-2 px-2 py-0.5 rounded-sm bg-[var(--color-brand-green,#00ff9d)]/10 text-[var(--color-brand-green,#00ff9d)] text-[10px] font-bold uppercase tracking-widest">
                          Saved Default
                        </span>
                      )}
                    </div>

                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill={isSelected ? "currentColor" : "none"}
                      stroke="currentColor"
                      strokeWidth="2"
                      className={`shrink-0 mt-0.5 ${
                        isSelected
                          ? "text-[var(--color-brand-green,#00ff9d)]"
                          : "text-slate-600"
                      }`}
                    >
                      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                    </svg>
                  </button>
                );
              })}
            </div>

            {/* Footer Controls */}
            <div className="mt-6 pt-4 border-t border-[var(--color-brand-border)] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <p className="text-[11px] text-slate-400">
                You can still temporarily switch sites anytime using the top <span className="text-slate-200 font-bold">ACTIVE LOCATION</span> dropdown.
              </p>

              <button
                type="button"
                onClick={handleSave}
                disabled={!hasUnsavedChanges || isSaving}
                className="min-h-[44px] px-5 py-2.5 rounded-sm bg-[var(--color-brand-blue)] text-white text-xs font-black uppercase tracking-wider hover:bg-white hover:text-black transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.98]"
              >
                {isSaving ? "Saving..." : "Save Favorite Location"}
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { SupabaseClient } from "@supabase/supabase-js";
import {
  getHostLiveDataEnabled,
  setHostLiveDataEnabled,
} from "@/lib/db/clientOperations";
import LocationBroadcastPanel from "./LocationBroadcastPanel";

interface AdminSettingsPanelProps {
  supabase: SupabaseClient;
  currentUserId: string;
  locations: string[];
  selectedLocation: string;
  favoriteLocation: string | null;
  isGaffneyLocked?: boolean;
  isSuperAdmin?: boolean;
  onFavoriteSaved: (newFavorite: string | null) => void;
}

export default function AdminSettingsPanel({
  supabase,
  currentUserId,
  locations,
  selectedLocation,
  favoriteLocation,
  isGaffneyLocked = false,
  isSuperAdmin = false,
  onFavoriteSaved,
}: AdminSettingsPanelProps) {
  // --- Favorite Default Location State ---
  const initialDraft = favoriteLocation || "ALL";
  const [draftLocation, setDraftLocation] = useState<string>(initialDraft);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // --- Super-Admin Host Data Release Control State ---
  const [savedHostLive, setSavedHostLive] = useState<boolean>(false);
  const [draftHostLive, setDraftHostLive] = useState<boolean>(false);
  const [isLoadingHostMode, setIsLoadingHostMode] = useState<boolean>(false);
  const [isSavingHostMode, setIsSavingHostMode] = useState<boolean>(false);
  const [hostErrorMsg, setHostErrorMsg] = useState<string | null>(null);
  const [hostSuccessMsg, setHostSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    setDraftLocation(favoriteLocation || "ALL");
  }, [favoriteLocation]);

  useEffect(() => {
    if (!isSuperAdmin) return;
    let mounted = true;

    async function loadHostMode() {
      setIsLoadingHostMode(true);
      try {
        const liveEnabled = await getHostLiveDataEnabled(supabase);
        if (mounted) {
          setSavedHostLive(liveEnabled);
          setDraftHostLive(liveEnabled);
        }
      } finally {
        if (mounted) setIsLoadingHostMode(false);
      }
    }

    loadHostMode();
    return () => {
      mounted = false;
    };
  }, [isSuperAdmin, supabase]);

  const normalizedCurrentSaved = favoriteLocation || "ALL";
  const hasUnsavedChanges = draftLocation !== normalizedCurrentSaved;
  const hasUnsavedHostMode = draftHostLive !== savedHostLive;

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

  const handleSaveHostMode = async () => {
    if (!isSuperAdmin) return;

    setIsSavingHostMode(true);
    setHostErrorMsg(null);
    setHostSuccessMsg(null);

    const res = await setHostLiveDataEnabled(supabase, draftHostLive, currentUserId);

    if (res.success) {
      setSavedHostLive(draftHostLive);
      setHostSuccessMsg(
        draftHostLive
          ? "LIVE DATA ENABLED — Host portal now shows newly created forms and same-day sign-offs immediately."
          : "TIME HOLD RESTORED — Host portal is locked back to prior-day forms (12:00 AM cutoff) and prior-month Risk Prediction Audits."
      );
    } else {
      setHostErrorMsg(res.error || "Failed to update Host visibility mode.");
    }

    setIsSavingHostMode(false);
  };

  const selectableLocations = locations.filter((loc) => loc && loc !== "ALL");

  return (
    <div className="space-y-4 sm:space-y-6 font-mono text-slate-100 select-none pb-12">
      <LocationBroadcastPanel
        supabase={supabase}
        locations={locations}
        defaultLocation={selectedLocation || "ALL"}
      />
      {/* CARD 1: FAVORITE DEFAULT LOCATION */}
      <section className="border rounded-sm bg-[var(--color-brand-card)] border-[var(--color-brand-border)] p-4 sm:p-6 shadow-md">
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

        {isGaffneyLocked ? (
          <div className="p-4 rounded-sm border border-amber-500/40 bg-[var(--color-brand-bg)] text-xs text-amber-300 font-bold uppercase tracking-wider">
            Your account is scoped strictly to {selectedLocation}. Site switching is locked for this profile.
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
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

      {/* CARD 2: SUPER-ADMIN ONLY HOST PORTAL TIME HOLD CONTROL */}
      {isSuperAdmin && (
        <section className="border rounded-sm bg-[var(--color-brand-card)] border-amber-500/40 p-4 sm:p-6 shadow-md">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--color-brand-border)] pb-4 mb-5">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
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
                    className="text-amber-300 shrink-0"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <polyline points="12 6 12 12 16 14" />
                  </svg>
                  <span>Host Portal Data Release Control</span>
                </h2>
                <span className="px-2 py-0.5 rounded-sm border border-amber-400/50 bg-amber-400/10 text-amber-300 text-[10px] font-black uppercase tracking-widest">
                  Super Admin Only
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Control whether the Host portal enforces the standard midnight time hold or displays newly created forms live in real time.
              </p>
            </div>

            <div
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-sm border text-[11px] font-black uppercase tracking-wider self-start sm:self-auto whitespace-nowrap ${
                savedHostLive
                  ? "border-[var(--color-brand-green,#00ff9d)]/50 bg-[var(--color-brand-green,#00ff9d)]/10 text-[var(--color-brand-green,#00ff9d)]"
                  : "border-amber-400/50 bg-amber-400/10 text-amber-300"
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  savedHostLive
                    ? "bg-[var(--color-brand-green,#00ff9d)] animate-pulse"
                    : "bg-amber-300"
                }`}
              />
              <span>
                {isLoadingHostMode
                  ? "Checking..."
                  : savedHostLive
                  ? "Live Data Active"
                  : "Time Hold Active"}
              </span>
            </div>
          </div>

          {hostErrorMsg && (
            <div className="mb-4 p-3 rounded-sm border border-[#FF3B5C]/50 bg-[#FF3B5C]/10 text-xs font-bold text-[#FF3B5C] uppercase tracking-wider">
              [HOST CONTROL ERROR] {hostErrorMsg}
            </div>
          )}

          {hostSuccessMsg && (
            <div className="mb-4 p-3 rounded-sm border border-[var(--color-brand-green,#00ff9d)]/50 bg-[var(--color-brand-green,#00ff9d)]/10 text-xs font-bold text-[var(--color-brand-green,#00ff9d)] uppercase tracking-wider">
              [UPDATED] {hostSuccessMsg}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* OPTION A: HOLD IN PLACE */}
            <button
              type="button"
              disabled={isLoadingHostMode}
              onClick={() => {
                setDraftHostLive(false);
                setHostSuccessMsg(null);
                setHostErrorMsg(null);
              }}
              className={`p-4 rounded-sm border text-left transition-all cursor-pointer flex items-start justify-between gap-3 ${
                !draftHostLive
                  ? "border-amber-400 bg-amber-400/10 ring-1 ring-amber-400"
                  : "border-[var(--color-brand-border)] bg-[var(--color-brand-bg)] hover:border-slate-500"
              }`}
            >
              <div>
                <div className="text-xs font-black uppercase tracking-wider text-white">
                  Time Hold Active (Standard)
                </div>
                <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                  Daily forms stay held until 12:00 AM site time (next day), and Risk Prediction Audits release on the 1st of the following month.
                </p>
                {!savedHostLive && !isLoadingHostMode && (
                  <span className="inline-block mt-2 px-2 py-0.5 rounded-sm bg-amber-400/15 text-amber-300 text-[10px] font-bold uppercase tracking-widest">
                    Active Mode
                  </span>
                )}
              </div>
              <span
                className={`w-4 h-4 rounded-full border-2 shrink-0 mt-0.5 flex items-center justify-center ${
                  !draftHostLive ? "border-amber-300" : "border-slate-600"
                }`}
              >
                {!draftHostLive && (
                  <span className="w-2 h-2 rounded-full bg-amber-300" />
                )}
              </span>
            </button>

            {/* OPTION B: LIVE DATA */}
            <button
              type="button"
              disabled={isLoadingHostMode}
              onClick={() => {
                setDraftHostLive(true);
                setHostSuccessMsg(null);
                setHostErrorMsg(null);
              }}
              className={`p-4 rounded-sm border text-left transition-all cursor-pointer flex items-start justify-between gap-3 ${
                draftHostLive
                  ? "border-[var(--color-brand-green,#00ff9d)] bg-[var(--color-brand-green,#00ff9d)]/10 ring-1 ring-[var(--color-brand-green,#00ff9d)]"
                  : "border-[var(--color-brand-border)] bg-[var(--color-brand-bg)] hover:border-slate-500"
              }`}
            >
              <div>
                <div className="text-xs font-black uppercase tracking-wider text-white">
                  Live Data Mode (No Hold)
                </div>
                <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                  Host portal immediately displays admin-submitted packets, linked inspections, same-day crew sign-offs, and current-month audits without waiting for the midnight cutoff.
                </p>
                {savedHostLive && !isLoadingHostMode && (
                  <span className="inline-block mt-2 px-2 py-0.5 rounded-sm bg-[var(--color-brand-green,#00ff9d)]/15 text-[var(--color-brand-green,#00ff9d)] text-[10px] font-bold uppercase tracking-widest">
                    Active Mode
                  </span>
                )}
              </div>
              <span
                className={`w-4 h-4 rounded-full border-2 shrink-0 mt-0.5 flex items-center justify-center ${
                  draftHostLive
                    ? "border-[var(--color-brand-green,#00ff9d)]"
                    : "border-slate-600"
                }`}
              >
                {draftHostLive && (
                  <span className="w-2 h-2 rounded-full bg-[var(--color-brand-green,#00ff9d)]" />
                )}
              </span>
            </button>
          </div>

          <div className="mt-6 pt-4 border-t border-[var(--color-brand-border)] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <p className="text-[11px] text-slate-400">
              Takes effect immediately on the next Host portal refresh or page load.
            </p>

            <button
              type="button"
              onClick={handleSaveHostMode}
              disabled={!hasUnsavedHostMode || isSavingHostMode || isLoadingHostMode}
              className="min-h-[44px] px-5 py-2.5 rounded-sm bg-amber-400 text-black text-xs font-black uppercase tracking-wider hover:bg-white transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.98]"
            >
              {isSavingHostMode ? "Updating..." : "Apply Host Visibility Mode"}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

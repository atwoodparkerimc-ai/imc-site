"use client";

// app/client/layout.tsx
import { useState, useEffect, createContext, useContext, useCallback } from "react";
import { useRouter, usePathname } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { createClient } from "@/utils/supabase/client";
import {
  getEmployeeProfile,
  getActiveSiteBriefingId,
  formatEmployeeName,
  completePasswordChange,
  UserProfile,
} from "@/lib/db/operations";
import {
  getDailyBriefing,
  getBriefingById,
  SafetyBriefing,
} from "@/lib/data/safetyBriefings";
import {
  logClientActivity,
  ClientDocType,
  ClientNormalizedDocument,
} from "@/lib/db/clientOperations";
import { printClientFilteredBinder } from "@/lib/reports/clientSingleDocPrint";
import {
  JhaSignatureScope,
  BinderCompileProgress,
} from "@/lib/reports/masterBinderPrint";
import DailyBriefingModal from "@/app/(dashboard)/safety/_components/DailyBriefingModal";
import ClientFormPreferencesModal, {
  ALL_CLIENT_DOC_TYPES,
} from "@/components/client/ClientFormPreferencesModal";

export interface StartClientBinderParams {
  allDocs: ClientNormalizedDocument[];
  selectedFormTypes: ClientDocType[];
  startDate: string;
  endDate: string;
  jhaSignatureScope: JhaSignatureScope;
}

export interface BinderBannerState {
  status: "IDLE" | "COMPILING" | "DONE" | "ERROR";
  progress: BinderCompileProgress;
  summaryMessage?: string;
}

interface ClientPortalContextValue {
  profile: UserProfile | null;
  userEmail: string;
  displayName: string;
  trackedDocTypes: ClientDocType[];
  openFormPreferences: () => void;
  openObserverSafetyMeeting: () => void;
  binderState: BinderBannerState;
  startBinderCompile: (params: StartClientBinderParams) => Promise<void>;
  dismissBinderBanner: () => void;
}

const DEFAULT_PROGRESS: BinderCompileProgress = {
  percent: 0,
  stage: "",
  detail: "",
};

const ClientPortalContext = createContext<ClientPortalContextValue>({
  profile: null,
  userEmail: "",
  displayName: "Nestlé Representative",
  trackedDocTypes: ALL_CLIENT_DOC_TYPES,
  openFormPreferences: () => {},
  openObserverSafetyMeeting: () => {},
  binderState: { status: "IDLE", progress: DEFAULT_PROGRESS },
  startBinderCompile: async () => {},
  dismissBinderBanner: () => {},
});

export function useClientPortal() {
  return useContext(ClientPortalContext);
}

const CLIENT_NAV = [
  { name: "Overview", path: "/client" },
  { name: "Insights", path: "/client/insights" },
  { name: "Documents & Filing", path: "/client/documents" },
  { name: "Print Center", path: "/client/print" },
];

export default function ClientPortalLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [supabase] = useState(() => createClient());

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [userEmail, setUserEmail] = useState<string>("");
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Per-User Tracked Form Types
  const [trackedDocTypes, setTrackedDocTypes] = useState<ClientDocType[]>(ALL_CLIENT_DOC_TYPES);
  const [isPrefsModalOpen, setIsPrefsModalOpen] = useState<boolean>(false);

  // First-Login Forced Password Modal States
  const [newPassword, setNewPassword] = useState<string>("");
  const [confirmPassword, setConfirmPassword] = useState<string>("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [isSavingPassword, setIsSavingPassword] = useState<boolean>(false);

  // Observer-Mode Daily Safety Meeting States (Zero Points, Zero IMC Compliance Writes)
  const [dailyBriefing, setDailyBriefing] = useState<SafetyBriefing>(() => getDailyBriefing());
  const [isBriefingOpen, setIsBriefingOpen] = useState<boolean>(false);
  const [briefingNotice, setBriefingNotice] = useState<string | null>(null);

  // Persistent Background PDF Compilation State
  const [binderState, setBinderState] = useState<BinderBannerState>({
    status: "IDLE",
    progress: DEFAULT_PROGRESS,
  });

  useEffect(() => {
    let isMounted = true;

    async function initClientSession() {
      try {
        const {
          data: { user },
          error,
        } = await supabase.auth.getUser();

        if (error || !user) {
          if (isMounted) router.replace("/login");
          return;
        }

        const userProfile = await getEmployeeProfile(supabase, user.id);
        const role = (userProfile?.role || "").trim().toLowerCase();

        if (!userProfile || role !== "client" || userProfile.is_active === false) {
          if (isMounted) router.replace("/dashboard");
          return;
        }

        // Load user's tracked form preferences (DB first, then localStorage fallback)
        const { data: prefRow } = await supabase
          .from("profiles")
          .select("client_tracked_doc_types")
          .eq("id", user.id)
          .maybeSingle();

        let resolvedTypes: ClientDocType[] = ALL_CLIENT_DOC_TYPES;
        if (
          Array.isArray(prefRow?.client_tracked_doc_types) &&
          prefRow.client_tracked_doc_types.length > 0
        ) {
          resolvedTypes = prefRow.client_tracked_doc_types.filter((t: any) =>
            ALL_CLIENT_DOC_TYPES.includes(t)
          ) as ClientDocType[];
        } else if (typeof window !== "undefined") {
          const cached = localStorage.getItem(`bridge_client_tracked_types_${user.id}`);
          if (cached) {
            try {
              const parsed = JSON.parse(cached);
              if (Array.isArray(parsed) && parsed.length > 0) {
                resolvedTypes = parsed.filter((t: any) =>
                  ALL_CLIENT_DOC_TYPES.includes(t)
                ) as ClientDocType[];
              }
            } catch {}
          }
        }

        const overrideId = await getActiveSiteBriefingId(supabase, "Nestle Springville");
        if (overrideId) {
          const customBriefing = getBriefingById(overrideId);
          if (customBriefing && isMounted) setDailyBriefing(customBriefing);
        }

        if (isMounted) {
          setProfile(userProfile);
          setUserEmail(user.email || "");
          setTrackedDocTypes(resolvedTypes.length > 0 ? resolvedTypes : ALL_CLIENT_DOC_TYPES);
          setIsLoading(false);
        }

        const sessionKey = `imc_client_login_logged_${user.id}`;
        if (typeof window !== "undefined" && !sessionStorage.getItem(sessionKey)) {
          sessionStorage.setItem(sessionKey, "1");
          const repName = formatEmployeeName(userProfile) || user.email || "Nestlé Representative";
          await logClientActivity(supabase, {
            userId: user.id,
            userName: repName,
            userEmail: user.email || "",
            actionType: "LOGIN",
            details: "Signed into Nestlé Host Compliance Portal",
          });
        }
      } catch (err) {
        console.error("Client portal initialization error:", err);
        if (isMounted) setIsLoading(false);
      }
    }

    initClientSession();
    return () => {
      isMounted = false;
    };
  }, [supabase, router]);

  const displayName = profile
    ? formatEmployeeName(profile) || userEmail || "Nestlé Representative"
    : "Nestlé Representative";

  const handleSaveTrackedDocTypes = useCallback(
    async (nextTypes: ClientDocType[]) => {
      const normalized = nextTypes.length > 0 ? nextTypes : ALL_CLIENT_DOC_TYPES;
      setTrackedDocTypes(normalized);

      if (!profile) return;

      if (typeof window !== "undefined") {
        localStorage.setItem(
          `bridge_client_tracked_types_${profile.id}`,
          JSON.stringify(normalized)
        );
      }

      await supabase
        .from("profiles")
        .update({ client_tracked_doc_types: normalized })
        .eq("id", profile.id);
    },
    [profile, supabase]
  );

  const startBinderCompile = useCallback(
    async (params: StartClientBinderParams) => {
      if (binderState.status === "COMPILING") return;

      setBinderState({
        status: "COMPILING",
        progress: {
          percent: 3,
          stage: "Initializing PDF Binder Compiler",
          detail: "Preparing cover sheet breakdown and queuing selected forms...",
        },
      });

      try {
        const compiledCount = await printClientFilteredBinder({
          ...params,
          clientUserName: displayName,
          onProgress: (progress) => {
            setBinderState((prev) =>
              prev.status === "COMPILING" ? { ...prev, progress } : prev
            );
          },
        });

        setBinderState({
          status: "DONE",
          progress: {
            percent: 100,
            stage: "PDF Binder Ready & Downloaded",
            detail: `Compiled ${compiledCount} verified record(s) (${params.startDate} to ${params.endDate}).`,
          },
          summaryMessage: `Compiled ${compiledCount} verified record(s) into PDF binder.`,
        });

        if (profile) {
          await logClientActivity(supabase, {
            userId: profile.id,
            userName: displayName,
            userEmail,
            actionType: "PRINT_BINDER",
            details: `Printed binder (${params.startDate} to ${params.endDate}) • ${compiledCount} records • Types: ${params.selectedFormTypes.join(", ")}`,
          });
        }
      } catch (err: any) {
        setBinderState({
          status: "ERROR",
          progress: DEFAULT_PROGRESS,
          summaryMessage: `Print compilation error: ${err?.message || "Please try again."}`,
        });
      }
    },
    [binderState.status, displayName, profile, supabase, userEmail]
  );

  const dismissBinderBanner = useCallback(() => {
    setBinderState({ status: "IDLE", progress: DEFAULT_PROGRESS });
  }, []);

  const handleSetInitialPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);

    if (newPassword.length < 6) {
      setPasswordError("Password must be at least 6 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("Passwords do not match.");
      return;
    }
    if (!profile) return;

    setIsSavingPassword(true);
    try {
      const { error: updateErr } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (updateErr) {
        setPasswordError(updateErr.message);
        setIsSavingPassword(false);
        return;
      }

      const flagRes = await completePasswordChange(supabase, profile.id);
      if (!flagRes.success) {
        setPasswordError(flagRes.error || "Failed to update account status.");
        setIsSavingPassword(false);
        return;
      }

      setProfile((prev) => (prev ? { ...prev, must_change_password: false } : null));
      setNewPassword("");
      setConfirmPassword("");
    } catch (err: any) {
      setPasswordError(err?.message || "Failed to set password.");
    } finally {
      setIsSavingPassword(false);
    }
  };

  const handleObserverBriefingComplete = async () => {
    setIsBriefingOpen(false);
    setBriefingNotice(`Reviewed today's safety briefing: "${dailyBriefing.title}"`);
    setTimeout(() => setBriefingNotice(null), 5000);

    if (profile) {
      await logClientActivity(supabase, {
        userId: profile.id,
        userName: displayName,
        userEmail,
        actionType: "SAFETY_MEETING_OBSERVER",
        docTitle: dailyBriefing.title,
        details: "Participated in daily safety briefing (Observer Mode)",
      });
    }
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    router.replace("/login");
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#0A0C10] flex flex-col items-center justify-center font-mono text-xs text-[#117AE0] animate-pulse">
        INITIALIZING NESTLÉ HOST COMPLIANCE PORTAL...
      </div>
    );
  }

  return (
    <ClientPortalContext.Provider
      value={{
        profile,
        userEmail,
        displayName,
        trackedDocTypes,
        openFormPreferences: () => setIsPrefsModalOpen(true),
        openObserverSafetyMeeting: () => setIsBriefingOpen(true),
        binderState,
        startBinderCompile,
        dismissBinderBanner,
      }}
    >
      <div className="min-h-screen flex flex-col bg-[#0A0C10] text-slate-100 font-mono selection:bg-[#117AE0] selection:text-white relative">
        {/* TOP NAVIGATION HEADER */}
        <header className="sticky top-0 z-30 border-b border-slate-800 bg-[#131720]/95 backdrop-blur-md">
          <div className="max-w-7xl mx-auto px-4 sm:px-8 h-20 sm:h-24 flex items-center justify-between gap-4">
            <Link href="/client" className="flex items-center shrink-0">
              <Image
                src="/Bridge.svg"
                alt="Bridge-Site — Host & Contractor Safety"
                width={260}
                height={68}
                className="h-11 sm:h-14 w-auto object-contain"
                priority
              />
            </Link>

            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setIsBriefingOpen(true)}
                className="min-h-[40px] px-3.5 py-2 text-[10px] sm:text-xs font-black uppercase tracking-wider rounded-sm border border-[#117AE0] bg-[#117AE0]/15 text-[#38bdf8] hover:bg-[#117AE0] hover:text-white transition-colors cursor-pointer"
              >
                🛡 Daily Safety Briefing
              </button>

              <button
                type="button"
                onClick={handleLogout}
                className="min-h-[40px] px-3.5 py-2 text-[10px] sm:text-xs font-bold uppercase tracking-wider rounded-sm border border-slate-700 hover:border-red-400 text-slate-300 hover:text-red-300 transition-colors cursor-pointer"
              >
                Logout
              </button>
            </div>
          </div>

          {/* SUB-NAV TABS & PERSONAL VIEW CUSTOMIZER */}
          <div className="border-t border-slate-800/80 bg-[#0F1115]">
            <div className="max-w-7xl mx-auto px-4 sm:px-8 flex items-center justify-between gap-4">
              <div className="flex items-center gap-2 sm:gap-6 overflow-x-auto no-scrollbar">
                {CLIENT_NAV.map((item) => {
                  const isActive =
                    item.path === "/client"
                      ? pathname === "/client"
                      : pathname?.startsWith(item.path);
                  return (
                    <Link
                      key={item.path}
                      href={item.path}
                      className={`py-3 px-2 text-xs font-black uppercase tracking-wider border-b-2 whitespace-nowrap transition-colors ${
                        isActive
                          ? "border-[#117AE0] text-[#38bdf8]"
                          : "border-transparent text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {item.name}
                    </Link>
                  );
                })}
              </div>

              <div className="flex items-center gap-2.5 shrink-0 py-1.5">
                <button
                  type="button"
                  onClick={() => setIsPrefsModalOpen(true)}
                  className="px-2.5 py-1 text-[10px] font-black uppercase tracking-wider rounded-xs border border-slate-700 bg-[#131720] hover:border-[#38bdf8] text-slate-200 hover:text-[#38bdf8] cursor-pointer transition-colors"
                >
                  ⚙ Customize Forms ({trackedDocTypes.length}/{ALL_CLIENT_DOC_TYPES.length})
                </button>

                <span className="hidden lg:inline-block text-[10px] font-black uppercase tracking-widest text-amber-300 border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 rounded-xs">
                  Nestlé Springville Host Portal
                </span>
              </div>
            </div>
          </div>
        </header>

        {/* PERSISTENT BACKGROUND PDF COMPILER PROGRESS BAR */}
        {binderState.status !== "IDLE" && (
          <div className="max-w-7xl w-full mx-auto px-4 sm:px-8 pt-4">
            {binderState.status === "COMPILING" && (
              <div className="p-4 rounded-sm border border-[#117AE0] bg-[#131720] shadow-lg space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-block w-2.5 h-2.5 rounded-full bg-[#38bdf8] animate-ping shrink-0" />
                    <span className="text-xs font-black uppercase text-white">
                      {binderState.progress.stage}
                    </span>
                  </div>
                  <span className="text-xs font-black text-[#38bdf8] tabular-nums">
                    {binderState.progress.percent}% Complete
                  </span>
                </div>

                <div className="w-full h-2.5 bg-[#0A0C10] border border-slate-800 rounded-xs overflow-hidden">
                  <div
                    className="h-full bg-[#117AE0] transition-all duration-300"
                    style={{ width: `${Math.max(4, binderState.progress.percent)}%` }}
                  />
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[11px]">
                  <span className="text-slate-300">{binderState.progress.detail}</span>
                  <span className="text-amber-300 font-bold">
                    ✓ Compiling in background — you can navigate to other pages while this builds.
                  </span>
                </div>
              </div>
            )}

            {binderState.status === "DONE" && (
              <div className="p-3.5 rounded-sm border border-emerald-500/40 bg-emerald-500/10 flex items-center justify-between gap-4">
                <div className="text-xs">
                  <span className="font-black uppercase text-emerald-300 block">
                    ✓ {binderState.progress.stage}
                  </span>
                  <span className="text-slate-200">{binderState.progress.detail}</span>
                </div>
                <button
                  type="button"
                  onClick={dismissBinderBanner}
                  className="px-2.5 py-1 text-xs font-black uppercase text-emerald-300 hover:text-white cursor-pointer"
                >
                  ✕
                </button>
              </div>
            )}

            {binderState.status === "ERROR" && (
              <div className="p-3.5 rounded-sm border border-red-500/40 bg-red-500/10 flex items-center justify-between gap-4">
                <span className="text-xs font-bold uppercase text-red-300">
                  {binderState.summaryMessage}
                </span>
                <button
                  type="button"
                  onClick={dismissBinderBanner}
                  className="px-2.5 py-1 text-xs font-black uppercase text-red-300 hover:text-white cursor-pointer"
                >
                  ✕
                </button>
              </div>
            )}
          </div>
        )}

        {briefingNotice && (
          <div className="max-w-7xl w-full mx-auto px-4 sm:px-8 pt-4">
            <div className="p-3 rounded-sm border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 text-xs font-bold uppercase">
              ✓ {briefingNotice}
            </div>
          </div>
        )}

        {/* MAIN CONTENT */}
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-8 py-6 sm:py-8">
          {children}
        </main>

        {/* FOOTER */}
        <footer className="border-t border-slate-800 bg-[#07090D] px-4 sm:px-8 py-5 text-center text-[11px] text-slate-500">
          Interwest Mechanical Contractors • Environmental Health &amp; Safety • Read-Only Host Compliance Portal
        </footer>

        {/* PER-USER FORM PREFERENCES MODAL */}
        <ClientFormPreferencesModal
          isOpen={isPrefsModalOpen}
          trackedTypes={trackedDocTypes}
          onClose={() => setIsPrefsModalOpen(false)}
          onSave={handleSaveTrackedDocTypes}
        />

        {/* FORCED PASSWORD SETUP ON FIRST LOGIN */}
        {profile && profile.must_change_password && (
          <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4">
            <form
              onSubmit={handleSetInitialPassword}
              className="w-full max-w-md bg-[#131720] border border-slate-700 p-6 sm:p-8 rounded-sm shadow-2xl space-y-5 relative"
            >
              <div className="absolute top-0 left-0 w-full h-[3px] bg-[#117AE0]" />
              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-amber-300">
                  First-Time Account Activation
                </span>
                <h2 className="text-xl font-black uppercase text-white mt-1">
                  Set Your Personal Password
                </h2>
                <p className="text-xs text-slate-400 font-sans mt-1 leading-relaxed">
                  Welcome, <strong className="text-white">{displayName}</strong>. Please create a personal password to secure your Nestlé compliance portal access.
                </p>
              </div>

              {passwordError && (
                <div className="p-3 rounded-sm border border-red-500/40 bg-red-500/10 text-red-300 text-xs font-bold">
                  {passwordError}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-300">
                  New Password (Min. 6 Characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full bg-[#0A0C10] border border-slate-700 px-3.5 py-2.5 text-xs text-white rounded-sm focus:outline-none focus:border-[#117AE0]"
                  placeholder="••••••••"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-300">
                  Confirm New Password
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full bg-[#0A0C10] border border-slate-700 px-3.5 py-2.5 text-xs text-white rounded-sm focus:outline-none focus:border-[#117AE0]"
                  placeholder="••••••••"
                />
              </div>

              <button
                type="submit"
                disabled={isSavingPassword}
                className="w-full py-3 bg-[#117AE0] hover:bg-white hover:text-black text-white font-black uppercase tracking-widest text-xs rounded-sm transition-colors cursor-pointer disabled:opacity-50"
              >
                {isSavingPassword ? "Saving Password..." : "Save Password & Enter Portal ➔"}
              </button>
            </form>
          </div>
        )}

        {/* DAILY SAFETY BRIEFING MODAL (OBSERVER MODE — 0 POINTS, NO IMC RECORDS) */}
        <DailyBriefingModal
          briefing={dailyBriefing}
          isOpen={isBriefingOpen}
          onComplete={handleObserverBriefingComplete}
        />
      </div>
    </ClientPortalContext.Provider>
  );
}
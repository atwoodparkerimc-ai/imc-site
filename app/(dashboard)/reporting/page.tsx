"use client";

import { getSiteDateStr } from "@/lib/time/siteTime";
import { useState, useEffect, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import { motion, AnimatePresence } from "framer-motion";

// --- CENTRAL DATA SERVICE IMPORT ---
import { 
  getEmployeeProfile, 
  getPeerProfiles, 
  submitSafeActReport, 
  UserProfile 
} from "@/lib/db/operations";

type MinimalUserRecord = Pick<UserProfile, 'id' | 'first_name' | 'last_name' | 'nickname'>;

export default function ReportingPage() {
  const router = useRouter();
  const [supabase] = useState(() => createClient());

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [users, setUsers] = useState<MinimalUserRecord[]>([]);
  const [selectedUser, setSelectedUser] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [isDropdownOpen, setIsDropdownOpen] = useState<boolean>(false);
  const [report, setReport] = useState<string>("");
  const [hasCompletedToday, setHasCompletedToday] = useState<boolean>(false);
  const [isLoadingStatus, setIsLoadingStatus] = useState<boolean>(true);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [showCelebration, setShowCelebration] = useState<boolean>(false);
  const [recipientBonusGranted, setRecipientBonusGranted] = useState<boolean>(false);
  const [formFeedback, setFormFeedback] = useState<{ message: string; isError: boolean } | null>(null);

  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    async function fetchUserData() {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;
        
        const userProfile = await getEmployeeProfile(supabase, user.id);
        if (userProfile) {
          setProfile(userProfile);
          
          const todayDate = getSiteDateStr();
          if (userProfile.last_safe_act_date === todayDate) {
            setHasCompletedToday(true);
          }
        }
        
        const peerList = await getPeerProfiles(supabase, user.id, userProfile?.location);
        setUsers(peerList);
      } catch (err) {
        console.error("Failed to load user reporting profile:", err);
      } finally {
        setIsLoadingStatus(false);
      }
    }
    fetchUserData();
  }, [supabase]);

  // Close suggestions overlay when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Instant prefix & fuzzy filter as letters are typed
  const filteredUsers = useMemo(() => {
    if (!searchQuery.trim()) return users;

    const query = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      const primary = (u.nickname?.trim() || u.first_name?.trim() || "").toLowerCase();
      const last = (u.last_name?.trim() || "").toLowerCase();
      const full = `${primary} ${last}`.trim();
      
      return (
        primary.startsWith(query) ||
        last.startsWith(query) ||
        full.includes(query)
      );
    });
  }, [users, searchQuery]);

  const handleSelectCoworker = (userRecord: MinimalUserRecord) => {
    setSelectedUser(userRecord.id);
    const fullName = `${userRecord.nickname || userRecord.first_name} ${userRecord.last_name || ''}`.trim();
    setSearchQuery(fullName);
    setIsDropdownOpen(false);
  };

  const handleSearchChange = (val: string) => {
    setSearchQuery(val);
    setIsDropdownOpen(true);

    const trimmed = val.trim().toLowerCase();
    const exact = users.find(u => {
      const full = `${u.nickname || u.first_name} ${u.last_name || ''}`.trim().toLowerCase();
      return full === trimmed;
    });

    if (exact) {
      setSelectedUser(exact.id);
    } else {
      setSelectedUser("");
    }
  };

  const handleClear = () => {
    setSearchQuery("");
    setSelectedUser("");
    setIsDropdownOpen(false);
  };

  const handleSubmit = async () => {
    if (!selectedUser || !report || isSubmitting || hasCompletedToday) return;
    
    setIsSubmitting(true);
    setFormFeedback(null);
    
    const { data: { user } } = await supabase.auth.getUser();
    
    if (!user?.id) {
      setFormFeedback({ message: "Authentication validation failure. Re-login required.", isError: true });
      setIsSubmitting(false);
      return;
    }
    
    const result = await submitSafeActReport(supabase, {
      reporterId: user.id,
      recipientId: selectedUser,
      reason: report
    });

    if (!result.success) {
      if (result.alreadyReportedToday) {
        setHasCompletedToday(true);
        setFormFeedback({ message: "Transaction Denied: You have already filed a Safe Act today.", isError: true });
      } else {
        setFormFeedback({ message: `Database Exception: ${result.error}`, isError: true });
      }
      setIsSubmitting(false);
      return;
    }

    setHasCompletedToday(true);
    setRecipientBonusGranted(!!result.recipientBonusGranted);
    setShowCelebration(true);
    setTimeout(() => {
      router.push("/dashboard");
    }, 2500);
  };

  return (
    <div className="w-full relative flex-1 flex flex-col justify-start sm:justify-center py-4 sm:py-8 pb-12 sm:pb-16 font-mono text-slate-100 select-none">
      <div className="absolute inset-0 pointer-events-none opacity-5 bg-[linear-gradient(to_right,var(--color-brand-border)_1px,transparent_1px),linear-gradient(to_bottom,var(--color-brand-border)_1px,transparent_1px)] bg-[size:32px_32px] z-0" />

      <div className="flex-1 p-3.5 sm:p-6 max-w-6xl mx-auto w-full relative z-10 flex flex-col justify-center">
        
        {/* HEADER */}
        <motion.header 
          initial={{ opacity: 0, y: -10 }} 
          animate={{ opacity: 1, y: 0 }}
          className="mb-4 sm:mb-6 border border-[var(--color-brand-border)] bg-[var(--color-brand-card)] p-4 sm:p-6 rounded-sm relative overflow-hidden shadow-lg"
        >
          <div 
            className={`absolute top-0 left-0 w-full h-[2px] transition-colors duration-300 ${
              hasCompletedToday ? "bg-[var(--color-brand-green,#00ff9d)]" : "bg-[var(--color-brand-blue,#0088ff)]"
            }`} 
          />
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="text-xl sm:text-3xl font-black text-slate-100 uppercase tracking-tighter flex items-center gap-2">
                <span 
                  className={`w-2 h-2 animate-pulse rounded-none flex-shrink-0 ${
                    hasCompletedToday ? "bg-[var(--color-brand-green,#00ff9d)]" : "bg-[var(--color-brand-blue,#0088ff)]"
                  }`} 
                />
                Report Safe Act
              </h1>
              <p className="text-slate-400 text-[10px] sm:text-xs font-bold uppercase tracking-[0.15em] sm:tracking-[0.2em] mt-1">
                Peer Safety Recognition
              </p>
            </div>

            {isLoadingStatus ? (
              <div className="inline-block self-start sm:self-auto px-2.5 py-1 bg-[var(--color-brand-bg)] border border-[var(--color-brand-border)] text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-wider rounded-sm animate-pulse">
                Checking...
              </div>
            ) : hasCompletedToday ? (
              <div className="inline-block self-start sm:self-auto px-2.5 py-1 bg-[var(--color-brand-green,#00ff9d)]/10 border border-[var(--color-brand-green,#00ff9d)]/50 text-[10px] sm:text-xs font-black text-[var(--color-brand-green,#00ff9d)] uppercase tracking-wider rounded-sm shadow-[0_0_10px_rgba(0,255,157,0.2)]">
                [COMPLETED TODAY]
              </div>
            ) : (
              <div className="inline-block self-start sm:self-auto px-2.5 py-1 bg-[var(--color-brand-bg)] border border-[var(--color-brand-border)] text-[10px] sm:text-xs font-bold text-[var(--color-brand-blue,#0088ff)] uppercase tracking-wider rounded-sm">
                Status: [Pending]
              </div>
            )}
          </div>
        </motion.header>

        {/* CONTENT GRID */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
          
          {/* RULES / TELEMETRY */}
          <motion.div 
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            className="order-1 lg:order-2 border p-4 sm:p-6 rounded-sm shadow-xl relative overflow-hidden flex flex-col justify-between bg-[var(--color-brand-card)] border-[var(--color-brand-border)]"
          >
            <div className="absolute top-0 left-0 w-full h-[2px] bg-[var(--color-brand-border)]" />
            
            <div className="space-y-4 sm:space-y-6">
              <h2 className="text-slate-200 font-bold uppercase tracking-widest text-xs border-b pb-3 sm:pb-4 border-[var(--color-brand-border)]">
                Peer Recognition Telemetry
              </h2>

              <div className="grid grid-cols-2 lg:grid-cols-1 gap-3 sm:gap-4">
                <div className="p-3.5 sm:p-4 border rounded-sm bg-[var(--color-brand-bg)] border-[var(--color-brand-border)] space-y-1">
                  <p className="text-[10px] sm:text-[11px] text-slate-400 font-bold uppercase tracking-wider">REPORTER BONUS</p>
                  <p className="text-2xl sm:text-3xl font-black text-[var(--color-brand-blue,#0088ff)] tabular-nums">+5 PTS</p>
                  <p className="text-[10px] sm:text-[11px] text-slate-300 mt-1 sm:mt-2 leading-relaxed hidden sm:block font-sans">
                    Earned immediately upon filing a verified peer safe act report.
                  </p>
                </div>

                <div className="p-3.5 sm:p-4 border rounded-sm bg-[var(--color-brand-bg)] border-[var(--color-brand-border)] space-y-1">
                  <p className="text-[10px] sm:text-[11px] text-slate-400 font-bold uppercase tracking-wider">RECIPIENT BONUS</p>
                  <p className="text-2xl sm:text-3xl font-black text-[var(--color-brand-green,#00ff9d)] tabular-nums">+10 PTS</p>
                  <p className="text-[10px] sm:text-[11px] text-slate-300 mt-1 sm:mt-2 leading-relaxed hidden sm:block font-sans">
                    Granted directly to your recognized peer's reward balance.
                  </p>
                </div>
              </div>

              <div className="p-3.5 sm:p-4 border rounded-sm bg-[var(--color-brand-bg)] border-[var(--color-brand-border)] space-y-1 sm:space-y-2">
                <p className="text-[10px] sm:text-[11px] text-slate-400 font-bold uppercase tracking-wider">DAILY LIMIT</p>
                <p className="text-xs font-bold text-slate-200 font-sans">
                  1 Safe Act report permitted per employee per calendar day.
                </p>
              </div>
            </div>

            <div className="pt-4 sm:pt-6 mt-4 border-t border-[var(--color-brand-border)]">
              <p className="text-[9px] sm:text-[10px] text-slate-500 uppercase tracking-widest font-mono text-center font-bold">
                INDUSTRIAL SAFETY SYSTEM 
              </p>
            </div>
          </motion.div>

          {/* REPORT FORM */}
          <motion.div 
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            className="order-2 lg:order-1 lg:col-span-2 border p-4 sm:p-8 rounded-sm shadow-xl relative overflow-hidden flex flex-col justify-between bg-[var(--color-brand-card)] border-[var(--color-brand-border)]"
          >
            <div 
              className={`absolute top-0 left-0 w-full h-[2px] transition-colors duration-300 ${
                hasCompletedToday ? "bg-[var(--color-brand-green,#00ff9d)]" : "bg-[var(--color-brand-blue,#0088ff)]"
              }`} 
            />

            <div>
              <h2 className="text-slate-200 font-bold uppercase tracking-widest text-xs mb-4 sm:mb-6 border-b pb-3 sm:pb-4 border-[var(--color-brand-border)] flex items-center justify-between">
                <span>Safe Observation Details</span>
                <span className="text-[10px] sm:text-[11px] text-[var(--color-brand-blue,#0088ff)] font-black uppercase tracking-wider truncate max-w-[150px] sm:max-w-none text-right">
                  {profile?.location ? profile.location.toUpperCase() : "SPRINGVILLE SHOP"}
                </span>
              </h2>

              {formFeedback && (
                <div className={`mb-4 sm:mb-6 p-3 text-xs font-bold uppercase tracking-wider border rounded-sm ${
                  formFeedback.isError 
                    ? 'bg-[var(--color-brand-red,#ff3b5c)]/10 border-[var(--color-brand-red,#ff3b5c)]/40 text-[var(--color-brand-red,#ff3b5c)]' 
                    : 'bg-[var(--color-brand-green,#00ff9d)]/10 border-[var(--color-brand-green,#00ff9d)]/40 text-[var(--color-brand-green,#00ff9d)]'
                }`}>
                  [{formFeedback.isError ? "TRANSACTION FAULT" : "SUCCESS"}] {formFeedback.message}
                </div>
              )}

              <div className="space-y-4 sm:space-y-6">
                
                {/* SELECTOR */}
                <div ref={dropdownRef} className="relative">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 mb-2">
                    <label className="text-slate-300 text-xs font-bold uppercase tracking-wider">
                      Select Coworker <span className="text-slate-500 text-[10px] sm:text-[11px] font-normal">(Assigned to your location)</span>
                    </label>
                    <span className="text-[10px] text-slate-400 font-bold uppercase">
                      Site Crew: <span className="text-[var(--color-brand-blue,#0088ff)]">{users.length}</span>
                    </span>
                  </div>

                  {/* SEARCH / INPUT */}
                  <div className="relative">
                    <input
                      type="text"
                      disabled={hasCompletedToday}
                      value={searchQuery}
                      onFocus={() => {
                        if (!hasCompletedToday) setIsDropdownOpen(true);
                      }}
                      onChange={(e) => handleSearchChange(e.target.value)}
                      placeholder={hasCompletedToday ? "Safe Act Logged for Today" : "Search or choose coworker..."}
                      className="w-full min-h-[48px] bg-[var(--color-brand-bg)] border border-[var(--color-brand-border)] focus:border-[var(--color-brand-blue,#0088ff)] px-3.5 pr-16 text-[16px] sm:text-sm text-slate-100 uppercase font-bold outline-none rounded-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                    />

                    <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                      {searchQuery && !hasCompletedToday && (
                        <button
                          type="button"
                          onClick={handleClear}
                          className="text-slate-400 hover:text-white text-xs font-bold p-1.5 cursor-pointer"
                          aria-label="Clear selection"
                        >
                          ✕
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={hasCompletedToday}
                        onClick={() => setIsDropdownOpen((prev) => !prev)}
                        className="text-slate-400 hover:text-slate-200 p-1.5 cursor-pointer"
                        aria-label="Toggle full list"
                      >
                        <svg className={`w-4 h-4 fill-current transition-transform duration-200 ${isDropdownOpen ? 'rotate-180' : ''}`} viewBox="0 0 20 20">
                          <path d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" />
                        </svg>
                      </button>
                    </div>
                  </div>

                  {/* AUTOCOMPLETE DRAWER */}
                  {isDropdownOpen && !hasCompletedToday && (
                    <div className="absolute top-full left-0 right-0 mt-1 max-h-56 overflow-y-auto z-50 bg-[var(--color-brand-card)] border border-[var(--color-brand-border)] rounded-sm shadow-2xl divide-y divide-[var(--color-brand-border)]/40 no-scrollbar">
                      {filteredUsers.length === 0 ? (
                        <div className="p-3 text-center text-xs text-slate-400 font-bold uppercase">
                          No coworkers matching "{searchQuery}"
                        </div>
                      ) : (
                        filteredUsers.map((u) => {
                          const fullName = `${u.nickname || u.first_name} ${u.last_name || ''}`.trim();
                          const isSelected = selectedUser === u.id;

                          return (
                            <button
                              key={u.id}
                              type="button"
                              onClick={() => handleSelectCoworker(u)}
                              className={`w-full text-left px-3.5 py-2.5 text-xs sm:text-sm font-bold uppercase transition-colors flex items-center justify-between cursor-pointer ${
                                isSelected 
                                  ? "bg-[var(--color-brand-blue,#0088ff)] text-white" 
                                  : "text-slate-200 hover:bg-[var(--color-brand-bg)] hover:text-white"
                              }`}
                            >
                              <span>{fullName}</span>
                              {isSelected && (
                                <span className="text-[10px] font-black tracking-widest uppercase">
                                  ✓ Selected
                                </span>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}

                  {/* SELECTED INDICATOR */}
                  {selectedUser && (
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-brand-green,#00ff9d)] animate-pulse" />
                      <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                        Recipient Selected: <strong className="text-slate-200">{searchQuery}</strong>
                      </span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="text-slate-300 text-xs font-bold uppercase tracking-wider block mb-2">
                    Observation Description
                  </label>
                  <textarea 
                    disabled={hasCompletedToday}
                    className="w-full border p-3 sm:p-4 text-slate-100 h-32 sm:h-40 outline-none resize-none text-[16px] sm:text-sm leading-relaxed rounded-sm font-sans transition-all bg-[var(--color-brand-bg)] border-[var(--color-brand-border)] focus:border-[var(--color-brand-blue,#0088ff)] disabled:opacity-50 disabled:cursor-not-allowed touch-manipulation"
                    placeholder={hasCompletedToday ? "You have completed your peer safe act submission for today." : "Describe the safe behavior, hazard mitigation, or peer assistance observed on site..."}
                    onChange={(e) => setReport(e.target.value)}
                    value={report}
                  />
                </div>
              </div>
            </div>

            {hasCompletedToday ? (
              <div className="w-full mt-6 sm:mt-8 py-3.5 sm:py-4 font-bold uppercase tracking-[0.15em] sm:tracking-[0.2em] text-xs flex justify-center items-center rounded-sm border bg-[var(--color-brand-bg)] border-[var(--color-brand-border)] text-slate-400">
                ✓ REPORT LOGGED FOR TODAY
              </div>
            ) : (
              <button 
                type="button"
                onClick={handleSubmit}
                disabled={!selectedUser || !report || isSubmitting}
                className="w-full min-h-[48px] mt-6 sm:mt-8 py-3.5 sm:py-4 font-black uppercase tracking-[0.15em] sm:tracking-[0.2em] text-xs disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer rounded-sm shadow-md border outline-none bg-[var(--color-brand-blue,#0088ff)] border-[var(--color-brand-blue,#0088ff)] text-white hover:bg-white hover:text-black shadow-[0_0_20px_rgba(0,136,255,0.3)] active:scale-[0.98] touch-manipulation focus:outline-none"
              >
                {isSubmitting ? "Submitting Ledger Entry..." : "Submit & Award Points ↗"}
              </button>
            )}
          </motion.div>

        </div>
      </div>

      <AnimatePresence>
        {showCelebration && (
          <motion.div 
            initial={{ opacity: 0 }} 
            animate={{ opacity: 1 }} 
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-sm p-4"
          >
            <motion.div 
              initial={{ scale: 0.8 }} 
              animate={{ scale: 1 }} 
              className="text-center p-6 sm:p-8 border rounded-sm shadow-2xl max-w-sm w-full bg-[var(--color-brand-card)] border-[var(--color-brand-green,#00ff9d)]"
            >
              <h2 className="text-4xl sm:text-5xl font-black uppercase tracking-tighter drop-shadow-md text-[var(--color-brand-green,#00ff9d)]">
                AWARDED
              </h2>
              
              <div className="mt-5 sm:mt-6 space-y-2 font-mono">
                <p className="text-slate-100 font-bold tracking-widest uppercase text-xs sm:text-sm">
                  {recipientBonusGranted 
                    ? "Recipient: +5 PTS (Multi-Bonus)" 
                    : "Recipient: +10 PTS"}
                </p>
                <p className="text-slate-100 font-bold tracking-widest uppercase text-xs sm:text-sm">
                  Reporter: +5 PTS
                </p>
              </div>

              <div className="mt-6 sm:mt-8 w-44 sm:w-48 h-1 mx-auto rounded-full overflow-hidden bg-[var(--color-brand-border)]">
                <motion.div 
                  animate={{ width: "100%" }} 
                  transition={{ duration: 2.5, ease: "linear" }} 
                  className="h-full bg-[var(--color-brand-green,#00ff9d)]" 
                />
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
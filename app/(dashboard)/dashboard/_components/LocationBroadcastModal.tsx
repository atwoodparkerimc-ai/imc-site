"use client";

import { useState, useEffect } from "react";
import { createClient } from "@/utils/supabase/client";
import { motion } from "framer-motion";
import { Megaphone, CheckSquare, Square, AlertCircle } from "lucide-react";

interface LocationBroadcastModalProps {
  userId: string;
  userLocation?: string | null;
}

interface BroadcastRow {
  id: string;
  location: string;
  title: string;
  message: string;
  revision: number;
  is_active: boolean;
}

export default function LocationBroadcastModal({
  userId,
  userLocation,
}: LocationBroadcastModalProps) {
  const [supabase] = useState(() => createClient());
  const [broadcast, setBroadcast] = useState<BroadcastRow | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(5);
  const [hasRead, setHasRead] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const targets = userLocation ? ["ALL", userLocation] : ["ALL"];
      const { data: broadcasts, error } = await supabase
        .from("location_broadcasts")
        .select("id, location, title, message, revision, is_active")
        .eq("is_active", true)
        .in("location", targets);

      if (error || !broadcasts || broadcasts.length === 0) return;

      // Prefer site-specific broadcast over ALL if both are active
      const picked =
        broadcasts.find((b) => b.location === userLocation) ||
        broadcasts.find((b) => b.location === "ALL");
      if (!picked || !picked.message?.trim()) return;

      const { data: readRow } = await supabase
        .from("location_broadcast_reads")
        .select("broadcast_id")
        .eq("broadcast_id", picked.id)
        .eq("user_id", userId)
        .eq("revision", picked.revision)
        .maybeSingle();

      if (active && !readRow) {
        setBroadcast(picked);
        setSecondsLeft(5);
        setHasRead(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [supabase, userId, userLocation]);

  useEffect(() => {
    if (!broadcast || secondsLeft <= 0) return;
    const t = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [broadcast, secondsLeft]);

  if (!broadcast) return null;

  const canConfirm = secondsLeft <= 0 && hasRead && !submitting;

  const handleConfirm = async () => {
    if (!canConfirm) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const { error } = await supabase.from("location_broadcast_reads").upsert(
        {
          broadcast_id: broadcast.id,
          user_id: userId,
          revision: broadcast.revision,
          read_at: new Date().toISOString(),
        },
        { onConflict: "broadcast_id,user_id,revision" }
      );
      if (error) throw error;
      setBroadcast(null);
    } catch (err: any) {
      setErrorMsg(err.message || "Could not save acknowledgement. Please retry.");
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md font-mono">
      <motion.div
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        className="w-full max-w-2xl bg-[var(--color-brand-card,#070a10)] border border-amber-500/50 p-6 sm:p-8 rounded-sm shadow-2xl relative overflow-hidden text-slate-100"
      >
        <div className="absolute top-0 left-0 w-full h-[2px] bg-amber-500" />

        <div className="flex items-center gap-4 mb-5">
          <div className="w-12 h-12 rounded-sm bg-amber-500/15 border border-amber-500 flex items-center justify-center shrink-0">
            <Megaphone className="w-6 h-6 text-amber-400" />
          </div>
          <div>
            <h2 className="text-lg sm:text-xl font-black uppercase tracking-tight text-white">
              {broadcast.title || "Morning Briefing Note"}
            </h2>
            <p className="text-xs text-amber-300 uppercase tracking-widest mt-1">
              {broadcast.location === "ALL" ? "All Locations" : broadcast.location} &bull; Required Read
            </p>
          </div>
        </div>

        <div className="bg-slate-950/70 border border-slate-800 rounded-sm p-4 sm:p-5 text-sm sm:text-base font-sans leading-relaxed text-slate-200 whitespace-pre-wrap max-h-[50vh] overflow-y-auto mb-5">
          {broadcast.message}
        </div>

        <button
          type="button"
          onClick={() => setHasRead((v) => !v)}
          className="w-full flex items-center gap-3 text-left p-3 rounded-sm border border-slate-800 hover:border-slate-600 bg-slate-950/40 mb-4 cursor-pointer transition-colors"
        >
          {hasRead ? (
            <CheckSquare className="w-5 h-5 text-amber-400 shrink-0" />
          ) : (
            <Square className="w-5 h-5 text-slate-500 shrink-0" />
          )}
          <span className="text-xs uppercase tracking-wider text-slate-200 font-bold">
            I have read and understood this message
          </span>
        </button>

        {errorMsg && (
          <div className="flex items-center gap-2 text-xs text-red-400 bg-red-950/30 border border-red-800/50 rounded-sm p-3 mb-4">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <button
          type="button"
          onClick={handleConfirm}
          disabled={!canConfirm}
          className={`w-full min-h-[44px] py-3 px-4 rounded-sm text-xs font-black uppercase tracking-widest transition-all ${
            canConfirm
              ? "bg-amber-500 hover:bg-amber-400 text-black cursor-pointer"
              : "bg-slate-800 text-slate-500 cursor-not-allowed"
          }`}
        >
          {submitting
            ? "Saving..."
            : secondsLeft > 0
            ? `Please Read (${secondsLeft}s)`
            : "Acknowledge & Continue"}
        </button>
      </motion.div>
    </div>
  );
}

"use client";

import { useState, useEffect, useCallback } from "react";
import { SupabaseClient } from "@supabase/supabase-js";
import { Megaphone, Power, Save } from "lucide-react";

interface LocationBroadcastPanelProps {
  supabase: SupabaseClient;
  locations: string[];
  defaultLocation?: string;
}

export default function LocationBroadcastPanel({
  supabase,
  locations,
  defaultLocation = "ALL",
}: LocationBroadcastPanelProps) {
  const [selectedLoc, setSelectedLoc] = useState(defaultLocation || "ALL");
  const [title, setTitle] = useState("Morning Briefing Note");
  const [message, setMessage] = useState("");
  const [isActive, setIsActive] = useState(false);
  const [revision, setRevision] = useState(1);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadBroadcast = useCallback(async (loc: string) => {
    setStatusMsg(null);
    const { data } = await supabase
      .from("location_broadcasts")
      .select("id, location, title, message, is_active, revision")
      .eq("location", loc)
      .maybeSingle();

    if (data) {
      setTitle(data.title || "Morning Briefing Note");
      setMessage(data.message || "");
      setIsActive(Boolean(data.is_active));
      setRevision(data.revision || 1);
    } else {
      setTitle("Morning Briefing Note");
      setMessage("");
      setIsActive(false);
      setRevision(1);
    }
  }, [supabase]);

  useEffect(() => {
    loadBroadcast(selectedLoc);
  }, [selectedLoc, loadBroadcast]);

  const saveBroadcast = async (nextActive: boolean, bumpRevision: boolean) => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const nextRev = bumpRevision ? revision + 1 : revision;
      const { error } = await supabase.from("location_broadcasts").upsert(
        {
          location: selectedLoc,
          title: title.trim() || "Morning Briefing Note",
          message: message.trim(),
          is_active: nextActive,
          revision: nextRev,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "location" }
      );
      if (error) throw error;
      setIsActive(nextActive);
      setRevision(nextRev);
      setStatusMsg(
        nextActive
          ? `LIVE (Rev ${nextRev}) — employees in ${selectedLoc === "ALL" ? "all locations" : selectedLoc} will see this once.`
          : "Turned OFF — hidden from employees."
      );
    } catch (err: any) {
      setStatusMsg(`Error: ${err.message || "Failed to save broadcast"}`);
    } finally {
      setSaving(false);
    }
  };

  const uniqueLocations = Array.from(new Set(["ALL", ...locations.filter(Boolean)]));

  return (
    <div className="bg-[var(--color-brand-card)] border border-[var(--color-brand-border)] p-4 sm:p-6 rounded-sm shadow-xl font-mono text-slate-100 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className={`w-9 h-9 rounded-sm border flex items-center justify-center ${
            isActive
              ? "bg-amber-500/15 border-amber-500/50 text-amber-400"
              : "bg-slate-900 border-slate-700 text-slate-400"
          }`}>
            <Megaphone className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-black uppercase tracking-wider text-white">
              Morning Broadcast Message
            </h3>
            <p className="text-[10px] uppercase tracking-widest text-slate-400">
              {isActive ? `ON • Rev ${revision}` : "OFF • Hidden"}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={saving || (!isActive && !message.trim())}
          onClick={() => saveBroadcast(!isActive, !isActive)}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-sm text-xs font-black uppercase tracking-widest border transition-all cursor-pointer disabled:opacity-50 ${
            isActive
              ? "bg-amber-500 text-black border-amber-400 hover:bg-amber-400"
              : "bg-slate-900 text-slate-200 border-slate-700 hover:border-amber-500 hover:text-amber-300"
          }`}
        >
          <Power className="w-3.5 h-3.5" />
          {isActive ? "Turn OFF" : "Turn ON"}
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-[10px] uppercase tracking-widest text-slate-400 mb-1">
            Target Location
          </label>
          <select
            value={selectedLoc}
            onChange={(e) => setSelectedLoc(e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 rounded-sm px-3 py-2 text-xs text-slate-100"
          >
            {uniqueLocations.map((loc) => (
              <option key={loc} value={loc}>
                {loc === "ALL" ? "All Locations" : loc}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[10px] uppercase tracking-widest text-slate-400 mb-1">
            Popup Title
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 rounded-sm px-3 py-2 text-xs text-slate-100"
          />
        </div>
      </div>

      <div>
        <label className="block text-[10px] uppercase tracking-widest text-slate-400 mb-1">
          Message (shown once per employee until changed or toggled off &amp; back on)
        </label>
        <textarea
          rows={4}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Write your morning shutdown note..."
          className="w-full bg-slate-950 border border-slate-800 rounded-sm px-3 py-2 text-xs text-slate-100 font-sans leading-relaxed"
        />
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <span className="text-[11px] text-slate-400">{statusMsg || ""}</span>
        <button
          type="button"
          disabled={saving || !message.trim()}
          onClick={() => saveBroadcast(isActive, isActive)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-[var(--color-brand-blue,#0088ff)] hover:bg-white hover:text-black text-white rounded-sm text-xs font-black uppercase tracking-widest transition-all cursor-pointer disabled:opacity-50"
        >
          <Save className="w-3.5 h-3.5" />
          {isActive ? "Save & Re-Send" : "Save Draft"}
        </button>
      </div>
    </div>
  );
}

"use client";

// app/(dashboard)/manager/_components/AddClientModal.tsx
import { useState } from "react";
import { createClient } from "@/utils/supabase/client";

interface AddClientModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export default function AddClientModal({
  isOpen,
  onClose,
  onSuccess,
}: AddClientModalProps) {
  const [supabase] = useState(() => createClient());

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [titleOrDept, setTitleOrDept] = useState("");
  const [email, setEmail] = useState("");
  const [tempPassword, setTempPassword] = useState("Nestle123!");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsSubmitting(true);

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session?.access_token) {
        setErrorMsg("Session expired. Please refresh and sign in again.");
        setIsSubmitting(false);
        return;
      }

      const res = await fetch("/api/admin/create-client", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          firstName,
          lastName,
          titleOrDept,
          email,
          tempPassword,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to provision client account.");
        setIsSubmitting(false);
        return;
      }

      setFirstName("");
      setLastName("");
      setTitleOrDept("");
      setEmail("");
      setTempPassword("Nestle123!");
      onSuccess();
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || "Network error creating client account.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 font-mono text-slate-100">
      <div className="w-full max-w-md bg-[var(--color-brand-card)] border border-[var(--color-brand-border)] rounded-sm shadow-2xl overflow-hidden relative">
        <div className="h-[3px] w-full bg-amber-400" />

        <div className="p-5 border-b border-[var(--color-brand-border)] flex items-center justify-between bg-[var(--color-brand-bg)]">
          <div>
            <span className="text-[10px] font-black uppercase tracking-widest text-amber-300 block">
              Super Admin Provisioning
            </span>
            <h2 className="text-base font-black uppercase text-white mt-0.5">
              Provision Nestlé Host Account
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-white font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="p-3 rounded-sm border border-amber-500/30 bg-amber-500/10 text-[11px] text-amber-200 font-sans leading-relaxed">
            Creates an isolated <strong className="text-white">Nestlé Springville</strong> host login (<code className="text-amber-300">role = client</code>). They will be forced to set their own personal password on first sign-in and will never appear on IMC employee rosters.
          </div>

          {errorMsg && (
            <div className="p-3 rounded-sm border border-red-500/40 bg-red-500/10 text-red-300 text-xs font-bold">
              [ERROR] {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-300 mb-1">
                First Name *
              </label>
              <input
                type="text"
                required
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="Jane"
                className="w-full px-3 py-2 bg-[var(--color-brand-bg)] border border-[var(--color-brand-border)] text-xs text-white rounded-sm outline-none focus:border-amber-400"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-300 mb-1">
                Last Name *
              </label>
              <input
                type="text"
                required
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Doe"
                className="w-full px-3 py-2 bg-[var(--color-brand-bg)] border border-[var(--color-brand-border)] text-xs text-white rounded-sm outline-none focus:border-amber-400"
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-300 mb-1">
              Title / Department (Optional)
            </label>
            <input
              type="text"
              value={titleOrDept}
              onChange={(e) => setTitleOrDept(e.target.value)}
              placeholder="e.g., SHE Specialist / Project Engineer"
              className="w-full px-3 py-2 bg-[var(--color-brand-bg)] border border-[var(--color-brand-border)] text-xs text-white rounded-sm outline-none focus:border-amber-400"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-300 mb-1">
              Nestlé Email Address *
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@us.nestle.com"
              className="w-full px-3 py-2 bg-[var(--color-brand-bg)] border border-[var(--color-brand-border)] text-xs text-white rounded-sm outline-none focus:border-amber-400"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-300 mb-1">
              Temporary First-Login Password *
            </label>
            <input
              type="text"
              required
              minLength={6}
              value={tempPassword}
              onChange={(e) => setTempPassword(e.target.value)}
              className="w-full px-3 py-2 bg-[var(--color-brand-bg)] border border-[var(--color-brand-border)] text-xs text-amber-300 font-bold rounded-sm outline-none focus:border-amber-400"
            />
          </div>

          <div className="pt-2 flex justify-end gap-2 border-t border-[var(--color-brand-border)]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-bold uppercase border border-[var(--color-brand-border)] text-slate-300 hover:text-white rounded-sm cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 text-xs font-black uppercase bg-amber-400 hover:bg-white text-black rounded-sm cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? "Creating..." : "Create Client Login ➔"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
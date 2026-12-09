"use client";

import { useState } from "react";
import DailyJhaManager from "./DailyJhaManager";
import DailySafetyCheckManager from "./DailySafetyCheckManager";
import GrinderInspectionManager from "./GrinderInspectionManager";
import EmployeeInspectionsHub from "./EmployeeInspectionsHub";
import JobPacketManager from "./JobPacketManager";
import MonthlyRiskPredictionAudit from "./MonthlyRiskPredictionAudit";
import MasterComplianceBinder from "./MasterComplianceBinder";

export type DocumentSubTab =
  | "jha_manager"
  | "safety_checks"
  | "grinder"
  | "employee_inspections"
  | "job_packets"
  | "risk_prediction"
  | "compliance_print";

interface DocumentsManagerProps {
  supabase: any;
  currentUserId: string;
  currentUserName: string;
  selectedLocation: string;
  locations: string[];
}

export default function DocumentsManager({
  supabase,
  currentUserId,
  currentUserName,
  selectedLocation,
  locations,
}: DocumentsManagerProps) {
  const [activeDocTab, setActiveDocTab] = useState<DocumentSubTab>("jha_manager");

  const docTabs: { id: DocumentSubTab; label: string }[] = [
    { id: "jha_manager", label: "1. JHA Manager" },
    { id: "safety_checks", label: "2. Daily Safety Checks" },
    { id: "grinder", label: "3. Grinder Audit" },
    { id: "employee_inspections", label: "4. Employee Inspections" },
    { id: "job_packets", label: "5. Job Packets" },
    { id: "risk_prediction", label: "6. Risk Prediction Audits" },
    { id: "compliance_print", label: "7. Compliance Print" },
  ];

  return (
    <div className="space-y-4 sm:space-y-6 font-mono text-slate-100 select-none pb-12">
      {/* DOCUMENTS SUB-MENU BAR */}
      <div className="border p-2 sm:p-2.5 rounded-sm bg-[var(--color-brand-card)] border-[var(--color-brand-border)] flex items-center gap-2 overflow-x-auto no-scrollbar">
        {docTabs.map((tab) => {
          const isActive = activeDocTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveDocTab(tab.id)}
              className={`min-h-[40px] px-3.5 sm:px-4 py-2 text-xs font-black uppercase tracking-wider rounded-sm transition-all whitespace-nowrap cursor-pointer border ${
                isActive
                  ? "bg-[var(--color-brand-blue)] border-[var(--color-brand-blue)] text-white shadow-md"
                  : "border-transparent text-slate-400 hover:text-white hover:border-[var(--color-brand-border)]"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* 1. JHA MANAGER */}
      {activeDocTab === "jha_manager" && (
        <DailyJhaManager
          supabase={supabase}
          currentUserId={currentUserId}
          selectedLocation={selectedLocation}
          locations={locations}
        />
      )}

      {/* 2. DAILY SAFETY CHECKS */}
      {activeDocTab === "safety_checks" && (
        <DailySafetyCheckManager
          supabase={supabase}
          currentUserId={currentUserId}
          currentUserName={currentUserName}
          selectedLocation={selectedLocation}
          locations={locations}
        />
      )}

      {/* 3. GRINDER AUDIT */}
      {activeDocTab === "grinder" && (
        <GrinderInspectionManager
          supabase={supabase}
          currentUserId={currentUserId}
          currentUserName={currentUserName}
        />
      )}

      {/* 4. EMPLOYEE INSPECTIONS */}
      {activeDocTab === "employee_inspections" && (
        <EmployeeInspectionsHub
          supabase={supabase}
          selectedLocation={selectedLocation}
          currentUserName={currentUserName}
        />
      )}

      {/* 5. JOB PACKETS */}
      {activeDocTab === "job_packets" && (
        <JobPacketManager
          supabase={supabase}
          currentUserId={currentUserId}
          currentUserName={currentUserName}
          selectedLocation={selectedLocation}
        />
      )}

      {/* 6. RISK PREDICTION AUDITS */}
      {activeDocTab === "risk_prediction" && (
        <MonthlyRiskPredictionAudit
          supabase={supabase}
          currentUserId={currentUserId}
          currentUserName={currentUserName}
        />
      )}

      {/* 7. COMPLIANCE PRINT */}
      {activeDocTab === "compliance_print" && (
        <MasterComplianceBinder
          supabase={supabase}
          currentUserId={currentUserId}
          currentUserName={currentUserName}
          selectedLocation={selectedLocation}
          locations={locations}
        />
      )}
    </div>
  );
}

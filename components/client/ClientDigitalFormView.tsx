// components/client/ClientDigitalFormView.tsx
"use client";

import { ClientNormalizedDocument } from "@/lib/db/clientOperations";
import {
  DailyJhaRecord,
  DailyToolInspectionRecord,
} from "@/lib/db/operations";
import { JhaGrinderInspectionRecord } from "@/lib/db/grinderInspectionOperations";
import { RiskPredictionAuditRecord } from "@/lib/db/riskPredictionOperations";
import {
  ForkTruckInspectionRecord,
  VISUAL_CHECK_ITEMS,
  OPERATIONAL_CHECK_ITEMS,
} from "@/lib/db/forkTruckOperations";
import {
  ScissorLiftInspectionRecord,
  SCISSOR_EQUIPMENT_CHECKS,
  SCISSOR_WORKPLACE_CHECKS,
  SCISSOR_ELEVATION_AGREEMENTS,
} from "@/lib/db/scissorLiftOperations";
import {
  BoomLiftInspectionRecord,
  BOOM_EQUIPMENT_CHECKS,
  BOOM_WORKPLACE_CHECKS,
  BOOM_ELEVATION_AGREEMENTS,
} from "@/lib/db/boomLiftOperations";
import {
  FallProtectionRecord,
  SRL_CHECK_ITEMS,
  HARNESS_CHECK_ITEMS,
} from "@/lib/db/fallProtectionOperations";
import {
  LadderInspectionRecord,
  LADDER_GENERAL_ITEMS,
  STEP_LADDER_ITEMS,
  EXTENSION_LADDER_ITEMS,
} from "@/lib/db/ladderOperations";

function ReadOnlyStatusBadge({ value }: { value?: string | boolean | null }) {
  const str =
    typeof value === "boolean"
      ? value
        ? "YES"
        : "NO"
      : (value || "N/A").toString().toUpperCase();

  let badgeStyle = "bg-slate-800 text-slate-300 border-slate-700";
  if (str === "YES" || str === "PASS" || str === "FIT" || str === "VERIFIED") {
    badgeStyle = "bg-[#117AE0] text-white border-[#117AE0]";
  } else if (str === "NO" || str === "FAIL" || str === "UNFIT" || str === "DEFECT") {
    badgeStyle = "bg-red-500/20 text-red-300 border-red-500/50";
  }

  return (
    <span
      className={`px-2.5 py-0.5 text-[10px] font-black uppercase rounded-xs border shrink-0 ${badgeStyle}`}
    >
      {str}
    </span>
  );
}

function MetadataCard({
  items,
}: {
  items: { label: string; value: string; accent?: "blue" | "emerald" | "amber" }[];
}) {
  return (
    <div className="p-4 rounded-sm border border-slate-800 bg-[#0A0C10] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
      {items.map((item, i) => {
        let valColor = "text-white";
        if (item.accent === "blue") valColor = "text-[#38bdf8]";
        if (item.accent === "emerald") valColor = "text-emerald-400";
        if (item.accent === "amber") valColor = "text-amber-300";

        return (
          <div key={i} className="min-w-0">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {item.label}
            </span>
            <span className={`block text-xs font-black uppercase mt-0.5 break-words ${valColor}`}>
              {item.value || "—"}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function ChecklistSection({
  title,
  items,
  values,
}: {
  title: string;
  items: { id: string; label: string }[];
  values?: Record<string, any>;
}) {
  return (
    <div className="p-4 rounded-sm border border-slate-800 bg-[#0A0C10] space-y-2.5">
      <h4 className="text-xs font-black uppercase tracking-wider text-slate-200 border-b border-slate-800 pb-2">
        {title}
      </h4>
      <div className="space-y-1.5">
        {items.map((item) => (
          <div
            key={item.id}
            className="px-3 py-2 rounded-xs border border-slate-800/80 bg-[#131720] flex items-center justify-between gap-3"
          >
            <span className="text-xs text-slate-200 leading-snug">{item.label}</span>
            <ReadOnlyStatusBadge value={values?.[item.id]} />
          </div>
        ))}
      </div>
    </div>
  );
}

export default function ClientDigitalFormView({
  doc,
}: {
  doc: ClientNormalizedDocument;
}) {
  if (doc.docType === "jhas") {
    const jha = doc.rawRecord as DailyJhaRecord;
    const acks = doc.jhaAcks || [];

    return (
      <div className="space-y-4">
        <MetadataCard
          items={[
            { label: "Job / Task Scope", value: jha.title },
            { label: "Lead Supervisor", value: jha.supervisor, accent: "blue" },
            { label: "Worksite Location", value: jha.location || "Nestle Springville" },
            { label: "Current Status", value: jha.status, accent: "emerald" },
          ]}
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <div className="p-4 rounded-sm border border-slate-800 bg-[#0A0C10] space-y-2">
            <span className="block text-[10px] font-black uppercase text-slate-400">
              Required Training
            </span>
            <div className="flex flex-wrap gap-1.5">
              {(jha.training_required || []).length > 0 ? (
                jha.training_required.map((t, idx) => (
                  <span
                    key={idx}
                    className="px-2 py-0.5 text-[10px] font-bold uppercase bg-slate-800 border border-slate-700 text-slate-200 rounded-xs"
                  >
                    {t}
                  </span>
                ))
              ) : (
                <span className="text-xs text-slate-500">Standard Craft Training</span>
              )}
            </div>
          </div>

          <div className="p-4 rounded-sm border border-slate-800 bg-[#0A0C10] space-y-2">
            <span className="block text-[10px] font-black uppercase text-slate-400">
              Permits &amp; Certifications Required
            </span>
            <div className="flex flex-wrap gap-1.5">
              {(jha.permits_required || []).map((p, idx) => (
                <span
                  key={`p-${idx}`}
                  className="px-2 py-0.5 text-[10px] font-bold uppercase bg-amber-500/15 border border-amber-500/40 text-amber-300 rounded-xs"
                >
                  {p}
                </span>
              ))}
              {(jha.certifications_required || []).map((c, idx) => (
                <span
                  key={`c-${idx}`}
                  className="px-2 py-0.5 text-[10px] font-bold uppercase bg-[#117AE0]/15 border border-[#117AE0]/40 text-[#38bdf8] rounded-xs"
                >
                  {c}
                </span>
              ))}
              {(jha.permits_required || []).length === 0 &&
                (jha.certifications_required || []).length === 0 && (
                  <span className="text-xs text-slate-500">Standard Operations</span>
                )}
            </div>
          </div>
        </div>

        {/* WORK STEP SEQUENCE */}
        <div className="p-4 rounded-sm border border-slate-800 bg-[#0A0C10] space-y-3">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <h4 className="text-xs font-black uppercase tracking-wider text-white">
              Job Steps, Potential Hazards &amp; Controls ({jha.steps?.length || 0})
            </h4>
          </div>

          <div className="space-y-2.5">
            {(jha.steps || []).map((step, idx) => (
              <div
                key={step.id || idx}
                className="p-3.5 rounded-sm border border-slate-800 bg-[#131720] space-y-2"
              >
                <div className="flex items-start gap-2.5">
                  <span className="px-2 py-0.5 text-[10px] font-black bg-[#117AE0] text-white rounded-xs shrink-0">
                    STEP {idx + 1}
                  </span>
                  <span className="text-xs font-black uppercase text-white leading-snug">
                    {step.step}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1 text-xs">
                  <div className="p-2.5 rounded-xs bg-red-500/5 border border-red-500/20">
                    <span className="block text-[10px] font-black uppercase text-red-300 mb-0.5">
                      Potential Hazards
                    </span>
                    <p className="text-slate-200 leading-relaxed">{step.hazards}</p>
                  </div>
                  <div className="p-2.5 rounded-xs bg-emerald-500/5 border border-emerald-500/20">
                    <span className="block text-[10px] font-black uppercase text-emerald-300 mb-0.5">
                      Hazard Control Measures
                    </span>
                    <p className="text-slate-200 leading-relaxed">{step.controls}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* CREW ACKNOWLEDGMENT ROSTER */}
        <div className="p-4 rounded-sm border border-slate-800 bg-[#0A0C10] space-y-2.5">
          <h4 className="text-xs font-black uppercase tracking-wider text-white border-b border-slate-800 pb-2">
            Verified Crew &amp; Subcontractor Sign-Offs ({acks.length})
          </h4>
          {acks.length === 0 ? (
            <p className="text-xs text-slate-500 italic py-2">
              No signatures recorded for this JHA prior to today.
            </p>
          ) : (
            <div className="divide-y divide-slate-800 border border-slate-800 rounded-xs bg-[#131720]">
              {acks.map((a, idx) => (
                <div
                  key={a.id || idx}
                  className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs"
                >
                  <span className="font-bold uppercase text-white">
                    {idx + 1}. {a.employee_name}
                  </span>
                  <span className="text-[11px] font-mono text-emerald-400">
                    {a.signed_at
                      ? new Date(a.signed_at).toLocaleString("en-US", {
                          timeZone: "America/Denver",
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : "Verified"}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (doc.docType === "forklifts") {
    const f = doc.rawRecord as ForkTruckInspectionRecord;
    return (
      <div className="space-y-4">
        <MetadataCard
          items={[
            { label: "Certified Operator", value: `${f.operator_name} (${f.operator_initials})` },
            { label: "Unit / Equipment #", value: f.lift_number, accent: "blue" },
            { label: "PIT License Expiration", value: f.license_expiration_date || "On File", accent: "emerald" },
            { label: "Shift Date", value: f.inspection_date },
          ]}
        />
        <ChecklistSection title="Visual Checks (Pre-Start)" items={VISUAL_CHECK_ITEMS} values={f.visual_checks} />
        <ChecklistSection title="Operational Checks (Running)" items={OPERATIONAL_CHECK_ITEMS} values={f.operational_checks} />
        {f.comments && (
          <div className="p-4 rounded-sm border border-slate-800 bg-[#0A0C10]">
            <span className="block text-[10px] font-black uppercase text-slate-400 mb-1">
              Operator / Inspection Notes
            </span>
            <p className="text-xs text-slate-200">{f.comments}</p>
          </div>
        )}
      </div>
    );
  }

  if (doc.docType === "scissor_lifts") {
    const s = doc.rawRecord as ScissorLiftInspectionRecord;
    return (
      <div className="space-y-4">
        <MetadataCard
          items={[
            { label: "Certified Operator", value: `${s.operator_name} (${s.operator_initials})` },
            { label: "Model / Serial #", value: `${s.model} • #${s.serial_number}`, accent: "blue" },
            { label: "Ground Spotter / Watcher", value: s.buddy_name || "Assigned", accent: "emerald" },
            { label: "Shift Date", value: s.inspection_date },
          ]}
        />
        <ChecklistSection title="1. Machine Pre-Start Inspection" items={SCISSOR_EQUIPMENT_CHECKS} values={s.equipment_checks} />
        <ChecklistSection title="2. Workplace Environment Inspection" items={SCISSOR_WORKPLACE_CHECKS} values={s.workplace_checks} />
        <ChecklistSection title="3. Elevation Safety Agreements" items={SCISSOR_ELEVATION_AGREEMENTS} values={s.elevation_agreements} />
        {s.comments && (
          <div className="p-4 rounded-sm border border-slate-800 bg-[#0A0C10]">
            <span className="block text-[10px] font-black uppercase text-slate-400 mb-1">
              Operator / Maintenance Notes
            </span>
            <p className="text-xs text-slate-200">{s.comments}</p>
          </div>
        )}
      </div>
    );
  }

  if (doc.docType === "boom_lifts") {
    const b = doc.rawRecord as BoomLiftInspectionRecord;
    return (
      <div className="space-y-4">
        <MetadataCard
          items={[
            { label: "Certified Operator", value: `${b.operator_name} (${b.operator_initials})` },
            { label: "Model / Serial #", value: `${b.model} • #${b.serial_number}`, accent: "blue" },
            { label: "Ground Watcher", value: b.buddy_name || "Assigned", accent: "emerald" },
            { label: "Shift Date", value: b.inspection_date },
          ]}
        />
        <ChecklistSection title="1. Equipment Pre-Start Checks" items={BOOM_EQUIPMENT_CHECKS} values={b.equipment_checks} />
        <ChecklistSection title="2. Workplace Environment Checks" items={BOOM_WORKPLACE_CHECKS} values={b.workplace_checks} />
        <ChecklistSection title="3. Reach Elevation Agreements" items={BOOM_ELEVATION_AGREEMENTS} values={b.elevation_agreements} />
        {b.comments && (
          <div className="p-4 rounded-sm border border-slate-800 bg-[#0A0C10]">
            <span className="block text-[10px] font-black uppercase text-slate-400 mb-1">
              Operator / Maintenance Notes
            </span>
            <p className="text-xs text-slate-200">{b.comments}</p>
          </div>
        )}
      </div>
    );
  }

  if (doc.docType === "grinders") {
    const g = doc.rawRecord as JhaGrinderInspectionRecord;
    return (
      <div className="space-y-4">
        <MetadataCard
          items={[
            { label: "Overall Shift Status", value: g.overall_status, accent: "emerald" },
            { label: "Last Inspected By", value: g.last_inspected_by_name, accent: "blue" },
            { label: "Inspection Date", value: g.inspection_date },
            { label: "Intervals Logged", value: `${g.windows?.length || 0} Break-Aligned Rounds` },
          ]}
        />
        <div className="p-4 rounded-sm border border-slate-800 bg-[#0A0C10] space-y-2.5">
          <h4 className="text-xs font-black uppercase tracking-wider text-white border-b border-slate-800 pb-2">
            1.5-Hour Break-Aligned Grinder Monitoring Log
          </h4>
          <div className="space-y-2">
            {(g.windows || []).map((w, idx) => (
              <div
                key={idx}
                className="p-3 rounded-xs border border-slate-800 bg-[#131720] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-black text-[#38bdf8] uppercase mr-2">{w.label}</span>
                  <span className="text-slate-300">
                    Guards: <strong>{w.guards_ok ? "OK" : "FAIL"}</strong> • Handle:{" "}
                    <strong>{w.handles_ok ? "OK" : "FAIL"}</strong> • Disc/RPM:{" "}
                    <strong>{w.disc_rpm_ok ? "OK" : "FAIL"}</strong> • Cords/Switch:{" "}
                    <strong>{w.cords_switches_ok ? "OK" : "FAIL"}</strong>
                  </span>
                  <span className="block text-[11px] text-slate-400 mt-0.5">
                    Inspector: {w.inspected_by_name} ({w.inspected_at})
                    {w.remarks ? ` • Note: ${w.remarks}` : ""}
                  </span>
                </div>
                <ReadOnlyStatusBadge value={w.status} />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (doc.docType === "tool_checks") {
    const t = doc.rawRecord as DailyToolInspectionRecord;
    return (
      <div className="space-y-4">
        <MetadataCard
          items={[
            { label: "Craft Employee", value: t.employee_name },
            { label: "Monthly Tape Color Verified", value: t.tape_color_verified || "Verified", accent: "amber" },
            { label: "Tools Inspected", value: `${t.tools_inspected?.length || 0} Items Passed`, accent: "emerald" },
            { label: "Inspection Date", value: t.inspection_date },
          ]}
        />
        <div className="p-4 rounded-sm border border-slate-800 bg-[#0A0C10] space-y-2.5">
          <h4 className="text-xs font-black uppercase tracking-wider text-white border-b border-slate-800 pb-2">
            Verified Hand &amp; Power Tools ({t.tools_inspected?.length || 0})
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {(t.tools_inspected || []).map((tool, idx) => (
              <div
                key={idx}
                className="px-3 py-2 rounded-xs border border-slate-800 bg-[#131720] flex items-center justify-between gap-2 text-xs"
              >
                <span className="font-bold uppercase text-slate-200">{tool}</span>
                <ReadOnlyStatusBadge value="PASS" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (doc.docType === "ladders") {
    const l = doc.rawRecord as LadderInspectionRecord;
    return (
      <div className="space-y-4">
        <MetadataCard
          items={[
            { label: "Inspector", value: `${l.employee_name} (${l.operator_initials})` },
            { label: "Ladder Stencil #", value: `${l.ladder_id_number} (${l.ladder_type.replace("_", " ")})`, accent: "blue" },
            { label: "Work Area", value: l.work_area },
            { label: "Verified Safe", value: l.verified_safe ? "YES" : "NO", accent: "emerald" },
          ]}
        />
        <ChecklistSection title="General Ladder Checks" items={LADDER_GENERAL_ITEMS} values={l.general_checks} />
        {(l.ladder_type === "STEP_LADDER" || l.ladder_type === "COMBINATION") && (
          <ChecklistSection title="Step Ladder Checks" items={STEP_LADDER_ITEMS} values={l.step_ladder_checks} />
        )}
        {(l.ladder_type === "EXTENSION_LADDER" || l.ladder_type === "COMBINATION") && (
          <ChecklistSection title="Extension Ladder Checks" items={EXTENSION_LADDER_ITEMS} values={l.extension_ladder_checks} />
        )}
      </div>
    );
  }

  if (doc.docType === "fall_protection") {
    const fp = doc.rawRecord as FallProtectionRecord;
    return (
      <div className="space-y-4">
        <MetadataCard
          items={[
            { label: "Authorized User", value: `${fp.employee_name} (${fp.operator_initials})` },
            { label: "Equipment / Harness #", value: fp.equipment_number, accent: "blue" },
            { label: "Verified No Defects", value: fp.verified_no_defects ? "YES" : "NO", accent: "emerald" },
            { label: "Inspection Date", value: fp.inspection_date },
          ]}
        />
        <ChecklistSection title="SRL & Lanyard Inspection" items={SRL_CHECK_ITEMS} values={fp.srl_checks} />
        <ChecklistSection title="Full Body Harness Inspection" items={HARNESS_CHECK_ITEMS} values={fp.harness_checks} />
      </div>
    );
  }

  // Risk Prediction Audit
  const rp = doc.rawRecord as RiskPredictionAuditRecord;
  return (
    <div className="space-y-4">
      <MetadataCard
        items={[
          { label: "Audited Employee", value: rp.employee_name },
          { label: "Quality Score", value: rp.audit_quality_score, accent: "emerald" },
          { label: "Specificity Score", value: rp.specificity_score, accent: "blue" },
          { label: "Auditor", value: rp.auditor_name },
        ]}
      />
      <div className="p-4 rounded-sm border border-slate-800 bg-[#0A0C10] space-y-2.5">
        <h4 className="text-xs font-black uppercase tracking-wider text-white border-b border-slate-800 pb-2">
          Risk Prediction Evaluation Breakdown
        </h4>
        {[
          { label: "Eliminate Hazard Identification", status: rp.eliminate_hazard_status, notes: rp.eliminate_hazard_notes },
          { label: "Additional Thoughts / Controls", status: rp.additional_thoughts_status, notes: rp.additional_thoughts_notes },
          { label: "REACT Prompt Quality", status: rp.react_prompt_status, notes: rp.react_prompt_notes },
        ].map((row, idx) => (
          <div key={idx} className="p-3 rounded-xs border border-slate-800 bg-[#131720] space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-black uppercase text-white">{row.label}</span>
              <ReadOnlyStatusBadge value={row.status} />
            </div>
            {row.notes && <p className="text-xs text-slate-300">{row.notes}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}
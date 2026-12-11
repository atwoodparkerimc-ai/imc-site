import { getSiteDateStr, getSiteMonthStartStr, formatSiteDateTime } from "@/lib/time/siteTime";
// lib/db/clientOperations.ts
import { SupabaseClient } from "@supabase/supabase-js";
import {
  DailyJhaRecord,
  JhaAcknowledgmentRecord,
  DailyToolInspectionRecord,
} from "@/lib/db/operations";
import {
  JhaGrinderInspectionRecord,
} from "@/lib/db/grinderInspectionOperations";
import {
  RiskPredictionAuditRecord,
} from "@/lib/db/riskPredictionOperations";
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

export type ClientDocType =
  | "jhas"
  | "grinders"
  | "tool_checks"
  | "forklifts"
  | "scissor_lifts"
  | "boom_lifts"
  | "ladders"
  | "fall_protection"
  | "risk_predictions";

export const CLIENT_DOC_TYPE_LABELS: Record<ClientDocType, string> = {
  jhas: "Job Hazard Analysis (JHA)",
  grinders: "Portable Grinder Shift Audit",
  tool_checks: "Hand & Power Tool Inspection (5959)",
  forklifts: "Forklift / PIT Daily Inspection",
  scissor_lifts: "Scissor Lift Pre-Start Inspection",
  boom_lifts: "Boom Lift Pre-Work Inspection",
  ladders: "Ladder Pre-Use Inspection",
  fall_protection: "Fall Protection Harness & SRL Check",
  risk_predictions: "Monthly Risk Prediction Audit",
};

export interface ClientDocumentFiling {
  id?: string;
  doc_type: ClientDocType;
  source_record_id: string;
  doc_date: string;
  doc_title: string;
  is_filed: boolean;
  nestle_reference: string;
  notes: string;
  filed_by_id?: string | null;
  filed_by_name?: string;
  filed_at?: string;
  updated_at?: string;
}

export interface ClientNormalizedDocument {
  bridgeRefNumber?: string;
  jhaId?: string | null;
  linkedJhaIds?: string[];
  key: string; // `${docType}:${sourceId}`
  docType: ClientDocType;
  docTypeLabel: string;
  sourceId: string;
  date: string; // YYYY-MM-DD
  title: string;
  subtitle: string;
  submittedBy: string;
  rosterCount?: number;
  rawRecord: any;
  jhaAcks?: JhaAcknowledgmentRecord[];
  filing: ClientDocumentFiling | null;
  hostLiveMode?: boolean;
}

export interface ClientActivityLogRecord {
  id: string;
  user_id: string | null;
  user_name: string;
  user_email: string;
  action_type: string;
  doc_type: string | null;
  source_record_id: string | null;
  doc_title: string | null;
  details: string;
  created_at: string;
}

/**
 * Returns current YYYY-MM-DD in the facility's local timezone.
 * All daily client visibility requires doc_date < getMountainTodayDateStr().
 */
export function getMountainTodayDateStr(siteLocation: string = "Nestle Springville"): string {
  return getSiteDateStr(siteLocation);
}

/**
 * Returns YYYY-MM-01 for the current month in the facility's local timezone.
 * Monthly Risk Prediction Audits require audit_date < getMountainCurrentMonthStartStr().
 */
export function getMountainCurrentMonthStartStr(siteLocation: string = "Nestle Springville"): string {
  return getSiteMonthStartStr(siteLocation);
}

/**
 * Logs client actions for Super Admin audit visibility.
 */
export async function logClientActivity(
  supabase: SupabaseClient,
  payload: {
    userId: string;
    userName: string;
    userEmail?: string;
    actionType:
      | "LOGIN"
      | "VIEW_DIGITAL"
      | "VIEW_PDF"
      | "COPY_FULL_FORM"
      | "UPDATE_FILING"
      | "PRINT_BINDER"
      | "SAFETY_MEETING_OBSERVER";
    docType?: string;
    sourceRecordId?: string;
    docTitle?: string;
    details?: string;
  }
): Promise<void> {
  try {
    await supabase.from("client_activity_logs").insert({
      user_id: payload.userId,
      user_name: payload.userName,
      user_email: payload.userEmail || "",
      action_type: payload.actionType,
      doc_type: payload.docType || null,
      source_record_id: payload.sourceRecordId || null,
      doc_title: payload.docTitle || null,
      details: payload.details || "",
    });
  } catch (err) {
    console.warn("Non-blocking client activity log notice:", err);
  }
}

/**
 * Fetches all completed past-day documents (strictly before 12:00 AM Mountain Time today)
 * and prior-month Risk Prediction Audits for Nestle Springville, joined with shared filing statuses.
 */
/**
 * Reads global Host portal time-hold override from Supabase.
 * Defaults to false (standard 12:00 AM daily & prior-month Risk Prediction hold active).
 */
export async function getHostLiveDataEnabled(
  supabase: SupabaseClient
): Promise<boolean> {
  try {
    const { data, error } = await supabase
      .from("host_portal_settings")
      .select("host_live_data_enabled")
      .eq("id", "global")
      .maybeSingle();

    if (error || !data) return false;
    return Boolean(data.host_live_data_enabled);
  } catch {
    return false;
  }
}

/**
 * Updates global Host portal time-hold override (Super-Admin-only via RLS).
 */
export async function setHostLiveDataEnabled(
  supabase: SupabaseClient,
  enabled: boolean,
  userId?: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const { error } = await supabase
      .from("host_portal_settings")
      .upsert(
        {
          id: "global",
          host_live_data_enabled: enabled,
          updated_by: userId || null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" }
      );

    if (error) return { success: false, error: error.message };
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to update setting." };
  }
}

export async function fetchClientPortalDocuments(supabase: SupabaseClient, siteLocation: string = "Nestle Springville"): Promise<ClientNormalizedDocument[]> { const cleanSite = (siteLocation || "Nestle Springville").trim(); const locPattern = `%${cleanSite}%`;
  const todayMt = getSiteDateStr(locPattern);
  const currentMonthStartMt = getSiteMonthStartStr(locPattern);
  const hostLiveEnabled = await getHostLiveDataEnabled(supabase);

  const jhasQuery = supabase
    .from("daily_jhas")
    .select("*, host_permit_packets(*)")
    .ilike("location", locPattern)
    .not("host_packet_id", "is", null);

  if (!hostLiveEnabled) {
    jhasQuery.lt("date", todayMt);
  }
  jhasQuery.order("date", { ascending: false });

  const buildDailyTableQuery = (table: string, dateCol: string) => {
    const q = supabase.from(table).select("*").ilike("location", locPattern);
    if (!hostLiveEnabled) q.lt(dateCol, todayMt);
    return q.order(dateCol, { ascending: false });
  };

  const riskQuery = supabase
    .from("risk_prediction_audits")
    .select("*")
    .ilike("audited_location", locPattern);
  if (!hostLiveEnabled) {
    riskQuery.lt("audit_date", currentMonthStartMt);
  }
  riskQuery.order("audit_date", { ascending: false });

  const [
    jhasRes,
    acksRes,
    grindersRes,
    toolsRes,
    forkliftsRes,
    scissorsRes,
    boomsRes,
    laddersRes,
    fallRes,
    riskRes,
    filingsRes,
    signoffsRes,
  ] = await Promise.all([
    jhasQuery,
    supabase
      .from("jha_acknowledgments")
      .select("*")
      .ilike("location", locPattern)
      .order("signed_at", { ascending: true }),
    buildDailyTableQuery("jha_grinder_inspections", "inspection_date"),
    buildDailyTableQuery("daily_tool_inspections", "inspection_date"),
    buildDailyTableQuery("daily_fork_truck_inspections", "inspection_date"),
    buildDailyTableQuery("daily_scissor_lift_inspections", "inspection_date"),
    buildDailyTableQuery("daily_boom_lift_inspections", "inspection_date"),
    buildDailyTableQuery("daily_ladder_inspections", "inspection_date"),
    buildDailyTableQuery("daily_fall_protection_inspections", "inspection_date"),
    riskQuery,
    supabase
      .from("client_document_filings")
      .select("*"),
    supabase
      .from("jha_packet_signoffs")
      .select("*"),
  ]);

  // Build shared filing lookup map & active IMC supervisor signoffs map
  const filingMap = new Map<string, ClientDocumentFiling>();
  ((filingsRes.data as ClientDocumentFiling[]) || []).forEach((f) => {
    filingMap.set(`${f.doc_type}:${f.source_record_id}`, f);
  });

  const signoffMap = new Map<string, any>();
  ((signoffsRes.data as any[]) || []).forEach((s) => {
    signoffMap.set(s.jha_id, s);
  });

  // Group JHA acknowledgments (only acknowledgments signed before today MT)
  const acksByJha = new Map<string, JhaAcknowledgmentRecord[]>();
  ((acksRes.data as JhaAcknowledgmentRecord[]) || []).forEach((ack) => {
    const ackDateMt = ack.signed_at ? getSiteDateStr(cleanSite, ack.signed_at) : "";
    if (!hostLiveEnabled && ackDateMt && ackDateMt >= todayMt) return;
    if (!acksByJha.has(ack.jha_id)) acksByJha.set(ack.jha_id, []);
    acksByJha.get(ack.jha_id)!.push(ack);
  });

  const normalized: ClientNormalizedDocument[] = [];

  // 1. JHAs
  ((jhasRes.data as any[]) || []).forEach((jha) => {
    const acks = acksByJha.get(jha.id) || [];
    const key = `jhas:${jha.id}`;
    jha._packetSignoff = signoffMap.get(jha.id) || null;
    normalized.push({
      key,
      bridgeRefNumber: (jha as any).bridge_ref_number || "JHA-LEGACY",
      jhaId: jha.id,
      docType: "jhas",
      docTypeLabel: CLIENT_DOC_TYPE_LABELS.jhas,
      sourceId: jha.id,
      date: jha.date,
      title: jha.title,
      subtitle: `Supervisor: ${jha.supervisor} • ${jha.steps?.length || 0} Steps • ${acks.length} Crew Sign-Offs`,
      submittedBy: jha.supervisor,
      rosterCount: acks.length,
      rawRecord: jha,
      jhaAcks: acks,
      filing: filingMap.get(key) || null,
    });
  });

  // 2. Grinder Audits
  const jhaTitleMap = new Map<string, string>();
  ((jhasRes.data as DailyJhaRecord[]) || []).forEach((j) => jhaTitleMap.set(j.id, j.title));

  ((grindersRes.data as JhaGrinderInspectionRecord[]) || []).forEach((g) => {
    const sourceId = g.id || `${g.jha_id}_${g.inspection_date}`;
    const key = `grinders:${sourceId}`;
    const linkedJhaTitle = jhaTitleMap.get(g.jha_id);
    normalized.push({
      key,
      bridgeRefNumber: (g as any).bridge_ref_number || "GA-LEGACY",
      jhaId: g.jha_id || null,
      docType: "grinders",
      docTypeLabel: CLIENT_DOC_TYPE_LABELS.grinders,
      sourceId,
      date: g.inspection_date,
      title: linkedJhaTitle ? `Grinder Log — ${linkedJhaTitle}` : `Grinder Audit (${g.inspection_date})`,
      subtitle: `Status: ${g.overall_status} • ${g.windows?.length || 0} Shift Windows • Inspector: ${g.last_inspected_by_name}`,
      submittedBy: g.last_inspected_by_name,
      rawRecord: g,
      filing: filingMap.get(key) || null,
    });
  });

  // 3. Tool Checks
  ((toolsRes.data as DailyToolInspectionRecord[]) || []).forEach((t) => {
    const key = `tool_checks:${t.id}`;
    normalized.push({
      key,
      bridgeRefNumber: (t as any).bridge_ref_number || "TC-LEGACY",
      jhaId: (t as any).jha_id || null,
      linkedJhaIds: Array.isArray((t as any).linked_jha_ids) ? (t as any).linked_jha_ids : ((t as any).jha_id ? [(t as any).jha_id] : []),
      docType: "tool_checks",
      docTypeLabel: CLIENT_DOC_TYPE_LABELS.tool_checks,
      sourceId: t.id,
      date: t.inspection_date,
      title: `Tool Inspection — ${t.employee_name}`,
      subtitle: `${t.tools_inspected?.length || 0} Tools Verified • Tape: ${t.tape_color_verified || "N/A"}`,
      submittedBy: t.employee_name,
      rawRecord: t,
      filing: filingMap.get(key) || null,
    });
  });

  // 4. Forklifts
  ((forkliftsRes.data as ForkTruckInspectionRecord[]) || []).forEach((f) => {
    const sourceId = f.id || `${f.employee_id}_${f.inspection_date}_${f.lift_number}`;
    const key = `forklifts:${sourceId}`;
    normalized.push({
      key,
      bridgeRefNumber: (f as any).bridge_ref_number || "FL-LEGACY",
      jhaId: (f as any).jha_id || null,
      linkedJhaIds: Array.isArray((f as any).linked_jha_ids) ? (f as any).linked_jha_ids : ((f as any).jha_id ? [(f as any).jha_id] : []),
      docType: "forklifts",
      docTypeLabel: CLIENT_DOC_TYPE_LABELS.forklifts,
      sourceId,
      date: f.inspection_date,
      title: `Forklift #${f.lift_number} — ${f.operator_name}`,
      subtitle: `License Exp: ${f.license_expiration_date || "On File"} • Initials: ${f.operator_initials}`,
      submittedBy: f.operator_name,
      rawRecord: f,
      filing: filingMap.get(key) || null,
    });
  });

  // 5. Scissor Lifts
  ((scissorsRes.data as ScissorLiftInspectionRecord[]) || []).forEach((s) => {
    const sourceId = s.id || `${s.employee_id}_${s.inspection_date}_${s.serial_number}`;
    const key = `scissor_lifts:${sourceId}`;
    normalized.push({
      key,
      bridgeRefNumber: (s as any).bridge_ref_number || "SL-LEGACY",
      jhaId: (s as any).jha_id || null,
      linkedJhaIds: Array.isArray((s as any).linked_jha_ids) ? (s as any).linked_jha_ids : ((s as any).jha_id ? [(s as any).jha_id] : []),
      docType: "scissor_lifts",
      docTypeLabel: CLIENT_DOC_TYPE_LABELS.scissor_lifts,
      sourceId,
      date: s.inspection_date,
      title: `Scissor Lift ${s.model} (#${s.serial_number}) — ${s.operator_name}`,
      subtitle: `Spotter: ${s.buddy_name || "Assigned"} • Initials: ${s.operator_initials}`,
      submittedBy: s.operator_name,
      rawRecord: s,
      filing: filingMap.get(key) || null,
    });
  });

  // 6. Boom Lifts
  ((boomsRes.data as BoomLiftInspectionRecord[]) || []).forEach((b) => {
    const sourceId = b.id || `${b.employee_id}_${b.inspection_date}_${b.serial_number}`;
    const key = `boom_lifts:${sourceId}`;
    normalized.push({
      key,
      bridgeRefNumber: (b as any).bridge_ref_number || "BL-LEGACY",
      jhaId: (b as any).jha_id || null,
      linkedJhaIds: Array.isArray((b as any).linked_jha_ids) ? (b as any).linked_jha_ids : ((b as any).jha_id ? [(b as any).jha_id] : []),
      docType: "boom_lifts",
      docTypeLabel: CLIENT_DOC_TYPE_LABELS.boom_lifts,
      sourceId,
      date: b.inspection_date,
      title: `Boom Lift ${b.model} (#${b.serial_number}) — ${b.operator_name}`,
      subtitle: `Watcher: ${b.buddy_name || "Assigned"} • Initials: ${b.operator_initials}`,
      submittedBy: b.operator_name,
      rawRecord: b,
      filing: filingMap.get(key) || null,
    });
  });

  // 7. Ladders
  ((laddersRes.data as LadderInspectionRecord[]) || []).forEach((l) => {
    const sourceId = l.id || `${l.employee_id}_${l.inspection_date}_${l.ladder_id_number}`;
    const key = `ladders:${sourceId}`;
    normalized.push({
      key,
      bridgeRefNumber: (l as any).bridge_ref_number || "LI-LEGACY",
      jhaId: (l as any).jha_id || null,
      linkedJhaIds: Array.isArray((l as any).linked_jha_ids) ? (l as any).linked_jha_ids : ((l as any).jha_id ? [(l as any).jha_id] : []),
      docType: "ladders",
      docTypeLabel: CLIENT_DOC_TYPE_LABELS.ladders,
      sourceId,
      date: l.inspection_date,
      title: `Ladder #${l.ladder_id_number} (${l.ladder_type.replace("_", " ")})`,
      subtitle: `Area: ${l.work_area} • Inspector: ${l.employee_name}`,
      submittedBy: l.employee_name,
      rawRecord: l,
      filing: filingMap.get(key) || null,
    });
  });

  // 8. Fall Protection
  ((fallRes.data as FallProtectionRecord[]) || []).forEach((fp) => {
    const sourceId = fp.id || `${fp.employee_id}_${fp.inspection_date}_${fp.equipment_number}`;
    const key = `fall_protection:${sourceId}`;
    normalized.push({
      key,
      bridgeRefNumber: (fp as any).bridge_ref_number || "FP-LEGACY",
      jhaId: (fp as any).jha_id || null,
      linkedJhaIds: Array.isArray((fp as any).linked_jha_ids) ? (fp as any).linked_jha_ids : ((fp as any).jha_id ? [(fp as any).jha_id] : []),
      docType: "fall_protection",
      docTypeLabel: CLIENT_DOC_TYPE_LABELS.fall_protection,
      sourceId,
      date: fp.inspection_date,
      title: `Harness / SRL #${fp.equipment_number} — ${fp.employee_name}`,
      subtitle: `No Defects Verified: ${fp.verified_no_defects ? "YES" : "NO"} • Initials: ${fp.operator_initials}`,
      submittedBy: fp.employee_name,
      rawRecord: fp,
      filing: filingMap.get(key) || null,
    });
  });

  // 9. Risk Prediction Audits (Prior Months Only)
  ((riskRes.data as RiskPredictionAuditRecord[]) || []).forEach((rp) => {
    const key = `risk_predictions:${rp.id}`;
    normalized.push({
      key,
      bridgeRefNumber: (rp as any).bridge_ref_number || "RP-LEGACY",
      jhaId: null,
      docType: "risk_predictions",
      docTypeLabel: CLIENT_DOC_TYPE_LABELS.risk_predictions,
      sourceId: rp.id,
      date: rp.audit_date,
      title: `Risk Prediction Audit — ${rp.employee_name}`,
      subtitle: `Quality: ${rp.audit_quality_score} • Auditor: ${rp.auditor_name}`,
      submittedBy: rp.auditor_name,
      rawRecord: rp,
      filing: filingMap.get(key) || null,
    });
  });

  // Sort newest date first
  const releasedJhaIds = new Set(
    normalized.filter((d) => d.docType === "jhas").map((d) => d.sourceId)
  );

  const hostVisibleDocs = normalized.filter((doc) => {
    if (doc.docType === "jhas") return true;
    if (doc.docType === "risk_predictions") return true;
    if (String(doc.rawRecord?.assignment_status || "").toUpperCase() === "STANDALONE_APPROVED") return true;

    const candidateJhaIds = Array.from(
      new Set([
        ...(doc.linkedJhaIds || []),
        ...(doc.jhaId ? [doc.jhaId] : []),
      ])
    );
    return candidateJhaIds.some((id) => releasedJhaIds.has(id));
  });

  hostVisibleDocs.forEach((doc) => {
    doc.hostLiveMode = hostLiveEnabled;
  });
  hostVisibleDocs.sort((a, b) => b.date.localeCompare(a.date));
  return hostVisibleDocs;
}

/**
 * Shared upsert for Nestle filing status & reference numbers.
 * Accessible and editable by all Nestle reps.
 */
export async function upsertClientDocumentFiling(
  supabase: SupabaseClient,
  payload: {
    docType: ClientDocType;
    sourceRecordId: string;
    docDate: string;
    docTitle: string;
    isFiled: boolean;
    nestleReference: string;
    notes: string;
    userId: string;
    userName: string;
  }
): Promise<{ success: boolean; data?: ClientDocumentFiling; error?: string }> {
  try {
    const nowIso = new Date().toISOString();
    const { data, error } = await supabase
      .from("client_document_filings")
      .upsert(
        {
          doc_type: payload.docType,
          source_record_id: payload.sourceRecordId,
          doc_date: payload.docDate,
          doc_title: payload.docTitle,
          is_filed: payload.isFiled,
          nestle_reference: payload.nestleReference.trim(),
          notes: payload.notes.trim(),
          filed_by_id: payload.userId,
          filed_by_name: payload.userName,
          filed_at: nowIso,
          updated_at: nowIso,
        },
        { onConflict: "doc_type,source_record_id" }
      )
      .select("*")
      .single();

    if (error) return { success: false, error: error.message };
    return { success: true, data: data as ClientDocumentFiling };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to update filing status." };
  }
}

/**
 * Generates the FULL plain-text representation of any IMC form for 1-click copy/paste into Nestle's system.
 */
export function formatClientDocumentFullText(doc: ClientNormalizedDocument): string {
  const lines: string[] = [
    "============================================================",
    `INTERWEST MECHANICAL CONTRACTORS (IMC) — ${doc.docTypeLabel.toUpperCase()}`,
    `Facility: Nestle Springville | Date: ${doc.date}`,
    "============================================================",
    "",
  ];

  if (doc.docType === "jhas") {
    const jha = doc.rawRecord as DailyJhaRecord;
    const acks = doc.jhaAcks || [];
    lines.push(`JOB / TASK TITLE: ${jha.title}`);
    lines.push(`LEAD SUPERVISOR: ${jha.supervisor}`);
    lines.push(`STATUS: ${jha.status}`);
    lines.push(`REQUIRED TRAINING: ${(jha.training_required || []).join(", ") || "Standard Craft Training"}`);
    lines.push(`PERMITS REQUIRED: ${(jha.permits_required || []).join(", ") || "Standard Operations"}`);
    lines.push(`EQUIPMENT & TOOLS: ${(jha.equipment_used || []).join(", ") || "Hand Tools"}`);
    lines.push(`CERTIFICATIONS: ${(jha.certifications_required || []).join(", ") || "Standard Craft"}`);
    lines.push("");
    lines.push("--- JOB STEPS, POTENTIAL HAZARDS & CONTROL MEASURES ---");
    (jha.steps || []).forEach((s, idx) => {
      lines.push(`Step ${idx + 1}: ${s.step}`);
      lines.push(`  • Potential Hazards: ${s.hazards}`);
      lines.push(`  • Control Measures: ${s.controls}`);
    });
    lines.push("");
    lines.push(`--- CREW & SUBCONTRACTOR SIGN-IN ROSTER (${acks.length} SIGNED) ---`);
    if (acks.length === 0) {
      lines.push("No signatures recorded.");
    } else {
      acks.forEach((a, idx) => {
        const ts = a.signed_at ? formatSiteDateTime(a.signed_at, doc.rawRecord?.location || "Nestle Springville") : "";
        lines.push(`${idx + 1}. ${a.employee_name} — Signed: ${ts}`);
      });
    }
  } else if (doc.docType === "grinders") {
    const g = doc.rawRecord as JhaGrinderInspectionRecord;
    lines.push(`OVERALL STATUS: ${g.overall_status}`);
    lines.push(`LAST INSPECTED BY: ${g.last_inspected_by_name}`);
    lines.push("");
    lines.push("--- SHIFT WINDOW INSPECTIONS ---");
    (g.windows || []).forEach((w) => {
      lines.push(
        `[${w.label}] Status: ${w.status} | Guards: ${w.guards_ok ? "OK" : "FAIL"} | Handles: ${
          w.handles_ok ? "OK" : "FAIL"
        } | Disc RPM: ${w.disc_rpm_ok ? "OK" : "FAIL"} | Cords/Switches: ${
          w.cords_switches_ok ? "OK" : "FAIL"
        } | Inspector: ${w.inspected_by_name} (${w.inspected_at})${w.remarks ? ` | Remarks: ${w.remarks}` : ""}`
      );
    });
  } else if (doc.docType === "tool_checks") {
    const t = doc.rawRecord as DailyToolInspectionRecord;
    lines.push(`EMPLOYEE: ${t.employee_name}`);
    lines.push(`MONTHLY TAPE VERIFIED: ${t.tape_color_verified || "N/A"}`);
    lines.push(`SIGNED AT: ${t.signed_at ? formatSiteDateTime(t.signed_at, t.location) : t.inspection_date}`);
    lines.push("");
    lines.push(`--- INSPECTED TOOLS (${t.tools_inspected?.length || 0} ITEMS — PASSED) ---`);
    (t.tools_inspected || []).forEach((tool, idx) => {
      lines.push(`${idx + 1}. ${tool}`);
    });
  } else if (doc.docType === "forklifts") {
    const f = doc.rawRecord as ForkTruckInspectionRecord;
    lines.push(`OPERATOR: ${f.operator_name} (Initials: ${f.operator_initials})`);
    lines.push(`FORKLIFT / PIT UNIT #: ${f.lift_number}`);
    lines.push(`LICENSE EXPIRATION: ${f.license_expiration_date || "Current On File"}`);
    lines.push(`HAZARD AWARENESS: ${f.aware_hazards ? "YES" : "NO"} | NO HORSEPLAY: ${f.no_horseplay ? "YES" : "NO"}`);
    lines.push("");
    lines.push("--- VISUAL CHECKS ---");
    VISUAL_CHECK_ITEMS.forEach((item) => {
      lines.push(`• ${item.label}: ${f.visual_checks?.[item.id] || "N/A"}`);
    });
    lines.push("");
    lines.push("--- OPERATIONAL CHECKS ---");
    OPERATIONAL_CHECK_ITEMS.forEach((item) => {
      lines.push(`• ${item.label}: ${f.operational_checks?.[item.id] || "N/A"}`);
    });
    if (f.comments) lines.push(`\nCOMMENTS: ${f.comments}`);
  } else if (doc.docType === "scissor_lifts") {
    const s = doc.rawRecord as ScissorLiftInspectionRecord;
    lines.push(`OPERATOR: ${s.operator_name} (Initials: ${s.operator_initials})`);
    lines.push(`MODEL: ${s.model} | SERIAL #: ${s.serial_number}`);
    lines.push(`LICENSE EXPIRATION: ${s.license_expiration_date || "On File"}`);
    lines.push(`GROUND SPOTTER / BUDDY: ${s.buddy_name || "N/A"} (Exp: ${s.buddy_license_expiration || "On File"})`);
    lines.push("");
    lines.push("--- EQUIPMENT CHECKS ---");
    SCISSOR_EQUIPMENT_CHECKS.forEach((item) => {
      lines.push(`• ${item.label}: ${s.equipment_checks?.[item.id] || "N/A"}`);
    });
    lines.push("");
    lines.push("--- WORKPLACE CHECKS ---");
    SCISSOR_WORKPLACE_CHECKS.forEach((item) => {
      lines.push(`• ${item.label}: ${s.workplace_checks?.[item.id] || "N/A"}`);
    });
    lines.push("");
    lines.push("--- ELEVATION AGREEMENTS ---");
    SCISSOR_ELEVATION_AGREEMENTS.forEach((item) => {
      lines.push(`• ${item.label}: ${s.elevation_agreements?.[item.id] || "N/A"}`);
    });
    if (s.comments) lines.push(`\nCOMMENTS: ${s.comments}`);
  } else if (doc.docType === "boom_lifts") {
    const b = doc.rawRecord as BoomLiftInspectionRecord;
    lines.push(`OPERATOR: ${b.operator_name} (Initials: ${b.operator_initials})`);
    lines.push(`MODEL: ${b.model} | SERIAL #: ${b.serial_number}`);
    lines.push(`LICENSE EXPIRATION: ${b.license_expiration_date || "On File"}`);
    lines.push(`GROUND WATCHER: ${b.buddy_name || "N/A"} (Exp: ${b.buddy_license_expiration || "On File"})`);
    lines.push("");
    lines.push("--- EQUIPMENT CHECKS ---");
    BOOM_EQUIPMENT_CHECKS.forEach((item) => {
      lines.push(`• ${item.label}: ${b.equipment_checks?.[item.id] || "N/A"}`);
    });
    lines.push("");
    lines.push("--- WORKPLACE CHECKS ---");
    BOOM_WORKPLACE_CHECKS.forEach((item) => {
      lines.push(`• ${item.label}: ${b.workplace_checks?.[item.id] || "N/A"}`);
    });
    lines.push("");
    lines.push("--- REACH ELEVATION AGREEMENTS ---");
    BOOM_ELEVATION_AGREEMENTS.forEach((item) => {
      lines.push(`• ${item.label}: ${b.elevation_agreements?.[item.id] || "N/A"}`);
    });
    if (b.comments) lines.push(`\nCOMMENTS: ${b.comments}`);
  } else if (doc.docType === "ladders") {
    const l = doc.rawRecord as LadderInspectionRecord;
    lines.push(`INSPECTOR: ${l.employee_name} (Initials: ${l.operator_initials})`);
    lines.push(`LADDER STENCIL #: ${l.ladder_id_number} | TYPE: ${l.ladder_type}`);
    lines.push(`WORK AREA: ${l.work_area}`);
    lines.push(`ASSIGNED CREW: ${(l.worker_names || []).join(", ") || l.employee_name}`);
    lines.push(`VERIFIED SAFE: ${l.verified_safe ? "YES" : "NO"}`);
    lines.push("");
    lines.push("--- GENERAL CHECKS ---");
    LADDER_GENERAL_ITEMS.forEach((item) => {
      lines.push(`• ${item.label}: ${l.general_checks?.[item.id] || "N/A"}`);
    });
    if (l.ladder_type === "STEP_LADDER" || l.ladder_type === "COMBINATION") {
      lines.push("");
      lines.push("--- STEP LADDER CHECKS ---");
      STEP_LADDER_ITEMS.forEach((item) => {
        lines.push(`• ${item.label}: ${l.step_ladder_checks?.[item.id] || "N/A"}`);
      });
    }
    if (l.ladder_type === "EXTENSION_LADDER" || l.ladder_type === "COMBINATION") {
      lines.push("");
      lines.push("--- EXTENSION LADDER CHECKS ---");
      EXTENSION_LADDER_ITEMS.forEach((item) => {
        lines.push(`• ${item.label}: ${l.extension_ladder_checks?.[item.id] || "N/A"}`);
      });
    }
    if (l.comments) lines.push(`\nCOMMENTS: ${l.comments}`);
  } else if (doc.docType === "fall_protection") {
    const fp = doc.rawRecord as FallProtectionRecord;
    lines.push(`EMPLOYEE: ${fp.employee_name} (Initials: ${fp.operator_initials})`);
    lines.push(`EQUIPMENT / HARNESS #: ${fp.equipment_number}`);
    lines.push(`VERIFIED NO DEFECTS: ${fp.verified_no_defects ? "YES" : "NO"}`);
    lines.push("");
    lines.push("--- SRL & LANYARD CHECKS ---");
    SRL_CHECK_ITEMS.forEach((item) => {
      lines.push(`• ${item.label}: ${fp.srl_checks?.[item.id] || "N/A"}`);
    });
    lines.push("");
    lines.push("--- FULL BODY HARNESS CHECKS ---");
    HARNESS_CHECK_ITEMS.forEach((item) => {
      lines.push(`• ${item.label}: ${fp.harness_checks?.[item.id] || "N/A"}`);
    });
    if (fp.comments) lines.push(`\nCOMMENTS: ${fp.comments}`);
  } else if (doc.docType === "risk_predictions") {
    const rp = doc.rawRecord as RiskPredictionAuditRecord;
    lines.push(`AUDITED EMPLOYEE: ${rp.employee_name}`);
    lines.push(`AUDITOR: ${rp.auditor_name}`);
    lines.push(`TARGET WORK DATE: ${rp.target_work_date} | AUDIT DATE: ${rp.audit_date}`);
    lines.push(`OVERALL AUDIT QUALITY SCORE: ${rp.audit_quality_score}`);
    lines.push(`SPECIFICITY SCORE: ${rp.specificity_score}`);
    lines.push(`ELIMINATE HAZARD STATUS: ${rp.eliminate_hazard_status}${rp.eliminate_hazard_notes ? ` (${rp.eliminate_hazard_notes})` : ""}`);
    lines.push(`ADDITIONAL THOUGHTS STATUS: ${rp.additional_thoughts_status}${rp.additional_thoughts_notes ? ` (${rp.additional_thoughts_notes})` : ""}`);
    lines.push(`REACT PROMPT STATUS: ${rp.react_prompt_status}${rp.react_prompt_notes ? ` (${rp.react_prompt_notes})` : ""}`);
    lines.push(`STRENGTHS: ${rp.strengths_notes || "None noted"}`);
    lines.push(`IMPROVEMENTS: ${rp.improvements_notes || "None noted"}`);
    lines.push(`COACHING COMPLETED: ${rp.coaching_completed ? "YES" : "NO"} | RE-AUDIT SCHEDULED: ${rp.re_audit_scheduled ? "YES" : "NO"}`);
  }

  return lines.join("\n");
}

export function parsePermitReferences(raw: string | string[] | null | undefined): string[] {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : String(raw).split(/[\n,|;]+/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const clean = String(item || "").trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out;
}

export function formatPermitReferences(refs: string[]): string {
  return parsePermitReferences(refs).join(", ");
}

export interface ClientJobPacketGroup {
  packetId: string;
  bridgeRefNumber: string;
  date: string;
  title: string;
  supervisor: string;
  jhaStatus: string;
  reopenReason: string;
  reopenedByName: string;
  reopenedAt: string;
  imcSignoff: {
    signedOffByName: string;
    signedOffAt: string;
    status: string;
  } | null;
  jhaDoc: ClientNormalizedDocument;
  children: ClientNormalizedDocument[];
  allDocs: ClientNormalizedDocument[];
  totalCount: number;
  filedCount: number;
  unfiledCount: number;
  isPartiallyFiled: boolean;
  isFullyFiled: boolean;
  sharedReference: string;
  sharedReferences: string[];
}

export function buildClientJobPackets(docs: ClientNormalizedDocument[]): {
  packets: ClientJobPacketGroup[];
  standaloneDocs: ClientNormalizedDocument[];
} {
  const jhaDocs = docs.filter((d) => d.docType === "jhas");
  const nonJhaDocs = docs.filter((d) => d.docType !== "jhas");

  const childrenByJhaId = new Map<string, ClientNormalizedDocument[]>();
  const standaloneDocs: ClientNormalizedDocument[] = [];

  // Group verified JHAs by host_packet_id so 4 linked JHAs render as ONE unified Host Permit Packet
  const jhasByHostPacket = new Map<string, ClientNormalizedDocument[]>();
  for (const jhaDoc of jhaDocs) {
    const hpId = jhaDoc.rawRecord?.host_packet_id || jhaDoc.sourceId;
    const list = jhasByHostPacket.get(hpId) || [];
    list.push(jhaDoc);
    jhasByHostPacket.set(hpId, list);
  }

  const riskPredictionsByMonth = new Map<string, ClientNormalizedDocument[]>();
  const standaloneByMonth = new Map<string, ClientNormalizedDocument[]>();
  const validJhaIdSet = new Set(jhaDocs.map((j) => j.sourceId));
  for (const item of nonJhaDocs) {
    if (item.docType === "risk_predictions") {
      const monthKey = (item.date || "").slice(0, 7) || "UNKNOWN";
      const list = riskPredictionsByMonth.get(monthKey) || [];
      list.push(item);
      riskPredictionsByMonth.set(monthKey, list);
      continue;
    }
    const candidateIds = Array.from(
      new Set([
        ...(item.linkedJhaIds || []),
        ...(item.jhaId ? [item.jhaId] : []),
      ])
    ).filter((id) => validJhaIdSet.has(id));

    if (candidateIds.length > 0) {
      for (const targetJhaId of candidateIds) {
        const list = childrenByJhaId.get(targetJhaId) || [];
        list.push(item);
        childrenByJhaId.set(targetJhaId, list);
      }
    } else if (
      String(item.rawRecord?.assignment_status || "").toUpperCase() === "STANDALONE_APPROVED"
    ) {
      const monthKey = (item.date || "").slice(0, 7) || "UNKNOWN";
      const list = standaloneByMonth.get(monthKey) || [];
      list.push(item);
      standaloneByMonth.set(monthKey, list);
    }
  }

  const packets: ClientJobPacketGroup[] = Array.from(jhasByHostPacket.entries()).map(
    ([hostPacketId, groupJhaDocs]) => {
      const primaryJhaDoc = groupJhaDocs[0];
      const rawJha = primaryJhaDoc.rawRecord || {};
      const hostMeta = rawJha.host_permit_packets || null;

      // Deduplicate child inspections across the bundled JHAs
      const childMap = new Map<string, ClientNormalizedDocument>();
      for (const jDoc of groupJhaDocs) {
        for (const c of childrenByJhaId.get(jDoc.sourceId) || []) {
          childMap.set(c.key, c);
        }
      }
      const children = Array.from(childMap.values()).sort((a, b) =>
        b.date.localeCompare(a.date)
      );
      const allDocs = [...groupJhaDocs, ...children];
      const filedCount = allDocs.filter((d) => Boolean(d.filing?.is_filed)).length;
      const unfiledCount = allDocs.length - filedCount;
      const sharedReferences = parsePermitReferences([
        ...parsePermitReferences(hostMeta?.host_permit_ref),
        ...allDocs.flatMap((d) => parsePermitReferences(d.filing?.nestle_reference)),
      ]);
      const sharedRef = formatPermitReferences(sharedReferences);

      const supervisors = Array.from(
        new Set(groupJhaDocs.map((j) => j.submittedBy).filter(Boolean))
      ).join(", ");

      const rawSignoff = rawJha._packetSignoff || null;
      const isReopened =
        hostMeta?.status === "REOPENED_PENDING" ||
        groupJhaDocs.some((j) => Boolean(j.rawRecord?.reopen_reason));

      return {
        packetId: hostPacketId,
        bridgeRefNumber:
          hostMeta?.packet_code ||
          (groupJhaDocs.length > 1
            ? `BUNDLE (${groupJhaDocs.length} JHAs)`
            : primaryJhaDoc.bridgeRefNumber || "JHA-LEGACY"),
        date: primaryJhaDoc.date,
        title: hostMeta?.title || primaryJhaDoc.title,
        supervisor: supervisors || primaryJhaDoc.submittedBy,
        jhaStatus: isReopened ? "REOPENED" : "VERIFIED",
        reopenReason:
          hostMeta?.reopen_reason ||
          groupJhaDocs.find((j) => j.rawRecord?.reopen_reason)?.rawRecord?.reopen_reason ||
          "",
        reopenedByName:
          hostMeta?.reopened_by_name ||
          groupJhaDocs.find((j) => j.rawRecord?.reopened_by_name)?.rawRecord?.reopened_by_name ||
          "",
        reopenedAt: hostMeta?.reopened_at || "",
        imcSignoff: {
          signedOffByName:
            hostMeta?.verified_by_name || rawSignoff?.signed_off_by_name || "IMC Supervisor",
          signedOffAt: hostMeta?.verified_at || rawSignoff?.signed_off_at || "",
          status: isReopened ? "SUPERSEDED" : "ACTIVE",
        },
        jhaDoc: primaryJhaDoc,
        jhaDocs: groupJhaDocs,
        children,
        allDocs,
        totalCount: allDocs.length,
        filedCount,
        unfiledCount,
        isPartiallyFiled: filedCount > 0 && unfiledCount > 0,
        isFullyFiled: filedCount === allDocs.length && allDocs.length > 0,
        sharedReference: sharedRef,
        sharedReferences,
      } as any;
    }
  );

  // Build one clean packet per month for Monthly Risk Prediction Audits
  for (const [monthKey, rpDocs] of riskPredictionsByMonth.entries()) {
    rpDocs.sort((a, b) => a.title.localeCompare(b.title));
    const filedCount = rpDocs.filter((d) => Boolean(d.filing?.is_filed)).length;
    const unfiledCount = rpDocs.length - filedCount;
    const sharedReferences = parsePermitReferences(
      rpDocs.flatMap((d) => parsePermitReferences(d.filing?.nestle_reference))
    );
    const sharedRef = formatPermitReferences(sharedReferences);

    let monthLabel = monthKey;
    if (/^\d{4}-\d{2}$/.test(monthKey)) {
      const [y, m] = monthKey.split("-").map(Number);
      monthLabel = new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      });
    }

    const auditors = Array.from(
      new Set(rpDocs.map((d) => d.submittedBy).filter(Boolean))
    ).join(", ");

    packets.push({
      packetId: `rp-month-${monthKey}`,
      bridgeRefNumber: `RP-${monthKey}`,
      date: rpDocs[0]?.date || `${monthKey}-01`,
      title: `Monthly Risk Prediction Audits — ${monthLabel}`,
      supervisor: auditors || "IMC Safety",
      jhaStatus: "VERIFIED",
      reopenReason: "",
      reopenedByName: "",
      reopenedAt: "",
      imcSignoff: {
        signedOffByName: "IMC Safety Monthly Audit",
        signedOffAt: "",
        status: "ACTIVE",
      },
      jhaDoc: rpDocs[0],
      jhaDocs: [],
      isMonthlyAuditPacket: true,
      children: rpDocs,
      allDocs: rpDocs,
      totalCount: rpDocs.length,
      filedCount,
      unfiledCount,
      isPartiallyFiled: filedCount > 0 && unfiledCount > 0,
      isFullyFiled: filedCount === rpDocs.length && rpDocs.length > 0,
      sharedReference: sharedRef,
      sharedReferences,
    } as any);
  }

  // Build one clean packet per month for Standalone Approved Site Inspections (SA-YYYY-MM)
  for (const [monthKey, saDocs] of standaloneByMonth.entries()) {
    saDocs.sort((a, b) => b.date.localeCompare(a.date));
    const filedCount = saDocs.filter((d) => Boolean(d.filing?.is_filed)).length;
    const unfiledCount = saDocs.length - filedCount;
    const sharedReferences = parsePermitReferences(
      saDocs.flatMap((d) => parsePermitReferences(d.filing?.nestle_reference))
    );
    const sharedRef = formatPermitReferences(sharedReferences);

    let monthLabel = monthKey;
    if (/^\d{4}-\d{2}$/.test(monthKey)) {
      const [y, m] = monthKey.split("-").map(Number);
      monthLabel = new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      });
    }

    const workers = Array.from(
      new Set(saDocs.map((d) => d.submittedBy).filter(Boolean))
    );
    const supervisorSummary =
      workers.length <= 2
        ? workers.join(", ") || "IMC Field Crew"
        : `${workers.slice(0, 2).join(", ")} +${workers.length - 2} more`;

    packets.push({
      packetId: `sa-month-${monthKey}`,
      bridgeRefNumber: `SA-${monthKey}`,
      date: saDocs[0]?.date || `${monthKey}-01`,
      title: `Standalone Site Inspections — ${monthLabel}`,
      supervisor: supervisorSummary,
      jhaStatus: "VERIFIED",
      reopenReason: "",
      reopenedByName: "",
      reopenedAt: "",
      imcSignoff: {
        signedOffByName: "IMC Supervisor (Standalone)",
        signedOffAt: "",
        status: "ACTIVE",
      },
      jhaDoc: saDocs[0],
      jhaDocs: [],
      isStandalonePacket: true,
      children: saDocs,
      allDocs: saDocs,
      totalCount: saDocs.length,
      filedCount,
      unfiledCount,
      isPartiallyFiled: filedCount > 0 && unfiledCount > 0,
      isFullyFiled: filedCount === saDocs.length && saDocs.length > 0,
      sharedReference: sharedRef,
      sharedReferences,
    } as any);
  }

  packets.sort((a, b) => b.date.localeCompare(a.date));
  return { packets, standaloneDocs };
}

export async function fileEntireJobPacket(
  supabase: SupabaseClient,
  params: {
    packet: ClientJobPacketGroup;
    nestleReference?: string;
    nestleReferences?: string[];
    notes: string;
    userId: string;
    userName: string;
    syncAllDocs?: boolean;
  }
): Promise<{ success: boolean; updatedFilings: Map<string, ClientDocumentFiling>; error?: string }> {
  const updatedFilings = new Map<string, ClientDocumentFiling>();
  const combinedRefs = parsePermitReferences([
    ...(params.nestleReferences || []),
    ...parsePermitReferences(params.nestleReference),
  ]);
  const formattedRef = formatPermitReferences(combinedRefs);

  const unfiledDocs = params.packet.allDocs.filter((d) => !d.filing?.is_filed);
  const docsToFile =
    params.syncAllDocs || unfiledDocs.length === 0 ? params.packet.allDocs : unfiledDocs;

  for (const doc of docsToFile) {
    const res = await upsertClientDocumentFiling(supabase, {
      docType: doc.docType,
      sourceRecordId: doc.sourceId,
      docDate: doc.date,
      docTitle: doc.title,
      isFiled: true,
      nestleReference: formattedRef,
      notes:
        params.notes.trim() ||
        doc.filing?.notes ||
        `Filed as part of Job Packet ${params.packet.bridgeRefNumber}`,
      userId: params.userId,
      userName: params.userName,
    });
    if (!res.success || !res.data) {
      return { success: false, updatedFilings, error: res.error || "Failed filing packet item" };
    }
    updatedFilings.set(doc.key, res.data);
  }

  // Also sync host_permit_packets.host_permit_ref when packetId is a UUID so IMC Admin sees all permits
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.packet.packetId)) {
    try {
      await supabase
        .from("host_permit_packets")
        .update({ host_permit_ref: formattedRef })
        .eq("id", params.packet.packetId);
    } catch {
      // Non-blocking if RLS restricts direct update on host_permit_packets
    }
  }

  return { success: true, updatedFilings };
}

export function formatJobPacketFullText(packet: ClientJobPacketGroup): string {
  const header = [
    "############################################################",
    `BRIDGE-SITE JOB PACKET: ${packet.bridgeRefNumber}`,
    `JOB TITLE: ${packet.title} | DATE: ${packet.date}`,
    `SUPERVISOR: ${packet.supervisor} | TOTAL FORMS IN PACKET: ${packet.totalCount}`,
    "############################################################",
    "",
  ].join("\n");

  const sections = packet.allDocs.map((doc) => formatClientDocumentFullText(doc));
  return header + sections.join("\n\n");
}

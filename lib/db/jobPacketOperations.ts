import { getSiteDateStr, getSiteMonthStartStr } from "@/lib/time/siteTime";
import { evaluatePermitRecord } from "@/lib/db/permitEvaluation";
// lib/db/jobPacketOperations.ts
import { SupabaseClient } from "@supabase/supabase-js";
import { JobPacketCode } from "@/lib/db/packetNumbering";
import { generateNextBridgeRef } from "@/lib/db/packetRefHelper";

export type InspectionTableName =
  | "daily_tool_inspections"
  | "daily_fork_truck_inspections"
  | "daily_scissor_lift_inspections"
  | "daily_boom_lift_inspections"
  | "daily_ladder_inspections"
  | "daily_fall_protection_inspections";

export interface PacketChildItem {
  id: string;
  tableName: InspectionTableName;
  code: JobPacketCode | "GA";
  typeLabel: string;
  bridgeRefNumber: string;
  workerName: string;
  assetLabel: string;
  inspectionDate: string;
  signedAt: string;
  jhaId: string | null;
  linkedJhaIds?: string[];
  assignmentStatus: "LINKED" | "UNASSIGNED_PENDING" | "STANDALONE_APPROVED";
  taskNote: string;
  hasDefect: boolean;
  defectSummary: string;
}

export interface JobPacketSignoffRecord {
  id: string;
  jha_id: string;
  bridge_ref_number: string;
  signed_off_by_id: string | null;
  signed_off_by_name: string;
  notes: string;
  signed_off_at: string;
  signoff_status?: string;
  reopen_reason?: string | null;
  reopened_at?: string | null;
  reopened_by_name?: string | null;
}

export interface DeduplicatedCrewMember {
  name: string;
  shiftCount: number;
  dates: string[];
  lastSignedAt: string;
}

export interface DailyJobPacket {
  jha: {
    id: string;
    bridge_ref_number: string;
    title: string;
    location: string;
    date: string;
    isMonthlyAuditPacket?: boolean;
    lastActivityDate: string;
    supervisor: string;
    status: string;
    reopen_reason?: string | null;
    reopened_at?: string | null;
    reopened_by_name?: string | null;
    host_packet_id?: string | null;
    host_packet?: {
      id: string;
      packet_code: string;
      title: string;
      host_permit_ref: string;
      status: string;
      verified_by_name: string;
      verified_at: string;
    } | null;
    host_filing?: {
      is_filed: boolean;
      filed_count: number;
      total_count: number;
      nestle_references: string[];
      filed_by_name: string;
      filed_at: string;
    } | null;
    permits_required: string[];
    equipment_used: string[];
  };
  crewSignoffs: Array<{
    id: string;
    employee_name: string;
    signed_at: string;
    sign_date?: string;
  }>;
  uniqueCrew: DeduplicatedCrewMember[];
  typeCounts: Record<string, number>;
  children: PacketChildItem[];
  supervisorSignoff: JobPacketSignoffRecord | null;
}

export interface DailyPacketsOverview {
  packets: DailyJobPacket[];
  triageQueue: PacketChildItem[];
  standaloneApproved: PacketChildItem[];
}

function detectChecksDefect(checksObj: Record<string, any> | null | undefined, failValues: string[]): boolean {
  if (!checksObj || typeof checksObj !== "object") return false;
  return Object.values(checksObj).some((v) =>
    failValues.includes(String(v || "").toUpperCase().trim())
  );
}

export async function getDailyJobPacketsOverview(
  supabase: SupabaseClient,
  dateFilter: string,
  location: string
): Promise<DailyPacketsOverview> {
  const isAllLocations = !location || location === "ALL";
  const cleanLoc = isAllLocations ? "" : location.trim();

  const applyLoc = (q: any, col = "location") =>
    isAllLocations ? q : q.ilike(col, `%${cleanLoc}%`);

  // 1. Load all JHAs for this location
  const { data: rawJhas } = await applyLoc(
    supabase
      .from("daily_jhas")
      .select("*")
      .order("date", { ascending: false })
  );

  const relevantJhas = rawJhas || [];

  // Backfill bridge_ref_number on any JHA missing one
  for (const jha of relevantJhas) {
    if (!jha.bridge_ref_number) {
      const refDate = jha.date || getSiteDateStr(jha.location);
      const newRef = await generateNextBridgeRef(supabase, "daily_jhas", "JHA", refDate);
      await supabase
        .from("daily_jhas")
        .update({ bridge_ref_number: newRef })
        .eq("id", jha.id);
      jha.bridge_ref_number = newRef;
    }
  }

  const jhaIds = relevantJhas.map((j: any) => j.id);

  // 2. Load all crew acknowledgments, supervisor signoffs, and all 7 inspection tables across all dates
  const [
    ackRes,
    signoffRes,
    hostPktRes,
    clientFilingsRes,
    riskRes,
    toolsRes,
    forkRes,
    scissorRes,
    boomRes,
    ladderRes,
    fallRes,
    grinderRes,
  ] = await Promise.all([
    jhaIds.length > 0
      ? supabase
          .from("jha_acknowledgments")
          .select("id, jha_id, employee_name, signed_at, sign_date")
          .in("jha_id", jhaIds)
          .order("signed_at", { ascending: false })
      : Promise.resolve({ data: [] }),
    jhaIds.length > 0
      ? supabase
          .from("jha_packet_signoffs")
          .select("*")
          .in("jha_id", jhaIds)
      : Promise.resolve({ data: [] }),
    supabase
      .from("host_permit_packets")
      .select("*"),
    supabase
      .from("client_document_filings")
      .select("doc_type, source_record_id, is_filed, nestle_reference, filed_by_name, filed_at"),
    (() => {
      const currentMonthStartMt = getSiteMonthStartStr(cleanLoc);
      let q = supabase
        .from("risk_prediction_audits")
        .select("*")
        .lt("audit_date", currentMonthStartMt)
        .order("audit_date", { ascending: false });
      if (!isAllLocations) {
        q = q.ilike("audited_location", `%${cleanLoc}%`);
      }
      return q;
    })(),
    applyLoc(supabase.from("daily_tool_inspections").select("*").order("inspection_date", { ascending: false })),
    applyLoc(supabase.from("daily_fork_truck_inspections").select("*").order("inspection_date", { ascending: false })),
    applyLoc(supabase.from("daily_scissor_lift_inspections").select("*").order("inspection_date", { ascending: false })),
    applyLoc(supabase.from("daily_boom_lift_inspections").select("*").order("inspection_date", { ascending: false })),
    applyLoc(supabase.from("daily_ladder_inspections").select("*").order("inspection_date", { ascending: false })),
    applyLoc(supabase.from("daily_fall_protection_inspections").select("*").order("inspection_date", { ascending: false })),
    applyLoc(supabase.from("jha_grinder_inspections").select("*").order("inspection_date", { ascending: false })),
  ]);

  const acksByJha = new Map<string, any[]>();
  (ackRes.data || []).forEach((a: any) => {
    if (dateFilter) {
      const ackDay = a.sign_date
        ? String(a.sign_date).slice(0, 10)
        : a.signed_at
        ? getSiteDateStr(cleanLoc, a.signed_at)
        : "";
      if (ackDay !== dateFilter) return;
    }
    const arr = acksByJha.get(a.jha_id) || [];
    arr.push(a);
    acksByJha.set(a.jha_id, arr);
  });

  const hostPktById = new Map<string, any>();
  (hostPktRes.data || []).forEach((hp: any) => {
    hostPktById.set(hp.id, hp);
  });

  const signoffByJha = new Map<string, JobPacketSignoffRecord>();
  (signoffRes.data || []).forEach((s: any) => {
    if (!s.signoff_status || s.signoff_status === "ACTIVE") {
      signoffByJha.set(s.jha_id, s);
    }
  });

  const allChildren: PacketChildItem[] = [];
  const matchesDate = (dt: string | null | undefined) =>
    !dateFilter || String(dt || "").slice(0, 10) === dateFilter;

  (toolsRes.data || []).forEach((r: any) => {
    if (!matchesDate(r.inspection_date)) return;
    const count = Array.isArray(r.tools_inspected) ? r.tools_inspected.length : 0;
    allChildren.push({
      id: r.id,
      tableName: "daily_tool_inspections",
      code: "TC",
      typeLabel: "Tool Check",
      bridgeRefNumber: r.bridge_ref_number || "TC-LEGACY",
      workerName: r.employee_name || "Worker",
      assetLabel: `${count} tool${count === 1 ? "" : "s"} (${r.tape_color_verified || "Tape"} tape)`,
      inspectionDate: r.inspection_date,
      signedAt: r.signed_at || r.created_at || "",
      jhaId: r.jha_id || null,
      linkedJhaIds: Array.isArray(r.linked_jha_ids) ? r.linked_jha_ids : (r.jha_id ? [r.jha_id] : []),
      assignmentStatus: r.assignment_status || (r.jha_id ? "LINKED" : "UNASSIGNED_PENDING"),
      taskNote: r.task_note || "",
      hasDefect: !evaluatePermitRecord("tool_checks", r).passed,
      defectSummary: evaluatePermitRecord("tool_checks", r).summary,
    });
  });

  (forkRes.data || []).forEach((r: any) => {
    if (!matchesDate(r.inspection_date)) return;
    const evalRes = evaluatePermitRecord("forklifts", r);
    const hasDef = !evalRes.passed;
    allChildren.push({
      id: r.id,
      tableName: "daily_fork_truck_inspections",
      code: "FL",
      typeLabel: "Forklift / PIT",
      bridgeRefNumber: r.bridge_ref_number || "FL-LEGACY",
      workerName: r.operator_name || "Operator",
      assetLabel: `Unit #${r.lift_number || "N/A"}`,
      inspectionDate: r.inspection_date,
      signedAt: r.signed_at || r.created_at || "",
      jhaId: r.jha_id || null,
      linkedJhaIds: Array.isArray(r.linked_jha_ids) ? r.linked_jha_ids : (r.jha_id ? [r.jha_id] : []),
      assignmentStatus: r.assignment_status || (r.jha_id ? "LINKED" : "UNASSIGNED_PENDING"),
      taskNote: r.task_note || "",
      hasDefect: hasDef,
      defectSummary: evalRes.summary,
    });
  });

  (scissorRes.data || []).forEach((r: any) => {
    if (!matchesDate(r.inspection_date)) return;
    const evalRes = evaluatePermitRecord("scissor_lifts", r);
    const hasDef = !evalRes.passed;
    allChildren.push({
      id: r.id,
      tableName: "daily_scissor_lift_inspections",
      code: "SL",
      typeLabel: "Scissor Lift",
      bridgeRefNumber: r.bridge_ref_number || "SL-LEGACY",
      workerName: r.operator_name || "Operator",
      assetLabel: `${r.model || "Lift"} (#${r.serial_number || "N/A"})`,
      inspectionDate: r.inspection_date,
      signedAt: r.signed_at || r.created_at || "",
      jhaId: r.jha_id || null,
      linkedJhaIds: Array.isArray(r.linked_jha_ids) ? r.linked_jha_ids : (r.jha_id ? [r.jha_id] : []),
      assignmentStatus: r.assignment_status || (r.jha_id ? "LINKED" : "UNASSIGNED_PENDING"),
      taskNote: r.task_note || "",
      hasDefect: hasDef,
      defectSummary: evalRes.summary,
    });
  });

  (boomRes.data || []).forEach((r: any) => {
    if (!matchesDate(r.inspection_date)) return;
    const evalRes = evaluatePermitRecord("boom_lifts", r);
    const hasDef = !evalRes.passed;
    allChildren.push({
      id: r.id,
      tableName: "daily_boom_lift_inspections",
      code: "BL",
      typeLabel: "Boom Lift",
      bridgeRefNumber: r.bridge_ref_number || "BL-LEGACY",
      workerName: r.operator_name || "Operator",
      assetLabel: `${r.model || "Boom"} (#${r.serial_number || "N/A"})`,
      inspectionDate: r.inspection_date,
      signedAt: r.signed_at || r.created_at || "",
      jhaId: r.jha_id || null,
      linkedJhaIds: Array.isArray(r.linked_jha_ids) ? r.linked_jha_ids : (r.jha_id ? [r.jha_id] : []),
      assignmentStatus: r.assignment_status || (r.jha_id ? "LINKED" : "UNASSIGNED_PENDING"),
      taskNote: r.task_note || "",
      hasDefect: hasDef,
      defectSummary: evalRes.summary,
    });
  });

  (ladderRes.data || []).forEach((r: any) => {
    if (!matchesDate(r.inspection_date)) return;
    const evalRes = evaluatePermitRecord("ladders", r);
    const hasDef = !evalRes.passed;
    allChildren.push({
      id: r.id,
      tableName: "daily_ladder_inspections",
      code: "LI",
      typeLabel: "Ladder",
      bridgeRefNumber: r.bridge_ref_number || "LI-LEGACY",
      workerName: r.employee_name || "Inspector",
      assetLabel: `#${r.ladder_id_number || "Ladder"} • ${r.work_area || ""}`,
      inspectionDate: r.inspection_date,
      signedAt: r.signed_at || r.created_at || "",
      jhaId: r.jha_id || null,
      linkedJhaIds: Array.isArray(r.linked_jha_ids) ? r.linked_jha_ids : (r.jha_id ? [r.jha_id] : []),
      assignmentStatus: r.assignment_status || (r.jha_id ? "LINKED" : "UNASSIGNED_PENDING"),
      taskNote: r.task_note || "",
      hasDefect: hasDef,
      defectSummary: evalRes.summary,
    });
  });

  (fallRes.data || []).forEach((r: any) => {
    if (!matchesDate(r.inspection_date)) return;
    const evalRes = evaluatePermitRecord("fall_protection", r);
    const hasDef = !evalRes.passed;
    allChildren.push({
      id: r.id,
      tableName: "daily_fall_protection_inspections",
      code: "FP",
      typeLabel: "Fall Protection",
      bridgeRefNumber: r.bridge_ref_number || "FP-LEGACY",
      workerName: r.employee_name || "Worker",
      assetLabel: `Harness/SRL #${r.equipment_number || "N/A"}`,
      inspectionDate: r.inspection_date,
      signedAt: r.signed_at || r.created_at || "",
      jhaId: r.jha_id || null,
      linkedJhaIds: Array.isArray(r.linked_jha_ids) ? r.linked_jha_ids : (r.jha_id ? [r.jha_id] : []),
      assignmentStatus: r.assignment_status || (r.jha_id ? "LINKED" : "UNASSIGNED_PENDING"),
      taskNote: r.task_note || "",
      hasDefect: hasDef,
      defectSummary: evalRes.summary,
    });
  });

  (grinderRes.data || []).forEach((g: any) => {
    if (!matchesDate(g.inspection_date)) return;
    const evalRes = evaluatePermitRecord("grinders", g);
    const hasDef = !evalRes.passed;
    allChildren.push({
      id: g.id,
      tableName: "daily_tool_inspections",
      code: "GA",
      typeLabel: "Grinder Audit",
      bridgeRefNumber: g.bridge_ref_number || "GA-LEGACY",
      workerName: g.last_inspected_by_name || "Auditor",
      assetLabel: `${Array.isArray(g.windows) ? g.windows.length : 0} shift windows • ${g.overall_status || "PASS"}`,
      inspectionDate: g.inspection_date,
      signedAt: g.last_inspected_at || g.created_at || "",
      jhaId: g.jha_id || null,
      linkedJhaIds: g.jha_id ? [g.jha_id] : [],
      assignmentStatus: g.jha_id ? "LINKED" : "UNASSIGNED_PENDING",
      taskNote: "",
      hasDefect: hasDef,
      defectSummary: evalRes.summary,
    });
  });

  // 3. Bucket children into Packets, Triage Queue, and Standalone Approved
  const childrenByJha = new Map<string, PacketChildItem[]>();
  const triageQueue: PacketChildItem[] = [];
  const standaloneApproved: PacketChildItem[] = [];
  const validJhaIdSet = new Set(jhaIds);

  for (const child of allChildren) {
    const candidateIds = Array.from(
      new Set([
        ...(child.linkedJhaIds || []),
        ...(child.jhaId ? [child.jhaId] : []),
      ])
    ).filter((id) => validJhaIdSet.has(id));

    if (candidateIds.length > 0) {
      for (const targetJhaId of candidateIds) {
        const list = childrenByJha.get(targetJhaId) || [];
        list.push(child);
        childrenByJha.set(targetJhaId, list);
      }
    } else if (child.assignmentStatus === "STANDALONE_APPROVED") {
      standaloneApproved.push(child);
    } else {
      triageQueue.push(child);
    }
  }

  const packets: DailyJobPacket[] = relevantJhas
    .map((j: any) => {
      const rawAcks = acksByJha.get(j.id) || [];
      const kids = (childrenByJha.get(j.id) || []).sort((a: PacketChildItem, b: PacketChildItem) =>
        String(b.inspectionDate || "").localeCompare(String(a.inspectionDate || ""))
      );

      // Deduplicate crew roster with shift counts & dates
      const crewMap = new Map<string, DeduplicatedCrewMember>();
      for (const ack of rawAcks) {
        const display = String(ack.employee_name || "Worker").trim();
        const key = display.toLowerCase();
        const dt = ack.sign_date
          ? String(ack.sign_date).slice(0, 10)
          : ack.signed_at
          ? String(ack.signed_at).slice(0, 10)
          : j.date;
        const existing = crewMap.get(key);
        if (!existing) {
          crewMap.set(key, {
            name: display,
            shiftCount: 1,
            dates: dt ? [dt] : [],
            lastSignedAt: ack.signed_at || "",
          });
        } else {
          existing.shiftCount += 1;
          if (dt && !existing.dates.includes(dt)) existing.dates.push(dt);
          if ((ack.signed_at || "") > existing.lastSignedAt) {
            existing.lastSignedAt = ack.signed_at || "";
          }
        }
      }
      const uniqueCrew = Array.from(crewMap.values()).sort((a, b) =>
        b.shiftCount - a.shiftCount || a.name.localeCompare(b.name)
      );

      // Form-type breakdown counts
      const typeCounts: Record<string, number> = {};
      for (const c of kids) {
        typeCounts[c.code] = (typeCounts[c.code] || 0) + 1;
      }

      // Latest activity date across JHA creation, crew sign-ins, and child forms
      const allDates = [
        j.date,
        ...uniqueCrew.flatMap((c) => c.dates),
        ...kids.map((c) => c.inspectionDate),
      ].filter(Boolean);
      const lastActivityDate = allDates.sort().reverse()[0] || j.date;

      return {
        jha: {
          id: j.id,
          bridge_ref_number: j.bridge_ref_number,
          title: j.title,
          location: j.location,
          date: j.date,
          lastActivityDate,
          supervisor: j.supervisor,
          status: j.status,
          reopen_reason: j.reopen_reason || null,
          reopened_at: j.reopened_at || null,
          reopened_by_name: j.reopened_by_name || null,
          host_packet_id: j.host_packet_id || null,
          host_packet: j.host_packet_id ? hostPktById.get(j.host_packet_id) || null : null,
          host_filing: (() => {
            const hostPkt = j.host_packet_id ? hostPktById.get(j.host_packet_id) || null : null;
            if (!hostPkt) return null;
            const filings = (clientFilingsRes.data || []) as Array<{
              doc_type: string;
              source_record_id: string;
              is_filed: boolean;
              nestle_reference: string | null;
              filed_by_name: string | null;
              filed_at: string | null;
            }>;
            const byKey = new Map(filings.map((f) => [`${f.doc_type}:${f.source_record_id}`, f]));
            const tableToDocType: Record<string, string> = {
              daily_tool_inspections: "tools",
              daily_fork_truck_inspections: "forklifts",
              daily_scissor_lift_inspections: "scissor_lifts",
              daily_boom_lift_inspections: "boom_lifts",
              daily_ladder_inspections: "ladders",
              daily_fall_protection_inspections: "fall_protection",
              jha_grinder_inspections: "grinders",
            };
            const packetKeys = [
              `jhas:${j.id}`,
              ...kids.map((c) => `${tableToDocType[c.tableName] || c.tableName}:${c.id}`),
            ];
            const matchedFilings = packetKeys
              .map((k) => byKey.get(k))
              .filter((f): f is NonNullable<typeof f> => Boolean(f));
            const filedEntries = matchedFilings.filter((f) => f.is_filed);
            const refs = Array.from(
              new Set(
                [
                  ...(hostPkt.host_permit_ref ? String(hostPkt.host_permit_ref).split(/[,;|\n]+/) : []),
                  ...matchedFilings.flatMap((f) =>
                    f.nestle_reference ? String(f.nestle_reference).split(/[,;|\n]+/) : []
                  ),
                ]
                  .map((r) => r.trim())
                  .filter(Boolean)
              )
            );
            const latestFiled = filedEntries.sort((a, b) =>
              String(b.filed_at || "").localeCompare(String(a.filed_at || ""))
            )[0];
            return {
              is_filed: filedEntries.length > 0 && filedEntries.length >= packetKeys.length,
              filed_count: filedEntries.length,
              total_count: packetKeys.length,
              nestle_references: refs,
              filed_by_name: latestFiled?.filed_by_name || "",
              filed_at: latestFiled?.filed_at || "",
            };
          })(),
          permits_required: j.permits_required || [],
          equipment_used: j.equipment_used || [],
        },
        crewSignoffs: rawAcks,
        uniqueCrew,
        typeCounts,
        children: kids,
        supervisorSignoff: signoffByJha.get(j.id) || null,
      };
    })
    .filter((pkt: DailyJobPacket) => {
      if (!dateFilter) return true;
      return (
        pkt.jha.date === dateFilter ||
        pkt.crewSignoffs.length > 0 ||
        pkt.children.length > 0
      );
    })
    .sort((a: DailyJobPacket, b: DailyJobPacket) => b.jha.lastActivityDate.localeCompare(a.jha.lastActivityDate));

  // Append Monthly Risk Prediction Audit packets (RP-YYYY-MM) so Admin sees the exact same Host-submitted bundles
  const filingsList = (clientFilingsRes.data || []) as Array<{
    doc_type: string;
    source_record_id: string;
    is_filed: boolean;
    nestle_reference: string | null;
    filed_by_name: string | null;
    filed_at: string | null;
  }>;
  const filingByKey = new Map(filingsList.map((f) => [`${f.doc_type}:${f.source_record_id}`, f]));

  const rpByMonth = new Map<string, any[]>();
  ((riskRes as any)?.data || []).forEach((rp: any) => {
    const mKey = String(rp.audit_date || "").slice(0, 7) || "UNKNOWN";
    const list = rpByMonth.get(mKey) || [];
    list.push(rp);
    rpByMonth.set(mKey, list);
  });

  for (const [monthKey, rpRows] of rpByMonth.entries()) {
    if (dateFilter && !rpRows.some((r) => String(r.audit_date || "").slice(0, 10) === dateFilter)) {
      continue;
    }
    rpRows.sort((a, b) => String(a.employee_name || "").localeCompare(String(b.employee_name || "")));
    const matched = rpRows
      .map((r) => filingByKey.get(`risk_predictions:${r.id}`))
      .filter((f): f is NonNullable<typeof f> => Boolean(f));
    const filedEntries = matched.filter((f) => f.is_filed);
    const refs = Array.from(
      new Set(
        matched
          .flatMap((f) => (f.nestle_reference ? String(f.nestle_reference).split(/[,;|\n]+/) : []))
          .map((r) => r.trim())
          .filter(Boolean)
      )
    );
    const latestFiled = filedEntries.sort((a, b) =>
      String(b.filed_at || "").localeCompare(String(a.filed_at || ""))
    )[0];

    let monthLabel = monthKey;
    if (/^\d{4}-\d{2}$/.test(monthKey)) {
      const [y, m] = monthKey.split("-").map(Number);
      monthLabel = new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      });
    }

    const auditors = Array.from(new Set(rpRows.map((r) => r.auditor_name).filter(Boolean))).join(", ");
    const latestDate =
      rpRows.map((r) => String(r.audit_date || "").slice(0, 10)).sort().reverse()[0] || `${monthKey}-01`;
    const earliestDate =
      rpRows.map((r) => String(r.audit_date || "").slice(0, 10)).sort()[0] || `${monthKey}-01`;

    const rpChildren: PacketChildItem[] = rpRows.map((rp) => ({
      id: rp.id,
      tableName: "daily_tool_inspections",
      code: "GA",
      typeLabel: "Risk Prediction Audit",
      bridgeRefNumber: rp.bridge_ref_number || "RP-LEGACY",
      workerName: rp.employee_name || "Employee",
      assetLabel: `Quality: ${rp.audit_quality_score || "N/A"} • Auditor: ${rp.auditor_name || "IMC"}`,
      inspectionDate: rp.audit_date,
      signedAt: rp.created_at || "",
      jhaId: null,
      assignmentStatus: "LINKED",
      taskNote: rp.strengths_notes || "",
      hasDefect: false,
      defectSummary: "",
    }));

    packets.push({
      jha: {
        id: `rp-month-${monthKey}`,
        bridge_ref_number: `RP-${monthKey}`,
        title: `Monthly Risk Prediction Audits — ${monthLabel}`,
        location: rpRows[0]?.audited_location || cleanLoc || "Nestle Springville",
        date: earliestDate,
        lastActivityDate: latestDate,
        supervisor: auditors || "IMC Safety",
        status: "COMPLETED",
        isMonthlyAuditPacket: true,
        host_packet_id: `rp-month-${monthKey}`,
        host_packet: {
          id: `rp-month-${monthKey}`,
          packet_code: `RP-${monthKey}`,
          title: `Monthly Risk Prediction Audits — ${monthLabel}`,
          host_permit_ref: refs.join(", "),
          status: "VERIFIED",
          verified_by_name: "IMC Safety Monthly Audit",
          verified_at: "",
        },
        host_filing: {
          is_filed: filedEntries.length > 0 && filedEntries.length >= rpRows.length,
          filed_count: filedEntries.length,
          total_count: rpRows.length,
          nestle_references: refs,
          filed_by_name: latestFiled?.filed_by_name || "",
          filed_at: latestFiled?.filed_at || "",
        },
        permits_required: [],
        equipment_used: [],
      },
      crewSignoffs: [],
      uniqueCrew: [],
      typeCounts: { RP: rpRows.length },
      children: rpChildren,
      supervisorSignoff: null,
    });
  }

  packets.sort((a: DailyJobPacket, b: DailyJobPacket) =>
    b.jha.lastActivityDate.localeCompare(a.jha.lastActivityDate)
  );

  return { packets, triageQueue, standaloneApproved };
}

export async function assignInspectionToJha(
  supabase: SupabaseClient,
  tableName: InspectionTableName,
  recordId: string,
  targetJhaId: string
): Promise<{ success: boolean; error?: string }> {
  const { error } = await supabase
    .from(tableName)
    .update({
      jha_id: targetJhaId,
      assignment_status: "LINKED",
    })
    .eq("id", recordId);

  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function approveStandaloneInspection(
  supabase: SupabaseClient,
  tableName: InspectionTableName,
  recordId: string
): Promise<{ success: boolean; error?: string }> {
  const { error } = await supabase
    .from(tableName)
    .update({
      jha_id: null,
      assignment_status: "STANDALONE_APPROVED",
    })
    .eq("id", recordId);

  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function bundleAndReleaseHostPacket(
  supabase: SupabaseClient,
  params: {
    jhas: Array<{ id: string; bridge_ref_number: string; title: string; location?: string }>;
    packetTitle: string;
    hostPermitRef?: string;
    location?: string;
    verifiedById: string;
    verifiedByName: string;
    notes?: string;
  }
): Promise<{ success: boolean; packetCode?: string; error?: string }> {
  if (!params.jhas || params.jhas.length === 0) {
    return { success: false, error: "Select at least one JHA to verify and release." };
  }

  const siteLoc = params.location || params.jhas[0].location || "Nestle Springville";
  const todayCode = getSiteDateStr(siteLoc).replace(/-/g, "");
  const prefix = `HOST-${todayCode}-`;

  const { data: existingToday } = await supabase
    .from("host_permit_packets")
    .select("packet_code")
    .like("packet_code", `${prefix}%`);

  let maxSeq = 0;
  for (const row of existingToday || []) {
    const tail = String(row.packet_code || "").slice(prefix.length);
    const num = parseInt(tail, 10);
    if (!Number.isNaN(num) && num > maxSeq) maxSeq = num;
  }

  const seq = String(maxSeq + 1).padStart(2, "0");
  const packetCode = `${prefix}${seq}`;
  const nowIso = new Date().toISOString();

  const { data: hostPkt, error: hpErr } = await supabase
    .from("host_permit_packets")
    .insert({
      packet_code: packetCode,
      title: params.packetTitle.trim() || params.jhas[0].title,
      location: params.location || params.jhas[0].location || "Nestle Springville",
      host_permit_ref: (params.hostPermitRef || "").trim(),
      status: "VERIFIED",
      verified_by_id: params.verifiedById || null,
      verified_by_name: params.verifiedByName,
      verified_at: nowIso,
      notes: (params.notes || "").trim(),
    })
    .select("*")
    .single();

  if (hpErr || !hostPkt) {
    return { success: false, error: hpErr?.message || "Failed to create Host Permit Packet" };
  }

  const jhaIds = params.jhas.map((j) => j.id);
  const { error: jhaErr } = await supabase
    .from("daily_jhas")
    .update({ host_packet_id: hostPkt.id })
    .in("id", jhaIds);

  if (jhaErr) {
    return { success: false, error: jhaErr.message };
  }

  const signoffRows = params.jhas.map((j) => ({
    jha_id: j.id,
    host_packet_id: hostPkt.id,
    bridge_ref_number: j.bridge_ref_number,
    signed_off_by_id: params.verifiedById || null,
    signed_off_by_name: params.verifiedByName,
    notes: (params.notes || "").trim(),
    signed_off_at: nowIso,
    signoff_status: "ACTIVE",
  }));

  const { error: sErr } = await supabase
    .from("jha_packet_signoffs")
    .upsert(signoffRows, { onConflict: "jha_id" });

  if (sErr) {
    // Fallback if jha_id lacks a unique constraint: update existing or insert per JHA
    for (const row of signoffRows) {
      const { data: existingSignoff } = await supabase
        .from("jha_packet_signoffs")
        .select("id")
        .eq("jha_id", row.jha_id)
        .limit(1)
        .maybeSingle();

      if (existingSignoff?.id) {
        const { error: upErr } = await supabase
          .from("jha_packet_signoffs")
          .update(row)
          .eq("id", existingSignoff.id);
        if (upErr) return { success: false, error: upErr.message };
      } else {
        const { error: inErr } = await supabase
          .from("jha_packet_signoffs")
          .insert(row);
        if (inErr) return { success: false, error: inErr.message };
      }
    }
  }

  return { success: true, packetCode };
}

export async function signOffJobPacket(
  supabase: SupabaseClient,
  params: {
    jhaId: string;
    bridgeRefNumber: string;
    title?: string;
    location?: string;
    signedOffById: string;
    signedOffByName: string;
    notes?: string;
  }
): Promise<{ success: boolean; error?: string }> {
  const res = await bundleAndReleaseHostPacket(supabase, {
    jhas: [
      {
        id: params.jhaId,
        bridge_ref_number: params.bridgeRefNumber,
        title: params.title || params.bridgeRefNumber,
        location: params.location,
      },
    ],
    packetTitle: params.title || params.bridgeRefNumber,
    location: params.location,
    verifiedById: params.signedOffById,
    verifiedByName: params.signedOffByName,
    notes: params.notes,
  });
  return { success: res.success, error: res.error };
}

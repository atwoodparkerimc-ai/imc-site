import { evaluatePermitRecord, PermitEvalDocType } from "@/lib/db/permitEvaluation";
// lib/db/clientHostInsights.ts
import { SupabaseClient } from "@supabase/supabase-js";
import {
  ClientNormalizedDocument,
  getMountainTodayDateStr,
} from "@/lib/db/clientOperations";
import { calculateCertStatus, CertStatus } from "@/lib/db/operations";
import { isStrictNestleSpringville } from "@/lib/db/riskPredictionOperations";

export type HostTrackedCertKey = "forklift" | "scissor_lift" | "boom_lift" | "arc_flash";

export const HOST_CREDENTIAL_COLUMNS: Array<{
  key: HostTrackedCertKey;
  shortLabel: string;
  fullLabel: string;
}> = [
  { key: "forklift", shortLabel: "PIT / Forklift", fullLabel: "Forklift Operator" },
  { key: "scissor_lift", shortLabel: "Scissor Lift", fullLabel: "Scissor Lift Operator" },
  { key: "boom_lift", shortLabel: "Boom Lift", fullLabel: "Boom Lift Operator" },
  { key: "arc_flash", shortLabel: "Arc Flash / 70E", fullLabel: "Arc Flash Safety" },
];

export interface HostPersonnelCredentialRow {
  userId: string;
  fullName: string;
  companyName: string;
  isSubTier: boolean;
  role: string;
  certs: Record<
    HostTrackedCertKey,
    {
      status: CertStatus;
      expirationDate: string | null;
      daysRemaining: number | null;
    }
  >;
}

export interface HostDefectException {
  key: string;
  bridgeRefNumber: string;
  docTypeLabel: string;
  date: string;
  title: string;
  submittedBy: string;
  companyName: string;
  isSubTier: boolean;
  defectItems: string[];
  comments: string;
  isFiled: boolean;
  doc: ClientNormalizedDocument;
}

function hasFailValue(obj: Record<string, any> | null | undefined, failTokens: string[]): string[] {
  if (!obj || typeof obj !== "object") return [];
  const hits: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const val = String(v || "").toUpperCase().trim();
    if (failTokens.includes(val)) {
      hits.push(`${k.replace(/_/g, " ")}: ${val}`);
    }
  }
  return hits;
}

/**
 * Loads active IMC & sub-tier personnel at Nestle Springville and evaluates ONLY
 * PIT/Forklift, Scissor Lift, Boom Lift, and Arc Flash credentials (OSHA 10/30 excluded).
 */
export async function fetchHostLiveCredentialBoard(
  supabase: SupabaseClient
): Promise<HostPersonnelCredentialRow[]> {
  const [{ data: authData }, { data: profiles }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.from("profiles").select("*"),
  ]);

  const allProfiles = profiles || [];
  const hostProfile = authData?.user?.id
    ? allProfiles.find((p: any) => p.id === authData.user!.id)
    : null;

  const rawHostLoc = String(
    hostProfile?.location || hostProfile?.assigned_location || "Nestle Springville"
  ).trim();
  const isSpringvilleHost =
    isStrictNestleSpringville(rawHostLoc) ||
    rawHostLoc.toLowerCase().includes("springville");

  const siteUsers = allProfiles.filter((p: any) => {
    if (String(p.role || "").toLowerCase() === "client") return false;
    if (p.is_active === false) return false;
    const status = String(p.status || "active").toLowerCase();
    if (status === "inactive" || status === "archived") return false;

    const loc = String(p.location || p.assigned_location || "").trim();
    if (!loc) return false;

    if (isSpringvilleHost) {
      return isStrictNestleSpringville(loc);
    }
    return loc.toLowerCase() === rawHostLoc.toLowerCase();
  });

  const userIds = siteUsers.map((u: any) => u.id).filter(Boolean);
  if (userIds.length === 0) return [];

  const { data: certRows } = await supabase
    .from("employee_certifications")
    .select("employee_id, cert_type, issue_date, expiration_date")
    .in("employee_id", userIds)
    .in(
      "cert_type",
      HOST_CREDENTIAL_COLUMNS.map((c) => c.key)
    );

  const certsByUser = new Map<string, Map<string, any>>();
  (certRows || []).forEach((row: any) => {
    if (!certsByUser.has(row.employee_id)) {
      certsByUser.set(row.employee_id, new Map());
    }
    certsByUser.get(row.employee_id)!.set(row.cert_type, row);
  });

  const rows: HostPersonnelCredentialRow[] = siteUsers.map((u: any) => {
    const fullName =
      [u.first_name, u.last_name].filter(Boolean).join(" ").trim() ||
      u.full_name ||
      u.email ||
      "IMC Personnel";

    const rawCompany =
      u.subcontractor_company ||
      u.company_name ||
      u.company ||
      (String(u.role || "").toLowerCase() === "subcontractor"
        ? "Sub-Tier Contractor"
        : "Interwest Mechanical (IMC)");

    const isSubTier =
      String(u.role || "").toLowerCase() === "subcontractor" ||
      !String(rawCompany).toLowerCase().includes("interwest");

    const userCertMap = certsByUser.get(u.id) || new Map();

    const evalCert = (key: HostTrackedCertKey) => {
      const rec = userCertMap.get(key);
      const issueDate = rec?.issue_date || null;
      const expirationDate = rec?.expiration_date || null;
      const { status, daysRemaining } = calculateCertStatus(issueDate, expirationDate);
      return { status, expirationDate, daysRemaining };
    };

    return {
      userId: u.id,
      fullName,
      companyName: rawCompany,
      isSubTier,
      role: u.role || "employee",
      certs: {
        forklift: evalCert("forklift"),
        scissor_lift: evalCert("scissor_lift"),
        boom_lift: evalCert("boom_lift"),
        arc_flash: evalCert("arc_flash"),
      },
    };
  });

  rows.sort((a, b) => a.fullName.localeCompare(b.fullName));
  return rows;
}

/**
 * Scans all past-day Host Portal records for any flagged equipment, grinder, ladder,
 * or fall-protection defect (Exception-First Defect Feed).
 */
export function extractHostDefectExceptions(
  docs: ClientNormalizedDocument[],
  personnelLookup?: Map<string, { companyName: string; isSubTier: boolean }>
): HostDefectException[] {
  const exceptions: HostDefectException[] = [];

  for (const doc of docs) {
    const r = doc.rawRecord || {};
    let hits: string[] = [];

    const evalTypes: PermitEvalDocType[] = [
      "forklifts",
      "scissor_lifts",
      "boom_lifts",
      "ladders",
      "fall_protection",
      "grinders",
      "tool_checks",
    ];
    if (evalTypes.includes(doc.docType as PermitEvalDocType)) {
      hits = evaluatePermitRecord(doc.docType as PermitEvalDocType, r).failedItems;
    }

    if (hits.length > 0) {
      const workerKey = doc.submittedBy.toLowerCase().trim();
      const meta = personnelLookup?.get(workerKey);
      exceptions.push({
        key: doc.key,
        bridgeRefNumber: doc.bridgeRefNumber || "REF-LEGACY",
        docTypeLabel: doc.docTypeLabel,
        date: doc.date,
        title: doc.title,
        submittedBy: doc.submittedBy,
        companyName: meta?.companyName || "Interwest Mechanical (IMC)",
        isSubTier: Boolean(meta?.isSubTier),
        defectItems: hits,
        comments: r.comments || "",
        isFiled: Boolean(doc.filing?.is_filed),
        doc,
      });
    }
  }

  exceptions.sort((a, b) => b.date.localeCompare(a.date));
  return exceptions;
}

/**
 * Multi-Day Cross-Reference Search across asset IDs, serial numbers, worker names,
 * Bridge Ref numbers, and JHA titles.
 */
export function crossReferenceSearchDocs(
  docs: ClientNormalizedDocument[],
  rawQuery: string
): ClientNormalizedDocument[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [];

  return docs.filter((doc) => {
    const r = doc.rawRecord || {};
    const ackNames = (doc.jhaAcks || []).map((a) => a.employee_name).join(" ");
    const toolsList = Array.isArray(r.tools_inspected) ? r.tools_inspected.join(" ") : "";

    const corpus = [
      doc.bridgeRefNumber || "",
      doc.title,
      doc.subtitle,
      doc.date,
      doc.submittedBy,
      doc.docTypeLabel,
      doc.filing?.nestle_reference || "",
      doc.filing?.notes || "",
      r.lift_number || "",
      r.serial_number || "",
      r.model || "",
      r.ladder_id_number || "",
      r.equipment_number || "",
      r.work_area || "",
      r.buddy_name || "",
      ackNames,
      toolsList,
    ]
      .join(" ")
      .toLowerCase();

    return corpus.includes(q);
  });
}

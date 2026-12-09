// lib/db/permitEvaluation.ts
import { VISUAL_CHECK_ITEMS, OPERATIONAL_CHECK_ITEMS } from "@/lib/db/forkTruckOperations";
import {
  SCISSOR_EQUIPMENT_CHECKS,
  SCISSOR_WORKPLACE_CHECKS,
  SCISSOR_ELEVATION_AGREEMENTS,
} from "@/lib/db/scissorLiftOperations";
import {
  BOOM_EQUIPMENT_CHECKS,
  BOOM_WORKPLACE_CHECKS,
  BOOM_ELEVATION_AGREEMENTS,
} from "@/lib/db/boomLiftOperations";
import {
  LADDER_GENERAL_ITEMS,
  STEP_LADDER_ITEMS,
  EXTENSION_LADDER_ITEMS,
} from "@/lib/db/ladderOperations";
import { SRL_CHECK_ITEMS, HARNESS_CHECK_ITEMS } from "@/lib/db/fallProtectionOperations";

export type PermitEvalDocType =
  | "forklifts"
  | "scissor_lifts"
  | "boom_lifts"
  | "ladders"
  | "fall_protection"
  | "grinders"
  | "tool_checks";

export interface PermitEvaluationResult {
  passed: boolean;
  failedItems: string[];
  summary: string;
}

function buildLabelMap(lists: Array<Array<{ id: string; label: string }>>): Map<string, string> {
  const map = new Map<string, string>();
  for (const list of lists) {
    for (const item of list) {
      map.set(item.id, item.label);
    }
  }
  return map;
}

const FORKLIFT_LABELS = buildLabelMap([VISUAL_CHECK_ITEMS, OPERATIONAL_CHECK_ITEMS]);
const SCISSOR_LABELS = buildLabelMap([
  SCISSOR_EQUIPMENT_CHECKS,
  SCISSOR_WORKPLACE_CHECKS,
  SCISSOR_ELEVATION_AGREEMENTS,
]);
const BOOM_LABELS = buildLabelMap([
  BOOM_EQUIPMENT_CHECKS,
  BOOM_WORKPLACE_CHECKS,
  BOOM_ELEVATION_AGREEMENTS,
]);
const LADDER_LABELS = buildLabelMap([
  LADDER_GENERAL_ITEMS,
  STEP_LADDER_ITEMS,
  EXTENSION_LADDER_ITEMS,
]);
const FALL_LABELS = buildLabelMap([SRL_CHECK_ITEMS, HARNESS_CHECK_ITEMS]);

function collectFailures(
  checks: Record<string, any> | null | undefined,
  failValues: string[],
  labelMap: Map<string, string>,
  invertedFailMap?: Record<string, string[]>
): string[] {
  if (!checks || typeof checks !== "object") return [];
  const hits: string[] = [];

  for (const [key, rawVal] of Object.entries(checks)) {
    const val = String(rawVal || "").toUpperCase().trim();
    if (!val || val === "N/A") continue;

    const targetFails = invertedFailMap?.[key] ?? failValues;
    if (targetFails.includes(val)) {
      const label = labelMap.get(key) || key.replace(/_/g, " ");
      hits.push(`${label} (${val})`);
    }
  }
  return hits;
}

export function evaluatePermitRecord(
  docType: PermitEvalDocType,
  r: Record<string, any> | null | undefined
): PermitEvaluationResult {
  if (!r || typeof r !== "object") {
    return { passed: true, failedItems: [], summary: "" };
  }

  let failedItems: string[] = [];

  if (docType === "forklifts") {
    // Visual & Operational checks: YES = PASS, NO = FAIL
    failedItems.push(
      ...collectFailures(r.visual_checks, ["NO"], FORKLIFT_LABELS),
      ...collectFailures(r.operational_checks, ["NO"], FORKLIFT_LABELS)
    );
  } else if (docType === "scissor_lifts") {
    failedItems.push(
      ...collectFailures(r.equipment_checks, ["NO"], SCISSOR_LABELS),
      ...collectFailures(r.workplace_checks, ["NO"], SCISSOR_LABELS),
      ...collectFailures(r.elevation_agreements, ["NO"], SCISSOR_LABELS)
    );
  } else if (docType === "boom_lifts") {
    failedItems.push(
      ...collectFailures(r.equipment_checks, ["NO"], BOOM_LABELS),
      ...collectFailures(r.workplace_checks, ["NO"], BOOM_LABELS),
      ...collectFailures(r.elevation_agreements, ["NO"], BOOM_LABELS)
    );
  } else if (docType === "ladders") {
    failedItems.push(
      ...collectFailures(r.general_checks, ["WORN"], LADDER_LABELS),
      ...collectFailures(r.step_ladder_checks, ["WORN"], LADDER_LABELS),
      ...collectFailures(r.extension_ladder_checks, ["WORN"], LADDER_LABELS)
    );
  } else if (docType === "fall_protection") {
    failedItems.push(
      ...collectFailures(r.srl_checks, ["FAIL"], FALL_LABELS),
      ...collectFailures(r.harness_checks, ["FAIL"], FALL_LABELS)
    );
  } else if (docType === "grinders") {
    const overall = String(r.overall_status || "").toUpperCase();
    if (overall.includes("DEFECT") || overall.includes("FAIL") || overall === "UNFIT") {
      failedItems.push(`Overall Status: ${r.overall_status}`);
    }
    if (Array.isArray(r.windows)) {
      for (const w of r.windows) {
        if (
          String(w.status || "").toUpperCase() === "FAIL" ||
          w.guards_ok === false ||
          w.handles_ok === false ||
          w.disc_rpm_ok === false ||
          w.cords_switches_ok === false
        ) {
          failedItems.push(`Window ${w.label || ""}: Defect/Fail flagged`);
        }
      }
    }
  } else if (docType === "tool_checks") {
    if (Array.isArray(r.tools_inspected)) {
      for (const t of r.tools_inspected) {
        const st = String(t?.status || t?.condition || "").toUpperCase();
        if (st === "FAIL" || st === "WORN" || st === "DEFECT" || t?.defect === true) {
          failedItems.push(`${t?.name || t?.tool_name || "Tool"}: ${st || "DEFECT"}`);
        }
      }
    }
  }

  const passed = failedItems.length === 0;
  const summary = passed
    ? ""
    : (r.comments ? `${failedItems.join("; ")} — ${r.comments}` : failedItems.join("; "));

  return { passed, failedItems, summary };
}

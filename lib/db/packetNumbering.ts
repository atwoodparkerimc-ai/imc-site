import { getSiteDateStr } from "@/lib/time/siteTime";
// lib/db/packetNumbering.ts

export type JobPacketCategory = "PARENT" | "INSPECTION";
export type SafetyPacketCategory = "MONTHLY_AUDIT";

export type JobPacketCode =
  | "JHA" // Parent Job Hazard Analysis
  | "TC"  // Tool Check (5959)
  | "FL"  // Forklift / PIT Inspection
  | "LI"  // Ladder Inspection
  | "SL"  // Scissor Lift Inspection
  | "BL"  // Boom Lift Inspection
  | "FP"; // Fall Protection Inspection

export type SafetyPacketCode =
  | "SP"  // Monthly Safety Packet Wrapper
  | "GA"  // Grinder Audit
  | "EC"  // Employee Check
  | "RA"  // Risk Prediction Audit (Monthly)
  | "DS"; // Daily Safety Check

export type BridgeDocCode = JobPacketCode | SafetyPacketCode;

export interface BridgeCodeMeta {
  code: BridgeDocCode;
  label: string;
  packetType: "JOB_PACKET" | "SAFETY_PACKET";
  category: JobPacketCategory | SafetyPacketCategory;
}

export const BRIDGE_CODE_REGISTRY: Record<BridgeDocCode, BridgeCodeMeta> = {
  // Parent Job Packet
  JHA: { code: "JHA", label: "Job Hazard Analysis", packetType: "JOB_PACKET", category: "PARENT" },

  // Daily Inspections
  TC: { code: "TC", label: "Tool Check", packetType: "JOB_PACKET", category: "INSPECTION" },
  FL: { code: "FL", label: "Forklift Inspection", packetType: "JOB_PACKET", category: "INSPECTION" },
  LI: { code: "LI", label: "Ladder Inspection", packetType: "JOB_PACKET", category: "INSPECTION" },
  SL: { code: "SL", label: "Scissor Lift Inspection", packetType: "JOB_PACKET", category: "INSPECTION" },
  BL: { code: "BL", label: "Boom Lift Inspection", packetType: "JOB_PACKET", category: "INSPECTION" },
  FP: { code: "FP", label: "Fall Protection Inspection", packetType: "JOB_PACKET", category: "INSPECTION" },

  // Monthly Safety Packet
  SP: { code: "SP", label: "Monthly Safety Packet", packetType: "SAFETY_PACKET", category: "MONTHLY_AUDIT" },
  GA: { code: "GA", label: "Grinder Audit", packetType: "SAFETY_PACKET", category: "MONTHLY_AUDIT" },
  EC: { code: "EC", label: "Employee Check", packetType: "SAFETY_PACKET", category: "MONTHLY_AUDIT" },
  RA: { code: "RA", label: "Risk Prediction Audit", packetType: "SAFETY_PACKET", category: "MONTHLY_AUDIT" },
  DS: { code: "DS", label: "Daily Safety Check", packetType: "SAFETY_PACKET", category: "MONTHLY_AUDIT" },
};

export const DAILY_INSPECTION_CODES: JobPacketCode[] = ["TC", "FL", "LI", "SL", "BL", "FP"];
export const MONTHLY_SAFETY_CODES: SafetyPacketCode[] = ["GA", "EC", "RA", "DS"];

/**
 * Formats YYYY-MM-DD (or Date) into compact YYYYMMDD for Bridge reference IDs.
 */
export function toCompactDate(dateInput: string | Date): string {
  if (typeof dateInput === "string") {
    const clean = dateInput.trim().slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
      return clean.replace(/-/g, "");
    }
  }
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) {
    return getSiteDateStr().replace(/-/g, "");
  }
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}${mm}${dd}`;
}

/**
 * Generates a daily Job Packet or child inspection reference ID:
 * e.g. JHA-20261206-01, TC-20261206-01, FL-20261206-02
 */
export function formatJobPacketRef(
  code: JobPacketCode,
  dateInput: string | Date,
  sequenceNumber: number
): string {
  const compactDate = toCompactDate(dateInput);
  const seq = String(Math.max(1, Math.floor(sequenceNumber))).padStart(2, "0");
  return `${code}-${compactDate}-${seq}`;
}

/**
 * Generates a monthly Safety Packet wrapper ID or monthly audit ID:
 * e.g. SP-2026-12 or GA-2026-12-01
 */
export function formatSafetyPacketRef(
  code: SafetyPacketCode,
  yearMonth: string,
  sequenceNumber?: number
): string {
  const cleanYm = yearMonth.trim().slice(0, 7);
  if (code === "SP" || sequenceNumber === undefined) {
    return `${code}-${cleanYm}`;
  }
  const seq = String(Math.max(1, Math.floor(sequenceNumber))).padStart(2, "0");
  return `${code}-${cleanYm}-${seq}`;
}

/**
 * Computes the next available sequence number given existing reference strings.
 */
export function getNextSequenceNumber(
  existingRefs: Array<string | null | undefined>,
  code: BridgeDocCode,
  dateOrMonth: string | Date
): number {
  const prefix =
    code === "SP" || MONTHLY_SAFETY_CODES.includes(code as SafetyPacketCode)
      ? `${code}-${String(dateOrMonth).trim().slice(0, 7)}-`
      : `${code}-${toCompactDate(dateOrMonth)}-`;

  let maxSeq = 0;
  for (const ref of existingRefs) {
    if (!ref || !ref.startsWith(prefix)) continue;
    const tail = ref.slice(prefix.length);
    const parsed = parseInt(tail, 10);
    if (!Number.isNaN(parsed) && parsed > maxSeq) {
      maxSeq = parsed;
    }
  }
  return maxSeq + 1;
}
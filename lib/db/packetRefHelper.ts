// lib/db/packetRefHelper.ts
import { SupabaseClient } from "@supabase/supabase-js";
import {
  BridgeDocCode,
  JobPacketCode,
  SafetyPacketCode,
  MONTHLY_SAFETY_CODES,
  toCompactDate,
  formatJobPacketRef,
  formatSafetyPacketRef,
  getNextSequenceNumber,
} from "@/lib/db/packetNumbering";

export interface PacketLinkFields {
  jha_id?: string | null;
  bridge_ref_number?: string;
  assignment_status?: "LINKED" | "UNASSIGNED_PENDING" | "STANDALONE_APPROVED";
  task_note?: string;
}

export async function generateNextBridgeRef(
  supabase: SupabaseClient,
  tableName: string,
  code: BridgeDocCode,
  dateStr: string
): Promise<string> {
  const isMonthly =
    code === "SP" || MONTHLY_SAFETY_CODES.includes(code as SafetyPacketCode);
  const prefix = isMonthly
    ? `${code}-${dateStr.slice(0, 7)}-`
    : `${code}-${toCompactDate(dateStr)}-`;

  const { data } = await supabase
    .from(tableName)
    .select("bridge_ref_number")
    .ilike("bridge_ref_number", `${prefix}%`);

  const existingRefs = (data || []).map((r: any) => r.bridge_ref_number);
  const nextSeq = getNextSequenceNumber(existingRefs, code, dateStr);

  if (isMonthly) {
    return formatSafetyPacketRef(code as SafetyPacketCode, dateStr, nextSeq);
  }
  return formatJobPacketRef(code as JobPacketCode, dateStr, nextSeq);
}

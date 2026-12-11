import { createClient } from "@/utils/supabase/client";
import { getSiteDateStr } from "@/lib/time/siteTime";
// lib/reports/clientSingleDocPrint.ts
import { PDFDocument } from "pdf-lib";
import {
  ClientNormalizedDocument,
  ClientJobPacketGroup,
  ClientDocType,
  getMountainTodayDateStr,
  getMountainCurrentMonthStartStr,
} from "@/lib/db/clientOperations";
import {
  printMasterComplianceBinder,
  JhaSignatureScope,
  BinderCompileProgress,
} from "@/lib/reports/masterBinderPrint";
import { DUAL_BRAND_PRINT_CSS } from "@/lib/reports/bridgeBrandPrint";
import { renderToolInspectionHtml, TOOL_INSPECTION_PRINT_CSS } from "@/lib/reports/toolInspectionPrint";
import { renderJhaHtml, JHA_PRINT_CSS } from "@/lib/reports/dailyJhaPrint";
import { renderBoomLiftHtml, BOOM_LIFT_PRINT_CSS } from "@/lib/reports/boomLiftInspectionPrint";
import { renderScissorLiftHtml, SCISSOR_LIFT_PRINT_CSS } from "@/lib/reports/scissorLiftInspectionPrint";
import { renderForkliftHtml, FORK_TRUCK_PRINT_CSS } from "@/lib/reports/forkTruckInspectionPrint";
import { renderFallProtectionHtml, FALL_PROTECTION_PRINT_CSS } from "@/lib/reports/fallProtectionPrint";
import { renderGrinderHtml, GRINDER_PRINT_CSS } from "@/lib/reports/grinderInspectionPrint";
import { renderLadderHtml, LADDER_PRINT_CSS } from "@/lib/reports/ladderInspectionPrint";
import { renderRiskPredictionHtml, RISK_PREDICTION_PRINT_CSS } from "@/lib/reports/riskPredictionAuditPrint";

function wrapSingleDocHtml(bodyContent: string): string {
  return `
    <!DOCTYPE html>
    <html lang="en">
      <head>
        <meta charset="utf-8">
        <style>
          @page {
            size: letter portrait;
            margin: 0.35in 0.45in 0.35in 0.45in;
          }
          * {
            box-sizing: border-box;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
            background: #fff;
            color: #000;
            margin: 0;
            padding: 0;
          }
          .document-container {
            page-break-before: avoid;
            break-before: auto;
            clear: both;
          }
          tr {
            break-inside: avoid;
            page-break-inside: avoid;
          }
          thead {
            display: table-header-group;
          }
          .signoff-wrapper {
            break-inside: avoid;
            page-break-inside: avoid;
          }
          ${DUAL_BRAND_PRINT_CSS}
          ${TOOL_INSPECTION_PRINT_CSS}
          ${JHA_PRINT_CSS}
          ${BOOM_LIFT_PRINT_CSS}
          ${SCISSOR_LIFT_PRINT_CSS}
          ${FORK_TRUCK_PRINT_CSS}
          ${FALL_PROTECTION_PRINT_CSS}
          ${GRINDER_PRINT_CSS}
          ${LADDER_PRINT_CSS}
          ${RISK_PREDICTION_PRINT_CSS}
        </style>
      </head>
      <body>
        ${bodyContent}
      </body>
    </html>
  `;
}

/**
 * Generates an official PDF for a single client-accessible document and opens it in a new browser tab.
 */
function renderSingleClientDocInnerHtml(doc: ClientNormalizedDocument): string {
  switch (doc.docType) {
    case "jhas":
      return renderJhaHtml(
        doc.rawRecord,
        doc.jhaAcks || [],
        `Nestlé Springville Client Copy (${doc.date})`
      );
    case "tool_checks":
      return renderToolInspectionHtml(doc.rawRecord);
    case "grinders":
      return renderGrinderHtml(doc.rawRecord);
    case "forklifts":
      return renderForkliftHtml(doc.rawRecord);
    case "scissor_lifts":
      return renderScissorLiftHtml(doc.rawRecord);
    case "boom_lifts":
      return renderBoomLiftHtml(doc.rawRecord);
    case "ladders":
      return renderLadderHtml(doc.rawRecord);
    case "fall_protection":
      return renderFallProtectionHtml(doc.rawRecord);
    case "risk_predictions":
      return renderRiskPredictionHtml(doc.rawRecord);
    default:
      throw new Error("Unsupported document format.");
  }
}

export async function openClientJobPacketPdf(packet: ClientJobPacketGroup): Promise<void> {
  const htmlPages = packet.allDocs.map((doc) =>
    wrapSingleDocHtml(renderSingleClientDocInnerHtml(doc))
  );

  const sb = createClient();
      const { data: { session } } = await sb.auth.getSession();
      const res = await fetch("/api/generate-binder", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
        },
    body: JSON.stringify({ htmlDocuments: htmlPages }),
  });

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || `Packet PDF generation failed (${res.status})`);
  }

  const arrayBuffer = await res.arrayBuffer();
  const pdfDoc = await PDFDocument.load(arrayBuffer);
  const bytes = await pdfDoc.save();
  const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
  const url = window.URL.createObjectURL(blob);
  window.open(url, "_blank", "noopener,noreferrer");
}

export async function openSingleClientDocumentPdf(doc: ClientNormalizedDocument): Promise<void> {
  let innerHtml = "";

  switch (doc.docType) {
    case "jhas":
      innerHtml = renderJhaHtml(
        doc.rawRecord,
        doc.jhaAcks || [],
        `Nestlé Springville Client Copy (${doc.date})`
      );
      break;
    case "tool_checks":
      innerHtml = renderToolInspectionHtml(doc.rawRecord);
      break;
    case "grinders":
      innerHtml = renderGrinderHtml(doc.rawRecord);
      break;
    case "forklifts":
      innerHtml = renderForkliftHtml(doc.rawRecord);
      break;
    case "scissor_lifts":
      innerHtml = renderScissorLiftHtml(doc.rawRecord);
      break;
    case "boom_lifts":
      innerHtml = renderBoomLiftHtml(doc.rawRecord);
      break;
    case "ladders":
      innerHtml = renderLadderHtml(doc.rawRecord);
      break;
    case "fall_protection":
      innerHtml = renderFallProtectionHtml(doc.rawRecord);
      break;
    case "risk_predictions":
      innerHtml = renderRiskPredictionHtml(doc.rawRecord);
      break;
    default:
      throw new Error("Unsupported document format.");
  }

  const fullHtml = wrapSingleDocHtml(innerHtml);

  const sb = createClient();
      const { data: { session } } = await sb.auth.getSession();
      const res = await fetch("/api/generate-binder", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
        },
    body: JSON.stringify({ htmlDocuments: [fullHtml] }),
  });

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || `PDF generation failed (${res.status})`);
  }

  const arrayBuffer = await res.arrayBuffer();
  const pdfDoc = await PDFDocument.load(arrayBuffer);
  const bytes = await pdfDoc.save();
  const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
  const url = window.URL.createObjectURL(blob);
  window.open(url, "_blank", "noopener,noreferrer");
}

/**
 * Compiles and downloads a multi-document PDF binder for Nestle Springville,
 * enforcing the 12:00 AM Mountain Time daily cutoff and prior-month Risk Prediction rule.
 */
export async function printClientFilteredBinder(params: {
  allDocs: ClientNormalizedDocument[];
  selectedFormTypes: ClientDocType[];
  startDate: string;
  endDate: string;
  jhaSignatureScope: JhaSignatureScope;
  clientUserName: string;
  allowLiveData?: boolean;
  onProgress?: (progress: BinderCompileProgress) => void;
}): Promise<number> {
  const todayMt = getMountainTodayDateStr();
  const currentMonthStartMt = getMountainCurrentMonthStartStr();
  const allowLive =
    Boolean(params.allowLiveData) ||
    params.allDocs.some((d) => Boolean(d.hostLiveMode));

  const eligibleDocs = params.allDocs.filter((doc) => {
    if (!params.selectedFormTypes.includes(doc.docType)) return false;
    if (doc.date < params.startDate || doc.date > params.endDate) return false;
    if (!allowLive && doc.date >= todayMt) return false;
    if (!allowLive && doc.docType === "risk_predictions" && doc.date >= currentMonthStartMt) return false;
    return true;
  });

  const records = {
    jhas: eligibleDocs
      .filter((d) => d.docType === "jhas")
      .map((d) => ({
        jha: d.rawRecord,
        acks: (d.jhaAcks || []).filter((a) => {
          if (allowLive || !a.signed_at) return true;
          const ackMt = getSiteDateStr(d.rawRecord?.location || "Nestle Springville", a.signed_at);
          return ackMt < todayMt;
        }),
      })),
    toolChecks: eligibleDocs.filter((d) => d.docType === "tool_checks").map((d) => d.rawRecord),
    grinders: eligibleDocs.filter((d) => d.docType === "grinders").map((d) => d.rawRecord),
    forklifts: eligibleDocs.filter((d) => d.docType === "forklifts").map((d) => d.rawRecord),
    scissorLifts: eligibleDocs.filter((d) => d.docType === "scissor_lifts").map((d) => d.rawRecord),
    boomLifts: eligibleDocs.filter((d) => d.docType === "boom_lifts").map((d) => d.rawRecord),
    ladders: eligibleDocs.filter((d) => d.docType === "ladders").map((d) => d.rawRecord),
    fallProtections: eligibleDocs.filter((d) => d.docType === "fall_protection").map((d) => d.rawRecord),
    riskPredictions: eligibleDocs.filter((d) => d.docType === "risk_predictions").map((d) => d.rawRecord),
  };

  await printMasterComplianceBinder({
    location: "Nestle Springville",
    startDate: params.startDate,
    endDate: params.endDate,
    compilingManager: `${params.clientUserName} (Nestlé Host Review)`,
    selectedFormTypes: params.selectedFormTypes,
    jhaSignatureScope: params.jhaSignatureScope,
    onProgress: params.onProgress,
    records,
  });

  return eligibleDocs.length;
}
import { SupabaseClient } from "@supabase/supabase-js";
import { getSiteDateStr } from "@/lib/time/siteTime";

export type SubReviewType = "HOST_ANNUAL" | "IMC_SEMI_ANNUAL";

export interface SubcontractorCompanySummary {
  id: string;
  companyName: string;
  location: string;
  isActive: boolean;
}

export interface SubcontractorHostTraining {
  id: string;
  subcontractor_profile_id: string;
  company_name: string;
  location: string;
  worker_name: string;
  training_date: string;
  expiration_date: string;
  notes?: string | null;
  logged_by?: string | null;
  created_at?: string;
}

export interface SubcontractorComplianceReview {
  id: string;
  subcontractor_profile_id: string;
  company_name: string;
  location: string;
  review_type: SubReviewType;
  reviewed_date: string;
  next_due_date: string;
  reviewer_name: string;
  reviewer_id?: string | null;
  notes?: string | null;
  created_at?: string;
}

export type ComplianceWindowStatus = "VALID" | "DUE_SOON" | "OVERDUE" | "MISSING";

export function addMonthsToDateStr(dateStr: string, months: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(Date.UTC(y, m - 1 + months, d, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

export function evaluateDateWindow(
  dueDateStr: string | null | undefined,
  location?: string | null
): { status: ComplianceWindowStatus; daysRemaining: number | null } {
  if (!dueDateStr) return { status: "MISSING", daysRemaining: null };
  const todayStr = getSiteDateStr(location || undefined);
  const [ty, tm, td] = todayStr.split("-").map(Number);
  const [dy, dm, dd] = dueDateStr.split("-").map(Number);
  if (!ty || !dy) return { status: "MISSING", daysRemaining: null };

  const todayMs = Date.UTC(ty, tm - 1, td);
  const dueMs = Date.UTC(dy, dm - 1, dd);
  const diffDays = Math.round((dueMs - todayMs) / (1000 * 60 * 60 * 24));

  if (diffDays < 0) return { status: "OVERDUE", daysRemaining: diffDays };
  if (diffDays <= 30) return { status: "DUE_SOON", daysRemaining: diffDays };
  return { status: "VALID", daysRemaining: diffDays };
}

export async function fetchSubcontractorTrainingLedger(
  supabase: SupabaseClient,
  options?: { location?: string | null; subcontractorProfileId?: string | null }
): Promise<{
  companies: SubcontractorCompanySummary[];
  trainings: SubcontractorHostTraining[];
  reviews: SubcontractorComplianceReview[];
}> {
  const filterLoc = options?.location && options.location !== "ALL"
    ? options.location.trim().toLowerCase()
    : null;
  const filterSubId = options?.subcontractorProfileId || null;

  let profileQuery = supabase
    .from("profiles")
    .select("id, first_name, nickname, location, role, is_active")
    .eq("role", "subcontractor")
    .order("first_name", { ascending: true });

  if (filterSubId) {
    profileQuery = profileQuery.eq("id", filterSubId);
  }

  const [profilesRes, trainingsRes, reviewsRes] = await Promise.all([
    profileQuery,
    supabase
      .from("subcontractor_host_trainings")
      .select("*")
      .order("training_date", { ascending: false }),
    supabase
      .from("subcontractor_compliance_reviews")
      .select("*")
      .order("reviewed_date", { ascending: false }),
  ]);

  const rawCompanies: SubcontractorCompanySummary[] = (profilesRes.data || [])
    .map((p: any) => ({
      id: p.id,
      companyName: (p.nickname || p.first_name || "Subcontractor").trim(),
      location: (p.location || "Springville Shop").trim(),
      isActive: p.is_active !== false,
    }))
    .filter((c) => {
      if (!filterLoc) return true;
      return c.location.toLowerCase() === filterLoc;
    });

  const allowedIds = new Set(rawCompanies.map((c) => c.id));

  const trainings = ((trainingsRes.data || []) as SubcontractorHostTraining[]).filter((t) => {
    if (filterSubId) return t.subcontractor_profile_id === filterSubId;
    if (filterLoc) {
      return (
        allowedIds.has(t.subcontractor_profile_id) ||
        t.location.trim().toLowerCase() === filterLoc
      );
    }
    return true;
  });

  const reviews = ((reviewsRes.data || []) as SubcontractorComplianceReview[]).filter((r) => {
    if (filterSubId) return r.subcontractor_profile_id === filterSubId;
    if (filterLoc) {
      return (
        allowedIds.has(r.subcontractor_profile_id) ||
        r.location.trim().toLowerCase() === filterLoc
      );
    }
    return true;
  });

  return { companies: rawCompanies, trainings, reviews };
}

export async function addSubcontractorHostTraining(
  supabase: SupabaseClient,
  payload: {
    subcontractorProfileId: string;
    companyName: string;
    location: string;
    workerName: string;
    trainingDate: string;
    expirationDate?: string;
    notes?: string;
    loggedBy?: string | null;
  }
): Promise<{ success: boolean; error?: string }> {
  const expDate = payload.expirationDate?.trim() || addMonthsToDateStr(payload.trainingDate, 12);

  const { error } = await supabase.from("subcontractor_host_trainings").insert([
    {
      subcontractor_profile_id: payload.subcontractorProfileId,
      company_name: payload.companyName.trim(),
      location: payload.location.trim(),
      worker_name: payload.workerName.trim(),
      training_date: payload.trainingDate,
      expiration_date: expDate,
      notes: payload.notes?.trim() || null,
      logged_by: payload.loggedBy || null,
    },
  ]);

  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function deleteSubcontractorHostTraining(
  supabase: SupabaseClient,
  trainingId: string
): Promise<{ success: boolean; error?: string }> {
  const { error } = await supabase
    .from("subcontractor_host_trainings")
    .delete()
    .eq("id", trainingId);

  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function recordSubcontractorComplianceReview(
  supabase: SupabaseClient,
  payload: {
    subcontractorProfileId: string;
    companyName: string;
    location: string;
    reviewType: SubReviewType;
    reviewedDate: string;
    reviewerName: string;
    reviewerId?: string | null;
    notes?: string | null;
  }
): Promise<{ success: boolean; error?: string }> {
  const monthsToAdd = payload.reviewType === "HOST_ANNUAL" ? 12 : 6;
  const nextDueDate = addMonthsToDateStr(payload.reviewedDate, monthsToAdd);

  const { error } = await supabase.from("subcontractor_compliance_reviews").insert([
    {
      subcontractor_profile_id: payload.subcontractorProfileId,
      company_name: payload.companyName.trim(),
      location: payload.location.trim(),
      review_type: payload.reviewType,
      reviewed_date: payload.reviewedDate,
      next_due_date: nextDueDate,
      reviewer_name: payload.reviewerName.trim(),
      reviewer_id: payload.reviewerId || null,
      notes: payload.notes?.trim() || null,
    },
  ]);

  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function updateSubcontractorHostTraining(
  supabase: SupabaseClient,
  trainingId: string,
  payload: {
    trainingDate: string;
    expirationDate?: string;
  }
): Promise<{ success: boolean; error?: string }> {
  const expDate =
    payload.expirationDate?.trim() || addMonthsToDateStr(payload.trainingDate, 12);

  const { error } = await supabase
    .from("subcontractor_host_trainings")
    .update({
      training_date: payload.trainingDate,
      expiration_date: expDate,
    })
    .eq("id", trainingId);

  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function updateSubcontractorComplianceReview(
  supabase: SupabaseClient,
  reviewId: string,
  reviewType: SubReviewType,
  reviewedDate: string
): Promise<{ success: boolean; error?: string }> {
  const monthsToAdd = reviewType === "HOST_ANNUAL" ? 12 : 6;
  const nextDueDate = addMonthsToDateStr(reviewedDate, monthsToAdd);

  const { error } = await supabase
    .from("subcontractor_compliance_reviews")
    .update({
      reviewed_date: reviewedDate,
      next_due_date: nextDueDate,
    })
    .eq("id", reviewId);

  if (error) return { success: false, error: error.message };
  return { success: true };
}

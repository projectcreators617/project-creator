import type { BadgeTone } from "@/components/ds/display";
import type { ReportStatus } from "@pc/contracts";

/** Tom do selo de situação da denúncia (o texto vem de MESSAGES). */
export const REPORT_STATUS_TONE: Record<ReportStatus, BadgeTone> = {
  OPEN: "warning",
  IN_REVIEW: "info",
  RESOLVED: "success",
  DISMISSED: "neutral",
};

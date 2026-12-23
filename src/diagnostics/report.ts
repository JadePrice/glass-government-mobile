import { buildMailtoUrl } from "../data/foiaRequests";
import type { LoggedError } from "./errorLog";

export const REPORT_EMAIL = "glassgovernment@proton.me";
/** Some email apps drop a long mailto link, so an emailed report stays short. */
const MAX_BODY = 1800;

export interface ReportInput {
  what: string;
  details: { app?: string; os: string; errors: LoggedError[] } | null;
}

export function buildReport({ what, details }: ReportInput): string {
  const lines = ["Glass Government problem report", "", what.trim() || "(Describe the problem here)"];
  if (details) {
    lines.push("", `App: ${details.app ?? "unknown"}`, `System: ${details.os}`, "");
    if (details.errors.length === 0) {
      lines.push("Recent app errors: none recorded");
    } else {
      lines.push("Recent app errors:");
      for (const e of details.errors) lines.push(`${e.at}  ${e.message}${e.where ? `  [${e.where}]` : ""}`);
    }
  }
  return lines.join("\n");
}

export function reportMailto(report: string): string {
  const body = report.length > MAX_BODY ? `${report.slice(0, MAX_BODY)}\n(cut short; use Share for all of it)` : report;
  return buildMailtoUrl(REPORT_EMAIL, "Glass Government app: problem report", body);
}

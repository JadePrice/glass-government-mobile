import { assertAllowedFetchUrl } from "./allowlist";
import type { SqliteAdapter } from "./db";

export const STATIC_FOIA_TEMPLATES_URL =
  "https://glassgovernment.org/feeds/data/foia-templates.v1.json";

export interface FoiaAgencyTemplate {
  jurisdiction: string;
  agency_slug: string;
  agency_name: string;
  custodian_email: string | null;
  portal_url: string | null;
  statute_cite: string;
  /** When the app reminds the requester to follow up. Not a legal deadline. */
  response_business_days: number;
  fee_waiver_clause: string;
}

/**
 * What the law says about response time. Wisconsin sets no number of days
 * (Wis. Stat. § 19.35(4)(a)), so never show response_business_days as one.
 */
export function responseTimeText(template: FoiaAgencyTemplate): string {
  return template.statute_cite.startsWith("Wis. Stat.")
    ? "As soon as practicable and without delay. The law sets no number of days."
    : "See the statute above.";
}

export interface FoiaRequestRow {
  id: string;
  dossier_id: string | null;
  jurisdiction: string;
  agency_name: string;
  custodian_email: string;
  subject: string;
  body: string;
  source_context: string;
  status: "draft" | "sent" | "responded" | "closed";
  sent_at: string | null;
  follow_up_at: string | null;
  notification_id: string | null;
  attached_pdf_uri: string | null;
  created_at: string;
}

export const FALLBACK_FOIA_TEMPLATES: readonly FoiaAgencyTemplate[] = [
  {
    jurisdiction: "madison",
    agency_slug: "city-of-madison-clerk",
    agency_name: "City of Madison Clerk / Records Custodian",
    custodian_email: "clerk@cityofmadison.com",
    portal_url: "https://www.cityofmadison.com/clerk",
    statute_cite: "Wis. Stat. §§ 19.31–19.39",
    response_business_days: 10,
    fee_waiver_clause:
      "Because these records concern public oversight and governance, please waive fees or notify me before incurring charges exceeding $25. Please provide responsive records in electronic format.",
  },
  {
    jurisdiction: "madison",
    agency_slug: "mpd-records",
    agency_name: "Madison Police Department Records",
    // MPD requests go through the City of Madison GovQA portal; no verified email.
    custodian_email: null,
    portal_url: "https://cityofmadison.govqa.us/WEBAPP/_rs/supporthome.aspx",
    statute_cite: "Wis. Stat. §§ 19.31–19.39",
    response_business_days: 10,
    fee_waiver_clause:
      "Because these records concern public oversight and policing transparency, please waive fees or notify me before incurring charges exceeding $25. Please provide responsive records in electronic format.",
  },
  {
    jurisdiction: "dane",
    agency_slug: "dane-county-clerk",
    agency_name: "Dane County Records Custodian",
    // Address Dane County answered a records request from (2026-07-07).
    custodian_email: "record.request@danecounty.gov",
    portal_url: "https://www.danecounty.gov",
    statute_cite: "Wis. Stat. §§ 19.31–19.39",
    response_business_days: 10,
    fee_waiver_clause:
      "Because these records concern public oversight and county governance, please waive fees or notify me before incurring charges exceeding $25. Please provide responsive records in electronic format.",
  },
  {
    jurisdiction: "dane",
    agency_slug: "dane-county-sheriff",
    agency_name: "Dane County Sheriff's Office Records",
    // Published on the Sheriff's Records page (checked 2026-07-29); the online
    // form is the designated channel, the email is the paper trail.
    custodian_email: "sheriff.records@danesheriff.com",
    portal_url: "https://danesheriff.com/records/request",
    statute_cite: "Wis. Stat. §§ 19.31–19.39",
    response_business_days: 10,
    fee_waiver_clause:
      "Because these records concern public oversight and law enforcement transparency, please waive fees or notify me before incurring charges exceeding $25. Please provide responsive records in electronic format.",
  },
  {
    jurisdiction: "state",
    agency_slug: "wi-doj-open-gov",
    agency_name: "Wisconsin DOJ Office of Open Government",
    // The Office of Open Government advises on the law; it is not a custodian
    // for other agencies' records, and we have no verified address for it.
    custodian_email: null,
    portal_url: "https://www.wisdoj.gov/Pages/AboutUs/office-of-open-government.aspx",
    statute_cite: "Wis. Stat. §§ 19.31–19.39",
    response_business_days: 10,
    fee_waiver_clause:
      "Because these records concern public oversight and state governance, please waive fees or notify me before incurring charges exceeding $25. Please provide responsive records in electronic format.",
  },
];

export interface FoiaScenarioTemplate {
  id: string;
  label: string;
  topic: string;
  recordTypes: string[];
}

export const FOIA_SCENARIO_TEMPLATES: readonly FoiaScenarioTemplate[] = [
  {
    id: "alpr-flock",
    label: "ALPR / Flock Contract",
    topic: "Automated License Plate Reader (ALPR) / Flock Safety contracts, invoices, audit logs, and data-sharing policies",
    recordTypes: ["Contracts & invoices", "Policies & memos", "ALPR / BWC logs"],
  },
  {
    id: "bwc-incident",
    label: "Body Camera / Incident",
    topic: "Body-worn camera video, dispatch audio, and incident reports",
    recordTypes: ["ALPR / BWC logs", "Policies & memos"],
  },
  {
    id: "agency-emails",
    label: "Emails & Memos",
    topic: "Agency emails, memos, and meeting correspondence",
    recordTypes: ["Emails & correspondence", "Policies & memos"],
  },
  {
    id: "pfas-env",
    label: "PFAS / Environmental",
    topic: "PFAS sampling data, remediation correspondence, and agency testing reports",
    recordTypes: ["Emails & correspondence", "Contracts & invoices", "Policies & memos"],
  },
];

export const WI_OPEN_RECORDS_BEST_PRACTICE =
  "Keep a dated copy of this request. You can ask in writing or orally, and in general a custodian cannot refuse because you will not give your name or say why you want the records (Wis. Stat. § 19.35(1)(i)). If a written request is denied, even in part, the denial must be in writing and give specific reasons (§ 19.35(4)(b)).";

function isUsableTemplate(t: FoiaAgencyTemplate | null): boolean {
  const text = [t?.agency_slug, t?.agency_name, t?.jurisdiction, t?.statute_cite, t?.fee_waiver_clause];
  return text.every((v) => typeof v === "string" && v.trim() !== "") && Number(t?.response_business_days) > 0;
}

export async function fetchFoiaTemplates(
  fetchImpl?: typeof fetch,
): Promise<FoiaAgencyTemplate[]> {
  try {
    const fetcher = fetchImpl ?? fetch;
    const url = assertAllowedFetchUrl(STATIC_FOIA_TEMPLATES_URL).toString();
    const res = await fetcher(url, { cache: "no-store" });
    if (!res.ok) return [...FALLBACK_FOIA_TEMPLATES];
    const data = (await res.json()) as { templates?: FoiaAgencyTemplate[] };
    // A template with a missing part would show "undefined" in someone's letter.
    const usable = Array.isArray(data?.templates) ? data.templates.filter(isUsableTemplate) : [];
    if (usable.length > 0) return usable;
    return [...FALLBACK_FOIA_TEMPLATES];
  } catch {
    return [...FALLBACK_FOIA_TEMPLATES];
  }
}

export function buildRequestDraft(opts: {
  template: FoiaAgencyTemplate;
  topic: string;
  dateFrom?: string;
  dateTo?: string;
  recordTypes?: string[];
}): { subject: string; body: string } {
  const topic = opts.topic.trim() || "public records";
  const types =
    opts.recordTypes && opts.recordTypes.length > 0
      ? opts.recordTypes.join(", ")
      : "emails, memos, contracts, and related records";
  const dateRange =
    opts.dateFrom || opts.dateTo
      ? ` for the period ${opts.dateFrom || "earliest available"} through ${opts.dateTo || "present"}`
      : "";
  const needsPreservation =
    opts.recordTypes?.some((t) => /alpr|bwc|video|audio|log/i.test(t)) ?? false;
  const subject = `Open Records Request (${opts.template.statute_cite}): ${topic}`;
  const parts = [
    `Dear ${opts.template.agency_name}:`,
    `Pursuant to the Wisconsin Open Records Law (${opts.template.statute_cite}), I request access to and copies of ${types} concerning ${topic}${dateRange}.`,
    ...(needsPreservation
      ? [
          "Please preserve any responsive audio, video, or electronic log data that may be subject to routine retention or overwrite schedules while this request is pending.",
        ]
      : []),
    "Please provide responsive records in native electronic format (such as PDF, CSV, or original email files) to minimize reproduction costs.",
    `Under Wis. Stat. § 19.35(4)(a), please respond as soon as practicable and without delay.`,
    opts.template.fee_waiver_clause,
    "If any portion is withheld, please identify the specific statutory basis for withholding and release all reasonably segregable non-exempt portions. If records can be produced on a rolling basis, please do so.",
    "Thank you for your assistance.",
  ];
  return { subject, body: parts.join("\n\n") };
}

/**
 * Move a hand-edited letter to another agency: its greeting and fee paragraph.
 * `ok` is false when the old agency is still named, so the screen can say so.
 */
export function retargetLetter(
  body: string,
  from: FoiaAgencyTemplate,
  to: FoiaAgencyTemplate,
): { body: string; ok: boolean } {
  const next = body
    .split(from.agency_name).join(to.agency_name)
    .split(from.fee_waiver_clause).join(to.fee_waiver_clause);
  return { body: next, ok: next.includes(to.agency_name) };
}

export function addBusinessDaysIso(from: Date, businessDays: number): string {
  const d = new Date(from.getTime());
  let remaining = Math.max(0, Math.floor(businessDays));
  while (remaining > 0) {
    d.setDate(d.getDate() + 1);
    const dow = d.getDay();
    if (dow !== 0 && dow !== 6) remaining--;
  }
  return d.toISOString();
}

export function buildMailtoUrl(to: string, subject: string, body: string): string {
  const recipient = encodeURIComponent(to.trim());
  const params = `subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  return `mailto:${recipient}?${params}`;
}

export async function createFoiaRequest(
  db: SqliteAdapter,
  input: {
    id?: string;
    dossier_id?: string | null;
    jurisdiction: string;
    agency_name: string;
    custodian_email?: string;
    subject: string;
    body: string;
    source_context?: string;
    status?: FoiaRequestRow["status"];
    follow_up_at?: string | null;
    notification_id?: string | null;
  },
): Promise<FoiaRequestRow> {
  const now = new Date().toISOString();
  const row: FoiaRequestRow = {
    id: input.id ?? `foia-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    dossier_id: input.dossier_id ?? null,
    jurisdiction: input.jurisdiction,
    agency_name: input.agency_name,
    custodian_email: input.custodian_email ?? "",
    subject: input.subject,
    body: input.body,
    source_context: input.source_context ?? "",
    status: input.status ?? "draft",
    sent_at: input.status === "sent" ? now : null,
    follow_up_at: input.follow_up_at ?? null,
    notification_id: input.notification_id ?? null,
    attached_pdf_uri: null,
    created_at: now,
  };
  await db.runAsync(
    `INSERT INTO foia_requests (
      id, dossier_id, jurisdiction, agency_name, custodian_email,
      subject, body, source_context, status, sent_at, follow_up_at,
      notification_id, attached_pdf_uri, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      row.id,
      row.dossier_id,
      row.jurisdiction,
      row.agency_name,
      row.custodian_email,
      row.subject,
      row.body,
      row.source_context,
      row.status,
      row.sent_at,
      row.follow_up_at,
      row.notification_id,
      row.attached_pdf_uri,
      row.created_at,
    ],
  );
  return row;
}

/** Save new text for a request already on the device. False when it is gone. */
export async function updateFoiaRequestText(
  db: SqliteAdapter,
  id: string,
  input: Pick<FoiaRequestRow, "jurisdiction" | "agency_name" | "custodian_email" | "subject" | "body">,
): Promise<boolean> {
  const row = await db.getFirstAsync<{ id: string }>("SELECT id FROM foia_requests WHERE id = ?", [id]);
  if (!row) return false;
  await db.runAsync(
    "UPDATE foia_requests SET jurisdiction = ?, agency_name = ?, custodian_email = ?, subject = ?, body = ? WHERE id = ?",
    [input.jurisdiction, input.agency_name, input.custodian_email, input.subject, input.body, id],
  );
  return true;
}

export async function listFoiaRequests(db: SqliteAdapter): Promise<FoiaRequestRow[]> {
  try {
    const rows = await db.getAllAsync<FoiaRequestRow>(
      "SELECT * FROM foia_requests ORDER BY created_at DESC",
    );
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

export async function markFoiaRequestSent(
  db: SqliteAdapter,
  id: string,
  followUpAt?: string | null,
  notificationId?: string | null,
): Promise<void> {
  const now = new Date().toISOString();
  await db.runAsync(
    "UPDATE foia_requests SET status = 'sent', sent_at = ?, follow_up_at = ?, notification_id = ? WHERE id = ?",
    [now, followUpAt ?? null, notificationId ?? null, id],
  );
}

export async function attachFoiaResponsePdf(
  db: SqliteAdapter,
  id: string,
  uri: string,
): Promise<void> {
  await db.runAsync(
    "UPDATE foia_requests SET status = 'responded', attached_pdf_uri = ? WHERE id = ?",
    [uri, id],
  );
}

export async function deleteFoiaRequest(db: SqliteAdapter, id: string): Promise<void> {
  await db.runAsync("DELETE FROM foia_requests WHERE id = ?", [id]);
}

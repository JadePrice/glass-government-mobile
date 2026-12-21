import type { Dossier, DossierItem, StaticMeetingEvent, StoredRecord } from "../types/contracts";
import { shareFile, writeExportText } from "./files";
import { tidyRecordSummary } from "./libraryView";

export function escapeCsvCell(value: unknown): string {
  const s = value === null || value === undefined ? "" : String(value);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function toCsv(headers: readonly string[], rows: Array<Array<unknown>>): string {
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((r) => r.map(escapeCsvCell).join(",")),
  ];
  return `${lines.join("\n")}\n`;
}

/**
 * Matches the column shape of `scripts/legiskit/export.py` `EVENT_COLUMNS`.
 */
export function meetingsToCsv(events: StaticMeetingEvent[]): string {
  const headers = [
    "jurisdiction",
    "event_id",
    "body",
    "date",
    "time",
    "agenda_status",
    "minutes_status",
    "agenda_url",
    "minutes_url",
    "source_url",
    "as_of",
  ] as const;
  return toCsv(
    headers,
    events.map((ev) => [
      ev.jurisdiction,
      ev.event_id,
      ev.body,
      ev.date,
      ev.time,
      ev.agenda_status,
      ev.minutes_status,
      ev.agenda_url,
      ev.minutes_url,
      ev.source_url,
      ev.as_of,
    ]),
  );
}

export function recordsToCsv(records: StoredRecord[]): string {
  const headers = [
    "slug",
    "title",
    "agency",
    "date",
    "collection",
    "citation",
    "archive_url",
    "sha256",
  ] as const;
  return toCsv(
    headers,
    records.map((rec) => [
      rec.slug,
      rec.title,
      rec.agency,
      rec.date,
      rec.group,
      rec.citation,
      rec.archive_url,
      rec.file?.sha256 ?? "",
    ]),
  );
}

export function recordsToMarkdownCitations(
  records: StoredRecord[],
  heading = "Glass Government Reading Room Citations",
): string {
  const lines: string[] = [`# ${heading}`, ""];
  for (const rec of records) {
    lines.push(`## ${rec.title}`);
    if (rec.agency || rec.date) {
      lines.push(`- Agency / Date: ${[rec.agency, rec.date].filter(Boolean).join(" | ")}`);
    }
    if (rec.citations?.mla) lines.push(`- MLA: ${rec.citations.mla}`);
    if (rec.citations?.chicago) lines.push(`- Chicago: ${rec.citations.chicago}`);
    if (rec.citations?.apa) lines.push(`- APA: ${rec.citations.apa}`);
    if (!rec.citations?.mla && !rec.citations?.chicago && !rec.citations?.apa && rec.citation) {
      lines.push(`- Citation: ${rec.citation}`);
    }
    if (rec.archive_url) lines.push(`- Archive URL: ${rec.archive_url}`);
    if (rec.file?.sha256) lines.push(`- SHA-256: ${rec.file.sha256}`);
    const clean = tidyRecordSummary(rec.summary);
    if (clean) lines.push(`- Summary: ${clean.replace(/\s+/g, " ").slice(0, 280)}`);
    lines.push("");
  }
  return `${lines.join("\n")}\n`;
}

export function dossierToMarkdown(dossier: Dossier, items: DossierItem[]): string {
  const lines: string[] = [`# Dossier: ${dossier.name}`, ""];
  if (dossier.description) {
    lines.push(dossier.description, "");
  }
  for (const item of items) {
    const pagePart = item.page_n ? ` (p. ${item.page_n})` : "";
    const tombstonePart = item.tombstone ? ` [Retracted: ${item.tombstone}]` : "";
    lines.push(`- [${item.kind}] ${item.title_snapshot}${pagePart}${tombstonePart} (${item.target_key})`);
  }
  lines.push("");
  return `${lines.join("\n")}\n`;
}

/**
 * Richer Markdown citation brief for journalists, attorneys, and public commenters:
 * includes agency, canonical archive URL, preferred citation, and SHA-256 provenance.
 */
export function dossierToMarkdownBrief(
  dossier: Dossier,
  items: DossierItem[],
  recordsBySlug: ReadonlyMap<string, StoredRecord> | Record<string, StoredRecord>,
): string {
  const lookup = (slug: string): StoredRecord | undefined =>
    recordsBySlug instanceof Map
      ? recordsBySlug.get(slug)
      : (recordsBySlug as Record<string, StoredRecord>)[slug];
  const lines: string[] = [`# ${dossier.name}`, ""];
  if (dossier.description) {
    lines.push(dossier.description, "");
  }
  lines.push(`Items: ${items.length}`, "");
  for (const item of items) {
    const rec = item.kind === "record" ? lookup(item.target_key) : undefined;
    const pagePart = item.page_n ? ` (p. ${item.page_n})` : "";
    lines.push(`## ${item.title_snapshot || rec?.title || item.target_key}${pagePart}`);
    if (item.tombstone) {
      lines.push(`- Status: Retracted (${item.tombstone})`);
    }
    if (rec?.agency || rec?.date) {
      lines.push(`- Agency / Date: ${[rec.agency, rec.date].filter(Boolean).join(" | ")}`);
    }
    const cite =
      rec?.citations?.mla || rec?.citations?.chicago || rec?.citations?.apa || rec?.citation;
    if (cite) lines.push(`- Citation: ${cite}`);
    if (rec?.archive_url) lines.push(`- Source URL: ${rec.archive_url}`);
    if (rec?.file?.sha256) lines.push(`- SHA-256: \`${rec.file.sha256}\``);
    lines.push("");
  }
  return `${lines.join("\n")}\n`;
}

export async function shareExportText(
  filename: string,
  content: string,
  mimeType: string,
  title?: string,
): Promise<boolean> {
  const uri = await writeExportText(filename, content);
  return shareFile(uri, { mimeType, title });
}

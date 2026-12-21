import {
  dossierToMarkdown,
  dossierToMarkdownBrief,
  escapeCsvCell,
  meetingsToCsv,
  recordsToCsv,
  recordsToMarkdownCitations,
} from "../../src/data/dataExport";
import type { StaticMeetingEvent, StoredRecord } from "../../src/types/contracts";

describe("dataExport", () => {
  it("escapes CSV commas, quotes, and newlines properly", () => {
    expect(escapeCsvCell('Common "Council", Room 201')).toBe('"Common ""Council"", Room 201"');
    expect(escapeCsvCell("plain")).toBe("plain");
  });

  it("exports meetings matching Legiskit export columns", () => {
    const events: StaticMeetingEvent[] = [
      {
        jurisdiction: "madison",
        event_id: "28492",
        body: "Common Council",
        date: "2026-12-08",
        time: "6:30 PM",
        agenda_status: "Approved",
        minutes_status: "Draft",
        agenda_url: "",
        minutes_url: "",
        source_url: "https://madison.legistar.com/1",
        as_of: "2026-12-07T12:00:00Z",
        scheduled_only: false,
      },
    ];
    const csv = meetingsToCsv(events);
    expect(csv.startsWith("jurisdiction,event_id,body,date,time,agenda_status")).toBe(true);
    expect(csv).toContain("madison,28492,Common Council,2026-12-08,6:30 PM,Approved");
  });

  it("exports records to CSV and Markdown citations with SHA-256", () => {
    const rec: StoredRecord = {
      slug: "flock-msa",
      title: "Flock MSA",
      citation: "Flock Cite",
      citations: { mla: "MLA Form.", chicago: "Chicago Form." },
      agency: "Madison PD",
      date: "2026-05-01",
      summary: "1\n\nContract text.",
      notes: "",
      verified: "",
      archive_url: "https://glassgovernment.org/library/flock-msa/",
      group: "ALPR",
      facets: {},
      browse: {},
      badge: "",
      badge_kind: "",
      added: "2026-05-02",
      sort_title: "Flock MSA",
      display: {},
      file: {
        url: "https://glassgovernment.org/file.pdf",
        download_url: "https://glassgovernment.org/file.pdf",
        sha256: "a".repeat(64),
        bytes: 100,
        ext: "pdf",
        mime: "application/pdf",
      },
      pages_url: null,
      thumb_url: null,
      download_state: "none",
      local_pdf_path: null,
      local_pdf_sha256: null,
      verified_at: null,
      last_read_page: 1,
    };

    const csv = recordsToCsv([rec]);
    expect(csv).toContain(`flock-msa,Flock MSA,Madison PD,2026-05-01,ALPR`);
    expect(csv).toContain("a".repeat(64));

    const md = recordsToMarkdownCitations([rec]);
    expect(md).toContain("## Flock MSA");
    expect(md).toContain("- MLA: MLA Form.");
    expect(md).toContain("- Chicago: Chicago Form.");
    expect(md).toContain(`- SHA-256: ${"a".repeat(64)}`);
    expect(md).toContain("Contract text.");

    const dosMd = dossierToMarkdown(
      { id: "d1", name: "Audit", description: "ALPR audit", created_at: "", updated_at: "" },
      [
        {
          id: "i1",
          dossier_id: "d1",
          kind: "record",
          target_key: "flock-msa",
          title_snapshot: "Flock MSA",
          page_n: 3,
          created_at: "",
        },
      ],
    );
    expect(dosMd).toContain("# Dossier: Audit");
    expect(dosMd).toContain("- [record] Flock MSA (p. 3) (flock-msa)");

    const brief = dossierToMarkdownBrief(
      { id: "d1", name: "Audit", description: "ALPR audit", created_at: "", updated_at: "" },
      [
        {
          id: "i1",
          dossier_id: "d1",
          kind: "record",
          target_key: "flock-msa",
          title_snapshot: "Flock MSA",
          page_n: 3,
          created_at: "",
        },
      ],
      new Map([[rec.slug, rec]]),
    );
    expect(brief).toContain("# Audit");
    expect(brief).toContain("## Flock MSA (p. 3)");
    expect(brief).toContain("- Citation: MLA Form.");
    expect(brief).toContain(`- SHA-256: \`${"a".repeat(64)}\``);
  });
});

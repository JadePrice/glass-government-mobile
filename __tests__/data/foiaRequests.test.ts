import { initDatabase } from "../../src/data/db";
import {
  addBusinessDaysIso,
  attachFoiaResponsePdf,
  buildMailtoUrl,
  buildRequestDraft,
  createFoiaRequest,
  deleteFoiaRequest,
  FALLBACK_FOIA_TEMPLATES,
  FOIA_SCENARIO_TEMPLATES,
  listFoiaRequests,
  markFoiaRequestSent,
  retargetLetter,
  updateFoiaRequestText,
  WI_OPEN_RECORDS_BEST_PRACTICE,
} from "../../src/data/foiaRequests";
import { InMemorySqliteAdapter } from "../helpers/inMemoryDb";

describe("foiaRequests", () => {
  it("builds Wisconsin Open Records drafts and mailto URLs", () => {
    const draft = buildRequestDraft({
      template: FALLBACK_FOIA_TEMPLATES[0],
      topic: "Flock ALPR contract",
      dateFrom: "2026-01-01",
      dateTo: "2026-12-01",
      recordTypes: ["Contracts & invoices", "ALPR / BWC logs"],
    });
    expect(draft.subject).toContain("Wis. Stat.");
    expect(draft.subject).toContain("Flock ALPR contract");
    expect(draft.body).toContain("Contracts & invoices");
    expect(draft.body).toContain("2026-01-01 through 2026-12-01");
    expect(draft.body).toContain("Please preserve any responsive audio, video, or electronic log data");
    expect(draft.body).toContain("reasonably segregable non-exempt portions");
    expect(FOIA_SCENARIO_TEMPLATES.length).toBeGreaterThanOrEqual(4);

    const mailto = buildMailtoUrl("clerk@cityofmadison.com", draft.subject, draft.body);
    expect(mailto.startsWith("mailto:clerk%40cityofmadison.com?subject=")).toBe(true);
  });

  it("persists, marks sent, attaches response PDF, and deletes requests", async () => {
    const db = new InMemorySqliteAdapter();
    await initDatabase(db);

    const row = await createFoiaRequest(db, {
      jurisdiction: "madison",
      agency_name: "City of Madison Clerk",
      custodian_email: "clerk@cityofmadison.com",
      subject: "ALPR Request",
      body: "Body text",
      source_context: "meeting:madison:28492",
    });

    let all = await listFoiaRequests(db);
    expect(all).toHaveLength(1);
    expect(all[0].status).toBe("draft");

    const due = addBusinessDaysIso(new Date("2026-12-21T12:00:00Z"), 10);
    await markFoiaRequestSent(db, row.id, due);
    all = await listFoiaRequests(db);
    expect(all[0].status).toBe("sent");
    expect(all[0].follow_up_at).toBe(due);

    await attachFoiaResponsePdf(db, row.id, "file:///docs/response.pdf");
    all = await listFoiaRequests(db);
    expect(all[0].status).toBe("responded");
    expect(all[0].attached_pdf_uri).toBe("file:///docs/response.pdf");

    await deleteFoiaRequest(db, row.id);
    expect(await listFoiaRequests(db)).toHaveLength(0);
  });
});

describe("retargetLetter", () => {
  const [from, to] = FALLBACK_FOIA_TEMPLATES;
  const draft = buildRequestDraft({ template: from, topic: "contracts", dateFrom: "", dateTo: "", recordTypes: [] });

  it("readdresses a hand-edited letter and keeps the edits", () => {
    const moved = retargetLetter(`${draft.body}\nMy own sentence.`, from, to);
    expect(moved.ok).toBe(true);
    expect(moved.body).toContain(to.agency_name);
    expect(moved.body).not.toContain(from.agency_name);
    expect(moved.body).toContain("My own sentence.");
  });

  it("says so when the letter no longer names an agency", () => {
    expect(retargetLetter("To whom it may concern", from, to).ok).toBe(false);
  });
});

it("updates a saved request instead of adding another", async () => {
  const db = new InMemorySqliteAdapter();
  await initDatabase(db);
  const text = { jurisdiction: "madison", agency_name: "Clerk", custodian_email: "", subject: "A", body: "B" };
  const row = await createFoiaRequest(db, { ...text, source_context: "" });
  expect(await updateFoiaRequestText(db, row.id, { ...text, subject: "New" })).toBe(true);
  expect((await listFoiaRequests(db)).map((r) => r.subject)).toEqual(["New"]);
  expect(await updateFoiaRequestText(db, "gone", text)).toBe(false);
});

describe("FALLBACK_FOIA_TEMPLATES contacts", () => {
  // Every address here was checked against a primary source (an agency page or a
  // reply received from that address). Do not add one that was not.
  const VERIFIED_EMAILS = new Set([
    "clerk@cityofmadison.com",
    "record.request@danecounty.gov",
    "sheriff.records@danesheriff.com",
  ]);

  it("uses only verified custodian emails", () => {
    for (const t of FALLBACK_FOIA_TEMPLATES) {
      if (t.custodian_email) {
        expect(VERIFIED_EMAILS.has(t.custodian_email)).toBe(true);
      }
    }
  });

  it("gives every template without an email a portal to use instead", () => {
    for (const t of FALLBACK_FOIA_TEMPLATES) {
      if (!t.custodian_email) {
        expect(t.portal_url).toMatch(/^https:\/\//);
      }
    }
  });
});

describe("WI_OPEN_RECORDS_BEST_PRACTICE", () => {
  it("makes no promise about attorney fees", () => {
    expect(WI_OPEN_RECORDS_BEST_PRACTICE).not.toMatch(/attorney fees/i);
    expect(WI_OPEN_RECORDS_BEST_PRACTICE).toContain("§ 19.35(1)(i)");
  });
});

import { initDatabase } from "../../src/data/db";
import {
  addBusinessDaysIso,
  attachFoiaResponsePdf,
  buildMailtoUrl,
  buildRequestDraft,
  createFoiaRequest,
  deleteFoiaRequest,
  FALLBACK_FOIA_TEMPLATES,
  listFoiaRequests,
  markFoiaRequestSent,
} from "../../src/data/foiaRequests";
import { InMemorySqliteAdapter } from "../helpers/inMemoryDb";

describe("foiaRequests", () => {
  it("builds Wisconsin Open Records drafts and mailto URLs", () => {
    const draft = buildRequestDraft({
      template: FALLBACK_FOIA_TEMPLATES[0],
      topic: "Flock ALPR contract",
      dateFrom: "2026-01-01",
      dateTo: "2026-12-01",
      recordTypes: ["Contracts & invoices"],
    });
    expect(draft.subject).toContain("Wis. Stat.");
    expect(draft.subject).toContain("Flock ALPR contract");
    expect(draft.body).toContain("Contracts & invoices");
    expect(draft.body).toContain("2026-01-01 through 2026-12-01");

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

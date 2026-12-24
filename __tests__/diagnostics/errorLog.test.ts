import { initDatabase } from "../../src/data/db";
import { installErrorLog, logError, MAX_ERRORS, recentErrors, scrub } from "../../src/diagnostics/errorLog";
import { buildReport, reportMailto } from "../../src/diagnostics/report";
import { InMemorySqliteAdapter } from "../helpers/inMemoryDb";

it("takes private text out of error messages but keeps code names", () => {
  const out = scrub(
    'Bad file:///data/user/0/x.pdf near "jane doe" for jane@example.com at https://glassgovernment.org/library/some-record?q=jane, ZIP 53703, \'12 Main St\'',
  );
  for (const secret of ["jane", "53703", "some-record", "x.pdf", "Main"]) expect(out).not.toContain(secret);
  expect(out).toContain("https://glassgovernment.org/[path]");
  expect(scrub("TypeError: undefined is not an object (evaluating 'a.items')")).toContain("'a.items'");
  expect(scrub("Can't find variable: foo")).toBe("Can't find variable: foo");
});

it("keeps only the newest errors, in order", async () => {
  const db = new InMemorySqliteAdapter();
  await initDatabase(db);
  await Promise.all(Array.from({ length: MAX_ERRORS + 2 }, (_, i) => logError(new Error(`e${i}`), async () => db)));
  const list = await recentErrors(db);
  expect(list).toHaveLength(MAX_ERRORS);
  expect(list[0].message).toBe(`Error: e${MAX_ERRORS + 1}`);
});

it("does not throw when the database is unavailable", async () => {
  await expect(
    logError(new Error("x"), async () => {
      throw new Error("no db");
    }),
  ).resolves.toBeUndefined();
});

it("records uncaught errors and still passes them on", () => {
  const previous = jest.fn();
  let handler: (e: unknown, fatal?: boolean) => void = previous;
  const log = jest.fn();
  installErrorLog({ getGlobalHandler: () => handler, setGlobalHandler: (h) => (handler = h) }, log);
  const err = new Error("boom");
  handler(err, true);
  expect(log).toHaveBeenCalledWith(err);
  expect(previous).toHaveBeenCalledWith(err, true);
});

it("leaves the technical details out when asked, and keeps emails short", () => {
  expect(buildReport({ what: "It broke", details: null })).toBe("Glass Government problem report\n\nIt broke");
  const url = reportMailto("x".repeat(5000));
  expect(url.startsWith("mailto:glassgovernment%40proton.me?")).toBe(true);
  expect(url.length).toBeLessThan(2200);
});

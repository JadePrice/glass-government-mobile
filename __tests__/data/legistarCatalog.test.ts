import { initDatabase } from "../../src/data/db";
import {
  fetchLegistarCatalog,
  LOCAL_MEETINGS_INDEX_URL,
  parseLocalMeetingsCatalogHtml,
} from "../../src/data/legistarCatalog";
import { InMemorySqliteAdapter } from "../helpers/inMemoryDb";

const SAMPLE_HTML = `
<ul>
  <li class="ggl-jurisdiction-card" data-list-type="tracked" data-name="city of madison wi cities" data-state="WI" data-beat="cities">
    <a class="ggl-jurisdiction-link" href="https://glassgovernment.org/local-meetings/madison/">City of Madison WI Cities Ingested 67 recent meetings</a>
  </li>
  <li class="ggl-jurisdiction-card" data-list-type="tracked" data-name="city of milwaukee wi cities" data-state="WI" data-beat="cities">
    <a class="ggl-jurisdiction-link" href="https://glassgovernment.org/local-meetings/milwaukee/">City of Milwaukee WI Cities Ingested 53 recent meetings</a>
  </li>
  <li class="ggl-jurisdiction-card" data-list-type="calendar" data-name="city of phoenix az cities" data-state="AZ" data-beat="cities">
    <a class="ggl-jurisdiction-link" href="https://phoenix.legistar.com/Calendar.aspx">City of Phoenix</a>
  </li>
  <li class="ggl-jurisdiction-card" data-list-type="calendar" data-name="evil tracker" data-state="XX" data-beat="cities">
    <a class="ggl-jurisdiction-link" href="https://evil.example.com/Calendar.aspx">Blocked Host</a>
  </li>
</ul>
`;

describe("parseLocalMeetingsCatalogHtml", () => {
  it("parses tracked and calendar entries and filters out off-allowlist portals", () => {
    const parsed = parseLocalMeetingsCatalogHtml(SAMPLE_HTML, ["madison", "dane"]);
    expect(parsed).toHaveLength(3);
    expect(parsed[0]).toMatchObject({
      slug: "madison",
      name: "City of Madison",
      state: "WI",
      beat: "cities",
      listType: "tracked",
      meetingCount: 67,
      inAppSupported: true,
    });
    expect(parsed[1]).toMatchObject({
      slug: "milwaukee",
      name: "City of Milwaukee",
      state: "WI",
      meetingCount: 53,
      inAppSupported: false,
    });
    expect(parsed[2]).toMatchObject({
      slug: "phoenix",
      name: "City of Phoenix",
      state: "AZ",
      listType: "calendar",
      inAppSupported: false,
    });
  });
});

describe("fetchLegistarCatalog", () => {
  it("merges live jurisdictions with upstream directory cards and pins Madison/Dane first", async () => {
    const db = new InMemorySqliteAdapter();
    await initDatabase(db);
    const fetchMock: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("/jurisdictions")) {
        return new Response(
          JSON.stringify({
            jurisdictions: [
              {
                slug: "dane",
                name: "Dane County",
                short_name: "Dane County",
                primary_body_id: 138,
                primary_body_name: "County Board",
                web_host: "dane.legistar.com",
                api_base: "https://webapi.legistar.com/v1/dane",
                watch_url: "https://www.cityofmadison.com/WatchDaneCountyBoard",
                attend_url: null,
                written_inbox: null,
                zip_codes: ["53703"],
              },
              {
                slug: "madison",
                name: "City of Madison",
                short_name: "Madison",
                primary_body_id: 1,
                primary_body_name: "Common Council",
                web_host: "madison.legistar.com",
                api_base: "https://webapi.legistar.com/v1/madison",
                watch_url: "https://www.cityofmadison.com/watchmeetings",
                attend_url: null,
                written_inbox: null,
                zip_codes: ["53703"],
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url === LOCAL_MEETINGS_INDEX_URL) {
        return new Response(SAMPLE_HTML, { status: 200 });
      }
      return new Response("", { status: 404 });
    };

    const entries = await fetchLegistarCatalog(db, fetchMock);
    expect(entries[0].slug).toBe("madison");
    expect(entries[0].meetingCount).toBe(67);
    expect(entries[0].inAppSupported).toBe(true);
    expect(entries[1].slug).toBe("dane");
    expect(entries[1].inAppSupported).toBe(true);
    expect(entries.find((e) => e.slug === "milwaukee")?.inAppSupported).toBe(false);
    expect(entries.find((e) => e.slug === "phoenix")?.portalUrl).toBe(
      "https://phoenix.legistar.com/Calendar.aspx",
    );
  });
});

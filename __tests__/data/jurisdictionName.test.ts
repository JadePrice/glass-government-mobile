import { jurisdictionName, jurisdictionShortName, rememberJurisdictions } from "../../src/data/jurisdictionName";

it("names each place from the feed and never calls an unknown one Madison", () => {
  expect(jurisdictionName("madison")).toBe("City of Madison");
  expect(jurisdictionShortName("madison")).toBe("Madison");
  expect(jurisdictionName("dane")).toBe("Dane County");
  expect(jurisdictionName("sun-prairie")).toBe("Sun Prairie");
  rememberJurisdictions([{ slug: "sun-prairie", name: "City of Sun Prairie", short_name: "Sun Prairie" }] as never);
  expect(jurisdictionName("sun-prairie")).toBe("City of Sun Prairie");
});

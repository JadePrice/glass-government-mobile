import { briefingHasNews, briefingSnapshot } from "../../src/data/hiddenNotices";

describe("a closed briefing", () => {
  const closed = briefingSnapshot({ watchedAlerts: [{ query: "flock", new_count: 3 }], pendingFoiaCount: 1 });

  it("stays closed while nothing is new", () => {
    expect(briefingHasNews(closed, { watchedAlerts: [{ query: "flock", new_count: 3 }], pendingFoiaCount: 1 })).toBe(false);
    expect(briefingHasNews(closed, { watchedAlerts: [{ query: "flock", new_count: 0 }], pendingFoiaCount: 0 })).toBe(false);
  });

  it("returns for new matches or another open request", () => {
    expect(briefingHasNews(closed, { watchedAlerts: [{ query: "flock", new_count: 4 }], pendingFoiaCount: 1 })).toBe(true);
    expect(briefingHasNews(closed, { watchedAlerts: [{ query: "axon", new_count: 1 }], pendingFoiaCount: 1 })).toBe(true);
    expect(briefingHasNews(closed, { watchedAlerts: [], pendingFoiaCount: 2 })).toBe(true);
  });
});

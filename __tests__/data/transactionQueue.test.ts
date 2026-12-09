import { createTransactionQueue } from "../../src/data/db";

describe("createTransactionQueue", () => {
  it("runs overlapping transactions one at a time, in call order", async () => {
    const inQueue = createTransactionQueue();
    let active = 0;
    let maxActive = 0;
    const order: string[] = [];
    const tx = (name: string, ms: number) =>
      inQueue(async () => {
        active++;
        maxActive = Math.max(maxActive, active);
        order.push(`begin ${name}`);
        await new Promise((r) => setTimeout(r, ms));
        order.push(`end ${name}`);
        active--;
        return name;
      });

    const results = await Promise.all([tx("static", 20), tx("ics", 5), tx("live", 1)]);

    expect(results).toEqual(["static", "ics", "live"]);
    expect(maxActive).toBe(1);
    expect(order).toEqual([
      "begin static", "end static",
      "begin ics", "end ics",
      "begin live", "end live",
    ]);
  });

  it("keeps going after a transaction fails, and passes the error to its caller", async () => {
    const inQueue = createTransactionQueue();
    const failed = inQueue(async () => {
      throw new Error("rolled back");
    });
    const next = inQueue(async () => "ok");

    await expect(failed).rejects.toThrow("rolled back");
    await expect(next).resolves.toBe("ok");
  });
});

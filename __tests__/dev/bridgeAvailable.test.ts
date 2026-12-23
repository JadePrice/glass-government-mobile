import { isDevBridgeAvailable } from "../../src/dev/bridgeAvailable";

describe("isDevBridgeAvailable", () => {
  it("is on in development builds", () => {
    expect(isDevBridgeAvailable(true, undefined)).toBe(true);
  });

  it("is off in release builds unless the build flag is exactly 1", () => {
    expect(isDevBridgeAvailable(false, undefined)).toBe(false);
    expect(isDevBridgeAvailable(false, "")).toBe(false);
    expect(isDevBridgeAvailable(false, "true")).toBe(false);
    expect(isDevBridgeAvailable(false, "1")).toBe(true);
  });
});

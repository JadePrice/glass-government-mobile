/**
 * The developer bridge exists only in development builds (`__DEV__`), or in a
 * test build made on purpose with `EXPO_PUBLIC_GG_DEV_BRIDGE=1` set at build time.
 * Store builds from `.github/workflows/release.yml` never carry it: that workflow
 * fails if the variable is set.
 *
 * `process.env.EXPO_PUBLIC_GG_DEV_BRIDGE` must stay in dot notation so Expo
 * inlines it at build time.
 */
export function isDevBridgeAvailable(
  dev: boolean = typeof __DEV__ !== "undefined" && __DEV__,
  flag: string | undefined = process.env.EXPO_PUBLIC_GG_DEV_BRIDGE,
): boolean {
  return dev || flag === "1";
}

export const DEV_BRIDGE_AVAILABLE = isDevBridgeAvailable();

import React from "react";

/**
 * The developer bridge is only in development builds (`__DEV__`) and in test
 * builds made on purpose with `EXPO_PUBLIC_GG_DEV_BRIDGE=1`. Store builds do not
 * contain its code: the bundler works out the condition below at build time and
 * drops the `require`. Keep the condition inline, and `process.env` in dot
 * notation, or the code goes back in. `tools/check-no-dev-bridge.sh` checks it.
 */
type Bridge = typeof import("./bridge");
let bridge: Bridge | null = null;
if ((typeof __DEV__ !== "undefined" && __DEV__) || process.env.EXPO_PUBLIC_GG_DEV_BRIDGE === "1") {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  bridge = require("./bridge") as Bridge;
}

export const DevBridgeProvider: React.ComponentType<{ children: React.ReactNode }> =
  bridge?.DevBridgeProvider ?? (({ children }) => React.createElement(React.Fragment, null, children));

export const DevBridgeSection: React.ComponentType = bridge?.DevBridgeSection ?? (() => null);

export const devPrivacyLines: string[] = bridge?.devPrivacyLines ?? [];

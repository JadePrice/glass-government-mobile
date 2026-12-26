/** Everything the developer bridge adds to the app. Loaded only through ./index.ts. */
export { DevBridgeProvider } from "./DevBridgeProvider";
export { DevBridgeSection } from "./DevBridgeSection";
export const devPrivacyLines = [
  "This is a test build. It includes a developer bridge, off by default, that connects only to this device (127.0.0.1).",
];

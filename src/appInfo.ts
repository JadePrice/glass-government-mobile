/**
 * The app's version as testers see it: "0.1.0 (build 1)". The numbers come
 * from app.json (expo.version, android.versionCode, ios.buildNumber), which
 * tools/release.sh keeps in step with package.json and the git tag.
 */
import { Platform } from "react-native";

export interface ExpoConfigLike {
  version?: string;
  android?: { versionCode?: number };
  ios?: { buildNumber?: string };
}

function loadExpoConfig(): ExpoConfigLike | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("expo-constants") as { default?: { expoConfig?: ExpoConfigLike | null } };
    return mod?.default?.expoConfig ?? null;
  } catch {
    return null;
  }
}

export function appVersionLabel(
  config: ExpoConfigLike | null = loadExpoConfig(),
  os: string = Platform.OS,
): string | undefined {
  if (!config?.version) return undefined;
  const build = os === "android" ? config.android?.versionCode : os === "ios" ? config.ios?.buildNumber : undefined;
  return build !== undefined && build !== null && String(build) !== "" ? `${config.version} (build ${build})` : config.version;
}

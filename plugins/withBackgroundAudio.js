const {
  withInfoPlist,
  withAndroidManifest,
  AndroidConfig,
} = require("@expo/config-plugins");

const TTS_SERVICE_NAME = "org.glassgovernment.mobile.TtsPlaybackService";
const REQUIRED_ANDROID_PERMISSIONS = [
  "android.permission.FOREGROUND_SERVICE",
  "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
];

function withBackgroundAudio(config) {
  config = withInfoPlist(config, (cfg) => {
    const existing = Array.isArray(cfg.modResults.UIBackgroundModes)
      ? cfg.modResults.UIBackgroundModes
      : [];
    if (!existing.includes("audio")) {
      cfg.modResults.UIBackgroundModes = [...existing, "audio"];
    }
    return cfg;
  });

  config = withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults;
    if (!manifest.manifest) {
      manifest.manifest = {};
    }

    const usesPermissions = Array.isArray(manifest.manifest["uses-permission"])
      ? manifest.manifest["uses-permission"]
      : [];

    for (const permission of REQUIRED_ANDROID_PERMISSIONS) {
      const alreadyDeclared = usesPermissions.some(
        (entry) => entry && entry.$ && entry.$["android:name"] === permission
      );
      if (!alreadyDeclared) {
        usesPermissions.push({ $: { "android:name": permission } });
      }
    }
    manifest.manifest["uses-permission"] = usesPermissions;

    const mainApplication =
      AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
    const services = Array.isArray(mainApplication.service)
      ? mainApplication.service
      : [];

    const serviceAttributes = {
      "android:name": TTS_SERVICE_NAME,
      "android:foregroundServiceType": "mediaPlayback",
      "android:exported": "false",
    };

    const existingService = services.find(
      (svc) => svc && svc.$ && svc.$["android:name"] === TTS_SERVICE_NAME
    );

    if (existingService) {
      existingService.$ = {
        ...existingService.$,
        ...serviceAttributes,
      };
    } else {
      mainApplication.service = [...services, { $: serviceAttributes }];
    }

    return cfg;
  });

  return config;
}

module.exports = withBackgroundAudio;

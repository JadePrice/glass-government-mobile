interface FileHasherNativeModule {
  sha256File(fileUri: string): Promise<string>;
}

function getFileHasherModule(): FileHasherNativeModule | null {
  try {
    // Lazy require avoids crashing in Jest/node or environments without native linking.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const core = require("expo-modules-core") as {
      requireNativeModule?: <T>(name: string) => T;
    };
    if (typeof core.requireNativeModule !== "function") {
      return null;
    }
    return core.requireNativeModule<FileHasherNativeModule>("FileHasher");
  } catch {
    return null;
  }
}

/**
 * Compute the lowercase hex SHA-256 digest of a local file by streaming 64 KB chunks
 * in native code so large PDFs never load into JS or native heap memory.
 */
export async function sha256File(fileUri: string): Promise<string> {
  if (!fileUri || typeof fileUri !== "string") {
    throw new Error("sha256File requires a non-empty file URI.");
  }

  const nativeModule = getFileHasherModule();
  if (!nativeModule || typeof nativeModule.sha256File !== "function") {
    throw new Error(
      "Native FileHasher module is unavailable in this runtime. Build a native dev/release client to verify SHA-256 digests."
    );
  }

  return nativeModule.sha256File(fileUri);
}

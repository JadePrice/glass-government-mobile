/**
 * SHA-256 of a string, as lowercase hex.
 *
 * The app's JavaScript engine (Hermes) has no `crypto.subtle` on either
 * platform, so on a phone the WebCrypto path is never taken. Without a
 * fallback, catalog sync skipped its checksum check silently: the self-test
 * on the Android emulator showed it (2026-12-05). The fallback writes the
 * text to a cache file as UTF-8 and hashes it with the app's own native
 * FileHasher module, then deletes the file.
 *
 * Returns null only when neither way exists (callers must then refuse to
 * trust the data, not skip the check).
 */
import { sha256File } from "../../modules/file-hasher";
import { writeCacheText } from "./files";

export interface TextHashDeps {
  subtle?: Pick<SubtleCrypto, "digest"> | null;
  writeTemp?: (name: string, text: string) => Promise<string>;
  hashFile?: (uri: string) => Promise<string>;
  removeTemp?: (uri: string) => Promise<void>;
}

function hex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function removeCacheFile(uri: string): Promise<void> {
  const { File } = await import("expo-file-system");
  const f = new File(uri);
  if (f.exists) f.delete();
}

export async function sha256Text(text: string, deps: TextHashDeps = {}): Promise<string | null> {
  const subtle = deps.subtle === undefined ? globalThis.crypto?.subtle : deps.subtle;
  if (subtle && typeof subtle.digest === "function") {
    return hex(await subtle.digest("SHA-256", new TextEncoder().encode(text)));
  }
  const writeTemp = deps.writeTemp ?? writeCacheText;
  const hashFile = deps.hashFile ?? sha256File;
  const removeTemp = deps.removeTemp ?? removeCacheFile;
  let uri: string | null = null;
  try {
    uri = await writeTemp(`sha256-${Date.now()}.txt`, text);
    return (await hashFile(uri)).trim().toLowerCase();
  } catch {
    return null;
  } finally {
    if (uri) await removeTemp(uri).catch(() => undefined);
  }
}

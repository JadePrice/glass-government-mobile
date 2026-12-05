import { createHash } from "crypto";
import { sha256Text } from "../../src/data/textHash";

const expected = (t: string) => createHash("sha256").update(t, "utf8").digest("hex");

describe("sha256Text", () => {
  const text = '{"title":"Café records — 1"}\n';

  it("uses WebCrypto when the runtime has it", async () => {
    await expect(sha256Text(text)).resolves.toBe(expected(text));
  });

  it("falls back to the native file hasher when crypto.subtle is missing (Hermes on a phone)", async () => {
    const files = new Map<string, string>();
    const removed: string[] = [];
    const got = await sha256Text(text, {
      subtle: null,
      writeTemp: async (name, t) => {
        const uri = `file:///cache/${name}`;
        files.set(uri, t);
        return uri;
      },
      hashFile: async (uri) => expected(files.get(uri)!).toUpperCase(),
      removeTemp: async (uri) => {
        removed.push(uri);
      },
    });
    expect(got).toBe(expected(text));
    expect(removed).toHaveLength(1);
  });

  it("returns null (never a guess) when neither way works, and still cleans up", async () => {
    const removed: string[] = [];
    const got = await sha256Text(text, {
      subtle: null,
      writeTemp: async () => "file:///cache/x.txt",
      hashFile: async () => {
        throw new Error("Native FileHasher module is unavailable");
      },
      removeTemp: async (uri) => {
        removed.push(uri);
      },
    });
    expect(got).toBeNull();
    expect(removed).toEqual(["file:///cache/x.txt"]);
  });
});

export const API_BASE = "https://api.cinerapro.com/skit-planet/";
const encoder = new TextEncoder(),
  decoder = new TextDecoder();
const keyBytes = encoder.encode("8709582754fe3352");
const counter = encoder.encode("a5fe4fb406e6886f");
let key: Promise<CryptoKey> | undefined;
async function decryptResponse(bytes: Uint8Array<ArrayBuffer>) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    const { ctr } = await import("@noble/ciphers/aes.js");
    return ctr(keyBytes, counter).decrypt(bytes);
  }
  key ??= subtle.importKey("raw", keyBytes, "AES-CTR", false, ["decrypt"]);
  return subtle.decrypt({ name: "AES-CTR", counter, length: 128 }, await key, bytes);
}

export async function accountScope(token: string) {
  if (!token) return "guest";
  const bytes = encoder.encode(token);
  const subtle = globalThis.crypto?.subtle;
  const digest = subtle
    ? new Uint8Array(await subtle.digest("SHA-256", bytes))
    : (await import("@noble/hashes/sha2.js")).sha256(bytes);
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function decodeResponse(raw: unknown): Promise<any> {
  if (typeof raw !== "string" || !raw.trim()) return raw;
  let value = raw.trim();
  try {
    const parsed = JSON.parse(value);
    if (typeof parsed !== "string") return parsed;
    value = parsed;
  } catch {}
  try {
    const bytes = Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
    if (bytes[0] === 31 && bytes[1] === 139) {
      if (typeof DecompressionStream !== "function" || typeof Blob.prototype.stream !== "function") {
        const { gunzipSync } = await import("./vendor/gunzip.mjs");
        return JSON.parse(decoder.decode(gunzipSync(bytes)));
      }
      const stream = new Blob([bytes])
        .stream()
        .pipeThrough(new DecompressionStream("gzip"));
      return JSON.parse(await new Response(stream).text());
    }
    const plain = await decryptResponse(bytes);
    return JSON.parse(decoder.decode(plain));
  } catch {
    return value;
  }
}

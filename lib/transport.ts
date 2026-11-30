export const API_BASE = "https://api.cinerapro.com/skit-planet/";
const encoder = new TextEncoder(),
  decoder = new TextDecoder();
let key: Promise<CryptoKey> | undefined;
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
      const stream = new Blob([bytes])
        .stream()
        .pipeThrough(new DecompressionStream("gzip"));
      return JSON.parse(await new Response(stream).text());
    }
    key ??= crypto.subtle.importKey(
      "raw",
      encoder.encode("8709582754fe3352"),
      "AES-CTR",
      false,
      ["decrypt"],
    );
    const plain = await crypto.subtle.decrypt(
      {
        name: "AES-CTR",
        counter: encoder.encode("a5fe4fb406e6886f"),
        length: 128,
      },
      await key,
      bytes,
    );
    return JSON.parse(decoder.decode(plain));
  } catch {
    return value;
  }
}

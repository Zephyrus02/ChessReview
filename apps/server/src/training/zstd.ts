/**
 * Lichess packs its dumps with pzstd: many zstd frames, each preceded by a 12-byte skippable
 * frame giving its length. Node's decompressor cannot read that, so split it here.
 */
import { StringDecoder } from "node:string_decoder";
import { zstdDecompressSync } from "node:zlib";

const SKIPPABLE = 0x184d2a50;

export async function* zstdLines(source: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  const text = new StringDecoder("utf8");
  let held = Buffer.alloc(0);
  let tail = "";
  for await (const chunk of source) {
    held = Buffer.concat([held, chunk]);
    while (held.length >= 12) {
      if (held.readUInt32LE(0) !== SKIPPABLE) throw new Error("The download is not in the expected format");
      const end = 12 + held.readUInt32LE(8);
      if (held.length < end) break;
      const lines = (tail + text.write(zstdDecompressSync(held.subarray(12, end)))).split("\n");
      tail = lines.pop()!;
      yield* lines;
      held = held.subarray(end);
    }
  }
  if (held.length) throw new Error("The download was cut short");
  if (tail) yield tail;
}

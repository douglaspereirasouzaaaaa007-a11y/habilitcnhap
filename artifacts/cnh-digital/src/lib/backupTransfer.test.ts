import { afterEach, describe, expect, it, vi } from "vitest";
import { createGzip, gzipSync } from "node:zlib";
import { Readable } from "node:stream";
import { createHash } from "node:crypto";
import { streamArchive, uploadBackup } from "./backupTransfer";
import { responseJson } from "./responseJson";

vi.mock("./apiBase", () => ({ API_BASE: "/api" }));
afterEach(() => vi.unstubAllGlobals());
const header = JSON.stringify({ type: "header", format: "cnh-backup", version: 5 }) + "\n";
const record = '{"type":"user","user":{}}\n';
const footer = JSON.stringify({ type: "end", total_users: 1, sha256: createHash("sha256").update(header + record).digest("hex") }) + "\n";
const response = (body: any) => new Response(body, { headers: { "content-type": "application/gzip" } });
const sink = () => ({ write: vi.fn().mockResolvedValue(undefined), close: vi.fn().mockResolvedValue(undefined), abort: vi.fn().mockResolvedValue(undefined) });

describe("backup streaming", () => {
  it("writes and validates without retaining a blob", async () => {
    const target = sink();
    expect((await streamArchive(response(gzipSync(header + record + footer)), target, vi.fn())).count).toBe(1);
    expect(target.close).toHaveBeenCalledOnce();
    expect(target.abort).not.toHaveBeenCalled();
  });

  it("streams past the former 256 MB cap with bounded chunks", async () => {
    const chunk = Buffer.alloc(1024 * 1024, 120);
    async function* data() {
      const hash = createHash("sha256");
      for (const text of [header, '{"synthetic":"']) { hash.update(text); yield text; }
      for (let i = 0; i < 257; i++) { hash.update(chunk); yield chunk; }
      hash.update('"}\n'); yield '"}\n';
      yield JSON.stringify({ type: "end", total_users: 1, sha256: hash.digest("hex") }) + "\n";
    }
    const zipped = Readable.from(data()).pipe(createGzip({ level: 0 }));
    const target = sink();
    // Do not let mock call history itself retain 257 MB.
    let written = 0;
    target.write = vi.fn(async (bytes: Uint8Array) => { written += bytes.byteLength; target.write.mockClear(); });
    const result = await streamArchive(response(Readable.toWeb(zipped)), target, () => {});
    expect(written).toBeGreaterThan(256 * 1024 * 1024);
    expect(result.count).toBe(1);
    expect(target.close).toHaveBeenCalledOnce();
  }, 60000);

  it("aborts incomplete, mismatched and server-error archives before commit", async () => {
    for (const body of [
      gzipSync(header),
      gzipSync(header + record + footer).subarray(0, 10),
      gzipSync(header + record.replace("user", "fake") + footer),
      gzipSync('{"type":"error","error":"Arquivo original indisponível"}\n'),
    ]) {
      const target = sink();
      await expect(streamArchive(response(body), target, vi.fn())).rejects.toThrow();
      expect(target.close).not.toHaveBeenCalled();
      expect(target.abort).toHaveBeenCalled();
    }
    const target = sink();
    await expect(streamArchive(response(gzipSync(header + record + footer)), target, vi.fn(), undefined, { id: "wrong", revision: "wrong" })).rejects.toThrow("não corresponde");
    expect(target.close).not.toHaveBeenCalled();
  });

  it("keeps useful errors for failed uploads and empty gateway responses", async () => {
    await expect(responseJson(new Response("", { status: 502 }))).rejects.toThrow("HTTP 502");
    vi.stubGlobal("sessionStorage", { getItem: () => "test-token" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('  {"success":false,"error":"Integridade inválida"}')));
    await expect(uploadBackup(new File(["gzip"], "test.cnh.gz"))).rejects.toThrow("Integridade inválida");
  });
});

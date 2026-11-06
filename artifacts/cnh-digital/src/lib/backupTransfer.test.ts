import { afterEach, describe, expect, it, vi } from "vitest";
import { gzipSync } from "node:zlib";
import { downloadBackup, uploadBackup } from "./backupTransfer";
import { responseJson } from "./responseJson";

vi.mock("./apiBase", () => ({ API_BASE: "/api" }));
afterEach(() => vi.unstubAllGlobals());

function mockStorage() {
  vi.stubGlobal("sessionStorage", { getItem: () => "test-token" });
}

describe("backup transfer", () => {
  it("downloads gzip without JSON parsing the archive and checks completion", async () => {
    mockStorage();
    const end = { type: "end", total_users: 2, sha256: "a".repeat(64) };
    const bytes = gzipSync('{"type":"header"}\n' + JSON.stringify(end) + "\n");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(bytes, { headers: { "content-type": "application/gzip" } })));
    const result = await downloadBackup(vi.fn());
    expect(result.count).toBe(2);
    expect(result.blob.size).toBe(bytes.length);
  });

  it("rejects truncated gzip and missing end marker instead of saving success", async () => {
    mockStorage();
    const bytes = gzipSync('{"type":"header"}\n');
    for (const body of [bytes, bytes.subarray(0, 10)]) {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { headers: { "content-type": "application/gzip" } })));
      await expect(downloadBackup(vi.fn())).rejects.toThrow(/incompleto|conclusão/);
    }
  });

  it("shows a useful error for empty/gateway responses and checks success flag", async () => {
    await expect(responseJson(new Response("", { status: 502 }))).rejects.toThrow("HTTP 502");
    await expect(responseJson(new Response("", { status: 200 }))).rejects.toThrow("incompleta");
    mockStorage();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('  {"success":false,"error":"Integridade inválida"}')));
    await expect(uploadBackup(new File(["gzip"], "test.cnh.gz"))).rejects.toThrow("Integridade inválida");
    const errorFile = gzipSync('{"type":"error","error":"Arquivo original indisponível"}\n');
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(errorFile, { headers: { "content-type": "application/gzip" } })));
    await expect(downloadBackup(vi.fn())).rejects.toThrow("Arquivo original indisponível");
  });
});

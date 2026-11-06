import { afterEach, expect, it, vi } from "vitest";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { backupToFolder, restoreFromFolder, validateManifest } from "./backupFolder";
vi.mock("./apiBase", () => ({ API_BASE: "/api" }));
afterEach(() => vi.unstubAllGlobals());
const id = "00000000-0000-4000-8000-000000000001";
const second = "00000000-0000-4000-8000-000000000002";
const revision = "a".repeat(32);
const source = "b".repeat(32);

// FileSystem API double, including atomic close/abort and stable modification
// metadata. Production always uses the real browser directory picker.
class Directory {
  files = new Map<string, File>();
  dirs = new Map<string, Directory>();
  async getDirectoryHandle(name: string, opts?: { create?: boolean }): Promise<any> {
    if (!this.dirs.has(name)) {
      if (!opts?.create) throw new DOMException("missing", "NotFoundError");
      this.dirs.set(name, new Directory());
    }
    return this.dirs.get(name);
  }
  async getFileHandle(name: string, opts?: { create?: boolean }): Promise<any> {
    if (!this.files.has(name)) {
      if (!opts?.create) throw new DOMException("missing", "NotFoundError");
      this.files.set(name, new File([], name));
    }
    return {
      getFile: async () => this.files.get(name)!,
      createWritable: async () => {
        const chunks: BlobPart[] = [];
        return {
          write: async (bytes: BlobPart) => { chunks.push(bytes); },
          close: async () => { this.files.set(name, new File(chunks, name, { lastModified: Date.now() })); },
          abort: async () => {},
        };
      },
    };
  }
}

function setup() {
  vi.stubGlobal("window", {});
  vi.stubGlobal("sessionStorage", { getItem: () => "test-token" });
  const root = new Directory();
  const revisions = new Map([[id, revision]]);
  let downloads = 0, imports = 0, broken = false;
  const fetcher = vi.fn(async (url: string, options?: RequestInit) => {
    if (url.includes("/catalog")) return Response.json({ success: true, source_id: source,
      entries: Array.from(revisions, ([id, revision]) => ({ id, revision })), total: revisions.size, next: null, crop_template: null });
    if (url.includes("/users/")) {
      downloads++;
      const key = url.split("/").at(-1)!;
      const body = JSON.stringify({ type: "header", format: "cnh-backup", version: 5, user_id: key, revision: revisions.get(key) }) + "\n" +
        '{"type":"user","user":{}}\n';
      const text = body + JSON.stringify({ type: "end", total_users: 1, sha256: createHash("sha256").update(body).digest("hex") }) + "\n";
      const bytes = gzipSync(text);
      return new Response(broken ? bytes.subarray(0, 10) : bytes, { headers: { "content-type": "application/gzip", "x-backup-revision": revisions.get(key)! } });
    }
    if (options?.method === "POST") { imports++; return Response.json({ success: true, imported: 1, skipped: 0 }); }
    throw new Error("unexpected fetch");
  });
  vi.stubGlobal("fetch", fetcher);
  return { root: root as any, revisions, downloads: () => downloads, imports: () => imports, break: () => { broken = true; }, fetcher };
}

it("daily folder skips unchanged files, downloads new/changed, restores without duplicate downloads", async () => {
  const test = setup();
  expect(await backupToFolder(() => {}, undefined, test.root)).toMatchObject({ downloaded: 1, skipped: 0 });
  expect(await backupToFolder(() => {}, undefined, test.root)).toMatchObject({ downloaded: 0, skipped: 1 });
  expect(test.downloads()).toBe(1);
  test.revisions.set(second, "c".repeat(32));
  expect(await backupToFolder(() => {}, undefined, test.root)).toMatchObject({ downloaded: 1, skipped: 1 });
  test.revisions.set(id, "d".repeat(32));
  expect(await backupToFolder(() => {}, undefined, test.root)).toMatchObject({ downloaded: 1, skipped: 1 });
  expect(test.root.dirs.get("cadastros").files.size).toBe(3); // Previous revision retained.
  expect(await restoreFromFolder(() => {}, undefined, test.root)).toMatchObject({ imported: 2, total: 2 });
  expect(test.imports()).toBe(2);
});

it("resumes completed files after interruption; keeps previous manifest on failure", async () => {
  const test = setup();
  await backupToFolder(() => {}, undefined, test.root);
  const previous = await test.root.files.get("manifesto-cnh.json").text();
  // Simulate a lost manifest after a first successful download. The versioned
  // file is self-describing and can be checked/reused without another download.
  test.root.files.delete("manifesto-cnh.json");
  expect(await backupToFolder(() => {}, undefined, test.root)).toMatchObject({ downloaded: 0, skipped: 1 });
  const completed = await test.root.files.get("manifesto-cnh.json").text();
  expect(previous).toContain("cnh-folder");
  test.revisions.set(second, "c".repeat(32)); test.break();
  await expect(backupToFolder(() => {}, undefined, test.root)).rejects.toThrow();
  expect(await test.root.files.get("manifesto-cnh.json").text()).toBe(completed);
});

it("rejects changed manifests, path traversal and missing archives before importing", async () => {
  const test = setup();
  await backupToFolder(() => {}, undefined, test.root);
  const manifest = JSON.parse(await test.root.files.get("manifesto-cnh.json").text());
  expect(() => validateManifest({ ...manifest, entries: { [id]: { ...manifest.entries[id], file: "../private" } } })).toThrow();
  const userDir = test.root.dirs.get("cadastros");
  userDir.files.clear();
  await expect(restoreFromFolder(() => {}, undefined, test.root)).rejects.toThrow("ausente");
  expect(test.imports()).toBe(0);
  manifest.entries = {};
  test.root.files.set("manifesto-cnh.json", new File([JSON.stringify(manifest)], "manifesto-cnh.json"));
  await expect(restoreFromFolder(() => {}, undefined, test.root)).rejects.toThrow("manifesto");
  expect(test.imports()).toBe(0);
});

import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { pool } from "@workspace/db";
import fnRouter from "../routes/fn";
import storageRouter from "../routes/storage";
import { auditRequests } from "./security";

test("installed APK HTTP contract preserves documents and blocks administrative operations", async () => {
  // Synthetic DB only: this test never inserts, updates or deletes a real CNH.
  const id = "00000000-0000-4000-8000-000000000099";
  const original = {
    pdf_base64: Buffer.from("%PDF-1.7\nsynthetic\n%%EOF").toString("base64"),
    image_front: "data:image/png;base64,ZnJvbnQ=",
    image_back: "data:image/png;base64,YmFjaw==",
    image_detail: "data:image/png;base64,ZGV0YWls",
    image_qrcode: "data:image/png;base64,cXI=",
  };
  const audits: Record<string, unknown>[] = [];
  const originalQuery = pool.query;
  pool.query = (async (sql: string, params: unknown[] = []) => {
    if (sql.includes("INSERT INTO security_audit")) {
      audits.push(JSON.parse(params[1] as string));
      return { rows: [] };
    }
    assert.ok(sql.trim().startsWith("SELECT"), "Opening an existing APK must not mutate a document or consume rendering limits");
    if (sql.includes("AS value")) {
      const field = sql.match(/SELECT "(\w+)" AS value/)?.[1];
      return { rows: [{ value: original[field as keyof typeof original] }] };
    }
    if (sql.includes("FROM cnh_users")) {
      return { rows: params[0] === id ? [{ ...original }] : [] };
    }
    throw new Error("Unexpected database operation in compatibility test");
  }) as unknown as typeof pool.query;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.log = { info() {}, error() {}, warn() {} } as any;
    next();
  });
  app.use(auditRequests);
  app.use("/api", fnRouter, storageRouter);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address() as { port: number };
  const base = `http://127.0.0.1:${address.port}/api`;
  const post = (body: unknown, path = "/fn/auto-process-cnh") =>
    fetch(base + path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://localhost" },
      body: JSON.stringify(body),
    });
  try {
    for (const action of ["reprocess_images", "reprocess_from_pdf", "update_images", "save_rendered_images"]) {
      const response = await post({
        action, user_id: id, pdf_base64: "untrusted-replacement",
        image_front: "untrusted-image", image_back: "untrusted-image",
      });
      assert.equal(response.status, 200, action);
      const result = await response.json() as Record<string, unknown>;
      assert.equal(result.success, true);
      for (const field of ["image_front", "image_back", "image_detail", "image_qrcode"] as const) {
        assert.equal(result[field], original[field], action);
      }
    }
    for (const [kind, field] of [
      ["front", "image_front"], ["back", "image_back"],
      ["detail", "image_detail"], ["qrcode", "image_qrcode"],
    ] as const) {
      const response = await fetch(`${base}/storage/cnh-users/${id}/images/${kind}`);
      assert.equal(response.status, 200);
      assert.match(response.headers.get("content-type") ?? "", /^image\/png/);
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), Buffer.from(original[field].split(",")[1], "base64"));
    }
    assert.equal((await post({ action: "get_pending" })).status, 401);
    assert.equal((await post({ action: "reprocess_from_pdf", user_id: "invalid" })).status, 403);
    assert.equal((await post({ action: "reprocess_from_pdf", user_id: "00000000-0000-4000-8000-000000000098" })).status, 403);
    assert.equal((await post({ action: "create" })).status, 401);
    assert.equal((await post({ action: "list" }, "/fn/admin-api")).status, 401);
    assert.equal(audits.filter(a => a.action === "reprocess_from_pdf" && a.status === 200).length, 1);
    assert.ok(audits.some(a => a.action === "reprocess_from_pdf" && a.actor === "legacy-canonical-request"));
    assert.ok(!JSON.stringify(audits).includes("untrusted-replacement"));
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    pool.query = originalQuery;
  }
});

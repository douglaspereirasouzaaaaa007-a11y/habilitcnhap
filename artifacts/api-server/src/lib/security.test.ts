import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { pool } from "@workspace/db";
import { auditRequests, constantEqual, fingerprint, issueAdminSession, rateLimit, readAdminSession, validatedPdf } from "./security";

// No real credentials or documents; pool is stubbed so this suite never writes DB.
process.env.SESSION_SECRET = "test-only-session-secret-with-at-least-32-characters";
const validPdf = Buffer.from("%PDF-1.7\nsynthetic test fixture\n%%EOF").toString("base64");
const admin = { id: "00000000-0000-4000-8000-000000000001", username: "test-admin", password_hash: "hash-test", pin_hash: "pin-test" };
const originalQuery = pool.query;

test("PDF validation rejects absent, invalid, disguised and oversized files", () => {
  for (const value of [null, undefined, "", 123, "https://example.com/x.pdf", "data:text/html;base64,PGh0bWw+", Buffer.from("not a pdf").toString("base64")]) {
    assert.throws(() => validatedPdf(value));
  }
  assert.throws(() => validatedPdf(Buffer.from("%PDF-1.7 truncated").toString("base64")));
  assert.throws(() => validatedPdf("A".repeat(28 * 1024 * 1024)));
  assert.equal(validatedPdf(validPdf), validPdf);
  assert.equal(validatedPdf(`data:application/pdf;base64,${validPdf}`), validPdf);
});

test("constant-time token comparison and non-secret fingerprints", () => {
  assert.equal(constantEqual("a", "a"), true);
  assert.equal(constantEqual("a", "b"), false);
  assert.equal(constantEqual("a", "aa"), false);
  assert.equal(fingerprint("fixture").length, 24);
  assert.notEqual(fingerprint("fixture"), fingerprint("other"));
});

test("admin sessions separate purposes, refuse integration keys and revoke on credential changes", async () => {
  let current = { ...admin };
  pool.query = (async () => ({ rows: [current] })) as unknown as typeof pool.query;
  try {
    const token = await issueAdminSession(admin.username);
    assert.equal((await readAdminSession(token))?.sub, admin.id);
    assert.equal(await readAdminSession("test-integration-key"), null);
    assert.equal(await readAdminSession(`${token}tampered`), null);
    assert.equal(await readAdminSession(token, "pin"), null);
    const challenge = await issueAdminSession(admin.username, "pin");
    assert.equal(await readAdminSession(challenge), null);
    assert.equal((await readAdminSession(challenge, "pin"))?.username, admin.username);
    current = { ...current, password_hash: "changed" };
    assert.equal(await readAdminSession(token), null);
    assert.equal(await readAdminSession(challenge, "pin"), null);
  } finally { pool.query = originalQuery; }
});

test("persistent limiter blocks excess and fails closed on database errors", async () => {
  let count = 0;
  pool.query = (async () => ({ rows: [{ count: ++count }] })) as unknown as typeof pool.query;
  const req = { log: { error: () => {} } } as any;
  const res = {
    locals: {}, code: 200,
    setHeader() {}, status(code: number) { this.code = code; return this; }, json() {},
  } as any;
  try {
    assert.equal(await rateLimit(req, res, "test", "subject", 2, 60), true);
    assert.equal(await rateLimit(req, res, "test", "subject", 2, 60), true);
    assert.equal(await rateLimit(req, res, "test", "subject", 2, 60), false);
    assert.equal(res.code, 429);
    pool.query = (async () => { throw new Error("test outage"); }) as typeof pool.query;
    assert.equal(await rateLimit(req, res, "test", "subject", 2, 60), false);
    assert.equal(res.code, 503);
  } finally { pool.query = originalQuery; }
});

test("audit records failure, IP and key fingerprint but excludes raw secrets and body", async () => {
  const entries: string[] = [];
  pool.query = (async (_sql: unknown, args: any) => { entries.push(args[1]); return { rows: [] }; }) as typeof pool.query;
  const headers: Record<string, string> = { "x-api-token": "test-key-never-log", "x-forwarded-for": "203.0.113.8, 10.0.0.1", origin: "https://client.example" };
  const req = {
    path: "/api/fn/auto-process-cnh", method: "POST", socket: { remoteAddress: "10.0.0.2" },
    get: (name: string) => headers[name],
    body: { action: "create", password: "test-password-never-log", pdf_base64: "never-log-document" },
    log: { info: () => {} },
  } as any;
  const res = Object.assign(new EventEmitter(), {
    locals: {}, statusCode: 422, writableFinished: true, setHeader() {}, json(body: unknown) { return body; },
  }) as any;
  try {
    auditRequests(req, res, () => {});
    res.json({ success: false, error: "missing pdf" });
    res.emit("finish");
    res.emit("close");
    assert.equal(entries.length, 1);
    const audit = JSON.parse(entries[0]);
    assert.equal(audit.reported_ip, "203.0.113.8");
    assert.equal(audit.peer_ip, "10.0.0.2");
    assert.equal(audit.status, 422);
    assert.equal(audit.outcome, "failed");
    assert.equal(audit.key_id, `integration:${fingerprint(headers["x-api-token"])}`);
    for (const secret of ["test-key-never-log", "test-password-never-log", "never-log-document"]) assert.ok(!entries[0].includes(secret));
  } finally { pool.query = originalQuery; }
});

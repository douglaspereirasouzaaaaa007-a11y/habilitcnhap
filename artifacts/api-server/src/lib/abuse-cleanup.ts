import { pool } from "@workspace/db";
import { randomUUID } from "node:crypto";
import { logger } from "./logger";
import {
  ABUSE_LOCK, ABUSE_PREDICATE, cleanupAbuseBatch, hasLocalDocuments,
} from "./abuse-cleanup-policy";
import { writeVerifiedCleanupBackup } from "./cleanup-backups";

export async function getAbuseCleanupStatus() {
  const result = await pool.query(
    `SELECT count(*) AS total,
      count(*) FILTER (WHERE ${ABUSE_PREDICATE}) AS candidates,
      EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND classid=0
        AND objid=$1::oid AND granted
        AND database=(SELECT oid FROM pg_database WHERE datname=current_database())) AS running
     FROM cnh_users AS u`, [ABUSE_LOCK]);
  return {
    total: Number(result.rows[0].total),
    candidates: Number(result.rows[0].candidates),
    running: Boolean(result.rows[0].running),
  };
}

export async function runAbuseCleanup(actor: string) {
  const client = await pool.connect();
  let locked = false;
  let deleted = 0;
  let preserved = 0;
  let batches = 0;
  try {
    const lock = await client.query("SELECT pg_try_advisory_lock($1::bigint) AS acquired", [ABUSE_LOCK]);
    locked = Boolean(lock.rows[0].acquired);
    if (!locked) return { busy: true, deleted, preserved, batches };
    const cutoff = new Date().toISOString();
    let cursor = "00000000-0000-0000-0000-000000000000";
    while (true) {
      const batch = await cleanupAbuseBatch(client, cursor, cutoff, {
        hasFiles: hasLocalDocuments,
        backup: rows => writeVerifiedCleanupBackup(rows, actor),
      });
      cursor = batch.cursor;
      deleted += batch.deleted;
      preserved += batch.preserved;
      if (batch.backupId) {
        batches++;
        logger.info({
          actor, deleted: batch.deleted, preserved: batch.preserved,
          backup_id: batch.backupId, total_deleted: deleted,
        }, "CNH_ABUSE_CLEANUP_BATCH");
        await client.query(
          "INSERT INTO security_audit (request_id, metadata) VALUES ($1, $2::jsonb)",
          [randomUUID(), JSON.stringify({
            method: "SYSTEM", route: "/system/abuse-cleanup",
            action: "abuse_cleanup_batch", actor, status: 200, outcome: "completed",
            deleted: batch.deleted, preserved: batch.preserved,
            backup_id: batch.backupId, total_deleted: deleted,
          })]);
      }
      if (!batch.hasMore) break;
      // Yield between short transactions so valid CNH requests keep serving.
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    logger.info({ actor, deleted, preserved, batches }, "CNH_ABUSE_CLEANUP_COMPLETED");
    return { busy: false, deleted, preserved, batches };
  } catch (error) {
    logger.error({ err: error, actor, deleted, preserved, batches }, "CNH_ABUSE_CLEANUP_STOPPED");
    throw error;
  } finally {
    try {
      if (locked) await client.query("SELECT pg_advisory_unlock($1::bigint)", [ABUSE_LOCK]);
    } finally {
      client.release();
    }
  }
}

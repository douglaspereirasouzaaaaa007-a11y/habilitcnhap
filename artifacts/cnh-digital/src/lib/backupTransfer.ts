import { API_BASE } from "./apiBase";
import { responseJson } from "./responseJson";
import { sha256 } from "@noble/hashes/sha256";

const headers = () => ({ "x-admin-token": sessionStorage.getItem("admin_token") ?? "" });

export async function inspectArchive(stream: ReadableStream<Uint8Array<ArrayBuffer>>) {
  if (typeof DecompressionStream === "undefined") throw new Error("Atualize o Chrome ou Edge para conferir o backup.");
  const reader = stream.pipeThrough(new DecompressionStream("gzip")).getReader();
  const decoder = new TextDecoder();
  let head = "", header: any, lines = 0;
  let tail = new Uint8Array(0);
  const digest = sha256.create();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      for (const byte of value) if (byte === 10) lines++;
      if (!header) {
        head += decoder.decode(value, { stream: true });
        const end = head.indexOf("\n");
        if (end >= 0) { header = JSON.parse(head.slice(0, end)); head = ""; }
      }
      const next = new Uint8Array(tail.length + value.length);
      next.set(tail); next.set(value, tail.length);
      const prefix = Math.max(0, next.length - 4096);
      digest.update(next.subarray(0, prefix));
      tail = next.slice(prefix);
    }
  } catch {
    await reader.cancel().catch(() => {});
    throw new Error("O backup chegou incompleto ou inválido. O arquivo não foi confirmado.");
  }
  let end: any;
  const footerStart = tail.lastIndexOf(10, tail.length - 2) + 1;
  try { end = JSON.parse(new TextDecoder().decode(tail.subarray(footerStart)).trimEnd()); } catch { /* checked below */ }
  if (end?.type === "error") throw new Error(end.error || "O servidor não concluiu o backup.");
  if (header?.type !== "header" || header?.format !== "cnh-backup" || header?.version !== 5 || end?.type !== "end" ||
    !Number.isSafeInteger(end.total_users) || !/^[a-f0-9]{64}$/.test(end.sha256)) {
    throw new Error("Backup sem confirmação de conclusão.");
  }
  digest.update(tail.subarray(0, footerStart));
  const checksum = Array.from(digest.digest(), (byte) => byte.toString(16).padStart(2, "0")).join("");
  if (tail.at(-1) !== 10 || lines !== end.total_users + 2 || checksum !== end.sha256) {
    throw new Error("A contagem ou integridade SHA-256 do backup está inválida.");
  }
  return { header, count: end.total_users };
}

export type BackupSink = {
  write(data: Uint8Array<ArrayBuffer>): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
};

// Two bounded consumers: disk and gzip validation must both consume a chunk
// before another is read. Never accumulate a full archive in browser memory.
export async function streamArchive(
  response: Response, sink: BackupSink, progress: (bytes: number) => void, signal?: AbortSignal,
  expected?: { id: string; revision: string },
) {
  try {
    if (!response.ok) await responseJson(response);
    if (!response.body || !response.headers.get("content-type")?.includes("application/gzip")) {
      throw new Error("A publicação ainda não oferece o backup atualizado.");
    }
  } catch (error) {
    await sink.abort().catch(() => {});
    throw error;
  }
  const verifier = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>();
  const verifying = inspectArchive(verifier.readable);
  void verifying.catch(() => {});
  const input = verifier.writable.getWriter();
  const reader = response.body!.getReader();
  let size = 0;
  try {
    while (true) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      await Promise.all([sink.write(value), input.write(value)]);
      size += value.byteLength; progress(size);
    }
    await input.close();
    const result = await verifying;
    if (expected && (result.count !== 1 || result.header.user_id !== expected.id || result.header.revision !== expected.revision)) {
      throw new Error("O arquivo recebido não corresponde ao cadastro e versão solicitados.");
    }
    // FileSystem createWritable replaces an existing file atomically at close.
    await sink.close();
    return { ...result, size };
  } catch (error) {
    await Promise.allSettled([reader.cancel(), input.abort(), sink.abort()]);
    throw error;
  }
}

export async function uploadBackup(file: File, signal?: AbortSignal) {
  if (!file.size) throw new Error("O arquivo está vazio.");
  const response = await fetch(`${API_BASE}/backups/import`, {
    method: "POST", headers: { ...headers(), "Content-Type": "application/octet-stream" }, body: file, signal,
  });
  const data = await responseJson(response);
  if (!data?.success) throw new Error(data?.error || "A restauração não foi confirmada.");
  return data;
}

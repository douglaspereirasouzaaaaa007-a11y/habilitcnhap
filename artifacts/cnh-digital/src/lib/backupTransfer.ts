import { API_BASE } from "./apiBase";
import { responseJson } from "./responseJson";

const headers = () => ({ "x-admin-token": sessionStorage.getItem("admin_token") ?? "" });

export async function downloadBackup(onProgress: (message: string) => void) {
  const response = await fetch(`${API_BASE}/backups/export`, { headers: headers(), cache: "no-store" });
  if (!response.ok) await responseJson(response);
  if (!response.headers.get("content-type")?.includes("application/gzip")) throw new Error("O servidor ainda não oferece o novo formato de backup. Atualize a publicação.");
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Não foi possível iniciar o download.");
  const chunks: Uint8Array[] = [];
  let received = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > 256 * 1024 * 1024) throw new Error("Backup excede 256 MB compactados. O arquivo não foi salvo.");
      chunks.push(value);
      onProgress(`Recebendo backup: ${(received / 1024 / 1024).toFixed(1)} MB`);
    }
  } catch (error) { await reader.cancel().catch(() => {}); throw error; }
  const blob = new Blob(chunks as BlobPart[], { type: "application/gzip" });
  onProgress("Conferindo integridade do arquivo...");
  // Streaming gzip validation checks the CRC and EOF. Keep only the suffix:
  // no gigantic JSON.parse, no expanded archive retained in browser memory.
  if (typeof DecompressionStream === "undefined") throw new Error("Atualize o navegador ou Android System WebView para validar backups compactados.");
  const expanded = blob.stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  const decoder = new TextDecoder();
  let tail = "", size = 0;
  try {
    while (true) {
      const { done, value } = await expanded.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2 * 1024 * 1024 * 1024) throw new Error("Backup excede 2 GB descompactados.");
      tail = (tail + decoder.decode(value, { stream: true })).slice(-4096);
    }
  } catch {
    await expanded.cancel().catch(() => {});
    throw new Error("O backup chegou incompleto ou inválido. Nenhum arquivo foi salvo. Tente exportar novamente.");
  }
  let end: any;
  try { end = JSON.parse(tail.trimEnd().split("\n").at(-1)!); } catch { /* handled below */ }
  if (end?.type === "error") throw new Error(typeof end.error === "string" ? end.error : "O servidor não concluiu o backup.");
  if (end?.type !== "end" || !Number.isSafeInteger(end.total_users) || !/^[a-f0-9]{64}$/.test(end.sha256)) {
    throw new Error("Backup sem confirmação de conclusão. Nenhum arquivo foi salvo.");
  }
  return { blob, count: end.total_users };
}

export async function uploadBackup(file: File) {
  if (!file.size || file.size > 256 * 1024 * 1024) throw new Error("Selecione um backup compactado de até 256 MB.");
  const response = await fetch(`${API_BASE}/backups/import`, {
    method: "POST", headers: { ...headers(), "Content-Type": "application/octet-stream" }, body: file,
  });
  const data = await responseJson(response);
  if (!data?.success) throw new Error(data?.error || "A restauração não foi confirmada.");
  return data;
}

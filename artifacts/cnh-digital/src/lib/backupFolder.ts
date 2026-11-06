import { API_BASE } from "./apiBase";
import { responseJson } from "./responseJson";
import { inspectArchive, streamArchive, uploadBackup } from "./backupTransfer";

type Entry = { id: string; revision: string; file: string; size: number; modified: number };
type Manifest = {
  format: "cnh-folder"; version: 1; source_id: string; completed_at: string;
  crop_template: Record<string, number> | null; entries: Record<string, Entry>; sha256?: string;
};
type Catalog = {
  source_id: string; total: number; entries: { id: string; revision: string }[];
  next: string | null; crop_template: Record<string, number> | null;
};
type PickerWindow = Window & {
  showDirectoryPicker?: (options: { id: string; mode: "readwrite" | "read" }) => Promise<FileSystemDirectoryHandle>;
  showSaveFilePicker?: (options: { suggestedName: string }) => Promise<FileSystemFileHandle>;
};
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const revisionPattern = /^[a-f0-9]{32}$/;
const headers = () => ({ "x-admin-token": sessionStorage.getItem("admin_token") ?? "" });
const picker = () => window as PickerWindow;
export const supportsBackupFolder = () => !!picker().showDirectoryPicker;
export type FolderProgress = (message: string) => void;

async function getJson(url: string, signal?: AbortSignal) {
  const data = await responseJson(await fetch(`${API_BASE}${url}`, { headers: headers(), cache: "no-store", signal }));
  if (!data?.success) throw new Error(data?.error || "O servidor não confirmou a operação.");
  return data;
}

async function fileIfExists(dir: FileSystemDirectoryHandle, name: string) {
  try { return await (await dir.getFileHandle(name)).getFile(); }
  catch (error) { if ((error as DOMException).name === "NotFoundError") return null; throw error; }
}

async function writeJson(dir: FileSystemDirectoryHandle, name: string, value: unknown) {
  const file = await dir.getFileHandle(name, { create: true });
  const writer = await file.createWritable();
  try { await writer.write(JSON.stringify(value)); await writer.close(); }
  catch (error) { await writer.abort().catch(() => {}); throw error; }
}

export function validateManifest(value: any): Manifest {
  if (!value || value.format !== "cnh-folder" || value.version !== 1 ||
    !revisionPattern.test(value.source_id) || !value.entries || typeof value.entries !== "object" || Array.isArray(value.entries)) {
    throw new Error("A pasta não contém um manifesto de backup reconhecido.");
  }
  for (const [id, entry] of Object.entries(value.entries) as [string, Entry][]) {
    if (!entry || !uuid.test(id) || entry.id !== id || !revisionPattern.test(entry.revision) ||
      entry.file !== `${id}-${entry.revision}.cnh.gz` || !Number.isSafeInteger(entry.size) || entry.size <= 0 ||
      !Number.isFinite(entry.modified)) throw new Error("O manifesto contém um cadastro ou caminho inválido.");
  }
  if (value.crop_template !== null) {
    if (!value.crop_template || typeof value.crop_template !== "object") throw new Error("Matriz do manifesto inválida.");
    for (const section of ["front", "back", "detail", "qr"]) for (const axis of ["x", "y", "w", "h"]) {
      const n = value.crop_template[`${section}_${axis}`];
      if (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > 100 ||
        (["w", "h"].includes(axis) && n === 0)) throw new Error("Matriz do manifesto inválida.");
    }
  }
  return value;
}

async function manifestDigest(value: Manifest) {
  const { sha256: _ignored, ...body } = value;
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(body)));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function readManifest(dir: FileSystemDirectoryHandle): Promise<Manifest | null> {
  const file = await fileIfExists(dir, "manifesto-cnh.json");
  if (!file) return null;
  try {
    const value = validateManifest(JSON.parse(await file.text()));
    if (value.sha256 !== await manifestDigest(value)) throw new Error("Integridade inválida.");
    return value;
  }
  catch { throw new Error("O manifesto da pasta está inválido. Não alterei os backups existentes. Selecione outra pasta ou recupere o manifesto pelo histórico."); }
}

function matchArchive(result: Awaited<ReturnType<typeof inspectArchive>>, id: string, revision: string) {
  if (result.count !== 1 || result.header.user_id !== id || result.header.revision !== revision) {
    throw new Error("O arquivo não corresponde ao cadastro/versão do manifesto.");
  }
}

export async function backupToFolder(
  progress: FolderProgress, signal?: AbortSignal, selected?: FileSystemDirectoryHandle,
) {
  const pick = picker().showDirectoryPicker;
  if (!selected && !pick) throw new Error("Use Chrome ou Edge no computador para salvar o backup incremental em pasta.");
  // Invoke while the click still has user activation, before any network await.
  const root = selected ?? await pick!.call(window, { id: "cnh-daily-backup", mode: "readwrite" });
  const previous = await readManifest(root);
  const users = await root.getDirectoryHandle("cadastros", { create: true });
  const entries: Record<string, Entry> = {};
  let after: string | null = null, source: string | undefined, template: Catalog["crop_template"] = null;
  let downloaded = 0, skipped = 0, checked = 0, bytes = 0;
  do {
    signal?.throwIfAborted();
    const catalog: Catalog = await getJson(`/backups/catalog${after ? `?after=${after}` : ""}`, signal);
    source ??= catalog.source_id;
    if (!revisionPattern.test(source!) || source !== catalog.source_id ||
      (previous && previous.source_id !== source)) throw new Error("Essa pasta pertence a outra base de dados. Selecione uma pasta separada.");
    template = catalog.crop_template;
    for (const item of catalog.entries) {
      signal?.throwIfAborted();
      if (!uuid.test(item.id) || !revisionPattern.test(item.revision)) throw new Error("Catálogo de backup inválido.");
      let revision = item.revision;
      let name = `${item.id}-${revision}.cnh.gz`;
      let file = await fileIfExists(users, name);
      const old = previous?.entries[item.id];
      let reusable = false;
      if (file?.size) {
        if (old?.revision === revision && old.size === file.size && old.modified === file.lastModified) reusable = true;
        else {
          // Resume an interrupted run even if its final manifest was not saved.
          try { matchArchive(await inspectArchive(file.stream()), item.id, revision); reusable = true; }
          catch { reusable = false; }
        }
      }
      if (reusable) {
        skipped++;
      } else {
        progress(`Baixando cadastro ${checked + 1} de aproximadamente ${catalog.total}. ${skipped} já salvos.`);
        const response = await fetch(`${API_BASE}/backups/users/${item.id}`, { headers: headers(), signal, cache: "no-store" });
        if (!response.ok) await responseJson(response);
        // A change after the catalog was read is captured as the actual version,
        // never written under an obsolete revision's filename.
        revision = response.headers.get("x-backup-revision") ?? "";
        if (!revisionPattern.test(revision)) {
          await response.body?.cancel();
          throw new Error("O servidor não confirmou a versão do cadastro. Retome o backup na mesma pasta.");
        }
        name = `${item.id}-${revision}.cnh.gz`;
        const handle = await users.getFileHandle(name, { create: true });
        const writer = await handle.createWritable();
        const result = await streamArchive(response, writer, (size) => {
          progress(`Cadastro ${checked + 1}: ${(size / 1048576).toFixed(1)} MB. ${downloaded} baixados; ${skipped} já salvos.`);
        }, signal, { id: item.id, revision });
        matchArchive(result, item.id, revision);
        file = await handle.getFile();
        downloaded++; bytes += result.size;
      }
      entries[item.id] = { id: item.id, revision, file: name, size: file!.size, modified: file!.lastModified };
      checked++;
    }
    if (catalog.next && (catalog.next === after || !uuid.test(catalog.next))) throw new Error("O catálogo não avançou. Retome na mesma pasta.");
    after = catalog.next;
    progress(`${checked} cadastros conferidos: ${downloaded} baixados, ${skipped} já salvos.`);
  } while (after);
  signal?.throwIfAborted();
  const manifest: Manifest = {
    format: "cnh-folder", version: 1, source_id: source!, completed_at: new Date().toISOString(),
    crop_template: template, entries,
  };
  manifest.sha256 = await manifestDigest(manifest);
  // Keep previous snapshots and their versioned files. Commit the new pointer
  // only when the full catalog has been traversed successfully.
  const history = await root.getDirectoryHandle("historico", { create: true });
  await writeJson(history, `manifesto-${manifest.completed_at.replace(/[:.]/g, "-")}.json`, manifest);
  await writeJson(root, "manifesto-cnh.json", manifest);
  return { downloaded, skipped, total: checked, bytes };
}

export async function restoreFromFolder(
  progress: FolderProgress, signal?: AbortSignal, selected?: FileSystemDirectoryHandle,
) {
  const pick = picker().showDirectoryPicker;
  if (!selected && !pick) throw new Error("Use Chrome ou Edge no computador para restaurar uma pasta de backup.");
  const root = selected ?? await pick!.call(window, { id: "cnh-daily-backup", mode: "read" });
  const manifest = await readManifest(root);
  if (!manifest) throw new Error("Selecione a pasta que contém manifesto-cnh.json.");
  const users = await root.getDirectoryHandle("cadastros");
  const list = Object.values(manifest.entries);
  // Check every local archive before the first server mutation. Do not retain
  // any document bytes between files. Failures after this phase are resumable.
  for (let i = 0; i < list.length; i++) {
    signal?.throwIfAborted();
    progress(`Conferindo arquivos da pasta: ${i + 1}/${list.length}`);
    const entry = list[i];
    const file = await fileIfExists(users, entry.file);
    if (!file || file.size !== entry.size) throw new Error(`Arquivo ausente ou incompleto: ${entry.file}. Nada foi importado.`);
    matchArchive(await inspectArchive(file.stream()), entry.id, entry.revision);
  }
  let imported = 0, skipped = 0;
  try {
    for (let i = 0; i < list.length; i++) {
      signal?.throwIfAborted();
      progress(`Restaurando cadastro ${i + 1}/${list.length}. ${imported} restaurados; ${skipped} existentes.`);
      const file = await fileIfExists(users, list[i].file);
      if (!file || file.size !== list[i].size) throw new Error("Um arquivo mudou durante a restauração.");
      const result = await uploadBackup(file, signal);
      imported += result.imported; skipped += result.skipped;
    }
    if (manifest.crop_template) {
      const response = await fetch(`${API_BASE}/fn/admin-api`, {
        method: "POST", headers: { ...headers(), "Content-Type": "application/json" },
        body: JSON.stringify({ action: "import_backup", backup: { users: [], crop_template: manifest.crop_template } }), signal,
      });
      const data = await responseJson(response);
      if (!data?.success) throw new Error(data?.error || "A matriz não foi restaurada.");
    }
  } catch (error) {
    throw new Error(`Restauração interrompida: ${imported} restaurados e ${skipped} mantidos até a última confirmação. É possível retomar na mesma pasta. ${error instanceof Error ? error.message : ""}`);
  }
  return { imported, skipped, total: list.length };
}

export async function saveSingleBackup(progress: FolderProgress, signal?: AbortSignal) {
  const pick = picker().showSaveFilePicker;
  if (!pick) throw new Error("Use Chrome ou Edge no computador para salvar o arquivo por streaming, sem carregar o backup inteiro na memória.");
  const handle = await pick.call(window, { suggestedName: `backup-cnh-${new Date().toISOString().slice(0, 10)}.cnh.gz` });
  const response = await fetch(`${API_BASE}/backups/export`, { headers: headers(), signal, cache: "no-store" });
  const writer = await handle.createWritable();
  return streamArchive(response, writer, (size) => progress(`Gravando diretamente no disco: ${(size / 1048576).toFixed(1)} MB`), signal);
}

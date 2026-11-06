// Supabase shim — routes calls to the Replit API server
// supabase.functions.invoke → POST /api/fn/:name
// supabase.storage.from(bucket).* → /api/storage/:bucket/*

import { API_BASE } from "@/lib/apiBase";
import { responseJson } from "@/lib/responseJson";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type FnResult<T = any> = { data: T | null; error: Error | null };

function adminHeaders(): Record<string, string> {
  const token = sessionStorage.getItem("admin_token");
  return token ? { "x-admin-token": token } : {};
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function invokeFn<T = any>(
  name: string,
  options?: { body?: Record<string, unknown>; headers?: Record<string, string> }
): Promise<FnResult<T>> {
  try {
    const resp = await fetch(`${API_BASE}/fn/${name}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json',
        ...(["admin-api", "cleanup-demo-cnh", "admin-login"].includes(name) ? adminHeaders() : {}),
        ...(options?.headers ?? {}) },
      body: JSON.stringify(options?.body ?? {}),
    });
    const data = await responseJson(resp, true);
    if (!resp.ok) return { data: data as T, error: new Error(data?.error ?? resp.statusText) };
    return { data: data as T, error: null };
  } catch (err) {
    return { data: null, error: err as Error };
  }
}

function storageFrom(bucket: string) {
  return {
    async download(objectPath: string): Promise<FnResult<Blob>> {
      try {
        const resp = await fetch(`${API_BASE}/storage/${bucket}/${objectPath}`);
        if (!resp.ok) return { data: null, error: new Error(resp.statusText) };
        const data = await resp.blob();
        return { data, error: null };
      } catch (err) {
        return { data: null, error: err as Error };
      }
    },

    async upload(
      objectPath: string,
      file: Blob | Uint8Array,
      opts?: { contentType?: string; upsert?: boolean }
    ): Promise<FnResult<object>> {
      try {
        const body: BodyInit = file instanceof Uint8Array
          ? file.buffer as ArrayBuffer
          : file;
        const resp = await fetch(`${API_BASE}/storage/${bucket}/${objectPath}`, {
          method: 'PUT',
          headers: { 'Content-Type': opts?.contentType ?? 'application/octet-stream', ...adminHeaders() },
          body,
        });
        if (!resp.ok) return { data: null, error: new Error(resp.statusText) };
        return { data: {}, error: null };
      } catch (err) {
        return { data: null, error: err as Error };
      }
    },

    getPublicUrl(objectPath: string) {
      return { data: { publicUrl: `${API_BASE}/storage/${bucket}/${objectPath}` } };
    },

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    async list(prefix: string): Promise<FnResult<any[]>> {
      try {
        const resp = await fetch(
          `${API_BASE}/storage/${bucket}/list?prefix=${encodeURIComponent(prefix)}`,
          { headers: adminHeaders() }
        );
        if (!resp.ok) return { data: null, error: new Error(resp.statusText) };
        const data = await resp.json();
        return { data, error: null };
      } catch (err) {
        return { data: null, error: err as Error };
      }
    },

    async remove(paths: string[]): Promise<FnResult<object>> {
      try {
        const resp = await fetch(`${API_BASE}/storage/${bucket}/remove`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...adminHeaders() },
          body: JSON.stringify({ paths }),
        });
        if (!resp.ok) return { data: null, error: new Error(resp.statusText) };
        return { data: {}, error: null };
      } catch (err) {
        return { data: null, error: err as Error };
      }
    },
  };
}

// Minimal realtime stub so any AdminDashboard.removeChannel calls don't throw
const realtimeStub = {
  on: (_event: string, _filter: unknown, _cb: unknown) => realtimeStub,
  subscribe: () => realtimeStub,
};

export const supabase = {
  functions: { invoke: invokeFn },
  storage: { from: storageFrom },
  channel: (_name: string) => realtimeStub,
  removeChannel: (_ch: unknown) => {},
};

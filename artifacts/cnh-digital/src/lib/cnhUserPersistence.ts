import { CNH_IMAGE_FIELDS, type UserLike } from "@/lib/cnhStorage";
import { resolveApiUrl } from "@/lib/apiBase";

type StoredUser = UserLike & Record<string, unknown>;

const DB_NAME = "cnh-digital-session";
const STORE_NAME = "user-images";
const DB_VERSION = 1;

export function readStoredCnhUser<T extends StoredUser = StoredUser>(): T | null {
  try {
    const raw = localStorage.getItem("cnh_user");
    if (!raw) return null;
    const user = JSON.parse(raw);
    if (!user || typeof user !== "object" || (!user.id && !user.cpf && !user.username)) return null;
    return user as T;
  } catch {
    return null;
  }
}

export function clearCnhSession(): void {
  localStorage.removeItem("cnh_token");
  localStorage.removeItem("cnh_user");
  localStorage.removeItem("cnh_last_active");
}

function getUserKey(user: StoredUser): string {
  return String(user.id || user.cpf || user.username || "current");
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function writeUser(user: StoredUser): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put(user, getUserKey(user));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
  db.close();
}

async function readUser(user: StoredUser): Promise<StoredUser | null> {
  if (typeof indexedDB === "undefined") return null;
  const db = await openDatabase();
  const storedUser = await new Promise<StoredUser | null>((resolve, reject) => {
    const request = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(getUserKey(user));
    request.onsuccess = () => resolve(request.result ?? null);
    request.onerror = () => reject(request.error);
  });
  db.close();
  return storedUser;
}

export async function persistCnhUser(user: StoredUser): Promise<void> {
  const normalizedUser = { ...user };
  for (const field of CNH_IMAGE_FIELDS) {
    if (typeof normalizedUser[field] === "string") {
      normalizedUser[field] = resolveApiUrl(normalizedUser[field] as string);
    }
  }
  if (typeof normalizedUser.foto_condutor === "string") {
    normalizedUser.foto_condutor = resolveApiUrl(normalizedUser.foto_condutor);
  }
  if (Array.isArray(normalizedUser.veiculos)) {
    normalizedUser.veiculos = normalizedUser.veiculos.map((vehicle) => {
      if (!vehicle || typeof vehicle !== "object") return vehicle;
      const normalizedVehicle = { ...vehicle } as Record<string, unknown>;
      if (typeof normalizedVehicle.crlv_url === "string") {
        normalizedVehicle.crlv_url = resolveApiUrl(normalizedVehicle.crlv_url);
      }
      return normalizedVehicle;
    });
  }

  try {
    await writeUser(normalizedUser);
  } catch (error) {
    console.warn("Não foi possível persistir as imagens no IndexedDB:", error);
  }

  const lightweightUser = { ...normalizedUser };
  for (const field of CNH_IMAGE_FIELDS) {
    if (typeof lightweightUser[field] === "string" && lightweightUser[field]!.startsWith("data:")) {
      lightweightUser[field] = null;
    }
  }
  if (Array.isArray(lightweightUser.veiculos)) {
    lightweightUser.veiculos = lightweightUser.veiculos.map((vehicle) => {
      if (!vehicle || typeof vehicle !== "object") return vehicle;
      const lightweightVehicle = { ...vehicle } as Record<string, unknown>;
      if (typeof lightweightVehicle.crlv_url === "string" && lightweightVehicle.crlv_url.startsWith("data:")) {
        lightweightVehicle.crlv_url = null;
      }
      return lightweightVehicle;
    });
  }

  // Remove primeiro uma eventual sessão antiga e pesada para liberar a cota.
  localStorage.removeItem("cnh_user");
  localStorage.setItem("cnh_user", JSON.stringify(lightweightUser));
}

export async function hydrateCnhUser(user: StoredUser): Promise<StoredUser> {
  try {
    const storedUser = await readUser(user);
    return storedUser ? { ...user, ...storedUser } : user;
  } catch (error) {
    console.warn("Não foi possível recuperar as imagens do IndexedDB:", error);
    return user;
  }
}
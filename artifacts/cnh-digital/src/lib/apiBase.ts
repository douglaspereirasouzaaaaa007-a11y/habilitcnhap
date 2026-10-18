import { Capacitor } from "@capacitor/core";

const configuredOrigin = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");
const nativeOrigin = configuredOrigin || "https://condutor-cnhdigital.com";

export const API_BASE = configuredOrigin
  ? `${configuredOrigin}/api`
  : Capacitor.isNativePlatform()
    ? `${nativeOrigin}/api`
    : `${import.meta.env.BASE_URL?.replace(/\/$/, "") ?? ""}/api`;

export function resolveApiUrl(value: string): string {
  if (!value.startsWith("/api/") || !Capacitor.isNativePlatform()) return value;
  return `${nativeOrigin}${value}`;
}
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { resolveMasterKey } from "./secrets/crypto.js";

export interface ServerConfig {
  port: number;
  host: string;
  /** Only these proxy addresses may supply forwarded client IPs. */
  trustedProxies?: string[];
  databaseUrl: string;
  /** Bootstrap admin, created when the users table is empty. */
  admin: { email: string; password: string };
  sessionTtlDays: number;
  /** Secret-store master key (32 bytes), loaded from env or a persisted key file. */
  secretsKey: Buffer;
  secretsKeySource: "env" | "key-file" | "generated";
  secretsKeyPath?: string;
  /** Bare git mirror cache for repository connectors (shared read-only with runtime later). */
  repositoryCacheDir: string;
  /** Background branch refresh cadence; 0 disables the timer (manual sync still works). */
  repositorySyncIntervalMs: number;
}

function defaultRepositoryCacheDir(): string {
  const dataHome = process.env.XDG_DATA_HOME?.trim() || join(homedir(), ".local", "share");
  return join(dataHome, "flowistry", "repositories");
}

function syncIntervalMs(): number {
  const raw = process.env.REPOSITORY_SYNC_INTERVAL_SECONDS;
  if (raw === undefined || raw.trim() === "") return 60_000;
  const seconds = Number(raw);
  if (!Number.isFinite(seconds) || seconds < 0) return 60_000;
  return Math.round(seconds * 1000);
}

export function loadConfig(): ServerConfig {
  const masterKey = resolveMasterKey();
  return {
    port: Number(process.env.PORT ?? 8080),
    host: process.env.HOST ?? "0.0.0.0",
    trustedProxies: (process.env.TRUSTED_PROXIES ?? "").split(",").map(ip => ip.trim()).filter(Boolean),
    databaseUrl: process.env.DATABASE_URL ?? "postgres://flowistry:flowistry@localhost:5432/flowistry",
    admin: {
      email: process.env.ADMIN_EMAIL ?? "admin@flowistry.local",
      password: process.env.ADMIN_PASSWORD ?? "admin",
    },
    sessionTtlDays: Number(process.env.SESSION_TTL_DAYS ?? 30),
    secretsKey: masterKey.key,
    secretsKeySource: masterKey.source,
    ...(masterKey.path !== undefined ? { secretsKeyPath: masterKey.path } : {}),
    repositoryCacheDir: resolve(process.env.REPOSITORY_CACHE_DIR?.trim() || defaultRepositoryCacheDir()),
    repositorySyncIntervalMs: syncIntervalMs(),
  };
}

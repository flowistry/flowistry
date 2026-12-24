import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface Credentials {
  serverUrl: string;
  token: string;
}

const CREDENTIALS_FILE = join(homedir(), ".config", "flowistry", "credentials.json");

export function loadCredentials(): Credentials | undefined {
  try {
    const parsed = JSON.parse(readFileSync(CREDENTIALS_FILE, "utf8")) as unknown;
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      typeof (parsed as Credentials).serverUrl === "string" &&
      typeof (parsed as Credentials).token === "string"
    ) {
      return parsed as Credentials;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function saveCredentials(creds: Credentials): void {
  mkdirSync(join(CREDENTIALS_FILE, ".."), { recursive: true });
  writeFileSync(CREDENTIALS_FILE, JSON.stringify(creds, null, 2), { mode: 0o600 });
}

export function clearCredentials(): void {
  rmSync(CREDENTIALS_FILE, { force: true });
}

import { createHash, randomBytes } from "node:crypto";

/** Human-recognizable prefix so tokens can be spotted in logs/configs. */
export const TOKEN_PREFIX = "flowistry_";

const b64url = (n: number) => randomBytes(n).toString("base64url");

export function generateSessionToken(): string {
  return b64url(32);
}

export interface GeneratedApiToken {
  /** Plaintext handed to the user once. */
  raw: string;
  /** sha256 hex stored in the database. */
  hash: string;
}

export function generateApiToken(): GeneratedApiToken {
  const raw = `${TOKEN_PREFIX}${b64url(32)}`;
  return { raw, hash: hashToken(raw) };
}

export function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

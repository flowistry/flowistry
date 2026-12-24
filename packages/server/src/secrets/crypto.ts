import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { dirname, resolve } from "node:path";

/** AES-256-GCM authentication tag length in bytes. */
const TAG_BYTES = 16;
const IV_BYTES = 12;
const KEY_BYTES = 32;

export interface MasterKeyInfo {
  key: Buffer;
  source: "env" | "key-file" | "generated";
  /** Present when the key came from a file (or was generated into one). */
  path?: string;
}

export interface SealedSecret {
  valueCiphertext: string;
  valueIv: string;
  valueTag: string;
  wrappedDek: string;
  wrappedDekIv: string;
  wrappedDekTag: string;
  kekId: string;
}

/** Everything a ciphertext is bound to; changing any of it makes decryption fail. */
export interface SecretAad {
  secretId: string;
  version: number;
  orgId: string;
  projectId: string | null;
}

function parseKey(raw: string, label: string): Buffer {
  const text = raw.trim();
  if (text === "") throw new Error(`${label} is empty.`);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text)) {
    throw new Error(`${label} must be base64-encoded 32-byte key material.`);
  }
  const key = Buffer.from(text, "base64");
  if (key.length !== KEY_BYTES) {
    throw new Error(`${label} decodes to ${key.length} bytes; expected ${KEY_BYTES} bytes (base64).`);
  }
  return key;
}

/**
 * Load the instance secret-store master key.
 *
 * Order: `FLOWISTRY_SECRETS_KEY` (base64 32 bytes), else a key file at
 * `FLOWISTRY_SECRETS_KEY_FILE` (default `.flowistry/master.key`). A missing file is generated once
 * with mode 0600; an existing but unreadable/invalid file fails startup instead of being replaced.
 */
export function resolveMasterKey(env: NodeJS.ProcessEnv = process.env): MasterKeyInfo {
  const inline = env.FLOWISTRY_SECRETS_KEY;
  if (inline !== undefined && inline.trim() !== "") {
    return { key: parseKey(inline, "FLOWISTRY_SECRETS_KEY"), source: "env" };
  }
  const keyPath = resolve(env.FLOWISTRY_SECRETS_KEY_FILE?.trim() || ".flowistry/master.key");
  try {
    const key = parseKey(readFileSync(keyPath, "utf8"), `Secret key file ${keyPath}`);
    return { key, source: "key-file", path: keyPath };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== "ENOENT") throw err;
  }
  // Generate once. `wx` makes two simultaneous boots race safely: one writes, the other reads.
  mkdirSync(dirname(keyPath), { recursive: true, mode: 0o700 });
  const generated = randomBytes(KEY_BYTES).toString("base64");
  try {
    writeFileSync(keyPath, `${generated}\n`, { encoding: "utf8", mode: 0o600, flag: "wx" });
    chmodSync(keyPath, 0o600);
    return { key: Buffer.from(generated, "base64"), source: "generated", path: keyPath };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    const key = parseKey(readFileSync(keyPath, "utf8"), `Secret key file ${keyPath}`);
    return { key, source: "key-file", path: keyPath };
  }
}

function encryptGcm(key: Buffer, plaintext: Buffer, iv: Buffer, aad: Buffer): { ciphertext: Buffer; tag: Buffer } {
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(aad);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return { ciphertext, tag: cipher.getAuthTag() };
}

function decryptGcm(key: Buffer, ciphertext: Buffer, iv: Buffer, tag: Buffer, aad: Buffer): Buffer {
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_BYTES });
    decipher.setAAD(aad);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new Error("Could not decrypt secret. The stored data or the secret master key may be wrong.");
  }
}

/** Envelope encryption for secret values. */
export class SecretCipher {
  private readonly masterKey: Buffer;
  readonly keyId: string;

  constructor(masterKey: Buffer) {
    if (masterKey.length !== KEY_BYTES) throw new Error("Secret master key must be 32 bytes.");
    this.masterKey = masterKey;
    this.keyId = createHash("sha256").update(masterKey).digest("hex").slice(0, 16);
  }

  private valueAad(aad: SecretAad): Buffer {
    return Buffer.from(
      `flowistry:secret:value:v1:${aad.secretId}:${aad.version}:${aad.orgId}:${aad.projectId ?? "org"}`,
    );
  }

  private wrapAad(aad: SecretAad, kekId: string): Buffer {
    return Buffer.from(
      `flowistry:secret:dek:v1:${aad.secretId}:${aad.version}:${aad.orgId}:${aad.projectId ?? "org"}:${kekId}`,
    );
  }

  encrypt(plaintext: string, aad: SecretAad): SealedSecret {
    const dek = randomBytes(KEY_BYTES);
    const valueIv = randomBytes(IV_BYTES);
    const wrappedDekIv = randomBytes(IV_BYTES);
    const value = encryptGcm(dek, Buffer.from(plaintext, "utf8"), valueIv, this.valueAad(aad));
    const wrapped = encryptGcm(this.masterKey, dek, wrappedDekIv, this.wrapAad(aad, this.keyId));
    return {
      valueCiphertext: value.ciphertext.toString("base64"),
      valueIv: valueIv.toString("base64"),
      valueTag: value.tag.toString("base64"),
      wrappedDek: wrapped.ciphertext.toString("base64"),
      wrappedDekIv: wrappedDekIv.toString("base64"),
      wrappedDekTag: wrapped.tag.toString("base64"),
      kekId: this.keyId,
    };
  }

  decrypt(sealed: SealedSecret, aad: SecretAad): string {
    if (sealed.kekId !== this.keyId) {
      throw new Error("Could not decrypt secret: it was sealed with a different master key.");
    }
    const dek = decryptGcm(
      this.masterKey,
      Buffer.from(sealed.wrappedDek, "base64"),
      Buffer.from(sealed.wrappedDekIv, "base64"),
      Buffer.from(sealed.wrappedDekTag, "base64"),
      this.wrapAad(aad, sealed.kekId),
    );
    const plaintext = decryptGcm(
      dek,
      Buffer.from(sealed.valueCiphertext, "base64"),
      Buffer.from(sealed.valueIv, "base64"),
      Buffer.from(sealed.valueTag, "base64"),
      this.valueAad(aad),
    );
    return plaintext.toString("utf8");
  }
}

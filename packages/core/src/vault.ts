import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Encrypts per-repository credentials (access tokens, webhook secrets) at rest.
 *
 * AES-256-GCM with a random 96-bit IV. Every ciphertext is bound to its row and
 * field through the additional authenticated data (e.g. "repository:<id>:access_token"),
 * so a ciphertext copied into another row or column fails to decrypt.
 *
 * Format: v1.<iv>.<tag>.<ciphertext> (base64url).
 */
export class CredentialVault {
  private readonly key: Buffer;

  constructor(key: string) {
    const raw = /^[0-9a-f]{64}$/i.test(key) ? Buffer.from(key, "hex") : Buffer.from(key, "base64");
    if (raw.length !== 32) throw new Error("DEVMEMORY_ENCRYPTION_KEY must be 32 bytes, base64 or hex encoded (e.g. `openssl rand -base64 32`)");
    this.key = raw;
  }

  /** Returns null when no key is configured; credential storage is then unavailable. */
  static fromEnv(env: NodeJS.ProcessEnv = process.env): CredentialVault | null {
    const k = env.DEVMEMORY_ENCRYPTION_KEY?.trim();
    return k ? new CredentialVault(k) : null;
  }

  encrypt(plaintext: string, aad: string): string {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", this.key, iv);
    c.setAAD(Buffer.from(aad));
    const ct = Buffer.concat([c.update(plaintext, "utf8"), c.final()]);
    return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
  }

  decrypt(payload: string, aad: string): string {
    const [v, iv, tag, ct] = payload.split(".");
    if (v !== "v1" || !iv || !tag || ct === undefined) throw new Error("unsupported credential format");
    const d = createDecipheriv("aes-256-gcm", this.key, Buffer.from(iv, "base64url"));
    d.setAAD(Buffer.from(aad));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
  }

  /** Decrypt, returning null instead of throwing (wrong key, tampered or missing value). */
  tryDecrypt(payload: string | null | undefined, aad: string): string | null {
    if (!payload) return null;
    try {
      return this.decrypt(payload, aad);
    } catch {
      return null;
    }
  }
}

export type RepoCredentialField = "access_token" | "webhook_secret" | "webhook_signing_token";
export const repoAad = (repositoryId: string, field: RepoCredentialField) => `repository:${repositoryId}:${field}`;

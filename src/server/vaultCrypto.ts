import crypto from "crypto";
import fs from "fs";
import path from "path";

const ENC_MAGIC = Buffer.from("TVENC1", "ascii"); // 6 bytes magic header
const IV_LENGTH = 12; // 96-bit GCM nonce
const TAG_LENGTH = 16; // 128-bit GCM auth tag

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, keylen: 64 };

export interface DerivedPasswordHash {
  salt: string;
  hash: string;
  algorithm: "scrypt";
  params: { N: number; r: number; p: number; keylen: number };
}

export function getScryptParams() {
  return { ...SCRYPT_PARAMS };
}

export function hashPasswordScrypt(password: string, salt?: string): DerivedPasswordHash {
  const actualSalt = salt || crypto.randomBytes(16).toString("hex");
  const derivedKey = crypto.scryptSync(password, actualSalt, SCRYPT_PARAMS.keylen, {
    N: SCRYPT_PARAMS.N,
    r: SCRYPT_PARAMS.r,
    p: SCRYPT_PARAMS.p
  });
  return {
    salt: actualSalt,
    hash: derivedKey.toString("hex"),
    algorithm: "scrypt",
    params: { ...SCRYPT_PARAMS }
  };
}

export function verifyPasswordScryptSync(
  password: string,
  salt: string,
  expectedHash: string,
  params?: { N: number; r: number; p: number; keylen: number }
): boolean {
  try {
    if (!password || !salt || !expectedHash) return false;
    const p = {
      N: params?.N && params.N > 0 ? params.N : SCRYPT_PARAMS.N,
      r: params?.r && params.r > 0 ? params.r : SCRYPT_PARAMS.r,
      p: params?.p && params.p > 0 ? params.p : SCRYPT_PARAMS.p,
      keylen: params?.keylen && params.keylen > 0 ? params.keylen : SCRYPT_PARAMS.keylen
    };
    const derivedKey = crypto.scryptSync(password, salt, p.keylen, { N: p.N, r: p.r, p: p.p });
    const expectedBuffer = Buffer.from(expectedHash, "hex");
    if (derivedKey.length !== expectedBuffer.length) return false;
    return crypto.timingSafeEqual(derivedKey, expectedBuffer);
  } catch {
    return false;
  }
}

export function verifyPasswordScryptAsync(
  password: string,
  salt: string,
  expectedHash: string,
  params?: { N: number; r: number; p: number; keylen: number }
): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      if (!password || !salt || !expectedHash) return resolve(false);
      const p = {
        N: params?.N && params.N > 0 ? params.N : SCRYPT_PARAMS.N,
        r: params?.r && params.r > 0 ? params.r : SCRYPT_PARAMS.r,
        p: params?.p && params.p > 0 ? params.p : SCRYPT_PARAMS.p,
        keylen: params?.keylen && params.keylen > 0 ? params.keylen : SCRYPT_PARAMS.keylen
      };
      const expectedBuffer = Buffer.from(expectedHash, "hex");
      crypto.scrypt(password, salt, p.keylen, { N: p.N, r: p.r, p: p.p }, (err, derivedKey) => {
        if (err || !derivedKey || derivedKey.length !== expectedBuffer.length) {
          return resolve(false);
        }
        try {
          resolve(crypto.timingSafeEqual(derivedKey, expectedBuffer));
        } catch {
          resolve(false);
        }
      });
    } catch {
      resolve(false);
    }
  });
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a).digest();
  const hashB = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function sha256Hex(data: Buffer | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

/**
 * Resolves the server-side master encryption key (32 bytes).
 * Prefers VAULT_ENCRYPTION_KEY env var. Otherwise uses/creates a persistent
 * server-only key file with 0600 permissions inside vaultDir so encrypted files
 * remain decryptable across server restarts.
 */
let cachedMasterKey: Buffer | null = null;
let cachedMasterKeySource: "env" | "keyfile" | "ephemeral" = "ephemeral";

export function getMasterKeyStatus(): {
  source: "env" | "keyfile" | "ephemeral";
  active: boolean;
  keyVersion: string;
  keyFingerprint: string | null;
} {
  const active = cachedMasterKey !== null && cachedMasterKey.length === 32;
  const keyFingerprint = active && cachedMasterKey
    ? crypto.createHash("sha256").update(cachedMasterKey).digest("hex").slice(0, 12)
    : null;
  return {
    source: cachedMasterKeySource,
    active,
    keyVersion: "TVENC1",
    keyFingerprint
  };
}

export function loadOrCreateMasterKey(vaultDir: string): Buffer {
  const envKey = (process.env.VAULT_ENCRYPTION_KEY || process.env.VAULT_MASTER_KEY || "").trim();
  if (envKey.length >= 16) {
    cachedMasterKey = crypto.createHash("sha256").update(`tv-master-v3:${envKey}`).digest();
    cachedMasterKeySource = "env";
    return cachedMasterKey;
  }

  if (cachedMasterKey && cachedMasterKeySource === "keyfile") {
    return cachedMasterKey;
  }

  const keyFile = path.resolve(vaultDir, ".vault_master.key");
  try {
    if (fs.existsSync(keyFile)) {
      const hex = fs.readFileSync(keyFile, "utf-8").trim();
      if (/^[0-9a-f]{64}$/i.test(hex)) {
        cachedMasterKey = Buffer.from(hex, "hex");
        cachedMasterKeySource = "keyfile";
        return cachedMasterKey;
      }
    }
    if (!fs.existsSync(vaultDir)) {
      fs.mkdirSync(vaultDir, { recursive: true });
    }
    const generated = crypto.randomBytes(32);
    const tmpFile = path.join(vaultDir, `.vault_master.${process.pid}.tmp`);
    fs.writeFileSync(tmpFile, generated.toString("hex"), { encoding: "utf-8", mode: 0o600 });
    fs.renameSync(tmpFile, keyFile);
    try {
      fs.chmodSync(keyFile, 0o600);
    } catch {
      // ignore chmod failures on restricted filesystems
    }
    cachedMasterKey = generated;
    cachedMasterKeySource = "keyfile";
    return cachedMasterKey;
  } catch {
    if (!cachedMasterKey) {
      cachedMasterKey = crypto.randomBytes(32);
      cachedMasterKeySource = "ephemeral";
    }
    return cachedMasterKey;
  }
}

export function deriveScopeEncryptionKey(vaultDir: string, scope: "main" | "secret"): Buffer {
  const master = loadOrCreateMasterKey(vaultDir);
  const info = scope === "secret" ? "techvanta-secret-vault-aes-256-gcm-v3" : "techvanta-main-vault-aes-256-gcm-v3";
  return crypto.createHmac("sha256", master).update(info).digest();
}

export function isEncryptedBuffer(buf: Buffer): boolean {
  if (!buf || buf.length < ENC_MAGIC.length + IV_LENGTH + TAG_LENGTH) return false;
  return buf.subarray(0, ENC_MAGIC.length).equals(ENC_MAGIC);
}

/**
 * Encrypts a plaintext Buffer using AES-256-GCM with scope-isolated derived key.
 * Format: [TVENC1 (6B)] [IV (12B)] [AuthTag (16B)] [Ciphertext]
 */
export function encryptBufferAtRest(plaintext: Buffer, vaultDir: string, scope: "main" | "secret"): Buffer {
  const key = deriveScopeEncryptionKey(vaultDir, scope);
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([ENC_MAGIC, iv, tag, encrypted]);
}

/**
 * Decrypts an AES-256-GCM encrypted Buffer. If the buffer does not carry the TVENC1
 * header (e.g. a legacy pre-upgrade plaintext file), returns it unchanged so zero
 * existing user data is ever lost or unreadable.
 */
export function decryptBufferAtRest(
  diskBuffer: Buffer,
  vaultDir: string,
  scope: "main" | "secret"
): { data: Buffer; wasEncrypted: boolean } {
  if (!isEncryptedBuffer(diskBuffer)) {
    return { data: diskBuffer, wasEncrypted: false };
  }
  const key = deriveScopeEncryptionKey(vaultDir, scope);
  const ivStart = ENC_MAGIC.length;
  const tagStart = ivStart + IV_LENGTH;
  const ctStart = tagStart + TAG_LENGTH;
  const iv = diskBuffer.subarray(ivStart, tagStart);
  const tag = diskBuffer.subarray(tagStart, ctStart);
  const ciphertext = diskBuffer.subarray(ctStart);

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return { data: decrypted, wasEncrypted: true };
}

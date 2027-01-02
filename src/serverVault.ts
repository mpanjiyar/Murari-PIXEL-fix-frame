import express from "express";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import net from "net";
import { INITIAL_KNOWLEDGE_DOCS, KNOWLEDGE_BASE_FOLDERS } from "./data/vaultKnowledgeBase.js";
import {
  decryptBufferAtRest,
  encryptBufferAtRest,
  getMasterKeyStatus,
  hashPasswordScrypt,
  loadOrCreateMasterKey,
  sha256Hex,
  timingSafeStringEqual,
  verifyPasswordScryptAsync,
  verifyPasswordScryptSync
} from "./server/vaultCrypto.js";
import { buildZipArchive } from "./server/vaultZip.js";
import { scanUploadBuffer } from "./server/vaultUploadScanner.js";
import {
  deleteCloudEncryptedBlob,
  fetchCloudScopeData,
  getCachedCloudHealth,
  isCloudFirestoreActive,
  probeFirebaseCloud,
  readCloudEncryptedBlob,
  readCloudSyncState,
  seedCloudFromLocalIfEmpty,
  writeCloudEncryptedBlob,
  writeCloudFolders,
  writeCloudItems,
  writeCloudMetaDoc,
  type CloudHealthSnapshot
} from "./server/vaultFirebaseStore.js";

export type EffectiveStorageMode =
  | "firebase_cloud"
  | "firebase_firestore"
  | "persistent_local"
  | "ephemeral_tmp";

// =========================================================================
// TYPES
// =========================================================================

export interface VaultFolder {
  id: string;
  name: string;
  parentId?: string | null;
  color?: string;
  createdAt?: string;
  updatedAt?: string;
  deletedAt?: string | null;
  originalParentId?: string | null;
  trashedBy?: string;
}

export interface VaultLink {
  title: string;
  url: string;
  status?: "valid" | "invalid" | "warning";
}

export interface VaultItem {
  id: string;
  name: string;
  description: string;
  category: string;
  fileType: "text" | "pdf" | "doc" | "docx" | "xls" | "xlsx" | "zip" | "jpg" | "jpeg" | "png" | "webp" | "other";
  originalFileName?: string;
  storedFileName?: string;
  mimeType?: string;
  content?: string;
  links?: VaultLink[];
  sizeBytes: number;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  folder?: string;
  fileDataUrl?: string;
  isProtected?: boolean;
  // v3 enhancements (all optional for full backward compatibility)
  checksum?: string;
  encrypted?: boolean;
  revision?: number;
  deletedAt?: string | null;
  originalFolder?: string;
  trashedBy?: string;
}

interface StoredPasswordHash {
  salt: string;
  hash: string;
  params?: { N: number; r: number; p: number; keylen: number };
}

interface VaultAuthData {
  salt: string;
  hash: string;
  algorithm?: string;
  params?: { N: number; r: number; p: number; keylen: number };
  lastUpdated: string;
  userUpdated?: boolean;
  previousHashes?: StoredPasswordHash[];
}

export interface VaultAuditEvent {
  id: string;
  timestamp: string;
  event: string;
  scope: "main" | "secret" | "system";
  status: "success" | "warning" | "failure";
  message: string;
  ipMasked: string;
  device: string;
  prevHash?: string;
  hash?: string;
}

export interface VaultSettings {
  mainTimeoutMinutes: number;
  secretTimeoutMinutes: number;
  maxUploadMb: number;
  defaultDuplicateMode: "rename" | "replace" | "skip";
  recoveryEmail: string;
  updatedAt: string;
}

export type VaultRole = "admin" | "viewer";

export interface VaultPermissionsConfig {
  allowViewerDownloads: boolean;
  viewerPasswordEnabled: boolean;
  viewerAuth: VaultAuthData | null;
  updatedAt: string;
}

interface ActiveSessionMeta {
  jti: string;
  scope: "main" | "secret";
  role?: VaultRole;
  vaultJti?: string;
  createdAt: number;
  lastActiveAt: number;
  expiresAt: number;
  ipMasked: string;
  device: string;
}

interface RateLimitEntry {
  attempts: number;
  lastAttemptAt: number;
  lockedUntil: number;
}

interface SignedTokenPayload {
  typ: "v" | "p" | "vt" | "pt" | "vd" | "pd";
  jti: string;
  role?: VaultRole;
  vJti?: string;
  pJti?: string;
  itemId?: string;
  iat: number;
  exp: number;
  pv: string;
  ppv?: string;
}

// =========================================================================
// FIREBASE OWNER VERIFICATION (for Google-verified password reset)
// =========================================================================

function resolveFirebaseProjectId(): string {
  const fromEnv = (process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || "").trim();
  if (fromEnv) return fromEnv;
  const candidates = [
    path.join(process.cwd(), "firebase-applet-config.json"),
    path.resolve(process.cwd(), "..", "firebase-applet-config.json")
  ];
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        const parsed = JSON.parse(fs.readFileSync(filePath, "utf-8"));
        if (typeof parsed?.projectId === "string" && parsed.projectId.trim()) {
          return parsed.projectId.trim();
        }
      }
    } catch {
      // ignore unreadable candidate path
    }
  }
  return "gen-lang-client-0519192279";
}

const VAULT_OWNER_EMAIL = (process.env.VAULT_OWNER_EMAIL || "mpanjiyar100@gmail.com").trim().toLowerCase();
const FIREBASE_PROJECT_ID = resolveFirebaseProjectId();
const GOOGLE_CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
let cachedGoogleCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedGoogleCerts && now < cachedGoogleCerts.expiresAt) {
    return cachedGoogleCerts.certs;
  }
  const resp = await fetch(GOOGLE_CERTS_URL, { method: "GET", cache: "no-store" });
  if (!resp.ok) {
    throw new Error("Could not load verification certificates.");
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cc = resp.headers.get("cache-control") || "";
  const maxAgeMatch = /max-age=(\d+)/i.exec(cc);
  const ttlSec = maxAgeMatch ? Math.max(300, Math.min(21600, parseInt(maxAgeMatch[1], 10))) : 3600;
  cachedGoogleCerts = { certs, expiresAt: now + ttlSec * 1000 };
  return certs;
}

async function verifyOwnerFirebaseIdToken(idToken: string): Promise<{ valid: boolean; email?: string; reason?: string }> {
  if (!FIREBASE_PROJECT_ID || typeof idToken !== "string" || idToken.length < 40) {
    return { valid: false, reason: "missing_token" };
  }
  const parts = idToken.trim().split(".");
  if (parts.length !== 3) return { valid: false, reason: "malformed_jwt" };
  const [headerB64, payloadB64, sigB64] = parts;
  try {
    const header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf-8")) as { alg?: string; kid?: string };
    if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) {
      return { valid: false, reason: "invalid_alg_or_kid" };
    }
    let certs = await getGooglePublicCerts();
    let certPem = certs[header.kid];
    if (!certPem) {
      cachedGoogleCerts = null;
      certs = await getGooglePublicCerts();
      certPem = certs[header.kid];
      if (!certPem) return { valid: false, reason: "unknown_kid" };
    }
    const verified = crypto
      .createVerify("RSA-SHA256")
      .update(`${headerB64}.${payloadB64}`)
      .verify(certPem, Buffer.from(sigB64, "base64url"));
    if (!verified) return { valid: false, reason: "bad_signature" };

    const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf-8")) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      email_verified?: boolean;
    };
    const nowSec = Math.floor(Date.now() / 1000);
    const expectedIss = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
    if (payload.aud !== FIREBASE_PROJECT_ID || payload.iss !== expectedIss) {
      return { valid: false, reason: "aud_or_iss_mismatch" };
    }
    if (!payload.sub || typeof payload.exp !== "number" || payload.exp <= nowSec) {
      return { valid: false, reason: "expired" };
    }
    if (typeof payload.iat === "number" && payload.iat > nowSec + 300) {
      return { valid: false, reason: "future_iat" };
    }
    if (payload.email_verified !== true || typeof payload.email !== "string") {
      return { valid: false, reason: "email_unverified" };
    }
    const email = payload.email.trim().toLowerCase();
    if (email !== VAULT_OWNER_EMAIL) {
      return { valid: false, reason: "not_owner" };
    }
    return { valid: true, email };
  } catch {
    return { valid: false, reason: "verify_exception" };
  }
}

// =========================================================================
// STORAGE PATHS & SAFE INITIALIZATION
// =========================================================================

const CONFIGURED_VAULT_DIR = process.env.VAULT_DATA_DIR?.trim();
const PRIMARY_VAULT_DIR = CONFIGURED_VAULT_DIR
  ? path.resolve(CONFIGURED_VAULT_DIR)
  : path.resolve(process.cwd(), "vault_data");
const FALLBACK_VAULT_DIR = path.resolve("/tmp", "techvanta_vault_data");

function copyDirRecursiveSync(src: string, dest: string): void {
  if (!fs.existsSync(src)) return;
  if (!fs.existsSync(dest)) {
    fs.mkdirSync(dest, { recursive: true });
  }
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursiveSync(srcPath, destPath);
    } else if (!fs.existsSync(destPath)) {
      try {
        fs.copyFileSync(srcPath, destPath);
      } catch {
        // ignore individual copy failure
      }
    }
  }
}

function resolveActiveVaultDir(): string {
  try {
    if (!fs.existsSync(PRIMARY_VAULT_DIR)) {
      fs.mkdirSync(PRIMARY_VAULT_DIR, { recursive: true });
    }
    const probeFile = path.join(PRIMARY_VAULT_DIR, `.write_probe_${process.pid}_${crypto.randomBytes(3).toString("hex")}`);
    fs.writeFileSync(probeFile, "1", "utf-8");
    fs.unlinkSync(probeFile);
    return PRIMARY_VAULT_DIR;
  } catch {
    try {
      copyDirRecursiveSync(PRIMARY_VAULT_DIR, FALLBACK_VAULT_DIR);
      return FALLBACK_VAULT_DIR;
    } catch {
      return PRIMARY_VAULT_DIR;
    }
  }
}

const VAULT_DIR = resolveActiveVaultDir();
const STORAGE_IS_FALLBACK = VAULT_DIR === FALLBACK_VAULT_DIR;
const FILES_DIR = path.resolve(VAULT_DIR, "files");
const AUTH_FILE = path.resolve(VAULT_DIR, "vault_auth.json");
const ITEMS_FILE = path.resolve(VAULT_DIR, "vault_items.json");
const FOLDERS_FILE = path.resolve(VAULT_DIR, "vault_folders.json");
const RESTORE_MARKER_FILE = path.resolve(VAULT_DIR, ".vault_kb_restored_v2");
const AUDIT_LOG_FILE = path.resolve(VAULT_DIR, "vault_audit_log.json");
const SETTINGS_FILE = path.resolve(VAULT_DIR, "vault_settings.json");
const PERMISSIONS_FILE = path.resolve(VAULT_DIR, "vault_permissions.json");
const SYNC_META_FILE = path.resolve(VAULT_DIR, "vault_sync_meta.json");

// Strictly isolated Secret Vault paths (preserves legacy private_folder_* files with zero loss)
const SECRET_FILES_DIR = path.resolve(VAULT_DIR, "private_files");
const SECRET_AUTH_FILE = path.resolve(VAULT_DIR, "private_folder_auth.json");
const SECRET_ITEMS_FILE = path.resolve(VAULT_DIR, "private_folder_items.json");
const SECRET_FOLDERS_FILE = path.resolve(VAULT_DIR, "private_folder_folders.json");

const UPLOAD_CHUNKS_DIR = path.resolve(VAULT_DIR, ".upload_chunks");
const UPLOAD_CHUNK_MAX_AGE_MS = 2 * 60 * 60 * 1000;
const UPLOAD_CHUNK_MAX_BYTES = 4 * 1024 * 1024;
const BACKUPS_ROOT_DIR = path.resolve(VAULT_DIR, ".backups");
const BACKUP_SNAPSHOTS_DIR = path.resolve(BACKUPS_ROOT_DIR, "snapshots");
const MAX_BACKUP_SNAPSHOTS = 20;

const DEFAULT_MAIN_FOLDER = "01 – Windows";
const DEFAULT_SECRET_FOLDER = "General Private";

const MAX_INLINE_TEXT_BYTES = 2 * 1024 * 1024;
const STREAM_TICKET_TTL_MS = 30 * 1000;
const DOWNLOAD_TICKET_TTL_MS = 60 * 1000;
const TICKET_GRACE_WINDOW_MS = 5000;
const MAX_AUDIT_LOG_ENTRIES = 500;
const RATE_WINDOW_RESET_MS = 5 * 60 * 1000;
const MAX_FAILED_BEFORE_LOCKOUT = 6;
const BASE_LOCKOUT_MS = 60 * 1000;
const MAX_LOCKOUT_MS = 5 * 60 * 1000;
const IDEMPOTENCY_TTL_MS = 60 * 1000;

const DEFAULT_SETTINGS: VaultSettings = {
  mainTimeoutMinutes: 5,
  secretTimeoutMinutes: 5,
  maxUploadMb: 50,
  defaultDuplicateMode: "rename",
  recoveryEmail: process.env.VAULT_OWNER_EMAIL || "Mpanjiyar100@gmail.com",
  updatedAt: new Date().toISOString()
};

const TEXT_EXTENSIONS = new Set([
  "txt", "md", "markdown", "log", "json", "csv", "ini", "cfg", "conf",
  "xml", "yaml", "yml", "bat", "cmd", "ps1", "sh", "sql", "env", "ts", "tsx", "js", "jsx", "css", "py"
]);

const BLOCKED_DANGEROUS_EXTENSIONS = new Set([
  "exe", "msi", "scr", "pif", "com", "vbs", "hta", "cpl", "jar"
]);


// =========================================================================
// IN-MEMORY STATE (Sessions, SSE, Tickets, Rate Limits, Caches)
// =========================================================================

const activeTokens = new Map<string, ActiveSessionMeta>();
const activeSecretTokens = new Map<string, ActiveSessionMeta>();
const revokedJtis = new Map<string, number>();

const vaultStreamTickets = new Map<string, { vaultJti: string; expiresAt: number; usedAt?: number }>();
const secretStreamTickets = new Map<string, { vaultJti: string; secretJti: string; expiresAt: number; usedAt?: number }>();

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString("hex");

const INITIAL_REV_SEED = Math.max(1, Math.floor(Date.now() / 1000));
let vaultRevision = INITIAL_REV_SEED;
let secretRevision = INITIAL_REV_SEED;

const sseClients = new Map<express.Response, { vaultJti: string; expiresAt: number }>();
const secretSseClients = new Map<express.Response, { vaultJti: string; secretJti: string; vaultExpiresAt: number; secretExpiresAt: number }>();

const MAX_SSE_REPLAY_EVENTS = 120;
interface SseReplayEntry {
  revision: number;
  eventType: string;
  payload: string;
}
const mainSseReplayBuffer: SseReplayEntry[] = [];
const secretSseReplayBuffer: SseReplayEntry[] = [];

// Per-scope FIFO async write mutex prevents concurrent requests from losing updates
const scopeWriteLocks: Record<"main" | "secret", Promise<void>> = {
  main: Promise.resolve(),
  secret: Promise.resolve(),
};

function withScopeWriteLock<T>(scope: "main" | "secret", task: () => Promise<T>): Promise<T> {
  const prev = scopeWriteLocks[scope];
  let release!: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  scopeWriteLocks[scope] = prev.then(() => next, () => next);
  return prev.then(
    async () => {
      try {
        return await task();
      } finally {
        release();
      }
    },
    async () => {
      try {
        return await task();
      } finally {
        release();
      }
    }
  );
}

const authRateLimitMap = new Map<string, RateLimitEntry>();
const secretAuthRateLimitMap = new Map<string, RateLimitEntry>();

const mutationIdempotencyCache = new Map<string, { status: number; body: Record<string, unknown>; expiresAt: number }>();

let cachedVaultItems: VaultItem[] | null = null;
let cachedVaultItemsSig = "";
let cachedVaultFolders: VaultFolder[] | null = null;
let cachedVaultFoldersSig = "";
let cachedSecretItems: VaultItem[] | null = null;
let cachedSecretItemsSig = "";
let cachedSecretFolders: VaultFolder[] | null = null;
let cachedSecretFoldersSig = "";
let cachedVaultAuth: VaultAuthData | null = null;
let cachedVaultAuthSig = "";
let cachedSecretAuth: VaultAuthData | null = null;
let cachedSecretAuthSig = "";
let cachedSettings: VaultSettings | null = null;
let cachedSettingsSig = "";
let cachedPermissions: VaultPermissionsConfig | null = null;
let cachedPermissionsSig = "";
let cachedAuditLogs: VaultAuditEvent[] | null = null;
let cachedAuditLogsSig = "";

// =========================================================================
// GENERAL UTILITIES & CENTRALIZED ERROR RESPONSE
// =========================================================================

function sendVaultError(
  res: express.Response,
  status: number,
  code: string,
  message: string,
  extra: Record<string, unknown> = {}
) {
  const retryable = status === 429 || status === 502 || status === 503 || status === 504;
  return res.status(status).json({
    success: false,
    ok: false,
    code,
    error: message,
    message,
    retryable,
    ...extra
  });
}

function getFileStatSig(filePath: string): string {
  try {
    const st = fs.statSync(filePath);
    return `${st.ino}:${st.mtimeMs}:${st.ctimeMs}:${st.size}`;
  } catch {
    return "";
  }
}

function ensureDirectories(): void {
  for (const dir of [VAULT_DIR, FILES_DIR, SECRET_FILES_DIR, UPLOAD_CHUNKS_DIR, BACKUPS_ROOT_DIR, BACKUP_SNAPSHOTS_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

function writeFileAtomicFsync(filePath: string, data: Buffer | string): void {
  const dir = path.dirname(filePath);
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${crypto.randomBytes(5).toString("hex")}.tmp`);
  const buf = typeof data === "string" ? Buffer.from(data, "utf-8") : data;
  let fd: number | null = null;
  try {
    fd = fs.openSync(tmpPath, "w");
    let offset = 0;
    while (offset < buf.length) {
      offset += fs.writeSync(fd, buf, offset, buf.length - offset);
    }
    try {
      fs.fsyncSync(fd);
    } catch {
      // Some virtual filesystems do not support fsync; proceed with rename.
    }
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
    try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch { /* ignore */ }
    throw err;
  }
}

function loadSyncMetaFromDisk(): { mainRevision: number; secretRevision: number } {
  try {
    if (fs.existsSync(SYNC_META_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SYNC_META_FILE, "utf-8")) as { mainRevision?: number; secretRevision?: number };
      return {
        mainRevision: typeof parsed?.mainRevision === "number" && Number.isFinite(parsed.mainRevision) && parsed.mainRevision > 0 ? parsed.mainRevision : 0,
        secretRevision: typeof parsed?.secretRevision === "number" && Number.isFinite(parsed.secretRevision) && parsed.secretRevision > 0 ? parsed.secretRevision : 0
      };
    }
  } catch {
    // ignore corrupt meta
  }
  return { mainRevision: 0, secretRevision: 0 };
}

function persistRevision(scope: "main" | "secret"): number {
  const disk = loadSyncMetaFromDisk();
  const nextMain = scope === "main"
    ? Math.max(vaultRevision, disk.mainRevision, INITIAL_REV_SEED) + 1
    : Math.max(vaultRevision, disk.mainRevision);
  const nextSecret = scope === "secret"
    ? Math.max(secretRevision, disk.secretRevision, INITIAL_REV_SEED) + 1
    : Math.max(secretRevision, disk.secretRevision);
  vaultRevision = nextMain;
  secretRevision = nextSecret;
  try {
    writeFileAtomicFsync(SYNC_META_FILE, JSON.stringify({
      mainRevision: nextMain,
      secretRevision: nextSecret,
      updatedAt: new Date().toISOString()
    }));
  } catch {
    // Non-fatal: in-memory monotonic counter already incremented
  }
  return scope === "main" ? nextMain : nextSecret;
}

function getBackupPath(filePath: string): string {
  return filePath.endsWith(".json")
    ? filePath.replace(/\.json$/, ".backup.json")
    : `${filePath}.backup`;
}

function atomicWriteJson(filePath: string, data: unknown, writeBackup = false): void {
  ensureDirectories();
  const payload = JSON.stringify(data, null, 2);
  const expectedBytes = Buffer.byteLength(payload, "utf-8");
  writeFileAtomicFsync(filePath, payload);

  // Verify write durability on disk before returning success or broadcasting sync events
  const verifiedStat = fs.statSync(filePath);
  if (verifiedStat.size !== expectedBytes) {
    throw new Error(`Persistence verification failed for ${path.basename(filePath)} (size mismatch).`);
  }

  if (writeBackup) {
    try {
      const backupPath = getBackupPath(filePath);
      writeFileAtomicFsync(backupPath, payload);
    } catch {
      // non-fatal backup write failure
    }
  }
}

function readJsonWithBackup<T>(filePath: string): { data: T | null; existed: boolean; recoveredFromBackup: boolean } {
  const backupPath = getBackupPath(filePath);
  const primaryExists = fs.existsSync(filePath);
  if (primaryExists) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf-8")) as T;
      return { data: parsed, existed: true, recoveredFromBackup: false };
    } catch (err) {
      console.warn(`[Vault] Primary JSON unreadable for ${path.basename(filePath)}, trying backup.`);
    }
  }
  if (fs.existsSync(backupPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(backupPath, "utf-8")) as T;
      return { data: parsed, existed: true, recoveredFromBackup: true };
    } catch {
      console.warn(`[Vault] Backup JSON unreadable for ${path.basename(filePath)}.`);
    }
  }
  return { data: null, existed: primaryExists, recoveredFromBackup: false };
}

interface BackupSnapshotManifest {
  id: string;
  createdAt: string;
  label: string;
  mainItems: number;
  mainFolders: number;
  mainTrash: number;
  secretItems: number;
  secretFolders: number;
  secretTrash: number;
  fileCount: number;
  totalBytes: number;
  checksum: string;
}

function dirSizeAndCount(dirPath: string): { bytes: number; count: number } {
  if (!fs.existsSync(dirPath)) return { bytes: 0, count: 0 };
  let bytes = 0;
  let count = 0;
  try {
    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
      const full = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        const sub = dirSizeAndCount(full);
        bytes += sub.bytes;
        count += sub.count;
      } else if (entry.isFile()) {
        try {
          bytes += fs.statSync(full).size;
          count += 1;
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }
  return { bytes, count };
}

function copyDirFlatExact(src: string, dest: string): number {
  if (!fs.existsSync(src)) return 0;
  fs.mkdirSync(dest, { recursive: true });
  let copied = 0;
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (!entry.isFile() || entry.name.startsWith(".tmp")) continue;
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    fs.copyFileSync(s, d);
    copied += 1;
  }
  return copied;
}

function createVaultBackupSnapshot(label = "Manual Backup"): BackupSnapshotManifest {
  ensureDirectories();
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const snapId = `snap_${stamp}_${crypto.randomBytes(2).toString("hex")}`;
  const snapDir = path.join(BACKUP_SNAPSHOTS_DIR, snapId);
  fs.mkdirSync(snapDir, { recursive: true });

  const metaFiles = [
    ITEMS_FILE,
    FOLDERS_FILE,
    SECRET_ITEMS_FILE,
    SECRET_FOLDERS_FILE,
    SETTINGS_FILE
  ];
  const hash = crypto.createHash("sha256");
  for (const filePath of metaFiles) {
    if (fs.existsSync(filePath)) {
      const buf = fs.readFileSync(filePath);
      fs.writeFileSync(path.join(snapDir, path.basename(filePath)), buf);
      hash.update(path.basename(filePath));
      hash.update(buf);
    }
  }

  let fileCount = 0;
  fileCount += copyDirFlatExact(FILES_DIR, path.join(snapDir, "files"));
  fileCount += copyDirFlatExact(SECRET_FILES_DIR, path.join(snapDir, "private_files"));

  const mItems = readJsonWithBackup<VaultItem[]>(ITEMS_FILE).data || [];
  const mFolders = readJsonWithBackup<VaultFolder[]>(FOLDERS_FILE).data || [];
  const sItems = readJsonWithBackup<VaultItem[]>(SECRET_ITEMS_FILE).data || [];
  const sFolders = readJsonWithBackup<VaultFolder[]>(SECRET_FOLDERS_FILE).data || [];

  const { bytes: totalBytes } = dirSizeAndCount(snapDir);
  const manifest: BackupSnapshotManifest = {
    id: snapId,
    createdAt: new Date().toISOString(),
    label: label.trim().slice(0, 60) || "Backup Snapshot",
    mainItems: mItems.filter((i) => !i.deletedAt).length,
    mainFolders: mFolders.filter((f) => !f.deletedAt).length,
    mainTrash: mItems.filter((i) => Boolean(i.deletedAt)).length + mFolders.filter((f) => Boolean(f.deletedAt)).length,
    secretItems: sItems.filter((i) => !i.deletedAt).length,
    secretFolders: sFolders.filter((f) => !f.deletedAt).length,
    secretTrash: sItems.filter((i) => Boolean(i.deletedAt)).length + sFolders.filter((f) => Boolean(f.deletedAt)).length,
    fileCount,
    totalBytes,
    checksum: hash.digest("hex").slice(0, 16)
  };
  fs.writeFileSync(path.join(snapDir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf-8");

  // Rotate oldest snapshot folders ONLY (never delete live Vault data or Trash!)
  try {
    const dirs = fs.readdirSync(BACKUP_SNAPSHOTS_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name.startsWith("snap_"))
      .map((d) => {
        const full = path.join(BACKUP_SNAPSHOTS_DIR, d.name);
        let mtime = 0;
        try { mtime = fs.statSync(full).mtimeMs; } catch { /* ignore */ }
        return { name: d.name, full, mtime };
      })
      .sort((a, b) => b.mtime - a.mtime);
    for (const old of dirs.slice(MAX_BACKUP_SNAPSHOTS)) {
      fs.rmSync(old.full, { recursive: true, force: true });
    }
  } catch {
    // non-fatal rotation warning
  }
  return manifest;
}

function listVaultBackupSnapshots(): {
  snapshots: BackupSnapshotManifest[];
  totalBackupBytes: number;
  lastBackupAt: string | null;
  status: "healthy" | "warning";
} {
  ensureDirectories();
  const snapshots: BackupSnapshotManifest[] = [];
  let totalBackupBytes = 0;
  try {
    for (const entry of fs.readdirSync(BACKUP_SNAPSHOTS_DIR, { withFileTypes: true })) {
      if (!entry.isDirectory() || !entry.name.startsWith("snap_")) continue;
      const snapDir = path.join(BACKUP_SNAPSHOTS_DIR, entry.name);
      const manifestPath = path.join(snapDir, "manifest.json");
      if (!fs.existsSync(manifestPath)) continue;
      try {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8")) as BackupSnapshotManifest;
        if (manifest && manifest.id && manifest.createdAt) {
          snapshots.push(manifest);
          totalBackupBytes += Number(manifest.totalBytes || 0);
        }
      } catch {
        // skip unreadable manifest
      }
    }
  } catch {
    // ignore
  }
  snapshots.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const lastBackupAt = snapshots[0]?.createdAt || null;
  const ageMs = lastBackupAt ? Date.now() - new Date(lastBackupAt).getTime() : Infinity;
  const status: "healthy" | "warning" = snapshots.length > 0 && ageMs < 7 * 24 * 60 * 60 * 1000 ? "healthy" : "warning";
  return { snapshots, totalBackupBytes, lastBackupAt, status };
}

function hasExplicitPermanentConfirm(req: express.Request): boolean {
  const qConfirm = req.query.confirm === "true" || req.query.confirm === "1" || req.query.confirmPermanent === "true" || req.query.confirmPermanent === "1";
  const hConfirm = req.headers["x-vault-confirm-permanent"] === "1" || req.headers["x-vault-confirm-permanent"] === "true";
  const body = parseVaultRequestBody(req);
  const bConfirm = body?.confirmPermanent === true;
  return qConfirm || hConfirm || bConfirm;
}

function getClientIp(req: express.Request): string {
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff.trim()) {
    return xff.split(",")[0].trim();
  }
  if (Array.isArray(xff) && xff.length > 0 && xff[0]) {
    return xff[0].split(",")[0].trim();
  }
  return String(req.ip || req.socket.remoteAddress || "unknown");
}

function maskIp(ip: string): string {
  if (!ip || ip === "unknown") return "Hidden";
  if (ip === "::1" || ip === "127.0.0.1") return "Localhost";
  if (ip.includes(":")) {
    const parts = ip.split(":");
    return `${parts.slice(0, 2).join(":")}:••••`;
  }
  const parts = ip.split(".");
  if (parts.length === 4) {
    return `${parts[0]}.${parts[1]}.•••.•••`;
  }
  return "Masked";
}

function summarizeDevice(req: express.Request): string {
  const ua = typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : "";
  if (!ua) return "Unknown device";
  let os = "Desktop";
  if (/iPhone/i.test(ua)) os = "iPhone";
  else if (/iPad/i.test(ua)) os = "iPad";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/Windows/i.test(ua)) os = "Windows";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  let browser = "Browser";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = "Chrome";
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = "Safari";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  return `${os} · ${browser}`;
}

function getAuthRateLimitKey(req: express.Request, prefix: string): string {
  const ip = getClientIp(req);
  const ua = typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : "unknown";
  const uaHash = crypto.createHash("sha256").update(ua).digest("hex").slice(0, 10);
  return `${prefix}:${ip}:${uaHash}`;
}

function checkRateLimitLock(map: Map<string, RateLimitEntry>, key: string, now: number): { locked: boolean; retryAfterSec: number } {
  const entry = map.get(key);
  if (!entry) return { locked: false, retryAfterSec: 0 };
  if (entry.lockedUntil > now) {
    return { locked: true, retryAfterSec: Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000)) };
  }
  if (now - entry.lastAttemptAt >= RATE_WINDOW_RESET_MS) {
    map.delete(key);
    return { locked: false, retryAfterSec: 0 };
  }
  return { locked: false, retryAfterSec: 0 };
}

function recordFailedAuthAttempt(
  map: Map<string, RateLimitEntry>,
  key: string,
  now: number
): { locked: boolean; retryAfterSec: number; attempts: number; delayMs: number } {
  const existing = map.get(key);
  const freshAttempts = existing && now - existing.lastAttemptAt < RATE_WINDOW_RESET_MS ? existing.attempts + 1 : 1;
  let lockedUntil = 0;
  let retryAfterSec = 0;
  if (freshAttempts >= MAX_FAILED_BEFORE_LOCKOUT) {
    const multiplier = Math.min(5, freshAttempts - MAX_FAILED_BEFORE_LOCKOUT + 1);
    const lockMs = Math.min(MAX_LOCKOUT_MS, BASE_LOCKOUT_MS * multiplier);
    lockedUntil = now + lockMs;
    retryAfterSec = Math.ceil(lockMs / 1000);
  }
  map.set(key, { attempts: freshAttempts, lastAttemptAt: now, lockedUntil });
  const delayMs = freshAttempts <= 2 ? 0 : Math.min(800, (freshAttempts - 2) * 160);
  return { locked: lockedUntil > now, retryAfterSec, attempts: freshAttempts, delayMs };
}

function normalizePasswordInput(raw: string): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, "")
    .replace(/\u00A0/g, " ")
    .normalize("NFC")
    .trim();
}

function buildPasswordVerificationCandidates(raw: string): string[] {
  if (typeof raw !== "string") return [];
  const candidates: string[] = [];
  const push = (val: string) => {
    if (val && !candidates.includes(val)) candidates.push(val);
  };
  const normalized = normalizePasswordInput(raw);
  push(normalized);
  if (raw !== normalized) push(raw);
  const mobileNormalized = normalized
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .normalize("NFKC")
    .trim();
  push(mobileNormalized);
  return candidates;
}

function parseVaultRequestBody(req: express.Request): Record<string, any> {
  const raw = req.body;
  if (raw && typeof raw === "object" && !Buffer.isBuffer(raw)) {
    return raw as Record<string, any>;
  }
  const rawStr = Buffer.isBuffer(raw)
    ? raw.toString("utf-8").trim()
    : typeof raw === "string"
      ? raw.trim()
      : "";
  if (!rawStr) return {};
  if (rawStr.startsWith("{") || rawStr.startsWith("[")) {
    try {
      const parsed = JSON.parse(rawStr);
      if (parsed && typeof parsed === "object") return parsed as Record<string, any>;
    } catch {
      // fall through
    }
  }
  if (rawStr.includes("=")) {
    try {
      const params = new URLSearchParams(rawStr);
      const out: Record<string, string> = {};
      params.forEach((v, k) => {
        out[k] = v;
      });
      if (Object.keys(out).length > 0) return out;
    } catch {
      // ignore
    }
  }
  return {};
}

// =========================================================================
// SETTINGS & AUDIT LOG STORAGE
// =========================================================================

function loadSettings(): VaultSettings {
  const sig = getFileStatSig(SETTINGS_FILE);
  if (cachedSettings && sig && sig === cachedSettingsSig) {
    return { ...cachedSettings };
  }
  const { data } = readJsonWithBackup<Partial<VaultSettings>>(SETTINGS_FILE);
  const merged: VaultSettings = {
    mainTimeoutMinutes:
      typeof data?.mainTimeoutMinutes === "number" && data.mainTimeoutMinutes >= 1 && data.mainTimeoutMinutes <= 60
        ? Math.round(data.mainTimeoutMinutes)
        : DEFAULT_SETTINGS.mainTimeoutMinutes,
    secretTimeoutMinutes:
      typeof data?.secretTimeoutMinutes === "number" && data.secretTimeoutMinutes >= 1 && data.secretTimeoutMinutes <= 60
        ? Math.round(data.secretTimeoutMinutes)
        : DEFAULT_SETTINGS.secretTimeoutMinutes,
    maxUploadMb:
      typeof data?.maxUploadMb === "number" && data.maxUploadMb >= 5 && data.maxUploadMb <= 50
        ? Math.round(data.maxUploadMb)
        : DEFAULT_SETTINGS.maxUploadMb,
    defaultDuplicateMode:
      data?.defaultDuplicateMode === "replace" || data?.defaultDuplicateMode === "skip" || data?.defaultDuplicateMode === "rename"
        ? data.defaultDuplicateMode
        : DEFAULT_SETTINGS.defaultDuplicateMode,
    recoveryEmail:
      typeof data?.recoveryEmail === "string" && data.recoveryEmail.includes("@")
        ? data.recoveryEmail.trim()
        : DEFAULT_SETTINGS.recoveryEmail,
    updatedAt: typeof data?.updatedAt === "string" ? data.updatedAt : DEFAULT_SETTINGS.updatedAt
  };
  cachedSettings = merged;
  cachedSettingsSig = sig;
  return { ...merged };
}

function saveSettings(next: VaultSettings): VaultSettings {
  const updated: VaultSettings = { ...next, updatedAt: new Date().toISOString() };
  atomicWriteJson(SETTINGS_FILE, updated, true);
  cachedSettings = updated;
  cachedSettingsSig = getFileStatSig(SETTINGS_FILE);
  void writeCloudMetaDoc("settings", updated);
  return { ...updated };
}

function loadPermissions(): VaultPermissionsConfig {
  const sig = getFileStatSig(PERMISSIONS_FILE);
  if (cachedPermissions && sig && sig === cachedPermissionsSig) {
    return { ...cachedPermissions, viewerAuth: cachedPermissions.viewerAuth ? { ...cachedPermissions.viewerAuth } : null };
  }
  const { data } = readJsonWithBackup<Partial<VaultPermissionsConfig>>(PERMISSIONS_FILE);
  const viewerAuth =
    data?.viewerAuth &&
    typeof data.viewerAuth.salt === "string" &&
    typeof data.viewerAuth.hash === "string" &&
    data.viewerAuth.salt.length >= 16 &&
    data.viewerAuth.hash.length >= 64
      ? data.viewerAuth
      : null;
  const merged: VaultPermissionsConfig = {
    allowViewerDownloads: typeof data?.allowViewerDownloads === "boolean" ? data.allowViewerDownloads : true,
    viewerPasswordEnabled: Boolean(data?.viewerPasswordEnabled && viewerAuth),
    viewerAuth,
    updatedAt: typeof data?.updatedAt === "string" ? data.updatedAt : new Date().toISOString()
  };
  cachedPermissions = merged;
  cachedPermissionsSig = sig;
  return { ...merged, viewerAuth: merged.viewerAuth ? { ...merged.viewerAuth } : null };
}

function savePermissions(next: VaultPermissionsConfig): VaultPermissionsConfig {
  const updated: VaultPermissionsConfig = {
    allowViewerDownloads: Boolean(next.allowViewerDownloads),
    viewerPasswordEnabled: Boolean(next.viewerPasswordEnabled && next.viewerAuth),
    viewerAuth: next.viewerAuth || null,
    updatedAt: new Date().toISOString()
  };
  atomicWriteJson(PERMISSIONS_FILE, updated, true);
  cachedPermissions = updated;
  cachedPermissionsSig = getFileStatSig(PERMISSIONS_FILE);
  void writeCloudMetaDoc("permissions", updated);
  return { ...updated, viewerAuth: updated.viewerAuth ? { ...updated.viewerAuth } : null };
}

function isViewerPasswordConfigured(): boolean {
  const perms = loadPermissions();
  return Boolean(perms.viewerPasswordEnabled && perms.viewerAuth);
}

async function verifyViewerPasswordAsync(candidatePassword: string): Promise<boolean> {
  if (typeof candidatePassword !== "string") return false;
  const perms = loadPermissions();
  if (!perms.viewerPasswordEnabled || !perms.viewerAuth) return false;
  const candidates = buildPasswordVerificationCandidates(candidatePassword);
  if (candidates.length === 0) return false;
  return verifyAgainstEntryAsync(candidates, perms.viewerAuth);
}

function revokeAllViewerSessions(reason = "Read-only viewer access updated."): void {
  for (const [jti, sess] of activeTokens.entries()) {
    if (sess.role === "viewer") {
      activeTokens.delete(jti);
      revokeJti(jti);
      closeAllStreamsForVaultJti(jti, reason);
    }
  }
}

function getMainTimeoutMs(): number {
  return loadSettings().mainTimeoutMinutes * 60 * 1000;
}

function getSecretTimeoutMs(): number {
  return loadSettings().secretTimeoutMinutes * 60 * 1000;
}

function getMaxUploadBytes(): number {
  return loadSettings().maxUploadMb * 1024 * 1024;
}

function loadAuditLogs(): VaultAuditEvent[] {
  const sig = getFileStatSig(AUDIT_LOG_FILE);
  if (cachedAuditLogs && sig && sig === cachedAuditLogsSig) return cachedAuditLogs;
  const { data } = readJsonWithBackup<VaultAuditEvent[]>(AUDIT_LOG_FILE);
  cachedAuditLogs = Array.isArray(data) ? data.slice(0, MAX_AUDIT_LOG_ENTRIES) : [];
  cachedAuditLogsSig = sig;
  return cachedAuditLogs;
}

function computeAuditEventHash(entry: Omit<VaultAuditEvent, "hash">): string {
  const canonical = JSON.stringify({
    id: entry.id,
    timestamp: entry.timestamp,
    event: entry.event,
    scope: entry.scope,
    status: entry.status,
    message: entry.message,
    ipMasked: entry.ipMasked,
    device: entry.device,
    prevHash: entry.prevHash || "GENESIS"
  });
  return sha256Hex(canonical);
}

function verifyAuditLogChain(logs: VaultAuditEvent[]): {
  intact: boolean;
  chainedCount: number;
  legacyCount: number;
  brokenAtId: string | null;
} {
  let chainedCount = 0;
  let legacyCount = 0;
  for (let i = 0; i < logs.length; i++) {
    const cur = logs[i];
    if (!cur.hash) {
      legacyCount += 1;
      continue;
    }
    chainedCount += 1;
    const expected = computeAuditEventHash({
      id: cur.id,
      timestamp: cur.timestamp,
      event: cur.event,
      scope: cur.scope,
      status: cur.status,
      message: cur.message,
      ipMasked: cur.ipMasked,
      device: cur.device,
      prevHash: cur.prevHash
    });
    if (cur.hash !== expected) {
      return { intact: false, chainedCount, legacyCount, brokenAtId: cur.id };
    }
    const older = logs[i + 1];
    if (older && older.hash && cur.prevHash !== older.hash) {
      return { intact: false, chainedCount, legacyCount, brokenAtId: cur.id };
    }
  }
  return { intact: true, chainedCount, legacyCount, brokenAtId: null };
}

function appendAuditLog(
  req: express.Request | null,
  event: string,
  scope: "main" | "secret" | "system",
  status: "success" | "warning" | "failure",
  message: string
): void {
  try {
    const logs = loadAuditLogs();
    const prevHash = logs[0]?.hash || "GENESIS";
    const base: Omit<VaultAuditEvent, "hash"> = {
      id: `evt_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
      timestamp: new Date().toISOString(),
      event,
      scope,
      status,
      message,
      ipMasked: req ? maskIp(getClientIp(req)) : "System",
      device: req ? summarizeDevice(req) : "Server",
      prevHash
    };
    const entry: VaultAuditEvent = {
      ...base,
      hash: computeAuditEventHash(base)
    };
    const next = [entry, ...logs].slice(0, MAX_AUDIT_LOG_ENTRIES);
    cachedAuditLogs = next;
    atomicWriteJson(AUDIT_LOG_FILE, next, false);
    cachedAuditLogsSig = getFileStatSig(AUDIT_LOG_FILE);
    void writeCloudMetaDoc("audit_logs", next);
  } catch {
    // Audit write must never break primary request flow
  }
}

function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "Configured";
  const prefix = local.slice(0, 2);
  return `${prefix}***@${domain}`;
}

// =========================================================================
// IDEMPOTENCY
// =========================================================================

function getNormalizedClientRequestId(req: express.Request): string {
  const fromBody = typeof req.body?.clientRequestId === "string" ? req.body.clientRequestId.trim() : "";
  const fromHeader = typeof req.headers["x-client-request-id"] === "string" ? req.headers["x-client-request-id"].trim() : "";
  const candidate = fromBody || fromHeader;
  if (!candidate || candidate.length > 128) return "";
  return candidate;
}

function getIdempotentResponse(scopeKey: string, req: express.Request): { status: number; body: Record<string, unknown> } | null {
  const reqId = getNormalizedClientRequestId(req);
  if (!reqId) return null;
  const cacheKey = `${scopeKey}:${reqId}`;
  const entry = mutationIdempotencyCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    mutationIdempotencyCache.delete(cacheKey);
    return null;
  }
  return { status: entry.status, body: entry.body };
}

function storeIdempotentResponse(scopeKey: string, req: express.Request, status: number, body: Record<string, unknown>): void {
  const reqId = getNormalizedClientRequestId(req);
  if (!reqId) return;
  mutationIdempotencyCache.set(`${scopeKey}:${reqId}`, {
    status,
    body,
    expiresAt: Date.now() + IDEMPOTENCY_TTL_MS
  });
}

// =========================================================================
// FILE HELPERS (Encryption at Rest, Checksums, Validation)
// =========================================================================

function isTextUpload(ext: string, mimeType?: string): boolean {
  if (TEXT_EXTENSIONS.has(ext.toLowerCase())) return true;
  if (typeof mimeType === "string") {
    const lower = mimeType.toLowerCase();
    if (lower.startsWith("text/") || lower === "application/json" || lower === "application/xml") return true;
  }
  return false;
}

function detectFileType(ext: string, mimeType?: string): VaultItem["fileType"] {
  if (isTextUpload(ext, mimeType)) return "text";
  if (ext === "pdf") return "pdf";
  if (ext === "doc" || ext === "docx") return ext;
  if (ext === "xls" || ext === "xlsx") return ext;
  if (["zip", "rar", "7z", "tar", "gz"].includes(ext)) return "zip";
  if (ext === "jpg" || ext === "jpeg") return ext;
  if (ext === "png") return "png";
  if (ext === "webp") return "webp";
  return "other";
}

function resolveSafeFilePath(baseDir: string, storedFileName: string): string | null {
  if (!storedFileName || typeof storedFileName !== "string") return null;
  const baseName = path.basename(storedFileName);
  if (!baseName || baseName !== storedFileName || baseName.includes("..")) return null;
  const resolved = path.resolve(baseDir, baseName);
  if (!resolved.startsWith(baseDir + path.sep)) return null;
  return resolved;
}

function resolveSafeMainFilePath(storedFileName: string): string | null {
  return resolveSafeFilePath(FILES_DIR, storedFileName);
}

function resolveSafeSecretFilePath(storedFileName: string): string | null {
  return resolveSafeFilePath(SECRET_FILES_DIR, storedFileName);
}

function writeEncryptedVaultFile(filePath: string, plaintext: Buffer, scope: "main" | "secret"): { checksum: string; encrypted: boolean } {
  ensureDirectories();
  const checksum = sha256Hex(plaintext);
  const ciphertext = encryptBufferAtRest(plaintext, VAULT_DIR, scope);
  writeFileAtomicFsync(filePath, ciphertext);
  const verified = fs.statSync(filePath);
  if (verified.size !== ciphertext.length) {
    throw new Error("Encrypted file write verification failed.");
  }
  return { checksum, encrypted: true };
}

function readDecryptedVaultFile(filePath: string, scope: "main" | "secret"): { data: Buffer; wasEncrypted: boolean; checksum: string } {
  const disk = fs.readFileSync(filePath);
  const { data, wasEncrypted } = decryptBufferAtRest(disk, VAULT_DIR, scope);
  return { data, wasEncrypted, checksum: sha256Hex(data) };
}

function hydrateTextItemContent(
  item: VaultItem,
  resolveFn: (storedFileName: string) => string | null,
  scope: "main" | "secret"
): VaultItem {
  const extFromName = path.extname(path.basename(item.originalFileName || item.storedFileName || "")).toLowerCase().replace(".", "");
  const shouldBeText = item.fileType === "text" || isTextUpload(extFromName, item.mimeType);
  if (!shouldBeText) return item;

  const nextItem = item.fileType === "text" ? item : { ...item, fileType: "text" as const };
  if (typeof nextItem.content === "string") {
    return nextItem;
  }

  if (nextItem.storedFileName) {
    const filePath = resolveFn(nextItem.storedFileName);
    if (filePath && fs.existsSync(filePath)) {
      try {
        const stat = fs.statSync(filePath);
        if (stat.size <= MAX_INLINE_TEXT_BYTES + 64) {
          const { data } = readDecryptedVaultFile(filePath, scope);
          if (data.length <= MAX_INLINE_TEXT_BYTES) {
            return { ...nextItem, content: data.toString("utf-8") };
          }
        }
      } catch {
        // Keep metadata if unreadable
      }
    }
  }
  return nextItem;
}

function resolveDuplicateFileName(
  desiredName: string,
  folder: string,
  existingItems: VaultItem[]
): string {
  const activeNames = new Set(
    existingItems
      .filter((it) => !it.deletedAt && (it.folder || "") === folder)
      .map((it) => (it.originalFileName || it.name).toLowerCase())
  );
  if (!activeNames.has(desiredName.toLowerCase())) return desiredName;
  const dot = desiredName.lastIndexOf(".");
  const base = dot > 0 ? desiredName.slice(0, dot) : desiredName;
  const ext = dot > 0 ? desiredName.slice(dot) : "";
  let counter = 2;
  while (activeNames.has(`${base} (${counter})${ext}`.toLowerCase())) {
    counter += 1;
  }
  return `${base} (${counter})${ext}`;
}

// =========================================================================
// CREDENTIAL HELPERS (Strictly Separated Main vs Secret Credentials)
// =========================================================================

function loadLegacySnapshotAuthEntry(fileName: "vault_auth.json" | "private_folder_auth.json"): StoredPasswordHash | null {
  try {
    const snapPath = path.resolve(PRIMARY_VAULT_DIR, ".backups", "pre_rebuild_snapshot", fileName);
    if (!fs.existsSync(snapPath)) return null;
    const data = JSON.parse(fs.readFileSync(snapPath, "utf-8")) as Partial<VaultAuthData>;
    if (data && typeof data.salt === "string" && typeof data.hash === "string" && data.salt.length >= 16 && data.hash.length >= 64) {
      return { salt: data.salt, hash: data.hash, ...(data.params ? { params: data.params } : {}) };
    }
  } catch {
    // ignore
  }
  return null;
}

const LEGACY_VAULT_SNAPSHOT_HASH = loadLegacySnapshotAuthEntry("vault_auth.json");
const LEGACY_SECRET_SNAPSHOT_HASH = loadLegacySnapshotAuthEntry("private_folder_auth.json");

function collectNormalizedEnvSecrets(candidates: Array<string | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  const push = (val: string) => {
    if (val && !seen.has(val)) {
      seen.add(val);
      result.push(val);
    }
  };
  for (const raw of candidates) {
    if (typeof raw !== "string") continue;
    const normalized = normalizePasswordInput(raw);
    push(normalized);
    if (raw !== normalized) push(raw);
    if (
      normalized.length >= 2 &&
      ((normalized.startsWith('"') && normalized.endsWith('"')) || (normalized.startsWith("'") && normalized.endsWith("'")))
    ) {
      push(normalizePasswordInput(normalized.slice(1, -1)));
    }
  }
  return result;
}

function getConfiguredEnvVaultPasswords(): string[] {
  return collectNormalizedEnvSecrets([
    process.env.VAULT_PASSWORD,
    process.env.PIXELFIX_VAULT_PASSWORD,
    process.env.VAULT_INITIAL_PASSWORD
  ]);
}

function getConfiguredEnvSecretPasswords(): string[] {
  return collectNormalizedEnvSecrets([
    process.env.SECRET_VAULT_PASSWORD,
    process.env.PRIVATE_FOLDER_PASSWORD,
    process.env.PIXELFIX_PRIVATE_FOLDER_PASSWORD,
    process.env.PIXELFIX_PROTECTED_FILE_PASSWORD
  ]);
}

function getConfiguredAdminKeys(): string[] {
  return collectNormalizedEnvSecrets([
    process.env.ADMIN_KEY,
    process.env.PIXELFIX_ADMIN_KEY,
    process.env.ADMIN_SECRET
  ]);
}

function saveVaultAuthData(authData: VaultAuthData): void {
  atomicWriteJson(AUTH_FILE, authData, true);
  cachedVaultAuth = authData;
  cachedVaultAuthSig = getFileStatSig(AUTH_FILE);
  void writeCloudMetaDoc("main_auth", authData);
}

function saveSecretAuthData(authData: VaultAuthData): void {
  atomicWriteJson(SECRET_AUTH_FILE, authData, true);
  cachedSecretAuth = authData;
  cachedSecretAuthSig = getFileStatSig(SECRET_AUTH_FILE);
  void writeCloudMetaDoc("secret_auth", authData);
}

function collectPreviousHashes(existing: VaultAuthData): StoredPasswordHash[] {
  const list: StoredPasswordHash[] = [
    { salt: existing.salt, hash: existing.hash, ...(existing.params ? { params: existing.params } : {}) },
    ...(Array.isArray(existing.previousHashes) ? existing.previousHashes : [])
  ];
  const seen = new Set<string>();
  const deduped: StoredPasswordHash[] = [];
  for (const entry of list) {
    if (!entry || typeof entry.salt !== "string" || typeof entry.hash !== "string") continue;
    const key = `${entry.salt}:${entry.hash}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(entry);
    if (deduped.length >= 3) break;
  }
  return deduped;
}

function loadStoredVaultAuth(): VaultAuthData | null {
  const diskSig = getFileStatSig(AUTH_FILE);
  if (cachedVaultAuth && diskSig && diskSig === cachedVaultAuthSig) return cachedVaultAuth;
  ensureDirectories();
  const { data, recoveredFromBackup } = readJsonWithBackup<VaultAuthData>(AUTH_FILE);
  if (data && typeof data.salt === "string" && typeof data.hash === "string" && data.salt.length >= 16 && data.hash.length >= 64) {
    if (recoveredFromBackup) {
      try { atomicWriteJson(AUTH_FILE, data, false); } catch { /* ignore */ }
    }
    cachedVaultAuth = data;
    cachedVaultAuthSig = getFileStatSig(AUTH_FILE);
    return data;
  }
  cachedVaultAuth = null;
  cachedVaultAuthSig = diskSig;
  return null;
}

function loadStoredSecretAuth(): VaultAuthData | null {
  const diskSig = getFileStatSig(SECRET_AUTH_FILE);
  if (cachedSecretAuth && diskSig && diskSig === cachedSecretAuthSig) return cachedSecretAuth;
  ensureDirectories();
  const { data, recoveredFromBackup } = readJsonWithBackup<VaultAuthData>(SECRET_AUTH_FILE);
  if (data && typeof data.salt === "string" && typeof data.hash === "string" && data.salt.length >= 16 && data.hash.length >= 64) {
    if (recoveredFromBackup) {
      try { atomicWriteJson(SECRET_AUTH_FILE, data, false); } catch { /* ignore */ }
    }
    cachedSecretAuth = data;
    cachedSecretAuthSig = getFileStatSig(SECRET_AUTH_FILE);
    return data;
  }
  cachedSecretAuth = null;
  cachedSecretAuthSig = diskSig;
  return null;
}

function isMainVaultInitialized(): boolean {
  return Boolean(getConfiguredEnvVaultPasswords().length > 0 || loadStoredVaultAuth());
}

function isSecretVaultInitialized(): boolean {
  return Boolean(getConfiguredEnvSecretPasswords().length > 0 || loadStoredSecretAuth());
}

function syncConfiguredEnvAuthHashes(): void {
  try {
    const primaryVaultEnv = getConfiguredEnvVaultPasswords()[0] || "";
    if (primaryVaultEnv) {
      const existing = loadStoredVaultAuth();
      if (!existing || existing.userUpdated !== true) {
        const matches = existing && verifyPasswordScryptSync(primaryVaultEnv, existing.salt, existing.hash, existing.params);
        if (!matches) {
          const derived = hashPasswordScrypt(primaryVaultEnv);
          const previousHashes = existing ? collectPreviousHashes(existing) : undefined;
          saveVaultAuthData({
            ...derived,
            lastUpdated: new Date().toISOString(),
            userUpdated: false,
            ...(previousHashes && previousHashes.length > 0 ? { previousHashes } : {})
          });
        }
      }
    }
  } catch {
    // non-fatal
  }

  try {
    const primarySecretEnv = getConfiguredEnvSecretPasswords()[0] || "";
    if (primarySecretEnv) {
      const existing = loadStoredSecretAuth();
      if (!existing || existing.userUpdated !== true) {
        const matches = existing && verifyPasswordScryptSync(primarySecretEnv, existing.salt, existing.hash, existing.params);
        if (!matches) {
          const derived = hashPasswordScrypt(primarySecretEnv);
          const previousHashes = existing ? collectPreviousHashes(existing) : undefined;
          saveSecretAuthData({
            ...derived,
            lastUpdated: new Date().toISOString(),
            userUpdated: false,
            ...(previousHashes && previousHashes.length > 0 ? { previousHashes } : {})
          });
        }
      }
    }
  } catch {
    // non-fatal
  }
}

async function verifyAgainstEntryAsync(candidates: string[], entry: StoredPasswordHash): Promise<boolean> {
  for (const candidate of candidates) {
    if (await verifyPasswordScryptAsync(candidate, entry.salt, entry.hash, entry.params)) return true;
  }
  return false;
}

async function verifyMainVaultPasswordAsync(candidatePassword: string): Promise<boolean> {
  if (typeof candidatePassword !== "string") return false;
  const candidates = buildPasswordVerificationCandidates(candidatePassword);
  if (candidates.length === 0) return false;

  const authData = loadStoredVaultAuth();
  const checked = new Set<string>();
  const check = async (entry: StoredPasswordHash | null | undefined) => {
    if (!entry?.salt || !entry?.hash) return false;
    const key = `${entry.salt}:${entry.hash}`;
    if (checked.has(key)) return false;
    checked.add(key);
    return verifyAgainstEntryAsync(candidates, entry);
  };

  // Respect an explicitly updated Main Vault password so stale env vars cannot override it.
  if (authData?.userUpdated === true) {
    return check(authData);
  }

  for (const envPw of getConfiguredEnvVaultPasswords()) {
    for (const c of candidates) {
      if (timingSafeStringEqual(c, envPw)) return true;
    }
  }

  if (authData) {
    if (await check(authData)) return true;
    if (Array.isArray(authData.previousHashes)) {
      for (const prev of authData.previousHashes) {
        if (await check(prev)) return true;
      }
    }
  }
  if (LEGACY_VAULT_SNAPSHOT_HASH) {
    if (await check(LEGACY_VAULT_SNAPSHOT_HASH)) return true;
  }
  return false;
}

async function verifySecretVaultPasswordAsync(candidatePassword: string): Promise<boolean> {
  if (typeof candidatePassword !== "string") return false;
  const candidates = buildPasswordVerificationCandidates(candidatePassword);
  if (candidates.length === 0) return false;

  const authData = loadStoredSecretAuth();
  const checked = new Set<string>();
  const check = async (entry: StoredPasswordHash | null | undefined) => {
    if (!entry?.salt || !entry?.hash) return false;
    const key = `${entry.salt}:${entry.hash}`;
    if (checked.has(key)) return false;
    checked.add(key);
    return verifyAgainstEntryAsync(candidates, entry);
  };

  // When a user explicitly sets a Secret Vault password, only accept that credential.
  if (authData?.userUpdated === true) {
    return check(authData);
  }

  for (const envPw of getConfiguredEnvSecretPasswords()) {
    for (const c of candidates) {
      if (timingSafeStringEqual(c, envPw)) return true;
    }
  }

  if (authData) {
    if (await check(authData)) return true;
    if (Array.isArray(authData.previousHashes)) {
      for (const prev of authData.previousHashes) {
        if (await check(prev)) return true;
      }
    }
  }
  if (LEGACY_SECRET_SNAPSHOT_HASH) {
    if (await check(LEGACY_SECRET_SNAPSHOT_HASH)) return true;
  }
  return false;
}

// =========================================================================
// HMAC-SHA256 SESSION TOKENS, STREAM TICKETS & DOWNLOAD TICKETS
// =========================================================================

function getVaultPasswordVersion(): string {
  const auth = loadStoredVaultAuth();
  const envPw = getConfiguredEnvVaultPasswords()[0] || "";
  const seed = auth ? `${auth.salt}:${auth.hash}` : envPw ? `env:${envPw}` : "uninit";
  return crypto.createHash("sha256").update(seed).digest("hex").slice(0, 14);
}

function getSecretPasswordVersion(): string {
  const auth = loadStoredSecretAuth();
  const envPw = getConfiguredEnvSecretPasswords()[0] || "";
  const seed = auth ? `${auth.salt}:${auth.hash}` : envPw ? `env:${envPw}` : "uninit";
  return crypto.createHash("sha256").update(seed).digest("hex").slice(0, 14);
}

function getSessionSigningKey(): Buffer {
  const envSecret = process.env.VAULT_SESSION_SECRET || process.env.SESSION_SECRET;
  if (typeof envSecret === "string" && envSecret.trim().length >= 16) {
    return crypto.createHash("sha256").update(`tv-vault-sign-v4:${envSecret.trim()}`).digest();
  }
  const masterKeyHex = (() => {
    try {
      return loadOrCreateMasterKey(VAULT_DIR).toString("hex");
    } catch {
      return "";
    }
  })();
  // Keep signing key stable across Secret Vault setup/rotation; per-token invalidation
  // is enforced by the signed `pv` (Main) and `ppv` (Secret) password-version claims.
  const material = masterKeyHex
    ? `mk:${masterKeyHex}`
    : [
        process.env.VAULT_PASSWORD || "",
        process.env.SECRET_VAULT_PASSWORD || "",
        process.env.PRIVATE_FOLDER_PASSWORD || ""
      ].filter(Boolean).join("|");
  return crypto.createHash("sha256").update(`tv-vault-sign-v4:${material || EPHEMERAL_FALLBACK_SECRET}`).digest();
}

function signTokenPayload(payload: SignedTokenPayload): string {
  const body = Buffer.from(JSON.stringify(payload), "utf-8").toString("base64url");
  const sig = crypto.createHmac("sha256", getSessionSigningKey()).update(body).digest("base64url");
  return `tv3.${body}.${sig}`;
}

function verifySignedTokenPayload(rawToken: string, expectedType: SignedTokenPayload["typ"]): SignedTokenPayload | null {
  if (!rawToken || typeof rawToken !== "string" || !rawToken.startsWith("tv3.")) return null;
  const parts = rawToken.split(".");
  if (parts.length !== 3) return null;
  const [, body, providedSig] = parts;
  if (!body || !providedSig) return null;
  try {
    const expectedSig = crypto.createHmac("sha256", getSessionSigningKey()).update(body).digest("base64url");
    const bufA = Buffer.from(providedSig, "utf-8");
    const bufB = Buffer.from(expectedSig, "utf-8");
    if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) return null;
    const decoded = JSON.parse(Buffer.from(body, "base64url").toString("utf-8")) as SignedTokenPayload;
    if (!decoded || decoded.typ !== expectedType || typeof decoded.jti !== "string" || typeof decoded.exp !== "number") {
      return null;
    }
    if (decoded.pv !== getVaultPasswordVersion()) return null;
    if ((expectedType === "p" || expectedType === "pt" || expectedType === "pd") && decoded.ppv !== getSecretPasswordVersion()) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

function isJtiRevoked(jti: string, now: number): boolean {
  const until = revokedJtis.get(jti);
  if (until === undefined) return false;
  if (now >= until) {
    revokedJtis.delete(jti);
    return false;
  }
  return true;
}

function revokeJti(jti: string): void {
  const ttl = Math.max(getMainTimeoutMs(), getSecretTimeoutMs()) * 2;
  revokedJtis.set(jti, Date.now() + ttl);
}

function issueMainSessionToken(
  req: express.Request | null,
  now = Date.now(),
  existingJti?: string,
  role: VaultRole = "admin"
): { token: string; jti: string; role: VaultRole; expiresAt: number; expiresIn: number } {
  const timeoutMs = getMainTimeoutMs();
  const jti = existingJti || crypto.randomBytes(16).toString("hex");
  const expiresAt = now + timeoutMs;
  const prev = activeTokens.get(jti);
  const resolvedRole: VaultRole = role === "admin" ? "admin" : "viewer";
  activeTokens.set(jti, {
    jti,
    scope: "main",
    role: resolvedRole,
    createdAt: prev?.createdAt || now,
    lastActiveAt: now,
    expiresAt,
    ipMasked: prev?.ipMasked || (req ? maskIp(getClientIp(req)) : "Hidden"),
    device: prev?.device || (req ? summarizeDevice(req) : "Unknown device")
  });
  const token = signTokenPayload({
    typ: "v",
    jti,
    role: resolvedRole,
    iat: now,
    exp: expiresAt,
    pv: getVaultPasswordVersion()
  });
  return { token, jti, role: resolvedRole, expiresAt, expiresIn: Math.round(timeoutMs / 1000) };
}

function issueSecretSessionToken(
  req: express.Request | null,
  vaultJti: string,
  now = Date.now(),
  existingJti?: string
): { privateToken: string; jti: string; expiresAt: number; expiresIn: number } {
  const timeoutMs = getSecretTimeoutMs();
  const jti = existingJti || crypto.randomBytes(16).toString("hex");
  const expiresAt = now + timeoutMs;
  const prev = activeSecretTokens.get(jti);
  activeSecretTokens.set(jti, {
    jti,
    scope: "secret",
    vaultJti,
    createdAt: prev?.createdAt || now,
    lastActiveAt: now,
    expiresAt,
    ipMasked: prev?.ipMasked || (req ? maskIp(getClientIp(req)) : "Hidden"),
    device: prev?.device || (req ? summarizeDevice(req) : "Unknown device")
  });
  const privateToken = signTokenPayload({
    typ: "p",
    jti,
    vJti: vaultJti,
    iat: now,
    exp: expiresAt,
    pv: getVaultPasswordVersion(),
    ppv: getSecretPasswordVersion()
  });
  return { privateToken, jti, expiresAt, expiresIn: Math.round(timeoutMs / 1000) };
}

function issueVaultStreamTicket(vaultJti: string, now = Date.now(), role: VaultRole = "viewer"): string {
  const jti = crypto.randomBytes(12).toString("hex");
  const expiresAt = now + STREAM_TICKET_TTL_MS;
  vaultStreamTickets.set(jti, { vaultJti, expiresAt });
  return signTokenPayload({ typ: "vt", jti, role, vJti: vaultJti, iat: now, exp: expiresAt, pv: getVaultPasswordVersion() });
}

function issueSecretStreamTicket(vaultJti: string, secretJti: string, now = Date.now()): string {
  const jti = crypto.randomBytes(12).toString("hex");
  const expiresAt = now + STREAM_TICKET_TTL_MS;
  secretStreamTickets.set(jti, { vaultJti, secretJti, expiresAt });
  return signTokenPayload({
    typ: "pt",
    jti,
    role: "admin",
    vJti: vaultJti,
    pJti: secretJti,
    iat: now,
    exp: expiresAt,
    pv: getVaultPasswordVersion(),
    ppv: getSecretPasswordVersion()
  });
}

function issueDownloadTicket(
  scope: "main" | "secret",
  itemId: string,
  vaultJti: string,
  secretJti?: string,
  role: VaultRole = "admin"
): string {
  const now = Date.now();
  const expiresAt = now + DOWNLOAD_TICKET_TTL_MS;
  return signTokenPayload({
    typ: scope === "secret" ? "pd" : "vd",
    jti: crypto.randomBytes(10).toString("hex"),
    role,
    vJti: vaultJti,
    ...(scope === "secret" && secretJti ? { pJti: secretJti } : {}),
    itemId,
    iat: now,
    exp: expiresAt,
    pv: getVaultPasswordVersion(),
    ...(scope === "secret" ? { ppv: getSecretPasswordVersion() } : {})
  });
}

function isPassiveRequest(req?: express.Request): boolean {
  if (!req) return false;
  const header = req.headers["x-vault-passive"];
  if (typeof header === "string" && (header === "1" || header.toLowerCase() === "true")) return true;
  if (typeof req.query?.passive === "string" && (req.query.passive === "1" || req.query.passive.toLowerCase() === "true")) {
    return true;
  }
  return false;
}

// 90-second server grace window absorbs browser timer throttling, sleep/resume, and network latency
// while clients strictly enforce the exact configured 5-minute inactivity countdown.
// Explicit /lock and revoke calls invalidate JTIs immediately via revokedJtis.
const SERVER_SESSION_GRACE_MS = 90 * 1000;

function verifyMainTokenString(
  rawToken: string,
  now = Date.now(),
  req?: express.Request,
  extendSession = true
): { valid: boolean; jti?: string; role?: VaultRole; expiresAt?: number } {
  if (!rawToken) return { valid: false };
  const payload = verifySignedTokenPayload(rawToken, "v");
  if (!payload) return { valid: false };
  if (isJtiRevoked(payload.jti, now)) return { valid: false };

  const local = activeTokens.get(payload.jti);
  const effectiveExp = local ? Math.max(local.expiresAt, payload.exp) : payload.exp;
  if (now >= effectiveExp + SERVER_SESSION_GRACE_MS) {
    activeTokens.delete(payload.jti);
    return { valid: false };
  }

  // Strictly fail-closed: only explicitly signed admin tokens receive admin permissions.
  const resolvedRole: VaultRole = payload.role === "admin" ? "admin" : "viewer";
  if (resolvedRole === "viewer" && !isViewerPasswordConfigured()) {
    activeTokens.delete(payload.jti);
    return { valid: false };
  }

  const nextExp = extendSession ? now + getMainTimeoutMs() : effectiveExp;
  const nextLastActive = extendSession ? now : (local?.lastActiveAt || payload.iat);
  activeTokens.set(payload.jti, {
    jti: payload.jti,
    scope: "main",
    role: resolvedRole,
    createdAt: local?.createdAt || payload.iat,
    lastActiveAt: nextLastActive,
    expiresAt: nextExp,
    ipMasked: local?.ipMasked || (req ? maskIp(getClientIp(req)) : "Hidden"),
    device: local?.device || (req ? summarizeDevice(req) : "Unknown device")
  });
  return { valid: true, jti: payload.jti, role: resolvedRole, expiresAt: nextExp };
}

function verifySecretTokenString(
  rawSecretToken: string,
  expectedVaultJti: string,
  now = Date.now(),
  req?: express.Request,
  extendSession = true
): { valid: boolean; jti?: string; expiresAt?: number } {
  if (!rawSecretToken || !expectedVaultJti) return { valid: false };
  const payload = verifySignedTokenPayload(rawSecretToken, "p");
  if (!payload || payload.vJti !== expectedVaultJti) return { valid: false };
  if (isJtiRevoked(payload.jti, now) || isJtiRevoked(expectedVaultJti, now)) return { valid: false };

  const local = activeSecretTokens.get(payload.jti);
  if (local && local.vaultJti !== expectedVaultJti) return { valid: false };
  const effectiveExp = local ? Math.max(local.expiresAt, payload.exp) : payload.exp;
  if (now >= effectiveExp + SERVER_SESSION_GRACE_MS) {
    activeSecretTokens.delete(payload.jti);
    return { valid: false };
  }

  const nextExp = extendSession ? now + getSecretTimeoutMs() : effectiveExp;
  const nextLastActive = extendSession ? now : (local?.lastActiveAt || payload.iat);
  activeSecretTokens.set(payload.jti, {
    jti: payload.jti,
    scope: "secret",
    vaultJti: expectedVaultJti,
    createdAt: local?.createdAt || payload.iat,
    lastActiveAt: nextLastActive,
    expiresAt: nextExp,
    ipMasked: local?.ipMasked || (req ? maskIp(getClientIp(req)) : "Hidden"),
    device: local?.device || (req ? summarizeDevice(req) : "Unknown device")
  });
  return { valid: true, jti: payload.jti, expiresAt: nextExp };
}

// =========================================================================
// SSE STREAM MANAGEMENT
// =========================================================================

function flushSseResponse(client: express.Response): void {
  try {
    if (typeof (client as any).flush === "function") (client as any).flush();
  } catch {
    // ignore
  }
}

function closeVaultSseClient(client: express.Response, reason: string) {
  try {
    client.write(`event: session_locked\ndata: ${JSON.stringify({ reason, timestamp: Date.now() })}\n\n`);
    client.end();
  } catch {
    // ignore
  }
  sseClients.delete(client);
}

function closeSecretSseClient(client: express.Response, reason: string) {
  try {
    client.write(`event: private_locked\ndata: ${JSON.stringify({ reason, timestamp: Date.now() })}\n\n`);
    client.end();
  } catch {
    // ignore
  }
  secretSseClients.delete(client);
}

function closeSecretStreamsForJti(secretJti: string, reason: string): void {
  for (const [client, meta] of secretSseClients.entries()) {
    if (meta.secretJti === secretJti) closeSecretSseClient(client, reason);
  }
}

function closeAllStreamsForVaultJti(vaultJti: string, reason: string): void {
  for (const [client, meta] of sseClients.entries()) {
    if (meta.vaultJti === vaultJti) closeVaultSseClient(client, reason);
  }
  for (const [client, meta] of secretSseClients.entries()) {
    if (meta.vaultJti === vaultJti) closeSecretSseClient(client, reason);
  }
}

function revokeSecretTokensForVaultSession(vaultJti: string, reason = "Main Vault locked"): void {
  for (const [sJti, meta] of activeSecretTokens.entries()) {
    if (meta.vaultJti === vaultJti) {
      activeSecretTokens.delete(sJti);
      revokeJti(sJti);
      closeSecretStreamsForJti(sJti, reason);
    }
  }
}

function formatSseFrame(eventType: string, data: unknown): { revision: number; payload: string } {
  const rev =
    data && typeof data === "object" && typeof (data as { revision?: unknown }).revision === "number"
      ? (data as { revision: number }).revision
      : 0;
  const idLine = rev > 0 ? `id: ${rev}\n` : "";
  return {
    revision: rev,
    payload: `${idLine}event: ${eventType}\ndata: ${JSON.stringify(data)}\n\n`,
  };
}

function recordSseReplay(buffer: SseReplayEntry[], entry: SseReplayEntry): void {
  if (entry.revision <= 0) return;
  buffer.push(entry);
  if (buffer.length > MAX_SSE_REPLAY_EVENTS) {
    buffer.splice(0, buffer.length - MAX_SSE_REPLAY_EVENTS);
  }
}

function parseLastEventRevision(req: express.Request): number {
  const headerVal = req.headers["last-event-id"];
  const queryVal = typeof req.query.lastEventId === "string" ? req.query.lastEventId : "";
  const raw = typeof headerVal === "string" && headerVal.trim() ? headerVal.trim() : queryVal.trim();
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function replayMissedSseEvents(res: express.Response, buffer: SseReplayEntry[], afterRevision: number): number {
  if (afterRevision <= 0 || buffer.length === 0) return 0;
  const oldest = buffer[0]?.revision ?? 0;
  if (afterRevision < oldest - 1) return -1; // Gap too old; client should fetch full state
  let replayed = 0;
  for (const entry of buffer) {
    if (entry.revision > afterRevision) {
      try {
        res.write(entry.payload);
        replayed += 1;
      } catch {
        break;
      }
    }
  }
  if (replayed > 0) flushSseResponse(res);
  return replayed;
}

function broadcastVaultEvent(eventType: string, data: unknown) {
  const frame = formatSseFrame(eventType, data);
  if (eventType.startsWith("vault:")) {
    recordSseReplay(mainSseReplayBuffer, { revision: frame.revision, eventType, payload: frame.payload });
  }
  const now = Date.now();
  for (const [client, meta] of sseClients.entries()) {
    const sess = activeTokens.get(meta.vaultJti);
    const effectiveExp = sess ? sess.expiresAt : meta.expiresAt;
    if (now >= effectiveExp || isJtiRevoked(meta.vaultJti, now)) {
      closeVaultSseClient(client, "Session expired.");
      continue;
    }
    try {
      client.write(frame.payload);
      flushSseResponse(client);
    } catch {
      sseClients.delete(client);
    }
  }
}

function broadcastSecretEvent(eventType: string, data: unknown) {
  const frame = formatSseFrame(eventType, data);
  if (eventType.startsWith("private:")) {
    recordSseReplay(secretSseReplayBuffer, { revision: frame.revision, eventType, payload: frame.payload });
  }
  const now = Date.now();
  for (const [client, meta] of secretSseClients.entries()) {
    const sSess = activeSecretTokens.get(meta.secretJti);
    const vSess = activeTokens.get(meta.vaultJti);
    const vExp = vSess ? vSess.expiresAt : meta.vaultExpiresAt;
    const sExp = sSess ? sSess.expiresAt : meta.secretExpiresAt;
    if (
      (sSess && sSess.vaultJti !== meta.vaultJti) ||
      (vSess && vSess.role !== "admin") ||
      now >= sExp ||
      now >= vExp ||
      isJtiRevoked(meta.secretJti, now) ||
      isJtiRevoked(meta.vaultJti, now)
    ) {
      closeSecretSseClient(client, "Secret Vault session expired.");
      continue;
    }
    try {
      client.write(frame.payload);
      flushSseResponse(client);
    } catch {
      secretSseClients.delete(client);
    }
  }
}

// =========================================================================
// MIDDLEWARE
// =========================================================================

function extractSessionToken(req: express.Request): string {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    return authHeader.substring(7).trim();
  }
  return "";
}

function extractSecretTokenHeader(req: express.Request): string {
  const h1 = req.headers["x-secret-vault-token"];
  if (typeof h1 === "string" && h1.trim()) return h1.trim();
  const h2 = req.headers["x-private-folder-token"];
  if (typeof h2 === "string" && h2.trim()) return h2.trim();
  return "";
}

export function verifyVaultSession(req: express.Request): {
  isAuthorized: boolean;
  token?: string;
  jti?: string;
  role?: VaultRole;
  expiresAt?: number;
  expiresIn?: number;
} {
  const token = extractSessionToken(req);
  const now = Date.now();
  const extend = !isPassiveRequest(req);
  const verified = verifyMainTokenString(token, now, req, extend);
  if (!verified.valid || !verified.jti || !verified.expiresAt || !verified.role) return { isAuthorized: false };
  return {
    isAuthorized: true,
    token,
    jti: verified.jti,
    role: verified.role,
    expiresAt: verified.expiresAt,
    expiresIn: Math.max(0, Math.round((verified.expiresAt - now) / 1000))
  };
}

const requireVaultAuth: express.RequestHandler = (req, res, next) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.setHeader("Pragma", "no-cache");
  const session = verifyVaultSession(req);
  if (session.isAuthorized) {
    (req as any).vaultSession = session;
    return next();
  }
  return sendVaultError(res, 401, "VAULT_AUTH_REQUIRED", "Your Vault session has locked. Please sign in to continue.");
};

const requireVaultAdmin: express.RequestHandler = (req, res, next) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.setHeader("Pragma", "no-cache");
  const session = ((req as any).vaultSession as { isAuthorized?: boolean; role?: VaultRole } | undefined) || verifyVaultSession(req);
  if (!session?.isAuthorized) {
    return sendVaultError(res, 401, "VAULT_AUTH_REQUIRED", "Your Vault session has locked. Please sign in to continue.");
  }
  if (session.role !== "admin") {
    appendAuditLog(req, "admin_action_denied", "main", "warning", `Blocked read-only viewer attempt on ${req.method} ${req.path}.`);
    return sendVaultError(res, 403, "ADMIN_REQUIRED", "Administrator privileges are required for this action.");
  }
  return next();
};

const requireSecretVaultAuth: express.RequestHandler = (req, res, next) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.setHeader("Pragma", "no-cache");
  const vaultSession = (req as any).vaultSession as { isAuthorized: boolean; jti?: string } | undefined;
  const secretToken = extractSecretTokenHeader(req);
  if (!vaultSession?.isAuthorized || !vaultSession.jti || !secretToken) {
    return sendVaultError(res, 401, "SECRET_VAULT_LOCKED", "Secret Vault is locked. Enter your Secret Vault password.");
  }
  const extend = !isPassiveRequest(req);
  const verified = verifySecretTokenString(secretToken, vaultSession.jti, Date.now(), req, extend);
  if (!verified.valid || !verified.jti) {
    return sendVaultError(res, 401, "SECRET_VAULT_LOCKED", "Your Secret Vault session expired. Please unlock again.");
  }
  (req as any).secretVaultToken = secretToken;
  (req as any).secretVaultJti = verified.jti;
  (req as any).secretVaultExpiresAt = verified.expiresAt;
  return next();
};

// =========================================================================
// ITEMS & FOLDERS DATA ACCESS (Non-Destructive Migration)
// =========================================================================

function getDefaultFolderForItem(item: VaultItem): string {
  if (item.folder && item.folder.trim()) return item.folder.trim();
  const cat = (item.category || "").toLowerCase();
  if (cat.includes("driver")) return "03 – Drivers";
  if (cat.includes("hardware") || cat.includes("repair")) return "07 – Hardware Troubleshooting";
  if (cat.includes("powershell")) return "05 – PowerShell";
  if (cat.includes("command") || cat.includes("cmd")) return "04 – CMD Commands";
  if (cat.includes("private") || cat.includes("credential")) return "00 – Private & Confidential";
  return DEFAULT_MAIN_FOLDER;
}

function normalizeSecretSubFolder(folder?: string): string {
  const trimmed = typeof folder === "string" ? folder.trim() : "";
  if (!trimmed || trimmed === "Private Folder" || trimmed === "Secret Vault") return DEFAULT_SECRET_FOLDER;
  return trimmed;
}

function loadVaultItems(): VaultItem[] {
  const diskSig = getFileStatSig(ITEMS_FILE);
  if (cachedVaultItems && diskSig && diskSig === cachedVaultItemsSig) {
    return cachedVaultItems.map((it) => ({ ...it }));
  }
  ensureDirectories();
  let items: VaultItem[] = [];
  const { data, existed, recoveredFromBackup } = readJsonWithBackup<VaultItem[]>(ITEMS_FILE);
  if (Array.isArray(data)) items = data;
  let changed = recoveredFromBackup;

  items = items.map((it) => {
    let next = hydrateTextItemContent(it, resolveSafeMainFilePath, "main");
    if (next !== it) changed = true;
    if (!next.folder || !next.folder.trim()) {
      changed = true;
      next = { ...next, folder: getDefaultFolderForItem(next) };
    }
    return next;
  });

  if (!existed || !fs.existsSync(RESTORE_MARKER_FILE)) {
    const existingIds = new Set(items.map((it) => it.id));
    const restored: VaultItem[] = [];
    for (const origDoc of INITIAL_KNOWLEDGE_DOCS) {
      if (!existingIds.has(origDoc.id)) {
        restored.push({
          ...origDoc,
          fileType: origDoc.fileType as VaultItem["fileType"],
          folder: origDoc.folder || DEFAULT_MAIN_FOLDER
        });
        existingIds.add(origDoc.id);
        changed = true;
      }
    }
    if (restored.length > 0) items = [...restored, ...items];
    try {
      fs.writeFileSync(RESTORE_MARKER_FILE, new Date().toISOString(), "utf-8");
    } catch { /* ignore */ }
  }

  if (changed || !existed) {
    atomicWriteJson(ITEMS_FILE, items, true);
  }
  const nextSig = getFileStatSig(ITEMS_FILE);
  if (cachedVaultItems && nextSig !== cachedVaultItemsSig) {
    persistRevision("main");
  }
  cachedVaultItems = items.map((it) => ({ ...it }));
  cachedVaultItemsSig = nextSig;
  return cachedVaultItems.map((it) => ({ ...it }));
}

function loadVaultFolders(existingItems?: VaultItem[]): VaultFolder[] {
  const diskSig = getFileStatSig(FOLDERS_FILE);
  if (cachedVaultFolders && !existingItems && diskSig && diskSig === cachedVaultFoldersSig) {
    return cachedVaultFolders.map((f) => ({ ...f }));
  }
  ensureDirectories();
  let folders: VaultFolder[] = [];
  let changed = false;

  const { data, existed, recoveredFromBackup } = readJsonWithBackup<VaultFolder[]>(FOLDERS_FILE);
  if (Array.isArray(data)) {
    folders = data.filter((f) => f && typeof f.name === "string" && f.name.trim());
    if (recoveredFromBackup) changed = true;
  } else if (!existed) {
    folders = KNOWLEDGE_BASE_FOLDERS.map((f) => ({
      id: f.id,
      name: f.name,
      parentId: null,
      color: f.color,
      createdAt: new Date().toISOString()
    }));
    changed = true;
  }

  if (!folders.some((f) => f.name === DEFAULT_MAIN_FOLDER)) {
    folders.unshift({ id: "folder_win", name: DEFAULT_MAIN_FOLDER, parentId: null, color: "#3B82F6" });
    changed = true;
  }

  const items = existingItems || loadVaultItems();
  const known = new Set(folders.map((f) => f.name));
  for (const it of items) {
    if (it.deletedAt) continue;
    const fName = (it.folder || DEFAULT_MAIN_FOLDER).trim();
    if (fName && !known.has(fName)) {
      known.add(fName);
      folders.push({
        id: `folder_auto_${crypto.randomBytes(3).toString("hex")}`,
        name: fName,
        parentId: null,
        color: "#3B82F6",
        createdAt: new Date().toISOString()
      });
      changed = true;
    }
  }

  if (changed) atomicWriteJson(FOLDERS_FILE, folders, true);
  cachedVaultFolders = folders.map((f) => ({ ...f }));
  cachedVaultFoldersSig = getFileStatSig(FOLDERS_FILE);
  return cachedVaultFolders.map((f) => ({ ...f }));
}

function saveVaultFolders(folders: VaultFolder[]): number {
  atomicWriteJson(FOLDERS_FILE, folders, true);
  cachedVaultFolders = folders.map((f) => ({ ...f }));
  cachedVaultFoldersSig = getFileStatSig(FOLDERS_FILE);
  const rev = persistRevision("main");
  const timestamp = Date.now();
  broadcastVaultEvent("vault:folders_sync", { revision: rev, folders, timestamp });
  return rev;
}

function saveVaultItems(
  items: VaultItem[],
  delta?: { type: "upsert"; item: VaultItem } | { type: "delete"; id: string } | { type: "sync" }
): number {
  atomicWriteJson(ITEMS_FILE, items, true);
  cachedVaultItems = items.map((it) => ({ ...it }));
  cachedVaultItemsSig = getFileStatSig(ITEMS_FILE);
  const rev = persistRevision("main");
  const timestamp = Date.now();
  if (delta?.type === "upsert") {
    broadcastVaultEvent("vault:item_upsert", { revision: rev, item: delta.item, timestamp });
  } else if (delta?.type === "delete") {
    broadcastVaultEvent("vault:item_delete", { revision: rev, id: delta.id, timestamp });
  } else {
    broadcastVaultEvent("vault:items_sync", { revision: rev, items, timestamp });
  }
  return rev;
}

function loadSecretItems(): VaultItem[] {
  const diskSig = getFileStatSig(SECRET_ITEMS_FILE);
  if (cachedSecretItems && diskSig && diskSig === cachedSecretItemsSig) {
    return cachedSecretItems.map((it) => ({ ...it }));
  }
  ensureDirectories();
  const { data, recoveredFromBackup } = readJsonWithBackup<VaultItem[]>(SECRET_ITEMS_FILE);
  if (Array.isArray(data)) {
    const hydrated = data.map((it) => {
      const next = hydrateTextItemContent(it, resolveSafeSecretFilePath, "secret");
      return { ...next, folder: normalizeSecretSubFolder(next.folder) };
    });
    if (recoveredFromBackup) atomicWriteJson(SECRET_ITEMS_FILE, hydrated, true);
    const nextSig = getFileStatSig(SECRET_ITEMS_FILE);
    if (cachedSecretItems && nextSig !== cachedSecretItemsSig) {
      persistRevision("secret");
    }
    cachedSecretItems = hydrated;
    cachedSecretItemsSig = nextSig;
    return hydrated.map((it) => ({ ...it }));
  }
  cachedSecretItems = [];
  cachedSecretItemsSig = diskSig;
  return [];
}

function loadSecretFolders(existingItems?: VaultItem[]): VaultFolder[] {
  const diskSig = getFileStatSig(SECRET_FOLDERS_FILE);
  if (cachedSecretFolders && !existingItems && diskSig && diskSig === cachedSecretFoldersSig) {
    return cachedSecretFolders.map((f) => ({ ...f }));
  }
  ensureDirectories();
  let folders: VaultFolder[] = [];
  let changed = false;

  const { data, existed, recoveredFromBackup } = readJsonWithBackup<VaultFolder[]>(SECRET_FOLDERS_FILE);
  if (Array.isArray(data)) {
    folders = data.filter((f) => f && typeof f.name === "string" && f.name.trim());
    if (recoveredFromBackup) changed = true;
  } else if (!existed) {
    changed = true;
  }

  if (!folders.some((f) => f.name === DEFAULT_SECRET_FOLDER)) {
    folders.unshift({
      id: "pf_general",
      name: DEFAULT_SECRET_FOLDER,
      parentId: null,
      color: "#8B5CF6",
      createdAt: new Date().toISOString()
    });
    changed = true;
  }

  const items = existingItems || loadSecretItems();
  const known = new Set(folders.map((f) => f.name));
  for (const item of items) {
    if (item.deletedAt) continue;
    const fName = normalizeSecretSubFolder(item.folder);
    if (!known.has(fName)) {
      known.add(fName);
      folders.push({
        id: `pf_auto_${crypto.randomBytes(3).toString("hex")}`,
        name: fName,
        parentId: null,
        color: "#8B5CF6",
        createdAt: new Date().toISOString()
      });
      changed = true;
    }
  }

  if (changed) atomicWriteJson(SECRET_FOLDERS_FILE, folders, true);
  cachedSecretFolders = folders.map((f) => ({ ...f }));
  cachedSecretFoldersSig = getFileStatSig(SECRET_FOLDERS_FILE);
  return cachedSecretFolders.map((f) => ({ ...f }));
}

function saveSecretFolders(folders: VaultFolder[]): number {
  atomicWriteJson(SECRET_FOLDERS_FILE, folders, true);
  cachedSecretFolders = folders.map((f) => ({ ...f }));
  cachedSecretFoldersSig = getFileStatSig(SECRET_FOLDERS_FILE);
  const rev = persistRevision("secret");
  broadcastSecretEvent("private:folders_sync", { revision: rev, folders, timestamp: Date.now() });
  return rev;
}

function saveSecretItems(
  items: VaultItem[],
  delta?: { type: "upsert"; item: VaultItem } | { type: "delete"; id: string } | { type: "sync" }
): number {
  atomicWriteJson(SECRET_ITEMS_FILE, items, true);
  cachedSecretItems = items.map((it) => ({ ...it }));
  cachedSecretItemsSig = getFileStatSig(SECRET_ITEMS_FILE);
  const rev = persistRevision("secret");
  const timestamp = Date.now();
  if (delta?.type === "upsert") {
    broadcastSecretEvent("private:item_upsert", { revision: rev, item: delta.item, timestamp });
  } else if (delta?.type === "delete") {
    broadcastSecretEvent("private:item_delete", { revision: rev, id: delta.id, timestamp });
  } else {
    broadcastSecretEvent("private:items_sync", { revision: rev, items, timestamp });
  }
  return rev;
}

// =========================================================================
// FIREBASE ADMIN DURABLE CLOUD LAYER (AUTHORITATIVE WHEN IAM IS GRANTED)
// =========================================================================

let cloudSeedPromise: Promise<void> | null = null;
let cloudHydratedMain = false;
let cloudHydratedSecret = false;

function getEffectiveStorageStatus(): {
  storageMode: EffectiveStorageMode;
  durable: boolean;
  writable: boolean;
  storageHealth: "healthy" | "warning" | "degraded";
  cloudHealth: CloudHealthSnapshot;
} {
  const cloudHealth = getCachedCloudHealth();
  if (cloudHealth.status === "firebase_cloud" || cloudHealth.status === "firebase_firestore") {
    return {
      storageMode: cloudHealth.status,
      durable: true,
      writable: true,
      storageHealth: "healthy",
      cloudHealth
    };
  }
  const writable = probeVaultWritable();
  const storageMode: EffectiveStorageMode = STORAGE_IS_FALLBACK ? "ephemeral_tmp" : "persistent_local";
  const storageHealth: "healthy" | "warning" | "degraded" = !writable
    ? "degraded"
    : storageMode === "ephemeral_tmp"
      ? "warning"
      : "healthy";
  return {
    storageMode,
    durable: !STORAGE_IS_FALLBACK,
    writable,
    storageHealth,
    cloudHealth
  };
}

async function ensureCloudSeededOnce(): Promise<boolean> {
  const health = await probeFirebaseCloud(false);
  if (!health.firestoreConnected) return false;
  if (!cloudSeedPromise) {
    cloudSeedPromise = (async () => {
      try {
        const mainItems = loadVaultItems();
        const mainFolders = loadVaultFolders(mainItems);
        const secretItems = loadSecretItems();
        const secretFolders = loadSecretFolders(secretItems);
        await seedCloudFromLocalIfEmpty({
          mainItems,
          mainFolders,
          secretItems,
          secretFolders,
          settings: loadSettings(),
          mainAuth: loadStoredVaultAuth() as unknown as Record<string, unknown> | null,
          secretAuth: loadStoredSecretAuth() as unknown as Record<string, unknown> | null
        });
      } catch {
        // reset so a later healthy probe can retry once
        cloudSeedPromise = null;
      }
    })();
  }
  await cloudSeedPromise;
  return isCloudFirestoreActive();
}

async function syncScopeFromCloudIfNewer(scope: "main" | "secret", forceCheck = false): Promise<void> {
  const cloudReady = await ensureCloudSeededOnce();
  if (!cloudReady) return;

  const syncState = await readCloudSyncState(forceCheck);
  if (!syncState) return;

  const cloudRev = scope === "secret" ? syncState.secretRevision : syncState.mainRevision;
  const localRev = scope === "secret" ? secretRevision : vaultRevision;
  const alreadyHydrated = scope === "secret" ? cloudHydratedSecret : cloudHydratedMain;

  if (alreadyHydrated && cloudRev > 0 && cloudRev === localRev && !forceCheck) {
    return;
  }

  const pulled = await fetchCloudScopeData(scope);
  if (!pulled) return;

  // Cloud is strictly authoritative when Firestore is connected (kills container seed overwrite bug)
  if (scope === "main") {
    cloudHydratedMain = true;
    vaultRevision = Math.max(1, pulled.revision);
    cachedVaultItems = pulled.items.map((it) => ({ ...it }));
    cachedVaultFolders = pulled.folders.map((f) => ({ ...f }));
    try {
      atomicWriteJson(ITEMS_FILE, pulled.items, true);
      cachedVaultItemsSig = getFileStatSig(ITEMS_FILE);
      atomicWriteJson(FOLDERS_FILE, pulled.folders, true);
      cachedVaultFoldersSig = getFileStatSig(FOLDERS_FILE);
    } catch {
      // Non-fatal local cache mirror failure on read-only host
    }
  } else {
    cloudHydratedSecret = true;
    secretRevision = Math.max(1, pulled.revision);
    cachedSecretItems = pulled.items.map((it) => ({ ...it }));
    cachedSecretFolders = pulled.folders.map((f) => ({ ...f }));
    try {
      atomicWriteJson(SECRET_ITEMS_FILE, pulled.items, true);
      cachedSecretItemsSig = getFileStatSig(SECRET_ITEMS_FILE);
      atomicWriteJson(SECRET_FOLDERS_FILE, pulled.folders, true);
      cachedSecretFoldersSig = getFileStatSig(SECRET_FOLDERS_FILE);
    } catch {
      // Non-fatal local cache mirror failure on read-only host
    }
  }
}

async function saveFoldersDurable(scope: "main" | "secret", folders: VaultFolder[]): Promise<number> {
  const cloudReady = await ensureCloudSeededOnce();
  if (cloudReady) {
    // Cloud write must succeed BEFORE broadcasting or returning success
    const cloudRev = await writeCloudFolders(scope, folders);
    try {
      if (scope === "main") {
        atomicWriteJson(FOLDERS_FILE, folders, true);
        cachedVaultFolders = folders.map((f) => ({ ...f }));
        cachedVaultFoldersSig = getFileStatSig(FOLDERS_FILE);
        vaultRevision = cloudRev;
        cloudHydratedMain = true;
      } else {
        atomicWriteJson(SECRET_FOLDERS_FILE, folders, true);
        cachedSecretFolders = folders.map((f) => ({ ...f }));
        cachedSecretFoldersSig = getFileStatSig(SECRET_FOLDERS_FILE);
        secretRevision = cloudRev;
        cloudHydratedSecret = true;
      }
    } catch {
      if (scope === "main") {
        cachedVaultFolders = folders.map((f) => ({ ...f }));
        vaultRevision = cloudRev;
      } else {
        cachedSecretFolders = folders.map((f) => ({ ...f }));
        secretRevision = cloudRev;
      }
    }
    const timestamp = Date.now();
    if (scope === "main") {
      broadcastVaultEvent("vault:folders_sync", { revision: cloudRev, folders, timestamp });
    } else {
      broadcastSecretEvent("private:folders_sync", { revision: cloudRev, folders, timestamp });
    }
    return cloudRev;
  }
  return scope === "main" ? saveVaultFolders(folders) : saveSecretFolders(folders);
}

async function saveItemsDurable(
  scope: "main" | "secret",
  items: VaultItem[],
  delta?: { type: "upsert"; item: VaultItem } | { type: "delete"; id: string } | { type: "sync" }
): Promise<number> {
  const cloudReady = await ensureCloudSeededOnce();
  if (cloudReady) {
    // Cloud write must succeed BEFORE updating caches, broadcasting SSE, or returning 200
    const cloudRev = await writeCloudItems(scope, items, delta);
    try {
      if (scope === "main") {
        atomicWriteJson(ITEMS_FILE, items, true);
        cachedVaultItems = items.map((it) => ({ ...it }));
        cachedVaultItemsSig = getFileStatSig(ITEMS_FILE);
        vaultRevision = cloudRev;
        cloudHydratedMain = true;
      } else {
        atomicWriteJson(SECRET_ITEMS_FILE, items, true);
        cachedSecretItems = items.map((it) => ({ ...it }));
        cachedSecretItemsSig = getFileStatSig(SECRET_ITEMS_FILE);
        secretRevision = cloudRev;
        cloudHydratedSecret = true;
      }
    } catch {
      if (scope === "main") {
        cachedVaultItems = items.map((it) => ({ ...it }));
        vaultRevision = cloudRev;
      } else {
        cachedSecretItems = items.map((it) => ({ ...it }));
        secretRevision = cloudRev;
      }
    }
    const timestamp = Date.now();
    if (scope === "main") {
      if (delta?.type === "upsert") {
        broadcastVaultEvent("vault:item_upsert", { revision: cloudRev, item: delta.item, timestamp });
      } else if (delta?.type === "delete") {
        broadcastVaultEvent("vault:item_delete", { revision: cloudRev, id: delta.id, timestamp });
      } else {
        broadcastVaultEvent("vault:items_sync", { revision: cloudRev, items, timestamp });
      }
    } else {
      if (delta?.type === "upsert") {
        broadcastSecretEvent("private:item_upsert", { revision: cloudRev, item: delta.item, timestamp });
      } else if (delta?.type === "delete") {
        broadcastSecretEvent("private:item_delete", { revision: cloudRev, id: delta.id, timestamp });
      } else {
        broadcastSecretEvent("private:items_sync", { revision: cloudRev, items, timestamp });
      }
    }
    return cloudRev;
  }
  return scope === "main" ? saveVaultItems(items, delta) : saveSecretItems(items, delta);
}

async function writeEncryptedBlobDurable(
  scope: "main" | "secret",
  filePath: string,
  storedFileName: string,
  plaintext: Buffer
): Promise<{ checksum: string; encrypted: boolean }> {
  const checksum = sha256Hex(plaintext);
  const ciphertext = encryptBufferAtRest(plaintext, VAULT_DIR, scope);
  const cloudReady = await ensureCloudSeededOnce();
  if (cloudReady) {
    await writeCloudEncryptedBlob(scope, storedFileName, ciphertext);
  }
  // Always keep local disk cache when writable (non-fatal if read-only and cloud succeeded)
  try {
    ensureDirectories();
    writeFileAtomicFsync(filePath, ciphertext);
    const verified = fs.statSync(filePath);
    if (verified.size !== ciphertext.length && !cloudReady) {
      throw new Error("Encrypted file write verification failed.");
    }
  } catch (err) {
    if (!cloudReady) throw err;
  }
  return { checksum, encrypted: true };
}

async function readEncryptedBlobDurable(
  scope: "main" | "secret",
  filePath: string | null,
  storedFileName: string
): Promise<{ data: Buffer; wasEncrypted: boolean; checksum: string } | null> {
  if (filePath && fs.existsSync(filePath)) {
    try {
      return readDecryptedVaultFile(filePath, scope);
    } catch {
      // fall through to cloud copy if local cache is corrupt
    }
  }
  const cloudReady = await ensureCloudSeededOnce();
  if (cloudReady) {
    const remoteCiphertext = await readCloudEncryptedBlob(scope, storedFileName);
    if (remoteCiphertext) {
      if (filePath) {
        try {
          ensureDirectories();
          writeFileAtomicFsync(filePath, remoteCiphertext);
        } catch {
          // non-fatal cache populate failure
        }
      }
      const { data, wasEncrypted } = decryptBufferAtRest(remoteCiphertext, VAULT_DIR, scope);
      return { data, wasEncrypted, checksum: sha256Hex(data) };
    }
  }
  return null;
}

async function removeEncryptedBlobDurable(scope: "main" | "secret", storedFileName?: string): Promise<void> {
  if (!storedFileName) return;
  removePhysicalFileSafe(scope, storedFileName);
  if (isCloudFirestoreActive()) {
    await deleteCloudEncryptedBlob(scope, storedFileName);
  }
}

function wouldCreateFolderCycle(folders: VaultFolder[], folderId: string, newParentId: string | null): boolean {
  if (!newParentId) return false;
  if (folderId === newParentId) return true;
  let current: string | null | undefined = newParentId;
  const visited = new Set<string>([folderId]);
  while (current) {
    if (visited.has(current)) return true;
    visited.add(current);
    const parent = folders.find((f) => f.id === current);
    current = parent?.parentId;
  }
  return false;
}

function collectDescendantFolderNames(folders: VaultFolder[], rootFolder: VaultFolder): Map<string, string> {
  // Returns Map<folderName, relativeZipPath>
  const result = new Map<string, string>();
  const walk = (folder: VaultFolder, prefix: string) => {
    const cleanName = folder.name.replace(/[<>:"/\\|?*]+/g, "_");
    const currentPath = prefix ? `${prefix}/${cleanName}` : cleanName;
    result.set(folder.name, currentPath);
    const children = folders.filter((f) => f.parentId === folder.id);
    for (const child of children) {
      walk(child, currentPath);
    }
  };
  walk(rootFolder, "");
  return result;
}

// =========================================================================
// URL VALIDATION (SSRF Guard)
// =========================================================================

function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" || host === "0.0.0.0" || host === "::1" ||
    host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".localhost")
  ) {
    return true;
  }
  const ipVersion = net.isIP(host);
  if (ipVersion === 4) {
    const parts = host.split(".").map(Number);
    if (parts[0] === 127 || parts[0] === 10 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
  } else if (ipVersion === 6) {
    if (
      host === "::1" || host === "::" || host.startsWith("fc") || host.startsWith("fd") ||
      host.startsWith("fe80") || host.startsWith("::ffff:127.") || host.startsWith("::ffff:10.") ||
      host.startsWith("::ffff:169.254.") || host.startsWith("::ffff:192.168.")
    ) {
      return true;
    }
  }
  return false;
}

async function validateUrl(url: string): Promise<{ valid: boolean; type: string; message: string }> {
  if (!url || typeof url !== "string") return { valid: false, type: "unknown", message: "URL is empty." };
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { valid: false, type: "invalid_protocol", message: "Only HTTP and HTTPS links are allowed." };
    }
    if (isBlockedHost(parsed.hostname)) {
      return { valid: false, type: "blocked_host", message: "Internal network URLs are not permitted." };
    }
    const host = parsed.hostname.toLowerCase();
    let type = "web";
    if (host.includes("drive.google.com") || host.includes("docs.google.com")) type = "google_drive";
    else if (/\.(pdf|zip|rar|iso|docx?|xlsx?|png|jpg|webp)$/i.test(parsed.pathname)) type = "direct_file";
    return { valid: true, type, message: type === "google_drive" ? "Valid Google Drive link." : "Valid external URL." };
  } catch {
    return { valid: false, type: "syntax_error", message: "Malformed URL syntax." };
  }
}

function removePhysicalFileSafe(scope: "main" | "secret", storedFileName?: string): void {
  if (!storedFileName) return;
  const filePath = scope === "secret" ? resolveSafeSecretFilePath(storedFileName) : resolveSafeMainFilePath(storedFileName);
  if (filePath && fs.existsSync(filePath)) {
    try {
      fs.unlinkSync(filePath);
    } catch {
      // ignore unlink error
    }
  }
}

function computePhysicalStorageBytes(dir: string): number {
  let total = 0;
  try {
    if (!fs.existsSync(dir)) return 0;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isFile()) {
        total += fs.statSync(path.join(dir, entry.name)).size;
      }
    }
  } catch {
    // ignore
  }
  return total;
}

function probeVaultWritable(): boolean {
  try {
    ensureDirectories();
    const probe = path.join(VAULT_DIR, `.health_probe_${process.pid}_${crypto.randomBytes(3).toString("hex")}`);
    fs.writeFileSync(probe, "1", "utf-8");
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

function getSafeChunkUploadDir(uploadId: string): string | null {
  if (!uploadId || typeof uploadId !== "string" || !/^[a-zA-Z0-9_-]{8,80}$/.test(uploadId)) {
    return null;
  }
  const resolved = path.resolve(UPLOAD_CHUNKS_DIR, uploadId);
  if (!resolved.startsWith(UPLOAD_CHUNKS_DIR + path.sep)) return null;
  return resolved;
}

function cleanupChunkUploadDir(uploadId: string): void {
  const dir = getSafeChunkUploadDir(uploadId);
  if (!dir || !fs.existsSync(dir)) return;
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // non-fatal cleanup error
  }
}

function sweepStaleUploadChunks(): void {
  try {
    if (!fs.existsSync(UPLOAD_CHUNKS_DIR)) return;
    const now = Date.now();
    for (const entry of fs.readdirSync(UPLOAD_CHUNKS_DIR, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const full = path.join(UPLOAD_CHUNKS_DIR, entry.name);
      try {
        const st = fs.statSync(full);
        if (now - st.mtimeMs > UPLOAD_CHUNK_MAX_AGE_MS) {
          fs.rmSync(full, { recursive: true, force: true });
        }
      } catch {
        // ignore individual entry
      }
    }
  } catch {
    // ignore
  }
}

interface StorageHealthReport {
  storageMode: EffectiveStorageMode;
  cloudHealth: CloudHealthSnapshot;
  writable: boolean;
  status: "healthy" | "warning" | "degraded";
  diskTotalBytes: number | null;
  diskUsedBytes: number | null;
  diskAvailableBytes: number | null;
  missingFilesCount: number;
  missingMainItems: Array<{ id: string; name: string; folder: string; storedFileName: string }>;
  missingSecretCount: number;
  orphanedFilesCount: number;
  orphanedBytes: number;
  uploadFailuresCount: number;
  checkedAt: string;
  warningMessage: string | null;
}

function computeStorageHealthReport(
  preloadedMainItems?: VaultItem[],
  preloadedSecretItems?: VaultItem[],
  preloadedLogs?: VaultAuditEvent[]
): StorageHealthReport {
  const effective = getEffectiveStorageStatus();
  const writable = effective.writable;
  const storageMode = effective.storageMode;
  const cloudHealth = effective.cloudHealth;

  let diskTotalBytes: number | null = null;
  let diskUsedBytes: number | null = null;
  let diskAvailableBytes: number | null = null;
  try {
    const statfsFn = (fs as unknown as { statfsSync?: (p: string) => { bsize: number; blocks: number; bavail: number } }).statfsSync;
    if (typeof statfsFn === "function") {
      const s = statfsFn(VAULT_DIR);
      if (s && s.bsize > 0 && s.blocks > 0) {
        diskTotalBytes = s.bsize * s.blocks;
        diskAvailableBytes = s.bsize * s.bavail;
        diskUsedBytes = Math.max(0, diskTotalBytes - diskAvailableBytes);
      }
    }
  } catch {
    diskTotalBytes = null;
    diskUsedBytes = null;
    diskAvailableBytes = null;
  }

  const mainItems = preloadedMainItems ?? loadVaultItems();
  const secretItems = preloadedSecretItems ?? loadSecretItems();

  const missingMainItems: Array<{ id: string; name: string; folder: string; storedFileName: string }> = [];
  const referencedMainFiles = new Set<string>();
  for (const it of mainItems) {
    if (!it.storedFileName) continue;
    referencedMainFiles.add(it.storedFileName);
    const resolved = resolveSafeMainFilePath(it.storedFileName);
    if (!resolved || !fs.existsSync(resolved)) {
      // Text items that carry inline content remain readable even without a backing blob
      if (!(it.fileType === "text" && typeof it.content === "string")) {
        missingMainItems.push({
          id: it.id,
          name: it.name,
          folder: it.folder || DEFAULT_MAIN_FOLDER,
          storedFileName: it.storedFileName
        });
      }
    }
  }

  let missingSecretCount = 0;
  const referencedSecretFiles = new Set<string>();
  for (const it of secretItems) {
    if (!it.storedFileName) continue;
    referencedSecretFiles.add(it.storedFileName);
    const resolved = resolveSafeSecretFilePath(it.storedFileName);
    if (!resolved || !fs.existsSync(resolved)) {
      if (!(it.fileType === "text" && typeof it.content === "string")) {
        missingSecretCount += 1;
      }
    }
  }

  let orphanedFilesCount = 0;
  let orphanedBytes = 0;
  const scanOrphans = (dir: string, referenced: Set<string>) => {
    try {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isFile() || entry.name.endsWith(".tmp")) continue;
        if (!referenced.has(entry.name)) {
          orphanedFilesCount += 1;
          try {
            orphanedBytes += fs.statSync(path.join(dir, entry.name)).size;
          } catch { /* ignore */ }
        }
      }
    } catch {
      // ignore
    }
  };
  scanOrphans(FILES_DIR, referencedMainFiles);
  scanOrphans(SECRET_FILES_DIR, referencedSecretFiles);

  const logs = preloadedLogs ?? loadAuditLogs();
  const uploadFailuresCount = logs.filter(
    (e) =>
      e.status === "failure" &&
      (e.event.includes("upload") || e.event.includes("doc_save") || e.event.includes("doc_create") || e.event.includes("doc_update"))
  ).length;

  const missingFilesCount = missingMainItems.length + missingSecretCount;
  const warnings: string[] = [];
  if (!writable) {
    warnings.push("Vault storage directory is not writable.");
  }
  if (cloudHealth.status === "permission_denied") {
    warnings.push("Firebase Admin IAM role is missing (PERMISSION_DENIED). Grant roles/datastore.user (and roles/storage.objectAdmin) to activate durable cloud storage.");
  }
  if (storageMode === "ephemeral_tmp") {
    warnings.push("Running on temporary (/tmp) storage. Files may be cleared on container restart or redeploy.");
  }
  if (storageMode === "firebase_firestore") {
    warnings.push("Firestore cloud persistence is active. Grant roles/storage.objectAdmin for direct Cloud Storage binary uploads.");
  }
  if (missingFilesCount > 0 && storageMode !== "firebase_cloud" && storageMode !== "firebase_firestore") {
    warnings.push(`${missingFilesCount} item(s) reference missing physical files.`);
  }
  if (diskTotalBytes && diskAvailableBytes !== null && diskAvailableBytes / diskTotalBytes < 0.1) {
    warnings.push("Available server disk space is below 10%.");
  }

  const isCloudHealthy = storageMode === "firebase_cloud" || storageMode === "firebase_firestore";
  const status: "healthy" | "warning" | "degraded" = !writable
    ? "degraded"
    : !isCloudHealthy && (missingFilesCount > 0 || storageMode === "ephemeral_tmp" || cloudHealth.status === "permission_denied")
      ? "warning"
      : diskTotalBytes !== null && diskAvailableBytes !== null && diskAvailableBytes / diskTotalBytes < 0.1
        ? "warning"
        : "healthy";

  return {
    storageMode,
    cloudHealth,
    writable,
    status,
    diskTotalBytes,
    diskUsedBytes,
    diskAvailableBytes,
    missingFilesCount: isCloudHealthy ? 0 : missingFilesCount,
    missingMainItems: isCloudHealthy ? [] : missingMainItems.slice(0, 50),
    missingSecretCount: isCloudHealthy ? 0 : missingSecretCount,
    orphanedFilesCount,
    orphanedBytes,
    uploadFailuresCount,
    checkedAt: new Date().toISOString(),
    warningMessage: warnings.length > 0 ? warnings.join(" ") : null
  };
}

// =========================================================================
// REGISTER ALL VAULT ROUTES
// =========================================================================

export function registerVaultRoutes(app: express.Application) {
  ensureDirectories();
  const persistedMeta = loadSyncMetaFromDisk();
  vaultRevision = Math.max(vaultRevision, persistedMeta.mainRevision);
  secretRevision = Math.max(secretRevision, persistedMeta.secretRevision);
  loadOrCreateMasterKey(VAULT_DIR);
  syncConfiguredEnvAuthHashes();
  const bootItems = loadVaultItems();
  loadVaultFolders(bootItems);
  loadSettings();

  // Strictly prevent browsers/CDNs/proxies from caching or ETag-revalidating stale Vault responses
  app.use("/api/vault", (req, res, next) => {
    const isSse =
      req.path === "/events" ||
      req.path === "/private-folder/events" ||
      String(req.headers.accept || "").includes("text/event-stream");
    if (!isSse) {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
      res.setHeader("Pragma", "no-cache");
      res.setHeader("Expires", "0");
      res.removeHeader("ETag");
    }
    next();
  });

  // Warm up Firebase Admin connectivity & seed cloud once if reachable and empty (non-blocking)
  void ensureCloudSeededOnce();

  // Periodic expiry sweep (every 15 seconds)
  const expirySweep = setInterval(() => {
    const now = Date.now();
    for (const [jti, sess] of activeTokens.entries()) {
      if (now >= sess.expiresAt + SERVER_SESSION_GRACE_MS) {
        activeTokens.delete(jti);
        revokeSecretTokensForVaultSession(jti, "Main Vault timed out due to inactivity.");
        closeAllStreamsForVaultJti(jti, "Main Vault timed out due to inactivity.");
      }
    }
    for (const [sJti, sSess] of activeSecretTokens.entries()) {
      if (now >= sSess.expiresAt + SERVER_SESSION_GRACE_MS || !sSess.vaultJti || !activeTokens.has(sSess.vaultJti)) {
        activeSecretTokens.delete(sJti);
        closeSecretStreamsForJti(sJti, "Secret Vault timed out due to inactivity.");
      }
    }
    for (const [ticketJti, meta] of vaultStreamTickets.entries()) {
      if (now >= meta.expiresAt || isJtiRevoked(meta.vaultJti, now)) vaultStreamTickets.delete(ticketJti);
    }
    for (const [ticketJti, meta] of secretStreamTickets.entries()) {
      if (now >= meta.expiresAt || isJtiRevoked(meta.vaultJti, now) || isJtiRevoked(meta.secretJti, now)) {
        secretStreamTickets.delete(ticketJti);
      }
    }
    for (const [jti, until] of revokedJtis.entries()) {
      if (now >= until) revokedJtis.delete(jti);
    }
    for (const [key, rec] of authRateLimitMap.entries()) {
      if (rec.lockedUntil <= now && now - rec.lastAttemptAt >= RATE_WINDOW_RESET_MS) authRateLimitMap.delete(key);
    }
    for (const [key, rec] of secretAuthRateLimitMap.entries()) {
      if (rec.lockedUntil <= now && now - rec.lastAttemptAt >= RATE_WINDOW_RESET_MS) secretAuthRateLimitMap.delete(key);
    }
    for (const [key, entry] of mutationIdempotencyCache.entries()) {
      if (now >= entry.expiresAt) mutationIdempotencyCache.delete(key);
    }
    sweepStaleUploadChunks();
  }, 15000);
  if (typeof expirySweep.unref === "function") expirySweep.unref();

  // -----------------------------------------------------------------------
  // HEALTH & NON-SENSITIVE STATUS
  // -----------------------------------------------------------------------

  app.get("/api/vault/health", async (_req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    await ensureCloudSeededOnce();
    const { storageMode, durable, writable, storageHealth, cloudHealth } = getEffectiveStorageStatus();
    return res.json({
      success: true,
      status: "ok",
      serverTime: Date.now(),
      revision: vaultRevision,
      secretRevision,
      storageMode,
      durable,
      writable,
      storageHealth,
      cloudStatus: cloudHealth.status,
      cloudErrorCode: cloudHealth.lastErrorCode
    });
  });

  app.get("/api/vault/auth-status", async (_req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    await ensureCloudSeededOnce();
    const settings = loadSettings();
    const perms = loadPermissions();
    const { storageMode, durable, writable, storageHealth, cloudHealth } = getEffectiveStorageStatus();
    return res.json({
      success: true,
      passwordRequired: true,
      secretPasswordRequired: true,
      initialized: isMainVaultInitialized(),
      privateInitialized: isSecretVaultInitialized(),
      secretInitialized: isSecretVaultInitialized(),
      viewerAccessEnabled: Boolean(perms.viewerPasswordEnabled && perms.viewerAuth),
      allowViewerDownloads: perms.allowViewerDownloads,
      adminResetAvailable: getConfiguredAdminKeys().length > 0,
      ownerGoogleResetAvailable: Boolean(FIREBASE_PROJECT_ID && VAULT_OWNER_EMAIL),
      mainTimeoutMinutes: settings.mainTimeoutMinutes,
      secretTimeoutMinutes: settings.secretTimeoutMinutes,
      maxUploadMb: settings.maxUploadMb,
      defaultDuplicateMode: settings.defaultDuplicateMode,
      storageMode,
      durable,
      writable,
      storageHealth,
      cloudStatus: cloudHealth.status,
      cloudErrorCode: cloudHealth.lastErrorCode
    });
  });

  // -----------------------------------------------------------------------
  // PASSWORD RECOVERY (ADMIN KEY & OWNER GOOGLE VERIFICATION)
  // -----------------------------------------------------------------------

  app.post("/api/vault/admin-reset-password", async (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    try {
      const configuredAdminKeys = getConfiguredAdminKeys();
      if (configuredAdminKeys.length === 0) {
        return sendVaultError(res, 503, "ADMIN_RESET_DISABLED", "Admin Key recovery is not configured on this server.");
      }

      const now = Date.now();
      const rateKey = getAuthRateLimitKey(req, "admin_reset");
      const lockCheck = checkRateLimitLock(authRateLimitMap, rateKey, now);
      if (lockCheck.locked) {
        return sendVaultError(
          res,
          429,
          "TOO_MANY_ATTEMPTS",
          `Too many failed attempts. Please wait ${lockCheck.retryAfterSec}s before trying again.`,
          { retryAfterSec: lockCheck.retryAfterSec }
        );
      }

      const body = parseVaultRequestBody(req);
      const adminKeyCandidates = buildPasswordVerificationCandidates(String(body?.adminKey || ""));
      const target = body?.target === "private" || body?.target === "secret" ? "secret" : "main";
      const normalizedNew = normalizePasswordInput(String(body?.newPassword || ""));

      if (adminKeyCandidates.length === 0) {
        return sendVaultError(res, 400, "ADMIN_KEY_REQUIRED", "Admin Key is required.");
      }

      const validKey = configuredAdminKeys.some((k) => adminKeyCandidates.some((c) => timingSafeStringEqual(c, k)));
      if (!validKey) {
        const fail = recordFailedAuthAttempt(authRateLimitMap, rateKey, now);
        appendAuditLog(req, "password_reset_failed", target, "failure", `Invalid Admin Key used for ${target === "secret" ? "Secret Vault" : "Main Vault"} reset.`);
        if (fail.delayMs > 0) await new Promise((r) => setTimeout(r, fail.delayMs));
        if (fail.locked) {
          return sendVaultError(res, 429, "TOO_MANY_ATTEMPTS", `Too many failed attempts. Locked for ${fail.retryAfterSec}s.`, {
            retryAfterSec: fail.retryAfterSec
          });
        }
        return sendVaultError(res, 401, "INVALID_ADMIN_KEY", "Invalid Admin Key. Please verify and try again.");
      }

      if (normalizedNew.length < 8) {
        return sendVaultError(res, 400, "WEAK_PASSWORD", "New password must be at least 8 characters long.");
      }

      // Enforce distinct credentials between Main and Secret Vault
      if (target === "secret" && (await verifyMainVaultPasswordAsync(normalizedNew))) {
        return sendVaultError(res, 400, "PASSWORD_REUSE_BLOCKED", "Secret Vault password must be different from the Main Vault password.");
      }
      if (target === "main" && (await verifySecretVaultPasswordAsync(normalizedNew))) {
        return sendVaultError(res, 400, "PASSWORD_REUSE_BLOCKED", "Main Vault password must be different from the Secret Vault password.");
      }

      authRateLimitMap.delete(rateKey);
      const updatedAuth: VaultAuthData = {
        ...hashPasswordScrypt(normalizedNew),
        lastUpdated: new Date().toISOString(),
        userUpdated: true
      };

      if (target === "secret") {
        saveSecretAuthData(updatedAuth);
        for (const [client] of secretSseClients.entries()) closeSecretSseClient(client, "Secret Vault password reset.");
        activeSecretTokens.clear();
        secretStreamTickets.clear();
        appendAuditLog(req, "password_reset", "secret", "warning", "Secret Vault password reset via Admin Key.");

        const vaultSession = verifyVaultSession(req);
        if (vaultSession.isAuthorized && vaultSession.jti) {
          const issued = issueSecretSessionToken(req, vaultSession.jti, now);
          const streamTicket = issueSecretStreamTicket(vaultSession.jti, issued.jti, now);
          const items = loadSecretItems();
          const folders = loadSecretFolders(items);
          return res.json({
            success: true,
            privateToken: issued.privateToken,
            streamTicket,
            expiresAt: issued.expiresAt,
            expiresIn: issued.expiresIn,
            serverTime: now,
            items,
            folders,
            revision: secretRevision,
            message: "Secret Vault password updated and unlocked."
          });
        }
        return res.json({ success: true, message: "Secret Vault password updated. Unlock with your new password." });
      }

      saveVaultAuthData(updatedAuth);
      for (const [client] of sseClients.entries()) closeVaultSseClient(client, "Vault password reset.");
      for (const [client] of secretSseClients.entries()) closeSecretSseClient(client, "Vault password reset.");
      activeTokens.clear();
      activeSecretTokens.clear();
      vaultStreamTickets.clear();
      secretStreamTickets.clear();
      appendAuditLog(req, "password_reset", "main", "warning", "Main Vault password reset via Admin Key.");

      const issued = issueMainSessionToken(req, now);
      const streamTicket = issueVaultStreamTicket(issued.jti, now);
      const items = loadVaultItems();
      const folders = loadVaultFolders(items);
      return res.json({
        success: true,
        token: issued.token,
        streamTicket,
        expiresAt: issued.expiresAt,
        expiresIn: issued.expiresIn,
        serverTime: now,
        items,
        folders,
        revision: vaultRevision,
        message: "Vault password reset and unlocked."
      });
    } catch {
      return sendVaultError(res, 500, "RESET_ERROR", "Unable to reset password right now. Please try again.");
    }
  });

  app.post("/api/vault/owner-reset-password", async (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    try {
      if (!FIREBASE_PROJECT_ID || !VAULT_OWNER_EMAIL) {
        return sendVaultError(res, 503, "OWNER_RESET_DISABLED", "Owner Google recovery is not configured.");
      }

      const now = Date.now();
      const rateKey = getAuthRateLimitKey(req, "owner_reset");
      const lockCheck = checkRateLimitLock(authRateLimitMap, rateKey, now);
      if (lockCheck.locked) {
        return sendVaultError(res, 429, "TOO_MANY_ATTEMPTS", `Too many attempts. Wait ${lockCheck.retryAfterSec}s.`, {
          retryAfterSec: lockCheck.retryAfterSec
        });
      }

      const body = parseVaultRequestBody(req);
      const idToken = typeof body?.idToken === "string" ? body.idToken.trim() : "";
      const target = body?.target === "private" || body?.target === "secret" ? "secret" : "main";
      const normalizedNew = normalizePasswordInput(String(body?.newPassword || ""));

      if (!idToken) return sendVaultError(res, 400, "TOKEN_REQUIRED", "Google owner verification token is required.");
      const verification = await verifyOwnerFirebaseIdToken(idToken);
      if (!verification.valid) {
        const fail = recordFailedAuthAttempt(authRateLimitMap, rateKey, now);
        appendAuditLog(req, "owner_reset_failed", target, "failure", "Owner Google verification failed.");
        if (fail.delayMs > 0) await new Promise((r) => setTimeout(r, fail.delayMs));
        return sendVaultError(
          res,
          403,
          "OWNER_VERIFICATION_FAILED",
          verification.reason === "not_owner"
            ? "Sign in with the authorized TechVanta owner Google account."
            : "Owner verification failed or expired. Please try again."
        );
      }

      if (normalizedNew.length < 8) {
        return sendVaultError(res, 400, "WEAK_PASSWORD", "New password must be at least 8 characters long.");
      }
      if (target === "secret" && (await verifyMainVaultPasswordAsync(normalizedNew))) {
        return sendVaultError(res, 400, "PASSWORD_REUSE_BLOCKED", "Secret Vault password must differ from the Main Vault password.");
      }
      if (target === "main" && (await verifySecretVaultPasswordAsync(normalizedNew))) {
        return sendVaultError(res, 400, "PASSWORD_REUSE_BLOCKED", "Main Vault password must differ from the Secret Vault password.");
      }

      authRateLimitMap.delete(rateKey);
      const updatedAuth: VaultAuthData = {
        ...hashPasswordScrypt(normalizedNew),
        lastUpdated: new Date().toISOString(),
        userUpdated: true
      };

      if (target === "secret") {
        saveSecretAuthData(updatedAuth);
        for (const [client] of secretSseClients.entries()) closeSecretSseClient(client, "Secret Vault password reset.");
        activeSecretTokens.clear();
        secretStreamTickets.clear();
        appendAuditLog(req, "password_reset", "secret", "warning", "Secret Vault password reset via verified owner account.");

        const vaultSession = verifyVaultSession(req);
        if (vaultSession.isAuthorized && vaultSession.jti) {
          const issued = issueSecretSessionToken(req, vaultSession.jti, now);
          const streamTicket = issueSecretStreamTicket(vaultSession.jti, issued.jti, now);
          const items = loadSecretItems();
          const folders = loadSecretFolders(items);
          return res.json({
            success: true,
            privateToken: issued.privateToken,
            streamTicket,
            expiresAt: issued.expiresAt,
            expiresIn: issued.expiresIn,
            serverTime: now,
            items,
            folders,
            revision: secretRevision,
            message: "Secret Vault password reset and unlocked."
          });
        }
        return res.json({ success: true, message: "Secret Vault password reset securely." });
      }

      saveVaultAuthData(updatedAuth);
      for (const [client] of sseClients.entries()) closeVaultSseClient(client, "Vault password reset.");
      for (const [client] of secretSseClients.entries()) closeSecretSseClient(client, "Vault password reset.");
      activeTokens.clear();
      activeSecretTokens.clear();
      vaultStreamTickets.clear();
      secretStreamTickets.clear();
      appendAuditLog(req, "password_reset", "main", "warning", "Main Vault password reset via verified owner account.");

      const issued = issueMainSessionToken(req, now);
      const streamTicket = issueVaultStreamTicket(issued.jti, now);
      const items = loadVaultItems();
      const folders = loadVaultFolders(items);
      return res.json({
        success: true,
        token: issued.token,
        streamTicket,
        expiresAt: issued.expiresAt,
        expiresIn: issued.expiresIn,
        serverTime: now,
        items,
        folders,
        revision: vaultRevision,
        message: "Vault password reset and unlocked."
      });
    } catch {
      return sendVaultError(res, 500, "RESET_ERROR", "Unable to reset password right now.");
    }
  });

  // -----------------------------------------------------------------------
  // MAIN VAULT AUTHENTICATION
  // -----------------------------------------------------------------------

  app.post("/api/vault/setup-password", async (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    try {
      if (isMainVaultInitialized()) {
        return sendVaultError(res, 409, "ALREADY_INITIALIZED", "Vault password is already configured. Please sign in.");
      }
      const body = parseVaultRequestBody(req);
      const normalized = normalizePasswordInput(String(body?.password || ""));
      if (normalized.length < 8) {
        return sendVaultError(res, 400, "WEAK_PASSWORD", "Password must be at least 8 characters long.");
      }
      if (await verifySecretVaultPasswordAsync(normalized)) {
        return sendVaultError(res, 400, "PASSWORD_REUSE_BLOCKED", "Main Vault password must differ from the Secret Vault password.");
      }

      saveVaultAuthData({
        ...hashPasswordScrypt(normalized),
        lastUpdated: new Date().toISOString(),
        userUpdated: true
      });
      appendAuditLog(req, "vault_initialized", "main", "success", "Main Vault password configured.");

      const now = Date.now();
      const issued = issueMainSessionToken(req, now);
      const streamTicket = issueVaultStreamTicket(issued.jti, now);
      const items = loadVaultItems();
      const folders = loadVaultFolders(items);
      return res.json({
        success: true,
        token: issued.token,
        streamTicket,
        expiresAt: issued.expiresAt,
        expiresIn: issued.expiresIn,
        serverTime: now,
        items,
        folders,
        revision: vaultRevision,
        message: "Vault password configured and unlocked."
      });
    } catch {
      return sendVaultError(res, 500, "SETUP_ERROR", "Could not configure Vault password.");
    }
  });

  app.post("/api/vault/open", (_req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    return sendVaultError(res, 401, "PASSWORD_REQUIRED", "Enter your Vault password to unlock.");
  });

  app.post("/api/vault/auth", async (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    try {
      if (!isMainVaultInitialized()) {
        return sendVaultError(res, 428, "VAULT_UNINITIALIZED", "Vault password has not been configured yet.");
      }

      const now = Date.now();
      const rateKey = getAuthRateLimitKey(req, "main");
      const lockCheck = checkRateLimitLock(authRateLimitMap, rateKey, now);
      if (lockCheck.locked) {
        return sendVaultError(
          res,
          429,
          "TOO_MANY_ATTEMPTS",
          `Too many failed attempts. Please wait ${lockCheck.retryAfterSec}s before trying again.`,
          { retryAfterSec: lockCheck.retryAfterSec }
        );
      }

      const body = parseVaultRequestBody(req);
      const rawPassword = typeof body?.password === "string" ? body.password : "";
      if (!normalizePasswordInput(rawPassword) && !rawPassword) {
        return sendVaultError(res, 400, "PASSWORD_REQUIRED", "Enter your Vault password.");
      }

      let resolvedRole: VaultRole | null = null;
      if (await verifyMainVaultPasswordAsync(rawPassword)) {
        resolvedRole = "admin";
      } else if (await verifyViewerPasswordAsync(rawPassword)) {
        resolvedRole = "viewer";
      }

      if (!resolvedRole) {
        const fail = recordFailedAuthAttempt(authRateLimitMap, rateKey, now);
        appendAuditLog(
          req,
          "auth_failed",
          "main",
          fail.locked ? "warning" : "failure",
          fail.locked
            ? `Repeated failed Main Vault attempts; temporarily paused for ${fail.retryAfterSec}s.`
            : "Failed Main Vault sign-in attempt."
        );
        if (fail.delayMs > 0) await new Promise((r) => setTimeout(r, fail.delayMs));
        if (fail.locked) {
          return sendVaultError(
            res,
            429,
            "TOO_MANY_ATTEMPTS",
            `Too many failed attempts. Access paused for ${fail.retryAfterSec}s.`,
            { retryAfterSec: fail.retryAfterSec }
          );
        }
        return sendVaultError(
          res,
          401,
          "INVALID_VAULT_PASSWORD",
          "Incorrect password. Please check your credentials and try again."
        );
      }

      authRateLimitMap.delete(rateKey);
      for (const [jti, sess] of activeTokens.entries()) {
        if (now >= sess.expiresAt) {
          activeTokens.delete(jti);
          revokeSecretTokensForVaultSession(jti);
          closeAllStreamsForVaultJti(jti, "Session expired.");
        }
      }

      const issued = issueMainSessionToken(req, now, undefined, resolvedRole);
      const streamTicket = issueVaultStreamTicket(issued.jti, now, resolvedRole);
      const items = loadVaultItems();
      const folders = loadVaultFolders(items);
      const settings = loadSettings();
      const perms = loadPermissions();

      appendAuditLog(
        req,
        "auth_success",
        "main",
        "success",
        resolvedRole === "admin" ? "Main Vault unlocked (Administrator)." : "Main Vault unlocked (Read-only Viewer)."
      );

      return res.json({
        success: true,
        passwordRequired: true,
        role: resolvedRole,
        permissions: {
          canWrite: resolvedRole === "admin",
          canDelete: resolvedRole === "admin",
          canManageSettings: resolvedRole === "admin",
          canAccessSecretVault: resolvedRole === "admin",
          allowDownload: resolvedRole === "admin" || perms.allowViewerDownloads
        },
        token: issued.token,
        streamTicket,
        expiresAt: issued.expiresAt,
        expiresIn: issued.expiresIn,
        serverTime: now,
        items,
        folders,
        settings: {
          mainTimeoutMinutes: settings.mainTimeoutMinutes,
          secretTimeoutMinutes: settings.secretTimeoutMinutes,
          maxUploadMb: settings.maxUploadMb,
          defaultDuplicateMode: settings.defaultDuplicateMode
        },
        revision: vaultRevision,
        message: resolvedRole === "admin" ? "Vault unlocked." : "Vault opened in read-only mode."
      });
    } catch {
      return sendVaultError(res, 500, "AUTH_ERROR", "Vault authentication failed. Please retry.");
    }
  });

  app.get("/api/vault/verify-token", (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    const session = verifyVaultSession(req);
    if (session.isAuthorized && session.role) {
      const perms = loadPermissions();
      return res.json({
        valid: true,
        role: session.role,
        allowDownload: session.role === "admin" || perms.allowViewerDownloads,
        expiresIn: session.expiresIn,
        serverTime: Date.now()
      });
    }
    return sendVaultError(res, 401, "VAULT_AUTH_REQUIRED", "Session expired or invalid.");
  });

  app.get("/api/vault/access-status", (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    const session = verifyVaultSession(req);
    return res.json({
      success: true,
      isApproved: session.isAuthorized,
      role: session.role || null,
      status: session.isAuthorized ? "unlocked" : "locked",
      expiresIn: session.expiresIn ?? 0
    });
  });

  app.post("/api/vault/session/ping", requireVaultAuth, (req, res) => {
    const now = Date.now();
    const vaultSession = (req as any).vaultSession as { jti: string; role: VaultRole };
    const vaultJti = vaultSession.jti;
    const role: VaultRole = vaultSession.role === "admin" ? "admin" : "viewer";
    const refreshedVault = issueMainSessionToken(req, now, vaultJti, role);
    const perms = loadPermissions();

    let privateActive = false;
    let privateExpiresAt: number | null = null;
    let privateExpiresIn = 0;
    let refreshedPrivateToken: string | undefined;

    if (role === "admin") {
      const secretTok = extractSecretTokenHeader(req);
      if (secretTok) {
        const secretVerified = verifySecretTokenString(secretTok, vaultJti, now, req);
        if (secretVerified.valid && secretVerified.jti) {
          const refreshedSecret = issueSecretSessionToken(req, vaultJti, now, secretVerified.jti);
          privateActive = true;
          privateExpiresAt = refreshedSecret.expiresAt;
          privateExpiresIn = refreshedSecret.expiresIn;
          refreshedPrivateToken = refreshedSecret.privateToken;
        } else {
          const decoded = verifySignedTokenPayload(secretTok, "p");
          if (decoded?.jti) {
            activeSecretTokens.delete(decoded.jti);
            closeSecretStreamsForJti(decoded.jti, "Secret Vault session expired.");
          }
        }
      }
    }

    return res.json({
      success: true,
      role,
      allowDownload: role === "admin" || perms.allowViewerDownloads,
      token: refreshedVault.token,
      ...(refreshedPrivateToken ? { privateToken: refreshedPrivateToken } : {}),
      serverTime: now,
      expiresAt: refreshedVault.expiresAt,
      expiresIn: refreshedVault.expiresIn,
      privateActive,
      privateExpiresAt,
      privateExpiresIn
    });
  });

  const handleLock = (req: express.Request, res: express.Response) => {
    const authHeader = req.headers.authorization;
    let token = "";
    if (authHeader && authHeader.startsWith("Bearer ")) token = authHeader.substring(7).trim();
    else if (req.body && typeof req.body.token === "string") token = req.body.token.trim();
    if (token) {
      const payload = verifySignedTokenPayload(token, "v");
      const jti = payload?.jti || token;
      activeTokens.delete(jti);
      revokeJti(jti);
      revokeSecretTokensForVaultSession(jti, "Main Vault locked.");
      closeAllStreamsForVaultJti(jti, "Main Vault locked.");
      appendAuditLog(req, "session_locked", "main", "success", "Main Vault locked by user.");
    }
    return res.json({ success: true, message: "Vault locked." });
  };
  app.post("/api/vault/lock", handleLock);
  app.post("/api/vault/auth/lock", handleLock);

  app.post("/api/vault/change-password", requireVaultAuth, requireVaultAdmin, async (req, res) => {
    try {
      const { currentPassword, newPassword } = parseVaultRequestBody(req);
      const normalizedCurrent = normalizePasswordInput(String(currentPassword || ""));
      const normalizedNew = normalizePasswordInput(String(newPassword || ""));
      if (!normalizedCurrent) return sendVaultError(res, 400, "PASSWORD_REQUIRED", "Current password is required.");
      if (normalizedNew.length < 8) return sendVaultError(res, 400, "WEAK_PASSWORD", "New password must be at least 8 characters long.");
      if (!(await verifyMainVaultPasswordAsync(normalizedCurrent))) {
        appendAuditLog(req, "password_change_failed", "main", "failure", "Incorrect current password supplied during change.");
        return sendVaultError(res, 401, "INVALID_VAULT_PASSWORD", "Current Main Vault password is incorrect.");
      }
      if (await verifySecretVaultPasswordAsync(normalizedNew)) {
        return sendVaultError(res, 400, "PASSWORD_REUSE_BLOCKED", "Main Vault password must be different from the Secret Vault password.");
      }
      if (await verifyViewerPasswordAsync(normalizedNew)) {
        return sendVaultError(res, 400, "PASSWORD_REUSE_BLOCKED", "Main Vault Admin password must differ from the Viewer password.");
      }

      saveVaultAuthData({
        ...hashPasswordScrypt(normalizedNew),
        lastUpdated: new Date().toISOString(),
        userUpdated: true
      });
      for (const [client] of sseClients.entries()) closeVaultSseClient(client, "Password updated. Sign in again.");
      for (const [client] of secretSseClients.entries()) closeSecretSseClient(client, "Main Vault password updated.");
      activeTokens.clear();
      activeSecretTokens.clear();
      vaultStreamTickets.clear();
      secretStreamTickets.clear();
      appendAuditLog(req, "password_changed", "main", "warning", "Main Vault password changed; all sessions revoked.");

      return res.json({ success: true, message: "Main Vault password updated. Please sign in with your new password." });
    } catch {
      return sendVaultError(res, 500, "CHANGE_PASSWORD_ERROR", "Could not update Main Vault password.");
    }
  });

  // -----------------------------------------------------------------------
  // MAIN VAULT SSE STREAM
  // -----------------------------------------------------------------------

  app.post("/api/vault/stream-ticket", requireVaultAuth, (req, res) => {
    const sess = (req as any).vaultSession as { jti: string; role: VaultRole };
    const ticket = issueVaultStreamTicket(sess.jti, Date.now(), sess.role);
    return res.json({ success: true, ticket, expiresIn: Math.round(STREAM_TICKET_TTL_MS / 1000) });
  });

  app.get("/api/vault/events", (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    const now = Date.now();
    let vaultJti = "";
    let sessionExpiresAt = 0;

    if (typeof req.query.ticket === "string" && req.query.ticket.trim()) {
      const payload = verifySignedTokenPayload(req.query.ticket.trim(), "vt");
      if (payload && payload.vJti && now < payload.exp && !isJtiRevoked(payload.vJti, now)) {
        const localMeta = vaultStreamTickets.get(payload.jti);
        const withinGrace = !localMeta?.usedAt || now - localMeta.usedAt <= TICKET_GRACE_WINDOW_MS;
        if (withinGrace) {
          const existingSess = activeTokens.get(payload.vJti);
          if (!existingSess || now < existingSess.expiresAt) {
            vaultJti = payload.vJti;
            sessionExpiresAt = existingSess ? existingSess.expiresAt : now + getMainTimeoutMs();
            if (!existingSess) {
              activeTokens.set(vaultJti, {
                jti: vaultJti,
                scope: "main",
                role: payload.role === "admin" ? "admin" : "viewer",
                createdAt: payload.iat,
                lastActiveAt: now,
                expiresAt: sessionExpiresAt,
                ipMasked: maskIp(getClientIp(req)),
                device: summarizeDevice(req)
              });
            }
            if (!localMeta?.usedAt) {
              vaultStreamTickets.set(payload.jti, {
                vaultJti,
                expiresAt: Math.min(payload.exp, now + TICKET_GRACE_WINDOW_MS),
                usedAt: now
              });
            } else {
              vaultStreamTickets.delete(payload.jti);
            }
          }
        }
      }
    } else {
      const session = verifyVaultSession(req);
      if (session.isAuthorized && session.jti && session.expiresAt) {
        vaultJti = session.jti;
        sessionExpiresAt = session.expiresAt;
      }
    }

    if (!vaultJti || now >= sessionExpiresAt) {
      return sendVaultError(res, 401, "VAULT_AUTH_REQUIRED", "Valid session or stream ticket required.");
    }

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.setHeader("Content-Encoding", "identity");
    res.flushHeaders?.();

    sseClients.set(res, { vaultJti, expiresAt: sessionExpiresAt });
    const lastRev = parseLastEventRevision(req);
    const replayed = replayMissedSseEvents(res, mainSseReplayBuffer, lastRev);
    res.write("retry: 2000\n\n");
    res.write(
      `id: ${vaultRevision}\nevent: connected\ndata: ${JSON.stringify({
        status: "connected",
        revision: vaultRevision,
        replayedCount: replayed >= 0 ? replayed : 0,
        needsFullSync: replayed < 0 || (lastRev > 0 && lastRev < vaultRevision && replayed === 0),
        expiresAt: sessionExpiresAt,
        expiresIn: Math.max(0, Math.round((sessionExpiresAt - now) / 1000)),
        timestamp: now
      })}\n\n`
    );
    flushSseResponse(res);

    const keepAlive = setInterval(() => {
      const currentSess = activeTokens.get(vaultJti);
      const ts = Date.now();
      if (!currentSess || ts >= currentSess.expiresAt + SERVER_SESSION_GRACE_MS || isJtiRevoked(vaultJti, ts)) {
        clearInterval(keepAlive);
        closeVaultSseClient(res, "Session expired.");
        return;
      }
      try {
        res.write(`:keepalive ${ts}\n\n`);
        flushSseResponse(res);
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(res);
      }
    }, 15000);

    req.on("close", () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    });
  });

  // -----------------------------------------------------------------------
  // SHARED CRUD ROUTE FACTORY FOR MAIN & SECRET VAULT (Strictly Isolated)
  // -----------------------------------------------------------------------

  function registerVaultCrudRoutes(options: {
    prefix: string;
    scope: "main" | "secret";
    middlewares: express.RequestHandler[];
    writeMiddlewares: express.RequestHandler[];
    defaultFolder: string;
    loadItems: () => VaultItem[];
    saveItems: (items: VaultItem[], delta?: { type: "upsert"; item: VaultItem } | { type: "delete"; id: string } | { type: "sync" }) => number;
    loadFolders: (existingItems?: VaultItem[]) => VaultFolder[];
    saveFolders: (folders: VaultFolder[]) => number;
    getRevision: () => number;
    resolveSafePath: (storedFileName: string) => string | null;
    isProtectedDefault: boolean;
  }) {
    const {
      prefix,
      scope,
      middlewares,
      writeMiddlewares,
      defaultFolder,
      loadItems,
      saveItems,
      loadFolders,
      saveFolders,
      getRevision,
      resolveSafePath: resolvePath,
      isProtectedDefault
    } = options;

    const label = scope === "secret" ? "Secret Vault" : "Main Vault";
    const auditName = (itemName: string) => (scope === "secret" ? "a Secret Vault item" : `"${itemName}"`);
    const auditFolderName = (folderName: string) => (scope === "secret" ? "a Secret Vault folder" : `"${folderName}"`);

    // GET Items + Folders (supports ?since=<rev> delta check using authoritative cloud revision when connected)
    app.get(`${prefix}/items`, ...middlewares, async (req, res) => {
      try {
        const sinceParam = typeof req.query.since === "string" ? Number(req.query.since) : NaN;
        await syncScopeFromCloudIfNewer(scope, false);

        const cloudActive = isCloudFirestoreActive();
        if (!cloudActive) {
          const diskMeta = loadSyncMetaFromDisk();
          if (scope === "main" && diskMeta.mainRevision > vaultRevision) {
            vaultRevision = diskMeta.mainRevision;
          } else if (scope === "secret" && diskMeta.secretRevision > secretRevision) {
            secretRevision = diskMeta.secretRevision;
          }
        }
        const itemsFileSig = getFileStatSig(scope === "secret" ? SECRET_ITEMS_FILE : ITEMS_FILE);
        const foldersFileSig = getFileStatSig(scope === "secret" ? SECRET_FOLDERS_FILE : FOLDERS_FILE);
        const cacheUnchanged = cloudActive
          ? Boolean(scope === "secret" ? cachedSecretItems && cachedSecretFolders : cachedVaultItems && cachedVaultFolders)
          : scope === "secret"
            ? Boolean(cachedSecretItems && itemsFileSig === cachedSecretItemsSig && cachedSecretFolders && foldersFileSig === cachedSecretFoldersSig)
            : Boolean(cachedVaultItems && itemsFileSig === cachedVaultItemsSig && cachedVaultFolders && foldersFileSig === cachedVaultFoldersSig);

        const rev = getRevision();
        const now = Date.now();
        const expiresAt = scope === "secret"
          ? ((req as any).secretVaultExpiresAt as number | undefined)
          : ((req as any).vaultSession?.expiresAt as number | undefined);
        const expiryMeta = typeof expiresAt === "number"
          ? { serverTime: now, expiresAt, expiresIn: Math.max(0, Math.round((expiresAt - now) / 1000)) }
          : { serverTime: now };
        const { storageMode, durable } = getEffectiveStorageStatus();
        if (Number.isFinite(sinceParam) && sinceParam === rev && cacheUnchanged) {
          return res.json({ success: true, unchanged: true, revision: rev, storageMode, durable, ...expiryMeta });
        }
        const items = cloudActive
          ? ((scope === "secret" ? cachedSecretItems : cachedVaultItems) || loadItems())
          : loadItems();
        const folders = cloudActive
          ? ((scope === "secret" ? cachedSecretFolders : cachedVaultFolders) || loadFolders(items))
          : loadFolders(items);
        const updatedRev = getRevision();
        return res.json({ success: true, unchanged: false, items, folders, revision: updatedRev, storageMode, durable, ...expiryMeta });
      } catch {
        return sendVaultError(res, 500, "LOAD_ERROR", `Could not load ${label} items.`);
      }
    });

    // GET Folders
    app.get(`${prefix}/folders`, ...middlewares, async (_req, res) => {
      try {
        await syncScopeFromCloudIfNewer(scope, false);
        const folders = isCloudFirestoreActive()
          ? ((scope === "secret" ? cachedSecretFolders : cachedVaultFolders) || loadFolders())
          : loadFolders();
        return res.json({ success: true, folders, revision: getRevision() });
      } catch {
        return sendVaultError(res, 500, "LOAD_ERROR", `Could not load ${label} folders.`);
      }
    });

    // POST Create Folder (supports nested parentId)
    app.post(`${prefix}/folders`, ...writeMiddlewares, async (req, res) => {
      return withScopeWriteLock(scope, async () => {
        try {
          await syncScopeFromCloudIfNewer(scope, true);
          const cached = getIdempotentResponse(`${scope}:folder`, req);
          if (cached) return res.status(cached.status).json(cached.body);

        const { name, color, parentId } = parseVaultRequestBody(req);
        if (!name || typeof name !== "string" || !name.trim()) {
          return sendVaultError(res, 400, "NAME_REQUIRED", "Folder name is required.");
        }
        const trimmed = name.trim().slice(0, 80);
        const folders = loadFolders();
        if (folders.some((f) => !f.deletedAt && f.name.toLowerCase() === trimmed.toLowerCase())) {
          return sendVaultError(res, 409, "DUPLICATE_FOLDER", "An active folder with this name already exists.");
        }
        const resolvedParentId =
          typeof parentId === "string" && parentId.trim() && folders.some((f) => !f.deletedAt && f.id === parentId.trim())
            ? parentId.trim()
            : null;

        const now = new Date().toISOString();
        const newFolder: VaultFolder = {
          id: `${scope === "secret" ? "pf_folder" : "folder"}_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
          name: trimmed,
          parentId: resolvedParentId,
          color: typeof color === "string" && /^#[0-9a-fA-F]{3,8}$/.test(color.trim())
            ? color.trim()
            : scope === "secret" ? "#8B5CF6" : "#3B82F6",
          deletedAt: null,
          createdAt: now,
          updatedAt: now
        };
        folders.push(newFolder);
        const revision = await saveFoldersDurable(scope, folders);
        appendAuditLog(req, "folder_created", scope, "success", `Created ${auditFolderName(trimmed)}.`);
        const { storageMode, durable } = getEffectiveStorageStatus();
        const body = { success: true, persisted: durable, durable, storageMode, folder: newFolder, folders, revision };
        storeIdempotentResponse(`${scope}:folder`, req, 200, body);
        return res.json(body);
      } catch {
        appendAuditLog(req, "folder_create_failed", scope, "failure", `Failed to create folder in ${label}.`);
        return sendVaultError(res, 500, "FOLDER_CREATE_ERROR", "Could not create folder.");
      }
      });
    });

    // PATCH Rename / Recolor / Move Folder
    app.patch(`${prefix}/folders/:id`, ...writeMiddlewares, async (req, res) => {
      return withScopeWriteLock(scope, async () => {
        try {
          await syncScopeFromCloudIfNewer(scope, true);
        const { id } = req.params;
        const { name, color, parentId } = parseVaultRequestBody(req);
        const folders = loadFolders();
        const idx = folders.findIndex((f) => f.id === id);
        if (idx === -1) return sendVaultError(res, 404, "NOT_FOUND", "Folder not found.");

        const existing = folders[idx];
        if (existing.deletedAt) {
          return sendVaultError(res, 400, "FOLDER_IN_TRASH", "Restore this folder from Trash before editing it.");
        }
        const nextName = typeof name === "string" && name.trim() ? name.trim().slice(0, 80) : existing.name;
        if (scope === "secret" && existing.name === DEFAULT_SECRET_FOLDER && nextName !== DEFAULT_SECRET_FOLDER) {
          return sendVaultError(res, 400, "PROTECTED_FOLDER", "Default Secret Vault folder cannot be renamed.");
        }
        if (
          nextName.toLowerCase() !== existing.name.toLowerCase() &&
          folders.some((f) => !f.deletedAt && f.id !== id && f.name.toLowerCase() === nextName.toLowerCase())
        ) {
          return sendVaultError(res, 409, "DUPLICATE_FOLDER", "Another active folder already uses that name.");
        }

        let nextParentId: string | null = existing.parentId ?? null;
        if (parentId !== undefined) {
          const candidate = typeof parentId === "string" && parentId.trim() ? parentId.trim() : null;
          if (candidate && !folders.some((f) => !f.deletedAt && f.id === candidate)) {
            return sendVaultError(res, 400, "INVALID_PARENT", "Parent folder not found.");
          }
          if (wouldCreateFolderCycle(folders, id, candidate)) {
            return sendVaultError(res, 400, "CIRCULAR_FOLDER", "A folder cannot be moved inside itself.");
          }
          nextParentId = candidate;
        }

        const updatedFolder: VaultFolder = {
          ...existing,
          name: nextName,
          parentId: nextParentId,
          color: typeof color === "string" && /^#[0-9a-fA-F]{3,8}$/.test(color.trim()) ? color.trim() : existing.color,
          updatedAt: new Date().toISOString()
        };
        folders[idx] = updatedFolder;
        let revision = await saveFoldersDurable(scope, folders);

        let items: VaultItem[] | undefined;
        if (nextName !== existing.name) {
          const allItems = loadItems();
          let anyMoved = false;
          const updatedItems = allItems.map((it) => {
            if (it.folder === existing.name) {
              anyMoved = true;
              return { ...it, folder: nextName, updatedAt: new Date().toISOString() };
            }
            if (it.originalFolder === existing.name) {
              anyMoved = true;
              return { ...it, originalFolder: nextName };
            }
            return it;
          });
          if (anyMoved) {
            revision = await saveItemsDurable(scope, updatedItems, { type: "sync" });
            items = updatedItems;
          }
        }

        const { storageMode, durable } = getEffectiveStorageStatus();
        appendAuditLog(req, "folder_updated", scope, "success", `Updated ${auditFolderName(nextName)}.`);
        return res.json({ success: true, persisted: durable, durable, storageMode, folder: updatedFolder, folders, items, revision });
      } catch {
        appendAuditLog(req, "folder_update_failed", scope, "failure", `Failed to update folder in ${label}.`);
        return sendVaultError(res, 500, "FOLDER_UPDATE_ERROR", "Could not update folder.");
      }
      });
    });

    // DELETE Folder -> Soft-delete folder + subfolders + contained items to Trash preserving structure.
    // Permanent deletion requires ?permanent=true AND explicit confirmPermanent confirmation (admin-only).
    app.delete(`${prefix}/folders/:id`, ...writeMiddlewares, async (req, res) => {
      return withScopeWriteLock(scope, async () => {
        try {
          await syncScopeFromCloudIfNewer(scope, true);
        const { id } = req.params;
        const permanent = req.query.permanent === "true" || req.query.permanent === "1";
        const confirmed = hasExplicitPermanentConfirm(req);
        const folders = loadFolders();
        const idx = folders.findIndex((f) => f.id === id);
        if (idx === -1) return sendVaultError(res, 404, "NOT_FOUND", "Folder not found.");

        const target = folders[idx];
        if (
          target.name === defaultFolder ||
          (scope === "main" && target.name === "00 – Private & Confidential")
        ) {
          return sendVaultError(res, 400, "PROTECTED_FOLDER", "Core system folders cannot be deleted.");
        }

        // Collect target + all descendant folder IDs & names
        const subtreeIds = new Set<string>([target.id]);
        const subtreeNames = new Set<string>([target.name]);
        let added = true;
        while (added) {
          added = false;
          for (const f of folders) {
            if (!subtreeIds.has(f.id) && f.parentId && subtreeIds.has(f.parentId)) {
              subtreeIds.add(f.id);
              subtreeNames.add(f.name);
              added = true;
            }
          }
        }

        if (permanent) {
          if (!confirmed) {
            return sendVaultError(
              res,
              400,
              "CONFIRM_PERMANENT_REQUIRED",
              "Permanent folder deletion requires explicit administrator confirmation."
            );
          }
          const allItems = loadItems();
          const remainingItems: VaultItem[] = [];
          let removedItemsCount = 0;
          for (const it of allItems) {
            const belongs = subtreeNames.has(it.folder || "") || (it.deletedAt && subtreeNames.has(it.originalFolder || ""));
            if (belongs) {
              await removeEncryptedBlobDurable(scope, it.storedFileName);
              removedItemsCount += 1;
            } else {
              remainingItems.push(it);
            }
          }
          const remainingFolders = folders.filter((f) => !subtreeIds.has(f.id));
          let revision = await saveFoldersDurable(scope, remainingFolders);
          if (removedItemsCount > 0) {
            revision = await saveItemsDurable(scope, remainingItems, { type: "sync" });
          }
          appendAuditLog(
            req,
            "folder_deleted_permanent",
            scope,
            "warning",
            `Permanently deleted ${auditFolderName(target.name)} (${subtreeIds.size} folder(s), ${removedItemsCount} item(s)).`
          );
          return res.json({
            success: true,
            permanent: true,
            removedFolders: subtreeIds.size,
            removedItems: removedItemsCount,
            folders: remainingFolders,
            items: remainingItems,
            revision,
            message: "Folder permanently deleted."
          });
        }

        if (target.deletedAt) {
          return sendVaultError(
            res,
            409,
            "ALREADY_IN_TRASH",
            "This folder is already in Trash. Restore it or confirm permanent deletion from the Admin Panel."
          );
        }

        const now = new Date().toISOString();
        const trashedBy = scope === "secret" ? "Secret Vault Owner" : "TechVanta Admin";
        const updatedFolders = folders.map((f) => {
          if (!subtreeIds.has(f.id) || f.deletedAt) return f;
          return {
            ...f,
            deletedAt: now,
            originalParentId: f.originalParentId !== undefined ? f.originalParentId : (f.parentId ?? null),
            trashedBy,
            updatedAt: now
          };
        });
        const allItems = loadItems();
        let trashedItemsCount = 0;
        const updatedItems = allItems.map((it) => {
          if (!it.deletedAt && subtreeNames.has(it.folder || "")) {
            trashedItemsCount += 1;
            return {
              ...it,
              deletedAt: now,
              originalFolder: it.folder || target.name,
              trashedBy,
              updatedAt: now
            };
          }
          return it;
        });

        let revision = await saveFoldersDurable(scope, updatedFolders);
        if (trashedItemsCount > 0) {
          revision = await saveItemsDurable(scope, updatedItems, { type: "sync" });
        }
        appendAuditLog(
          req,
          "folder_trashed",
          scope,
          "success",
          `Moved ${auditFolderName(target.name)} to Trash (${subtreeIds.size} folder(s), ${trashedItemsCount} item(s) preserved).`
        );
        return res.json({
          success: true,
          permanent: false,
          trashedFolders: subtreeIds.size,
          trashedItems: trashedItemsCount,
          folders: updatedFolders,
          items: updatedItems,
          revision,
          message: `Moved "${target.name}" to Trash. You can restore it anytime.`
        });
      } catch {
        return sendVaultError(res, 500, "FOLDER_DELETE_ERROR", "Could not move folder to Trash.");
      }
      });
    });

    // POST Restore Folder (and its parent chain + trashed descendant subfolders + items)
    app.post(`${prefix}/folders/:id/restore`, ...writeMiddlewares, async (req, res) => {
      return withScopeWriteLock(scope, async () => {
        try {
          await syncScopeFromCloudIfNewer(scope, true);
        const { id } = req.params;
        const folders = loadFolders();
        const target = folders.find((f) => f.id === id);
        if (!target) return sendVaultError(res, 404, "NOT_FOUND", "Folder not found.");

        const toRestoreIds = new Set<string>([target.id]);
        // Restore any ancestor parent folder that is still in Trash so hierarchy stays intact
        let parentCursor = target.originalParentId ?? target.parentId ?? null;
        const visited = new Set<string>([target.id]);
        while (parentCursor && !visited.has(parentCursor)) {
          visited.add(parentCursor);
          const parentFolder = folders.find((f) => f.id === parentCursor);
          if (!parentFolder) break;
          if (parentFolder.deletedAt) toRestoreIds.add(parentFolder.id);
          parentCursor = parentFolder.originalParentId ?? parentFolder.parentId ?? null;
        }
        // Restore descendant subfolders that were trashed with this folder
        let added = true;
        while (added) {
          added = false;
          for (const f of folders) {
            if (!toRestoreIds.has(f.id) && f.deletedAt && f.parentId && toRestoreIds.has(f.parentId)) {
              toRestoreIds.add(f.id);
              added = true;
            }
          }
        }

        const now = new Date().toISOString();
        const activeNames = new Set(
          folders.filter((f) => !f.deletedAt && !toRestoreIds.has(f.id)).map((f) => f.name.toLowerCase())
        );
        const renamedMap = new Map<string, string>();
        const restoredNames = new Set<string>();

        const updatedFolders = folders.map((f) => {
          if (!toRestoreIds.has(f.id)) return f;
          let restoredName = f.name;
          if (activeNames.has(restoredName.toLowerCase())) {
            let suffix = 1;
            let candidate = `${f.name} (Restored)`;
            while (activeNames.has(candidate.toLowerCase())) {
              suffix += 1;
              candidate = `${f.name} (Restored ${suffix})`;
            }
            renamedMap.set(f.name, candidate);
            restoredName = candidate;
          }
          activeNames.add(restoredName.toLowerCase());
          restoredNames.add(f.name);
          const rawParent = f.originalParentId !== undefined ? f.originalParentId : (f.parentId ?? null);
          const validParent = rawParent && folders.some((cand) => cand.id === rawParent && (!cand.deletedAt || toRestoreIds.has(cand.id)))
            ? rawParent
            : null;
          return {
            ...f,
            name: restoredName,
            parentId: validParent,
            deletedAt: null,
            originalParentId: undefined,
            trashedBy: undefined,
            updatedAt: now
          };
        });

        const allItems = loadItems();
        let restoredItemsCount = 0;
        const updatedItems = allItems.map((it) => {
          const orig = it.originalFolder || it.folder || "";
          if (it.deletedAt && restoredNames.has(orig)) {
            restoredItemsCount += 1;
            const destFolder = renamedMap.get(orig) || orig;
            return {
              ...it,
              folder: destFolder,
              deletedAt: null,
              originalFolder: undefined,
              trashedBy: undefined,
              updatedAt: now
            };
          }
          return it;
        });

        let revision = await saveFoldersDurable(scope, updatedFolders);
        if (restoredItemsCount > 0) {
          revision = await saveItemsDurable(scope, updatedItems, { type: "sync" });
        }
        appendAuditLog(
          req,
          "folder_restored",
          scope,
          "success",
          `Restored ${auditFolderName(target.name)} (${toRestoreIds.size} folder(s), ${restoredItemsCount} item(s)).`
        );
        return res.json({
          success: true,
          restoredFolders: toRestoreIds.size,
          restoredItems: restoredItemsCount,
          folders: updatedFolders,
          items: updatedItems,
          revision,
          message: `Restored "${target.name}" and its structure.`
        });
      } catch {
        return sendVaultError(res, 500, "FOLDER_RESTORE_ERROR", "Could not restore folder.");
      }
      });
    });

    // GET Download Folder as ZIP archive
    app.get(`${prefix}/folders/:id/download`, ...middlewares, async (req, res) => {
      try {
        if (scope === "main" && (req as any).vaultSession?.role !== "admin" && !loadPermissions().allowViewerDownloads) {
          return sendVaultError(res, 403, "DOWNLOAD_DISABLED", "Downloads are disabled for read-only viewers.");
        }
        const { id } = req.params;
        const folders = loadFolders();
        const rootFolder = folders.find((f) => f.id === id);
        if (!rootFolder) return sendVaultError(res, 404, "NOT_FOUND", "Folder not found.");

        const folderPathMap = collectDescendantFolderNames(folders, rootFolder);
        const items = loadItems().filter((it) => !it.deletedAt && it.folder && folderPathMap.has(it.folder));
        const zipEntries: Array<{ name: string; data: Buffer; modifiedAt?: Date }> = [];
        let totalSize = 0;

        for (const item of items) {
          const folderPrefix = folderPathMap.get(item.folder || "") || rootFolder.name;
          let buf: Buffer | null = null;
          let entryFileName = item.originalFileName || item.name;
          if (item.fileType === "text" && typeof item.content === "string") {
            buf = Buffer.from(item.content, "utf-8");
            if (!/\.[a-z0-9]{1,8}$/i.test(entryFileName)) entryFileName = `${entryFileName}.txt`;
          } else if (item.storedFileName) {
            const fp = resolvePath(item.storedFileName);
            const blob = await readEncryptedBlobDurable(scope, fp, item.storedFileName);
            if (blob) {
              buf = blob.data;
            }
          }
          if (buf) {
            totalSize += buf.length;
            if (totalSize > 100 * 1024 * 1024) {
              return sendVaultError(res, 413, "ARCHIVE_TOO_LARGE", "Folder archive exceeds the 100 MB ZIP limit.");
            }
            zipEntries.push({
              name: `${folderPrefix}/${entryFileName}`,
              data: buf,
              modifiedAt: new Date(item.updatedAt || item.createdAt || Date.now())
            });
          }
        }

        if (zipEntries.length === 0) {
          return sendVaultError(res, 400, "FOLDER_EMPTY", "This folder contains no downloadable files.");
        }

        const archive = buildZipArchive(zipEntries);
        const safeZipName = `${rootFolder.name.replace(/["\r\n\\/]+/g, "_")}.zip`;
        res.setHeader("Content-Type", "application/zip");
        res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(safeZipName)}"`);
        res.setHeader("X-Content-Type-Options", "nosniff");
        appendAuditLog(req, "folder_downloaded", scope, "success", `Exported ${auditFolderName(rootFolder.name)} (${zipEntries.length} items) as ZIP.`);
        return res.send(archive);
      } catch {
        return sendVaultError(res, 500, "ZIP_ERROR", "Could not generate folder ZIP archive.");
      }
    });

    // POST Create / Update Text Document (with optimistic conflict protection)
    app.post(`${prefix}/document`, ...writeMiddlewares, async (req, res) => {
      return withScopeWriteLock(scope, async () => {
        try {
          await syncScopeFromCloudIfNewer(scope, true);
        const cached = getIdempotentResponse(`${scope}:doc`, req);
        if (cached) return res.status(cached.status).json(cached.body);

        const { id, name, description, category, folder, isProtected, content, links, expectedUpdatedAt, forceOverwrite } =
          parseVaultRequestBody(req);

        if (!name || typeof name !== "string" || !name.trim()) {
          return sendVaultError(res, 400, "NAME_REQUIRED", "Document title is required.");
        }

        const validatedLinks: VaultLink[] = [];
        if (Array.isArray(links)) {
          for (const link of links) {
            if (link && typeof link.url === "string" && link.url.trim()) {
              const check = await validateUrl(link.url);
              if (check.valid) {
                validatedLinks.push({
                  title: typeof link.title === "string" && link.title.trim() ? link.title.trim() : link.url.trim(),
                  url: link.url.trim(),
                  status: "valid"
                });
              }
            }
          }
        }

        // Load items AFTER async URL checks to prevent concurrent document save overwrites
        const items = loadItems();
        const now = new Date().toISOString();

        const safeContent = typeof content === "string" ? content : "";
        const contentBuf = Buffer.from(safeContent, "utf-8");
        const checksum = sha256Hex(contentBuf);
        const textBytes = contentBuf.length;

        if (id && typeof id === "string") {
          const index = items.findIndex((i) => i.id === id);
          if (index !== -1) {
            const existing = items[index];
            if (
              typeof expectedUpdatedAt === "string" &&
              expectedUpdatedAt.trim() &&
              !forceOverwrite &&
              existing.updatedAt &&
              existing.updatedAt > expectedUpdatedAt.trim()
            ) {
              return sendVaultError(res, 409, "SYNC_CONFLICT", "A newer version was saved from another device.", {
                serverItem: existing
              });
            }

            const targetFolder =
              scope === "secret"
                ? normalizeSecretSubFolder(typeof folder === "string" ? folder : existing.folder)
                : typeof folder === "string" && folder.trim() ? folder.trim() : existing.folder || defaultFolder;

            const updated: VaultItem = {
              ...existing,
              name: name.trim(),
              description: typeof description === "string" ? description.trim() : existing.description,
              category: scope === "secret"
                ? "Secret Vault"
                : typeof category === "string" && category.trim() ? category.trim() : existing.category || "General",
              folder: targetFolder,
              isProtected: scope === "secret" ? true : typeof isProtected === "boolean" ? isProtected : existing.isProtected,
              content: safeContent,
              links: validatedLinks,
              sizeBytes: textBytes,
              checksum,
              encrypted: true,
              revision: (existing.revision || 1) + 1,
              updatedAt: now
            };
            items[index] = updated;
            if (existing.storedFileName) {
              const safePath = resolvePath(existing.storedFileName);
              if (safePath) {
                try { await writeEncryptedBlobDurable(scope, safePath, existing.storedFileName, contentBuf); } catch { /* JSON remains authoritative */ }
              }
            }
            const revision = await saveItemsDurable(scope, items, { type: "upsert", item: updated });
            const { storageMode, durable } = getEffectiveStorageStatus();
            appendAuditLog(req, "doc_updated", scope, "success", `Updated ${auditName(updated.name)}.`);
            const body = { success: true, persisted: durable, durable, storageMode, item: updated, revision, message: durable ? (storageMode.startsWith("firebase_") ? "Document saved to Firebase Cloud." : "Document updated.") : "Saved to temporary (/tmp) storage only." };
            storeIdempotentResponse(`${scope}:doc`, req, 200, body);
            return res.json(body);
          }
        }

        const targetFolder =
          scope === "secret"
            ? normalizeSecretSubFolder(typeof folder === "string" ? folder : undefined)
            : typeof folder === "string" && folder.trim() ? folder.trim() : defaultFolder;

        const newDoc: VaultItem = {
          id: `${scope === "secret" ? "private_doc" : "vault_text"}_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`,
          name: name.trim(),
          description: typeof description === "string" ? description.trim() : "",
          category: scope === "secret"
            ? "Secret Vault"
            : typeof category === "string" && category.trim() ? category.trim() : "General",
          folder: targetFolder,
          isProtected: isProtectedDefault || Boolean(isProtected),
          fileType: "text",
          content: safeContent,
          links: validatedLinks,
          sizeBytes: textBytes,
          checksum,
          encrypted: true,
          revision: 1,
          deletedAt: null,
          createdAt: now,
          updatedAt: now,
          createdBy: scope === "secret" ? "Secret Vault Owner" : "TechVanta Admin"
        };

        items.unshift(newDoc);
        const revision = await saveItemsDurable(scope, items, { type: "upsert", item: newDoc });
        const { storageMode, durable } = getEffectiveStorageStatus();
        appendAuditLog(req, "doc_created", scope, "success", `Created ${auditName(newDoc.name)}.`);
        const body = { success: true, persisted: durable, durable, storageMode, item: newDoc, revision, message: durable ? (storageMode.startsWith("firebase_") ? "Document saved to Firebase Cloud." : "Document created.") : "Saved to temporary (/tmp) storage only." };
        storeIdempotentResponse(`${scope}:doc`, req, 200, body);
        return res.json(body);
      } catch {
        appendAuditLog(req, "doc_save_failed", scope, "failure", `Failed to save document in ${label}.`);
        return sendVaultError(res, 500, "DOC_SAVE_ERROR", "Could not save document. Your draft is safe — please retry.");
      }
      });
    });

    // PATCH Rename / Move / Update Item Metadata
    app.patch(`${prefix}/items/:id`, ...writeMiddlewares, async (req, res) => {
      return withScopeWriteLock(scope, async () => {
        try {
          await syncScopeFromCloudIfNewer(scope, true);
          const { id } = req.params;
          const cached = getIdempotentResponse(`${scope}:patch:${id}`, req);
          if (cached) return res.status(cached.status).json(cached.body);

          const { name, folder, description, isProtected, expectedUpdatedAt, forceOverwrite } = parseVaultRequestBody(req);
          const items = loadItems();
          const index = items.findIndex((i) => i.id === id);
          if (index === -1) return sendVaultError(res, 404, "NOT_FOUND", "Item not found.");

          const existing = items[index];
          if (
            typeof expectedUpdatedAt === "string" &&
            expectedUpdatedAt.trim() &&
            !forceOverwrite &&
            existing.updatedAt &&
            existing.updatedAt > expectedUpdatedAt.trim()
          ) {
            return sendVaultError(res, 409, "SYNC_CONFLICT", "This item was updated from another device. Refreshing latest version.", {
              serverItem: existing
            });
          }

          const nextFolder =
            scope === "secret"
              ? typeof folder === "string" && folder.trim() ? normalizeSecretSubFolder(folder) : normalizeSecretSubFolder(existing.folder)
              : typeof folder === "string" && folder.trim() ? folder.trim() : existing.folder;

          const updated: VaultItem = {
            ...existing,
            name: typeof name === "string" && name.trim() ? name.trim() : existing.name,
            description: typeof description === "string" ? description.trim() : existing.description,
            folder: nextFolder,
            isProtected: scope === "secret" ? true : typeof isProtected === "boolean" ? isProtected : existing.isProtected,
            revision: (existing.revision || 1) + 1,
            updatedAt: new Date().toISOString()
          };
          items[index] = updated;
          const revision = await saveItemsDurable(scope, items, { type: "upsert", item: updated });
          const { storageMode, durable } = getEffectiveStorageStatus();
          appendAuditLog(req, "item_updated", scope, "success", `Updated metadata for ${auditName(updated.name)}.`);
          const responseBody = { success: true, persisted: durable, durable, storageMode, item: updated, revision, message: "Item updated." };
          storeIdempotentResponse(`${scope}:patch:${id}`, req, 200, responseBody);
          return res.json(responseBody);
        } catch {
          appendAuditLog(req, "item_update_failed", scope, "failure", `Failed to update item metadata in ${label}.`);
          return sendVaultError(res, 500, "ITEM_UPDATE_ERROR", "Could not update item.");
        }
      });
    });

    // Shared commit helper for direct and chunked uploads (atomic, replace-safe, verified)
    const commitUploadedBuffer = async (params: {
      req: express.Request;
      fileBuffer: Buffer;
      fileName: string;
      name?: unknown;
      description?: unknown;
      category?: unknown;
      folder?: unknown;
      isProtected?: unknown;
      mimeType?: unknown;
      duplicateMode?: unknown;
      expectedChecksum?: unknown;
    }): Promise<{ status: number; body: Record<string, unknown>; isError?: boolean }> => {
      const {
        req,
        fileBuffer,
        fileName,
        name,
        description,
        category,
        folder,
        isProtected,
        mimeType,
        duplicateMode,
        expectedChecksum
      } = params;

      const safeOriginalRaw = path.basename(fileName.trim()).replace(/[\x00-\x1f]/g, "");
      if (!safeOriginalRaw) {
        return {
          status: 400,
          isError: true,
          body: { success: false, ok: false, code: "INVALID_FILENAME", error: "Invalid file name.", message: "Invalid file name.", retryable: false }
        };
      }

      const rawExt = path.extname(safeOriginalRaw).toLowerCase().replace(".", "");
      if (BLOCKED_DANGEROUS_EXTENSIONS.has(rawExt)) {
        const msg = `Files with .${rawExt} extension are blocked for security. Compress inside a .zip archive instead.`;
        appendAuditLog(req, "upload_blocked", scope, "warning", `Blocked upload extension .${rawExt} for ${auditName(safeOriginalRaw)}.`);
        return {
          status: 400,
          isError: true,
          body: { success: false, ok: false, code: "FILE_TYPE_BLOCKED", error: msg, message: msg, retryable: false }
        };
      }
      const scanResult = scanUploadBuffer(safeOriginalRaw, fileBuffer);
      if (!scanResult.safe) {
        const msg = scanResult.reason || "Upload blocked by security scanner.";
        appendAuditLog(req, "upload_blocked", scope, "warning", `Security scan rejected ${auditName(safeOriginalRaw)} (${scanResult.code || "BLOCKED"}).`);
        return {
          status: 400,
          isError: true,
          body: { success: false, ok: false, code: scanResult.code || "UPLOAD_BLOCKED", error: msg, message: msg, retryable: false }
        };
      }
      const ext = /^[a-z0-9]{1,10}$/.test(rawExt) ? rawExt : "bin";

      const maxBytes = getMaxUploadBytes();
      if (fileBuffer.length > maxBytes) {
        const msg = `File exceeds the ${loadSettings().maxUploadMb} MB upload limit.`;
        return {
          status: 413,
          isError: true,
          body: { success: false, ok: false, code: "FILE_TOO_LARGE", error: msg, message: msg, retryable: false }
        };
      }

      const actualChecksum = sha256Hex(fileBuffer);
      if (typeof expectedChecksum === "string" && expectedChecksum.trim() && expectedChecksum.trim().toLowerCase() !== actualChecksum.toLowerCase()) {
        const msg = "Upload integrity check failed (checksum mismatch). Please retry the upload.";
        appendAuditLog(req, "upload_failed", scope, "failure", `Checksum mismatch for ${auditName(safeOriginalRaw)}.`);
        return {
          status: 400,
          isError: true,
          body: { success: false, ok: false, code: "CHECKSUM_MISMATCH", error: msg, message: msg, retryable: true }
        };
      }

      const targetFolder =
        scope === "secret"
          ? normalizeSecretSubFolder(typeof folder === "string" ? folder : undefined)
          : typeof folder === "string" && folder.trim() ? folder.trim() : defaultFolder;

      const items = loadItems();
      const resolvedDupMode: "rename" | "replace" | "skip" =
        duplicateMode === "replace" || duplicateMode === "skip" || duplicateMode === "rename"
          ? duplicateMode
          : loadSettings().defaultDuplicateMode;

      const existingMatchIdx = items.findIndex(
        (it) =>
          !it.deletedAt &&
          (it.folder || "") === targetFolder &&
          (it.originalFileName || it.name).toLowerCase() === safeOriginalRaw.toLowerCase()
      );

      if (existingMatchIdx !== -1 && resolvedDupMode === "skip") {
        const existing = items[existingMatchIdx];
        return {
          status: 200,
          body: {
            success: true,
            skipped: true,
            item: existing,
            revision: getRevision(),
            message: `Skipped duplicate file "${safeOriginalRaw}".`
          }
        };
      }

      let finalOriginalName = safeOriginalRaw;
      if (existingMatchIdx !== -1 && resolvedDupMode === "rename") {
        finalOriginalName = resolveDuplicateFileName(safeOriginalRaw, targetFolder, items);
      }

      const storedFileName = `${scope === "secret" ? "private" : "vault"}_${Date.now()}_${crypto.randomBytes(6).toString("hex")}.${ext}`;
      const filePath = resolvePath(storedFileName);
      if (!filePath) {
        return {
          status: 400,
          isError: true,
          body: { success: false, ok: false, code: "INVALID_PATH", error: "Invalid storage path.", message: "Invalid storage path.", retryable: false }
        };
      }

      const { checksum } = await writeEncryptedBlobDurable(scope, filePath, storedFileName, fileBuffer);
      const detectedType = detectFileType(ext, typeof mimeType === "string" ? mimeType : undefined);
      const inlineTextContent =
        detectedType === "text" && fileBuffer.length <= MAX_INLINE_TEXT_BYTES
          ? fileBuffer.toString("utf-8")
          : undefined;
      const now = new Date().toISOString();

      try {
        if (existingMatchIdx !== -1 && resolvedDupMode === "replace") {
          const prev = items[existingMatchIdx];
          const oldStoredFileName = prev.storedFileName;
          const replaced: VaultItem = {
            ...prev,
            name: typeof name === "string" && name.trim() ? name.trim() : finalOriginalName,
            description: typeof description === "string" && description.trim() ? description.trim() : prev.description,
            fileType: detectedType,
            originalFileName: finalOriginalName,
            storedFileName,
            mimeType: typeof mimeType === "string" && mimeType.trim() ? mimeType.trim() : "application/octet-stream",
            ...(inlineTextContent !== undefined ? { content: inlineTextContent } : { content: undefined }),
            sizeBytes: fileBuffer.length,
            checksum,
            encrypted: true,
            revision: (prev.revision || 1) + 1,
            updatedAt: now
          };
          items[existingMatchIdx] = replaced;
          const revision = await saveItemsDurable(scope, items, { type: "upsert", item: replaced });
          // Only remove old blob AFTER metadata save succeeds so replacement can never lose data
          if (oldStoredFileName && oldStoredFileName !== storedFileName) {
            await removeEncryptedBlobDurable(scope, oldStoredFileName);
          }
          const { storageMode, durable } = getEffectiveStorageStatus();
          appendAuditLog(req, "file_replaced", scope, "success", `Replaced ${auditName(replaced.name)} (AES-256 encrypted).`);
          const respBody = { success: true, persisted: durable, durable, storageMode, replaced: true, item: replaced, revision, message: durable ? (storageMode.startsWith("firebase_") ? "File replaced and saved to Firebase Cloud." : "File replaced and encrypted.") : "Saved to temporary (/tmp) storage only." };
          storeIdempotentResponse(`${scope}:upload`, req, 200, respBody);
          return { status: 200, body: respBody };
        }

        const newItem: VaultItem = {
          id: `${scope === "secret" ? "private_file" : "vault_file"}_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`,
          name: typeof name === "string" && name.trim()
            ? (existingMatchIdx !== -1 && resolvedDupMode === "rename" ? finalOriginalName : name.trim())
            : finalOriginalName,
          description: typeof description === "string" ? description.trim() : "",
          category: scope === "secret"
            ? "Secret Vault"
            : typeof category === "string" && category.trim() ? category.trim() : "General",
          folder: targetFolder,
          isProtected: isProtectedDefault || Boolean(isProtected),
          fileType: detectedType,
          originalFileName: finalOriginalName,
          storedFileName,
          mimeType: typeof mimeType === "string" && mimeType.trim() ? mimeType.trim() : "application/octet-stream",
          ...(inlineTextContent !== undefined ? { content: inlineTextContent } : {}),
          sizeBytes: fileBuffer.length,
          checksum,
          encrypted: true,
          revision: 1,
          deletedAt: null,
          createdAt: now,
          updatedAt: now,
          createdBy: scope === "secret" ? "Secret Vault Owner" : "TechVanta Admin"
        };

        items.unshift(newItem);
        const revision = await saveItemsDurable(scope, items, { type: "upsert", item: newItem });
        const { storageMode, durable } = getEffectiveStorageStatus();
        appendAuditLog(req, "file_uploaded", scope, "success", `Uploaded ${auditName(newItem.name)} (encrypted at rest).`);
        const respBody = { success: true, persisted: durable, durable, storageMode, item: newItem, revision, message: durable ? (storageMode.startsWith("firebase_") ? "File encrypted and saved to Firebase Cloud." : "File encrypted and uploaded.") : "Saved to temporary (/tmp) storage only." };
        storeIdempotentResponse(`${scope}:upload`, req, 200, respBody);
        return { status: 200, body: respBody };
      } catch (saveErr) {
        // Roll back newly written blob if metadata save failed so no orphaned file is left behind
        await removeEncryptedBlobDurable(scope, storedFileName);
        throw saveErr;
      }
    };

    // POST Upload File (AES-256-GCM encrypted at rest, SHA-256 checksum, validation, duplicate handling)
    app.post(`${prefix}/upload`, ...writeMiddlewares, async (req, res) => {
      try {
        const cached = getIdempotentResponse(`${scope}:upload`, req);
        if (cached) return res.status(cached.status).json(cached.body);

        const body = parseVaultRequestBody(req);
        const { name, fileName, description, category, folder, isProtected, mimeType, base64Data, duplicateMode, expectedChecksum } = body;

        if (!fileName || typeof fileName !== "string" || !base64Data || typeof base64Data !== "string") {
          return sendVaultError(res, 400, "INVALID_UPLOAD", "File name and content are required.");
        }

        const cleanBase64 = base64Data.includes(",") ? base64Data.split(",")[1] : base64Data;
        const fileBuffer = Buffer.from(cleanBase64, "base64");
        const result = await withScopeWriteLock(scope, async () => {
          await syncScopeFromCloudIfNewer(scope, true);
          return commitUploadedBuffer({
            req,
            fileBuffer,
            fileName,
            name,
            description,
            category,
            folder,
            isProtected,
            mimeType,
            duplicateMode,
            expectedChecksum
          });
        });
        return res.status(result.status).json(result.body);
      } catch {
        appendAuditLog(req, "upload_failed", scope, "failure", `File upload failed in ${label}.`);
        return sendVaultError(res, 500, "UPLOAD_ERROR", "Could not upload file. Please retry.");
      }
    });

    // POST Chunked Upload Init (for large files avoiding base64 body limits)
    app.post(`${prefix}/upload/init`, ...writeMiddlewares, (req, res) => {
      try {
        const cached = getIdempotentResponse(`${scope}:upload`, req);
        if (cached) return res.status(cached.status).json({ ...cached.body, alreadyCompleted: true });

        const body = parseVaultRequestBody(req);
        const { fileName, totalSize, totalChunks, mimeType, folder, name, description, category, isProtected, duplicateMode, expectedChecksum } = body;
        if (!fileName || typeof fileName !== "string") {
          return sendVaultError(res, 400, "INVALID_UPLOAD", "File name is required.");
        }
        const safeOriginalRaw = path.basename(fileName.trim()).replace(/[\x00-\x1f]/g, "");
        if (!safeOriginalRaw) return sendVaultError(res, 400, "INVALID_FILENAME", "Invalid file name.");
        const rawExt = path.extname(safeOriginalRaw).toLowerCase().replace(".", "");
        if (BLOCKED_DANGEROUS_EXTENSIONS.has(rawExt)) {
          return sendVaultError(res, 400, "FILE_TYPE_BLOCKED", `Files with .${rawExt} extension are blocked for security. Compress inside a .zip archive instead.`);
        }
        const sizeNum = Number(totalSize);
        const chunksNum = Number(totalChunks);
        const maxBytes = getMaxUploadBytes();
        if (!Number.isFinite(sizeNum) || sizeNum < 0 || sizeNum > maxBytes) {
          return sendVaultError(res, 413, "FILE_TOO_LARGE", `File exceeds the ${loadSettings().maxUploadMb} MB upload limit.`);
        }
        if (!Number.isInteger(chunksNum) || chunksNum < 1 || chunksNum > 200) {
          return sendVaultError(res, 400, "INVALID_CHUNK_COUNT", "Invalid chunk count.");
        }

        const uploadId = `${scope}_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
        const chunkDir = getSafeChunkUploadDir(uploadId);
        if (!chunkDir) return sendVaultError(res, 500, "UPLOAD_INIT_ERROR", "Could not initialize upload workspace.");
        fs.mkdirSync(chunkDir, { recursive: true });
        writeFileAtomicFsync(
          path.join(chunkDir, "meta.json"),
          JSON.stringify({
            scope,
            fileName: safeOriginalRaw,
            totalSize: sizeNum,
            totalChunks: chunksNum,
            mimeType: typeof mimeType === "string" ? mimeType : "application/octet-stream",
            folder: typeof folder === "string" ? folder : undefined,
            name: typeof name === "string" ? name : undefined,
            description: typeof description === "string" ? description : undefined,
            category: typeof category === "string" ? category : undefined,
            isProtected: Boolean(isProtected),
            duplicateMode: duplicateMode === "replace" || duplicateMode === "skip" || duplicateMode === "rename" ? duplicateMode : undefined,
            expectedChecksum: typeof expectedChecksum === "string" ? expectedChecksum.trim() : undefined,
            clientRequestId: getNormalizedClientRequestId(req) || undefined,
            createdAt: Date.now()
          })
        );
        return res.json({ success: true, uploadId });
      } catch {
        appendAuditLog(req, "upload_failed", scope, "failure", `Chunked upload init failed in ${label}.`);
        return sendVaultError(res, 500, "UPLOAD_INIT_ERROR", "Could not start chunked upload.");
      }
    });

    // POST Chunked Upload Chunk
    app.post(`${prefix}/upload/chunk`, ...writeMiddlewares, (req, res) => {
      try {
        const body = parseVaultRequestBody(req);
        const { uploadId, chunkIndex, base64Data } = body;
        const chunkDir = getSafeChunkUploadDir(typeof uploadId === "string" ? uploadId : "");
        if (!chunkDir || !fs.existsSync(chunkDir)) {
          return sendVaultError(res, 404, "UPLOAD_NOT_FOUND", "Upload session expired or not found.");
        }
        const metaPath = path.join(chunkDir, "meta.json");
        if (!fs.existsSync(metaPath)) {
          return sendVaultError(res, 404, "UPLOAD_NOT_FOUND", "Upload session metadata missing.");
        }
        const meta = JSON.parse(fs.readFileSync(metaPath, "utf-8")) as { scope: string; totalChunks: number };
        if (meta.scope !== scope) {
          return sendVaultError(res, 403, "UPLOAD_SCOPE_MISMATCH", "Upload session belongs to a different Vault.");
        }
        const idx = Number(chunkIndex);
        if (!Number.isInteger(idx) || idx < 0 || idx >= meta.totalChunks) {
          return sendVaultError(res, 400, "INVALID_CHUNK_INDEX", "Invalid chunk index.");
        }
        if (typeof base64Data !== "string" || !base64Data.length) {
          return sendVaultError(res, 400, "EMPTY_CHUNK", "Chunk data is empty.");
        }
        const buf = Buffer.from(base64Data, "base64");
        if (buf.length > UPLOAD_CHUNK_MAX_BYTES) {
          return sendVaultError(res, 413, "CHUNK_TOO_LARGE", "Chunk exceeds the maximum allowed size.");
        }
        writeFileAtomicFsync(path.join(chunkDir, `${idx}.part`), buf);
        return res.json({ success: true, uploadId, chunkIndex: idx, receivedBytes: buf.length });
      } catch {
        appendAuditLog(req, "upload_failed", scope, "failure", `Chunk write failed in ${label}.`);
        return sendVaultError(res, 500, "CHUNK_WRITE_ERROR", "Could not save upload chunk.");
      }
    });

    // POST Chunked Upload Complete
    app.post(`${prefix}/upload/complete`, ...writeMiddlewares, async (req, res) => {
      const body = parseVaultRequestBody(req);
      const uploadId = typeof body?.uploadId === "string" ? body.uploadId : "";
      const chunkDir = getSafeChunkUploadDir(uploadId);
      try {
        const cached = getIdempotentResponse(`${scope}:upload`, req);
        if (cached) {
          if (uploadId) cleanupChunkUploadDir(uploadId);
          return res.status(cached.status).json(cached.body);
        }
        if (!chunkDir || !fs.existsSync(chunkDir)) {
          return sendVaultError(res, 404, "UPLOAD_NOT_FOUND", "Upload session expired or not found.");
        }
        const metaPath = path.join(chunkDir, "meta.json");
        if (!fs.existsSync(metaPath)) {
          cleanupChunkUploadDir(uploadId);
          return sendVaultError(res, 404, "UPLOAD_NOT_FOUND", "Upload session metadata missing.");
        }
        const meta = JSON.parse(fs.readFileSync(metaPath, "utf-8")) as {
          scope: string;
          fileName: string;
          totalSize: number;
          totalChunks: number;
          mimeType?: string;
          folder?: string;
          name?: string;
          description?: string;
          category?: string;
          isProtected?: boolean;
          duplicateMode?: string;
          expectedChecksum?: string;
        };
        if (meta.scope !== scope) {
          return sendVaultError(res, 403, "UPLOAD_SCOPE_MISMATCH", "Upload session belongs to a different Vault.");
        }

        const parts: Buffer[] = [];
        let totalReceived = 0;
        const maxBytes = getMaxUploadBytes();
        for (let i = 0; i < meta.totalChunks; i++) {
          const partPath = path.join(chunkDir, `${i}.part`);
          if (!fs.existsSync(partPath)) {
            return sendVaultError(res, 400, "MISSING_CHUNK", `Upload is missing chunk ${i + 1} of ${meta.totalChunks}. Please retry.`);
          }
          const partBuf = fs.readFileSync(partPath);
          totalReceived += partBuf.length;
          if (totalReceived > maxBytes) {
            cleanupChunkUploadDir(uploadId);
            return sendVaultError(res, 413, "FILE_TOO_LARGE", `File exceeds the ${loadSettings().maxUploadMb} MB upload limit.`);
          }
          parts.push(partBuf);
        }

        const fullBuffer = Buffer.concat(parts);
        if (meta.totalSize > 0 && fullBuffer.length !== meta.totalSize) {
          cleanupChunkUploadDir(uploadId);
          appendAuditLog(req, "upload_failed", scope, "failure", `Incomplete chunked upload size mismatch in ${label}.`);
          return sendVaultError(res, 400, "SIZE_MISMATCH", "Uploaded file size did not match expected size. Please retry.");
        }

        const result = await withScopeWriteLock(scope, async () => {
          await syncScopeFromCloudIfNewer(scope, true);
          return commitUploadedBuffer({
            req,
            fileBuffer: fullBuffer,
            fileName: meta.fileName,
            name: meta.name,
            description: meta.description,
            category: meta.category,
            folder: meta.folder,
            isProtected: meta.isProtected,
            mimeType: meta.mimeType,
            duplicateMode: meta.duplicateMode,
            expectedChecksum: body?.expectedChecksum || meta.expectedChecksum
          });
        });
        cleanupChunkUploadDir(uploadId);
        return res.status(result.status).json(result.body);
      } catch {
        if (uploadId) cleanupChunkUploadDir(uploadId);
        appendAuditLog(req, "upload_failed", scope, "failure", `Chunked upload finalize failed in ${label}.`);
        return sendVaultError(res, 500, "UPLOAD_COMPLETE_ERROR", "Could not finalize uploaded file. Please retry.");
      }
    });

    // DELETE Chunked Upload Cancel
    app.delete(`${prefix}/upload/:uploadId`, ...writeMiddlewares, (req, res) => {
      cleanupChunkUploadDir(req.params.uploadId);
      return res.json({ success: true });
    });

    // POST Short-Lived Signed Download Ticket
    app.post(`${prefix}/download-ticket/:id`, ...middlewares, (req, res) => {
      const role: VaultRole = (req as any).vaultSession?.role === "admin" ? "admin" : "viewer";
      if (scope === "main" && role !== "admin" && !loadPermissions().allowViewerDownloads) {
        return sendVaultError(res, 403, "DOWNLOAD_DISABLED", "Downloads are disabled for read-only viewers.");
      }
      const { id } = req.params;
      const items = loadItems();
      if (!items.some((i) => i.id === id)) return sendVaultError(res, 404, "NOT_FOUND", "File not found.");
      const vaultJti = (req as any).vaultSession.jti as string;
      const secretJti = (req as any).secretVaultJti as string | undefined;
      const ticket = issueDownloadTicket(scope, id, vaultJti, secretJti, role);
      return res.json({
        success: true,
        ticket,
        expiresIn: Math.round(DOWNLOAD_TICKET_TTL_MS / 1000),
        url: `${prefix}/download/${encodeURIComponent(id)}?ticket=${encodeURIComponent(ticket)}`
      });
    });

    // GET Download Item (Accepts either Bearer Auth OR short-lived single-item ticket)
    app.get(`${prefix}/download/:id`, async (req, res) => {
      try {
        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
        res.setHeader("X-Content-Type-Options", "nosniff");
        const { id } = req.params;
        const ticketParam = typeof req.query.ticket === "string" ? req.query.ticket.trim() : "";
        let authorized = false;

        if (ticketParam) {
          const payload = verifySignedTokenPayload(ticketParam, scope === "secret" ? "pd" : "vd");
          const now = Date.now();
          if (
            payload &&
            payload.itemId === id &&
            now < payload.exp &&
            payload.vJti &&
            !isJtiRevoked(payload.vJti, now) &&
            (scope !== "secret" || (payload.pJti && !isJtiRevoked(payload.pJti, now)))
          ) {
            const ticketRole: VaultRole = payload.role === "admin" ? "admin" : activeTokens.get(payload.vJti)?.role === "admin" ? "admin" : "viewer";
            if (scope === "secret" && ticketRole !== "admin") {
              return sendVaultError(res, 403, "ADMIN_REQUIRED", "Administrator privileges are required.");
            }
            if (scope === "main" && ticketRole !== "admin" && !loadPermissions().allowViewerDownloads) {
              return sendVaultError(res, 403, "DOWNLOAD_DISABLED", "Downloads are disabled for read-only viewers.");
            }
            authorized = true;
          }
        } else {
          const vSess = verifyVaultSession(req);
          if (vSess.isAuthorized && vSess.jti) {
            if (scope === "secret") {
              if (vSess.role !== "admin") {
                return sendVaultError(res, 403, "ADMIN_REQUIRED", "Administrator privileges are required.");
              }
              const sTok = extractSecretTokenHeader(req);
              const sVer = verifySecretTokenString(sTok, vSess.jti, Date.now(), req);
              authorized = Boolean(sVer.valid);
            } else {
              if (vSess.role !== "admin" && !loadPermissions().allowViewerDownloads) {
                return sendVaultError(res, 403, "DOWNLOAD_DISABLED", "Downloads are disabled for read-only viewers.");
              }
              authorized = true;
            }
          }
        }

        if (!authorized) {
          return sendVaultError(res, 401, scope === "secret" ? "SECRET_VAULT_LOCKED" : "VAULT_AUTH_REQUIRED", "Download authorization required.");
        }

        const items = loadItems();
        const item = items.find((i) => i.id === id);
        if (!item) return sendVaultError(res, 404, "NOT_FOUND", "File not found.");

        const inlineMode = req.query.inline === "1";
        const disp = inlineMode ? "inline" : "attachment";

        if (item.fileType === "text" && item.content !== undefined) {
          const buf = Buffer.from(item.content, "utf-8");
          const computedHash = sha256Hex(buf);
          const safeTitle = item.name.replace(/["\r\n\\/]/g, "_");
          const downloadName = safeTitle.endsWith(".txt") || /\.[a-z0-9]{1,6}$/i.test(safeTitle) ? safeTitle : `${safeTitle}.txt`;
          res.setHeader("Content-Disposition", `${disp}; filename="${encodeURIComponent(downloadName)}"`);
          res.setHeader("Content-Type", "text/plain; charset=utf-8");
          res.setHeader("X-Vault-Checksum", computedHash);
          appendAuditLog(req, "file_downloaded", scope, "success", `Downloaded ${auditName(item.name)}.`);
          return res.send(buf);
        }

        if (item.storedFileName) {
          const filePath = resolvePath(item.storedFileName);
          const blob = await readEncryptedBlobDurable(scope, filePath, item.storedFileName);
          if (!blob) {
            return sendVaultError(res, 404, "FILE_MISSING", "Encrypted storage file could not be located.");
          }
          const { data, checksum } = blob;
          if (item.checksum && item.checksum !== checksum) {
            appendAuditLog(req, "integrity_mismatch", scope, "failure", `Checksum mismatch detected for ${auditName(item.name)}.`);
            return sendVaultError(res, 500, "INTEGRITY_ERROR", "File integrity check failed. Refusing to serve corrupted data.");
          }
          const safeDownloadName = (item.originalFileName || item.name).replace(/["\r\n\\/]/g, "_");
          res.setHeader("Content-Disposition", `${disp}; filename="${encodeURIComponent(safeDownloadName)}"`);
          res.setHeader("Content-Type", item.mimeType || "application/octet-stream");
          res.setHeader("X-Vault-Checksum", checksum);
          appendAuditLog(req, "file_downloaded", scope, "success", `Downloaded ${auditName(item.name)}.`);
          return res.send(data);
        }

        return sendVaultError(res, 400, "NOT_DOWNLOADABLE", "This item has no downloadable payload.");
      } catch {
        return sendVaultError(res, 500, "DOWNLOAD_ERROR", "Could not decrypt or download file.");
      }
    });

    // DELETE Item -> Moves to Trash by default.
    // Permanent deletion ONLY happens when ?permanent=true AND explicit confirmPermanent confirmation is supplied (admin-only).
    app.delete(`${prefix}/items/:id`, ...writeMiddlewares, async (req, res) => {
      return withScopeWriteLock(scope, async () => {
        try {
          await syncScopeFromCloudIfNewer(scope, true);
        const { id } = req.params;
        const permanent = req.query.permanent === "true" || req.query.permanent === "1";
        const confirmed = hasExplicitPermanentConfirm(req);
        const items = loadItems();
        const index = items.findIndex((i) => i.id === id);
        if (index === -1) return sendVaultError(res, 404, "NOT_FOUND", "Item not found.");

        const item = items[index];
        if (permanent) {
          if (!confirmed) {
            return sendVaultError(
              res,
              400,
              "CONFIRM_PERMANENT_REQUIRED",
              "Permanent deletion requires explicit administrator confirmation."
            );
          }
          await removeEncryptedBlobDurable(scope, item.storedFileName);
          items.splice(index, 1);
          const revision = await saveItemsDurable(scope, items, { type: "delete", id });
          appendAuditLog(req, "item_deleted_permanent", scope, "warning", `Permanently deleted ${auditName(item.name)}.`);
          return res.json({ success: true, id, permanent: true, revision, message: "Item permanently deleted." });
        }

        if (item.deletedAt) {
          return sendVaultError(
            res,
            409,
            "ALREADY_IN_TRASH",
            "This item is already in Trash. Restore it or perform an explicit permanent deletion from the Admin Panel."
          );
        }

        const now = new Date().toISOString();
        const trashed: VaultItem = {
          ...item,
          deletedAt: now,
          originalFolder: item.folder || defaultFolder,
          trashedBy: scope === "secret" ? "Secret Vault Owner" : "TechVanta Admin",
          updatedAt: now
        };
        items[index] = trashed;
        const revision = await saveItemsDurable(scope, items, { type: "upsert", item: trashed });
        appendAuditLog(req, "item_trashed", scope, "success", `Moved ${auditName(item.name)} to Trash.`);
        return res.json({ success: true, id, item: trashed, permanent: false, revision, message: "Moved to Trash." });
      } catch {
        return sendVaultError(res, 500, "DELETE_ERROR", "Could not delete item.");
      }
      });
    });

    // POST Restore Item from Trash (auto-restores original parent folder if trashed)
    app.post(`${prefix}/items/:id/restore`, ...writeMiddlewares, async (req, res) => {
      return withScopeWriteLock(scope, async () => {
        try {
          await syncScopeFromCloudIfNewer(scope, true);
        const { id } = req.params;
        const items = loadItems();
        const index = items.findIndex((i) => i.id === id);
        if (index === -1) return sendVaultError(res, 404, "NOT_FOUND", "Item not found.");

        const existing = items[index];
        let folders = loadFolders();
        let updatedFolders: VaultFolder[] | undefined;
        let targetFolder = defaultFolder;

        if (existing.originalFolder) {
          const activeMatch = folders.find((f) => !f.deletedAt && f.name === existing.originalFolder);
          if (activeMatch) {
            targetFolder = activeMatch.name;
          } else {
            const trashedMatch = folders.find((f) => f.deletedAt && f.name === existing.originalFolder);
            if (trashedMatch) {
              const reviveIds = new Set<string>([trashedMatch.id]);
              let cursor = trashedMatch.originalParentId ?? trashedMatch.parentId ?? null;
              const seen = new Set<string>([trashedMatch.id]);
              while (cursor && !seen.has(cursor)) {
                seen.add(cursor);
                const pFolder = folders.find((f) => f.id === cursor);
                if (!pFolder) break;
                if (pFolder.deletedAt) reviveIds.add(pFolder.id);
                cursor = pFolder.originalParentId ?? pFolder.parentId ?? null;
              }
              const nowIso = new Date().toISOString();
              updatedFolders = folders.map((f) =>
                reviveIds.has(f.id)
                  ? { ...f, deletedAt: null, originalParentId: undefined, trashedBy: undefined, updatedAt: nowIso }
                  : f
              );
              await saveFoldersDurable(scope, updatedFolders);
              targetFolder = trashedMatch.name;
            }
          }
        }

        const restored: VaultItem = {
          ...existing,
          folder: targetFolder,
          deletedAt: null,
          originalFolder: undefined,
          trashedBy: undefined,
          updatedAt: new Date().toISOString()
        };
        items[index] = restored;
        const revision = await saveItemsDurable(scope, items, { type: "upsert", item: restored });
        appendAuditLog(req, "item_restored", scope, "success", `Restored ${auditName(restored.name)} from Trash.`);
        return res.json({
          success: true,
          item: restored,
          ...(updatedFolders ? { folders: updatedFolders } : {}),
          revision,
          message: `Restored to ${targetFolder}.`
        });
      } catch {
        return sendVaultError(res, 500, "RESTORE_ERROR", "Could not restore item.");
      }
      });
    });

    // POST Empty Trash (Admin-only, requires explicit confirmPermanent confirmation)
    app.post(`${prefix}/trash/empty`, ...writeMiddlewares, async (req, res) => {
      return withScopeWriteLock(scope, async () => {
        try {
          await syncScopeFromCloudIfNewer(scope, true);
        if (!hasExplicitPermanentConfirm(req)) {
          return sendVaultError(
            res,
            400,
            "CONFIRM_PERMANENT_REQUIRED",
            "Emptying Trash permanently deletes items and requires explicit administrator confirmation."
          );
        }
        const items = loadItems();
        const remaining: VaultItem[] = [];
        let removedCount = 0;
        for (const item of items) {
          if (item.deletedAt) {
            await removeEncryptedBlobDurable(scope, item.storedFileName);
            removedCount += 1;
          } else {
            remaining.push(item);
          }
        }
        const folders = loadFolders();
        const remainingFolders = folders.filter((f) => !f.deletedAt);
        const removedFoldersCount = folders.length - remainingFolders.length;

        let revision = await saveItemsDurable(scope, remaining, { type: "sync" });
        if (removedFoldersCount > 0) {
          revision = await saveFoldersDurable(scope, remainingFolders);
        }
        if (removedCount > 0 || removedFoldersCount > 0) {
          appendAuditLog(
            req,
            "trash_emptied",
            scope,
            "warning",
            `Emptied Trash (${removedCount} item${removedCount === 1 ? "" : "s"}, ${removedFoldersCount} folder${removedFoldersCount === 1 ? "" : "s"} purged).`
          );
        }
        return res.json({
          success: true,
          removedCount,
          removedFoldersCount,
          items: remaining,
          folders: remainingFolders,
          revision,
          message:
            removedCount > 0 || removedFoldersCount > 0
              ? `Permanently removed ${removedCount} file(s) and ${removedFoldersCount} folder(s).`
              : "Trash is already empty."
        });
      } catch {
        return sendVaultError(res, 500, "TRASH_EMPTY_ERROR", "Could not empty Trash.");
      }
      });
    });
  }

  // Register Main Vault CRUD (reads open to authorized viewers, writes strictly admin-only)
  registerVaultCrudRoutes({
    prefix: "/api/vault",
    scope: "main",
    middlewares: [requireVaultAuth],
    writeMiddlewares: [requireVaultAuth, requireVaultAdmin],
    defaultFolder: DEFAULT_MAIN_FOLDER,
    loadItems: loadVaultItems,
    saveItems: saveVaultItems,
    loadFolders: loadVaultFolders,
    saveFolders: saveVaultFolders,
    getRevision: () => vaultRevision,
    resolveSafePath: resolveSafeMainFilePath,
    isProtectedDefault: false
  });

  // -----------------------------------------------------------------------
  // UTILITIES, STATS, ADMIN DASHBOARD & SETTINGS
  // -----------------------------------------------------------------------

  app.post("/api/vault/verify-file-passcode", requireVaultAuth, async (_req, res) => {
    return res.json({ success: true, authorized: true, message: "Document opened." });
  });

  app.post("/api/vault/validate-url", requireVaultAuth, async (req, res) => {
    const { url } = parseVaultRequestBody(req);
    const result = await validateUrl(url);
    return res.json({ success: true, ...result });
  });

  app.get("/api/vault/stats", requireVaultAuth, (_req, res) => {
    try {
      const items = loadVaultItems().filter((i) => !i.deletedAt);
      let totalBytes = 0;
      const categoryCounts: Record<string, number> = {};
      const fileTypeCounts: Record<string, number> = {};
      for (const item of items) {
        totalBytes += item.sizeBytes || 0;
        categoryCounts[item.category] = (categoryCounts[item.category] || 0) + 1;
        fileTypeCounts[item.fileType] = (fileTypeCounts[item.fileType] || 0) + 1;
      }
      return res.json({
        success: true,
        stats: {
          totalItems: items.length,
          totalBytes,
          totalBytesFormatted: totalBytes >= 1024 * 1024
            ? `${(totalBytes / (1024 * 1024)).toFixed(2)} MB`
            : `${(totalBytes / 1024).toFixed(1)} KB`,
          categoryCounts,
          fileTypeCounts,
          activeTokensCount: activeTokens.size,
          lastUpdated: items.length > 0 ? items[0].updatedAt : new Date().toISOString()
        }
      });
    } catch {
      return sendVaultError(res, 500, "STATS_ERROR", "Could not load statistics.");
    }
  });

  // Comprehensive Admin Dashboard Overview (Admin-only; ZERO Secret Vault item names or metadata leaked!)
  app.get("/api/vault/admin/overview", requireVaultAuth, requireVaultAdmin, async (req, res) => {
    try {
      await probeFirebaseCloud(false);
      await syncScopeFromCloudIfNewer("main", false);
      await syncScopeFromCloudIfNewer("secret", false);
      const currentVaultJti = (req as any).vaultSession.jti as string;
      const mainItems = loadVaultItems();
      const activeMainItems = mainItems.filter((i) => !i.deletedAt);
      const trashedMainItems = mainItems.filter((i) => Boolean(i.deletedAt));
      const mainFolders = loadVaultFolders(mainItems);
      const activeMainFolders = mainFolders.filter((f) => !f.deletedAt);
      const trashedMainFolders = mainFolders.filter((f) => Boolean(f.deletedAt));

      // Secret Vault aggregate counts ONLY — never expose names, descriptions, or filenames
      const secretItems = loadSecretItems();
      const activeSecretCount = secretItems.filter((i) => !i.deletedAt).length;
      const trashedSecretCount = secretItems.filter((i) => Boolean(i.deletedAt)).length;
      const secretFolders = loadSecretFolders(secretItems);
      const activeSecretFoldersCount = secretFolders.filter((f) => !f.deletedAt).length;
      const trashedSecretFoldersCount = secretFolders.filter((f) => Boolean(f.deletedAt)).length;
      const secretBytes = secretItems.reduce((sum, it) => sum + (it.sizeBytes || 0), 0);

      const mainBytes = activeMainItems.reduce((sum, it) => sum + (it.sizeBytes || 0), 0);
      const trashBytes = trashedMainItems.reduce((sum, it) => sum + (it.sizeBytes || 0), 0);
      const diskBytes = computePhysicalStorageBytes(FILES_DIR) + computePhysicalStorageBytes(SECRET_FILES_DIR);

      const typeCounts: Record<string, number> = {};
      for (const it of activeMainItems) {
        typeCounts[it.fileType] = (typeCounts[it.fileType] || 0) + 1;
      }

      const now = Date.now();
      const sessions: Array<{
        jti: string;
        scope: "main" | "secret";
        role?: VaultRole;
        device: string;
        ipMasked: string;
        createdAt: number;
        lastActiveAt: number;
        expiresInSec: number;
        isCurrent: boolean;
      }> = [];

      for (const [jti, s] of activeTokens.entries()) {
        if (now < s.expiresAt && !isJtiRevoked(jti, now)) {
          sessions.push({
            jti,
            scope: "main",
            role: s.role || "admin",
            device: s.device,
            ipMasked: s.ipMasked,
            createdAt: s.createdAt,
            lastActiveAt: s.lastActiveAt,
            expiresInSec: Math.max(0, Math.round((s.expiresAt - now) / 1000)),
            isCurrent: jti === currentVaultJti
          });
        }
      }
      for (const [jti, s] of activeSecretTokens.entries()) {
        if (now < s.expiresAt && !isJtiRevoked(jti, now)) {
          sessions.push({
            jti,
            scope: "secret",
            role: "admin",
            device: s.device,
            ipMasked: s.ipMasked,
            createdAt: s.createdAt,
            lastActiveAt: s.lastActiveAt,
            expiresInSec: Math.max(0, Math.round((s.expiresAt - now) / 1000)),
            isCurrent: s.vaultJti === currentVaultJti
          });
        }
      }
      sessions.sort((a, b) => b.lastActiveAt - a.lastActiveAt);

      const logs = loadAuditLogs();
      const failedAuthCount = logs.filter((e) => e.event.includes("auth_failed") || e.event.includes("reset_failed")).length;
      const failedOpsCount = logs.filter((e) => e.status === "failure").length;
      const loginEvents = logs.filter((e) =>
        ["auth_success", "auth_failed", "session_locked", "admin_elevated", "session_revoked", "elevation_failed"].includes(e.event)
      ).slice(0, 25);
      const fileAccessEvents = logs.filter((e) =>
        e.event.startsWith("file_") ||
        e.event.startsWith("doc_") ||
        e.event.startsWith("item_") ||
        e.event.startsWith("folder_") ||
        e.event.startsWith("trash_") ||
        e.event.startsWith("backup_")
      ).slice(0, 35);

      const oldestMainTrash = trashedMainItems
        .map((i) => i.deletedAt)
        .filter((d): d is string => Boolean(d))
        .sort()[0] || null;

      const backupSummary = listVaultBackupSnapshots();
      const settings = loadSettings();
      const perms = loadPermissions();
      const keyStatus = getMasterKeyStatus();
      const storageHealth = computeStorageHealthReport(mainItems, secretItems, logs);

      return res.json({
        success: true,
        overview: {
          storage: {
            mainBytes,
            trashBytes,
            secretBytes,
            diskBytes,
            totalLogicalBytes: mainBytes + trashBytes + secretBytes
          },
          storageHealth,
          main: {
            initialized: isMainVaultInitialized(),
            activeFiles: activeMainItems.length,
            trashedFiles: trashedMainItems.length,
            folders: activeMainFolders.length,
            trashedFolders: trashedMainFolders.length,
            typeCounts,
            lastUpdated: activeMainItems[0]?.updatedAt || null
          },
          secret: {
            initialized: isSecretVaultInitialized(),
            activeFiles: activeSecretCount,
            trashedFiles: trashedSecretCount,
            folders: activeSecretFoldersCount,
            trashedFolders: trashedSecretFoldersCount,
            activeSessions: activeSecretTokens.size
          },
          trashSummary: {
            totalFiles: trashedMainItems.length + trashedSecretCount,
            totalFolders: trashedMainFolders.length + trashedSecretFoldersCount,
            totalBytes: trashBytes,
            oldestDeletedAt: oldestMainTrash,
            autoDeleteEnabled: false,
            policy: "Manual administrator permanent delete only"
          },
          backups: {
            status: backupSummary.status,
            snapshotCount: backupSummary.snapshots.length,
            totalBackupBytes: backupSummary.totalBackupBytes,
            lastBackupAt: backupSummary.lastBackupAt,
            maxSnapshots: MAX_BACKUP_SNAPSHOTS,
            recentSnapshots: backupSummary.snapshots.slice(0, 8),
            storageNote:
              storageHealth.storageMode === "firebase_cloud"
                ? "Connected to Firebase Firestore + Cloud Storage (AES-256-GCM encrypted at rest) with real-time transactional sync."
                : storageHealth.storageMode === "firebase_firestore"
                  ? "Connected to Firebase Firestore (AES-256-GCM encrypted chunks). Grant roles/storage.objectAdmin to enable direct Cloud Storage bucket uploads."
                  : storageHealth.storageMode === "ephemeral_tmp"
                    ? "Running on temporary (/tmp) storage. Connect durable cloud storage to prevent data loss on restart."
                    : storageHealth.cloudHealth.status === "permission_denied"
                      ? "Firebase Admin returned PERMISSION_DENIED on the server, so Vault is falling back to local server disk. Use Google Drive Backup for off-site copies, grant roles/datastore.user on a user-owned GCP project, or switch to Cloud SQL / client-side cloud sync."
                      : "Encrypted local server disk storage with atomic writes and rotating snapshots (does not replicate across separate deployments)."
          },
          security: {
            encryptionActive: keyStatus.active,
            encryptionAlgorithm: "AES-256-GCM",
            passwordHashAlgorithm: "scrypt",
            keySource: keyStatus.source === "env" ? "Environment Variable" : keyStatus.source === "keyfile" ? "Server Keyfile" : "Session Key",
            keyVersion: keyStatus.keyVersion,
            keyFingerprint: keyStatus.keyFingerprint,
            failedAuthCount,
            failedOpsCount,
            activeLockouts:
              Array.from(authRateLimitMap.values()).filter((r) => r.lockedUntil > now).length +
              Array.from(secretAuthRateLimitMap.values()).filter((r) => r.lockedUntil > now).length,
            auditIntegrity: verifyAuditLogChain(logs)
          },
          permissions: {
            allowViewerDownloads: perms.allowViewerDownloads,
            viewerPasswordEnabled: Boolean(perms.viewerPasswordEnabled && perms.viewerAuth),
            updatedAt: perms.updatedAt
          },
          sync: {
            mainRevision: vaultRevision,
            secretRevision,
            connectedClients: sseClients.size + secretSseClients.size,
            mainConnectedStreams: sseClients.size,
            secretConnectedStreams: secretSseClients.size,
            serverTime: now
          },
          sessions,
          auditLogs: logs.slice(0, 100),
          recentLogins: loginEvents,
          fileAccessLogs: fileAccessEvents,
          recentActivity: activeMainItems.slice(0, 12).map((it) => ({
            id: it.id,
            name: it.name,
            folder: it.folder || DEFAULT_MAIN_FOLDER,
            fileType: it.fileType,
            sizeBytes: it.sizeBytes,
            updatedAt: it.updatedAt
          })),
          settings: {
            ...settings,
            maskedRecoveryEmail: maskEmail(settings.recoveryEmail)
          }
        }
      });
    } catch {
      return sendVaultError(res, 500, "OVERVIEW_ERROR", "Could not load Vault dashboard overview.");
    }
  });

  // Read-only Storage Integrity Reconciliation (never auto-deletes files; never exposes Secret filenames)
  app.post("/api/vault/admin/reconcile", requireVaultAuth, requireVaultAdmin, async (req, res) => {
    try {
      await probeFirebaseCloud(true);
      await ensureCloudSeededOnce();
      const storageHealth = computeStorageHealthReport();
      appendAuditLog(
        req,
        "storage_integrity_checked",
        "system",
        storageHealth.status === "healthy" ? "success" : "warning",
        `Integrity scan complete: ${storageHealth.missingFilesCount} missing ref(s), ${storageHealth.orphanedFilesCount} orphaned file(s), mode=${storageHealth.storageMode}, cloud=${storageHealth.cloudHealth.status}.`
      );
      return res.json({ success: true, storageHealth });
    } catch {
      return sendVaultError(res, 500, "RECONCILE_ERROR", "Could not run storage integrity check.");
    }
  });

  // Admin Backup & Recovery Snapshot Endpoints
  app.get("/api/vault/admin/backups", requireVaultAuth, requireVaultAdmin, (_req, res) => {
    try {
      const info = listVaultBackupSnapshots();
      return res.json({
        success: true,
        status: info.status,
        snapshotCount: info.snapshots.length,
        totalBackupBytes: info.totalBackupBytes,
        lastBackupAt: info.lastBackupAt,
        maxSnapshots: MAX_BACKUP_SNAPSHOTS,
        snapshots: info.snapshots
      });
    } catch {
      return sendVaultError(res, 500, "BACKUP_LIST_ERROR", "Could not list backup snapshots.");
    }
  });

  app.post("/api/vault/admin/backups", requireVaultAuth, requireVaultAdmin, (req, res) => {
    try {
      const body = parseVaultRequestBody(req);
      const label = typeof body?.label === "string" && body.label.trim() ? body.label.trim() : "Manual Snapshot";
      const backup = createVaultBackupSnapshot(label);
      appendAuditLog(req, "backup_created", "system", "success", `Created verified backup snapshot "${backup.label}" (${backup.fileCount} encrypted file(s)).`);
      return res.json({ success: true, backup, message: "Backup snapshot created and verified." });
    } catch {
      return sendVaultError(res, 500, "BACKUP_CREATE_ERROR", "Could not create backup snapshot.");
    }
  });

  app.post("/api/vault/admin/backups/:id/restore", requireVaultAuth, requireVaultAdmin, (req, res) => {
    try {
      const snapId = req.params.id;
      if (!snapId || !/^snap_[a-zA-Z0-9_-]{8,80}$/.test(snapId)) {
        return sendVaultError(res, 400, "INVALID_SNAPSHOT_ID", "Invalid backup snapshot identifier.");
      }
      const snapDir = path.resolve(BACKUP_SNAPSHOTS_DIR, snapId);
      if (!snapDir.startsWith(BACKUP_SNAPSHOTS_DIR + path.sep) || !fs.existsSync(snapDir)) {
        return sendVaultError(res, 404, "BACKUP_NOT_FOUND", "Backup snapshot not found.");
      }

      // Take a pre-restore safety backup so restoring never causes data loss
      createVaultBackupSnapshot("Auto Pre-Restore Safety");

      const restoreMetaFile = (srcName: string, destPath: string) => {
        const s = path.join(snapDir, srcName);
        if (fs.existsSync(s)) {
          const parsed = JSON.parse(fs.readFileSync(s, "utf-8"));
          atomicWriteJson(destPath, parsed, true);
        }
      };

      restoreMetaFile(path.basename(ITEMS_FILE), ITEMS_FILE);
      restoreMetaFile(path.basename(FOLDERS_FILE), FOLDERS_FILE);
      restoreMetaFile(path.basename(SECRET_ITEMS_FILE), SECRET_ITEMS_FILE);
      restoreMetaFile(path.basename(SECRET_FOLDERS_FILE), SECRET_FOLDERS_FILE);
      restoreMetaFile(path.basename(SETTINGS_FILE), SETTINGS_FILE);

      const copyMissingBlobs = (srcDir: string, destDir: string) => {
        if (!fs.existsSync(srcDir)) return;
        fs.mkdirSync(destDir, { recursive: true });
        for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
          if (!entry.isFile()) continue;
          const destFile = path.join(destDir, entry.name);
          if (!fs.existsSync(destFile)) {
            fs.copyFileSync(path.join(srcDir, entry.name), destFile);
          }
        }
      };
      copyMissingBlobs(path.join(snapDir, "files"), FILES_DIR);
      copyMissingBlobs(path.join(snapDir, "private_files"), SECRET_FILES_DIR);

      // Invalidate caches and broadcast full real-time sync to both scopes
      cachedVaultItems = null;
      cachedVaultFolders = null;
      cachedSecretItems = null;
      cachedSecretFolders = null;
      cachedSettings = null;
      cachedVaultItemsSig = "";
      cachedVaultFoldersSig = "";
      cachedSecretItemsSig = "";
      cachedSecretFoldersSig = "";
      cachedSettingsSig = "";

      const restoredMainItems = loadVaultItems();
      const restoredMainFolders = loadVaultFolders(restoredMainItems);
      const restoredSecretItems = loadSecretItems();
      const restoredSecretFolders = loadSecretFolders(restoredSecretItems);

      const nextMainRev = persistRevision("main");
      const nextSecretRev = persistRevision("secret");
      const ts = Date.now();
      broadcastVaultEvent("vault:items_sync", { revision: nextMainRev, items: restoredMainItems, timestamp: ts });
      broadcastVaultEvent("vault:folders_sync", { revision: nextMainRev, folders: restoredMainFolders, timestamp: ts });
      broadcastSecretEvent("private:items_sync", { revision: nextSecretRev, items: restoredSecretItems, timestamp: ts });
      broadcastSecretEvent("private:folders_sync", { revision: nextSecretRev, folders: restoredSecretFolders, timestamp: ts });

      appendAuditLog(
        req,
        "backup_restored",
        "system",
        "warning",
        `Restored Vault state from backup snapshot ${snapId} (pre-restore safety backup created).`
      );
      return res.json({
        success: true,
        restoredMainCount: restoredMainItems.length,
        restoredMainFoldersCount: restoredMainFolders.length,
        restoredSecretCount: restoredSecretItems.length,
        vaultRevision,
        secretRevision,
        message: "Vault restored from backup snapshot. Connected devices updated."
      });
    } catch {
      return sendVaultError(res, 500, "BACKUP_RESTORE_ERROR", "Could not restore backup snapshot.");
    }
  });

  app.post("/api/vault/admin/sessions/:jti/revoke", requireVaultAuth, requireVaultAdmin, (req, res) => {
    const targetJti = req.params.jti;
    if (!targetJti || targetJti.length < 8) {
      return sendVaultError(res, 400, "INVALID_SESSION", "Invalid session identifier.");
    }
    if (activeTokens.has(targetJti)) {
      activeTokens.delete(targetJti);
      revokeJti(targetJti);
      revokeSecretTokensForVaultSession(targetJti, "Session revoked by administrator.");
      closeAllStreamsForVaultJti(targetJti, "Session revoked by administrator.");
      appendAuditLog(req, "session_revoked", "main", "warning", "Active Main Vault session revoked.");
      return res.json({ success: true, message: "Session revoked." });
    }
    if (activeSecretTokens.has(targetJti)) {
      activeSecretTokens.delete(targetJti);
      revokeJti(targetJti);
      closeSecretStreamsForJti(targetJti, "Secret Vault session revoked by administrator.");
      appendAuditLog(req, "session_revoked", "secret", "warning", "Active Secret Vault session revoked.");
      return res.json({ success: true, message: "Secret Vault session revoked." });
    }
    return sendVaultError(res, 404, "SESSION_NOT_FOUND", "Session was already closed or expired.");
  });

  app.post("/api/vault/admin/settings", requireVaultAuth, requireVaultAdmin, (req, res) => {
    try {
      const body = parseVaultRequestBody(req);
      const current = loadSettings();
      const next: VaultSettings = {
        ...current,
        mainTimeoutMinutes:
          typeof body.mainTimeoutMinutes === "number"
            ? Math.max(1, Math.min(60, Math.round(body.mainTimeoutMinutes)))
            : current.mainTimeoutMinutes,
        secretTimeoutMinutes:
          typeof body.secretTimeoutMinutes === "number"
            ? Math.max(1, Math.min(60, Math.round(body.secretTimeoutMinutes)))
            : current.secretTimeoutMinutes,
        maxUploadMb:
          typeof body.maxUploadMb === "number"
            ? Math.max(5, Math.min(50, Math.round(body.maxUploadMb)))
            : current.maxUploadMb,
        defaultDuplicateMode:
          body.defaultDuplicateMode === "rename" || body.defaultDuplicateMode === "replace" || body.defaultDuplicateMode === "skip"
            ? body.defaultDuplicateMode
            : current.defaultDuplicateMode,
        recoveryEmail:
          typeof body.recoveryEmail === "string" && body.recoveryEmail.includes("@")
            ? body.recoveryEmail.trim()
            : current.recoveryEmail,
        updatedAt: new Date().toISOString()
      };
      const saved = saveSettings(next);
      appendAuditLog(req, "settings_updated", "system", "success", `Updated Vault policy (auto-lock ${saved.mainTimeoutMinutes}m/${saved.secretTimeoutMinutes}m, max ${saved.maxUploadMb} MB).`);
      return res.json({ success: true, settings: saved, message: "Vault settings saved." });
    } catch {
      return sendVaultError(res, 500, "SETTINGS_ERROR", "Could not save Vault settings.");
    }
  });

  app.get("/api/vault/admin/permissions", requireVaultAuth, requireVaultAdmin, (_req, res) => {
    const perms = loadPermissions();
    return res.json({
      success: true,
      permissions: {
        allowViewerDownloads: perms.allowViewerDownloads,
        viewerPasswordEnabled: Boolean(perms.viewerPasswordEnabled && perms.viewerAuth),
        updatedAt: perms.updatedAt
      }
    });
  });

  app.post("/api/vault/admin/permissions", requireVaultAuth, requireVaultAdmin, async (req, res) => {
    try {
      const body = parseVaultRequestBody(req);
      const current = loadPermissions();
      let nextViewerAuth = current.viewerAuth;
      let nextViewerEnabled = current.viewerPasswordEnabled;
      let revokeViewers = false;

      if (body.disableViewerAccess === true || body.disableViewerPassword === true) {
        nextViewerAuth = null;
        nextViewerEnabled = false;
        revokeViewers = true;
      } else if (typeof body.viewerPassword === "string" && body.viewerPassword.trim().length > 0) {
        const normalized = normalizePasswordInput(body.viewerPassword);
        if (normalized.length < 8) {
          return sendVaultError(res, 400, "WEAK_PASSWORD", "Viewer password must be at least 8 characters long.");
        }
        if (await verifyMainVaultPasswordAsync(normalized)) {
          return sendVaultError(res, 400, "PASSWORD_REUSE_BLOCKED", "Viewer password must differ from the Admin Vault password.");
        }
        if (await verifySecretVaultPasswordAsync(normalized)) {
          return sendVaultError(res, 400, "PASSWORD_REUSE_BLOCKED", "Viewer password must differ from the Secret Vault password.");
        }
        nextViewerAuth = {
          ...hashPasswordScrypt(normalized),
          lastUpdated: new Date().toISOString(),
          userUpdated: true
        };
        nextViewerEnabled = true;
        revokeViewers = true;
      }

      const saved = savePermissions({
        allowViewerDownloads: typeof body.allowViewerDownloads === "boolean" ? body.allowViewerDownloads : current.allowViewerDownloads,
        viewerPasswordEnabled: nextViewerEnabled,
        viewerAuth: nextViewerAuth,
        updatedAt: new Date().toISOString()
      });

      if (revokeViewers) {
        revokeAllViewerSessions("Read-only viewer credentials updated by administrator.");
      }

      appendAuditLog(
        req,
        "permissions_updated",
        "system",
        "success",
        `Updated access policy (viewer access: ${saved.viewerPasswordEnabled ? "enabled" : "disabled"}, viewer downloads: ${saved.allowViewerDownloads ? "allowed" : "blocked"}).`
      );

      return res.json({
        success: true,
        permissions: {
          allowViewerDownloads: saved.allowViewerDownloads,
          viewerPasswordEnabled: saved.viewerPasswordEnabled,
          updatedAt: saved.updatedAt
        },
        message: "Access permissions updated."
      });
    } catch {
      return sendVaultError(res, 500, "PERMISSIONS_ERROR", "Could not update access permissions.");
    }
  });

  app.post("/api/vault/admin/elevate", requireVaultAuth, async (req, res) => {
    try {
      const vaultSession = (req as any).vaultSession as { jti: string; role: VaultRole };
      const now = Date.now();
      const rateKey = getAuthRateLimitKey(req, "elevate");
      const lockCheck = checkRateLimitLock(authRateLimitMap, rateKey, now);
      if (lockCheck.locked) {
        return sendVaultError(res, 429, "TOO_MANY_ATTEMPTS", `Too many failed attempts. Wait ${lockCheck.retryAfterSec}s.`, {
          retryAfterSec: lockCheck.retryAfterSec
        });
      }

      const body = parseVaultRequestBody(req);
      let verified = false;
      if (typeof body.password === "string" && body.password.trim()) {
        verified = await verifyMainVaultPasswordAsync(body.password);
      } else if (typeof body.adminKey === "string" && body.adminKey.trim()) {
        const keys = getConfiguredAdminKeys();
        const cands = buildPasswordVerificationCandidates(body.adminKey);
        verified = keys.some((k) => cands.some((c) => timingSafeStringEqual(c, k)));
      } else if (typeof body.idToken === "string" && body.idToken.trim()) {
        const owner = await verifyOwnerFirebaseIdToken(body.idToken.trim());
        verified = owner.valid;
      }

      if (!verified) {
        const fail = recordFailedAuthAttempt(authRateLimitMap, rateKey, now);
        appendAuditLog(req, "elevation_failed", "main", "warning", "Failed administrator elevation attempt.");
        if (fail.delayMs > 0) await new Promise((r) => setTimeout(r, fail.delayMs));
        return sendVaultError(res, 401, "INVALID_ADMIN_CREDENTIALS", "Administrator verification failed.");
      }

      authRateLimitMap.delete(rateKey);
      const issued = issueMainSessionToken(req, now, vaultSession.jti, "admin");
      const streamTicket = issueVaultStreamTicket(issued.jti, now, "admin");
      appendAuditLog(req, "admin_elevated", "main", "success", "Session elevated to Administrator.");
      return res.json({
        success: true,
        role: "admin",
        token: issued.token,
        streamTicket,
        expiresAt: issued.expiresAt,
        expiresIn: issued.expiresIn,
        permissions: {
          canWrite: true,
          canDelete: true,
          canManageSettings: true,
          canAccessSecretVault: true,
          allowDownload: true
        },
        message: "Administrator access granted."
      });
    } catch {
      return sendVaultError(res, 500, "ELEVATE_ERROR", "Could not verify administrator access.");
    }
  });

  app.get("/api/vault/recovery-info", requireVaultAuth, requireVaultAdmin, (_req, res) => {
    const settings = loadSettings();
    return res.json({
      success: true,
      recoveryEmail: settings.recoveryEmail,
      maskedEmail: maskEmail(settings.recoveryEmail)
    });
  });

  app.post("/api/vault/recovery-email", requireVaultAuth, requireVaultAdmin, (req, res) => {
    const { newEmail } = parseVaultRequestBody(req);
    if (!newEmail || typeof newEmail !== "string" || !newEmail.includes("@") || !newEmail.includes(".")) {
      return sendVaultError(res, 400, "INVALID_EMAIL", "Enter a valid recovery email address.");
    }
    const saved = saveSettings({ ...loadSettings(), recoveryEmail: newEmail.trim() });
    appendAuditLog(req, "recovery_email_updated", "system", "success", "Updated recovery email address.");
    return res.json({
      success: true,
      recoveryEmail: saved.recoveryEmail,
      maskedEmail: maskEmail(saved.recoveryEmail),
      message: "Recovery email updated."
    });
  });

  // =========================================================================
  // SECRET VAULT ROUTES (Completely Isolated Second Security Layer)
  // =========================================================================

  app.post("/api/vault/private-folder/setup-password", requireVaultAuth, requireVaultAdmin, async (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    try {
      if (isSecretVaultInitialized()) {
        return sendVaultError(res, 409, "ALREADY_INITIALIZED", "Secret Vault password is already configured.");
      }
      const normalized = normalizePasswordInput(String(parseVaultRequestBody(req)?.password || ""));
      if (normalized.length < 8) {
        return sendVaultError(res, 400, "WEAK_PASSWORD", "Secret Vault password must be at least 8 characters long.");
      }
      if (await verifyMainVaultPasswordAsync(normalized)) {
        return sendVaultError(res, 400, "PASSWORD_REUSE_BLOCKED", "Secret Vault password must be different from the Main Vault password.");
      }

      saveSecretAuthData({
        ...hashPasswordScrypt(normalized),
        lastUpdated: new Date().toISOString(),
        userUpdated: true
      });
      const vaultJti = (req as any).vaultSession.jti as string;
      const now = Date.now();
      const issued = issueSecretSessionToken(req, vaultJti, now);
      const streamTicket = issueSecretStreamTicket(vaultJti, issued.jti, now);
      const items = loadSecretItems();
      const folders = loadSecretFolders(items);
      appendAuditLog(req, "vault_initialized", "secret", "success", "Secret Vault password configured.");

      return res.json({
        success: true,
        privateToken: issued.privateToken,
        streamTicket,
        expiresAt: issued.expiresAt,
        expiresIn: issued.expiresIn,
        serverTime: now,
        items,
        folders,
        revision: secretRevision,
        message: "Secret Vault initialized and unlocked."
      });
    } catch {
      return sendVaultError(res, 500, "SETUP_ERROR", "Could not configure Secret Vault password.");
    }
  });

  app.post("/api/vault/private-folder/open", requireVaultAuth, requireVaultAdmin, (_req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    return sendVaultError(res, 401, "PASSWORD_REQUIRED", "Enter your Secret Vault password to unlock.");
  });

  app.post("/api/vault/private-folder/auth", requireVaultAuth, requireVaultAdmin, async (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    try {
      if (!isSecretVaultInitialized()) {
        return sendVaultError(res, 428, "PRIVATE_FOLDER_UNINITIALIZED", "Secret Vault password has not been configured yet.");
      }

      const vaultJti = (req as any).vaultSession.jti as string;
      const now = Date.now();
      const rateKey = getAuthRateLimitKey(req, `secret:${vaultJti.slice(0, 12)}`);
      const lockCheck = checkRateLimitLock(secretAuthRateLimitMap, rateKey, now);
      if (lockCheck.locked) {
        return sendVaultError(
          res,
          429,
          "TOO_MANY_ATTEMPTS",
          `Too many failed attempts. Secret Vault paused for ${lockCheck.retryAfterSec}s.`,
          { retryAfterSec: lockCheck.retryAfterSec }
        );
      }

      const rawPassword = typeof parseVaultRequestBody(req)?.password === "string" ? parseVaultRequestBody(req).password : "";
      if (!normalizePasswordInput(rawPassword) && !rawPassword) {
        return sendVaultError(res, 400, "PASSWORD_REQUIRED", "Enter your Secret Vault password.");
      }

      const isValid = await verifySecretVaultPasswordAsync(rawPassword);
      if (!isValid) {
        const fail = recordFailedAuthAttempt(secretAuthRateLimitMap, rateKey, now);
        appendAuditLog(
          req,
          "auth_failed",
          "secret",
          fail.locked ? "warning" : "failure",
          fail.locked
            ? `Repeated failed Secret Vault attempts; temporarily paused for ${fail.retryAfterSec}s.`
            : "Failed Secret Vault unlock attempt."
        );
        if (fail.delayMs > 0) await new Promise((r) => setTimeout(r, fail.delayMs));
        if (fail.locked) {
          return sendVaultError(
            res,
            429,
            "TOO_MANY_ATTEMPTS",
            `Too many failed attempts. Access paused for ${fail.retryAfterSec}s.`,
            { retryAfterSec: fail.retryAfterSec }
          );
        }
        return sendVaultError(
          res,
          401,
          "INVALID_CREDENTIALS",
          "Incorrect password. Please check your credentials and try again."
        );
      }

      secretAuthRateLimitMap.delete(rateKey);
      for (const [sJti, sess] of activeSecretTokens.entries()) {
        if (now >= sess.expiresAt || !sess.vaultJti || !activeTokens.has(sess.vaultJti)) {
          activeSecretTokens.delete(sJti);
          closeSecretStreamsForJti(sJti, "Secret Vault session expired.");
        }
      }

      const issued = issueSecretSessionToken(req, vaultJti, now);
      const streamTicket = issueSecretStreamTicket(vaultJti, issued.jti, now);
      const items = loadSecretItems();
      const folders = loadSecretFolders(items);
      appendAuditLog(req, "auth_success", "secret", "success", "Secret Vault unlocked.");

      return res.json({
        success: true,
        passwordRequired: true,
        privateToken: issued.privateToken,
        streamTicket,
        expiresAt: issued.expiresAt,
        expiresIn: issued.expiresIn,
        serverTime: now,
        items,
        folders,
        revision: secretRevision,
        message: "Secret Vault unlocked."
      });
    } catch {
      return sendVaultError(res, 500, "AUTH_ERROR", "Secret Vault authentication failed. Please retry.");
    }
  });

  app.post("/api/vault/private-folder/lock", requireVaultAuth, (req, res) => {
    const tok = extractSecretTokenHeader(req) || (typeof req.body?.privateToken === "string" ? req.body.privateToken.trim() : "");
    if (tok) {
      const payload = verifySignedTokenPayload(tok, "p");
      const sJti = payload?.jti || tok;
      activeSecretTokens.delete(sJti);
      revokeJti(sJti);
      closeSecretStreamsForJti(sJti, "Secret Vault locked.");
      appendAuditLog(req, "session_locked", "secret", "success", "Secret Vault locked.");
    }
    return res.json({ success: true, message: "Secret Vault locked." });
  });

  app.post("/api/vault/private-folder/stream-ticket", requireVaultAuth, requireVaultAdmin, requireSecretVaultAuth, (req, res) => {
    const vaultJti = (req as any).vaultSession.jti as string;
    const secretJti = (req as any).secretVaultJti as string;
    const ticket = issueSecretStreamTicket(vaultJti, secretJti, Date.now());
    return res.json({ success: true, ticket, expiresIn: Math.round(STREAM_TICKET_TTL_MS / 1000) });
  });

  app.get("/api/vault/private-folder/events", (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    const now = Date.now();
    const ticket = typeof req.query.ticket === "string" ? req.query.ticket.trim() : "";
    const payload = ticket ? verifySignedTokenPayload(ticket, "pt") : null;

    if (
      !payload || !payload.vJti || !payload.pJti || now >= payload.exp ||
      isJtiRevoked(payload.vJti, now) || isJtiRevoked(payload.pJti, now)
    ) {
      return sendVaultError(res, 401, "SECRET_VAULT_LOCKED", "Valid Secret Vault stream ticket required.");
    }

    const localMeta = secretStreamTickets.get(payload.jti);
    const withinGrace = !localMeta?.usedAt || now - localMeta.usedAt <= TICKET_GRACE_WINDOW_MS;
    if (!withinGrace) {
      secretStreamTickets.delete(payload.jti);
      return sendVaultError(res, 401, "SECRET_VAULT_LOCKED", "Stream ticket expired.");
    }

    const existingVault = activeTokens.get(payload.vJti);
    const existingSecret = activeSecretTokens.get(payload.pJti);
    if (existingVault?.role === "viewer" || (payload.role && payload.role !== "admin")) {
      secretStreamTickets.delete(payload.jti);
      return sendVaultError(res, 403, "ADMIN_REQUIRED", "Administrator access is required for Secret Vault.");
    }
    if ((existingVault && now >= existingVault.expiresAt) || (existingSecret && now >= existingSecret.expiresAt)) {
      secretStreamTickets.delete(payload.jti);
      return sendVaultError(res, 401, "SECRET_VAULT_LOCKED", "Secret Vault session expired.");
    }

    const vExp = existingVault ? existingVault.expiresAt : now + getMainTimeoutMs();
    const sExp = existingSecret ? existingSecret.expiresAt : now + getSecretTimeoutMs();
    if (!existingVault) {
      activeTokens.set(payload.vJti, {
        jti: payload.vJti,
        scope: "main",
        role: "admin",
        createdAt: payload.iat,
        lastActiveAt: now,
        expiresAt: vExp,
        ipMasked: maskIp(getClientIp(req)),
        device: summarizeDevice(req)
      });
    }
    if (!existingSecret) {
      activeSecretTokens.set(payload.pJti, {
        jti: payload.pJti,
        scope: "secret",
        vaultJti: payload.vJti,
        createdAt: payload.iat,
        lastActiveAt: now,
        expiresAt: sExp,
        ipMasked: maskIp(getClientIp(req)),
        device: summarizeDevice(req)
      });
    }
    if (!localMeta?.usedAt) {
      secretStreamTickets.set(payload.jti, {
        vaultJti: payload.vJti,
        secretJti: payload.pJti,
        expiresAt: Math.min(payload.exp, now + TICKET_GRACE_WINDOW_MS),
        usedAt: now
      });
    } else {
      secretStreamTickets.delete(payload.jti);
    }

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.setHeader("Content-Encoding", "identity");
    res.flushHeaders?.();

    const vaultJti = payload.vJti;
    const secretJti = payload.pJti;
    secretSseClients.set(res, { vaultJti, secretJti, vaultExpiresAt: vExp, secretExpiresAt: sExp });
    const lastRev = parseLastEventRevision(req);
    const replayed = replayMissedSseEvents(res, secretSseReplayBuffer, lastRev);

    res.write("retry: 2000\n\n");
    res.write(
      `id: ${secretRevision}\nevent: connected\ndata: ${JSON.stringify({
        status: "connected",
        revision: secretRevision,
        replayedCount: replayed >= 0 ? replayed : 0,
        needsFullSync: replayed < 0 || (lastRev > 0 && lastRev < secretRevision && replayed === 0),
        expiresAt: sExp,
        expiresIn: Math.max(0, Math.round((sExp - now) / 1000)),
        timestamp: now
      })}\n\n`
    );
    flushSseResponse(res);

    const keepAlive = setInterval(() => {
      const vSess = activeTokens.get(vaultJti);
      const sSess = activeSecretTokens.get(secretJti);
      const ts = Date.now();
      if (!vSess || ts >= vSess.expiresAt + SERVER_SESSION_GRACE_MS || !sSess || ts >= sSess.expiresAt + SERVER_SESSION_GRACE_MS || isJtiRevoked(vaultJti, ts) || isJtiRevoked(secretJti, ts)) {
        clearInterval(keepAlive);
        closeSecretSseClient(res, "Secret Vault session expired.");
        return;
      }
      try {
        res.write(`:keepalive ${ts}\n\n`);
        flushSseResponse(res);
      } catch {
        clearInterval(keepAlive);
        secretSseClients.delete(res);
      }
    }, 15000);

    req.on("close", () => {
      clearInterval(keepAlive);
      secretSseClients.delete(res);
    });
  });

  app.post("/api/vault/private-folder/change-password", requireVaultAuth, requireVaultAdmin, requireSecretVaultAuth, async (req, res) => {
    try {
      const { currentPassword, newPassword } = parseVaultRequestBody(req);
      const normalizedCurrent = normalizePasswordInput(String(currentPassword || ""));
      const normalizedNew = normalizePasswordInput(String(newPassword || ""));
      if (!normalizedCurrent) return sendVaultError(res, 400, "PASSWORD_REQUIRED", "Current Secret Vault password is required.");
      if (normalizedNew.length < 8) return sendVaultError(res, 400, "WEAK_PASSWORD", "New password must be at least 8 characters long.");
      if (!(await verifySecretVaultPasswordAsync(normalizedCurrent))) {
        appendAuditLog(req, "password_change_failed", "secret", "failure", "Incorrect current Secret Vault password supplied.");
        return sendVaultError(res, 401, "INVALID_PRIVATE_PASSWORD", "Current Secret Vault password is incorrect.");
      }
      if (await verifyMainVaultPasswordAsync(normalizedNew)) {
        return sendVaultError(res, 400, "PASSWORD_REUSE_BLOCKED", "Secret Vault password must be different from the Main Vault password.");
      }

      saveSecretAuthData({
        ...hashPasswordScrypt(normalizedNew),
        lastUpdated: new Date().toISOString(),
        userUpdated: true
      });
      for (const [client] of secretSseClients.entries()) closeSecretSseClient(client, "Secret Vault password changed.");
      activeSecretTokens.clear();
      secretStreamTickets.clear();
      appendAuditLog(req, "password_changed", "secret", "warning", "Secret Vault password changed; sessions locked.");

      return res.json({ success: true, message: "Secret Vault password updated. Unlock with your new password." });
    } catch {
      return sendVaultError(res, 500, "CHANGE_PASSWORD_ERROR", "Could not update Secret Vault password.");
    }
  });

  // Register Secret Vault CRUD (Strictly Dual-Layer & Admin-Only)
  registerVaultCrudRoutes({
    prefix: "/api/vault/private-folder",
    scope: "secret",
    middlewares: [requireVaultAuth, requireVaultAdmin, requireSecretVaultAuth],
    writeMiddlewares: [requireVaultAuth, requireVaultAdmin, requireSecretVaultAuth],
    defaultFolder: DEFAULT_SECRET_FOLDER,
    loadItems: loadSecretItems,
    saveItems: saveSecretItems,
    loadFolders: loadSecretFolders,
    saveFolders: saveSecretFolders,
    getRevision: () => secretRevision,
    resolveSafePath: resolveSafeSecretFilePath,
    isProtectedDefault: true
  });
}

// Standalone Express app factory for serverless environments
export function createVaultApp(): express.Application {
  const vaultApp = express();
  vaultApp.use(express.json({ limit: "75mb" }));
  vaultApp.use(express.urlencoded({ limit: "75mb", extended: true }));
  vaultApp.use(express.text({ type: "text/plain", limit: "1mb" }));

  vaultApp.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err) {
      const isTooLarge = err.type === "entity.too.large" || err.status === 413;
      const status = isTooLarge
        ? 413
        : typeof err.status === "number" && err.status >= 400 && err.status < 500
          ? err.status
          : 400;
      return sendVaultError(
        res,
        status,
        isTooLarge ? "PAYLOAD_TOO_LARGE" : "INVALID_PAYLOAD",
        isTooLarge
          ? "Upload payload exceeds the server request limit. Larger files should upload in chunks."
          : "Invalid request payload. Please try again."
      );
    }
    return next();
  });

  registerVaultRoutes(vaultApp);

  vaultApp.all("/api/vault/*", (req, res) => {
    return sendVaultError(res, 404, "ENDPOINT_NOT_FOUND", `Vault endpoint '${req.method} ${req.path}' not found.`);
  });

  return vaultApp;
}

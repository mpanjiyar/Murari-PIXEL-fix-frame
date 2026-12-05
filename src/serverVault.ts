import express from "express";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import net from "net";
import { INITIAL_KNOWLEDGE_DOCS, KNOWLEDGE_BASE_FOLDERS } from "./data/vaultKnowledgeBase.js";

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
    throw new Error("Could not load Google verification certificates.");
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
    const certs = await getGooglePublicCerts();
    const certPem = certs[header.kid];
    if (!certPem) {
      cachedGoogleCerts = null;
      const freshCerts = await getGooglePublicCerts();
      if (!freshCerts[header.kid]) return { valid: false, reason: "unknown_kid" };
      const verifiedRetry = crypto
        .createVerify("RSA-SHA256")
        .update(`${headerB64}.${payloadB64}`)
        .verify(freshCerts[header.kid], Buffer.from(sigB64, "base64url"));
      if (!verifiedRetry) return { valid: false, reason: "bad_signature" };
    } else {
      const verified = crypto
        .createVerify("RSA-SHA256")
        .update(`${headerB64}.${payloadB64}`)
        .verify(certPem, Buffer.from(sigB64, "base64url"));
      if (!verified) return { valid: false, reason: "bad_signature" };
    }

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

export interface VaultFolder {
  id: string;
  name: string;
  color?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface VaultItem {
  id: string;
  name: string;
  description: string;
  category: string;
  fileType: 'text' | 'pdf' | 'doc' | 'docx' | 'xls' | 'xlsx' | 'zip' | 'jpg' | 'jpeg' | 'png' | 'webp' | 'other';
  originalFileName?: string;
  storedFileName?: string;
  mimeType?: string;
  content?: string;
  links?: Array<{ title: string; url: string; status?: 'valid' | 'invalid' | 'warning' }>;
  sizeBytes: number;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  folder?: string;
  fileDataUrl?: string;
  isProtected?: boolean;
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

const PRIMARY_VAULT_DIR = path.resolve(process.cwd(), "vault_data");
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
        // Ignore individual file copy failure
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
    // Read-only deployment filesystem (e.g. serverless): seed /tmp from bundled vault_data so all existing files remain visible
    try {
      copyDirRecursiveSync(PRIMARY_VAULT_DIR, FALLBACK_VAULT_DIR);
      return FALLBACK_VAULT_DIR;
    } catch {
      return PRIMARY_VAULT_DIR;
    }
  }
}

const VAULT_DIR = resolveActiveVaultDir();
const FILES_DIR = path.resolve(VAULT_DIR, "files");
const AUTH_FILE = path.resolve(VAULT_DIR, "vault_auth.json");
const ITEMS_FILE = path.resolve(VAULT_DIR, "vault_items.json");
const FOLDERS_FILE = path.resolve(VAULT_DIR, "vault_folders.json");
const RESTORE_MARKER_FILE = path.resolve(VAULT_DIR, ".vault_kb_restored_v2");

// Completely isolated Private Folder storage paths
const PRIVATE_FILES_DIR = path.resolve(VAULT_DIR, "private_files");
const PRIVATE_AUTH_FILE = path.resolve(VAULT_DIR, "private_folder_auth.json");
const PRIVATE_ITEMS_FILE = path.resolve(VAULT_DIR, "private_folder_items.json");
const PRIVATE_FOLDERS_FILE = path.resolve(VAULT_DIR, "private_folder_folders.json");

const DEFAULT_PRIVATE_SUBFOLDER = "General Private";

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, keylen: 64 };
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB
const MAX_INLINE_TEXT_BYTES = 2 * 1024 * 1024; // 2 MB UTF-8 inline preview/editor cap
const STREAM_TICKET_TTL_MS = 30 * 1000; // 30 seconds single-use SSE stream ticket
const TEXT_EXTENSIONS = new Set([
  "txt", "md", "markdown", "log", "json", "csv", "ini", "cfg", "conf",
  "xml", "yaml", "yml", "bat", "cmd", "ps1", "sh", "sql", "env"
]);

function isTextUpload(ext: string, mimeType?: string): boolean {
  if (TEXT_EXTENSIONS.has(ext.toLowerCase())) return true;
  if (typeof mimeType === "string") {
    const lower = mimeType.toLowerCase();
    if (lower.startsWith("text/") || lower === "application/json" || lower === "application/xml") {
      return true;
    }
  }
  return false;
}

function hydrateTextItemContent(item: VaultItem, resolveFn: (storedFileName: string) => string | null): VaultItem {
  const extFromName = path.extname(path.basename(item.originalFileName || item.storedFileName || "")).toLowerCase().replace(".", "");
  const shouldBeText = item.fileType === "text" || isTextUpload(extFromName, item.mimeType);
  if (!shouldBeText) return item;

  let nextItem = item.fileType === "text" ? item : { ...item, fileType: "text" as const };
  if (typeof nextItem.content === "string") {
    return nextItem;
  }

  if (nextItem.storedFileName) {
    const filePath = resolveFn(nextItem.storedFileName);
    if (filePath && fs.existsSync(filePath)) {
      try {
        const stat = fs.statSync(filePath);
        if (stat.size <= MAX_INLINE_TEXT_BYTES) {
          const decoded = fs.readFileSync(filePath, "utf-8");
          return { ...nextItem, content: decoded };
        }
      } catch {
        // Keep item metadata if file cannot be decoded as text
      }
    }
  }
  return nextItem;
}

// Active session maps keyed by token JTI (with sliding idle expiry & stateless HMAC fallback across instances/restarts)
const activeTokens = new Map<string, { createdAt: number; expiresAt: number }>();
const TOKEN_TTL_MS = 5 * 60 * 1000; // 5 minutes idle session timeout

// Independent Private Folder session maps keyed by private JTI and bound to parent Vault JTI
const activePrivateTokens = new Map<string, { vaultJti: string; createdAt: number; expiresAt: number }>();

// Explicit logout / lock revocation set: jti -> revokedUntilMs
const revokedJtis = new Map<string, number>();

// Short-lived SSE stream ticket cache (tracks StrictMode double-mount grace window)
const vaultStreamTickets = new Map<string, { vaultJti: string; expiresAt: number; usedAt?: number }>();
const privateStreamTickets = new Map<string, { vaultJti: string; privateJti: string; expiresAt: number; usedAt?: number }>();

// Fallback ephemeral secret only used if neither VAULT_SESSION_SECRET nor auth hashes exist yet
const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString("hex");

// Monotonic sync revision counters
let vaultRevision = 1;
let privateRevision = 1;

// Strictly isolated SSE client maps for real-time synchronization (keyed by Response -> session JTIs)
const sseClients = new Map<express.Response, { vaultJti: string }>();
const privateSseClients = new Map<express.Response, { vaultJti: string; privateJti: string }>();

// Silent per-client progressive pacing state (slows brute-force silently without visible lockout messages)
const authRateLimitMap = new Map<string, { attempts: number; lastAttemptAt: number }>();
const privateAuthRateLimitMap = new Map<string, { attempts: number; lastAttemptAt: number }>();
const RATE_WINDOW_RESET_MS = 2 * 60 * 1000; // Reset failure counter after 2 minutes of inactivity
const TICKET_GRACE_WINDOW_MS = 5000; // Brief StrictMode double-mount grace window
const INVALID_PASSWORD_MESSAGE = "Incorrect Password. Please Try Again.";

function computeSilentAuthDelayMs(failedAttempts: number): number {
  if (failedAttempts <= 2) return 0;
  return Math.min(900, (failedAttempts - 2) * 180);
}

// Write-through in-memory caches with mtime freshness checks so multi-worker updates are never stale
let cachedVaultItems: VaultItem[] | null = null;
let cachedVaultItemsMtime = 0;
let cachedVaultFolders: VaultFolder[] | null = null;
let cachedVaultFoldersMtime = 0;
let cachedPrivateItems: VaultItem[] | null = null;
let cachedPrivateItemsMtime = 0;
let cachedPrivateFolders: VaultFolder[] | null = null;
let cachedPrivateFoldersMtime = 0;
let cachedVaultAuth: VaultAuthData | null = null;
let cachedVaultAuthMtime = -1;
let cachedPrivateAuth: VaultAuthData | null = null;
let cachedPrivateAuthMtime = -1;

// Short-lived mutation idempotency cache (prevents duplicate records on retries / double clicks)
const IDEMPOTENCY_TTL_MS = 60 * 1000;
const mutationIdempotencyCache = new Map<string, { status: number; body: Record<string, unknown>; expiresAt: number }>();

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

function storeIdempotentResponse(
  scopeKey: string,
  req: express.Request,
  status: number,
  body: Record<string, unknown>
): void {
  const reqId = getNormalizedClientRequestId(req);
  if (!reqId) return;
  mutationIdempotencyCache.set(`${scopeKey}:${reqId}`, {
    status,
    body,
    expiresAt: Date.now() + IDEMPOTENCY_TTL_MS
  });
}

function getFileMtimeMs(filePath: string): number {
  try {
    return fs.statSync(filePath).mtimeMs;
  } catch {
    return 0;
  }
}

function getClientIp(req: express.Request): string {
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff.trim()) {
    return xff.split(",")[0].trim();
  }
  if (Array.isArray(xff) && xff.length > 0 && xff[0]) {
    return xff[0].split(",")[0].trim();
  }
  return String(req.ip || req.socket.remoteAddress || "client_default");
}

// Scoped rate-limit key so different devices behind the same NAT/Cloud Run proxy do not lock each other out
function getAuthRateLimitKey(req: express.Request, prefix?: string): string {
  const ip = getClientIp(req);
  const ua = typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : "unknown";
  const uaHash = crypto.createHash("sha256").update(ua).digest("hex").slice(0, 10);
  return prefix ? `${prefix}:${ip}:${uaHash}` : `${ip}:${uaHash}`;
}

function ensureDirectories(): void {
  if (!fs.existsSync(VAULT_DIR)) {
    fs.mkdirSync(VAULT_DIR, { recursive: true });
  }
  if (!fs.existsSync(FILES_DIR)) {
    fs.mkdirSync(FILES_DIR, { recursive: true });
  }
  if (!fs.existsSync(PRIVATE_FILES_DIR)) {
    fs.mkdirSync(PRIVATE_FILES_DIR, { recursive: true });
  }
}

function getBackupPath(filePath: string): string {
  return filePath.endsWith(".json")
    ? filePath.replace(/\.json$/, ".backup.json")
    : `${filePath}.backup`;
}

// Crash-safe atomic JSON writer (temp file + rename + optional safety backup) to prevent corruption/data loss
function atomicWriteJson(filePath: string, data: unknown, writeBackup = false): void {
  ensureDirectories();
  const dir = path.dirname(filePath);
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`);
  const payload = JSON.stringify(data, null, 2);
  fs.writeFileSync(tmpPath, payload, "utf-8");
  fs.renameSync(tmpPath, filePath);

  if (writeBackup) {
    try {
      const backupPath = getBackupPath(filePath);
      const backupTmp = path.join(dir, `.${path.basename(backupPath)}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`);
      fs.writeFileSync(backupTmp, payload, "utf-8");
      fs.renameSync(backupTmp, backupPath);
    } catch {
      // Non-fatal backup write warning
    }
  }
}

// Read JSON safely with automatic recovery from .backup.json if primary file is ever damaged
function readJsonWithBackup<T>(filePath: string): { data: T | null; existed: boolean; recoveredFromBackup: boolean } {
  const backupPath = getBackupPath(filePath);
  const primaryExists = fs.existsSync(filePath);
  if (primaryExists) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf-8")) as T;
      return { data: parsed, existed: true, recoveredFromBackup: false };
    } catch (err) {
      console.warn(`[Vault] Primary JSON unreadable for ${path.basename(filePath)}, attempting backup recovery:`, err);
    }
  }
  if (fs.existsSync(backupPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(backupPath, "utf-8")) as T;
      return { data: parsed, existed: true, recoveredFromBackup: true };
    } catch (err) {
      console.warn(`[Vault] Backup JSON unreadable for ${path.basename(filePath)}:`, err);
    }
  }
  return { data: null, existed: primaryExists, recoveredFromBackup: false };
}

// Normalize password input: strip invisible zero-width/BOM chars often pasted from mobile/notes and normalize Unicode NFC
function normalizePasswordInput(raw: string): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, "")
    .replace(/\u00A0/g, " ")
    .normalize("NFC")
    .trim();
}

// Build ordered verification candidates that preserve exact/NFC input first and tolerate mobile smart punctuation as fallback
function buildPasswordVerificationCandidates(raw: string): string[] {
  if (typeof raw !== "string") return [];
  const candidates: string[] = [];
  const pushUnique = (val: string) => {
    if (val && !candidates.includes(val)) {
      candidates.push(val);
    }
  };
  const normalized = normalizePasswordInput(raw);
  pushUnique(normalized);
  if (raw !== normalized) {
    pushUnique(raw);
  }
  const mobileNormalized = normalized
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .normalize("NFKC")
    .trim();
  pushUnique(mobileNormalized);
  return candidates;
}

// Safely parse JSON / text/plain JSON / form-encoded request bodies across Express, proxies, and serverless runtimes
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
      if (parsed && typeof parsed === "object") {
        return parsed as Record<string, any>;
      }
    } catch {
      // fall through to URL-encoded parser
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
      // ignore malformed form body
    }
  }
  return {};
}

// Cryptographic password hashing using salted scrypt
function hashPassword(password: string, salt?: string): { salt: string; hash: string } {
  const actualSalt = salt || crypto.randomBytes(16).toString("hex");
  const derivedKey = crypto.scryptSync(
    password,
    actualSalt,
    SCRYPT_PARAMS.keylen,
    { N: SCRYPT_PARAMS.N, r: SCRYPT_PARAMS.r, p: SCRYPT_PARAMS.p }
  );
  return {
    salt: actualSalt,
    hash: derivedKey.toString("hex")
  };
}

function verifyPasswordHash(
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

function verifyPasswordHashAsync(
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

function loadLegacySnapshotAuthEntry(fileName: "vault_auth.json" | "private_folder_auth.json"): StoredPasswordHash | null {
  try {
    const snapPath = path.resolve(PRIMARY_VAULT_DIR, ".backups", "pre_rebuild_snapshot", fileName);
    if (!fs.existsSync(snapPath)) return null;
    const data = JSON.parse(fs.readFileSync(snapPath, "utf-8")) as Partial<VaultAuthData>;
    if (
      data &&
      typeof data.salt === "string" &&
      typeof data.hash === "string" &&
      data.salt.length >= 16 &&
      data.hash.length >= 64
    ) {
      return { salt: data.salt, hash: data.hash, ...(data.params ? { params: data.params } : {}) };
    }
  } catch {
    // ignore missing or unreadable snapshot
  }
  return null;
}

const LEGACY_VAULT_SNAPSHOT_HASH = loadLegacySnapshotAuthEntry("vault_auth.json");
const LEGACY_PRIVATE_SNAPSHOT_HASH = loadLegacySnapshotAuthEntry("private_folder_auth.json");

function timingSafeStringEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a).digest();
  const hashB = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function collectNormalizedEnvSecrets(candidates: Array<string | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  const pushUnique = (val: string) => {
    if (val && !seen.has(val)) {
      seen.add(val);
      result.push(val);
    }
  };
  for (const raw of candidates) {
    if (typeof raw !== "string") continue;
    const normalized = normalizePasswordInput(raw);
    pushUnique(normalized);
    if (raw !== normalized) {
      pushUnique(raw);
    }
    // Also tolerate values accidentally pasted with surrounding quotes in cloud secret managers
    if (
      normalized.length >= 2 &&
      ((normalized.startsWith('"') && normalized.endsWith('"')) ||
        (normalized.startsWith("'") && normalized.endsWith("'")))
    ) {
      const unquoted = normalizePasswordInput(normalized.slice(1, -1));
      pushUnique(unquoted);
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

function getConfiguredEnvPrivatePasswords(): string[] {
  return collectNormalizedEnvSecrets([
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
  cachedVaultAuthMtime = getFileMtimeMs(AUTH_FILE);
}

function savePrivateAuthData(authData: VaultAuthData): void {
  atomicWriteJson(PRIVATE_AUTH_FILE, authData, true);
  cachedPrivateAuth = authData;
  cachedPrivateAuthMtime = getFileMtimeMs(PRIVATE_AUTH_FILE);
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

// Synchronize configured server env password into salted scrypt auth file ONLY when uninitialized or not explicitly user-updated.
// Preserves prior salted hash in previousHashes so neither previously saved credentials nor configured env secrets break across restarts.
function syncConfiguredEnvAuthHashes(): void {
  try {
    const primaryVaultEnv = getConfiguredEnvVaultPassword();
    if (primaryVaultEnv) {
      const existingVault = loadStoredAuthData();
      if (!existingVault || existingVault.userUpdated !== true) {
        const matchesExisting =
          existingVault && verifyPasswordHash(primaryVaultEnv, existingVault.salt, existingVault.hash, existingVault.params);
        if (!matchesExisting) {
          const { salt, hash } = hashPassword(primaryVaultEnv);
          const previousHashes = existingVault ? collectPreviousHashes(existingVault) : undefined;
          saveVaultAuthData({
            salt,
            hash,
            algorithm: "scrypt",
            params: SCRYPT_PARAMS,
            lastUpdated: new Date().toISOString(),
            userUpdated: false,
            ...(previousHashes && previousHashes.length > 0 ? { previousHashes } : {})
          });
        }
      }
    }
  } catch {
    // Non-fatal on read-only filesystems
  }

  try {
    const primaryPrivateEnv = getConfiguredEnvPrivatePassword();
    if (primaryPrivateEnv) {
      const existingPriv = loadStoredPrivateFolderAuthData();
      if (!existingPriv || existingPriv.userUpdated !== true) {
        const matchesExisting =
          existingPriv && verifyPasswordHash(primaryPrivateEnv, existingPriv.salt, existingPriv.hash, existingPriv.params);
        if (!matchesExisting) {
          const { salt, hash } = hashPassword(primaryPrivateEnv);
          const previousHashes = existingPriv ? collectPreviousHashes(existingPriv) : undefined;
          savePrivateAuthData({
            salt,
            hash,
            algorithm: "scrypt",
            params: SCRYPT_PARAMS,
            lastUpdated: new Date().toISOString(),
            userUpdated: false,
            ...(previousHashes && previousHashes.length > 0 ? { previousHashes } : {})
          });
        }
      }
    }
  } catch {
    // Non-fatal on read-only filesystems
  }
}

function getConfiguredEnvVaultPassword(): string {
  return getConfiguredEnvVaultPasswords()[0] || "";
}

function getConfiguredEnvPrivatePassword(): string {
  return getConfiguredEnvPrivatePasswords()[0] || "";
}

// Load Vault auth hash strictly from vault_auth.json (with mtime cache & automatic backup recovery)
function loadStoredAuthData(): VaultAuthData | null {
  const diskMtime = getFileMtimeMs(AUTH_FILE);
  if (cachedVaultAuth && diskMtime > 0 && diskMtime === cachedVaultAuthMtime) {
    return cachedVaultAuth;
  }
  ensureDirectories();
  const { data, recoveredFromBackup } = readJsonWithBackup<VaultAuthData>(AUTH_FILE);
  if (
    data &&
    typeof data.salt === "string" &&
    typeof data.hash === "string" &&
    data.salt.length >= 16 &&
    data.hash.length >= 64
  ) {
    if (recoveredFromBackup) {
      try {
        atomicWriteJson(AUTH_FILE, data, false);
      } catch {
        // ignore restore write failure
      }
    }
    cachedVaultAuth = data;
    cachedVaultAuthMtime = getFileMtimeMs(AUTH_FILE);
    return data;
  }
  cachedVaultAuth = null;
  cachedVaultAuthMtime = diskMtime;
  return null;
}

function isVaultAuthInitialized(): boolean {
  return Boolean(getConfiguredEnvVaultPasswords().length > 0 || loadStoredAuthData());
}

async function verifyCandidateAgainstHashEntryAsync(
  candidates: string[],
  entry: StoredPasswordHash
): Promise<boolean> {
  for (const candidate of candidates) {
    if (await verifyPasswordHashAsync(candidate, entry.salt, entry.hash, entry.params)) {
      return true;
    }
  }
  return false;
}

async function verifyVaultPasscodeAsync(candidatePassword: string): Promise<boolean> {
  if (typeof candidatePassword !== "string") return false;
  const candidates = buildPasswordVerificationCandidates(candidatePassword);
  if (candidates.length === 0) return false;

  // Fast path (<1ms, non-blocking): check configured server Vault password secrets first
  const envPasswords = getConfiguredEnvVaultPasswords();
  for (const envPassword of envPasswords) {
    for (const candidate of candidates) {
      if (timingSafeStringEqual(candidate, envPassword)) {
        return true;
      }
    }
  }

  const authData = loadStoredAuthData();
  const checkedKeys = new Set<string>();
  const checkEntry = async (entry: StoredPasswordHash | null | undefined): Promise<boolean> => {
    if (!entry || typeof entry.salt !== "string" || typeof entry.hash !== "string") return false;
    const key = `${entry.salt}:${entry.hash}`;
    if (checkedKeys.has(key)) return false;
    checkedKeys.add(key);
    return verifyCandidateAgainstHashEntryAsync(candidates, entry);
  };

  if (authData) {
    if (await checkEntry(authData)) return true;
    if (!authData.userUpdated && Array.isArray(authData.previousHashes)) {
      for (const prev of authData.previousHashes) {
        if (await checkEntry(prev)) return true;
      }
    }
  }

  // Fallback to original pre-rebuild snapshot hash ONLY if user has not explicitly changed password in-app
  if (!authData?.userUpdated && LEGACY_VAULT_SNAPSHOT_HASH) {
    if (await checkEntry(LEGACY_VAULT_SNAPSHOT_HASH)) return true;
  }

  return false;
}

// Independent Private Folder Auth Helpers (strictly isolated from Vault password)
function loadStoredPrivateFolderAuthData(): VaultAuthData | null {
  const diskMtime = getFileMtimeMs(PRIVATE_AUTH_FILE);
  if (cachedPrivateAuth && diskMtime > 0 && diskMtime === cachedPrivateAuthMtime) {
    return cachedPrivateAuth;
  }
  ensureDirectories();
  const { data, recoveredFromBackup } = readJsonWithBackup<VaultAuthData>(PRIVATE_AUTH_FILE);
  if (
    data &&
    typeof data.salt === "string" &&
    typeof data.hash === "string" &&
    data.salt.length >= 16 &&
    data.hash.length >= 64
  ) {
    if (recoveredFromBackup) {
      try {
        atomicWriteJson(PRIVATE_AUTH_FILE, data, false);
      } catch {
        // ignore restore write failure
      }
    }
    cachedPrivateAuth = data;
    cachedPrivateAuthMtime = getFileMtimeMs(PRIVATE_AUTH_FILE);
    return data;
  }
  cachedPrivateAuth = null;
  cachedPrivateAuthMtime = diskMtime;
  return null;
}

function isPrivateFolderAuthInitialized(): boolean {
  return Boolean(loadStoredPrivateFolderAuthData() || getConfiguredEnvPrivatePasswords().length > 0);
}

async function verifyPrivateFolderPasscodeAsync(candidatePassword: string): Promise<boolean> {
  if (typeof candidatePassword !== "string") return false;
  const candidates = buildPasswordVerificationCandidates(candidatePassword);
  if (candidates.length === 0) return false;

  // Fast path (<1ms, non-blocking): check configured server Private Folder password secrets first
  const envPrivatePws = getConfiguredEnvPrivatePasswords();
  for (const envPrivatePw of envPrivatePws) {
    for (const candidate of candidates) {
      if (timingSafeStringEqual(candidate, envPrivatePw)) {
        return true;
      }
    }
  }

  const authData = loadStoredPrivateFolderAuthData();
  const checkedKeys = new Set<string>();
  const checkEntry = async (entry: StoredPasswordHash | null | undefined): Promise<boolean> => {
    if (!entry || typeof entry.salt !== "string" || typeof entry.hash !== "string") return false;
    const key = `${entry.salt}:${entry.hash}`;
    if (checkedKeys.has(key)) return false;
    checkedKeys.add(key);
    return verifyCandidateAgainstHashEntryAsync(candidates, entry);
  };

  if (authData) {
    if (await checkEntry(authData)) return true;
    if (!authData.userUpdated && Array.isArray(authData.previousHashes)) {
      for (const prev of authData.previousHashes) {
        if (await checkEntry(prev)) return true;
      }
    }
  }

  if (!authData?.userUpdated && LEGACY_PRIVATE_SNAPSHOT_HASH) {
    if (await checkEntry(LEGACY_PRIVATE_SNAPSHOT_HASH)) return true;
  }

  return false;
}

function normalizePrivateSubFolder(folder?: string): string {
  const trimmed = typeof folder === "string" ? folder.trim() : "";
  if (!trimmed || trimmed === "Private Folder") {
    return DEFAULT_PRIVATE_SUBFOLDER;
  }
  return trimmed;
}

// =========================================================================
// STATELESS HMAC-SHA256 SESSION TOKENS & STREAM TICKETS
// Works reliably across single-node Express, multi-instance Cloud Run, and serverless
// =========================================================================
interface SignedTokenPayload {
  typ: "v" | "p" | "vt" | "pt";
  jti: string;
  vJti?: string;
  pJti?: string;
  iat: number;
  exp: number;
  pv: string;
  ppv?: string;
}

function getVaultPasswordVersion(): string {
  const auth = loadStoredAuthData();
  const envPw = getConfiguredEnvVaultPassword();
  const seed = auth ? `${auth.salt}:${auth.hash}` : envPw ? `env:${envPw}` : "uninit";
  return crypto.createHash("sha256").update(seed).digest("hex").slice(0, 14);
}

function getPrivatePasswordVersion(): string {
  const auth = loadStoredPrivateFolderAuthData();
  const envPw = getConfiguredEnvPrivatePassword();
  const seed = auth ? `${auth.salt}:${auth.hash}` : envPw ? `env:${envPw}` : "uninit";
  return crypto.createHash("sha256").update(seed).digest("hex").slice(0, 14);
}

function getSessionSigningKey(): Buffer {
  const envSecret = process.env.VAULT_SESSION_SECRET || process.env.SESSION_SECRET;
  if (typeof envSecret === "string" && envSecret.trim().length >= 16) {
    return crypto.createHash("sha256").update(`tv-vault-sign-v1:${envSecret.trim()}`).digest();
  }
  const vaultAuth = loadStoredAuthData();
  const privAuth = loadStoredPrivateFolderAuthData();
  const material = [
    vaultAuth ? `${vaultAuth.salt}:${vaultAuth.hash}` : "",
    privAuth ? `${privAuth.salt}:${privAuth.hash}` : "",
    process.env.VAULT_PASSWORD || "",
    process.env.PIXELFIX_VAULT_PASSWORD || "",
    process.env.VAULT_INITIAL_PASSWORD || "",
    process.env.PRIVATE_FOLDER_PASSWORD || "",
    process.env.PIXELFIX_PRIVATE_FOLDER_PASSWORD || "",
    process.env.PIXELFIX_PROTECTED_FILE_PASSWORD || ""
  ]
    .filter(Boolean)
    .join("|");
  return crypto
    .createHash("sha256")
    .update(`tv-vault-sign-v1:${material || EPHEMERAL_FALLBACK_SECRET}`)
    .digest();
}

function signTokenPayload(payload: SignedTokenPayload): string {
  const body = Buffer.from(JSON.stringify(payload), "utf-8").toString("base64url");
  const sig = crypto.createHmac("sha256", getSessionSigningKey()).update(body).digest("base64url");
  return `tv1.${body}.${sig}`;
}

function verifySignedTokenPayload(rawToken: string, expectedType: SignedTokenPayload["typ"]): SignedTokenPayload | null {
  if (!rawToken || typeof rawToken !== "string" || !rawToken.startsWith("tv1.")) return null;
  const parts = rawToken.split(".");
  if (parts.length !== 3) return null;
  const [, body, providedSig] = parts;
  if (!body || !providedSig) return null;
  try {
    const expectedSig = crypto.createHmac("sha256", getSessionSigningKey()).update(body).digest("base64url");
    const bufA = Buffer.from(providedSig, "utf-8");
    const bufB = Buffer.from(expectedSig, "utf-8");
    if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
      return null;
    }
    const decoded = JSON.parse(Buffer.from(body, "base64url").toString("utf-8")) as SignedTokenPayload;
    if (!decoded || decoded.typ !== expectedType || typeof decoded.jti !== "string" || typeof decoded.exp !== "number") {
      return null;
    }
    if (decoded.pv !== getVaultPasswordVersion()) {
      return null;
    }
    if ((expectedType === "p" || expectedType === "pt") && decoded.ppv !== getPrivatePasswordVersion()) {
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
  revokedJtis.set(jti, Date.now() + TOKEN_TTL_MS * 2);
}

function issueVaultSessionToken(now = Date.now(), existingJti?: string): { token: string; jti: string; expiresAt: number } {
  const jti = existingJti || crypto.randomBytes(16).toString("hex");
  const expiresAt = now + TOKEN_TTL_MS;
  activeTokens.set(jti, { createdAt: now, expiresAt });
  const token = signTokenPayload({
    typ: "v",
    jti,
    iat: now,
    exp: expiresAt,
    pv: getVaultPasswordVersion()
  });
  return { token, jti, expiresAt };
}

function issuePrivateSessionToken(
  vaultJti: string,
  now = Date.now(),
  existingJti?: string
): { privateToken: string; jti: string; expiresAt: number } {
  const jti = existingJti || crypto.randomBytes(16).toString("hex");
  const expiresAt = now + TOKEN_TTL_MS;
  activePrivateTokens.set(jti, { vaultJti, createdAt: now, expiresAt });
  const privateToken = signTokenPayload({
    typ: "p",
    jti,
    vJti: vaultJti,
    iat: now,
    exp: expiresAt,
    pv: getVaultPasswordVersion(),
    ppv: getPrivatePasswordVersion()
  });
  return { privateToken, jti, expiresAt };
}

function issueVaultStreamTicket(vaultJti: string, now = Date.now()): string {
  const jti = crypto.randomBytes(12).toString("hex");
  const expiresAt = now + STREAM_TICKET_TTL_MS;
  vaultStreamTickets.set(jti, { vaultJti, expiresAt });
  return signTokenPayload({
    typ: "vt",
    jti,
    vJti: vaultJti,
    iat: now,
    exp: expiresAt,
    pv: getVaultPasswordVersion()
  });
}

function issuePrivateStreamTicket(vaultJti: string, privateJti: string, now = Date.now()): string {
  const jti = crypto.randomBytes(12).toString("hex");
  const expiresAt = now + STREAM_TICKET_TTL_MS;
  privateStreamTickets.set(jti, { vaultJti, privateJti, expiresAt });
  return signTokenPayload({
    typ: "pt",
    jti,
    vJti: vaultJti,
    pJti: privateJti,
    iat: now,
    exp: expiresAt,
    pv: getVaultPasswordVersion(),
    ppv: getPrivatePasswordVersion()
  });
}

function verifyVaultTokenString(rawToken: string, now = Date.now()): { valid: boolean; jti?: string; expiresAt?: number } {
  if (!rawToken) return { valid: false };
  const payload = verifySignedTokenPayload(rawToken, "v");
  if (!payload) return { valid: false };
  if (isJtiRevoked(payload.jti, now)) return { valid: false };

  const local = activeTokens.get(payload.jti);
  const effectiveExp = local ? Math.max(local.expiresAt, payload.exp) : payload.exp;
  if (now >= effectiveExp) {
    activeTokens.delete(payload.jti);
    return { valid: false };
  }

  const nextExp = now + TOKEN_TTL_MS;
  activeTokens.set(payload.jti, {
    createdAt: local?.createdAt || payload.iat,
    expiresAt: nextExp
  });
  return { valid: true, jti: payload.jti, expiresAt: nextExp };
}

function verifyPrivateTokenString(
  rawPrivateToken: string,
  expectedVaultJti: string,
  now = Date.now()
): { valid: boolean; jti?: string; expiresAt?: number } {
  if (!rawPrivateToken || !expectedVaultJti) return { valid: false };
  const payload = verifySignedTokenPayload(rawPrivateToken, "p");
  if (!payload || payload.vJti !== expectedVaultJti) return { valid: false };
  if (isJtiRevoked(payload.jti, now) || isJtiRevoked(expectedVaultJti, now)) return { valid: false };

  const local = activePrivateTokens.get(payload.jti);
  if (local && local.vaultJti !== expectedVaultJti) return { valid: false };
  const effectiveExp = local ? Math.max(local.expiresAt, payload.exp) : payload.exp;
  if (now >= effectiveExp) {
    activePrivateTokens.delete(payload.jti);
    return { valid: false };
  }

  const nextExp = now + TOKEN_TTL_MS;
  activePrivateTokens.set(payload.jti, {
    vaultJti: expectedVaultJti,
    createdAt: local?.createdAt || payload.iat,
    expiresAt: nextExp
  });
  return { valid: true, jti: payload.jti, expiresAt: nextExp };
}

function loadPrivateFolderItems(): VaultItem[] {
  const diskMtime = getFileMtimeMs(PRIVATE_ITEMS_FILE);
  if (cachedPrivateItems && diskMtime === cachedPrivateItemsMtime) {
    return cachedPrivateItems.map((it) => ({ ...it }));
  }
  ensureDirectories();
  const { data, recoveredFromBackup } = readJsonWithBackup<VaultItem[]>(PRIVATE_ITEMS_FILE);
  if (Array.isArray(data)) {
    const hydrated = data.map((it) => {
      const next = hydrateTextItemContent(it, resolveSafePrivateFilePath);
      return {
        ...next,
        folder: normalizePrivateSubFolder(next.folder)
      };
    });
    if (recoveredFromBackup) {
      atomicWriteJson(PRIVATE_ITEMS_FILE, hydrated, true);
    }
    cachedPrivateItems = hydrated;
    cachedPrivateItemsMtime = getFileMtimeMs(PRIVATE_ITEMS_FILE);
    return hydrated.map((it) => ({ ...it }));
  }
  cachedPrivateItems = [];
  cachedPrivateItemsMtime = diskMtime;
  return [];
}

function loadPrivateFolderFolders(existingItems?: VaultItem[]): VaultFolder[] {
  const diskMtime = getFileMtimeMs(PRIVATE_FOLDERS_FILE);
  if (cachedPrivateFolders && !existingItems && diskMtime === cachedPrivateFoldersMtime) {
    return cachedPrivateFolders.map((f) => ({ ...f }));
  }
  ensureDirectories();
  let folders: VaultFolder[] = [];
  let changed = false;

  const { data, existed, recoveredFromBackup } = readJsonWithBackup<VaultFolder[]>(PRIVATE_FOLDERS_FILE);
  if (Array.isArray(data)) {
    folders = data.filter((f) => f && typeof f.name === "string" && f.name.trim());
    if (recoveredFromBackup) changed = true;
  } else if (!existed) {
    changed = true;
  }

  if (!folders.some((f) => f.name === DEFAULT_PRIVATE_SUBFOLDER)) {
    folders.unshift({
      id: "pf_general",
      name: DEFAULT_PRIVATE_SUBFOLDER,
      color: "#F43F5E",
      createdAt: new Date().toISOString()
    });
    changed = true;
  }

  const items = existingItems || loadPrivateFolderItems();
  const known = new Set(folders.map((f) => f.name));
  for (const item of items) {
    const fName = normalizePrivateSubFolder(item.folder);
    if (!known.has(fName)) {
      known.add(fName);
      folders.push({
        id: `pf_auto_${crypto.randomBytes(3).toString("hex")}`,
        name: fName,
        color: "#F43F5E",
        createdAt: new Date().toISOString()
      });
      changed = true;
    }
  }

  if (changed) {
    atomicWriteJson(PRIVATE_FOLDERS_FILE, folders, true);
  }
  cachedPrivateFolders = folders.map((f) => ({ ...f }));
  cachedPrivateFoldersMtime = getFileMtimeMs(PRIVATE_FOLDERS_FILE);
  return cachedPrivateFolders.map((f) => ({ ...f }));
}

function savePrivateFolderFolders(folders: VaultFolder[]): number {
  atomicWriteJson(PRIVATE_FOLDERS_FILE, folders, true);
  cachedPrivateFolders = folders.map((f) => ({ ...f }));
  cachedPrivateFoldersMtime = getFileMtimeMs(PRIVATE_FOLDERS_FILE);
  privateRevision += 1;
  broadcastPrivateEvent("private:folders_sync", {
    revision: privateRevision,
    folders,
    timestamp: Date.now()
  });
  return privateRevision;
}

function savePrivateFolderItems(
  items: VaultItem[],
  delta?: { type: "upsert"; item: VaultItem } | { type: "delete"; id: string } | { type: "sync" }
): number {
  atomicWriteJson(PRIVATE_ITEMS_FILE, items, true);
  cachedPrivateItems = items.map((it) => ({ ...it }));
  cachedPrivateItemsMtime = getFileMtimeMs(PRIVATE_ITEMS_FILE);
  privateRevision += 1;
  const timestamp = Date.now();

  if (delta?.type === "upsert") {
    broadcastPrivateEvent("private:item_upsert", {
      revision: privateRevision,
      item: delta.item,
      timestamp
    });
  } else if (delta?.type === "delete") {
    broadcastPrivateEvent("private:item_delete", {
      revision: privateRevision,
      id: delta.id,
      timestamp
    });
  } else {
    broadcastPrivateEvent("private:items_sync", {
      revision: privateRevision,
      items,
      timestamp
    });
  }

  return privateRevision;
}

function resolveSafePrivateFilePath(storedFileName: string): string | null {
  if (!storedFileName || typeof storedFileName !== "string") return null;
  const baseName = path.basename(storedFileName);
  if (!baseName || baseName !== storedFileName || baseName.includes("..")) return null;
  const resolved = path.resolve(PRIVATE_FILES_DIR, baseName);
  if (!resolved.startsWith(PRIVATE_FILES_DIR + path.sep)) return null;
  return resolved;
}

function flushSseResponse(client: express.Response): void {
  try {
    if (typeof (client as any).flush === "function") {
      (client as any).flush();
    }
  } catch {
    // ignore flush errors
  }
}

function broadcastPrivateEvent(eventType: string, data: unknown) {
  const payload = `event: ${eventType}\ndata: ${JSON.stringify(data)}\n\n`;
  const now = Date.now();
  for (const [client, meta] of privateSseClients.entries()) {
    // Only push to clients whose Private & Vault sessions are still valid
    const privSess = activePrivateTokens.get(meta.privateJti);
    const vaultSess = activeTokens.get(meta.vaultJti);
    if (
      !privSess ||
      privSess.vaultJti !== meta.vaultJti ||
      !vaultSess ||
      now >= privSess.expiresAt ||
      now >= vaultSess.expiresAt ||
      isJtiRevoked(meta.privateJti, now) ||
      isJtiRevoked(meta.vaultJti, now)
    ) {
      closePrivateSseClient(client, "Private session expired");
      continue;
    }
    try {
      client.write(payload);
      flushSseResponse(client);
    } catch {
      privateSseClients.delete(client);
    }
  }
}

function closePrivateSseClient(client: express.Response, reason: string) {
  try {
    client.write(`event: private_locked\ndata: ${JSON.stringify({ reason, timestamp: Date.now() })}\n\n`);
    client.end();
  } catch {
    // ignore closed socket
  }
  privateSseClients.delete(client);
}

function closeVaultSseClient(client: express.Response, reason: string) {
  try {
    client.write(`event: session_locked\ndata: ${JSON.stringify({ reason, timestamp: Date.now() })}\n\n`);
    client.end();
  } catch {
    // ignore closed socket
  }
  sseClients.delete(client);
}

function closePrivateStreamsForJti(privateJti: string, reason: string): void {
  for (const [client, meta] of privateSseClients.entries()) {
    if (meta.privateJti === privateJti) {
      closePrivateSseClient(client, reason);
    }
  }
}

function closeAllStreamsForVaultJti(vaultJti: string, reason: string): void {
  for (const [client, meta] of sseClients.entries()) {
    if (meta.vaultJti === vaultJti) {
      closeVaultSseClient(client, reason);
    }
  }
  for (const [client, meta] of privateSseClients.entries()) {
    if (meta.vaultJti === vaultJti) {
      closePrivateSseClient(client, reason);
    }
  }
}

function revokePrivateTokensForVaultSession(vaultJti: string, reason = "Vault session locked"): void {
  for (const [privJti, meta] of activePrivateTokens.entries()) {
    if (meta.vaultJti === vaultJti) {
      activePrivateTokens.delete(privJti);
      revokeJti(privJti);
      closePrivateStreamsForJti(privJti, reason);
    }
  }
}

// Strict Second-Layer Authentication Middleware for Private Folder endpoints
const requirePrivateFolderAuth: express.RequestHandler = (req, res, next) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.setHeader("Pragma", "no-cache");

  const vaultSession = (req as any).vaultSession as { isAuthorized: boolean; token?: string; jti?: string } | undefined;
  const privateTokenHeader = req.headers["x-private-folder-token"];
  const privateToken = typeof privateTokenHeader === "string" ? privateTokenHeader.trim() : "";

  if (!vaultSession?.isAuthorized || !vaultSession.jti || !privateToken) {
    return res.status(401).json({
      success: false,
      code: "PRIVATE_FOLDER_LOCKED",
      error: "Private Folder authentication required. Please enter the Private Folder password."
    });
  }

  const verified = verifyPrivateTokenString(privateToken, vaultSession.jti, Date.now());
  if (!verified.valid || !verified.jti) {
    return res.status(401).json({
      success: false,
      code: "PRIVATE_FOLDER_LOCKED",
      error: "Private Folder session expired. Please unlock the Private Folder again."
    });
  }

  (req as any).privateFolderToken = privateToken;
  (req as any).privateFolderJti = verified.jti;
  return next();
};

// Default seed items (preserved if vault_items.json does not exist yet)
const INITIAL_VAULT_ITEMS: VaultItem[] = [
  {
    id: "vault_doc_1",
    name: "PC Repair Diagnostic SOP & Flowchart",
    description: "Standard operating procedure for hardware diagnostics, RAM testing, thermal throttling inspection, and blue screen troubleshooting.",
    category: "Repair Notes",
    folder: "07 – Hardware Troubleshooting",
    fileType: "text",
    content: `# TechVanta — Diagnostic Standard Operating Procedure

1. Hardware Initial Inspection
- Inspect power supply rails (12V, 5V, 3.3V) with digital multimeter.
- Reseat memory modules (RAM) in alternating DIMM slots (A2/B2).
- Clean thermal compound on CPU/GPU and reapply high-performance paste.

2. Software & Storage Diagnostics
- Boot into WinPE live diagnostic USB.
- Run SMART health test for NVMe SSD and SATA drives.
- Run MemTest86 for 4 passes to ensure zero memory errors.

3. Clean OS Installation Steps
- Verify UEFI Secure Boot status.
- Load manufacturer chipset and graphics drivers.
- Install licensed productivity software suites.`,
    links: [
      {
        title: "Official MemTest86 Diagnostic USB Tool",
        url: "https://www.memtest86.com/download.htm",
        status: "valid"
      },
      {
        title: "TechVanta Essential Driver Repository (Google Drive)",
        url: "https://drive.google.com/drive/folders/1TechVantaDriverRepo",
        status: "valid"
      }
    ],
    sizeBytes: 885,
    createdAt: new Date(Date.now() - 3600000 * 48).toISOString(),
    updatedAt: new Date(Date.now() - 3600000 * 24).toISOString(),
    createdBy: "admin"
  },
  {
    id: "vault_doc_2",
    name: "Windows 11 Setup & Driver Repository Links",
    description: "Verified direct repository links for Intel, AMD, NVIDIA, Realtek audio, and network controller drivers.",
    category: "Drivers & Utilities",
    folder: "03 – Drivers",
    fileType: "text",
    content: `# Verified OEM Driver Download Portals

Always download official WHQL signed drivers. Never use third-party driver-pack utilities that bundle adware.

- Intel Chipset & Wi-Fi INF Utilities: https://www.intel.com/content/www/us/en/download-center/home.html
- AMD Ryzen Motherboard Chipset Drivers: https://www.amd.com/en/support
- NVIDIA GeForce WHQL Studio & Game Ready Drivers: https://www.nvidia.com/Download/index.aspx
- Realtek High Definition Audio Codecs: https://www.realtek.com/en/`,
    links: [
      {
        title: "Google Drive Master Technician Backup",
        url: "https://drive.google.com/drive/folders/1TechVantaTechnicianTools",
        status: "valid"
      },
      {
        title: "Microsoft Media Creation Tool",
        url: "https://www.microsoft.com/software-download/windows11",
        status: "valid"
      }
    ],
    sizeBytes: 520,
    createdAt: new Date(Date.now() - 3600000 * 72).toISOString(),
    updatedAt: new Date(Date.now() - 3600000 * 12).toISOString(),
    createdBy: "admin"
  }
];

function getDefaultFolderForItem(item: VaultItem): string {
  if (item.folder && item.folder.trim()) return item.folder.trim();
  if (item.id === "vault_doc_1") return "07 – Hardware Troubleshooting";
  if (item.id === "vault_doc_2") return "03 – Drivers";
  const cat = (item.category || "").toLowerCase();
  if (cat.includes("driver")) return "03 – Drivers";
  if (cat.includes("hardware") || cat.includes("repair")) return "07 – Hardware Troubleshooting";
  if (cat.includes("powershell")) return "05 – PowerShell";
  if (cat.includes("command") || cat.includes("cmd")) return "04 – CMD Commands";
  if (cat.includes("private") || cat.includes("credential")) return "00 – Private & Confidential";
  return "01 – Windows";
}

function loadVaultItems(): VaultItem[] {
  const diskMtime = getFileMtimeMs(ITEMS_FILE);
  if (cachedVaultItems && diskMtime === cachedVaultItemsMtime) {
    return cachedVaultItems.map((it) => ({ ...it }));
  }
  ensureDirectories();
  let items: VaultItem[] = [];
  const { data, existed: fileExisted, recoveredFromBackup } = readJsonWithBackup<VaultItem[]>(ITEMS_FILE);
  if (Array.isArray(data)) {
    items = data;
  }

  // Non-destructive restoration of all original Vault knowledge base text documents
  // Preserves all existing items in vault_items.json without deleting or overwriting them
  let changed = recoveredFromBackup;

  // Always ensure every item has a valid folder assignment and hydrated text content
  items = items.map((it) => {
    let next = hydrateTextItemContent(it, resolveSafeVaultFilePath);
    if (next !== it) changed = true;
    if (!next.folder || !next.folder.trim()) {
      changed = true;
      next = { ...next, folder: getDefaultFolderForItem(next) };
    }
    return next;
  });

  if (!fileExisted || !fs.existsSync(RESTORE_MARKER_FILE)) {
    const existingIds = new Set(items.map((it) => it.id));

    // Restore original text documents from vaultKnowledgeBase if missing
    const restoredOriginals: VaultItem[] = [];
    for (const origDoc of INITIAL_KNOWLEDGE_DOCS) {
      if (!existingIds.has(origDoc.id)) {
        restoredOriginals.push({
          ...origDoc,
          fileType: origDoc.fileType as VaultItem["fileType"],
          folder: origDoc.folder || "01 – Windows"
        });
        existingIds.add(origDoc.id);
        changed = true;
      }
    }

    // If vault_items.json didn't exist at all, also include the two SOP seed docs
    if (!fileExisted) {
      for (const seedItem of INITIAL_VAULT_ITEMS) {
        if (!existingIds.has(seedItem.id)) {
          items.push(seedItem);
          existingIds.add(seedItem.id);
          changed = true;
        }
      }
    }

    if (restoredOriginals.length > 0) {
      items = [...restoredOriginals, ...items];
    }

    try {
      fs.writeFileSync(RESTORE_MARKER_FILE, new Date().toISOString(), "utf-8");
    } catch {
      // ignore marker write failure
    }
  }

  if (changed || !fileExisted) {
    atomicWriteJson(ITEMS_FILE, items, true);
  }

  cachedVaultItems = items.map((it) => ({ ...it }));
  cachedVaultItemsMtime = getFileMtimeMs(ITEMS_FILE);
  return cachedVaultItems.map((it) => ({ ...it }));
}

function loadVaultFolders(existingItems?: VaultItem[]): VaultFolder[] {
  const diskMtime = getFileMtimeMs(FOLDERS_FILE);
  if (cachedVaultFolders && !existingItems && diskMtime === cachedVaultFoldersMtime) {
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
      color: f.color,
      createdAt: new Date().toISOString()
    }));
    changed = true;
  }

  // Ensure default Windows folder always exists
  if (!folders.some((f) => f.name === "01 – Windows")) {
    folders.unshift({ id: "folder_win", name: "01 – Windows", color: "#0078D4" });
    changed = true;
  }

  // Ensure every folder referenced by an existing Vault item is persisted
  const items = existingItems || loadVaultItems();
  const known = new Set(folders.map((f) => f.name));
  for (const it of items) {
    const fName = (it.folder || "01 – Windows").trim();
    if (fName && !known.has(fName)) {
      known.add(fName);
      folders.push({
        id: `folder_auto_${crypto.randomBytes(3).toString("hex")}`,
        name: fName,
        color: "#FF5500",
        createdAt: new Date().toISOString()
      });
      changed = true;
    }
  }

  if (changed) {
    atomicWriteJson(FOLDERS_FILE, folders, true);
  }
  cachedVaultFolders = folders.map((f) => ({ ...f }));
  cachedVaultFoldersMtime = getFileMtimeMs(FOLDERS_FILE);
  return cachedVaultFolders.map((f) => ({ ...f }));
}

function saveVaultFolders(folders: VaultFolder[]): number {
  atomicWriteJson(FOLDERS_FILE, folders, true);
  cachedVaultFolders = folders.map((f) => ({ ...f }));
  cachedVaultFoldersMtime = getFileMtimeMs(FOLDERS_FILE);
  vaultRevision += 1;
  const timestamp = Date.now();
  broadcastVaultEvent("vault:folders_sync", {
    revision: vaultRevision,
    folders,
    timestamp
  });
  broadcastVaultEvent("vault_update", {
    revision: vaultRevision,
    timestamp
  });
  return vaultRevision;
}

function saveVaultItems(
  items: VaultItem[],
  delta?: { type: "upsert"; item: VaultItem } | { type: "delete"; id: string } | { type: "sync" }
): number {
  atomicWriteJson(ITEMS_FILE, items, true);
  cachedVaultItems = items.map((it) => ({ ...it }));
  cachedVaultItemsMtime = getFileMtimeMs(ITEMS_FILE);
  vaultRevision += 1;
  const timestamp = Date.now();

  if (delta?.type === "upsert") {
    broadcastVaultEvent("vault:item_upsert", {
      revision: vaultRevision,
      item: delta.item,
      timestamp
    });
  } else if (delta?.type === "delete") {
    broadcastVaultEvent("vault:item_delete", {
      revision: vaultRevision,
      id: delta.id,
      timestamp
    });
  } else {
    broadcastVaultEvent("vault:items_sync", {
      revision: vaultRevision,
      items,
      timestamp
    });
  }

  // Legacy event alias for backwards compatibility
  broadcastVaultEvent("vault_update", {
    revision: vaultRevision,
    timestamp,
    count: items.length
  });
  return vaultRevision;
}

// Broadcast event strictly to authenticated Main Vault SSE subscribers
function broadcastVaultEvent(eventType: string, data: unknown) {
  const payload = `event: ${eventType}\ndata: ${JSON.stringify(data)}\n\n`;
  const now = Date.now();
  for (const [client, meta] of sseClients.entries()) {
    const sess = activeTokens.get(meta.vaultJti);
    if (!sess || now >= sess.expiresAt || isJtiRevoked(meta.vaultJti, now)) {
      closeVaultSseClient(client, "Session expired");
      continue;
    }
    try {
      client.write(payload);
      flushSseResponse(client);
    } catch {
      sseClients.delete(client);
    }
  }
}

function extractSessionToken(req: express.Request): string {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    return authHeader.substring(7).trim();
  }
  // Allow query token ONLY for legacy EventSource compatibility
  if (req.path === "/api/vault/events" && typeof req.query.token === "string") {
    return req.query.token.trim();
  }
  return "";
}

// Strict Session Verification — HMAC-SHA256 signed tokens issued strictly after password auth
export function verifyVaultSession(req: express.Request): {
  isAuthorized: boolean;
  token?: string;
  jti?: string;
  expiresAt?: number;
  expiresIn?: number;
} {
  const token = extractSessionToken(req);
  const now = Date.now();
  const verified = verifyVaultTokenString(token, now);
  if (!verified.valid || !verified.jti || !verified.expiresAt) {
    return { isAuthorized: false };
  }

  return {
    isAuthorized: true,
    token,
    jti: verified.jti,
    expiresAt: verified.expiresAt,
    expiresIn: Math.max(0, Math.round((verified.expiresAt - now) / 1000))
  };
}

// Strict Authentication Middleware for ALL Vault endpoints
const requireVaultAuth: express.RequestHandler = (req, res, next) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.setHeader("Pragma", "no-cache");

  const session = verifyVaultSession(req);
  if (session.isAuthorized) {
    (req as any).vaultSession = session;
    return next();
  }

  return res.status(401).json({
    success: false,
    code: "VAULT_AUTH_REQUIRED",
    error: "Authentication required. Please enter the Vault password to access this content."
  });
};

// Safe path resolution inside FILES_DIR to prevent path traversal
function resolveSafeVaultFilePath(storedFileName: string): string | null {
  if (!storedFileName || typeof storedFileName !== "string") return null;
  const baseName = path.basename(storedFileName);
  if (!baseName || baseName !== storedFileName || baseName.includes("..")) return null;
  const resolved = path.resolve(FILES_DIR, baseName);
  if (!resolved.startsWith(FILES_DIR + path.sep)) return null;
  return resolved;
}

// Block private/loopback/link-local/metadata IP ranges to prevent SSRF
function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localhost")
  ) {
    return true;
  }

  const ipVersion = net.isIP(host);
  if (ipVersion === 4) {
    const parts = host.split(".").map(Number);
    if (parts[0] === 127 || parts[0] === 10 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true; // link-local / cloud metadata
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
  } else if (ipVersion === 6) {
    if (
      host === "::1" ||
      host === "::" ||
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      host.startsWith("fe80") ||
      host.startsWith("::ffff:127.") ||
      host.startsWith("::ffff:10.") ||
      host.startsWith("::ffff:169.254.") ||
      host.startsWith("::ffff:192.168.")
    ) {
      return true;
    }
  }

  return false;
}

// Safe URL validation helper
async function validateUrl(url: string): Promise<{ valid: boolean; type: string; message: string; statusCode?: number }> {
  if (!url || typeof url !== "string") {
    return { valid: false, type: "unknown", message: "URL is empty" };
  }
  const trimmed = url.trim();

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { valid: false, type: "invalid_protocol", message: "Only HTTP and HTTPS links are allowed" };
    }

    if (isBlockedHost(parsed.hostname)) {
      return { valid: false, type: "blocked_host", message: "Private or internal network URLs are not permitted" };
    }

    const host = parsed.hostname.toLowerCase();
    let type = "web";
    if (host.includes("drive.google.com") || host.includes("docs.google.com")) {
      type = "google_drive";
    } else if (/\.(pdf|zip|rar|exe|iso|docx?|xlsx?|png|jpg|webp)$/i.test(parsed.pathname)) {
      type = "direct_file";
    }

    return {
      valid: true,
      type,
      message: type === "google_drive" ? "Valid Google Drive resource" : "Valid external URL format"
    };
  } catch {
    return { valid: false, type: "syntax_error", message: "Malformed URL syntax" };
  }
}

// Register Vault API Routes
export function registerVaultRoutes(app: express.Application) {
  // Synchronize configured env secrets into salted scrypt hashes if not user-overridden
  syncConfiguredEnvAuthHashes();

  // Ensure Vault directory, restored documents, and folder metadata are ready on startup
  const bootItems = loadVaultItems();
  loadVaultFolders(bootItems);

  // Periodic server-side expiry sweep (every 15s) to enforce idle lock & close stale SSE streams
  const expirySweep = setInterval(() => {
    const now = Date.now();
    for (const [jti, sess] of activeTokens.entries()) {
      if (now >= sess.expiresAt) {
        activeTokens.delete(jti);
        revokePrivateTokensForVaultSession(jti, "Vault session timed out due to inactivity.");
        closeAllStreamsForVaultJti(jti, "Vault session timed out due to inactivity.");
      }
    }
    for (const [privJti, privSess] of activePrivateTokens.entries()) {
      if (now >= privSess.expiresAt || !activeTokens.has(privSess.vaultJti)) {
        activePrivateTokens.delete(privJti);
        closePrivateStreamsForJti(privJti, "Private Folder session timed out due to inactivity.");
      }
    }
    for (const [ticketJti, meta] of vaultStreamTickets.entries()) {
      if (now >= meta.expiresAt || isJtiRevoked(meta.vaultJti, now)) {
        vaultStreamTickets.delete(ticketJti);
      }
    }
    for (const [ticketJti, meta] of privateStreamTickets.entries()) {
      if (now >= meta.expiresAt || isJtiRevoked(meta.vaultJti, now) || isJtiRevoked(meta.privateJti, now)) {
        privateStreamTickets.delete(ticketJti);
      }
    }
    for (const [jti, until] of revokedJtis.entries()) {
      if (now >= until) {
        revokedJtis.delete(jti);
      }
    }
    for (const [key, rec] of authRateLimitMap.entries()) {
      if (now - rec.lastAttemptAt >= RATE_WINDOW_RESET_MS) {
        authRateLimitMap.delete(key);
      }
    }
    for (const [key, rec] of privateAuthRateLimitMap.entries()) {
      if (now - rec.lastAttemptAt >= RATE_WINDOW_RESET_MS) {
        privateAuthRateLimitMap.delete(key);
      }
    }
    for (const [key, entry] of mutationIdempotencyCache.entries()) {
      if (now >= entry.expiresAt) {
        mutationIdempotencyCache.delete(key);
      }
    }
  }, 15000);
  if (typeof expirySweep.unref === "function") {
    expirySweep.unref();
  }

  // 0. Non-sensitive Vault Health Check (exposes zero secrets)
  app.get("/api/vault/health", (_req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    return res.json({
      success: true,
      status: "ok",
      serverTime: Date.now(),
      revision: vaultRevision
    });
  });

  // 0. Non-sensitive Vault Auth Initialization Status (exposes zero secrets)
  app.get("/api/vault/auth-status", (_req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    return res.json({
      success: true,
      initialized: isVaultAuthInitialized(),
      privateInitialized: isPrivateFolderAuthInitialized(),
      adminResetAvailable: getConfiguredAdminKeys().length > 0,
      ownerGoogleResetAvailable: Boolean(FIREBASE_PROJECT_ID && VAULT_OWNER_EMAIL)
    });
  });

  // 0a. Secure Server-Verified Admin Password Reset (Requires server ADMIN_KEY env secret, preserves all Vault data)
  app.post("/api/vault/admin-reset-password", async (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    try {
      const configuredAdminKeys = getConfiguredAdminKeys();
      if (configuredAdminKeys.length === 0) {
        return res.status(503).json({
          success: false,
          error: "Admin password reset is not enabled on this server."
        });
      }

      const rateKey = getAuthRateLimitKey(req, "admin_reset");
      const now = Date.now();
      const existingRecord = authRateLimitMap.get(rateKey);
      const rateLimitRecord =
        existingRecord && now - existingRecord.lastAttemptAt < RATE_WINDOW_RESET_MS
          ? existingRecord
          : undefined;

      const parsedBody = parseVaultRequestBody(req);

      const rawAdminKey = typeof parsedBody?.adminKey === "string" ? parsedBody.adminKey : "";
      const adminKeyCandidates = buildPasswordVerificationCandidates(rawAdminKey);
      const target = parsedBody?.target === "private" ? "private" : "vault";
      const rawNewPassword = typeof parsedBody?.newPassword === "string" ? parsedBody.newPassword : "";
      const normalizedNewPassword = normalizePasswordInput(rawNewPassword);

      if (adminKeyCandidates.length === 0) {
        return res.status(400).json({ success: false, error: "Admin Key is required." });
      }

      const adminKeyValid = configuredAdminKeys.some((key) =>
        adminKeyCandidates.some((candidate) => timingSafeStringEqual(candidate, key))
      );

      if (!adminKeyValid) {
        const currentAttempts = (rateLimitRecord ? rateLimitRecord.attempts : 0) + 1;
        authRateLimitMap.set(rateKey, { attempts: currentAttempts, lastAttemptAt: now });
        const silentDelayMs = computeSilentAuthDelayMs(currentAttempts);
        if (silentDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, silentDelayMs));
        }
        return res.status(401).json({
          success: false,
          code: "INVALID_ADMIN_KEY",
          error: "Invalid Admin Key. Please check your Admin Key and try again."
        });
      }

      if (normalizedNewPassword.length < 8) {
        return res.status(400).json({
          success: false,
          error: "New password must be at least 8 characters long."
        });
      }

      authRateLimitMap.delete(rateKey);

      const { salt, hash } = hashPassword(normalizedNewPassword);
      const updatedAuth: VaultAuthData = {
        salt,
        hash,
        algorithm: "scrypt",
        params: SCRYPT_PARAMS,
        lastUpdated: new Date().toISOString(),
        userUpdated: true
      };

      if (target === "private") {
        savePrivateAuthData(updatedAuth);
        for (const [client] of privateSseClients.entries()) {
          closePrivateSseClient(client, "Private Folder password reset.");
        }
        activePrivateTokens.clear();
        privateStreamTickets.clear();

        const vaultSession = verifyVaultSession(req);
        if (vaultSession.isAuthorized && vaultSession.jti) {
          const { privateToken, jti: privateJti, expiresAt } = issuePrivateSessionToken(vaultSession.jti, now);
          const streamTicket = issuePrivateStreamTicket(vaultSession.jti, privateJti, now);
          const items = loadPrivateFolderItems();
          const folders = loadPrivateFolderFolders(items);
          return res.json({
            success: true,
            privateToken,
            streamTicket,
            expiresAt,
            expiresIn: Math.round(TOKEN_TTL_MS / 1000),
            serverTime: now,
            items,
            folders,
            revision: privateRevision,
            message: "Private Folder password reset and unlocked securely."
          });
        }

        return res.json({
          success: true,
          message: "Private Folder password reset securely. You can now unlock with your new password."
        });
      }

      // Main Vault password reset
      saveVaultAuthData(updatedAuth);
      for (const [client] of sseClients.entries()) {
        closeVaultSseClient(client, "Vault password reset.");
      }
      for (const [client] of privateSseClients.entries()) {
        closePrivateSseClient(client, "Vault password reset.");
      }
      activeTokens.clear();
      activePrivateTokens.clear();
      vaultStreamTickets.clear();
      privateStreamTickets.clear();

      const { token, jti, expiresAt } = issueVaultSessionToken(now);
      const streamTicket = issueVaultStreamTicket(jti, now);
      const items = loadVaultItems();
      const folders = loadVaultFolders(items);

      return res.json({
        success: true,
        token,
        streamTicket,
        expiresAt,
        expiresIn: Math.round(TOKEN_TTL_MS / 1000),
        serverTime: now,
        items,
        folders,
        revision: vaultRevision,
        message: "Vault password reset and Vault unlocked securely."
      });
    } catch (err) {
      console.error("[Vault] Admin password reset error:", err);
      return res.status(500).json({ success: false, error: "Failed to reset password. Please try again." });
    }
  });

  // 0a2. Cryptographically Verified Owner Google Account Password Reset (RS256 Firebase ID Token -> exact owner email, preserves all data)
  app.post("/api/vault/owner-reset-password", async (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    try {
      if (!FIREBASE_PROJECT_ID || !VAULT_OWNER_EMAIL) {
        return res.status(503).json({
          success: false,
          error: "Owner Google verification is not configured on this server."
        });
      }

      const rateKey = getAuthRateLimitKey(req, "owner_reset");
      const now = Date.now();
      const existingRecord = authRateLimitMap.get(rateKey);
      const rateLimitRecord =
        existingRecord && now - existingRecord.lastAttemptAt < RATE_WINDOW_RESET_MS
          ? existingRecord
          : undefined;

      const parsedBody = parseVaultRequestBody(req);
      const idToken = typeof parsedBody?.idToken === "string" ? parsedBody.idToken.trim() : "";
      const target = parsedBody?.target === "private" ? "private" : "vault";
      const rawNewPassword = typeof parsedBody?.newPassword === "string" ? parsedBody.newPassword : "";
      const normalizedNewPassword = normalizePasswordInput(rawNewPassword);

      if (!idToken) {
        return res.status(400).json({ success: false, error: "Google owner verification token is required." });
      }

      const verification = await verifyOwnerFirebaseIdToken(idToken);
      if (!verification.valid) {
        const currentAttempts = (rateLimitRecord ? rateLimitRecord.attempts : 0) + 1;
        authRateLimitMap.set(rateKey, { attempts: currentAttempts, lastAttemptAt: now });
        const silentDelayMs = computeSilentAuthDelayMs(currentAttempts);
        if (silentDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, silentDelayMs));
        }
        return res.status(403).json({
          success: false,
          code: "OWNER_VERIFICATION_FAILED",
          error:
            verification.reason === "not_owner"
              ? "Please sign in with the authorized TechVanta owner Google account."
              : "Google owner verification failed or expired. Please try again."
        });
      }

      if (normalizedNewPassword.length < 8) {
        return res.status(400).json({
          success: false,
          error: "New password must be at least 8 characters long."
        });
      }

      authRateLimitMap.delete(rateKey);

      const { salt, hash } = hashPassword(normalizedNewPassword);
      const updatedAuth: VaultAuthData = {
        salt,
        hash,
        algorithm: "scrypt",
        params: SCRYPT_PARAMS,
        lastUpdated: new Date().toISOString(),
        userUpdated: true
      };

      if (target === "private") {
        savePrivateAuthData(updatedAuth);
        for (const [client] of privateSseClients.entries()) {
          closePrivateSseClient(client, "Private Folder password reset.");
        }
        activePrivateTokens.clear();
        privateStreamTickets.clear();

        const vaultSession = verifyVaultSession(req);
        if (vaultSession.isAuthorized && vaultSession.jti) {
          const { privateToken, jti: privateJti, expiresAt } = issuePrivateSessionToken(vaultSession.jti, now);
          const streamTicket = issuePrivateStreamTicket(vaultSession.jti, privateJti, now);
          const items = loadPrivateFolderItems();
          const folders = loadPrivateFolderFolders(items);
          return res.json({
            success: true,
            privateToken,
            streamTicket,
            expiresAt,
            expiresIn: Math.round(TOKEN_TTL_MS / 1000),
            serverTime: now,
            items,
            folders,
            revision: privateRevision,
            message: "Private Folder password reset and unlocked securely."
          });
        }
        return res.json({
          success: true,
          message: "Private Folder password reset securely."
        });
      }

      saveVaultAuthData(updatedAuth);
      for (const [client] of sseClients.entries()) {
        closeVaultSseClient(client, "Vault password reset.");
      }
      for (const [client] of privateSseClients.entries()) {
        closePrivateSseClient(client, "Vault password reset.");
      }
      activeTokens.clear();
      activePrivateTokens.clear();
      vaultStreamTickets.clear();
      privateStreamTickets.clear();

      const { token, jti, expiresAt } = issueVaultSessionToken(now);
      const streamTicket = issueVaultStreamTicket(jti, now);
      const items = loadVaultItems();
      const folders = loadVaultFolders(items);

      return res.json({
        success: true,
        token,
        streamTicket,
        expiresAt,
        expiresIn: Math.round(TOKEN_TTL_MS / 1000),
        serverTime: now,
        items,
        folders,
        revision: vaultRevision,
        message: "Vault password reset and Vault unlocked securely."
      });
    } catch (err) {
      console.error("[Vault] Owner Google reset error:", err);
      return res.status(500).json({ success: false, error: "Failed to reset password. Please try again." });
    }
  });

  // 0b. One-Time First-Run Vault Password Claim (ONLY permitted when neither env var nor stored hash exists)
  app.post("/api/vault/setup-password", (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    try {
      if (isVaultAuthInitialized()) {
        return res.status(409).json({
          success: false,
          error: "Vault password is already configured. Please unlock using your Vault password."
        });
      }

      const parsedBody = parseVaultRequestBody(req);
      const rawPassword = typeof parsedBody?.password === "string" ? parsedBody.password : "";
      const normalized = normalizePasswordInput(rawPassword);
      if (normalized.length < 8) {
        return res.status(400).json({
          success: false,
          error: "Password must be at least 8 characters long."
        });
      }

      const { salt, hash } = hashPassword(normalized);
      const authData: VaultAuthData = {
        salt,
        hash,
        algorithm: "scrypt",
        params: SCRYPT_PARAMS,
        lastUpdated: new Date().toISOString(),
        userUpdated: true
      };
      saveVaultAuthData(authData);

      const now = Date.now();
      const { token, jti, expiresAt } = issueVaultSessionToken(now);
      const streamTicket = issueVaultStreamTicket(jti, now);

      const items = loadVaultItems();
      const folders = loadVaultFolders(items);

      return res.json({
        success: true,
        token,
        streamTicket,
        expiresAt,
        expiresIn: Math.round(TOKEN_TTL_MS / 1000),
        serverTime: now,
        items,
        folders,
        revision: vaultRevision,
        message: "Vault password configured and Vault unlocked securely."
      });
    } catch (err) {
      console.error("[Vault] Setup password error:", err);
      return res.status(500).json({ success: false, error: "Failed to configure Vault password." });
    }
  });

  // 1. Vault Authentication Route with Silent Progressive Pacing & Instant Payload Hydration
  app.post("/api/vault/auth", async (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    try {
      if (!isVaultAuthInitialized()) {
        return res.status(428).json({
          success: false,
          code: "VAULT_UNINITIALIZED",
          error: "Vault password has not been initialized yet. Please set a new Vault password to continue."
        });
      }

      const rateKey = getAuthRateLimitKey(req, "vault");
      const now = Date.now();
      const existingRecord = authRateLimitMap.get(rateKey);
      const rateLimitRecord =
        existingRecord && now - existingRecord.lastAttemptAt < RATE_WINDOW_RESET_MS
          ? existingRecord
          : undefined;

      const parsedBody = parseVaultRequestBody(req);
      const rawPassword = typeof parsedBody?.password === "string" ? parsedBody.password : "";
      const normalized = normalizePasswordInput(rawPassword);
      if (!normalized && !rawPassword) {
        return res.status(400).json({ success: false, code: "PASSWORD_REQUIRED", error: "Please enter your Vault password." });
      }

      const isValid = await verifyVaultPasscodeAsync(rawPassword);

      if (!isValid) {
        const storedMeta = loadStoredAuthData();
        console.warn("[Vault] Auth rejected", {
          hasStoredAuth: Boolean(storedMeta),
          hasPrevHashes: Boolean(storedMeta?.previousHashes?.length),
          hasEnvSecret: getConfiguredEnvVaultPasswords().length > 0,
          contentType: String(req.headers["content-type"] || "none").slice(0, 48)
        });
        const currentAttempts = (rateLimitRecord ? rateLimitRecord.attempts : 0) + 1;
        authRateLimitMap.set(rateKey, { attempts: currentAttempts, lastAttemptAt: now });

        // Silent non-blocking server pacing to slow automated guessing without exposing lockout timers or attempt counts
        const silentDelayMs = computeSilentAuthDelayMs(currentAttempts);
        if (silentDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, silentDelayMs));
        }

        // Always return clean 401 JSON with the exact requested message (never 403/429 lockout banners)
        return res.status(401).json({
          success: false,
          code: "INVALID_VAULT_PASSWORD",
          error: INVALID_PASSWORD_MESSAGE
        });
      }

      // Clear failure pacing record on successful login
      authRateLimitMap.delete(rateKey);

      // Clean expired tokens periodically
      for (const [jti, sess] of activeTokens.entries()) {
        if (now >= sess.expiresAt) {
          activeTokens.delete(jti);
          revokePrivateTokensForVaultSession(jti);
          closeAllStreamsForVaultJti(jti, "Session expired");
        }
      }

      // Generate HMAC-SHA256 signed session token + signed SSE stream ticket
      const { token, jti, expiresAt } = issueVaultSessionToken(now);
      const streamTicket = issueVaultStreamTicket(jti, now);

      // Return cached items & folders immediately for zero-latency unlock UX
      const items = loadVaultItems();
      const folders = loadVaultFolders(items);

      return res.json({
        success: true,
        token,
        streamTicket,
        expiresAt,
        expiresIn: Math.round(TOKEN_TTL_MS / 1000),
        serverTime: now,
        items,
        folders,
        revision: vaultRevision,
        message: "Vault unlocked successfully."
      });
    } catch (err) {
      console.error("[Vault] Auth error:", err);
      return res.status(500).json({ success: false, error: "Internal authentication error." });
    }
  });

  // 1b. Verify Active Session Token Route
  app.get("/api/vault/verify-token", (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    const session = verifyVaultSession(req);
    if (session.isAuthorized) {
      return res.json({ valid: true, expiresIn: session.expiresIn, serverTime: Date.now() });
    }
    return res.status(401).json({ valid: false, error: "Session expired or invalid." });
  });

  // 1c. Vault Session Status Route (strictly session-based, zero Puja Offer coupling)
  app.get("/api/vault/access-status", (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    const session = verifyVaultSession(req);
    return res.json({
      success: true,
      isApproved: session.isAuthorized,
      status: session.isAuthorized ? "unlocked" : "locked",
      expiresIn: session.expiresIn ?? 0,
      message: session.isAuthorized ? "Active Vault session authorized." : "Vault is locked. Password authentication required."
    });
  });

  // 1d. Synchronized Session Keepalive Ping (keeps Main Vault & optional Private Vault TTLs synced with client clock)
  app.post("/api/vault/session/ping", requireVaultAuth, (req, res) => {
    const now = Date.now();
    const vaultJti = (req as any).vaultSession.jti as string;
    const refreshedVault = issueVaultSessionToken(now, vaultJti);
    const expiresAt = refreshedVault.expiresAt;

    let privateActive = false;
    let privateExpiresAt: number | null = null;
    let privateExpiresIn = 0;
    let refreshedPrivateToken: string | undefined;

    const privHeader = req.headers["x-private-folder-token"];
    const privTok = typeof privHeader === "string" ? privHeader.trim() : "";
    if (privTok) {
      const privVerified = verifyPrivateTokenString(privTok, vaultJti, now);
      if (privVerified.valid && privVerified.jti) {
        const refreshedPriv = issuePrivateSessionToken(vaultJti, now, privVerified.jti);
        privateActive = true;
        privateExpiresAt = refreshedPriv.expiresAt;
        privateExpiresIn = Math.max(0, Math.round((refreshedPriv.expiresAt - now) / 1000));
        refreshedPrivateToken = refreshedPriv.privateToken;
      } else {
        const decoded = verifySignedTokenPayload(privTok, "p");
        if (decoded?.jti) {
          activePrivateTokens.delete(decoded.jti);
          closePrivateStreamsForJti(decoded.jti, "Private Folder session expired.");
        }
      }
    }

    return res.json({
      success: true,
      token: refreshedVault.token,
      ...(refreshedPrivateToken ? { privateToken: refreshedPrivateToken } : {}),
      serverTime: now,
      expiresAt,
      expiresIn: Math.max(0, Math.round((expiresAt - now) / 1000)),
      privateActive,
      privateExpiresAt,
      privateExpiresIn
    });
  });

  // 2. Lock / Revoke Token Routes
  const handleLock = (req: express.Request, res: express.Response) => {
    const authHeader = req.headers.authorization;
    let token = "";
    if (authHeader && authHeader.startsWith("Bearer ")) {
      token = authHeader.substring(7).trim();
    } else if (req.body && typeof req.body.token === "string") {
      token = req.body.token.trim();
    }
    if (token) {
      const payload = verifySignedTokenPayload(token, "v");
      const jti = payload?.jti || token;
      activeTokens.delete(jti);
      revokeJti(jti);
      revokePrivateTokensForVaultSession(jti, "Vault locked.");
      closeAllStreamsForVaultJti(jti, "Vault locked.");
    }
    return res.json({ success: true, message: "Vault locked and session invalidated." });
  };
  app.post("/api/vault/lock", handleLock);
  app.post("/api/vault/auth/lock", handleLock);

  // 3. Change Vault Password Route (Requires Active Vault Session + Current Password)
  app.post("/api/vault/change-password", requireVaultAuth, async (req, res) => {
    try {
      const { currentPassword, newPassword } = parseVaultRequestBody(req);
      const normalizedCurrent = typeof currentPassword === "string" ? normalizePasswordInput(currentPassword) : "";
      const normalizedNew = typeof newPassword === "string" ? normalizePasswordInput(newPassword) : "";

      if (!normalizedCurrent) {
        return res.status(400).json({
          success: false,
          error: "Current password is required."
        });
      }
      if (normalizedNew.length < 8) {
        return res.status(400).json({
          success: false,
          error: "New password must be at least 8 characters long."
        });
      }

      if (!(await verifyVaultPasscodeAsync(normalizedCurrent))) {
        return res.status(401).json({
          success: false,
          code: "INVALID_VAULT_PASSWORD",
          error: "Current Vault password is incorrect."
        });
      }

      const { salt, hash } = hashPassword(normalizedNew);
      const updatedAuth: VaultAuthData = {
        salt,
        hash,
        algorithm: "scrypt",
        params: SCRYPT_PARAMS,
        lastUpdated: new Date().toISOString(),
        userUpdated: true
      };
      saveVaultAuthData(updatedAuth);

      // Invalidate all existing Vault & Private Folder sessions & close live streams
      for (const [client] of sseClients.entries()) {
        closeVaultSseClient(client, "Vault password changed. Please sign in again.");
      }
      for (const [client] of privateSseClients.entries()) {
        closePrivateSseClient(client, "Vault password changed. Please sign in again.");
      }
      activeTokens.clear();
      activePrivateTokens.clear();
      vaultStreamTickets.clear();
      privateStreamTickets.clear();

      return res.json({
        success: true,
        message: "Vault password updated securely. Please sign in again with your new password."
      });
    } catch (err) {
      console.error("[Vault] Change password error:", err);
      return res.status(500).json({ success: false, error: "Failed to change vault password." });
    }
  });

  // 3b. Verify Protected File Passcode (Requires Active Vault Session; verifies against salted Vault hash)
  app.post("/api/vault/verify-file-passcode", requireVaultAuth, async (req, res) => {
    try {
      const { password } = parseVaultRequestBody(req);
      if (!password || typeof password !== "string") {
        return res.status(400).json({ success: false, error: "Password is required." });
      }
      if (!(await verifyVaultPasscodeAsync(password)) && !(await verifyPrivateFolderPasscodeAsync(password))) {
        return res.status(401).json({
          success: false,
          code: "INVALID_VAULT_PASSWORD",
          authorized: false,
          error: INVALID_PASSWORD_MESSAGE
        });
      }
      return res.json({
        success: true,
        authorized: true,
        message: "Protected document unlocked."
      });
    } catch {
      return res.status(500).json({ success: false, error: "Server verification error." });
    }
  });

  // 4a. Signed Short-Lived SSE Stream Ticket for Main Vault (prevents putting long-lived Bearer tokens in URLs)
  app.post("/api/vault/stream-ticket", requireVaultAuth, (req, res) => {
    const vaultJti = (req as any).vaultSession.jti as string;
    const now = Date.now();
    const ticket = issueVaultStreamTicket(vaultJti, now);
    return res.json({
      success: true,
      ticket,
      expiresIn: Math.round(STREAM_TICKET_TTL_MS / 1000)
    });
  });

  // 4b. Real-Time Sync Event Stream for Main Vault (Signed Ticket or Auth Header)
  app.get("/api/vault/events", (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    let vaultJti = "";
    let sessionExpiresAt = 0;
    const now = Date.now();

    if (typeof req.query.ticket === "string" && req.query.ticket.trim()) {
      const ticket = req.query.ticket.trim();
      const payload = verifySignedTokenPayload(ticket, "vt");
      if (payload && payload.vJti && now < payload.exp && !isJtiRevoked(payload.vJti, now)) {
        const localMeta = vaultStreamTickets.get(payload.jti);
        const withinGrace = !localMeta?.usedAt || now - localMeta.usedAt <= TICKET_GRACE_WINDOW_MS;
        if (withinGrace) {
          const existingSess = activeTokens.get(payload.vJti);
          if (!existingSess || now < existingSess.expiresAt) {
            vaultJti = payload.vJti;
            sessionExpiresAt = existingSess ? existingSess.expiresAt : now + TOKEN_TTL_MS;
            if (!existingSess) {
              activeTokens.set(vaultJti, { createdAt: payload.iat, expiresAt: sessionExpiresAt });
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
      return res.status(401).json({
        success: false,
        error: "Valid Vault session or stream ticket required."
      });
    }

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.setHeader("Content-Encoding", "identity");
    res.flushHeaders?.();

    sseClients.set(res, { vaultJti });
    res.write("retry: 3000\n\n");
    res.write(
      `event: connected\ndata: ${JSON.stringify({
        status: "connected",
        revision: vaultRevision,
        expiresAt: sessionExpiresAt,
        expiresIn: Math.max(0, Math.round((sessionExpiresAt - now) / 1000)),
        timestamp: now
      })}\n\n`
    );
    flushSseResponse(res);

    const keepAlive = setInterval(() => {
      const currentSess = activeTokens.get(vaultJti);
      const ts = Date.now();
      if (!currentSess || ts >= currentSess.expiresAt || isJtiRevoked(vaultJti, ts)) {
        clearInterval(keepAlive);
        closeVaultSseClient(res, "Vault session expired.");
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

  // 5. Get All Vault Items + Folders + Revision (Supports lightweight ?since=<rev> delta check)
  app.get("/api/vault/items", requireVaultAuth, (req, res) => {
    try {
      const sinceParam = typeof req.query.since === "string" ? Number(req.query.since) : NaN;
      const itemsMtimeFresh = cachedVaultItems !== null && getFileMtimeMs(ITEMS_FILE) === cachedVaultItemsMtime;
      const foldersMtimeFresh = cachedVaultFolders !== null && getFileMtimeMs(FOLDERS_FILE) === cachedVaultFoldersMtime;
      if (Number.isFinite(sinceParam) && sinceParam === vaultRevision && itemsMtimeFresh && foldersMtimeFresh) {
        return res.json({ success: true, unchanged: true, revision: vaultRevision });
      }
      const items = loadVaultItems();
      const folders = loadVaultFolders(items);
      return res.json({ success: true, unchanged: false, items, folders, revision: vaultRevision });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 5b. Main Vault Folders CRUD (Server-Persisted & Real-Time Synced)
  app.get("/api/vault/folders", requireVaultAuth, (_req, res) => {
    try {
      const folders = loadVaultFolders();
      return res.json({ success: true, folders, revision: vaultRevision });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post("/api/vault/folders", requireVaultAuth, (req, res) => {
    try {
      const cachedResp = getIdempotentResponse("vault:folder", req);
      if (cachedResp) {
        return res.status(cachedResp.status).json(cachedResp.body);
      }

      const { name, color } = req.body || {};
      if (!name || typeof name !== "string" || !name.trim()) {
        return res.status(400).json({ success: false, error: "Folder name is required." });
      }
      const trimmed = name.trim();
      const folders = loadVaultFolders();
      if (folders.some((f) => f.name.toLowerCase() === trimmed.toLowerCase())) {
        return res.status(409).json({ success: false, error: "A folder with this name already exists." });
      }

      const now = new Date().toISOString();
      const newFolder: VaultFolder = {
        id: `folder_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
        name: trimmed,
        color: typeof color === "string" && /^#[0-9a-fA-F]{3,8}$/.test(color.trim()) ? color.trim() : "#FF5500",
        createdAt: now,
        updatedAt: now
      };
      folders.push(newFolder);
      const revision = saveVaultFolders(folders);
      const responseBody = { success: true, folder: newFolder, folders, revision };
      storeIdempotentResponse("vault:folder", req, 200, responseBody);
      return res.json(responseBody);
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message || "Failed to create folder." });
    }
  });

  app.patch("/api/vault/folders/:id", requireVaultAuth, (req, res) => {
    try {
      const { id } = req.params;
      const { name, color } = req.body || {};
      const folders = loadVaultFolders();
      const idx = folders.findIndex((f) => f.id === id);
      if (idx === -1) {
        return res.status(404).json({ success: false, error: "Folder not found." });
      }

      const existing = folders[idx];
      const nextName = typeof name === "string" && name.trim() ? name.trim() : existing.name;
      if (
        nextName.toLowerCase() !== existing.name.toLowerCase() &&
        folders.some((f) => f.id !== id && f.name.toLowerCase() === nextName.toLowerCase())
      ) {
        return res.status(409).json({ success: false, error: "Another folder already uses that name." });
      }

      const updatedFolder: VaultFolder = {
        ...existing,
        name: nextName,
        color: typeof color === "string" && /^#[0-9a-fA-F]{3,8}$/.test(color.trim()) ? color.trim() : existing.color,
        updatedAt: new Date().toISOString()
      };
      folders[idx] = updatedFolder;
      const revision = saveVaultFolders(folders);

      let items: VaultItem[] | undefined;
      if (nextName !== existing.name) {
        const allItems = loadVaultItems();
        let anyMoved = false;
        const updatedItems = allItems.map((it) => {
          if (it.folder === existing.name) {
            anyMoved = true;
            return { ...it, folder: nextName, updatedAt: new Date().toISOString() };
          }
          return it;
        });
        if (anyMoved) {
          saveVaultItems(updatedItems, { type: "sync" });
        }
        items = updatedItems;
      }

      return res.json({ success: true, folder: updatedFolder, folders, items, revision });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message || "Failed to update folder." });
    }
  });

  app.delete("/api/vault/folders/:id", requireVaultAuth, (req, res) => {
    try {
      const { id } = req.params;
      const folders = loadVaultFolders();
      const idx = folders.findIndex((f) => f.id === id);
      if (idx === -1) {
        return res.status(404).json({ success: false, error: "Folder not found." });
      }
      const target = folders[idx];
      if (target.name === "01 – Windows" || target.name === "00 – Private & Confidential") {
        return res.status(400).json({ success: false, error: "Core system folders cannot be deleted." });
      }

      folders.splice(idx, 1);
      const revision = saveVaultFolders(folders);

      const allItems = loadVaultItems();
      let anyMoved = false;
      const updatedItems = allItems.map((it) => {
        if (it.folder === target.name) {
          anyMoved = true;
          return { ...it, folder: "01 – Windows", updatedAt: new Date().toISOString() };
        }
        return it;
      });
      if (anyMoved) {
        saveVaultItems(updatedItems, { type: "sync" });
      }

      return res.json({ success: true, folders, items: updatedItems, revision });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message || "Failed to delete folder." });
    }
  });

  // 6. Create / Update Text Document (Strictly Protected + Idempotency & Conflict Guard)
  app.post("/api/vault/document", requireVaultAuth, async (req, res) => {
    try {
      const cachedResp = getIdempotentResponse("vault:doc", req);
      if (cachedResp) {
        return res.status(cachedResp.status).json(cachedResp.body);
      }

      const { id, name, description, category, folder, isProtected, content, links, expectedUpdatedAt, forceOverwrite } =
        req.body || {};

      if (!name || typeof name !== "string" || !name.trim()) {
        return res.status(400).json({ success: false, error: "Document name is required." });
      }

      const items = loadVaultItems();
      const now = new Date().toISOString();

      const validatedLinks: Array<{ title: string; url: string; status?: "valid" | "invalid" | "warning" }> = [];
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

      const safeContent = typeof content === "string" ? content : "";
      const textBytes = Buffer.byteLength(safeContent, "utf-8");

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
            return res.status(409).json({
              success: false,
              code: "SYNC_CONFLICT",
              serverItem: existing,
              error: "A newer version of this document was saved from another session."
            });
          }

          const updated: VaultItem = {
            ...existing,
            name: name.trim(),
            description: typeof description === "string" ? description.trim() : existing.description,
            category: typeof category === "string" && category.trim() ? category.trim() : existing.category || "General",
            folder: typeof folder === "string" && folder.trim() ? folder.trim() : existing.folder || "01 – Windows",
            isProtected: typeof isProtected === "boolean" ? isProtected : existing.isProtected,
            content: safeContent,
            links: validatedLinks,
            sizeBytes: textBytes,
            updatedAt: now
          };

          items[index] = updated;
          // Keep physical uploaded text file synchronized when edited in Vault
          if (existing.storedFileName) {
            const safePath = resolveSafeVaultFilePath(existing.storedFileName);
            if (safePath && fs.existsSync(safePath)) {
              try {
                fs.writeFileSync(safePath, safeContent, "utf-8");
              } catch {
                // Non-fatal; JSON content remains authoritative
              }
            }
          }
          const revision = saveVaultItems(items, { type: "upsert", item: updated });
          const responseBody = { success: true, item: updated, revision, message: "Document updated successfully." };
          storeIdempotentResponse("vault:doc", req, 200, responseBody);
          return res.json(responseBody);
        }
      }

      const newDoc: VaultItem = {
        id: `vault_text_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
        name: name.trim(),
        description: typeof description === "string" ? description.trim() : "",
        category: typeof category === "string" && category.trim() ? category.trim() : "General",
        folder: typeof folder === "string" && folder.trim() ? folder.trim() : "01 – Windows",
        isProtected: Boolean(isProtected),
        fileType: "text",
        content: safeContent,
        links: validatedLinks,
        sizeBytes: textBytes,
        createdAt: now,
        updatedAt: now,
        createdBy: "Murari Panjiyar"
      };

      items.unshift(newDoc);
      const revision = saveVaultItems(items, { type: "upsert", item: newDoc });
      const responseBody = { success: true, item: newDoc, revision, message: "New text document created." };
      storeIdempotentResponse("vault:doc", req, 200, responseBody);
      return res.json(responseBody);
    } catch (err: any) {
      console.error("[Vault] Save document error:", err);
      return res.status(500).json({ success: false, error: err.message || "Failed to save document." });
    }
  });

  // 6b. Rename or Move Vault Item (Strictly Protected)
  app.patch("/api/vault/items/:id", requireVaultAuth, (req, res) => {
    try {
      const { id } = req.params;
      const { name, folder, description, isProtected } = req.body || {};
      const items = loadVaultItems();
      const index = items.findIndex((i) => i.id === id);

      if (index === -1) {
        return res.status(404).json({ success: false, error: "Item not found." });
      }

      const existing = items[index];
      const updated: VaultItem = {
        ...existing,
        name: typeof name === "string" && name.trim() ? name.trim() : existing.name,
        folder: typeof folder === "string" && folder.trim() ? folder.trim() : existing.folder,
        description: typeof description === "string" ? description.trim() : existing.description,
        isProtected: typeof isProtected === "boolean" ? isProtected : existing.isProtected,
        updatedAt: new Date().toISOString()
      };

      items[index] = updated;
      const revision = saveVaultItems(items, { type: "upsert", item: updated });
      return res.json({ success: true, item: updated, revision, message: "Item updated successfully." });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message || "Failed to update item." });
    }
  });

  // 7. File Upload Route (Strictly Protected, max 50MB, Idempotent)
  app.post("/api/vault/upload", requireVaultAuth, async (req, res) => {
    try {
      const cachedResp = getIdempotentResponse("vault:upload", req);
      if (cachedResp) {
        return res.status(cachedResp.status).json(cachedResp.body);
      }

      const { name, fileName, description, category, folder, isProtected, mimeType, base64Data } = req.body || {};

      if (!fileName || typeof fileName !== "string" || !base64Data || typeof base64Data !== "string") {
        return res.status(400).json({ success: false, error: "File name and file content are required." });
      }

      ensureDirectories();

      let cleanBase64 = base64Data;
      if (cleanBase64.includes(",")) {
        cleanBase64 = cleanBase64.split(",")[1];
      }

      const fileBuffer = Buffer.from(cleanBase64, "base64");
      const sizeBytes = fileBuffer.length;
      if (sizeBytes > MAX_UPLOAD_BYTES) {
        return res.status(413).json({ success: false, error: "File exceeds maximum 50MB limit." });
      }

      // Sanitize extension strictly to alphanumeric characters
      const rawExt = path.extname(path.basename(fileName)).toLowerCase().replace(".", "");
      const ext = /^[a-z0-9]{1,10}$/.test(rawExt) ? rawExt : "bin";
      const storedFileName = `vault_${Date.now()}_${crypto.randomBytes(6).toString("hex")}.${ext}`;
      const filePath = resolveSafeVaultFilePath(storedFileName);
      if (!filePath) {
        return res.status(400).json({ success: false, error: "Invalid file path." });
      }

      fs.writeFileSync(filePath, fileBuffer);

      let detectedType: VaultItem["fileType"] = "other";
      if (isTextUpload(ext, mimeType)) detectedType = "text";
      else if (ext === "pdf") detectedType = "pdf";
      else if (["doc", "docx"].includes(ext)) detectedType = "doc";
      else if (["xls", "xlsx"].includes(ext)) detectedType = "xls";
      else if (["zip", "rar", "7z", "tar", "gz"].includes(ext)) detectedType = "zip";
      else if (["jpg", "jpeg"].includes(ext)) detectedType = "jpg";
      else if (ext === "png") detectedType = "png";
      else if (ext === "webp") detectedType = "webp";

      const inlineTextContent =
        detectedType === "text" && sizeBytes <= MAX_INLINE_TEXT_BYTES
          ? fileBuffer.toString("utf-8")
          : undefined;

      const now = new Date().toISOString();
      const safeOriginalName = path.basename(fileName.trim());
      const newItem: VaultItem = {
        id: `vault_file_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
        name: typeof name === "string" && name.trim() ? name.trim() : safeOriginalName,
        description: typeof description === "string" ? description.trim() : "",
        category: typeof category === "string" && category.trim() ? category.trim() : "General",
        folder: typeof folder === "string" && folder.trim() ? folder.trim() : "03 – Drivers",
        isProtected: Boolean(isProtected),
        fileType: detectedType,
        originalFileName: safeOriginalName,
        storedFileName,
        mimeType: typeof mimeType === "string" && mimeType.trim() ? mimeType.trim() : "application/octet-stream",
        ...(inlineTextContent !== undefined ? { content: inlineTextContent } : {}),
        sizeBytes,
        createdAt: now,
        updatedAt: now,
        createdBy: "Murari Panjiyar"
      };

      const items = loadVaultItems();
      items.unshift(newItem);
      const revision = saveVaultItems(items, { type: "upsert", item: newItem });

      const responseBody = {
        success: true,
        item: newItem,
        revision,
        message: "File successfully uploaded and saved to secure vault."
      };
      storeIdempotentResponse("vault:upload", req, 200, responseBody);
      return res.json(responseBody);
    } catch (err: any) {
      console.error("[Vault] File upload error:", err);
      return res.status(500).json({ success: false, error: err.message || "Failed to upload file." });
    }
  });

  // 8. Download Route (Strictly Protected + Path Traversal Guard)
  app.get("/api/vault/download/:id", requireVaultAuth, (req, res) => {
    try {
      const { id } = req.params;
      const items = loadVaultItems();
      const item = items.find((i) => i.id === id);

      if (!item) {
        return res.status(404).json({ success: false, error: "File not found in Vault." });
      }

      if (item.fileType === "text" && item.content !== undefined) {
        const safeTitle = item.name.replace(/["\r\n\\/]/g, "_");
        const downloadName = safeTitle.endsWith(".txt") ? safeTitle : `${safeTitle}.txt`;
        res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(downloadName)}"`);
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        return res.send(item.content);
      }

      if (item.storedFileName) {
        const filePath = resolveSafeVaultFilePath(item.storedFileName);
        if (!filePath || !fs.existsSync(filePath)) {
          return res.status(404).json({ success: false, error: "Physical file is missing from secure storage." });
        }

        const safeDownloadName = (item.originalFileName || item.name).replace(/["\r\n\\/]/g, "_");
        res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(safeDownloadName)}"`);
        res.setHeader("X-Content-Type-Options", "nosniff");
        if (item.mimeType) {
          res.setHeader("Content-Type", item.mimeType);
        }
        return res.sendFile(filePath);
      }

      return res.status(400).json({ success: false, error: "File cannot be downloaded." });
    } catch (err) {
      console.error("[Vault] Download error:", err);
      return res.status(500).json({ success: false, error: "Download failed." });
    }
  });

  // 9. Delete Vault Item Route (Strictly Protected + Path Traversal Guard)
  app.delete("/api/vault/items/:id", requireVaultAuth, (req, res) => {
    try {
      const { id } = req.params;
      const items = loadVaultItems();
      const index = items.findIndex((i) => i.id === id);

      if (index === -1) {
        return res.status(404).json({ success: false, error: "Item not found." });
      }

      const item = items[index];
      if (item.storedFileName) {
        const filePath = resolveSafeVaultFilePath(item.storedFileName);
        if (filePath && fs.existsSync(filePath)) {
          try {
            fs.unlinkSync(filePath);
          } catch (e) {
            console.warn(`[Vault] Could not remove physical file ${filePath}:`, e);
          }
        }
      }

      items.splice(index, 1);
      const revision = saveVaultItems(items, { type: "delete", id });

      return res.json({ success: true, id, revision, message: "Item deleted from Vault." });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 10. Validate Link URL Route (Strictly Protected + SSRF Guard)
  app.post("/api/vault/validate-url", requireVaultAuth, async (req, res) => {
    try {
      const { url } = req.body || {};
      const result = await validateUrl(url);
      return res.json({ success: true, ...result });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 11. Vault Stats Route (Strictly Protected)
  app.get("/api/vault/stats", requireVaultAuth, (_req, res) => {
    try {
      const items = loadVaultItems();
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
          totalBytesFormatted: `${(totalBytes / 1024).toFixed(1)} KB`,
          categoryCounts,
          fileTypeCounts,
          activeTokensCount: activeTokens.size,
          lastUpdated: items.length > 0 ? items[0].updatedAt : new Date().toISOString()
        }
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 12. Vault Recovery Info Route (Strictly Protected)
  app.get("/api/vault/recovery-info", requireVaultAuth, (_req, res) => {
    return res.json({
      success: true,
      recoveryEmail: "Mpanjiyar100@gmail.com",
      maskedEmail: "Mp***@gmail.com"
    });
  });

  // 13. Update Recovery Email Route (Strictly Protected)
  app.post("/api/vault/recovery-email", requireVaultAuth, (req, res) => {
    const { newEmail } = req.body || {};
    if (!newEmail || typeof newEmail !== "string" || !newEmail.includes("@")) {
      return res.status(400).json({ success: false, error: "Valid email is required." });
    }
    return res.json({
      success: true,
      message: `Recovery email updated to ${newEmail.trim()}`
    });
  });

  // =========================================================================
  // PRIVATE FOLDER ROUTES (Dual-Layer Isolated Auth, Storage & Real-Time SSE)
  // =========================================================================

  // PF-0. One-Time First-Run Private Folder Password Claim (Requires Active Vault Session & Uninitialized Private Auth)
  app.post("/api/vault/private-folder/setup-password", requireVaultAuth, (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    try {
      if (isPrivateFolderAuthInitialized()) {
        return res.status(409).json({
          success: false,
          error: "Private Folder password is already configured."
        });
      }

      const parsedBody = parseVaultRequestBody(req);
      const rawPassword = typeof parsedBody?.password === "string" ? parsedBody.password : "";
      const normalized = normalizePasswordInput(rawPassword);
      if (normalized.length < 8) {
        return res.status(400).json({
          success: false,
          error: "Private Folder password must be at least 8 characters long."
        });
      }

      const { salt, hash } = hashPassword(normalized);
      const authData: VaultAuthData = {
        salt,
        hash,
        algorithm: "scrypt",
        params: SCRYPT_PARAMS,
        lastUpdated: new Date().toISOString(),
        userUpdated: true
      };
      savePrivateAuthData(authData);

      const vaultJti = (req as any).vaultSession.jti as string;
      const now = Date.now();
      const { privateToken, jti: privateJti, expiresAt } = issuePrivateSessionToken(vaultJti, now);
      const streamTicket = issuePrivateStreamTicket(vaultJti, privateJti, now);

      const items = loadPrivateFolderItems();
      const folders = loadPrivateFolderFolders(items);

      return res.json({
        success: true,
        privateToken,
        streamTicket,
        expiresAt,
        expiresIn: Math.round(TOKEN_TTL_MS / 1000),
        serverTime: now,
        items,
        folders,
        revision: privateRevision,
        message: "Private Folder password configured and unlocked securely."
      });
    } catch (err) {
      console.error("[Vault Private Folder] Setup password error:", err);
      return res.status(500).json({ success: false, error: "Failed to configure Private Folder password." });
    }
  });

  // PF-1. Authenticate Private Folder (Requires Active Vault Session + Independent Private Folder Password)
  app.post("/api/vault/private-folder/auth", requireVaultAuth, async (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    try {
      if (!isPrivateFolderAuthInitialized()) {
        return res.status(428).json({
          success: false,
          code: "PRIVATE_FOLDER_UNINITIALIZED",
          error: "Private Folder password has not been configured yet."
        });
      }

      const vaultJti = (req as any).vaultSession.jti as string;
      const rateKey = getAuthRateLimitKey(req, `private:${vaultJti.slice(0, 12)}`);
      const now = Date.now();
      const existingRecord = privateAuthRateLimitMap.get(rateKey);
      const rateRecord =
        existingRecord && now - existingRecord.lastAttemptAt < RATE_WINDOW_RESET_MS
          ? existingRecord
          : undefined;

      const parsedBody = parseVaultRequestBody(req);
      const rawPassword = typeof parsedBody?.password === "string" ? parsedBody.password : "";
      const normalized = normalizePasswordInput(rawPassword);
      if (!normalized && !rawPassword) {
        return res.status(400).json({ success: false, code: "PASSWORD_REQUIRED", error: "Please enter the Private Folder password." });
      }

      const isValid = await verifyPrivateFolderPasscodeAsync(rawPassword);
      if (!isValid) {
        const storedPrivMeta = loadStoredPrivateFolderAuthData();
        console.warn("[Vault Private Folder] Auth rejected", {
          hasStoredAuth: Boolean(storedPrivMeta),
          hasPrevHashes: Boolean(storedPrivMeta?.previousHashes?.length),
          hasEnvSecret: getConfiguredEnvPrivatePasswords().length > 0,
          contentType: String(req.headers["content-type"] || "none").slice(0, 48)
        });
        const currentAttempts = (rateRecord ? rateRecord.attempts : 0) + 1;
        privateAuthRateLimitMap.set(rateKey, { attempts: currentAttempts, lastAttemptAt: now });

        // Silent progressive pacing without exposing lockout countdowns or attempt counts
        const silentDelayMs = computeSilentAuthDelayMs(currentAttempts);
        if (silentDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, silentDelayMs));
        }

        // Always return clean 401 JSON with exact message and distinct code so Main Vault stays unlocked
        return res.status(401).json({
          success: false,
          code: "INVALID_PRIVATE_PASSWORD",
          error: INVALID_PASSWORD_MESSAGE
        });
      }

      privateAuthRateLimitMap.delete(rateKey);

      // Clean expired private tokens
      for (const [privJti, sess] of activePrivateTokens.entries()) {
        if (now >= sess.expiresAt || !activeTokens.has(sess.vaultJti)) {
          activePrivateTokens.delete(privJti);
          closePrivateStreamsForJti(privJti, "Private session expired");
        }
      }

      const { privateToken, jti: privateJti, expiresAt } = issuePrivateSessionToken(vaultJti, now);
      const streamTicket = issuePrivateStreamTicket(vaultJti, privateJti, now);

      const items = loadPrivateFolderItems();
      const folders = loadPrivateFolderFolders(items);

      return res.json({
        success: true,
        privateToken,
        streamTicket,
        expiresAt,
        expiresIn: Math.round(TOKEN_TTL_MS / 1000),
        serverTime: now,
        items,
        folders,
        revision: privateRevision,
        message: "Private Folder unlocked securely."
      });
    } catch (err) {
      console.error("[Vault Private Folder] Auth error:", err);
      return res.status(500).json({ success: false, error: "Internal authentication error." });
    }
  });

  // PF-2. Lock Private Folder (Revoke Private Folder Token & close its SSE stream)
  app.post("/api/vault/private-folder/lock", requireVaultAuth, (req, res) => {
    const headerTok = req.headers["x-private-folder-token"];
    const bodyTok = req.body?.privateToken;
    const tok = typeof headerTok === "string" ? headerTok.trim() : typeof bodyTok === "string" ? bodyTok.trim() : "";
    if (tok) {
      const payload = verifySignedTokenPayload(tok, "p");
      const privJti = payload?.jti || tok;
      activePrivateTokens.delete(privJti);
      revokeJti(privJti);
      closePrivateStreamsForJti(privJti, "Private Folder locked.");
    }
    return res.json({ success: true, message: "Private Folder locked." });
  });

  // PF-2b. Signed Short-Lived SSE Stream Ticket for Private Folder (Dual-Layer Protected)
  app.post("/api/vault/private-folder/stream-ticket", requireVaultAuth, requirePrivateFolderAuth, (req, res) => {
    const vaultJti = (req as any).vaultSession.jti as string;
    const privateJti = (req as any).privateFolderJti as string;
    const now = Date.now();
    const ticket = issuePrivateStreamTicket(vaultJti, privateJti, now);
    return res.json({
      success: true,
      ticket,
      expiresIn: Math.round(STREAM_TICKET_TTL_MS / 1000)
    });
  });

  // PF-2c. Isolated Real-Time Event Stream for Private Folder (Signed Ticket with StrictMode Grace)
  app.get("/api/vault/private-folder/events", (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    const now = Date.now();
    const ticket = typeof req.query.ticket === "string" ? req.query.ticket.trim() : "";
    const payload = ticket ? verifySignedTokenPayload(ticket, "pt") : null;

    if (
      !payload ||
      !payload.vJti ||
      !payload.pJti ||
      now >= payload.exp ||
      isJtiRevoked(payload.vJti, now) ||
      isJtiRevoked(payload.pJti, now)
    ) {
      return res.status(401).json({
        success: false,
        code: "PRIVATE_FOLDER_LOCKED",
        error: "Valid Private Folder stream ticket required."
      });
    }

    const localMeta = privateStreamTickets.get(payload.jti);
    const withinGrace = !localMeta?.usedAt || now - localMeta.usedAt <= TICKET_GRACE_WINDOW_MS;
    if (!withinGrace) {
      privateStreamTickets.delete(payload.jti);
      return res.status(401).json({
        success: false,
        code: "PRIVATE_FOLDER_LOCKED",
        error: "Valid Private Folder stream ticket required."
      });
    }

    const existingVault = activeTokens.get(payload.vJti);
    const existingPriv = activePrivateTokens.get(payload.pJti);
    if ((existingVault && now >= existingVault.expiresAt) || (existingPriv && now >= existingPriv.expiresAt)) {
      privateStreamTickets.delete(payload.jti);
      return res.status(401).json({
        success: false,
        code: "PRIVATE_FOLDER_LOCKED",
        error: "Private Folder session expired."
      });
    }

    const vaultExpiresAt = existingVault ? existingVault.expiresAt : now + TOKEN_TTL_MS;
    const privExpiresAt = existingPriv ? existingPriv.expiresAt : now + TOKEN_TTL_MS;
    if (!existingVault) {
      activeTokens.set(payload.vJti, { createdAt: payload.iat, expiresAt: vaultExpiresAt });
    }
    if (!existingPriv) {
      activePrivateTokens.set(payload.pJti, { vaultJti: payload.vJti, createdAt: payload.iat, expiresAt: privExpiresAt });
    }

    if (!localMeta?.usedAt) {
      privateStreamTickets.set(payload.jti, {
        vaultJti: payload.vJti,
        privateJti: payload.pJti,
        expiresAt: Math.min(payload.exp, now + TICKET_GRACE_WINDOW_MS),
        usedAt: now
      });
    } else {
      privateStreamTickets.delete(payload.jti);
    }

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.setHeader("Content-Encoding", "identity");
    res.flushHeaders?.();

    const vaultJti = payload.vJti;
    const privateJti = payload.pJti;
    privateSseClients.set(res, { vaultJti, privateJti });

    res.write("retry: 3000\n\n");
    res.write(
      `event: connected\ndata: ${JSON.stringify({
        status: "connected",
        revision: privateRevision,
        expiresAt: privExpiresAt,
        expiresIn: Math.max(0, Math.round((privExpiresAt - now) / 1000)),
        timestamp: now
      })}\n\n`
    );
    flushSseResponse(res);

    const keepAlive = setInterval(() => {
      const vSess = activeTokens.get(vaultJti);
      const pSess = activePrivateTokens.get(privateJti);
      const ts = Date.now();
      if (!vSess || ts >= vSess.expiresAt || !pSess || ts >= pSess.expiresAt || isJtiRevoked(vaultJti, ts) || isJtiRevoked(privateJti, ts)) {
        clearInterval(keepAlive);
        closePrivateSseClient(res, "Private Folder session expired.");
        return;
      }
      try {
        res.write(`:keepalive ${ts}\n\n`);
        flushSseResponse(res);
      } catch {
        clearInterval(keepAlive);
        privateSseClients.delete(res);
      }
    }, 15000);

    req.on("close", () => {
      clearInterval(keepAlive);
      privateSseClients.delete(res);
    });
  });

  // PF-3. Change Private Folder Password (Strictly Inside Authenticated Private Folder + Requires Current Password)
  app.post("/api/vault/private-folder/change-password", requireVaultAuth, requirePrivateFolderAuth, async (req, res) => {
    try {
      const { currentPassword, newPassword } = parseVaultRequestBody(req);
      const normalizedCurrent = typeof currentPassword === "string" ? normalizePasswordInput(currentPassword) : "";
      const normalizedNew = typeof newPassword === "string" ? normalizePasswordInput(newPassword) : "";

      if (!normalizedCurrent) {
        return res.status(400).json({
          success: false,
          error: "Current Private Folder password is required."
        });
      }
      if (normalizedNew.length < 8) {
        return res.status(400).json({
          success: false,
          error: "New password must be at least 8 characters long."
        });
      }

      if (!(await verifyPrivateFolderPasscodeAsync(normalizedCurrent))) {
        return res.status(401).json({
          success: false,
          code: "INVALID_PRIVATE_PASSWORD",
          error: "Current Private Folder password is incorrect."
        });
      }

      const { salt, hash } = hashPassword(normalizedNew);
      const updatedAuth: VaultAuthData = {
        salt,
        hash,
        algorithm: "scrypt",
        params: SCRYPT_PARAMS,
        lastUpdated: new Date().toISOString(),
        userUpdated: true
      };
      savePrivateAuthData(updatedAuth);

      // Revoke all active Private Folder sessions & close Private SSE streams immediately
      for (const [client] of privateSseClients.entries()) {
        closePrivateSseClient(client, "Private Folder password updated. Please unlock again.");
      }
      activePrivateTokens.clear();
      privateStreamTickets.clear();

      return res.json({
        success: true,
        message: "Private Folder password updated securely. Please unlock with your new password."
      });
    } catch (err) {
      console.error("[Vault Private Folder] Change password error:", err);
      return res.status(500).json({ success: false, error: "Failed to change Private Folder password." });
    }
  });

  // PF-4. Get All Private Folder Items + Sub-Folders + Revision (Supports lightweight ?since=<rev> delta check)
  app.get("/api/vault/private-folder/items", requireVaultAuth, requirePrivateFolderAuth, (req, res) => {
    try {
      const sinceParam = typeof req.query.since === "string" ? Number(req.query.since) : NaN;
      const itemsMtimeFresh = cachedPrivateItems !== null && getFileMtimeMs(PRIVATE_ITEMS_FILE) === cachedPrivateItemsMtime;
      const foldersMtimeFresh = cachedPrivateFolders !== null && getFileMtimeMs(PRIVATE_FOLDERS_FILE) === cachedPrivateFoldersMtime;
      if (Number.isFinite(sinceParam) && sinceParam === privateRevision && itemsMtimeFresh && foldersMtimeFresh) {
        return res.json({ success: true, unchanged: true, revision: privateRevision });
      }
      const items = loadPrivateFolderItems();
      const folders = loadPrivateFolderFolders(items);
      return res.json({ success: true, unchanged: false, items, folders, revision: privateRevision });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // PF-4b. Private Folder Sub-Folders CRUD (Dual-Layer Protected & Isolated Real-Time Sync)
  app.get("/api/vault/private-folder/folders", requireVaultAuth, requirePrivateFolderAuth, (_req, res) => {
    try {
      const folders = loadPrivateFolderFolders();
      return res.json({ success: true, folders, revision: privateRevision });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post("/api/vault/private-folder/folders", requireVaultAuth, requirePrivateFolderAuth, (req, res) => {
    try {
      const cachedResp = getIdempotentResponse("private:folder", req);
      if (cachedResp) {
        return res.status(cachedResp.status).json(cachedResp.body);
      }

      const { name, color } = req.body || {};
      if (!name || typeof name !== "string" || !name.trim()) {
        return res.status(400).json({ success: false, error: "Private folder name is required." });
      }
      const trimmed = name.trim();
      const folders = loadPrivateFolderFolders();
      if (folders.some((f) => f.name.toLowerCase() === trimmed.toLowerCase())) {
        return res.status(409).json({ success: false, error: "A private folder with this name already exists." });
      }
      const now = new Date().toISOString();
      const newFolder: VaultFolder = {
        id: `pf_folder_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
        name: trimmed,
        color: typeof color === "string" && /^#[0-9a-fA-F]{3,8}$/.test(color.trim()) ? color.trim() : "#F43F5E",
        createdAt: now,
        updatedAt: now
      };
      folders.push(newFolder);
      const revision = savePrivateFolderFolders(folders);
      const responseBody = { success: true, folder: newFolder, folders, revision };
      storeIdempotentResponse("private:folder", req, 200, responseBody);
      return res.json(responseBody);
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message || "Failed to create private folder." });
    }
  });

  app.patch("/api/vault/private-folder/folders/:id", requireVaultAuth, requirePrivateFolderAuth, (req, res) => {
    try {
      const { id } = req.params;
      const { name, color } = req.body || {};
      const folders = loadPrivateFolderFolders();
      const idx = folders.findIndex((f) => f.id === id);
      if (idx === -1) {
        return res.status(404).json({ success: false, error: "Private folder not found." });
      }
      const existing = folders[idx];
      if (existing.name === DEFAULT_PRIVATE_SUBFOLDER && typeof name === "string" && name.trim() !== DEFAULT_PRIVATE_SUBFOLDER) {
        return res.status(400).json({ success: false, error: "Default private folder cannot be renamed." });
      }
      const nextName = typeof name === "string" && name.trim() ? name.trim() : existing.name;
      if (
        nextName.toLowerCase() !== existing.name.toLowerCase() &&
        folders.some((f) => f.id !== id && f.name.toLowerCase() === nextName.toLowerCase())
      ) {
        return res.status(409).json({ success: false, error: "Another private folder already uses that name." });
      }
      const updatedFolder: VaultFolder = {
        ...existing,
        name: nextName,
        color: typeof color === "string" && /^#[0-9a-fA-F]{3,8}$/.test(color.trim()) ? color.trim() : existing.color,
        updatedAt: new Date().toISOString()
      };
      folders[idx] = updatedFolder;
      const revision = savePrivateFolderFolders(folders);

      let items: VaultItem[] | undefined;
      if (nextName !== existing.name) {
        const allItems = loadPrivateFolderItems();
        let anyMoved = false;
        const updatedItems = allItems.map((it) => {
          if (it.folder === existing.name) {
            anyMoved = true;
            return { ...it, folder: nextName, updatedAt: new Date().toISOString() };
          }
          return it;
        });
        if (anyMoved) {
          savePrivateFolderItems(updatedItems, { type: "sync" });
        }
        items = updatedItems;
      }

      return res.json({ success: true, folder: updatedFolder, folders, items, revision });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message || "Failed to update private folder." });
    }
  });

  app.delete("/api/vault/private-folder/folders/:id", requireVaultAuth, requirePrivateFolderAuth, (req, res) => {
    try {
      const { id } = req.params;
      const folders = loadPrivateFolderFolders();
      const idx = folders.findIndex((f) => f.id === id);
      if (idx === -1) {
        return res.status(404).json({ success: false, error: "Private folder not found." });
      }
      const target = folders[idx];
      if (target.name === DEFAULT_PRIVATE_SUBFOLDER) {
        return res.status(400).json({ success: false, error: "Default private folder cannot be deleted." });
      }

      folders.splice(idx, 1);
      const revision = savePrivateFolderFolders(folders);

      const allItems = loadPrivateFolderItems();
      let anyMoved = false;
      const updatedItems = allItems.map((it) => {
        if (it.folder === target.name) {
          anyMoved = true;
          return { ...it, folder: DEFAULT_PRIVATE_SUBFOLDER, updatedAt: new Date().toISOString() };
        }
        return it;
      });
      if (anyMoved) {
        savePrivateFolderItems(updatedItems, { type: "sync" });
      }

      return res.json({ success: true, folders, items: updatedItems, revision });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message || "Failed to delete private folder." });
    }
  });

  // PF-5. Create / Update Private Text Document (Dual-Layer Protected + Idempotency & Conflict Guard)
  app.post("/api/vault/private-folder/document", requireVaultAuth, requirePrivateFolderAuth, async (req, res) => {
    try {
      const cachedResp = getIdempotentResponse("private:doc", req);
      if (cachedResp) {
        return res.status(cachedResp.status).json(cachedResp.body);
      }

      const { id, name, description, folder, content, links, expectedUpdatedAt, forceOverwrite } = req.body || {};
      if (!name || typeof name !== "string" || !name.trim()) {
        return res.status(400).json({ success: false, error: "Document name is required." });
      }

      const items = loadPrivateFolderItems();
      const now = new Date().toISOString();

      const validatedLinks: Array<{ title: string; url: string; status?: "valid" | "invalid" | "warning" }> = [];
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

      const safeContent = typeof content === "string" ? content : "";
      const textBytes = Buffer.byteLength(safeContent, "utf-8");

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
            return res.status(409).json({
              success: false,
              code: "SYNC_CONFLICT",
              serverItem: existing,
              error: "A newer version of this private document was saved from another session."
            });
          }

          const updated: VaultItem = {
            ...existing,
            name: name.trim(),
            description: typeof description === "string" ? description.trim() : existing.description,
            category: "Private Folder",
            folder: normalizePrivateSubFolder(typeof folder === "string" ? folder : existing.folder),
            isProtected: true,
            content: safeContent,
            links: validatedLinks,
            sizeBytes: textBytes,
            updatedAt: now
          };
          items[index] = updated;
          if (existing.storedFileName) {
            const safePath = resolveSafePrivateFilePath(existing.storedFileName);
            if (safePath && fs.existsSync(safePath)) {
              try {
                fs.writeFileSync(safePath, safeContent, "utf-8");
              } catch {
                // Non-fatal; JSON content remains authoritative
              }
            }
          }
          const revision = savePrivateFolderItems(items, { type: "upsert", item: updated });
          const responseBody = { success: true, item: updated, revision, message: "Private document updated." };
          storeIdempotentResponse("private:doc", req, 200, responseBody);
          return res.json(responseBody);
        }
      }

      const newDoc: VaultItem = {
        id: `private_doc_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`,
        name: name.trim(),
        description: typeof description === "string" ? description.trim() : "",
        category: "Private Folder",
        folder: normalizePrivateSubFolder(folder),
        isProtected: true,
        fileType: "text",
        content: safeContent,
        links: validatedLinks,
        sizeBytes: textBytes,
        createdAt: now,
        updatedAt: now,
        createdBy: "Private Folder Owner"
      };

      items.unshift(newDoc);
      const revision = savePrivateFolderItems(items, { type: "upsert", item: newDoc });
      const responseBody = { success: true, item: newDoc, revision, message: "Private document created." };
      storeIdempotentResponse("private:doc", req, 200, responseBody);
      return res.json(responseBody);
    } catch (err: any) {
      console.error("[Vault Private Folder] Save document error:", err);
      return res.status(500).json({ success: false, error: err.message || "Failed to save private document." });
    }
  });

  // PF-6. Rename / Move / Update Private Folder Item (Dual-Layer Protected)
  app.patch("/api/vault/private-folder/items/:id", requireVaultAuth, requirePrivateFolderAuth, (req, res) => {
    try {
      const { id } = req.params;
      const { name, description, folder } = req.body || {};
      const items = loadPrivateFolderItems();
      const index = items.findIndex((i) => i.id === id);

      if (index === -1) {
        return res.status(404).json({ success: false, error: "Private item not found." });
      }

      const existing = items[index];
      const updated: VaultItem = {
        ...existing,
        name: typeof name === "string" && name.trim() ? name.trim() : existing.name,
        description: typeof description === "string" ? description.trim() : existing.description,
        folder: typeof folder === "string" && folder.trim() ? normalizePrivateSubFolder(folder) : normalizePrivateSubFolder(existing.folder),
        isProtected: true,
        updatedAt: new Date().toISOString()
      };

      items[index] = updated;
      const revision = savePrivateFolderItems(items, { type: "upsert", item: updated });
      return res.json({ success: true, item: updated, revision, message: "Private item updated." });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message || "Failed to update private item." });
    }
  });

  // PF-7. Upload File to Private Folder (Dual-Layer Protected, max 50MB, isolated storage, Idempotent)
  app.post("/api/vault/private-folder/upload", requireVaultAuth, requirePrivateFolderAuth, async (req, res) => {
    try {
      const cachedResp = getIdempotentResponse("private:upload", req);
      if (cachedResp) {
        return res.status(cachedResp.status).json(cachedResp.body);
      }

      const { name, fileName, description, folder, mimeType, base64Data } = req.body || {};
      if (!fileName || typeof fileName !== "string" || !base64Data || typeof base64Data !== "string") {
        return res.status(400).json({ success: false, error: "File name and file content are required." });
      }

      ensureDirectories();

      let cleanBase64 = base64Data;
      if (cleanBase64.includes(",")) {
        cleanBase64 = cleanBase64.split(",")[1];
      }

      const fileBuffer = Buffer.from(cleanBase64, "base64");
      const sizeBytes = fileBuffer.length;
      if (sizeBytes > MAX_UPLOAD_BYTES) {
        return res.status(413).json({ success: false, error: "File exceeds maximum 50MB limit." });
      }

      const rawExt = path.extname(path.basename(fileName)).toLowerCase().replace(".", "");
      const ext = /^[a-z0-9]{1,10}$/.test(rawExt) ? rawExt : "bin";
      const storedFileName = `private_${Date.now()}_${crypto.randomBytes(6).toString("hex")}.${ext}`;
      const filePath = resolveSafePrivateFilePath(storedFileName);
      if (!filePath) {
        return res.status(400).json({ success: false, error: "Invalid file path." });
      }

      fs.writeFileSync(filePath, fileBuffer);

      let detectedType: VaultItem["fileType"] = "other";
      if (isTextUpload(ext, mimeType)) detectedType = "text";
      else if (ext === "pdf") detectedType = "pdf";
      else if (["doc", "docx"].includes(ext)) detectedType = "doc";
      else if (["xls", "xlsx"].includes(ext)) detectedType = "xls";
      else if (["zip", "rar", "7z", "tar", "gz"].includes(ext)) detectedType = "zip";
      else if (["jpg", "jpeg"].includes(ext)) detectedType = "jpg";
      else if (ext === "png") detectedType = "png";
      else if (ext === "webp") detectedType = "webp";

      const inlineTextContent =
        detectedType === "text" && sizeBytes <= MAX_INLINE_TEXT_BYTES
          ? fileBuffer.toString("utf-8")
          : undefined;

      const now = new Date().toISOString();
      const safeOriginalName = path.basename(fileName.trim());
      const newItem: VaultItem = {
        id: `private_file_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`,
        name: typeof name === "string" && name.trim() ? name.trim() : safeOriginalName,
        description: typeof description === "string" ? description.trim() : "",
        category: "Private Folder",
        folder: normalizePrivateSubFolder(folder),
        isProtected: true,
        fileType: detectedType,
        originalFileName: safeOriginalName,
        storedFileName,
        mimeType: typeof mimeType === "string" && mimeType.trim() ? mimeType.trim() : "application/octet-stream",
        ...(inlineTextContent !== undefined ? { content: inlineTextContent } : {}),
        sizeBytes,
        createdAt: now,
        updatedAt: now,
        createdBy: "Private Folder Owner"
      };

      const items = loadPrivateFolderItems();
      items.unshift(newItem);
      const revision = savePrivateFolderItems(items, { type: "upsert", item: newItem });

      const responseBody = {
        success: true,
        item: newItem,
        revision,
        message: "File uploaded securely to Private Folder."
      };
      storeIdempotentResponse("private:upload", req, 200, responseBody);
      return res.json(responseBody);
    } catch (err: any) {
      console.error("[Vault Private Folder] Upload error:", err);
      return res.status(500).json({ success: false, error: err.message || "Failed to upload private file." });
    }
  });

  // PF-8. Download Private Folder File (Dual-Layer Protected + Path Traversal Guard)
  app.get("/api/vault/private-folder/download/:id", requireVaultAuth, requirePrivateFolderAuth, (req, res) => {
    try {
      const { id } = req.params;
      const items = loadPrivateFolderItems();
      const item = items.find((i) => i.id === id);

      if (!item) {
        return res.status(404).json({ success: false, error: "Private file not found." });
      }

      if (item.fileType === "text" && item.content !== undefined) {
        const safeTitle = item.name.replace(/["\r\n\\/]/g, "_");
        const downloadName = safeTitle.endsWith(".txt") ? safeTitle : `${safeTitle}.txt`;
        res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(downloadName)}"`);
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        return res.send(item.content);
      }

      if (item.storedFileName) {
        const filePath = resolveSafePrivateFilePath(item.storedFileName);
        if (!filePath || !fs.existsSync(filePath)) {
          return res.status(404).json({ success: false, error: "Physical private file is missing." });
        }
        const safeDownloadName = (item.originalFileName || item.name).replace(/["\r\n\\/]/g, "_");
        res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(safeDownloadName)}"`);
        res.setHeader("X-Content-Type-Options", "nosniff");
        if (item.mimeType) {
          res.setHeader("Content-Type", item.mimeType);
        }
        return res.sendFile(filePath);
      }

      return res.status(400).json({ success: false, error: "File cannot be downloaded." });
    } catch (err) {
      console.error("[Vault Private Folder] Download error:", err);
      return res.status(500).json({ success: false, error: "Download failed." });
    }
  });

  // PF-9. Delete Private Folder Item (Dual-Layer Protected + Path Traversal Guard)
  app.delete("/api/vault/private-folder/items/:id", requireVaultAuth, requirePrivateFolderAuth, (req, res) => {
    try {
      const { id } = req.params;
      const items = loadPrivateFolderItems();
      const index = items.findIndex((i) => i.id === id);

      if (index === -1) {
        return res.status(404).json({ success: false, error: "Private item not found." });
      }

      const item = items[index];
      if (item.storedFileName) {
        const filePath = resolveSafePrivateFilePath(item.storedFileName);
        if (filePath && fs.existsSync(filePath)) {
          try {
            fs.unlinkSync(filePath);
          } catch (e) {
            console.warn(`[Vault Private Folder] Could not remove file ${filePath}:`, e);
          }
        }
      }

      items.splice(index, 1);
      const revision = savePrivateFolderItems(items, { type: "delete", id });

      return res.json({ success: true, id, revision, message: "Item permanently deleted from Private Folder." });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });
}

// Standalone Express app factory so serverless platforms (e.g. Vercel /api/vault/*) serve the exact same Vault API
export function createVaultApp(): express.Application {
  const vaultApp = express();

  // Guard for serverless runtimes (e.g., Vercel) that pre-parse req.body and drain the request stream
  vaultApp.use((req, _res, next) => {
    if (req.body !== undefined && req.body !== null) {
      if (Buffer.isBuffer(req.body)) {
        try {
          req.body = JSON.parse(req.body.toString("utf-8"));
        } catch {
          // keep buffer if non-JSON
        }
      } else if (typeof req.body === "string") {
        const trimmed = req.body.trim();
        if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
          try {
            req.body = JSON.parse(trimmed);
          } catch {
            // keep raw string
          }
        }
      }
      (req as any)._body = true;
    } else if ((req as any).readableEnded) {
      req.body = {};
      (req as any)._body = true;
    }
    return next();
  });

  vaultApp.use(express.json({ limit: "50mb" }));
  vaultApp.use(express.urlencoded({ limit: "50mb", extended: true }));
  vaultApp.use(express.text({ type: "text/plain", limit: "1mb" }));

  // Return clean JSON instead of Express HTML on malformed JSON payloads
  vaultApp.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err) {
      const status = typeof err.status === "number" && err.status >= 400 && err.status < 500 ? err.status : 400;
      return res.status(status).json({
        success: false,
        error: "Invalid request payload. Please try again."
      });
    }
    return next();
  });

  // Strict same-origin CORS matching server.ts (no wildcard CORS on authenticated Vault endpoints)
  const configuredAppHosts = [process.env.APP_URL, process.env.SHARED_APP_URL, process.env.VERCEL_URL]
    .map((candidate) => {
      if (typeof candidate !== "string" || !candidate.trim()) return "";
      const withScheme = /^https?:\/\//i.test(candidate.trim()) ? candidate.trim() : `https://${candidate.trim()}`;
      try {
        return new URL(withScheme).host.trim().toLowerCase().replace(/:(443|80)$/, "");
      } catch {
        return "";
      }
    })
    .filter(Boolean);

  vaultApp.use((req, res, next) => {
    const requestOrigin = typeof req.headers.origin === "string" ? req.headers.origin : "";
    const forwardedHosts = typeof req.headers["x-forwarded-host"] === "string"
      ? req.headers["x-forwarded-host"].split(",").map((h) => h.trim()).filter(Boolean)
      : [];
    const directHost = typeof req.headers.host === "string" ? req.headers.host.trim() : "";

    if (requestOrigin && (forwardedHosts.length > 0 || directHost || configuredAppHosts.length > 0)) {
      try {
        const originHost = new URL(requestOrigin).host.trim().toLowerCase().replace(/:(443|80)$/, "");
        const allowedHosts = new Set(
          [...forwardedHosts, directHost, ...configuredAppHosts]
            .filter(Boolean)
            .map((h) => h.trim().toLowerCase().replace(/:(443|80)$/, ""))
        );
        if (originHost && allowedHosts.has(originHost)) {
          res.header("Access-Control-Allow-Origin", requestOrigin);
          res.header("Access-Control-Allow-Credentials", "true");
          res.header("Vary", "Origin");
        }
      } catch {
        // Ignore malformed Origin
      }
    }

    res.header(
      "Access-Control-Allow-Headers",
      "Origin, X-Requested-With, Content-Type, Accept, Authorization, x-admin-key, x-private-folder-token"
    );
    res.header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    if (req.method === "OPTIONS") {
      return res.sendStatus(204);
    }
    return next();
  });

  registerVaultRoutes(vaultApp);

  vaultApp.all("/api/vault/*", (req, res) => {
    return res.status(404).json({
      success: false,
      error: `Vault API endpoint '${req.method} ${req.path}' not found.`,
      isApi404: true
    });
  });

  return vaultApp;
}

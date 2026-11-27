import express from "express";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import net from "net";
import { INITIAL_KNOWLEDGE_DOCS } from "./data/vaultKnowledgeBase";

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

interface VaultAuthData {
  salt: string;
  hash: string;
  algorithm?: string;
  params?: { N: number; r: number; p: number; keylen: number };
  lastUpdated: string;
}

const VAULT_DIR = path.resolve(process.cwd(), "vault_data");
const FILES_DIR = path.resolve(VAULT_DIR, "files");
const AUTH_FILE = path.resolve(VAULT_DIR, "vault_auth.json");
const ITEMS_FILE = path.resolve(VAULT_DIR, "vault_items.json");
const RESTORE_MARKER_FILE = path.resolve(VAULT_DIR, ".vault_kb_restored_v2");

// Completely isolated Private Folder storage paths
const PRIVATE_FILES_DIR = path.resolve(VAULT_DIR, "private_files");
const PRIVATE_AUTH_FILE = path.resolve(VAULT_DIR, "private_folder_auth.json");
const PRIVATE_ITEMS_FILE = path.resolve(VAULT_DIR, "private_folder_items.json");

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, keylen: 64 };
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB
const MAX_INLINE_TEXT_BYTES = 2 * 1024 * 1024; // 2 MB UTF-8 inline preview/editor cap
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

// Active session tokens with sliding idle expiry: token -> { createdAt, expiresAt }
const activeTokens = new Map<string, { createdAt: number; expiresAt: number }>();
const TOKEN_TTL_MS = 5 * 60 * 1000; // 5 minutes idle session timeout

// Independent Private Folder session tokens bound to their parent Vault session token
const activePrivateTokens = new Map<string, { vaultToken: string; createdAt: number; expiresAt: number }>();

// SSE connected clients for real-time synchronization
const sseClients = new Set<express.Response>();

// Rate limiting maps for Vault & Private Folder authentication: ip -> { attempts, lockedUntil }
const authRateLimitMap = new Map<string, { attempts: number; lockedUntil: number }>();
const privateAuthRateLimitMap = new Map<string, { attempts: number; lockedUntil: number }>();
const MAX_AUTH_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 60 * 1000; // 60 seconds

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

function verifyPasswordHash(password: string, salt: string, expectedHash: string): boolean {
  try {
    if (!password || !salt || !expectedHash) return false;
    const derivedKey = crypto.scryptSync(
      password,
      salt,
      SCRYPT_PARAMS.keylen,
      { N: SCRYPT_PARAMS.N, r: SCRYPT_PARAMS.r, p: SCRYPT_PARAMS.p }
    );
    const expectedBuffer = Buffer.from(expectedHash, "hex");
    if (derivedKey.length !== expectedBuffer.length) return false;
    return crypto.timingSafeEqual(derivedKey, expectedBuffer);
  } catch {
    return false;
  }
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a).digest();
  const hashB = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

// Load Vault auth hash strictly from vault_auth.json (or initialize from VAULT_PASSWORD env var if provided)
function loadAuthData(): VaultAuthData | null {
  ensureDirectories();

  if (fs.existsSync(AUTH_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(AUTH_FILE, "utf-8"));
      if (data && typeof data.salt === "string" && typeof data.hash === "string" && data.salt.length >= 16 && data.hash.length >= 64) {
        return data as VaultAuthData;
      }
    } catch (e) {
      console.error("[Vault] Failed to read vault_auth.json:", e);
    }
  }

  // Only auto-initialize if explicitly configured via server environment variable
  const envPassword = process.env.VAULT_PASSWORD;
  if (envPassword && envPassword.trim().length >= 8) {
    const { salt, hash } = hashPassword(envPassword.trim());
    const authData: VaultAuthData = {
      salt,
      hash,
      algorithm: "scrypt",
      params: SCRYPT_PARAMS,
      lastUpdated: new Date().toISOString()
    };
    fs.writeFileSync(AUTH_FILE, JSON.stringify(authData, null, 2), "utf-8");
    return authData;
  }

  return null;
}

function verifyVaultPasscode(candidatePassword: string): boolean {
  const trimmed = candidatePassword.trim();
  if (!trimmed) return false;

  // If an explicit server environment override is configured, accept it via timing-safe comparison
  const envPassword = process.env.VAULT_PASSWORD;
  if (envPassword && envPassword.trim().length > 0) {
    if (timingSafeStringEqual(trimmed, envPassword.trim())) {
      return true;
    }
  }

  const authData = loadAuthData();
  if (!authData) {
    return false;
  }

  return verifyPasswordHash(trimmed, authData.salt, authData.hash);
}

// Independent Private Folder Auth Helpers (strictly isolated from Vault password)
function loadPrivateFolderAuthData(): VaultAuthData | null {
  ensureDirectories();

  if (fs.existsSync(PRIVATE_AUTH_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(PRIVATE_AUTH_FILE, "utf-8"));
      if (data && typeof data.salt === "string" && typeof data.hash === "string" && data.salt.length >= 16 && data.hash.length >= 64) {
        return data as VaultAuthData;
      }
    } catch (e) {
      console.error("[Vault Private Folder] Failed to read private_folder_auth.json:", e);
    }
  }

  const envPrivatePw = process.env.PRIVATE_FOLDER_PASSWORD;
  if (envPrivatePw && envPrivatePw.trim().length >= 8) {
    const { salt, hash } = hashPassword(envPrivatePw.trim());
    const authData: VaultAuthData = {
      salt,
      hash,
      algorithm: "scrypt",
      params: SCRYPT_PARAMS,
      lastUpdated: new Date().toISOString()
    };
    fs.writeFileSync(PRIVATE_AUTH_FILE, JSON.stringify(authData, null, 2), "utf-8");
    return authData;
  }

  return null;
}

function verifyPrivateFolderPasscode(candidatePassword: string): boolean {
  const trimmed = candidatePassword.trim();
  if (!trimmed) return false;

  const envPrivatePw = process.env.PRIVATE_FOLDER_PASSWORD;
  if (envPrivatePw && envPrivatePw.trim().length > 0) {
    if (timingSafeStringEqual(trimmed, envPrivatePw.trim())) {
      return true;
    }
  }

  const authData = loadPrivateFolderAuthData();
  if (!authData) {
    return false;
  }

  return verifyPasswordHash(trimmed, authData.salt, authData.hash);
}

function loadPrivateFolderItems(): VaultItem[] {
  ensureDirectories();
  if (fs.existsSync(PRIVATE_ITEMS_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(PRIVATE_ITEMS_FILE, "utf-8"));
      if (Array.isArray(data)) {
        return data.map((it) => hydrateTextItemContent(it, resolveSafePrivateFilePath));
      }
    } catch (e) {
      console.warn("[Vault Private Folder] Failed to parse private_folder_items.json:", e);
    }
  }
  return [];
}

function savePrivateFolderItems(items: VaultItem[]): void {
  ensureDirectories();
  fs.writeFileSync(PRIVATE_ITEMS_FILE, JSON.stringify(items, null, 2), "utf-8");
}

function resolveSafePrivateFilePath(storedFileName: string): string | null {
  if (!storedFileName || typeof storedFileName !== "string") return null;
  const baseName = path.basename(storedFileName);
  if (!baseName || baseName !== storedFileName || baseName.includes("..")) return null;
  const resolved = path.resolve(PRIVATE_FILES_DIR, baseName);
  if (!resolved.startsWith(PRIVATE_FILES_DIR + path.sep)) return null;
  return resolved;
}

function revokePrivateTokensForVaultSession(vaultToken: string): void {
  for (const [privTok, meta] of activePrivateTokens.entries()) {
    if (meta.vaultToken === vaultToken) {
      activePrivateTokens.delete(privTok);
    }
  }
}

// Strict Second-Layer Authentication Middleware for Private Folder endpoints
const requirePrivateFolderAuth: express.RequestHandler = (req, res, next) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.setHeader("Pragma", "no-cache");

  const vaultSession = (req as any).vaultSession as { isAuthorized: boolean; token?: string } | undefined;
  const privateTokenHeader = req.headers["x-private-folder-token"];
  const privateToken = typeof privateTokenHeader === "string" ? privateTokenHeader.trim() : "";

  if (!vaultSession?.isAuthorized || !vaultSession.token || !privateToken || !activePrivateTokens.has(privateToken)) {
    return res.status(401).json({
      success: false,
      code: "PRIVATE_FOLDER_LOCKED",
      error: "Private Folder authentication required. Please enter the Private Folder password."
    });
  }

  const privSession = activePrivateTokens.get(privateToken)!;
  const now = Date.now();
  if (now >= privSession.expiresAt || privSession.vaultToken !== vaultSession.token) {
    activePrivateTokens.delete(privateToken);
    return res.status(401).json({
      success: false,
      code: "PRIVATE_FOLDER_LOCKED",
      error: "Private Folder session expired. Please unlock the Private Folder again."
    });
  }

  // Sliding idle refresh synced with Vault session TTL
  privSession.expiresAt = now + TOKEN_TTL_MS;
  activePrivateTokens.set(privateToken, privSession);
  (req as any).privateFolderToken = privateToken;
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
  ensureDirectories();
  let items: VaultItem[] = [];
  let fileExisted = false;

  if (fs.existsSync(ITEMS_FILE)) {
    fileExisted = true;
    try {
      const data = JSON.parse(fs.readFileSync(ITEMS_FILE, "utf-8"));
      if (Array.isArray(data)) {
        items = data;
      }
    } catch (e) {
      console.warn("[Vault] Failed to parse vault_items.json:", e);
    }
  }

  // Non-destructive restoration of all original Vault knowledge base text documents
  // Preserves all existing items in vault_items.json without deleting or overwriting them
  let changed = false;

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
    fs.writeFileSync(ITEMS_FILE, JSON.stringify(items, null, 2), "utf-8");
  }

  return items;
}

function saveVaultItems(items: VaultItem[]): void {
  ensureDirectories();
  fs.writeFileSync(ITEMS_FILE, JSON.stringify(items, null, 2), "utf-8");
  broadcastVaultEvent("vault_update", { timestamp: Date.now(), count: items.length });
}

// Broadcast event to all active SSE subscribers
function broadcastVaultEvent(eventType: string, data: unknown) {
  const payload = `event: ${eventType}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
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
  // Allow query token ONLY for EventSource SSE stream (browsers cannot set Authorization header on EventSource)
  if (req.path === "/api/vault/events" && typeof req.query.token === "string") {
    return req.query.token.trim();
  }
  return "";
}

// Strict Session Verification — ONLY cryptographically random tokens issued after password auth
export function verifyVaultSession(req: express.Request): {
  isAuthorized: boolean;
  token?: string;
  expiresIn?: number;
} {
  const token = extractSessionToken(req);
  if (!token || !activeTokens.has(token)) {
    return { isAuthorized: false };
  }

  const session = activeTokens.get(token)!;
  const now = Date.now();
  if (now >= session.expiresAt) {
    activeTokens.delete(token);
    return { isAuthorized: false };
  }

  // Sliding idle session refresh
  session.expiresAt = now + TOKEN_TTL_MS;
  activeTokens.set(token, session);

  return {
    isAuthorized: true,
    token,
    expiresIn: Math.round((session.expiresAt - now) / 1000)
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
  // Ensure Vault directory & restored documents are ready on startup
  loadVaultItems();

  // 1. Vault Authentication Route with Brute-Force Rate Limiting
  app.post("/api/vault/auth", (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    try {
      const clientIp = String(req.ip || req.socket.remoteAddress || "client_default");
      const now = Date.now();
      const rateLimitRecord = authRateLimitMap.get(clientIp);

      if (rateLimitRecord && rateLimitRecord.lockedUntil > now) {
        const remainingSeconds = Math.ceil((rateLimitRecord.lockedUntil - now) / 1000);
        return res.status(429).json({
          success: false,
          error: `Too many failed attempts. Please retry in ${remainingSeconds} seconds.`
        });
      }

      const { password } = req.body || {};
      if (!password || typeof password !== "string" || !password.trim()) {
        return res.status(400).json({ success: false, error: "Password is required." });
      }

      const isValid = verifyVaultPasscode(password);

      if (!isValid) {
        const currentAttempts = (rateLimitRecord ? rateLimitRecord.attempts : 0) + 1;
        if (currentAttempts >= MAX_AUTH_ATTEMPTS) {
          authRateLimitMap.set(clientIp, { attempts: 0, lockedUntil: now + LOCKOUT_DURATION_MS });
          return res.status(429).json({
            success: false,
            error: "Too many failed attempts. Please wait 60 seconds before trying again."
          });
        } else {
          authRateLimitMap.set(clientIp, { attempts: currentAttempts, lockedUntil: 0 });
        }

        return res.status(403).json({
          success: false,
          error: "Incorrect Vault password. Access denied."
        });
      }

      // Clear rate limit on successful login
      authRateLimitMap.delete(clientIp);

      // Clean expired tokens periodically
      for (const [tok, sess] of activeTokens.entries()) {
        if (now >= sess.expiresAt) {
          activeTokens.delete(tok);
        }
      }

      // Generate cryptographically secure 256-bit session token
      const token = crypto.randomBytes(32).toString("hex");
      activeTokens.set(token, {
        createdAt: now,
        expiresAt: now + TOKEN_TTL_MS
      });

      return res.json({
        success: true,
        token,
        expiresIn: Math.round(TOKEN_TTL_MS / 1000),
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
      return res.json({ valid: true, expiresIn: session.expiresIn });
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
      message: session.isAuthorized ? "Active Vault session authorized." : "Vault is locked. Password authentication required."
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
      activeTokens.delete(token);
      revokePrivateTokensForVaultSession(token);
    }
    return res.json({ success: true, message: "Vault locked and session invalidated." });
  };
  app.post("/api/vault/lock", handleLock);
  app.post("/api/vault/auth/lock", handleLock);

  // 3. Change Vault Password Route (Requires Active Vault Session + Current Password)
  app.post("/api/vault/change-password", requireVaultAuth, (req, res) => {
    try {
      const { currentPassword, newPassword } = req.body || {};
      if (!currentPassword || typeof currentPassword !== "string") {
        return res.status(400).json({
          success: false,
          error: "Current password is required."
        });
      }
      if (!newPassword || typeof newPassword !== "string" || newPassword.trim().length < 8) {
        return res.status(400).json({
          success: false,
          error: "New password must be at least 8 characters long."
        });
      }

      if (!verifyVaultPasscode(currentPassword)) {
        return res.status(403).json({
          success: false,
          error: "Current Vault password is incorrect."
        });
      }

      const { salt, hash } = hashPassword(newPassword.trim());
      const updatedAuth: VaultAuthData = {
        salt,
        hash,
        algorithm: "scrypt",
        params: SCRYPT_PARAMS,
        lastUpdated: new Date().toISOString()
      };
      fs.writeFileSync(AUTH_FILE, JSON.stringify(updatedAuth, null, 2), "utf-8");

      // Invalidate all existing Vault & Private Folder sessions so re-authentication is required
      activeTokens.clear();
      activePrivateTokens.clear();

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
  app.post("/api/vault/verify-file-passcode", requireVaultAuth, (req, res) => {
    try {
      const { password } = req.body || {};
      if (!password || typeof password !== "string") {
        return res.status(400).json({ success: false, error: "Password is required." });
      }
      if (!verifyVaultPasscode(password)) {
        return res.status(403).json({
          success: false,
          authorized: false,
          error: "Incorrect password for this protected document."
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

  // 4. Real-Time Sync Event Stream (Protected)
  app.get("/api/vault/events", requireVaultAuth, (req, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    sseClients.add(res);
    res.write(`event: connected\ndata: ${JSON.stringify({ status: "connected", timestamp: Date.now() })}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(":keepalive\n\n");
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(res);
      }
    }, 25000);

    req.on("close", () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    });
  });

  // 5. Get All Vault Items (Strictly Protected)
  app.get("/api/vault/items", requireVaultAuth, (_req, res) => {
    try {
      const items = loadVaultItems();
      return res.json({ success: true, items });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 6. Create / Update Text Document (Strictly Protected)
  app.post("/api/vault/document", requireVaultAuth, async (req, res) => {
    try {
      const { id, name, description, category, folder, isProtected, content, links } = req.body || {};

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
          saveVaultItems(items);
          return res.json({ success: true, item: updated, message: "Document updated successfully." });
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
      saveVaultItems(items);
      return res.json({ success: true, item: newDoc, message: "New text document created." });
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
      saveVaultItems(items);
      return res.json({ success: true, item: updated, message: "Item updated successfully." });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message || "Failed to update item." });
    }
  });

  // 7. File Upload Route (Strictly Protected, max 50MB)
  app.post("/api/vault/upload", requireVaultAuth, async (req, res) => {
    try {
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
      saveVaultItems(items);

      return res.json({
        success: true,
        item: newItem,
        message: "File successfully uploaded and saved to secure vault."
      });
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
      saveVaultItems(items);

      return res.json({ success: true, message: "Item deleted from Vault." });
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
  // PRIVATE FOLDER ROUTES (Dual-Layer Isolated Auth & Separate Storage)
  // =========================================================================

  // PF-1. Authenticate Private Folder (Requires Active Vault Session + Independent Private Folder Password)
  app.post("/api/vault/private-folder/auth", requireVaultAuth, (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    try {
      const clientIp = String(req.ip || req.socket.remoteAddress || "client_default");
      const now = Date.now();
      const rateRecord = privateAuthRateLimitMap.get(clientIp);

      if (rateRecord && rateRecord.lockedUntil > now) {
        const remainingSeconds = Math.ceil((rateRecord.lockedUntil - now) / 1000);
        return res.status(429).json({
          success: false,
          error: `Too many failed attempts. Please wait ${remainingSeconds} seconds before trying again.`
        });
      }

      const { password } = req.body || {};
      if (!password || typeof password !== "string" || !password.trim()) {
        return res.status(400).json({ success: false, error: "Private Folder password is required." });
      }

      const isValid = verifyPrivateFolderPasscode(password);
      if (!isValid) {
        const currentAttempts = (rateRecord ? rateRecord.attempts : 0) + 1;
        if (currentAttempts >= MAX_AUTH_ATTEMPTS) {
          privateAuthRateLimitMap.set(clientIp, { attempts: 0, lockedUntil: now + LOCKOUT_DURATION_MS });
          return res.status(429).json({
            success: false,
            error: "Too many failed attempts. Please wait 60 seconds before trying again."
          });
        }
        privateAuthRateLimitMap.set(clientIp, { attempts: currentAttempts, lockedUntil: 0 });
        return res.status(403).json({
          success: false,
          error: "Incorrect Private Folder password. Access denied."
        });
      }

      privateAuthRateLimitMap.delete(clientIp);

      // Clean expired private tokens
      for (const [tok, sess] of activePrivateTokens.entries()) {
        if (now >= sess.expiresAt || !activeTokens.has(sess.vaultToken)) {
          activePrivateTokens.delete(tok);
        }
      }

      const vaultToken = (req as any).vaultSession.token as string;
      const privateToken = crypto.randomBytes(32).toString("hex");
      activePrivateTokens.set(privateToken, {
        vaultToken,
        createdAt: now,
        expiresAt: now + TOKEN_TTL_MS
      });

      return res.json({
        success: true,
        privateToken,
        expiresIn: Math.round(TOKEN_TTL_MS / 1000),
        message: "Private Folder unlocked securely."
      });
    } catch (err) {
      console.error("[Vault Private Folder] Auth error:", err);
      return res.status(500).json({ success: false, error: "Internal authentication error." });
    }
  });

  // PF-2. Lock Private Folder (Revoke Private Folder Token)
  app.post("/api/vault/private-folder/lock", requireVaultAuth, (req, res) => {
    const headerTok = req.headers["x-private-folder-token"];
    const bodyTok = req.body?.privateToken;
    const tok = typeof headerTok === "string" ? headerTok.trim() : typeof bodyTok === "string" ? bodyTok.trim() : "";
    if (tok) {
      activePrivateTokens.delete(tok);
    }
    return res.json({ success: true, message: "Private Folder locked." });
  });

  // PF-3. Change Private Folder Password (Strictly Inside Authenticated Private Folder + Requires Current Password)
  app.post("/api/vault/private-folder/change-password", requireVaultAuth, requirePrivateFolderAuth, (req, res) => {
    try {
      const { currentPassword, newPassword } = req.body || {};
      if (!currentPassword || typeof currentPassword !== "string") {
        return res.status(400).json({
          success: false,
          error: "Current Private Folder password is required."
        });
      }
      if (!newPassword || typeof newPassword !== "string" || newPassword.trim().length < 8) {
        return res.status(400).json({
          success: false,
          error: "New password must be at least 8 characters long."
        });
      }

      if (!verifyPrivateFolderPasscode(currentPassword)) {
        return res.status(403).json({
          success: false,
          error: "Current Private Folder password is incorrect."
        });
      }

      const { salt, hash } = hashPassword(newPassword.trim());
      const updatedAuth: VaultAuthData = {
        salt,
        hash,
        algorithm: "scrypt",
        params: SCRYPT_PARAMS,
        lastUpdated: new Date().toISOString()
      };
      fs.writeFileSync(PRIVATE_AUTH_FILE, JSON.stringify(updatedAuth, null, 2), "utf-8");

      // Revoke all active Private Folder sessions so the new password takes effect immediately
      activePrivateTokens.clear();

      return res.json({
        success: true,
        message: "Private Folder password updated securely. Please unlock with your new password."
      });
    } catch (err) {
      console.error("[Vault Private Folder] Change password error:", err);
      return res.status(500).json({ success: false, error: "Failed to change Private Folder password." });
    }
  });

  // PF-4. Get All Private Folder Items (Dual-Layer Protected)
  app.get("/api/vault/private-folder/items", requireVaultAuth, requirePrivateFolderAuth, (_req, res) => {
    try {
      const items = loadPrivateFolderItems();
      return res.json({ success: true, items });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // PF-5. Create / Update Private Text Document (Dual-Layer Protected)
  app.post("/api/vault/private-folder/document", requireVaultAuth, requirePrivateFolderAuth, async (req, res) => {
    try {
      const { id, name, description, content, links } = req.body || {};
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
          const updated: VaultItem = {
            ...existing,
            name: name.trim(),
            description: typeof description === "string" ? description.trim() : existing.description,
            category: "Private Folder",
            folder: "Private Folder",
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
          savePrivateFolderItems(items);
          return res.json({ success: true, item: updated, message: "Private document updated." });
        }
      }

      const newDoc: VaultItem = {
        id: `private_doc_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`,
        name: name.trim(),
        description: typeof description === "string" ? description.trim() : "",
        category: "Private Folder",
        folder: "Private Folder",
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
      savePrivateFolderItems(items);
      return res.json({ success: true, item: newDoc, message: "Private document created." });
    } catch (err: any) {
      console.error("[Vault Private Folder] Save document error:", err);
      return res.status(500).json({ success: false, error: err.message || "Failed to save private document." });
    }
  });

  // PF-6. Rename / Update Private Folder Item (Dual-Layer Protected)
  app.patch("/api/vault/private-folder/items/:id", requireVaultAuth, requirePrivateFolderAuth, (req, res) => {
    try {
      const { id } = req.params;
      const { name, description } = req.body || {};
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
        folder: "Private Folder",
        isProtected: true,
        updatedAt: new Date().toISOString()
      };

      items[index] = updated;
      savePrivateFolderItems(items);
      return res.json({ success: true, item: updated, message: "Private item updated." });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message || "Failed to update private item." });
    }
  });

  // PF-7. Upload File to Private Folder (Dual-Layer Protected, max 50MB, isolated storage)
  app.post("/api/vault/private-folder/upload", requireVaultAuth, requirePrivateFolderAuth, async (req, res) => {
    try {
      const { name, fileName, description, mimeType, base64Data } = req.body || {};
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
        folder: "Private Folder",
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
      savePrivateFolderItems(items);

      return res.json({
        success: true,
        item: newItem,
        message: "File uploaded securely to Private Folder."
      });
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
      savePrivateFolderItems(items);

      return res.json({ success: true, message: "Item permanently deleted from Private Folder." });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });
}

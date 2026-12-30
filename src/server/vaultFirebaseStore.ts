import fs from "fs";
import path from "path";
import { initializeApp, getApps, getApp, type App } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import type { VaultItem, VaultFolder, VaultSettings, VaultAuditEvent } from "../serverVault.js";

// =========================================================================
// TYPES
// =========================================================================

export type CloudStorageBackendMode =
  | "firebase_cloud"      // Firestore + Firebase Cloud Storage both verified writable
  | "firebase_firestore"  // Firestore verified writable (encrypted binary blobs chunked in Firestore)
  | "permission_denied"   // Reached Firebase, but IAM role not yet granted to service account
  | "unavailable"         // ADC / network unavailable or project not configured
  | "uninitialized";

export interface CloudHealthSnapshot {
  status: CloudStorageBackendMode;
  firestoreConnected: boolean;
  storageBucketConnected: boolean;
  projectId: string;
  databaseId: string;
  storageBucket: string;
  lastCheckedAt: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
}

interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
}

interface CloudSyncState {
  mainRevision: number;
  secretRevision: number;
  seededAt?: string;
  updatedAt?: string;
}

// =========================================================================
// CONSTANTS
// =========================================================================

const COLLECTIONS = {
  mainItems: "vault_items",
  mainFolders: "vault_folders",
  secretItems: "vault_secret_items",
  secretFolders: "vault_secret_folders",
  meta: "vault_meta",
  fileChunks: "vault_file_chunks"
} as const;

const META_DOCS = {
  syncState: "sync_state",
  settings: "settings",
  permissions: "permissions",
  mainAuth: "main_auth",
  secretAuth: "secret_auth",
  auditLogs: "audit_logs"
} as const;

const PROBE_OK_CACHE_MS = 60 * 1000;
const PROBE_ERR_CACHE_MS = 20 * 1000;
const SYNC_META_CACHE_MS = 2500;
const CHUNK_RAW_BYTES = 700 * 1024; // 700 KB binary -> ~933 KB base64 (< 1 MB Firestore doc limit)

// =========================================================================
// CONFIG LOADING & SAFE SINGLETON INITIALIZATION (ADC ONLY — NO KEY FILES)
// =========================================================================

function loadFirebaseAppletConfig(): FirebaseAppletConfig {
  const candidates = [
    path.join(process.cwd(), "firebase-applet-config.json"),
    path.resolve(process.cwd(), "..", "firebase-applet-config.json")
  ];
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        const parsed = JSON.parse(fs.readFileSync(filePath, "utf-8")) as FirebaseAppletConfig;
        if (parsed && typeof parsed === "object") {
          return parsed;
        }
      }
    } catch {
      // ignore unreadable candidate path
    }
  }
  return {};
}

const appletConfig = loadFirebaseAppletConfig();
const PROJECT_ID = (
  process.env.FIREBASE_PROJECT_ID ||
  process.env.GOOGLE_CLOUD_PROJECT ||
  appletConfig.projectId ||
  ""
).trim();
const RAW_DB_ID = (
  process.env.FIREBASE_DATABASE_ID ||
  appletConfig.firestoreDatabaseId ||
  ""
).trim();
const STORAGE_BUCKET = (
  process.env.FIREBASE_STORAGE_BUCKET ||
  appletConfig.storageBucket ||
  ""
).trim();

const IS_PLACEHOLDER =
  !PROJECT_ID ||
  PROJECT_ID === "remixed-project-id" ||
  RAW_DB_ID === "remixed-firestore-database-id";

let adminApp: App | null = null;
let firestoreDb: Firestore | null = null;
let firestoreSettingsApplied = false;

let healthState: CloudHealthSnapshot = {
  status: "uninitialized",
  firestoreConnected: false,
  storageBucketConnected: false,
  projectId: PROJECT_ID,
  databaseId: RAW_DB_ID || "(default)",
  storageBucket: STORAGE_BUCKET,
  lastCheckedAt: null,
  lastErrorCode: null,
  lastErrorMessage: null
};
let lastProbeTime = 0;
let lastSyncStateCache: { data: CloudSyncState; fetchedAt: number } | null = null;

function isPermissionDeniedError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: unknown; message?: unknown; status?: unknown; details?: unknown };
  const codeStr = String(e.code ?? "");
  const msg = String(e.message ?? "");
  const details = String(e.details ?? "");
  return (
    codeStr === "7" ||
    codeStr === "PERMISSION_DENIED" ||
    codeStr === "permission-denied" ||
    codeStr === "403" ||
    e.status === 403 ||
    /PERMISSION_DENIED|Missing or insufficient permissions|does not have .* access|forbidden/i.test(msg + " " + details)
  );
}

function classifyError(err: unknown): { code: string; message: string; isPermDenied: boolean } {
  const isPermDenied = isPermissionDeniedError(err);
  if (isPermDenied) {
    return {
      code: "PERMISSION_DENIED",
      message: "IAM role missing for server-side Firebase access. Grant roles/datastore.user (and roles/storage.objectAdmin for Cloud Storage) on the project.",
      isPermDenied: true
    };
  }
  const e = err as { code?: unknown; message?: unknown };
  const rawMsg = typeof e?.message === "string" ? e.message.slice(0, 220) : "Firebase cloud backend unreachable.";
  const rawCode = e?.code ? String(e.code) : "UNAVAILABLE";
  return { code: rawCode, message: rawMsg, isPermDenied: false };
}

function ensureAdminFirestore(): Firestore | null {
  if (IS_PLACEHOLDER) return null;
  try {
    if (!adminApp) {
      adminApp = getApps().length
        ? getApp()
        : initializeApp({
            projectId: PROJECT_ID,
            ...(STORAGE_BUCKET ? { storageBucket: STORAGE_BUCKET } : {})
          });
    }
    if (!firestoreDb) {
      // Exact admin-sdk.md rule: pass firestoreDatabaseId as 2nd arg when set and not "(default)"
      firestoreDb =
        RAW_DB_ID && RAW_DB_ID !== "(default)"
          ? getFirestore(adminApp, RAW_DB_ID)
          : getFirestore(adminApp);
    }
    if (!firestoreSettingsApplied) {
      try {
        firestoreDb.settings({ ignoreUndefinedProperties: true });
      } catch {
        // Already configured in this process
      }
      firestoreSettingsApplied = true;
    }
    return firestoreDb;
  } catch (err) {
    const info = classifyError(err);
    healthState = {
      ...healthState,
      status: info.isPermDenied ? "permission_denied" : "unavailable",
      firestoreConnected: false,
      storageBucketConnected: false,
      lastCheckedAt: new Date().toISOString(),
      lastErrorCode: info.code,
      lastErrorMessage: info.message
    };
    return null;
  }
}

function getStorageBucketHandle() {
  if (!adminApp || !STORAGE_BUCKET) return null;
  try {
    return getStorage(adminApp).bucket(STORAGE_BUCKET);
  } catch {
    return null;
  }
}

function stripUndefined<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj)) as T;
}

function sanitizeDocId(raw: string): string {
  return raw.replace(/[/\\#?%\x00-\x1f]/g, "_").slice(0, 128);
}

// =========================================================================
// HEALTH & REAL CONNECTIVITY PROBE
// =========================================================================

export function getCachedCloudHealth(): CloudHealthSnapshot {
  return { ...healthState };
}

export async function probeFirebaseCloud(force = false): Promise<CloudHealthSnapshot> {
  const now = Date.now();
  const ttl = healthState.firestoreConnected ? PROBE_OK_CACHE_MS : PROBE_ERR_CACHE_MS;
  if (!force && lastProbeTime > 0 && now - lastProbeTime < ttl) {
    return { ...healthState };
  }
  lastProbeTime = now;

  if (IS_PLACEHOLDER) {
    healthState = {
      ...healthState,
      status: "unavailable",
      firestoreConnected: false,
      storageBucketConnected: false,
      lastCheckedAt: new Date().toISOString(),
      lastErrorCode: "NOT_CONFIGURED",
      lastErrorMessage: "Firebase project configuration is missing or still uses placeholder values."
    };
    return { ...healthState };
  }

  const db = ensureAdminFirestore();
  if (!db) {
    return { ...healthState };
  }

  let firestoreOk = false;
  let storageOk = false;
  let lastErrorCode: string | null = null;
  let lastErrorMessage: string | null = null;
  let isPermDenied = false;

  try {
    const syncRef = db.collection(COLLECTIONS.meta).doc(META_DOCS.syncState);
    const snap = await syncRef.get();
    firestoreOk = true;
    if (snap.exists) {
      const data = snap.data() as Partial<CloudSyncState>;
      lastSyncStateCache = {
        data: {
          mainRevision: Number(data?.mainRevision || 0),
          secretRevision: Number(data?.secretRevision || 0),
          seededAt: typeof data?.seededAt === "string" ? data.seededAt : undefined,
          updatedAt: typeof data?.updatedAt === "string" ? data.updatedAt : undefined
        },
        fetchedAt: now
      };
    }
  } catch (err) {
    const info = classifyError(err);
    firestoreOk = false;
    lastErrorCode = info.code;
    lastErrorMessage = info.message;
    isPermDenied = info.isPermDenied;
  }

  if (firestoreOk && STORAGE_BUCKET) {
    try {
      const bucket = getStorageBucketHandle();
      if (bucket) {
        const [exists] = await bucket.exists();
        storageOk = Boolean(exists);
      }
    } catch {
      storageOk = false;
    }
  }

  const status: CloudStorageBackendMode = firestoreOk
    ? storageOk
      ? "firebase_cloud"
      : "firebase_firestore"
    : isPermDenied
      ? "permission_denied"
      : "unavailable";

  healthState = {
    status,
    firestoreConnected: firestoreOk,
    storageBucketConnected: storageOk,
    projectId: PROJECT_ID,
    databaseId: RAW_DB_ID || "(default)",
    storageBucket: STORAGE_BUCKET,
    lastCheckedAt: new Date().toISOString(),
    lastErrorCode,
    lastErrorMessage
  };
  return { ...healthState };
}

export function isCloudFirestoreActive(): boolean {
  return healthState.firestoreConnected;
}

function recordCloudWriteFailure(err: unknown): void {
  const info = classifyError(err);
  healthState = {
    ...healthState,
    status: info.isPermDenied ? "permission_denied" : "unavailable",
    firestoreConnected: false,
    storageBucketConnected: false,
    lastCheckedAt: new Date().toISOString(),
    lastErrorCode: info.code,
    lastErrorMessage: info.message
  };
  lastProbeTime = Date.now();
}

// =========================================================================
// SYNC STATE & MONOTONIC CLOUD REVISION (KILLS THE 8 -> 9 -> 8 TRAP!)
// =========================================================================

export async function readCloudSyncState(force = false): Promise<CloudSyncState | null> {
  if (!healthState.firestoreConnected) {
    await probeFirebaseCloud(false);
  }
  if (!healthState.firestoreConnected) return null;

  const now = Date.now();
  if (!force && lastSyncStateCache && now - lastSyncStateCache.fetchedAt < SYNC_META_CACHE_MS) {
    return { ...lastSyncStateCache.data };
  }

  const db = ensureAdminFirestore();
  if (!db) return null;

  try {
    const snap = await db.collection(COLLECTIONS.meta).doc(META_DOCS.syncState).get();
    const raw = snap.exists ? (snap.data() as Partial<CloudSyncState>) : {};
    const state: CloudSyncState = {
      mainRevision: typeof raw.mainRevision === "number" && Number.isFinite(raw.mainRevision) ? raw.mainRevision : 0,
      secretRevision: typeof raw.secretRevision === "number" && Number.isFinite(raw.secretRevision) ? raw.secretRevision : 0,
      seededAt: typeof raw.seededAt === "string" ? raw.seededAt : undefined,
      updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : undefined
    };
    lastSyncStateCache = { data: state, fetchedAt: now };
    return { ...state };
  } catch (err) {
    recordCloudWriteFailure(err);
    return null;
  }
}

async function bumpCloudRevisionTx(scope: "main" | "secret"): Promise<number> {
  const db = ensureAdminFirestore();
  if (!db) throw new Error("Firestore not initialized");
  const syncRef = db.collection(COLLECTIONS.meta).doc(META_DOCS.syncState);
  const nextRev = await db.runTransaction(async (tx) => {
    const snap = await tx.get(syncRef);
    const cur = snap.exists ? (snap.data() as Partial<CloudSyncState>) : {};
    const curMain = typeof cur.mainRevision === "number" && cur.mainRevision >= 1 ? cur.mainRevision : 0;
    const curSecret = typeof cur.secretRevision === "number" && cur.secretRevision >= 1 ? cur.secretRevision : 0;
    const nextMain = scope === "main" ? curMain + 1 : curMain;
    const nextSecret = scope === "secret" ? curSecret + 1 : curSecret;
    const nowIso = new Date().toISOString();
    tx.set(
      syncRef,
      {
        mainRevision: nextMain,
        secretRevision: nextSecret,
        updatedAt: nowIso
      },
      { merge: true }
    );
    return scope === "main" ? nextMain : nextSecret;
  });

  if (lastSyncStateCache) {
    lastSyncStateCache = {
      data: {
        ...lastSyncStateCache.data,
        mainRevision: scope === "main" ? nextRev : lastSyncStateCache.data.mainRevision,
        secretRevision: scope === "secret" ? nextRev : lastSyncStateCache.data.secretRevision,
        updatedAt: new Date().toISOString()
      },
      fetchedAt: Date.now()
    };
  }
  return nextRev;
}

// =========================================================================
// ONE-TIME SAFE SEEDING (ONLY IF CLOUD IS COMPLETELY EMPTY)
// =========================================================================

export async function seedCloudFromLocalIfEmpty(localData: {
  mainItems: VaultItem[];
  mainFolders: VaultFolder[];
  secretItems: VaultItem[];
  secretFolders: VaultFolder[];
  settings?: VaultSettings;
  mainAuth?: Record<string, unknown> | null;
  secretAuth?: Record<string, unknown> | null;
}): Promise<{ seeded: boolean; cloudReachable: boolean }> {
  const health = await probeFirebaseCloud(false);
  if (!health.firestoreConnected) {
    return { seeded: false, cloudReachable: false };
  }
  const db = ensureAdminFirestore();
  if (!db) return { seeded: false, cloudReachable: false };

  try {
    const syncRef = db.collection(COLLECTIONS.meta).doc(META_DOCS.syncState);
    const syncSnap = await syncRef.get();
    if (syncSnap.exists && syncSnap.data()?.seededAt) {
      return { seeded: false, cloudReachable: true };
    }

    const existingMain = await db.collection(COLLECTIONS.mainItems).limit(1).get();
    if (!existingMain.empty) {
      // Cloud already holds data — mark seededAt without overwriting anything!
      await syncRef.set({ seededAt: new Date().toISOString() }, { merge: true });
      return { seeded: false, cloudReachable: true };
    }

    const batch = db.batch();
    for (const item of localData.mainItems) {
      batch.set(db.collection(COLLECTIONS.mainItems).doc(sanitizeDocId(item.id)), stripUndefined(item));
    }
    for (const folder of localData.mainFolders) {
      batch.set(db.collection(COLLECTIONS.mainFolders).doc(sanitizeDocId(folder.id)), stripUndefined(folder));
    }
    for (const item of localData.secretItems) {
      batch.set(db.collection(COLLECTIONS.secretItems).doc(sanitizeDocId(item.id)), stripUndefined(item));
    }
    for (const folder of localData.secretFolders) {
      batch.set(db.collection(COLLECTIONS.secretFolders).doc(sanitizeDocId(folder.id)), stripUndefined(folder));
    }
    if (localData.settings) {
      batch.set(db.collection(COLLECTIONS.meta).doc(META_DOCS.settings), stripUndefined(localData.settings));
    }
    if (localData.mainAuth) {
      batch.set(db.collection(COLLECTIONS.meta).doc(META_DOCS.mainAuth), stripUndefined(localData.mainAuth));
    }
    if (localData.secretAuth) {
      batch.set(db.collection(COLLECTIONS.meta).doc(META_DOCS.secretAuth), stripUndefined(localData.secretAuth));
    }
    const nowIso = new Date().toISOString();
    batch.set(
      syncRef,
      {
        mainRevision: 1,
        secretRevision: 1,
        seededAt: nowIso,
        updatedAt: nowIso
      },
      { merge: true }
    );
    await batch.commit();

    lastSyncStateCache = {
      data: { mainRevision: 1, secretRevision: 1, seededAt: nowIso, updatedAt: nowIso },
      fetchedAt: Date.now()
    };
    return { seeded: true, cloudReachable: true };
  } catch (err) {
    recordCloudWriteFailure(err);
    return { seeded: false, cloudReachable: false };
  }
}

// =========================================================================
// ITEMS & FOLDERS CLOUD CRUD
// =========================================================================

export async function fetchCloudScopeData(scope: "main" | "secret"): Promise<{
  items: VaultItem[];
  folders: VaultFolder[];
  revision: number;
} | null> {
  if (!healthState.firestoreConnected) {
    await probeFirebaseCloud(false);
  }
  if (!healthState.firestoreConnected) return null;
  const db = ensureAdminFirestore();
  if (!db) return null;

  const itemsCol = scope === "secret" ? COLLECTIONS.secretItems : COLLECTIONS.mainItems;
  const foldersCol = scope === "secret" ? COLLECTIONS.secretFolders : COLLECTIONS.mainFolders;

  try {
    const [itemsSnap, foldersSnap, syncSnap] = await Promise.all([
      db.collection(itemsCol).get(),
      db.collection(foldersCol).get(),
      db.collection(COLLECTIONS.meta).doc(META_DOCS.syncState).get()
    ]);

    const items: VaultItem[] = itemsSnap.docs.map((d) => d.data() as VaultItem);
    items.sort((a, b) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime());

    const folders: VaultFolder[] = foldersSnap.docs.map((d) => d.data() as VaultFolder);
    const syncData = syncSnap.exists ? (syncSnap.data() as Partial<CloudSyncState>) : {};
    const revision = scope === "secret"
      ? Number(syncData.secretRevision || 1)
      : Number(syncData.mainRevision || 1);

    lastSyncStateCache = {
      data: {
        mainRevision: Number(syncData.mainRevision || 0),
        secretRevision: Number(syncData.secretRevision || 0),
        seededAt: typeof syncData.seededAt === "string" ? syncData.seededAt : undefined,
        updatedAt: typeof syncData.updatedAt === "string" ? syncData.updatedAt : undefined
      },
      fetchedAt: Date.now()
    };

    return { items, folders, revision };
  } catch (err) {
    recordCloudWriteFailure(err);
    return null;
  }
}

export async function writeCloudItems(
  scope: "main" | "secret",
  items: VaultItem[],
  delta?: { type: "upsert"; item: VaultItem } | { type: "delete"; id: string } | { type: "sync" }
): Promise<number> {
  const db = ensureAdminFirestore();
  if (!db) throw new Error("Firestore not available");
  const colName = scope === "secret" ? COLLECTIONS.secretItems : COLLECTIONS.mainItems;

  try {
    if (delta?.type === "upsert") {
      await db.collection(colName).doc(sanitizeDocId(delta.item.id)).set(stripUndefined(delta.item));
    } else if (delta?.type === "delete") {
      await db.collection(colName).doc(sanitizeDocId(delta.id)).delete();
    } else {
      // Full collection reconciliation (only delete docs genuinely absent from items array)
      const colRef = db.collection(colName);
      const existingSnap = await colRef.select().get();
      const targetIds = new Set(items.map((it) => sanitizeDocId(it.id)));
      const batch = db.batch();
      for (const it of items) {
        batch.set(colRef.doc(sanitizeDocId(it.id)), stripUndefined(it));
      }
      for (const docSnap of existingSnap.docs) {
        if (!targetIds.has(docSnap.id)) {
          batch.delete(docSnap.ref);
        }
      }
      await batch.commit();
    }
    return await bumpCloudRevisionTx(scope);
  } catch (err) {
    recordCloudWriteFailure(err);
    throw err;
  }
}

export async function writeCloudFolders(
  scope: "main" | "secret",
  folders: VaultFolder[]
): Promise<number> {
  const db = ensureAdminFirestore();
  if (!db) throw new Error("Firestore not available");
  const colName = scope === "secret" ? COLLECTIONS.secretFolders : COLLECTIONS.mainFolders;

  try {
    const colRef = db.collection(colName);
    const existingSnap = await colRef.select().get();
    const targetIds = new Set(folders.map((f) => sanitizeDocId(f.id)));
    const batch = db.batch();
    for (const f of folders) {
      batch.set(colRef.doc(sanitizeDocId(f.id)), stripUndefined(f));
    }
    for (const docSnap of existingSnap.docs) {
      if (!targetIds.has(docSnap.id)) {
        batch.delete(docSnap.ref);
      }
    }
    await batch.commit();
    return await bumpCloudRevisionTx(scope);
  } catch (err) {
    recordCloudWriteFailure(err);
    throw err;
  }
}

// =========================================================================
// ENCRYPTED BINARY BLOB STORAGE (CLOUD STORAGE PRIMARY + FIRESTORE CHUNKS)
// =========================================================================

function blobChunkDocId(scope: "main" | "secret", storedFileName: string): string {
  return sanitizeDocId(`${scope}__${path.basename(storedFileName)}`);
}

export async function writeCloudEncryptedBlob(
  scope: "main" | "secret",
  storedFileName: string,
  ciphertext: Buffer
): Promise<{ backend: "storage_bucket" | "firestore_chunks" }> {
  const safeName = path.basename(storedFileName);
  const bucket = getStorageBucketHandle();

  if (healthState.storageBucketConnected && bucket) {
    try {
      const remotePath = `vault_files/${scope}/${safeName}`;
      await bucket.file(remotePath).save(ciphertext, {
        resumable: false,
        contentType: "application/octet-stream",
        metadata: {
          cacheControl: "no-store, private",
          metadata: { encrypted: "aes-256-gcm", scope }
        }
      });
      return { backend: "storage_bucket" };
    } catch {
      // Mark bucket disconnected so fallback activates cleanly and honestly
      healthState = {
        ...healthState,
        storageBucketConnected: false,
        status: healthState.firestoreConnected ? "firebase_firestore" : healthState.status
      };
    }
  }

  // Fallback inside Firestore chunked subcollection (stays strictly durable & server-only)
  const db = ensureAdminFirestore();
  if (!db) throw new Error("Cloud storage backend unavailable");

  const docId = blobChunkDocId(scope, safeName);
  const parentRef = db.collection(COLLECTIONS.fileChunks).doc(docId);
  const totalChunks = Math.max(1, Math.ceil(ciphertext.length / CHUNK_RAW_BYTES));

  for (let i = 0; i < totalChunks; i += 1) {
    const start = i * CHUNK_RAW_BYTES;
    const end = Math.min(ciphertext.length, start + CHUNK_RAW_BYTES);
    const slice = ciphertext.subarray(start, end);
    await parentRef.collection("chunks").doc(String(i)).set({
      index: i,
      dataBase64: slice.toString("base64"),
      sizeBytes: slice.length
    });
  }
  await parentRef.set({
    scope,
    storedFileName: safeName,
    totalBytes: ciphertext.length,
    totalChunks,
    updatedAt: new Date().toISOString()
  });

  return { backend: "firestore_chunks" };
}

export async function readCloudEncryptedBlob(
  scope: "main" | "secret",
  storedFileName: string
): Promise<Buffer | null> {
  const safeName = path.basename(storedFileName);
  const bucket = getStorageBucketHandle();

  if (healthState.storageBucketConnected && bucket) {
    try {
      const remotePath = `vault_files/${scope}/${safeName}`;
      const [exists] = await bucket.file(remotePath).exists();
      if (exists) {
        const [buf] = await bucket.file(remotePath).download();
        return buf;
      }
    } catch {
      // fall through to Firestore chunk lookup
    }
  }

  const db = ensureAdminFirestore();
  if (!db) return null;

  try {
    const docId = blobChunkDocId(scope, safeName);
    const parentRef = db.collection(COLLECTIONS.fileChunks).doc(docId);
    const metaSnap = await parentRef.get();
    if (!metaSnap.exists) return null;
    const totalChunks = Number(metaSnap.data()?.totalChunks || 0);
    if (totalChunks <= 0) return null;
    const chunksSnap = await parentRef.collection("chunks").orderBy("index", "asc").get();
    const parts: Buffer[] = [];
    for (const doc of chunksSnap.docs) {
      const b64 = doc.data()?.dataBase64;
      if (typeof b64 === "string") {
        parts.push(Buffer.from(b64, "base64"));
      }
    }
    if (parts.length !== totalChunks) return null;
    return Buffer.concat(parts);
  } catch {
    return null;
  }
}

export async function deleteCloudEncryptedBlob(
  scope: "main" | "secret",
  storedFileName: string
): Promise<void> {
  const safeName = path.basename(storedFileName);
  const bucket = getStorageBucketHandle();
  if (bucket) {
    try {
      await bucket.file(`vault_files/${scope}/${safeName}`).delete({ ignoreNotFound: true });
    } catch {
      // ignore if not stored in bucket
    }
  }
  const db = ensureAdminFirestore();
  if (!db) return;
  try {
    const docId = blobChunkDocId(scope, safeName);
    const parentRef = db.collection(COLLECTIONS.fileChunks).doc(docId);
    const chunksSnap = await parentRef.collection("chunks").get();
    if (!chunksSnap.empty) {
      const batch = db.batch();
      for (const d of chunksSnap.docs) batch.delete(d.ref);
      batch.delete(parentRef);
      await batch.commit();
    } else {
      await parentRef.delete().catch(() => {});
    }
  } catch {
    // non-fatal cleanup
  }
}

// =========================================================================
// SETTINGS, PERMISSIONS, AUTH HASHES & AUDIT LOGS MIRRORING
// =========================================================================

export async function writeCloudMetaDoc(
  docKey: "settings" | "permissions" | "main_auth" | "secret_auth" | "audit_logs",
  data: unknown
): Promise<void> {
  if (!healthState.firestoreConnected) return;
  const db = ensureAdminFirestore();
  if (!db) return;
  try {
    if (docKey === "audit_logs" && Array.isArray(data)) {
      // Cap size to stay far below Firestore's 1 MB document limit
      await db.collection(COLLECTIONS.meta).doc(META_DOCS.auditLogs).set({
        entries: stripUndefined((data as VaultAuditEvent[]).slice(0, 250)),
        updatedAt: new Date().toISOString()
      });
      return;
    }
    await db.collection(COLLECTIONS.meta).doc(docKey).set(stripUndefined(data as Record<string, unknown>));
  } catch {
    // Non-fatal mirror error on meta/audit
  }
}

export async function readCloudMetaDoc<T>(
  docKey: "settings" | "permissions" | "main_auth" | "secret_auth"
): Promise<T | null> {
  if (!healthState.firestoreConnected) return null;
  const db = ensureAdminFirestore();
  if (!db) return null;
  try {
    const snap = await db.collection(COLLECTIONS.meta).doc(docKey).get();
    if (!snap.exists) return null;
    return snap.data() as T;
  } catch {
    return null;
  }
}

/**
 * Client-side Google Drive backup helper for TechVanta Vault.
 * Reuses the existing Google Workspace OAuth integration (driveAuth.ts)
 * with no extra API keys or server-side secrets.
 */

import { getAccessToken, googleSignIn } from './driveAuth';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const BACKUP_FOLDER_NAME = 'TechVanta Vault Backups';

export interface DriveBackupResult {
  fileId: string;
  fileName: string;
  folderId: string;
  folderUrl: string;
  fileUrl: string;
  sizeBytes: number;
  createdAt: string;
}

export interface DriveBackupListEntry {
  id: string;
  name: string;
  size: number;
  createdTime: string;
  webViewLink?: string;
}

export async function ensureDriveAccessToken(forceSignIn = false): Promise<string> {
  const existing = getAccessToken();
  if (existing && !forceSignIn) return existing;
  const session = await googleSignIn({ forceConsent: forceSignIn });
  if (!session?.accessToken) {
    throw new Error('Google sign-in did not return a Drive access token.');
  }
  return session.accessToken;
}

async function driveFetchJson<T>(url: string, init: RequestInit, token: string): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init.headers || {}),
      Authorization: `Bearer ${token}`,
    },
  });
  if (res.status === 401) {
    throw new Error('DRIVE_AUTH_EXPIRED');
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Google Drive request failed (${res.status}): ${text.slice(0, 180)}`);
  }
  return (await res.json()) as T;
}

async function findOrCreateBackupFolder(token: string): Promise<string> {
  const query = encodeURIComponent(
    `name = '${BACKUP_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const found = await driveFetchJson<{ files?: Array<{ id: string }> }>(
    `${DRIVE_API_BASE}/files?q=${query}&fields=files(id,name)&pageSize=5`,
    { method: 'GET' },
    token
  );
  if (found.files && found.files.length > 0) {
    return found.files[0].id;
  }

  const created = await driveFetchJson<{ id: string }>(
    `${DRIVE_API_BASE}/files?fields=id`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: BACKUP_FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    },
    token
  );
  return created.id;
}

export async function listDriveVaultBackups(token: string): Promise<DriveBackupListEntry[]> {
  const folderId = await findOrCreateBackupFolder(token);
  const query = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
  const data = await driveFetchJson<{
    files?: Array<{
      id: string;
      name: string;
      size?: string;
      createdTime?: string;
      webViewLink?: string;
    }>;
  }>(
    `${DRIVE_API_BASE}/files?q=${query}&orderBy=createdTime desc&pageSize=15&fields=files(id,name,size,createdTime,webViewLink)`,
    { method: 'GET' },
    token
  );
  return (data.files || []).map((f) => ({
    id: f.id,
    name: f.name,
    size: Number(f.size || 0),
    createdTime: f.createdTime || new Date().toISOString(),
    webViewLink: f.webViewLink,
  }));
}

/**
 * Uploads a JSON snapshot of Vault items, folders, and metadata into the
 * authorized user's Google Drive ("TechVanta Vault Backups" folder).
 */
export async function uploadVaultBackupToGoogleDrive(
  payload: Record<string, unknown>,
  label?: string
): Promise<DriveBackupResult> {
  const token = await ensureDriveAccessToken(false);
  const folderId = await findOrCreateBackupFolder(token);

  const safeStamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safeLabel = (label || 'vault-backup')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'vault-backup';
  const fileName = `${safeLabel}-${safeStamp}.json`;

  const jsonBody = JSON.stringify(payload, null, 2);
  const metadata = {
    name: fileName,
    mimeType: 'application/json',
    parents: [folderId],
    description: 'TechVanta Vault persistent snapshot backup',
  };

  const boundary = `tv_backup_${Date.now().toString(36)}`;
  const multipartBody =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${jsonBody}\r\n` +
    `--${boundary}--`;

  const res = await fetch(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,size,webViewLink,createdTime`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    }
  );

  if (res.status === 401) {
    throw new Error('DRIVE_AUTH_EXPIRED');
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Google Drive upload failed (${res.status}): ${errText.slice(0, 180)}`);
  }

  const created = (await res.json()) as {
    id: string;
    name: string;
    size?: string;
    webViewLink?: string;
    createdTime?: string;
  };

  return {
    fileId: created.id,
    fileName: created.name || fileName,
    folderId,
    folderUrl: `https://drive.google.com/drive/folders/${folderId}`,
    fileUrl: created.webViewLink || `https://drive.google.com/file/d/${created.id}/view`,
    sizeBytes: Number(created.size || new Blob([jsonBody]).size),
    createdAt: created.createdTime || new Date().toISOString(),
  };
}

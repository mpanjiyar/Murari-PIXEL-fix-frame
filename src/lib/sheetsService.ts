export class SheetsApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'SheetsApiError';
    this.status = status;
  }
}

export interface DriveSpreadsheetSummary {
  id: string;
  name: string;
  modifiedTime?: string;
  createdTime?: string;
  webViewLink?: string;
}

export interface SheetTabMeta {
  sheetId: number;
  title: string;
  rowCount?: number;
  columnCount?: number;
}

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  spreadsheetUrl?: string;
  sheets: SheetTabMeta[];
}

const SHEETS_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE_FILES_BASE = 'https://www.googleapis.com/drive/v3/files';

function formatSheetRange(sheetTitle: string, cellRef: string): string {
  const escapedTitle = sheetTitle.replace(/'/g, "''");
  return `'${escapedTitle}'!${cellRef}`;
}

export function columnIndexToLetter(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out || 'A';
}

async function parseSheetsError(res: Response, fallback: string): Promise<SheetsApiError> {
  let message = fallback;
  try {
    const data = await res.json();
    if (data?.error?.message) {
      message = String(data.error.message);
    }
  } catch {
    // ignore non-JSON body
  }
  return new SheetsApiError(message, res.status);
}

export async function listGoogleSpreadsheets(
  accessToken: string
): Promise<DriveSpreadsheetSummary[]> {
  const params = new URLSearchParams({
    q: "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false",
    fields: 'files(id,name,modifiedTime,createdTime,webViewLink)',
    orderBy: 'modifiedTime desc',
    pageSize: '100',
  });
  const res = await fetch(`${DRIVE_FILES_BASE}?${params.toString()}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw await parseSheetsError(res, 'Could not load Google Sheets from Drive.');
  }
  const data = await res.json();
  return Array.isArray(data?.files) ? (data.files as DriveSpreadsheetSummary[]) : [];
}

export async function getSpreadsheetMetadata(
  accessToken: string,
  spreadsheetId: string
): Promise<SpreadsheetMetadata> {
  const safeId = encodeURIComponent(spreadsheetId.trim());
  const params = new URLSearchParams({
    fields: 'spreadsheetId,properties.title,spreadsheetUrl,sheets.properties(sheetId,title,gridProperties)',
  });
  const res = await fetch(`${SHEETS_BASE}/${safeId}?${params.toString()}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw await parseSheetsError(res, 'Could not load spreadsheet metadata.');
  }
  const data = await res.json();
  const sheets: SheetTabMeta[] = Array.isArray(data?.sheets)
    ? data.sheets.map((s: any) => ({
        sheetId: Number(s?.properties?.sheetId ?? 0),
        title: String(s?.properties?.title ?? 'Sheet'),
        rowCount: s?.properties?.gridProperties?.rowCount,
        columnCount: s?.properties?.gridProperties?.columnCount,
      }))
    : [];
  return {
    spreadsheetId: String(data?.spreadsheetId || spreadsheetId),
    title: String(data?.properties?.title || 'Untitled Spreadsheet'),
    spreadsheetUrl: typeof data?.spreadsheetUrl === 'string' ? data.spreadsheetUrl : undefined,
    sheets,
  };
}

export async function getSheetValues(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  cellRange = 'A1:Z200'
): Promise<string[][]> {
  const safeId = encodeURIComponent(spreadsheetId.trim());
  const encodedRange = encodeURIComponent(formatSheetRange(sheetTitle, cellRange));
  const res = await fetch(`${SHEETS_BASE}/${safeId}/values/${encodedRange}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw await parseSheetsError(res, `Could not read values from tab "${sheetTitle}".`);
  }
  const data = await res.json();
  if (!Array.isArray(data?.values)) return [];
  return (data.values as unknown[][]).map((row) =>
    Array.isArray(row) ? row.map((cell) => (cell === null || cell === undefined ? '' : String(cell))) : []
  );
}

export async function createGoogleSpreadsheet(
  accessToken: string,
  title: string,
  initialTabTitle?: string
): Promise<SpreadsheetMetadata> {
  const body: Record<string, unknown> = {
    properties: { title: title.trim() },
  };
  if (initialTabTitle && initialTabTitle.trim()) {
    body.sheets = [{ properties: { title: initialTabTitle.trim() } }];
  }
  const res = await fetch(SHEETS_BASE, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw await parseSheetsError(res, 'Could not create Google Spreadsheet.');
  }
  const data = await res.json();
  return {
    spreadsheetId: String(data?.spreadsheetId),
    title: String(data?.properties?.title || title.trim()),
    spreadsheetUrl: typeof data?.spreadsheetUrl === 'string' ? data.spreadsheetUrl : undefined,
    sheets: Array.isArray(data?.sheets)
      ? data.sheets.map((s: any) => ({
          sheetId: Number(s?.properties?.sheetId ?? 0),
          title: String(s?.properties?.title ?? 'Sheet'),
          rowCount: s?.properties?.gridProperties?.rowCount,
          columnCount: s?.properties?.gridProperties?.columnCount,
        }))
      : [],
  };
}

export async function appendSheetRow(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  values: string[]
): Promise<void> {
  const safeId = encodeURIComponent(spreadsheetId.trim());
  const encodedRange = encodeURIComponent(formatSheetRange(sheetTitle, 'A1'));
  const res = await fetch(
    `${SHEETS_BASE}/${safeId}/values/${encodedRange}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ values: [values] }),
    }
  );
  if (!res.ok) {
    throw await parseSheetsError(res, 'Could not append row to Google Sheet.');
  }
}

export async function updateSheetCell(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  rowIndex0: number,
  colIndex0: number,
  value: string
): Promise<void> {
  const safeId = encodeURIComponent(spreadsheetId.trim());
  const a1 = `${columnIndexToLetter(colIndex0)}${rowIndex0 + 1}`;
  const encodedRange = encodeURIComponent(formatSheetRange(sheetTitle, a1));
  const res = await fetch(
    `${SHEETS_BASE}/${safeId}/values/${encodedRange}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ values: [[value]] }),
    }
  );
  if (!res.ok) {
    throw await parseSheetsError(res, `Could not update cell ${a1}.`);
  }
}

export async function trashGoogleSpreadsheetInDrive(
  accessToken: string,
  spreadsheetId: string
): Promise<void> {
  const safeId = encodeURIComponent(spreadsheetId.trim());
  const res = await fetch(`${DRIVE_FILES_BASE}/${safeId}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ trashed: true }),
  });
  if (!res.ok) {
    throw await parseSheetsError(res, 'Could not move spreadsheet to Google Drive Trash.');
  }
}

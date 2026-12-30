const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

export class GmailApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'GmailApiError';
    this.status = status;
  }
}

export interface GmailMessageHeader {
  name: string;
  value: string;
}

export interface GmailMessagePart {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: GmailMessageHeader[];
  body?: {
    attachmentId?: string;
    size?: number;
    data?: string;
  };
  parts?: GmailMessagePart[];
}

export interface GmailAttachmentSummary {
  filename: string;
  mimeType: string;
  size: number;
  attachmentId?: string;
}

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  labelIds: string[];
  snippet: string;
  internalDate?: string;
  from: string;
  to: string;
  cc: string;
  subject: string;
  date: string;
  messageIdHeader: string;
  referencesHeader: string;
  isUnread: boolean;
  isStarred: boolean;
}

export interface GmailMessageDetail extends GmailMessageSummary {
  bodyText: string;
  attachments: GmailAttachmentSummary[];
}

export interface GmailLabel {
  id: string;
  name: string;
  type?: string;
}

export interface SendGmailPayload {
  to: string;
  cc?: string;
  subject: string;
  body: string;
  threadId?: string;
  inReplyTo?: string;
  references?: string;
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function encodeBase64UrlUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeBase64UrlUtf8(data: string): string {
  if (!data) return '';
  const normalized = data.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function encodeMimeHeaderUtf8(value: string): string {
  const clean = sanitizeHeaderValue(value);
  if (!clean) return '';
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  const bytes = new TextEncoder().encode(clean);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

function buildRawRfc2822Message(payload: SendGmailPayload): string {
  const lines: string[] = [];
  const to = sanitizeHeaderValue(payload.to);
  const cc = payload.cc ? sanitizeHeaderValue(payload.cc) : '';
  const subject = encodeMimeHeaderUtf8(payload.subject || '(No subject)');

  lines.push(`To: ${to}`);
  if (cc) lines.push(`Cc: ${cc}`);
  lines.push(`Subject: ${subject}`);
  if (payload.inReplyTo) {
    lines.push(`In-Reply-To: ${sanitizeHeaderValue(payload.inReplyTo)}`);
  }
  if (payload.references) {
    lines.push(`References: ${sanitizeHeaderValue(payload.references)}`);
  }
  lines.push('MIME-Version: 1.0');
  lines.push('Content-Type: text/plain; charset="UTF-8"');
  lines.push('Content-Transfer-Encoding: base64');
  lines.push('');

  const bodyBytes = new TextEncoder().encode(payload.body || '');
  let bodyBinary = '';
  for (let i = 0; i < bodyBytes.length; i += 1) {
    bodyBinary += String.fromCharCode(bodyBytes[i]);
  }
  const base64Body = btoa(bodyBinary).replace(/.{1,76}/g, '$&\r\n').trimEnd();
  lines.push(base64Body);

  return encodeBase64UrlUtf8(lines.join('\r\n'));
}

function getHeader(headers: GmailMessageHeader[] | undefined, name: string): string {
  if (!headers) return '';
  const lower = name.toLowerCase();
  const match = headers.find((h) => h.name.toLowerCase() === lower);
  return match?.value || '';
}

function stripHtmlToText(html: string): string {
  if (!html) return '';
  const withoutScripts = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<head[\s\S]*?<\/head>/gi, '');
  const withBreaks = withoutScripts
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, '\n');
  const stripped = withBreaks.replace(/<[^>]+>/g, '');
  // Safely decode HTML entities without mounting untrusted markup into the active DOM
  return stripped
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, num: string) => {
      const code = Number(num);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractBodyAndAttachments(
  payload: GmailMessagePart | undefined
): { bodyText: string; attachments: GmailAttachmentSummary[] } {
  const attachments: GmailAttachmentSummary[] = [];
  let plainText = '';
  let htmlText = '';

  const walk = (part: GmailMessagePart | undefined) => {
    if (!part) return;
    if (part.filename && part.filename.trim()) {
      attachments.push({
        filename: part.filename.trim(),
        mimeType: part.mimeType || 'application/octet-stream',
        size: Number(part.body?.size || 0),
        attachmentId: part.body?.attachmentId,
      });
    } else if (part.body?.data) {
      const mime = (part.mimeType || '').toLowerCase();
      if (mime === 'text/plain' && !plainText) {
        plainText = decodeBase64UrlUtf8(part.body.data);
      } else if (mime === 'text/html' && !htmlText) {
        htmlText = decodeBase64UrlUtf8(part.body.data);
      }
    }
    if (Array.isArray(part.parts)) {
      for (const child of part.parts) {
        walk(child);
      }
    }
  };

  walk(payload);

  const bodyText = plainText.trim() || (htmlText ? stripHtmlToText(htmlText) : '');
  return { bodyText, attachments };
}

function parseSummary(raw: any): GmailMessageSummary {
  const headers: GmailMessageHeader[] = Array.isArray(raw?.payload?.headers)
    ? raw.payload.headers
    : [];
  const labelIds: string[] = Array.isArray(raw?.labelIds) ? raw.labelIds : [];
  return {
    id: String(raw?.id || ''),
    threadId: String(raw?.threadId || ''),
    labelIds,
    snippet: String(raw?.snippet || ''),
    internalDate: raw?.internalDate ? String(raw.internalDate) : undefined,
    from: getHeader(headers, 'From'),
    to: getHeader(headers, 'To'),
    cc: getHeader(headers, 'Cc'),
    subject: getHeader(headers, 'Subject') || '(No subject)',
    date: getHeader(headers, 'Date'),
    messageIdHeader: getHeader(headers, 'Message-ID') || getHeader(headers, 'Message-Id'),
    referencesHeader: getHeader(headers, 'References'),
    isUnread: labelIds.includes('UNREAD'),
    isStarred: labelIds.includes('STARRED'),
  };
}

async function gmailFetch<T>(
  accessToken: string,
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const response = await fetch(`${GMAIL_API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
  });

  if (!response.ok) {
    let message = `Gmail API error (${response.status})`;
    try {
      const errBody = await response.json();
      if (errBody?.error?.message) {
        message = String(errBody.error.message);
      }
    } catch {
      // keep default status message
    }
    throw new GmailApiError(message, response.status);
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export async function listGmailLabels(accessToken: string): Promise<GmailLabel[]> {
  const data = await gmailFetch<{ labels?: GmailLabel[] }>(accessToken, '/labels');
  return Array.isArray(data.labels) ? data.labels : [];
}

export async function listGmailMessages(
  accessToken: string,
  options: {
    labelIds?: string[];
    q?: string;
    maxResults?: number;
    pageToken?: string;
  } = {}
): Promise<{ messages: GmailMessageSummary[]; nextPageToken?: string; resultSizeEstimate?: number }> {
  const params = new URLSearchParams();
  params.set('maxResults', String(Math.min(Math.max(options.maxResults ?? 20, 1), 50)));
  if (options.q?.trim()) {
    params.set('q', options.q.trim());
  }
  if (options.pageToken) {
    params.set('pageToken', options.pageToken);
  }
  if (Array.isArray(options.labelIds)) {
    for (const labelId of options.labelIds) {
      if (labelId.trim()) params.append('labelIds', labelId.trim());
    }
  }

  const listData = await gmailFetch<{
    messages?: Array<{ id: string; threadId: string }>;
    nextPageToken?: string;
    resultSizeEstimate?: number;
  }>(accessToken, `/messages?${params.toString()}`);

  const refs = Array.isArray(listData.messages) ? listData.messages : [];
  if (refs.length === 0) {
    return {
      messages: [],
      nextPageToken: listData.nextPageToken,
      resultSizeEstimate: listData.resultSizeEstimate,
    };
  }

  const metadataParams = new URLSearchParams();
  metadataParams.set('format', 'metadata');
  for (const h of ['From', 'To', 'Cc', 'Subject', 'Date', 'Message-ID', 'References']) {
    metadataParams.append('metadataHeaders', h);
  }
  const metaQuery = metadataParams.toString();

  const detailed = await Promise.all(
    refs.map((ref) =>
      gmailFetch<any>(accessToken, `/messages/${encodeURIComponent(ref.id.trim())}?${metaQuery}`)
        .then(parseSummary)
        .catch(() => null)
    )
  );

  return {
    messages: detailed.filter((m): m is GmailMessageSummary => m !== null),
    nextPageToken: listData.nextPageToken,
    resultSizeEstimate: listData.resultSizeEstimate,
  };
}

export async function getGmailMessage(
  accessToken: string,
  messageId: string
): Promise<GmailMessageDetail> {
  const safeId = encodeURIComponent(messageId.trim());
  const raw = await gmailFetch<any>(accessToken, `/messages/${safeId}?format=full`);
  const summary = parseSummary(raw);
  const { bodyText, attachments } = extractBodyAndAttachments(raw?.payload);
  return {
    ...summary,
    bodyText: bodyText || summary.snippet,
    attachments,
  };
}

export async function sendGmailMessage(
  accessToken: string,
  payload: SendGmailPayload
): Promise<{ id: string; threadId: string; labelIds?: string[] }> {
  const raw = buildRawRfc2822Message(payload);
  const body: Record<string, string> = { raw };
  if (payload.threadId?.trim()) {
    body.threadId = payload.threadId.trim();
  }
  return gmailFetch(accessToken, '/messages/send', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function createGmailDraft(
  accessToken: string,
  payload: SendGmailPayload
): Promise<{ id: string; message?: { id: string; threadId: string } }> {
  const raw = buildRawRfc2822Message(payload);
  const message: Record<string, string> = { raw };
  if (payload.threadId?.trim()) {
    message.threadId = payload.threadId.trim();
  }
  return gmailFetch(accessToken, '/drafts', {
    method: 'POST',
    body: JSON.stringify({ message }),
  });
}

export async function modifyGmailMessageLabels(
  accessToken: string,
  messageId: string,
  changes: { addLabelIds?: string[]; removeLabelIds?: string[] }
): Promise<{ id: string; labelIds?: string[] }> {
  const safeId = encodeURIComponent(messageId.trim());
  return gmailFetch(accessToken, `/messages/${safeId}/modify`, {
    method: 'POST',
    body: JSON.stringify({
      addLabelIds: changes.addLabelIds || [],
      removeLabelIds: changes.removeLabelIds || [],
    }),
  });
}

export async function trashGmailMessage(
  accessToken: string,
  messageId: string
): Promise<{ id: string; labelIds?: string[] }> {
  const safeId = encodeURIComponent(messageId.trim());
  return gmailFetch(accessToken, `/messages/${safeId}/trash`, {
    method: 'POST',
  });
}

export async function untrashGmailMessage(
  accessToken: string,
  messageId: string
): Promise<{ id: string; labelIds?: string[] }> {
  const safeId = encodeURIComponent(messageId.trim());
  return gmailFetch(accessToken, `/messages/${safeId}/untrash`, {
    method: 'POST',
  });
}

export class FormsApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'FormsApiError';
    this.status = status;
  }
}

export interface DriveFormSummary {
  id: string;
  name: string;
  modifiedTime?: string;
  createdTime?: string;
  webViewLink?: string;
}

export interface GoogleFormChoiceOption {
  value: string;
  isOther?: boolean;
}

export interface GoogleFormQuestion {
  questionId?: string;
  required?: boolean;
  textQuestion?: { paragraph?: boolean };
  choiceQuestion?: {
    type: 'RADIO' | 'CHECKBOX' | 'DROP_DOWN';
    options: GoogleFormChoiceOption[];
    shuffle?: boolean;
  };
}

export interface GoogleFormItem {
  itemId?: string;
  title?: string;
  description?: string;
  questionItem?: {
    question: GoogleFormQuestion;
  };
  pageBreakItem?: Record<string, never>;
  textItem?: Record<string, never>;
}

export interface GoogleFormResource {
  formId: string;
  info?: {
    title?: string;
    documentTitle?: string;
    description?: string;
  };
  responderUri?: string;
  revisionId?: string;
  items?: GoogleFormItem[];
}

export interface GoogleFormAnswer {
  questionId?: string;
  textAnswers?: {
    answers?: Array<{ value?: string }>;
  };
}

export interface GoogleFormResponse {
  responseId: string;
  createTime?: string;
  lastSubmittedTime?: string;
  respondentEmail?: string;
  answers?: Record<string, GoogleFormAnswer>;
}

const FORMS_BASE = 'https://forms.googleapis.com/v1/forms';
const DRIVE_FILES_BASE = 'https://www.googleapis.com/drive/v3/files';

async function parseErrorResponse(res: Response, fallback: string): Promise<FormsApiError> {
  let message = fallback;
  try {
    const data = await res.json();
    if (data?.error?.message) {
      message = String(data.error.message);
    }
  } catch {
    // ignore non-JSON error body
  }
  return new FormsApiError(message, res.status);
}

export async function listGoogleForms(accessToken: string): Promise<DriveFormSummary[]> {
  const params = new URLSearchParams({
    q: "mimeType='application/vnd.google-apps.form' and trashed=false",
    fields: 'files(id,name,modifiedTime,createdTime,webViewLink)',
    orderBy: 'modifiedTime desc',
    pageSize: '100',
  });
  const res = await fetch(`${DRIVE_FILES_BASE}?${params.toString()}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Could not load Google Forms from Drive.');
  }
  const data = await res.json();
  return Array.isArray(data?.files) ? (data.files as DriveFormSummary[]) : [];
}

export async function getGoogleForm(
  accessToken: string,
  formId: string
): Promise<GoogleFormResource> {
  const safeFormId = encodeURIComponent(formId.trim());
  const res = await fetch(`${FORMS_BASE}/${safeFormId}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Could not load form details.');
  }
  return (await res.json()) as GoogleFormResource;
}

export async function createGoogleForm(
  accessToken: string,
  title: string,
  documentTitle?: string
): Promise<GoogleFormResource> {
  const cleanTitle = title.trim();
  const cleanDocTitle = (documentTitle || title).trim();
  const res = await fetch(FORMS_BASE, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      info: {
        title: cleanTitle,
        documentTitle: cleanDocTitle,
      },
    }),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Could not create Google Form.');
  }
  return (await res.json()) as GoogleFormResource;
}

export async function batchUpdateGoogleForm(
  accessToken: string,
  formId: string,
  requests: Array<Record<string, unknown>>
): Promise<GoogleFormResource> {
  const safeFormId = encodeURIComponent(formId.trim());
  const res = await fetch(`${FORMS_BASE}/${safeFormId}:batchUpdate`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      includeFormInResponse: true,
      requests,
    }),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Could not update Google Form.');
  }
  const data = await res.json();
  if (data?.form) {
    return data.form as GoogleFormResource;
  }
  return getGoogleForm(accessToken, formId);
}

export async function listGoogleFormResponses(
  accessToken: string,
  formId: string
): Promise<GoogleFormResponse[]> {
  const safeFormId = encodeURIComponent(formId.trim());
  const res = await fetch(`${FORMS_BASE}/${safeFormId}/responses`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Could not load form responses.');
  }
  const data = await res.json();
  return Array.isArray(data?.responses) ? (data.responses as GoogleFormResponse[]) : [];
}

export async function trashGoogleFormInDrive(
  accessToken: string,
  formId: string
): Promise<void> {
  const safeFormId = encodeURIComponent(formId.trim());
  const res = await fetch(`${DRIVE_FILES_BASE}/${safeFormId}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ trashed: true }),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Could not move form to Google Drive Trash.');
  }
}

export function extractAnswerText(response: GoogleFormResponse, questionId?: string): string {
  if (!questionId || !response.answers) return '';
  const answer = response.answers[questionId];
  const values = answer?.textAnswers?.answers;
  if (!Array.isArray(values) || values.length === 0) return '';
  return values
    .map((v) => (typeof v?.value === 'string' ? v.value : ''))
    .filter(Boolean)
    .join(', ');
}

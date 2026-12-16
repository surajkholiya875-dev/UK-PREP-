import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface AppletFirebaseConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

function loadConfig(): { projectId: string; databaseId: string } {
  const configPath = path.resolve(__dirname, '..', 'firebase-applet-config.json');
  if (!fs.existsSync(configPath)) {
    throw new Error('firebase-applet-config.json not found.');
  }
  const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as AppletFirebaseConfig;
  const projectId = typeof raw.projectId === 'string' ? raw.projectId.trim() : '';
  if (!projectId || projectId === 'remixed-project-id') {
    throw new Error('Valid projectId not configured in firebase-applet-config.json.');
  }
  const databaseId =
    typeof raw.firestoreDatabaseId === 'string' && raw.firestoreDatabaseId.trim()
      ? raw.firestoreDatabaseId.trim()
      : '(default)';
  return { projectId, databaseId };
}

export interface FirestoreRestDoc<T = Record<string, unknown>> {
  exists: boolean;
  id: string;
  data: T | null;
}

interface FirestoreRestValue {
  nullValue?: null;
  booleanValue?: boolean;
  integerValue?: string;
  doubleValue?: number;
  timestampValue?: string;
  stringValue?: string;
  referenceValue?: string;
  arrayValue?: { values?: FirestoreRestValue[] };
  mapValue?: { fields?: Record<string, FirestoreRestValue> };
}

interface FirestoreRestDocumentRaw {
  name: string;
  fields?: Record<string, FirestoreRestValue>;
  createTime?: string;
  updateTime?: string;
}

export class FirestoreRestError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = 'FirestoreRestError';
    this.status = status;
    this.code = code;
  }
}

export function encodeFirestoreValue(value: unknown): FirestoreRestValue {
  if (value === null || value === undefined) {
    return { nullValue: null };
  }
  if (typeof value === 'boolean') {
    return { booleanValue: value };
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return { doubleValue: 0 };
    }
    if (Number.isInteger(value)) {
      return { integerValue: String(value) };
    }
    return { doubleValue: value };
  }
  if (typeof value === 'string') {
    return { stringValue: value };
  }
  if (value instanceof Date) {
    return { timestampValue: value.toISOString() };
  }
  if (Array.isArray(value)) {
    const encodedItems = value
      .filter((item) => item !== undefined)
      .map((item) => encodeFirestoreValue(item));
    return encodedItems.length > 0
      ? { arrayValue: { values: encodedItems } }
      : { arrayValue: {} };
  }
  if (typeof value === 'object') {
    const fields: Record<string, FirestoreRestValue> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = encodeFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(value) };
}

export function encodeFirestoreFields(
  obj: Record<string, unknown>
): Record<string, FirestoreRestValue> {
  const fields: Record<string, FirestoreRestValue> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      fields[key] = encodeFirestoreValue(value);
    }
  }
  return fields;
}

export function decodeFirestoreValue(val: FirestoreRestValue | undefined): unknown {
  if (!val || typeof val !== 'object') return null;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('timestampValue' in val) return String(val.timestampValue);
  if ('stringValue' in val) return String(val.stringValue);
  if ('referenceValue' in val) return String(val.referenceValue);
  if ('arrayValue' in val) {
    const items = val.arrayValue?.values;
    return Array.isArray(items) ? items.map((item) => decodeFirestoreValue(item)) : [];
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    const fields = val.mapValue?.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return null;
}

export function decodeFirestoreDocument<T = Record<string, unknown>>(
  raw: FirestoreRestDocumentRaw
): T & { id: string } {
  const docId = raw.name.split('/').pop() || '';
  const out: Record<string, unknown> = {};
  if (raw.fields) {
    for (const [k, v] of Object.entries(raw.fields)) {
      out[k] = decodeFirestoreValue(v);
    }
  }
  return { ...(out as T), id: docId };
}

function getBaseDocumentsUrl(): {
  projectId: string;
  databaseId: string;
  documentsUrl: string;
  databasePath: string;
} {
  const { projectId, databaseId } = loadConfig();
  const databasePath = `projects/${projectId}/databases/${databaseId}`;
  const documentsUrl = `https://firestore.googleapis.com/v1/${databasePath}/documents`;
  return { projectId, databaseId, documentsUrl, databasePath };
}

function buildAuthHeaders(idToken?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (idToken && idToken.trim()) {
    headers.Authorization = `Bearer ${idToken.trim()}`;
  }
  return headers;
}

function mapRestError(status: number, body: unknown, fallbackMessage: string): FirestoreRestError {
  const errObj =
    typeof body === 'object' && body !== null && 'error' in body
      ? (body as { error?: { message?: string; status?: string } }).error
      : undefined;
  const rawMsg = errObj?.message || fallbackMessage;
  const rawStatus = String(errObj?.status || '').toUpperCase();
  if (status === 401 || status === 403 || rawStatus === 'PERMISSION_DENIED') {
    return new FirestoreRestError(rawMsg, status || 403, 'permission-denied');
  }
  if (status === 404 || rawStatus === 'NOT_FOUND') {
    return new FirestoreRestError(rawMsg, 404, 'not-found');
  }
  if (status === 409 || rawStatus === 'ALREADY_EXISTS' || rawStatus === 'FAILED_PRECONDITION') {
    return new FirestoreRestError(rawMsg, 409, 'already-exists');
  }
  return new FirestoreRestError(rawMsg, status || 500, rawStatus.toLowerCase() || 'internal');
}

export async function fsRestGetDoc<T = Record<string, unknown>>(
  collectionName: string,
  docId: string,
  idToken?: string
): Promise<FirestoreRestDoc<T & { id: string }>> {
  const { documentsUrl } = getBaseDocumentsUrl();
  const url = `${documentsUrl}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: buildAuthHeaders(idToken),
  });
  if (res.status === 404) {
    return { exists: false, id: docId, data: null };
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw mapRestError(res.status, body, `Unable to read ${collectionName}/${docId}.`);
  }
  const decoded = decodeFirestoreDocument<T>(body as FirestoreRestDocumentRaw);
  return { exists: true, id: decoded.id, data: decoded };
}

export async function fsRestListCollection<T = Record<string, unknown>>(
  collectionName: string,
  idToken?: string,
  pageSize = 300
): Promise<Array<T & { id: string }>> {
  const { documentsUrl } = getBaseDocumentsUrl();
  const results: Array<T & { id: string }> = [];
  let pageToken = '';

  for (let page = 0; page < 20; page += 1) {
    const qs = new URLSearchParams({ pageSize: String(pageSize) });
    if (pageToken) qs.set('pageToken', pageToken);
    const url = `${documentsUrl}/${encodeURIComponent(collectionName)}?${qs.toString()}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: buildAuthHeaders(idToken),
    });
    const body = (await res.json().catch(() => ({}))) as {
      documents?: FirestoreRestDocumentRaw[];
      nextPageToken?: string;
    };
    if (!res.ok) {
      throw mapRestError(res.status, body, `Unable to list ${collectionName}.`);
    }
    if (Array.isArray(body.documents)) {
      for (const rawDoc of body.documents) {
        results.push(decodeFirestoreDocument<T>(rawDoc));
      }
    }
    if (!body.nextPageToken) break;
    pageToken = body.nextPageToken;
  }

  return results;
}

export async function fsRestQueryEq<T = Record<string, unknown>>(
  collectionName: string,
  fieldPath: string,
  value: string | boolean | number,
  idToken?: string,
  limit?: number
): Promise<Array<T & { id: string }>> {
  const { documentsUrl } = getBaseDocumentsUrl();
  const url = `${documentsUrl}:runQuery`;
  const structuredQuery: Record<string, unknown> = {
    from: [{ collectionId: collectionName }],
    where: {
      fieldFilter: {
        field: { fieldPath },
        op: 'EQUAL',
        value: encodeFirestoreValue(value),
      },
    },
  };
  if (typeof limit === 'number' && limit > 0) {
    structuredQuery.limit = limit;
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: buildAuthHeaders(idToken),
    body: JSON.stringify({ structuredQuery }),
  });
  const body = await res.json().catch(() => []);
  if (!res.ok) {
    throw mapRestError(res.status, body, `Unable to query ${collectionName}.`);
  }
  if (!Array.isArray(body)) return [];
  const docs: Array<T & { id: string }> = [];
  for (const row of body as Array<{ document?: FirestoreRestDocumentRaw }>) {
    if (row && row.document) {
      docs.push(decodeFirestoreDocument<T>(row.document));
    }
  }
  return docs;
}

export async function fsRestCreateDoc(
  collectionName: string,
  docId: string,
  fieldsObj: Record<string, unknown>,
  serverTimestampFields: string[],
  idToken: string
): Promise<void> {
  const { documentsUrl, databasePath } = getBaseDocumentsUrl();
  const docName = `${databasePath}/documents/${collectionName}/${docId}`;
  const cleanFields = { ...fieldsObj };
  for (const tsField of serverTimestampFields) {
    delete cleanFields[tsField];
  }

  const write: Record<string, unknown> = {
    update: {
      name: docName,
      fields: encodeFirestoreFields(cleanFields),
    },
    currentDocument: { exists: false },
  };
  if (serverTimestampFields.length > 0) {
    write.updateTransforms = serverTimestampFields.map((fieldPath) => ({
      fieldPath,
      setToServerValue: 'REQUEST_TIME',
    }));
  }

  const res = await fetch(`${documentsUrl}:commit`, {
    method: 'POST',
    headers: buildAuthHeaders(idToken),
    body: JSON.stringify({ writes: [write] }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw mapRestError(res.status, body, `Unable to create ${collectionName}/${docId}.`);
  }
}

export async function fsRestUpdateDoc(
  collectionName: string,
  docId: string,
  fieldsObj: Record<string, unknown>,
  serverTimestampFields: string[],
  idToken: string,
  deleteFields: string[] = []
): Promise<void> {
  const { documentsUrl, databasePath } = getBaseDocumentsUrl();
  const docName = `${databasePath}/documents/${collectionName}/${docId}`;
  const cleanFields = { ...fieldsObj };
  for (const tsField of serverTimestampFields) {
    delete cleanFields[tsField];
  }
  for (const delField of deleteFields) {
    delete cleanFields[delField];
  }

  const fieldPaths = Array.from(new Set([...Object.keys(cleanFields), ...deleteFields]));
  const write: Record<string, unknown> = {
    update: {
      name: docName,
      fields: encodeFirestoreFields(cleanFields),
    },
    updateMask: { fieldPaths },
    currentDocument: { exists: true },
  };
  if (serverTimestampFields.length > 0) {
    write.updateTransforms = serverTimestampFields.map((fieldPath) => ({
      fieldPath,
      setToServerValue: 'REQUEST_TIME',
    }));
  }

  const res = await fetch(`${documentsUrl}:commit`, {
    method: 'POST',
    headers: buildAuthHeaders(idToken),
    body: JSON.stringify({ writes: [write] }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw mapRestError(res.status, body, `Unable to update ${collectionName}/${docId}.`);
  }
}

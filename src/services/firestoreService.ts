import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  buildFirestoreErrorInfo,
  db,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  Announcement,
  BLUEPRINT_LIMITS,
  Batch,
  BatchEnrollment,
  BatchStatus,
  Bookmark,
  Chapter,
  Course,
  CourseSyllabusVersion,
  CurrentAffairsEntry,
  Enrollment,
  Examination,
  LearningProgress,
  PaymentOrder,
  PlatformSettings,
  Question,
  StudyMaterial,
  Subject,
  TestAttempt,
  TestPaper,
  Topic,
  Unit,
  UserPrivateInfo,
  UserProfile,
} from '../types/academic';
import type { BatchInputPayload } from '../lib/batchAccess';
import type { CoursePricingResolution } from '../lib/coursePricing';

export function generateSafeId(prefix: string): string {
  const random = Math.random().toString(36).slice(2, 8);
  const stamp = Date.now().toString(36);
  const raw = `${prefix}-${stamp}-${random}`;
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, BLUEPRINT_LIMITS.MAX_ID_LENGTH);
}

export function clampString(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

function mapSnapshotDocs<T>(
  docs: Array<{ id: string; data: () => unknown }>
): T[] {
  return docs.map((d) => {
    const data = (d.data() ?? {}) as Record<string, unknown>;
    const legacyParentCourseId =
      typeof data.parentCourseId === 'string' ? data.parentCourseId.trim() : '';
    const existingCourseId =
      typeof data.courseId === 'string' ? data.courseId.trim() : '';
    return {
      ...data,
      ...(existingCourseId
        ? { courseId: existingCourseId }
        : legacyParentCourseId
          ? { courseId: legacyParentCourseId }
          : {}),
      id: d.id,
    } as T;
  });
}

function stripUndefinedFields(obj: Record<string, unknown>): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined && key !== 'parentCourseId') {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

function isValidFirestoreId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 1 &&
    value.length <= BLUEPRINT_LIMITS.MAX_ID_LENGTH &&
    /^[a-zA-Z0-9_-]+$/.test(value)
  );
}

function isFirestoreTimestampValue(value: unknown): boolean {
  if (value instanceof Timestamp) return true;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return (
      typeof record.seconds === 'number' &&
      typeof record.nanoseconds === 'number'
    );
  }
  return false;
}

function getFirestoreErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : '';
  }
  return '';
}

async function updateWithLegacyRepairFallback(
  collectionName: string,
  id: string,
  cleanPayload: Record<string, unknown>
): Promise<void> {
  const ref = doc(db, collectionName, id);
  const updatePayload = { ...cleanPayload };
  delete updatePayload.id;
  delete updatePayload.createdBy;
  delete updatePayload.createdAt;
  updatePayload.updatedAt = serverTimestamp();

  try {
    await updateDoc(ref, updatePayload);
  } catch (updateErr) {
    const code = getFirestoreErrorCode(updateErr);
    if (code === 'not-found') {
      throw new Error(
        `Cannot update "${id}" in ${collectionName} because the record no longer exists. Reload the page and try again.`
      );
    }
    if (code === 'permission-denied') {
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        throw new Error(
          `Cannot update "${id}" in ${collectionName} because the record was not found.`
        );
      }
      const existingData = (snap.data() ?? {}) as Record<string, unknown>;
      const preservedCreatedBy = isValidFirestoreId(existingData.createdBy)
        ? existingData.createdBy
        : auth.currentUser?.uid ||
          (isValidFirestoreId(cleanPayload.createdBy) ? cleanPayload.createdBy : '');
      const preservedCreatedAt = isFirestoreTimestampValue(existingData.createdAt)
        ? existingData.createdAt
        : serverTimestamp();

      await setDoc(ref, {
        ...cleanPayload,
        id,
        createdBy: preservedCreatedBy,
        createdAt: preservedCreatedAt,
        updatedAt: serverTimestamp(),
      });
      return;
    }
    throw updateErr;
  }
}

// ---------------------------------------------------------------------------
// Published Academic Read Queries (Student / Authenticated)
// ---------------------------------------------------------------------------
export async function fetchPublishedCollection<T>(
  collectionName: string,
  orderField?: string
): Promise<T[]> {
  try {
    const colRef = collection(db, collectionName);
    const q = orderField
      ? query(colRef, where('isPublished', '==', true), orderBy(orderField, 'asc'))
      : query(colRef, where('isPublished', '==', true));
    const snap = await getDocs(q);
    return mapSnapshotDocs<T>(snap.docs);
  } catch (error) {
    // Fallback without orderBy if composite index isn't created yet
    try {
      const colRef = collection(db, collectionName);
      const q = query(colRef, where('isPublished', '==', true));
      const snap = await getDocs(q);
      return mapSnapshotDocs<T>(snap.docs);
    } catch (innerError) {
      handleFirestoreError(innerError, OperationType.LIST, collectionName);
    }
  }
}

export function subscribePublishedCollection<T>(
  collectionName: string,
  onData: (items: T[]) => void,
  onError?: (error: Error) => void
): () => void {
  const q = query(collection(db, collectionName), where('isPublished', '==', true));
  return onSnapshot(
    q,
    (snap) => {
      onData(mapSnapshotDocs<T>(snap.docs));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, collectionName);
      } catch (wrapped) {
        if (onError) {
          onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    }
  );
}

// ---------------------------------------------------------------------------
// Admin Read All Queries (Requires Admin Role in Firestore Rules)
// ---------------------------------------------------------------------------
export async function fetchAllAdminCollection<T>(collectionName: string): Promise<T[]> {
  try {
    const snap = await getDocs(collection(db, collectionName));
    return mapSnapshotDocs<T>(snap.docs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, collectionName);
  }
}

// ---------------------------------------------------------------------------
// Student-Owned Data Queries
// ---------------------------------------------------------------------------
export async function fetchStudentOwned<T>(collectionName: string, userId: string): Promise<T[]> {
  try {
    const q = query(collection(db, collectionName), where('userId', '==', userId));
    const snap = await getDocs(q);
    return mapSnapshotDocs<T>(snap.docs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, collectionName);
  }
}

async function authorizedApiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Your session has expired. Please sign in again.');
  }
  const token = await user.getIdToken();
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
      Authorization: `Bearer ${token}`,
    },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status}).`);
  }
  return data;
}

export async function enrollFreeBatch(courseId: string): Promise<Enrollment> {
  const result = await authorizedApiFetch<{
    enrolled: boolean;
    enrollmentId: string;
    courseId: string;
  }>('/api/student/enroll/free', {
    method: 'POST',
    body: JSON.stringify({ courseId }),
  });
  const snap = await getDoc(doc(db, 'enrollments', result.enrollmentId));
  if (snap.exists()) {
    return { ...(snap.data() as Enrollment), id: snap.id };
  }
  return {
    id: result.enrollmentId,
    userId: auth.currentUser?.uid || '',
    courseId: result.courseId,
    examinationId: '',
    status: 'active',
    paymentStatus: 'free',
    accessSource: 'free_batch',
    amountPaidInr: 0,
    enrolledAt: null,
    updatedAt: null,
  };
}

export async function enrollInCourse(
  _userId: string,
  courseId: string,
  _examinationId: string
): Promise<Enrollment> {
  return enrollFreeBatch(courseId);
}

export interface CreatePaymentOrderResponse {
  order: {
    id: string;
    courseId: string;
    courseTitle: string;
    amountInr: number;
    amountPaise: number;
    currency: 'INR';
    provider: 'razorpay' | 'ukprep_checkout';
    razorpayOrderId?: string;
    status: 'created';
    expiresAtMs: number;
  };
  checkoutConfig:
    | {
        provider: 'razorpay';
        keyId: string;
        razorpayOrderId: string;
        amountPaise: number;
        currency: 'INR';
        prefill: { name: string; email: string };
      }
    | {
        provider: 'ukprep_checkout';
        verificationToken: string;
        amountPaise: number;
        amountInr: number;
        currency: 'INR';
      };
}

export async function createCoursePaymentOrder(
  courseId: string
): Promise<CreatePaymentOrderResponse> {
  return authorizedApiFetch<CreatePaymentOrderResponse>('/api/student/payments/create-order', {
    method: 'POST',
    body: JSON.stringify({ courseId }),
  });
}

export interface VerifyCoursePaymentPayload {
  orderId: string;
  razorpay_order_id?: string;
  razorpay_payment_id?: string;
  razorpay_signature?: string;
  verificationToken?: string;
  paymentMethod?: 'upi' | 'card' | 'netbanking';
  payerReference?: string;
}

export async function verifyCoursePayment(payload: VerifyCoursePaymentPayload): Promise<{
  verified: boolean;
  orderId: string;
  enrollmentId: string;
  courseId: string;
  amountPaidInr?: number;
}> {
  return authorizedApiFetch('/api/student/payments/verify', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function markPaymentOrderFailed(orderId: string, reason?: string): Promise<void> {
  await authorizedApiFetch('/api/student/payments/mark-failed', {
    method: 'POST',
    body: JSON.stringify({ orderId, reason }),
  });
}

export interface PublicCourseSummary {
  id: string;
  examinationId: string;
  title: string;
  slug: string;
  summary: string;
  level: Course['level'];
  language: Course['language'];
  catalogueCategory?: Course['catalogueCategory'];
  authorityName: string;
  department: string;
  qualificationLevel?: Course['qualificationLevel'];
  examMode?: Course['examMode'];
  status: string;
  verificationStatus?: Course['verificationStatus'];
  sortOrder: number;
  isPrimaryUkpcs: boolean;
  pricing: CoursePricingResolution;
}

export interface PublicCourseOverviewResponse {
  course: {
    id: string;
    examinationId: string;
    title: string;
    slug: string;
    summary: string;
    level: Course['level'];
    language: Course['language'];
    catalogueCategory?: Course['catalogueCategory'];
    authorityName: string;
    department: string;
    qualificationLevel?: Course['qualificationLevel'];
    examMode?: Course['examMode'];
    eligibilityDetails?: string;
    ageLimitSummary?: string;
    selectionProcessSummary?: string;
    examPatternSummary?: string;
    physicalMedicalStandards?: string;
    teachingQualificationNote?: string;
    syllabusNotificationNo?: string;
    syllabusYear?: string;
    syllabusSourceUrl?: string;
    verificationStatus?: Course['verificationStatus'];
    status: string;
    isPrimaryUkpcs: boolean;
  };
  examination: {
    id: string;
    title: string;
    code: string;
    category: Examination['category'];
    officialPortalUrl: string;
  } | null;
  pricing: CoursePricingResolution;
  subjects: Array<{
    id: string;
    title: string;
    scope: Subject['scope'];
    description: string;
    sortOrder: number;
  }>;
  syllabusSummary: {
    id: string;
    versionLabel?: string;
    examPatternSummary?: string;
    selectionProcessSummary?: string;
  } | null;
}

export async function fetchPublicCoursesList(): Promise<{ courses: PublicCourseSummary[] }> {
  const res = await fetch('/api/public/courses');
  const data = (await res.json().catch(() => ({}))) as {
    courses?: PublicCourseSummary[];
    error?: string;
  };
  if (!res.ok) throw new Error(data.error || 'Unable to load courses.');
  return { courses: Array.isArray(data.courses) ? data.courses : [] };
}

export async function fetchPublicCourseOverview(
  courseId: string
): Promise<PublicCourseOverviewResponse> {
  const res = await fetch(`/api/public/courses/${encodeURIComponent(courseId)}`);
  const data = (await res.json().catch(() => ({}))) as PublicCourseOverviewResponse & {
    error?: string;
  };
  if (!res.ok) throw new Error(data.error || 'Course preview could not be loaded.');
  return data;
}

export async function fetchAdminEnrollmentsSummary(): Promise<{
  enrollments: Enrollment[];
  paymentOrders: PaymentOrder[];
  enrollmentCountsByCourse: Record<string, number>;
}> {
  return authorizedApiFetch('/api/admin/enrollments');
}

export async function adminManualEnrollStudent(payload: {
  userId: string;
  courseId: string;
  paymentStatus: 'manual_admin' | 'paid' | 'free';
  amountPaidInr?: number;
  notes?: string;
}): Promise<{ enrolled: boolean; enrollmentId: string }> {
  return authorizedApiFetch('/api/admin/enrollments/manual', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function adminRevokeStudentEnrollment(payload: {
  enrollmentId?: string;
  userId?: string;
  courseId?: string;
  notes?: string;
}): Promise<{ revoked: boolean; enrollmentId: string }> {
  return authorizedApiFetch('/api/admin/enrollments/revoke', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function adminRestoreStudentEnrollment(
  enrollmentId: string
): Promise<{ restored: boolean; enrollmentId: string }> {
  return authorizedApiFetch('/api/admin/enrollments/restore', {
    method: 'POST',
    body: JSON.stringify({ enrollmentId }),
  });
}

export async function adminApplyDefaultCoursePricing(): Promise<{ updatedCount: number }> {
  return authorizedApiFetch('/api/admin/courses/apply-default-pricing', {
    method: 'POST',
  });
}

export async function toggleBookmark(
  userId: string,
  targetType: Bookmark['targetType'],
  targetId: string,
  title: string,
  subjectTitle = ''
): Promise<{ saved: boolean; id: string }> {
  const id = `${userId}_${targetType}_${targetId}`.slice(0, BLUEPRINT_LIMITS.MAX_ID_LENGTH);
  const path = `bookmarks/${id}`;
  try {
    const ref = doc(db, 'bookmarks', id);
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await deleteDoc(ref);
      return { saved: false, id };
    }
    await setDoc(ref, {
      id,
      userId,
      targetType,
      targetId,
      title: clampString(title, 200),
      subjectTitle: clampString(subjectTitle, 160),
      note: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { saved: true, id };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeBookmark(bookmarkId: string): Promise<void> {
  const path = `bookmarks/${bookmarkId}`;
  try {
    await deleteDoc(doc(db, 'bookmarks', bookmarkId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveTopicProgress(params: {
  userId: string;
  courseId: string;
  subjectId: string;
  chapterId: string;
  topicId: string;
  materialId?: string;
  completionStatus: LearningProgress['completionStatus'];
}): Promise<void> {
  const id = `${params.userId}_${params.topicId}`.slice(0, BLUEPRINT_LIMITS.MAX_ID_LENGTH);
  const path = `learningProgress/${id}`;
  try {
    const ref = doc(db, 'learningProgress', id);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        materialId: params.materialId ?? '',
        completionStatus: params.completionStatus,
        lastAccessedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id,
        userId: params.userId,
        courseId: params.courseId,
        subjectId: params.subjectId,
        chapterId: params.chapterId,
        topicId: params.topicId,
        materialId: params.materialId ?? '',
        completionStatus: params.completionStatus,
        lastAccessedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function startTestAttempt(params: {
  userId: string;
  test: TestPaper;
}): Promise<string> {
  const id = generateSafeId('att');
  const path = `testAttempts/${id}`;
  try {
    await setDoc(doc(db, 'testAttempts', id), {
      id,
      userId: params.userId,
      testId: params.test.id,
      testTitle: clampString(params.test.title, 200),
      status: 'in_progress',
      score: 0,
      totalMarks: params.test.totalMarks,
      correctCount: 0,
      incorrectCount: 0,
      unansweredCount: params.test.questionCount,
      durationSeconds: 0,
      startedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function submitTestAttempt(params: {
  attemptId: string;
  score: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  durationSeconds: number;
}): Promise<void> {
  const path = `testAttempts/${params.attemptId}`;
  try {
    await updateDoc(doc(db, 'testAttempts', params.attemptId), {
      status: 'submitted',
      score: params.score,
      correctCount: params.correctCount,
      incorrectCount: params.incorrectCount,
      unansweredCount: params.unansweredCount,
      durationSeconds: params.durationSeconds,
      submittedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ---------------------------------------------------------------------------
// Admin Write Helpers
// ---------------------------------------------------------------------------
export async function upsertAdminEntity<T extends { id: string }>(
  collectionName: string,
  id: string,
  payload: Omit<T, 'createdAt' | 'updatedAt'>,
  isEdit: boolean
): Promise<void> {
  const path = `${collectionName}/${id}`;
  try {
    const cleanPayload = stripUndefinedFields(payload as Record<string, unknown>);
    if (isEdit) {
      await updateWithLegacyRepairFallback(collectionName, id, cleanPayload);
    } else {
      const ref = doc(db, collectionName, id);
      await setDoc(ref, {
        ...cleanPayload,
        id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isEdit ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export interface BatchWriteOperation<T extends { id: string } = Record<string, unknown> & { id: string }> {
  collectionName: string;
  id: string;
  payload: Omit<T, 'createdAt' | 'updatedAt'>;
  isEdit?: boolean;
}

const FIRESTORE_BATCH_CHUNK_SIZE = 200;

export async function batchUpsertAdminEntities(
  operations: BatchWriteOperation[]
): Promise<number> {
  if (operations.length === 0) return 0;

  let committedCount = 0;
  for (let start = 0; start < operations.length; start += FIRESTORE_BATCH_CHUNK_SIZE) {
    const chunk = operations.slice(start, start + FIRESTORE_BATCH_CHUNK_SIZE);
    const batch = writeBatch(db);
    let lastPath = '';

    try {
      for (const op of chunk) {
        const ref = doc(db, op.collectionName, op.id);
        lastPath = `${op.collectionName}/${op.id}`;
        const cleanPayload = stripUndefinedFields(op.payload as Record<string, unknown>);
        if (op.isEdit) {
          const updatePayload = { ...cleanPayload };
          delete updatePayload.id;
          delete updatePayload.createdBy;
          delete updatePayload.createdAt;
          updatePayload.updatedAt = serverTimestamp();
          batch.update(ref, updatePayload);
        } else {
          batch.set(ref, {
            ...cleanPayload,
            id: op.id,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
      committedCount += chunk.length;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, lastPath || 'batch');
    }
  }

  return committedCount;
}

export interface BatchRecordOutcome {
  collectionName: string;
  id: string;
  action: 'created' | 'updated' | 'failed';
  error?: string;
}

export interface ResilientBatchResult {
  createdCount: number;
  updatedCount: number;
  failedCount: number;
  outcomes: BatchRecordOutcome[];
}

const RESILIENT_BATCH_CHUNK_SIZE = 50;

export function formatFirestoreErrorMessage(
  error: unknown,
  fallback = 'Firestore operation failed.'
): string {
  if (!error) return fallback;
  const raw = error instanceof Error ? error.message : String(error);
  try {
    const parsed = JSON.parse(raw) as { error?: string; path?: string; operationType?: string };
    if (parsed && typeof parsed.error === 'string' && parsed.error.trim().length > 0) {
      return parsed.path ? `${parsed.error} (${parsed.path})` : parsed.error;
    }
  } catch {
    // Plain error message
  }
  return raw.trim() || fallback;
}

function extractReadableFirestoreError(error: unknown): string {
  return formatFirestoreErrorMessage(error, 'Firestore write failed.');
}

/**
 * Commits admin writes in chunks for throughput, and automatically isolates any
 * failing chunk into individual document writes so valid records succeed and
 * every failed record is reported with its exact ID and error message.
 */
export async function resilientBatchUpsertAdminEntities(
  operations: BatchWriteOperation[],
  onProgress?: (progress: { processed: number; total: number }) => void
): Promise<ResilientBatchResult> {
  if (operations.length === 0) {
    return { createdCount: 0, updatedCount: 0, failedCount: 0, outcomes: [] };
  }

  let createdCount = 0;
  let updatedCount = 0;
  let failedCount = 0;
  const outcomes: BatchRecordOutcome[] = [];
  let processed = 0;

  for (let start = 0; start < operations.length; start += RESILIENT_BATCH_CHUNK_SIZE) {
    const chunk = operations.slice(start, start + RESILIENT_BATCH_CHUNK_SIZE);
    const batch = writeBatch(db);

    for (const op of chunk) {
      const ref = doc(db, op.collectionName, op.id);
      const cleanPayload = stripUndefinedFields(op.payload as Record<string, unknown>);
      if (op.isEdit) {
        const updatePayload = { ...cleanPayload };
        delete updatePayload.id;
        delete updatePayload.createdBy;
        delete updatePayload.createdAt;
        updatePayload.updatedAt = serverTimestamp();
        batch.update(ref, updatePayload);
      } else {
        batch.set(ref, {
          ...cleanPayload,
          id: op.id,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    try {
      await batch.commit();
      for (const op of chunk) {
        const action = op.isEdit ? 'updated' : 'created';
        if (action === 'updated') updatedCount += 1;
        else createdCount += 1;
        outcomes.push({ collectionName: op.collectionName, id: op.id, action });
      }
      processed += chunk.length;
      onProgress?.({ processed, total: operations.length });
    } catch {
      // Chunk failed (often due to one invalid/missing-parent doc); isolate each record individually.
      for (const op of chunk) {
        const path = `${op.collectionName}/${op.id}`;
        const ref = doc(db, op.collectionName, op.id);
        try {
          const cleanPayload = stripUndefinedFields(op.payload as Record<string, unknown>);
          if (op.isEdit) {
            await updateWithLegacyRepairFallback(op.collectionName, op.id, cleanPayload);
            updatedCount += 1;
            outcomes.push({ collectionName: op.collectionName, id: op.id, action: 'updated' });
          } else {
            await setDoc(ref, {
              ...cleanPayload,
              id: op.id,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            createdCount += 1;
            outcomes.push({ collectionName: op.collectionName, id: op.id, action: 'created' });
          }
        } catch (itemError) {
          const info = buildFirestoreErrorInfo(
            itemError,
            op.isEdit ? OperationType.UPDATE : OperationType.CREATE,
            path
          );
          failedCount += 1;
          outcomes.push({
            collectionName: op.collectionName,
            id: op.id,
            action: 'failed',
            error: extractReadableFirestoreError(info.error),
          });
        }
        processed += 1;
        onProgress?.({ processed, total: operations.length });
      }
    }
  }

  return { createdCount, updatedCount, failedCount, outcomes };
}

export async function deleteAdminEntity(collectionName: string, id: string): Promise<void> {
  const path = `${collectionName}/${id}`;
  try {
    await deleteDoc(doc(db, collectionName, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateStudentStatusByAdmin(
  uid: string,
  status: 'active' | 'disabled' | 'suspended'
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      accountStatus: status,
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchUserPrivateInfo(uid: string): Promise<UserPrivateInfo | null> {
  const path = `users/${uid}/private/info`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'private', 'info'));
    return snap.exists() ? (snap.data() as UserPrivateInfo) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchPlatformSettings(): Promise<PlatformSettings | null> {
  const path = 'platformSettings/default';
  try {
    const snap = await getDoc(doc(db, 'platformSettings', 'default'));
    return snap.exists() ? (snap.data() as PlatformSettings) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function savePlatformSettings(
  adminUid: string,
  values: {
    platformName: string;
    supportEmail: string;
    maintenanceNotice: string;
    allowNewRegistrations: boolean;
  }
): Promise<void> {
  const path = 'platformSettings/default';
  try {
    const ref = doc(db, 'platformSettings', 'default');
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        platformName: clampString(values.platformName, 120),
        supportEmail: clampString(values.supportEmail, 160),
        maintenanceNotice: clampString(values.maintenanceNotice, 500),
        allowNewRegistrations: values.allowNewRegistrations,
        updatedBy: adminUid,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: 'default',
        platformName: clampString(values.platformName, 120),
        supportEmail: clampString(values.supportEmail, 160),
        maintenanceNotice: clampString(values.maintenanceNotice, 500),
        allowNewRegistrations: values.allowNewRegistrations,
        updatedBy: adminUid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export type AcademicCollectionsBundle = {
  examinations: Examination[];
  courses: Course[];
  courseSyllabi?: CourseSyllabusVersion[];
  subjects: Subject[];
  units: Unit[];
  chapters: Chapter[];
  topics: Topic[];
  studyMaterials: StudyMaterial[];
  questions: Question[];
  tests: TestPaper[];
  announcements: Announcement[];
  currentAffairs: CurrentAffairsEntry[];
  users?: UserProfile[];
  testAttempts?: TestAttempt[];
  batches?: Batch[];
  batchEnrollments?: BatchEnrollment[];
};

// ---------------------------------------------------------------------------
// Batch Management & Batch Enrollment Helpers
// ---------------------------------------------------------------------------

export interface PublicBatchSummary {
  id: string;
  name: string;
  examinationId: string;
  courseId: string;
  sessionYear: string;
  description: string;
  startDate: string;
  endDate: string;
  status: BatchStatus;
  isPublished: boolean;
  assignedCourseIds: string[];
  assignedSubjectIds: string[];
  assignedUnitIds: string[];
  assignedChapterIds: string[];
  assignedTopicIds: string[];
  assignedMaterialIds: string[];
  assignedQuestionIds: string[];
  assignedTestIds: string[];
}

export interface PublicBatchOverviewResponse {
  batch: PublicBatchSummary;
  examination: {
    id: string;
    title: string;
    code: string;
    category: Examination['category'];
  } | null;
  parentCourse: {
    id: string;
    title: string;
    slug: string;
    summary?: string;
  } | null;
  includedCourses: Array<{
    id: string;
    title: string;
    slug: string;
    level: Course['level'];
    language: Course['language'];
  }>;
  includedSubjects: Array<{
    id: string;
    title: string;
    scope: Subject['scope'];
    description?: string;
    sortOrder: number;
  }>;
  resourceCounts: {
    courses: number;
    subjects: number;
    units: number;
    chapters: number;
    topics: number;
    studyMaterials: number;
    mcqs: number;
    verifiedPyqs: number;
    tests: number;
  };
  topics: Array<{ id: string; title: string; subjectId: string; chapterId: string }>;
  studyMaterials: Array<{
    id: string;
    title: string;
    materialType: StudyMaterial['materialType'];
    topicId: string;
    subjectId: string;
    estimatedMinutes: number;
  }>;
  tests: Array<{
    id: string;
    title: string;
    testType: TestPaper['testType'];
    durationMinutes: number;
    totalMarks: number;
    questionCount: number;
  }>;
  mcqs: Array<{
    id: string;
    stem: string;
    difficulty: Question['difficulty'];
    subjectId: string;
    topicId: string;
  }>;
  verifiedPyqs: Array<{
    id: string;
    stem: string;
    examName?: string;
    examYear?: number;
    paperName?: string;
    subjectId: string;
    topicId: string;
  }>;
  partialOverview?: boolean;
}

export async function fetchPublishedBatchesFromFirestore(): Promise<Batch[]> {
  try {
    const q = query(collection(db, 'batches'), where('status', '==', 'published'));
    const snap = await getDocs(q);
    return mapSnapshotDocs<Batch>(snap.docs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'batches');
  }
}

export async function fetchBatchDocFromFirestore(batchId: string): Promise<Batch | null> {
  const path = `batches/${batchId}`;
  try {
    const snap = await getDoc(doc(db, 'batches', batchId));
    if (!snap.exists()) return null;
    return { ...(snap.data() as Batch), id: snap.id };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribePublishedBatches(
  onData: (items: Batch[]) => void,
  onError?: (error: Error) => void
): () => void {
  const q = query(collection(db, 'batches'), where('status', '==', 'published'));
  return onSnapshot(
    q,
    (snap) => {
      onData(mapSnapshotDocs<Batch>(snap.docs));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, 'batches');
      } catch (wrapped) {
        if (onError) {
          onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    }
  );
}

export async function fetchPublicBatchesList(): Promise<{
  batches: PublicBatchSummary[];
  fallbackRequired?: boolean;
}> {
  const res = await fetch('/api/public/batches');
  const data = (await res.json().catch(() => ({}))) as {
    batches?: PublicBatchSummary[];
    fallbackRequired?: boolean;
    error?: string;
  };
  if (!res.ok) throw new Error(data.error || 'Unable to load batches.');
  return {
    batches: Array.isArray(data.batches) ? data.batches : [],
    fallbackRequired: Boolean(data.fallbackRequired),
  };
}

export async function fetchPublicBatchOverview(
  batchId: string
): Promise<PublicBatchOverviewResponse> {
  const headers: Record<string, string> = {};
  if (auth.currentUser) {
    try {
      const token = await auth.currentUser.getIdToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    } catch {
      // Proceed as unauthenticated preview if token retrieval fails
    }
  }
  const res = await fetch(`/api/public/batches/${encodeURIComponent(batchId)}`, { headers });
  const data = (await res.json().catch(() => ({}))) as PublicBatchOverviewResponse & {
    error?: string;
  };
  if (!res.ok) throw new Error(data.error || 'Batch details could not be loaded.');
  return data;
}

export async function enrollInBatch(batchId: string): Promise<{
  enrolled: boolean;
  alreadyEnrolled?: boolean;
  enrollmentId: string;
  batchId: string;
  enrollment?: BatchEnrollment;
}> {
  return authorizedApiFetch(`/api/student/batches/${encodeURIComponent(batchId)}/enroll`, {
    method: 'POST',
  });
}

export async function fetchStudentBatchContent(batchId: string): Promise<PublicBatchOverviewResponse> {
  return authorizedApiFetch(`/api/student/batches/${encodeURIComponent(batchId)}/content`);
}

export async function saveBatchByAdmin(params: {
  id: string;
  payload: Omit<BatchInputPayload, 'id'> & { isPublished: boolean };
  adminUid: string;
  isEdit: boolean;
}): Promise<void> {
  const cleanPayload = stripUndefinedFields({
    id: params.id,
    name: clampString(params.payload.name, 160),
    examinationId: params.payload.examinationId,
    courseId: params.payload.courseId,
    sessionYear: clampString(params.payload.sessionYear, 20),
    description: clampString(params.payload.description || '', 3000),
    startDate: clampString(params.payload.startDate || '', 20),
    endDate: clampString(params.payload.endDate || '', 20),
    status: params.payload.status,
    isPublished: params.payload.status === 'published',
    assignedCourseIds: params.payload.assignedCourseIds,
    assignedSubjectIds: params.payload.assignedSubjectIds,
    assignedUnitIds: params.payload.assignedUnitIds,
    assignedChapterIds: params.payload.assignedChapterIds,
    assignedTopicIds: params.payload.assignedTopicIds,
    assignedMaterialIds: params.payload.assignedMaterialIds,
    assignedQuestionIds: params.payload.assignedQuestionIds,
    assignedTestIds: params.payload.assignedTestIds,
    createdBy: params.adminUid,
  });

  await upsertAdminEntity<Batch>(
    'batches',
    params.id,
    cleanPayload as Omit<Batch, 'createdAt' | 'updatedAt'>,
    params.isEdit
  );
}

export async function updateBatchStatusByAdmin(
  batchId: string,
  status: BatchStatus
): Promise<void> {
  const path = `batches/${batchId}`;
  try {
    await updateDoc(doc(db, 'batches', batchId), {
      status,
      isPublished: status === 'published',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function grantBatchAccessByAdmin(params: {
  userId: string;
  batch: Pick<Batch, 'id' | 'examinationId' | 'courseId'>;
  adminUid: string;
  notes?: string;
}): Promise<string> {
  const enrollmentId = `${params.userId}_${params.batch.id}`.slice(0, BLUEPRINT_LIMITS.MAX_ID_LENGTH);
  const path = `batchEnrollments/${enrollmentId}`;
  try {
    const ref = doc(db, 'batchEnrollments', enrollmentId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        status: 'active',
        accessSource: 'admin_manual',
        grantedByAdminUid: params.adminUid,
        notes: clampString(params.notes || '', 500),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: enrollmentId,
        userId: params.userId,
        batchId: params.batch.id,
        examinationId: params.batch.examinationId,
        courseId: params.batch.courseId,
        status: 'active',
        accessSource: 'admin_manual',
        grantedByAdminUid: params.adminUid,
        notes: clampString(params.notes || '', 500),
        enrolledAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return enrollmentId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function revokeBatchAccessByAdmin(params: {
  enrollmentId: string;
  adminUid: string;
  notes?: string;
}): Promise<void> {
  const path = `batchEnrollments/${params.enrollmentId}`;
  try {
    await updateDoc(doc(db, 'batchEnrollments', params.enrollmentId), {
      status: 'revoked',
      revokedAt: serverTimestamp(),
      revokedByAdminUid: params.adminUid,
      notes: clampString(params.notes || '', 500),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function restoreBatchAccessByAdmin(params: {
  enrollmentId: string;
  adminUid: string;
  notes?: string;
}): Promise<void> {
  const path = `batchEnrollments/${params.enrollmentId}`;
  try {
    await updateDoc(doc(db, 'batchEnrollments', params.enrollmentId), {
      status: 'active',
      grantedByAdminUid: params.adminUid,
      notes: clampString(params.notes || '', 500),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchStudentBatchAccessData(uid?: string | null): Promise<{
  batchEnrollments: BatchEnrollment[];
  batches: Batch[];
}> {
  const [batchEnrollments, publishedBatches] = await Promise.all([
    uid
      ? fetchStudentOwned<BatchEnrollment>('batchEnrollments', uid).catch(() => [] as BatchEnrollment[])
      : Promise.resolve([] as BatchEnrollment[]),
    fetchPublishedBatchesFromFirestore().catch(() => [] as Batch[]),
  ]);

  const byId = new Map<string, Batch>();
  for (const batch of publishedBatches) {
    byId.set(batch.id, batch);
  }

  const missingActiveBatchIds = Array.from(
    new Set(
      batchEnrollments
        .filter((e) => e.status === 'active' && e.batchId && !byId.has(e.batchId))
        .map((e) => e.batchId)
    )
  );

  if (missingActiveBatchIds.length > 0) {
    const extraDocs = await Promise.all(
      missingActiveBatchIds.map((bid) => fetchBatchDocFromFirestore(bid).catch(() => null))
    );
    for (const batchDoc of extraDocs) {
      if (batchDoc) {
        byId.set(batchDoc.id, batchDoc);
      }
    }
  }

  return {
    batchEnrollments,
    batches: Array.from(byId.values()),
  };
}


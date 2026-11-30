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
  Bookmark,
  Chapter,
  Course,
  CourseSyllabusVersion,
  CurrentAffairsEntry,
  Enrollment,
  Examination,
  LearningProgress,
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

export async function enrollInCourse(
  userId: string,
  courseId: string,
  examinationId: string
): Promise<Enrollment> {
  const id = `${userId}_${courseId}`.slice(0, BLUEPRINT_LIMITS.MAX_ID_LENGTH);
  const path = `enrollments/${id}`;
  try {
    const payload = {
      id,
      userId,
      courseId,
      examinationId,
      status: 'active' as const,
      enrolledAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'enrollments', id), payload);
    const created = await getDoc(doc(db, 'enrollments', id));
    return created.data() as Enrollment;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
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
};

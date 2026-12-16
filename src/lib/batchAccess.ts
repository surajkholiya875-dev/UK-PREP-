import {
  BLUEPRINT_LIMITS,
  Batch,
  BatchEnrollment,
  BatchStatus,
  Chapter,
  Course,
  Enrollment,
  Examination,
  Question,
  StudyMaterial,
  Subject,
  TestPaper,
  Topic,
  Unit,
} from '../types/academic';
import {
  getActiveEnrolledCourseIds,
  getCourseIdsForSubject,
  getCourseIdsForTest,
  getCourseIdsForTopic,
} from './coursePricing';

export interface BatchInputPayload {
  id?: string;
  name: string;
  examinationId: string;
  courseId: string;
  sessionYear: string;
  description?: string;
  startDate?: string;
  endDate?: string;
  status: BatchStatus;
  assignedCourseIds: string[];
  assignedSubjectIds: string[];
  assignedUnitIds: string[];
  assignedChapterIds: string[];
  assignedTopicIds: string[];
  assignedMaterialIds: string[];
  assignedQuestionIds: string[];
  assignedTestIds: string[];
}

export interface BatchValidationResult {
  valid: boolean;
  error?: string;
  normalized?: Omit<BatchInputPayload, 'id'> & { isPublished: boolean };
}

export interface AcademicHierarchyCollections {
  courses?: Course[];
  subjects?: Subject[];
  units?: Unit[];
  chapters?: Chapter[];
  topics?: Topic[];
  studyMaterials?: StudyMaterial[];
  questions?: Question[];
  tests?: TestPaper[];
}

export interface ResolvedBatchLearningResources {
  courses: Course[];
  subjects: Subject[];
  units: Unit[];
  chapters: Chapter[];
  topics: Topic[];
  studyMaterials: StudyMaterial[];
  mcqs: Question[];
  verifiedPyqs: Question[];
  tests: TestPaper[];
  counts: {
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
}

export interface BatchContentAccessSummary {
  activeBatchIds: Set<string>;
  revokedBatchIds: Set<string>;
  courseIds: Set<string>;
  subjectIds: Set<string>;
  unitIds: Set<string>;
  chapterIds: Set<string>;
  topicIds: Set<string>;
  materialIds: Set<string>;
  questionIds: Set<string>;
  testIds: Set<string>;
}

const VALID_BATCH_STATUSES = new Set<BatchStatus>([
  'draft',
  'published',
  'unpublished',
  'archived',
]);

export function normalizeUniqueIdArray(
  ids: unknown,
  maxItems = BLUEPRINT_LIMITS.MAX_BATCH_ASSIGNED_ITEMS
): string[] {
  if (!Array.isArray(ids)) return [];
  const seen = new Set<string>();
  for (const raw of ids) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (
      !trimmed ||
      trimmed.length > BLUEPRINT_LIMITS.MAX_ID_LENGTH ||
      !BLUEPRINT_LIMITS.ID_PATTERN.test(trimmed)
    ) {
      continue;
    }
    seen.add(trimmed);
    if (seen.size >= maxItems) break;
  }
  return Array.from(seen);
}

export function isValidIsoDateString(value: string): boolean {
  if (!value) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
}

export function validateBatchInput(
  input: BatchInputPayload,
  examinations: Array<Pick<Examination, 'id' | 'title'>>,
  courses: Array<Pick<Course, 'id' | 'examinationId' | 'title'>>
): BatchValidationResult {
  const name = (input.name || '').trim().slice(0, 160);
  if (name.length < 2) {
    return { valid: false, error: 'Batch name must be at least 2 characters long.' };
  }

  const examinationId = (input.examinationId || '').trim();
  if (!examinationId || !BLUEPRINT_LIMITS.ID_PATTERN.test(examinationId)) {
    return { valid: false, error: 'Select a valid examination.' };
  }
  const matchedExam = examinations.find((e) => e.id === examinationId);
  if (!matchedExam) {
    return { valid: false, error: 'Selected examination was not found.' };
  }

  const courseId = (input.courseId || '').trim();
  if (!courseId || !BLUEPRINT_LIMITS.ID_PATTERN.test(courseId)) {
    return { valid: false, error: 'Select a valid parent course.' };
  }
  const matchedCourse = courses.find((c) => c.id === courseId);
  if (!matchedCourse) {
    return { valid: false, error: 'Selected parent course was not found.' };
  }
  if (matchedCourse.examinationId !== examinationId) {
    return {
      valid: false,
      error: `Course "${matchedCourse.title}" belongs to a different examination. Select a course under "${matchedExam.title}".`,
    };
  }

  const sessionYear = (input.sessionYear || '').trim().slice(0, 20);
  if (sessionYear.length < 4) {
    return {
      valid: false,
      error: 'Academic/session year must be at least 4 characters (e.g., 2026 or 2026-27).',
    };
  }

  const description = (input.description || '').trim().slice(0, 3000);
  const startDate = (input.startDate || '').trim().slice(0, 20);
  const endDate = (input.endDate || '').trim().slice(0, 20);

  if (startDate && !isValidIsoDateString(startDate)) {
    return { valid: false, error: 'Start date must be a valid YYYY-MM-DD date.' };
  }
  if (endDate && !isValidIsoDateString(endDate)) {
    return { valid: false, error: 'End date must be a valid YYYY-MM-DD date.' };
  }
  if (startDate && endDate && endDate < startDate) {
    return { valid: false, error: 'End date cannot be earlier than start date.' };
  }

  if (!VALID_BATCH_STATUSES.has(input.status)) {
    return { valid: false, error: 'Invalid batch status.' };
  }

  const assignedCourseIds = normalizeUniqueIdArray(input.assignedCourseIds);
  const assignedSubjectIds = normalizeUniqueIdArray(input.assignedSubjectIds);
  const assignedUnitIds = normalizeUniqueIdArray(input.assignedUnitIds);
  const assignedChapterIds = normalizeUniqueIdArray(input.assignedChapterIds);
  const assignedTopicIds = normalizeUniqueIdArray(input.assignedTopicIds);
  const assignedMaterialIds = normalizeUniqueIdArray(input.assignedMaterialIds);
  const assignedQuestionIds = normalizeUniqueIdArray(input.assignedQuestionIds);
  const assignedTestIds = normalizeUniqueIdArray(input.assignedTestIds);

  return {
    valid: true,
    normalized: {
      name,
      examinationId,
      courseId,
      sessionYear,
      description,
      startDate,
      endDate,
      status: input.status,
      isPublished: input.status === 'published',
      assignedCourseIds,
      assignedSubjectIds,
      assignedUnitIds,
      assignedChapterIds,
      assignedTopicIds,
      assignedMaterialIds,
      assignedQuestionIds,
      assignedTestIds,
    },
  };
}

export function collectCourseContentIds(
  courseId: string,
  collections: AcademicHierarchyCollections
): {
  assignedCourseIds: string[];
  assignedSubjectIds: string[];
  assignedUnitIds: string[];
  assignedChapterIds: string[];
  assignedTopicIds: string[];
  assignedMaterialIds: string[];
  assignedQuestionIds: string[];
  assignedTestIds: string[];
} {
  const subjects = (collections.subjects || []).filter((s) =>
    getCourseIdsForSubject(s).includes(courseId)
  );
  const subjectIds = new Set(subjects.map((s) => s.id));

  const units = (collections.units || []).filter(
    (u) => u.courseId === courseId || subjectIds.has(u.subjectId)
  );
  const unitIds = new Set(units.map((u) => u.id));

  const chapters = (collections.chapters || []).filter(
    (c) => c.courseId === courseId || subjectIds.has(c.subjectId) || unitIds.has(c.unitId)
  );
  const chapterIds = new Set(chapters.map((c) => c.id));

  const subjectById = new Map((collections.subjects || []).map((s) => [s.id, s]));
  const topics = (collections.topics || []).filter(
    (t) =>
      getCourseIdsForTopic(t, subjectById).includes(courseId) ||
      subjectIds.has(t.subjectId) ||
      unitIds.has(t.unitId) ||
      chapterIds.has(t.chapterId)
  );
  const topicIds = new Set(topics.map((t) => t.id));

  const materials = (collections.studyMaterials || []).filter(
    (m) =>
      m.courseId === courseId ||
      (Array.isArray(m.linkedCourseIds) && m.linkedCourseIds.includes(courseId)) ||
      subjectIds.has(m.subjectId) ||
      chapterIds.has(m.chapterId) ||
      topicIds.has(m.topicId)
  );

  const questions = (collections.questions || []).filter(
    (q) =>
      q.courseId === courseId ||
      subjectIds.has(q.subjectId) ||
      chapterIds.has(q.chapterId) ||
      topicIds.has(q.topicId)
  );

  const topicById = new Map((collections.topics || []).map((t) => [t.id, t]));
  const tests = (collections.tests || []).filter(
    (t) =>
      getCourseIdsForTest(t, subjectById, topicById).includes(courseId) ||
      (t.subjectId ? subjectIds.has(t.subjectId) : false) ||
      (t.topicId ? topicIds.has(t.topicId) : false)
  );

  return {
    assignedCourseIds: normalizeUniqueIdArray([courseId]),
    assignedSubjectIds: normalizeUniqueIdArray(subjects.map((s) => s.id)),
    assignedUnitIds: normalizeUniqueIdArray(units.map((u) => u.id)),
    assignedChapterIds: normalizeUniqueIdArray(chapters.map((c) => c.id)),
    assignedTopicIds: normalizeUniqueIdArray(topics.map((t) => t.id)),
    assignedMaterialIds: normalizeUniqueIdArray(materials.map((m) => m.id)),
    assignedQuestionIds: normalizeUniqueIdArray(questions.map((q) => q.id)),
    assignedTestIds: normalizeUniqueIdArray(tests.map((t) => t.id)),
  };
}

export function isVerifiedQuestionRecord(question: Pick<Question, 'questionType' | 'isVerified' | 'verificationStatus' | 'correctOptionIndex' | 'isDeletedQuestion'>): boolean {
  if (question.questionType !== 'pyq') return false;
  if (question.isDeletedQuestion) return false;
  if (
    question.verificationStatus === 'verified_final_key' ||
    question.verificationStatus === 'verified_provisional_key'
  ) {
    return true;
  }
  return Boolean(question.isVerified) && question.correctOptionIndex >= 0;
}

export function resolveBatchLearningResources(
  batch: Pick<
    Batch,
    | 'courseId'
    | 'assignedCourseIds'
    | 'assignedSubjectIds'
    | 'assignedUnitIds'
    | 'assignedChapterIds'
    | 'assignedTopicIds'
    | 'assignedMaterialIds'
    | 'assignedQuestionIds'
    | 'assignedTestIds'
  >,
  collections: AcademicHierarchyCollections
): ResolvedBatchLearningResources {
  const allCourses = collections.courses || [];
  const allSubjects = collections.subjects || [];
  const allUnits = collections.units || [];
  const allChapters = collections.chapters || [];
  const allTopics = collections.topics || [];
  const allMaterials = collections.studyMaterials || [];
  const allQuestions = collections.questions || [];
  const allTests = collections.tests || [];

  const assignedCourseSet = new Set(normalizeUniqueIdArray(batch.assignedCourseIds));
  const assignedSubjectSet = new Set(normalizeUniqueIdArray(batch.assignedSubjectIds));
  const assignedUnitSet = new Set(normalizeUniqueIdArray(batch.assignedUnitIds));
  const assignedChapterSet = new Set(normalizeUniqueIdArray(batch.assignedChapterIds));
  const assignedTopicSet = new Set(normalizeUniqueIdArray(batch.assignedTopicIds));
  const assignedMaterialSet = new Set(normalizeUniqueIdArray(batch.assignedMaterialIds));
  const assignedQuestionSet = new Set(normalizeUniqueIdArray(batch.assignedQuestionIds));
  const assignedTestSet = new Set(normalizeUniqueIdArray(batch.assignedTestIds));

  // Derive structural hierarchy descendants when parent items are explicitly assigned
  const effectiveSubjectSet = new Set(assignedSubjectSet);
  for (const s of allSubjects) {
    if (getCourseIdsForSubject(s).some((cid) => assignedCourseSet.has(cid))) {
      effectiveSubjectSet.add(s.id);
    }
  }

  const effectiveUnitSet = new Set(assignedUnitSet);
  for (const u of allUnits) {
    if (assignedCourseSet.has(u.courseId) || effectiveSubjectSet.has(u.subjectId)) {
      effectiveUnitSet.add(u.id);
    }
  }

  const effectiveChapterSet = new Set(assignedChapterSet);
  for (const c of allChapters) {
    if (
      assignedCourseSet.has(c.courseId) ||
      effectiveSubjectSet.has(c.subjectId) ||
      effectiveUnitSet.has(c.unitId)
    ) {
      effectiveChapterSet.add(c.id);
    }
  }

  const subjectById = new Map(allSubjects.map((s) => [s.id, s]));
  const effectiveTopicSet = new Set(assignedTopicSet);
  for (const t of allTopics) {
    if (
      getCourseIdsForTopic(t, subjectById).some((cid) => assignedCourseSet.has(cid)) ||
      effectiveSubjectSet.has(t.subjectId) ||
      effectiveUnitSet.has(t.unitId) ||
      effectiveChapterSet.has(t.chapterId)
    ) {
      effectiveTopicSet.add(t.id);
    }
  }

  const effectiveMaterialSet = new Set(assignedMaterialSet);
  for (const m of allMaterials) {
    const linkedMatch =
      assignedCourseSet.has(m.courseId) ||
      (Array.isArray(m.linkedCourseIds) && m.linkedCourseIds.some((cid) => assignedCourseSet.has(cid)));
    if (
      linkedMatch ||
      effectiveSubjectSet.has(m.subjectId) ||
      effectiveChapterSet.has(m.chapterId) ||
      effectiveTopicSet.has(m.topicId)
    ) {
      effectiveMaterialSet.add(m.id);
    }
  }

  const effectiveQuestionSet = new Set(assignedQuestionSet);
  for (const q of allQuestions) {
    if (
      (q.courseId && assignedCourseSet.has(q.courseId)) ||
      effectiveSubjectSet.has(q.subjectId) ||
      effectiveChapterSet.has(q.chapterId) ||
      effectiveTopicSet.has(q.topicId)
    ) {
      effectiveQuestionSet.add(q.id);
    }
  }

  const topicById = new Map(allTopics.map((t) => [t.id, t]));
  const effectiveTestSet = new Set(assignedTestSet);
  for (const test of allTests) {
    if (
      getCourseIdsForTest(test, subjectById, topicById).some((cid) => assignedCourseSet.has(cid)) ||
      (test.subjectId && effectiveSubjectSet.has(test.subjectId)) ||
      (test.topicId && effectiveTopicSet.has(test.topicId))
    ) {
      effectiveTestSet.add(test.id);
    }
  }

  // Also ensure referenced ancestor subjects/courses show cleanly in Batch Details summaries
  const courses = allCourses.filter(
    (c) => assignedCourseSet.has(c.id)
  );

  // Include directly assigned subjects plus subjects owning directly assigned topics/units/chapters
  const displaySubjectIds = new Set(effectiveSubjectSet);
  for (const u of allUnits) {
    if (effectiveUnitSet.has(u.id)) displaySubjectIds.add(u.subjectId);
  }
  for (const c of allChapters) {
    if (effectiveChapterSet.has(c.id)) displaySubjectIds.add(c.subjectId);
  }
  for (const t of allTopics) {
    if (effectiveTopicSet.has(t.id)) displaySubjectIds.add(t.subjectId);
  }

  const subjects = allSubjects.filter((s) => displaySubjectIds.has(s.id));
  const units = allUnits.filter((u) => effectiveUnitSet.has(u.id));
  const chapters = allChapters.filter((c) => effectiveChapterSet.has(c.id));
  const topics = allTopics.filter((t) => effectiveTopicSet.has(t.id));
  const studyMaterials = allMaterials.filter((m) => effectiveMaterialSet.has(m.id));
  const questions = allQuestions.filter((q) => effectiveQuestionSet.has(q.id));
  const verifiedPyqs = questions.filter((q) => isVerifiedQuestionRecord(q));
  const mcqs = questions.filter((q) => q.questionType !== 'pyq');
  const tests = allTests.filter((t) => effectiveTestSet.has(t.id));

  return {
    courses,
    subjects,
    units,
    chapters,
    topics,
    studyMaterials,
    mcqs,
    verifiedPyqs,
    tests,
    counts: {
      courses: courses.length,
      subjects: subjects.length,
      units: units.length,
      chapters: chapters.length,
      topics: topics.length,
      studyMaterials: studyMaterials.length,
      mcqs: mcqs.length,
      verifiedPyqs: verifiedPyqs.length,
      tests: tests.length,
    },
  };
}

export function getActiveBatchIdsFromEnrollments(batchEnrollments: BatchEnrollment[]): Set<string> {
  const ids = new Set<string>();
  for (const enrollment of batchEnrollments) {
    if (enrollment.status === 'active' && enrollment.batchId) {
      ids.add(enrollment.batchId);
    }
  }
  return ids;
}

export function getRevokedBatchIdsFromEnrollments(batchEnrollments: BatchEnrollment[]): Set<string> {
  const ids = new Set<string>();
  for (const enrollment of batchEnrollments) {
    if (enrollment.status === 'revoked' && enrollment.batchId) {
      ids.add(enrollment.batchId);
    }
  }
  return ids;
}

export function isBatchPubliclyVisible(batch: Pick<Batch, 'status'>): boolean {
  return batch.status === 'published';
}

export function isBatchStudentAccessible(
  batch: Pick<Batch, 'status'>,
  enrollment?: Pick<BatchEnrollment, 'status'> | null
): boolean {
  if (!enrollment || enrollment.status !== 'active') return false;
  return batch.status === 'published' || batch.status === 'archived';
}

export function buildBatchContentAccessSummary(
  batches: Batch[],
  batchEnrollments: BatchEnrollment[],
  collections: AcademicHierarchyCollections = {}
): BatchContentAccessSummary {
  const activeBatchIds = getActiveBatchIdsFromEnrollments(batchEnrollments);
  const revokedBatchIds = getRevokedBatchIdsFromEnrollments(batchEnrollments);

  const courseIds = new Set<string>();
  const subjectIds = new Set<string>();
  const unitIds = new Set<string>();
  const chapterIds = new Set<string>();
  const topicIds = new Set<string>();
  const materialIds = new Set<string>();
  const questionIds = new Set<string>();
  const testIds = new Set<string>();

  const hasHierarchyCollections = Boolean(
    (collections.subjects && collections.subjects.length > 0) ||
      (collections.units && collections.units.length > 0) ||
      (collections.chapters && collections.chapters.length > 0) ||
      (collections.topics && collections.topics.length > 0) ||
      (collections.studyMaterials && collections.studyMaterials.length > 0) ||
      (collections.questions && collections.questions.length > 0) ||
      (collections.tests && collections.tests.length > 0)
  );

  for (const batch of batches) {
    if (!activeBatchIds.has(batch.id)) continue;
    if (batch.status !== 'published' && batch.status !== 'archived') continue;

    for (const id of normalizeUniqueIdArray(batch.assignedCourseIds)) courseIds.add(id);
    for (const id of normalizeUniqueIdArray(batch.assignedSubjectIds)) subjectIds.add(id);
    for (const id of normalizeUniqueIdArray(batch.assignedUnitIds)) unitIds.add(id);
    for (const id of normalizeUniqueIdArray(batch.assignedChapterIds)) chapterIds.add(id);
    for (const id of normalizeUniqueIdArray(batch.assignedTopicIds)) topicIds.add(id);
    for (const id of normalizeUniqueIdArray(batch.assignedMaterialIds)) materialIds.add(id);
    for (const id of normalizeUniqueIdArray(batch.assignedQuestionIds)) questionIds.add(id);
    for (const id of normalizeUniqueIdArray(batch.assignedTestIds)) testIds.add(id);

    if (hasHierarchyCollections) {
      const resolved = resolveBatchLearningResources(batch, collections);
      for (const c of resolved.courses) courseIds.add(c.id);
      for (const s of resolved.subjects) subjectIds.add(s.id);
      for (const u of resolved.units) unitIds.add(u.id);
      for (const c of resolved.chapters) chapterIds.add(c.id);
      for (const t of resolved.topics) topicIds.add(t.id);
      for (const m of resolved.studyMaterials) materialIds.add(m.id);
      for (const q of resolved.mcqs) questionIds.add(q.id);
      for (const q of resolved.verifiedPyqs) questionIds.add(q.id);
      for (const test of resolved.tests) testIds.add(test.id);
    }
  }

  return {
    activeBatchIds,
    revokedBatchIds,
    courseIds,
    subjectIds,
    unitIds,
    chapterIds,
    topicIds,
    materialIds,
    questionIds,
    testIds,
  };
}

export function getAccessibleCourseIds(
  courseEnrollments: Enrollment[],
  batchAccessSummary: BatchContentAccessSummary
): Set<string> {
  const activeCourseIds = getActiveEnrolledCourseIds(courseEnrollments);
  for (const cid of batchAccessSummary.courseIds) {
    activeCourseIds.add(cid);
  }
  return activeCourseIds;
}

export function hasContentAccess(
  target: {
    courseId?: string | null;
    linkedCourseIds?: string[];
    subjectId?: string | null;
    unitId?: string | null;
    chapterId?: string | null;
    topicId?: string | null;
    materialId?: string | null;
    questionId?: string | null;
    testId?: string | null;
  },
  courseEnrollments: Enrollment[],
  batchAccess: BatchContentAccessSummary,
  collections: {
    subjectById?: Map<string, Pick<Subject, 'courseId' | 'linkedCourseIds'>>;
    topicById?: Map<string, Pick<Topic, 'courseId' | 'linkedCourseIds' | 'subjectId' | 'unitId' | 'chapterId'>>;
  } = {}
): boolean {
  const activeCourseIds = getAccessibleCourseIds(courseEnrollments, batchAccess);

  const candidateCourseIds = new Set<string>();
  if (target.courseId) candidateCourseIds.add(target.courseId);
  if (Array.isArray(target.linkedCourseIds)) {
    for (const cid of target.linkedCourseIds) {
      if (cid) candidateCourseIds.add(cid);
    }
  }
  if (target.subjectId && collections.subjectById) {
    const subj = collections.subjectById.get(target.subjectId);
    if (subj) {
      for (const cid of getCourseIdsForSubject(subj)) candidateCourseIds.add(cid);
    }
  }
  if (target.topicId && collections.topicById) {
    const tpc = collections.topicById.get(target.topicId);
    if (tpc) {
      for (const cid of getCourseIdsForTopic(tpc, collections.subjectById)) {
        candidateCourseIds.add(cid);
      }
      if (batchAccess.subjectIds.has(tpc.subjectId)) return true;
      if (batchAccess.unitIds.has(tpc.unitId)) return true;
      if (batchAccess.chapterIds.has(tpc.chapterId)) return true;
    }
  }

  for (const cid of candidateCourseIds) {
    if (activeCourseIds.has(cid)) return true;
  }

  if (target.subjectId && batchAccess.subjectIds.has(target.subjectId)) return true;
  if (target.unitId && batchAccess.unitIds.has(target.unitId)) return true;
  if (target.chapterId && batchAccess.chapterIds.has(target.chapterId)) return true;
  if (target.topicId && batchAccess.topicIds.has(target.topicId)) return true;
  if (target.materialId && batchAccess.materialIds.has(target.materialId)) return true;
  if (target.questionId && batchAccess.questionIds.has(target.questionId)) return true;
  if (target.testId && batchAccess.testIds.has(target.testId)) return true;

  return false;
}

export function getBatchStatusDisplay(status: BatchStatus): {
  label: string;
  tone: 'emerald' | 'amber' | 'slate' | 'red';
} {
  switch (status) {
    case 'published':
      return { label: 'Published', tone: 'emerald' };
    case 'draft':
      return { label: 'Draft', tone: 'amber' };
    case 'unpublished':
      return { label: 'Unpublished', tone: 'slate' };
    case 'archived':
      return { label: 'Archived', tone: 'slate' };
    default:
      return { label: 'Draft', tone: 'amber' };
  }
}

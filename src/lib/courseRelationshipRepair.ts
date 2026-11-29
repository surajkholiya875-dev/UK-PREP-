import type { BatchWriteOperation } from '../services/firestoreService';
import {
  Chapter,
  Course,
  Examination,
  Question,
  StudyMaterial,
  Subject,
  TestPaper,
  Topic,
  Unit,
} from '../types/academic';
import { compareNaturalText, normalizeTextKey, safeSortOrder } from './syllabusHierarchy';

export interface SubjectCourseAuditItem {
  subject: Subject;
  reason: 'missing_course_id' | 'missing_course_record' | 'exam_mismatch';
  currentCourseId: string;
  currentExaminationId: string;
  recommendedCourse: Course | null;
  topicCount: number;
}

export interface ChildCourseSyncStats {
  units: Unit[];
  chapters: Chapter[];
  topics: Topic[];
  studyMaterials: StudyMaterial[];
  tests: TestPaper[];
  questions: Question[];
}

export interface CourseRelationshipAudit {
  ukpcsCourse: Course | null;
  coursesById: Map<string, Course>;
  examsById: Map<string, Examination>;
  subjectIssues: SubjectCourseAuditItem[];
  childIssues: ChildCourseSyncStats;
  orphanedCourseIdsFound: string[];
  totalIssues: number;
}

function isUkpcsExamination(exam: Examination | undefined): boolean {
  if (!exam) return false;
  if (exam.category === 'UKPSC') return true;
  const hay = normalizeTextKey(`${exam.code} ${exam.title}`);
  return (
    hay.includes('ukpsc') ||
    hay.includes('ukpcs') ||
    hay.includes('upper subordinate') ||
    hay.includes('combined state civil')
  );
}

function scoreUkpcsCourseCandidate(
  course: Course,
  exam: Examination | undefined,
  subjects: Subject[]
): number {
  const titleKey = normalizeTextKey(course.title);
  const slugKey = normalizeTextKey(course.slug);
  const idKey = normalizeTextKey(course.id);
  const combined = `${titleKey} ${slugKey} ${idKey}`;

  let score = 0;
  if (titleKey === 'ukpcs') score += 500;
  else if (titleKey.includes('ukpcs')) score += 300;
  else if (
    combined.includes('ukpsc') ||
    combined.includes('upper subordinate') ||
    combined.includes('combined state civil') ||
    /\bpcs\b/.test(combined)
  ) {
    score += 200;
  }

  if (slugKey === 'ukpcs') score += 150;
  if (isUkpcsExamination(exam)) score += 120;
  if (course.isPublished) score += 50;

  // Prefer the course that already owns valid subjects in the database
  const linkedSubjectCount = subjects.filter((s) => s.courseId === course.id).length;
  score += Math.min(linkedSubjectCount, 50);

  return score;
}

/**
 * Inspects actual loaded Course and Examination records to discover the real
 * existing UKPCS course record and its primary ID without assuming any hardcoded ID.
 */
export function discoverPrimaryUkpcsCourse(
  courses: Course[],
  examinations: Examination[],
  subjects: Subject[] = []
): Course | null {
  if (courses.length === 0) return null;
  const examById = new Map(examinations.map((ex) => [ex.id, ex]));

  const candidates = courses
    .map((course) => ({
      course,
      score: scoreUkpcsCourseCandidate(course, examById.get(course.examinationId), subjects),
    }))
    .filter((entry) => entry.score >= 120)
    .sort(
      (a, b) =>
        b.score - a.score ||
        safeSortOrder(a.course.sortOrder) - safeSortOrder(b.course.sortOrder) ||
        compareNaturalText(a.course.title, b.course.title)
    );

  return candidates[0]?.course ?? null;
}

function recommendCourseForOrphanedSubject(params: {
  subject: Subject;
  courses: Course[];
  examsById: Map<string, Examination>;
  ukpcsCourse: Course | null;
}): Course | null {
  const { subject, courses, examsById, ukpcsCourse } = params;
  const subjExamId = (subject.examinationId ?? '').trim();
  const subjExam = subjExamId ? examsById.get(subjExamId) : undefined;
  const coursesForExam = subjExamId
    ? courses.filter((c) => c.examinationId === subjExamId)
    : [];

  // 1. Exact single course under the subject's examination body
  if (coursesForExam.length === 1) {
    return coursesForExam[0];
  }

  // 2. If multiple courses exist under a UKPSC examination, match UKPCS only when clearly UKPSC/UKPCS
  if (
    ukpcsCourse &&
    coursesForExam.some((c) => c.id === ukpcsCourse.id) &&
    (isUkpcsExamination(subjExam) ||
      normalizeTextKey(subject.courseId).includes('ukpsc') ||
      normalizeTextKey(subject.courseId).includes('ukpcs'))
  ) {
    return ukpcsCourse;
  }

  // 3. If subject's examinationId was missing or didn't match, only recommend UKPCS
  // when the subject's broken courseId explicitly signals UKPSC/UKPCS.
  const brokenKey = normalizeTextKey(subject.courseId);
  if (
    ukpcsCourse &&
    (brokenKey.includes('ukpsc') || brokenKey.includes('ukpcs')) &&
    (!subjExam || isUkpcsExamination(subjExam))
  ) {
    return ukpcsCourse;
  }

  return null;
}

export function buildCourseRelationshipAudit(params: {
  examinations: Examination[];
  courses: Course[];
  subjects: Subject[];
  units: Unit[];
  chapters: Chapter[];
  topics: Topic[];
  studyMaterials: StudyMaterial[];
  questions: Question[];
  tests: TestPaper[];
  subjectTargetOverrides?: Record<string, string>;
}): CourseRelationshipAudit {
  const {
    examinations,
    courses,
    subjects,
    units,
    chapters,
    topics,
    studyMaterials,
    questions,
    tests,
    subjectTargetOverrides = {},
  } = params;

  const coursesById = new Map(courses.map((c) => [c.id, c]));
  const examsById = new Map(examinations.map((e) => [e.id, e]));
  const ukpcsCourse = discoverPrimaryUkpcsCourse(courses, examinations, subjects);

  const orphanedIdSet = new Set<string>();
  const subjectIssues: SubjectCourseAuditItem[] = [];
  const effectiveSubjectCourseId = new Map<string, string>();
  const effectiveSubjectExamId = new Map<string, string>();

  const unitById = new Map(units.map((u) => [u.id, u]));
  const chapterById = new Map(chapters.map((c) => [c.id, c]));

  // Count topics linked to each subject directly or via chapter/unit
  const topicCountBySubject = new Map<string, number>();
  for (const topic of topics) {
    const ch = topic.chapterId ? chapterById.get(topic.chapterId) : undefined;
    const un = topic.unitId
      ? unitById.get(topic.unitId)
      : ch?.unitId
        ? unitById.get(ch.unitId)
        : undefined;
    const sid = topic.subjectId || ch?.subjectId || un?.subjectId || '';
    if (sid) {
      topicCountBySubject.set(sid, (topicCountBySubject.get(sid) ?? 0) + 1);
    }
  }

  for (const subject of subjects) {
    const rawCourseId = (subject.courseId ?? '').trim();
    const matchedCourse = rawCourseId ? coursesById.get(rawCourseId) : undefined;

    if (!rawCourseId || !matchedCourse) {
      if (rawCourseId) orphanedIdSet.add(rawCourseId);
      const recommendedCourse = recommendCourseForOrphanedSubject({
        subject,
        courses,
        examsById,
        ukpcsCourse,
      });
      const overrideId = subjectTargetOverrides[subject.id];
      const chosenCourse =
        (overrideId ? coursesById.get(overrideId) : undefined) ?? recommendedCourse;

      subjectIssues.push({
        subject,
        reason: !rawCourseId ? 'missing_course_id' : 'missing_course_record',
        currentCourseId: rawCourseId,
        currentExaminationId: subject.examinationId ?? '',
        recommendedCourse,
        topicCount: topicCountBySubject.get(subject.id) ?? 0,
      });

      if (chosenCourse) {
        effectiveSubjectCourseId.set(subject.id, chosenCourse.id);
        effectiveSubjectExamId.set(subject.id, chosenCourse.examinationId);
      } else {
        effectiveSubjectCourseId.set(subject.id, rawCourseId);
        effectiveSubjectExamId.set(subject.id, subject.examinationId ?? '');
      }
      continue;
    }

    // Valid course exists, check if examinationId drifted out of sync with parent course
    if (subject.examinationId !== matchedCourse.examinationId) {
      subjectIssues.push({
        subject,
        reason: 'exam_mismatch',
        currentCourseId: rawCourseId,
        currentExaminationId: subject.examinationId ?? '',
        recommendedCourse: matchedCourse,
        topicCount: topicCountBySubject.get(subject.id) ?? 0,
      });
    }

    effectiveSubjectCourseId.set(subject.id, matchedCourse.id);
    effectiveSubjectExamId.set(subject.id, matchedCourse.examinationId);
  }

  // Cascade effective courseId checks down to Units, Chapters, Topics, Study Materials, Tests, Questions
  const unitUpdates: Unit[] = [];
  const effectiveUnitCourseId = new Map<string, string>();
  const effectiveUnitSubjectId = new Map<string, string>();

  for (const unit of units) {
    const rawCourseId = (unit.courseId ?? '').trim();
    if (rawCourseId && !coursesById.has(rawCourseId)) {
      orphanedIdSet.add(rawCourseId);
    }
    const targetCourseId = effectiveSubjectCourseId.get(unit.subjectId) || '';
    effectiveUnitSubjectId.set(unit.id, unit.subjectId);
    if (targetCourseId && coursesById.has(targetCourseId)) {
      effectiveUnitCourseId.set(unit.id, targetCourseId);
      if (unit.courseId !== targetCourseId) {
        unitUpdates.push(unit);
      }
    } else {
      effectiveUnitCourseId.set(unit.id, rawCourseId);
    }
  }

  const chapterUpdates: Chapter[] = [];
  const effectiveChapterCourseId = new Map<string, string>();
  const effectiveChapterSubjectId = new Map<string, string>();

  for (const chapter of chapters) {
    const rawCourseId = (chapter.courseId ?? '').trim();
    if (rawCourseId && !coursesById.has(rawCourseId)) {
      orphanedIdSet.add(rawCourseId);
    }
    const parentUnit = chapter.unitId ? unitById.get(chapter.unitId) : undefined;
    const resolvedSubjectId = chapter.subjectId || parentUnit?.subjectId || '';
    effectiveChapterSubjectId.set(chapter.id, resolvedSubjectId);

    const targetCourseId =
      (chapter.unitId && effectiveUnitCourseId.get(chapter.unitId)) ||
      (resolvedSubjectId && effectiveSubjectCourseId.get(resolvedSubjectId)) ||
      '';

    if (targetCourseId && coursesById.has(targetCourseId)) {
      effectiveChapterCourseId.set(chapter.id, targetCourseId);
      if (chapter.courseId !== targetCourseId) {
        chapterUpdates.push(chapter);
      }
    } else {
      effectiveChapterCourseId.set(chapter.id, rawCourseId);
    }
  }

  const topicUpdates: Topic[] = [];
  const effectiveTopicCourseId = new Map<string, string>();
  const effectiveTopicSubjectId = new Map<string, string>();

  for (const topic of topics) {
    const rawCourseId = (topic.courseId ?? '').trim();
    if (rawCourseId && !coursesById.has(rawCourseId)) {
      orphanedIdSet.add(rawCourseId);
    }
    const ch = topic.chapterId ? chapterById.get(topic.chapterId) : undefined;
    const resolvedSubjectId =
      topic.subjectId ||
      (topic.chapterId && effectiveChapterSubjectId.get(topic.chapterId)) ||
      (topic.unitId && effectiveUnitSubjectId.get(topic.unitId)) ||
      '';
    effectiveTopicSubjectId.set(topic.id, resolvedSubjectId);

    const targetCourseId =
      (topic.chapterId && effectiveChapterCourseId.get(topic.chapterId)) ||
      ((topic.unitId || ch?.unitId) &&
        effectiveUnitCourseId.get(topic.unitId || ch?.unitId || '')) ||
      (resolvedSubjectId && effectiveSubjectCourseId.get(resolvedSubjectId)) ||
      '';

    if (targetCourseId && coursesById.has(targetCourseId)) {
      effectiveTopicCourseId.set(topic.id, targetCourseId);
      if (topic.courseId !== targetCourseId) {
        topicUpdates.push(topic);
      }
    } else {
      effectiveTopicCourseId.set(topic.id, rawCourseId);
    }
  }

  const materialUpdates: StudyMaterial[] = [];
  const topicById = new Map(topics.map((t) => [t.id, t]));
  for (const material of studyMaterials) {
    const rawCourseId = (material.courseId ?? '').trim();
    if (rawCourseId && !coursesById.has(rawCourseId)) {
      orphanedIdSet.add(rawCourseId);
    }
    const parentTopic = material.topicId ? topicById.get(material.topicId) : undefined;
    const resolvedSubjectId =
      material.subjectId ||
      (material.topicId && effectiveTopicSubjectId.get(material.topicId)) ||
      '';
    const targetCourseId =
      (material.topicId && effectiveTopicCourseId.get(material.topicId)) ||
      (parentTopic?.chapterId && effectiveChapterCourseId.get(parentTopic.chapterId)) ||
      (resolvedSubjectId && effectiveSubjectCourseId.get(resolvedSubjectId)) ||
      '';

    if (targetCourseId && coursesById.has(targetCourseId) && material.courseId !== targetCourseId) {
      materialUpdates.push(material);
    }
  }

  const testUpdates: TestPaper[] = [];
  for (const test of tests) {
    const rawCourseId = (test.courseId ?? '').trim();
    const isOrphanedCourse = Boolean(rawCourseId) && !coursesById.has(rawCourseId);
    if (isOrphanedCourse) {
      orphanedIdSet.add(rawCourseId);
    }

    const targetFromTopic = test.topicId ? effectiveTopicCourseId.get(test.topicId) : '';
    const targetFromSubject = test.subjectId ? effectiveSubjectCourseId.get(test.subjectId) : '';
    const coursesForExam = test.examinationId
      ? courses.filter((c) => c.examinationId === test.examinationId)
      : [];
    const targetFromExam =
      coursesForExam.length === 1
        ? coursesForExam[0].id
        : ukpcsCourse &&
            test.examinationId === ukpcsCourse.examinationId &&
            (normalizeTextKey(rawCourseId).includes('ukpsc') ||
              normalizeTextKey(rawCourseId).includes('ukpcs'))
          ? ukpcsCourse.id
          : '';

    const resolvedTarget = targetFromTopic || targetFromSubject || (isOrphanedCourse ? targetFromExam : '');
    if (
      resolvedTarget &&
      coursesById.has(resolvedTarget) &&
      (isOrphanedCourse || ((test.topicId || test.subjectId) && test.courseId !== resolvedTarget))
    ) {
      testUpdates.push(test);
    }
  }

  const questionUpdates: Question[] = [];
  for (const question of questions) {
    const rawExamId = (question.examinationId ?? '').trim();
    const examMissing = !rawExamId || !examsById.has(rawExamId);
    if (!examMissing) continue;

    const subjectId =
      question.subjectId ||
      (question.topicId ? effectiveTopicSubjectId.get(question.topicId) : '') ||
      '';
    const targetExamId = subjectId ? effectiveSubjectExamId.get(subjectId) : '';
    if (targetExamId && examsById.has(targetExamId) && question.examinationId !== targetExamId) {
      questionUpdates.push(question);
    }
  }

  const totalIssues =
    subjectIssues.length +
    unitUpdates.length +
    chapterUpdates.length +
    topicUpdates.length +
    materialUpdates.length +
    testUpdates.length +
    questionUpdates.length;

  return {
    ukpcsCourse,
    coursesById,
    examsById,
    subjectIssues,
    childIssues: {
      units: unitUpdates,
      chapters: chapterUpdates,
      topics: topicUpdates,
      studyMaterials: materialUpdates,
      tests: testUpdates,
      questions: questionUpdates,
    },
    orphanedCourseIdsFound: Array.from(orphanedIdSet).sort(),
    totalIssues,
  };
}

function omitLegacyParentCourseField<T extends Record<string, unknown>>(
  record: T
): Omit<T, 'createdAt' | 'updatedAt'> {
  const copy = { ...record } as Record<string, unknown>;
  delete copy.createdAt;
  delete copy.updatedAt;
  delete copy.parentCourseId;
  return copy as Omit<T, 'createdAt' | 'updatedAt'>;
}

export function buildCourseRelationshipRepairOperations(params: {
  audit: CourseRelationshipAudit;
  subjectTargetOverrides?: Record<string, string>;
  subjects: Subject[];
  units?: Unit[];
  chapters?: Chapter[];
  topics: Topic[];
}): {
  operations: BatchWriteOperation[];
  repairedSubjects: number;
  unresolvedSubjects: SubjectCourseAuditItem[];
} {
  const { audit, subjectTargetOverrides = {}, subjects, units = [], chapters = [], topics } = params;
  const { coursesById, examsById, ukpcsCourse, subjectIssues, childIssues } = audit;

  const resolvedSubjectTargets = new Map<string, Course>();
  for (const subject of subjects) {
    const existing = coursesById.get(subject.courseId);
    if (existing) {
      resolvedSubjectTargets.set(subject.id, existing);
    }
  }

  const operations: BatchWriteOperation[] = [];
  const unresolvedSubjects: SubjectCourseAuditItem[] = [];
  let repairedSubjects = 0;

  for (const issue of subjectIssues) {
    const overrideId = subjectTargetOverrides[issue.subject.id];
    const targetCourse =
      (overrideId ? coursesById.get(overrideId) : undefined) ?? issue.recommendedCourse;

    if (!targetCourse) {
      unresolvedSubjects.push(issue);
      continue;
    }

    resolvedSubjectTargets.set(issue.subject.id, targetCourse);
    const cleaned = omitLegacyParentCourseField(issue.subject as unknown as Record<string, unknown>);
    operations.push({
      collectionName: 'subjects',
      id: issue.subject.id,
      isEdit: true,
      payload: {
        ...cleaned,
        id: issue.subject.id,
        courseId: targetCourse.id,
        examinationId: targetCourse.examinationId,
      },
    });
    repairedSubjects += 1;
  }

  const unitById = new Map(units.map((u) => [u.id, u]));
  const chapterById = new Map(chapters.map((c) => [c.id, c]));
  const topicById = new Map(topics.map((t) => [t.id, t]));

  for (const unit of childIssues.units) {
    const targetCourse = resolvedSubjectTargets.get(unit.subjectId);
    if (!targetCourse) continue;
    const cleaned = omitLegacyParentCourseField(unit as unknown as Record<string, unknown>);
    operations.push({
      collectionName: 'units',
      id: unit.id,
      isEdit: true,
      payload: {
        ...cleaned,
        id: unit.id,
        courseId: targetCourse.id,
      },
    });
  }

  for (const chapter of childIssues.chapters) {
    const parentUnit = chapter.unitId ? unitById.get(chapter.unitId) : undefined;
    const sid = chapter.subjectId || parentUnit?.subjectId || '';
    const targetCourse = resolvedSubjectTargets.get(sid);
    if (!targetCourse) continue;
    const cleaned = omitLegacyParentCourseField(chapter as unknown as Record<string, unknown>);
    operations.push({
      collectionName: 'chapters',
      id: chapter.id,
      isEdit: true,
      payload: {
        ...cleaned,
        id: chapter.id,
        courseId: targetCourse.id,
      },
    });
  }

  for (const topic of childIssues.topics) {
    const ch = topic.chapterId ? chapterById.get(topic.chapterId) : undefined;
    const un = topic.unitId
      ? unitById.get(topic.unitId)
      : ch?.unitId
        ? unitById.get(ch.unitId)
        : undefined;
    const sid = topic.subjectId || ch?.subjectId || un?.subjectId || '';
    const targetCourse = resolvedSubjectTargets.get(sid);
    if (!targetCourse) continue;
    const cleaned = omitLegacyParentCourseField(topic as unknown as Record<string, unknown>);
    operations.push({
      collectionName: 'topics',
      id: topic.id,
      isEdit: true,
      payload: {
        ...cleaned,
        id: topic.id,
        courseId: targetCourse.id,
      },
    });
  }

  for (const material of childIssues.studyMaterials) {
    const parentTopic = material.topicId ? topicById.get(material.topicId) : undefined;
    const ch = parentTopic?.chapterId ? chapterById.get(parentTopic.chapterId) : undefined;
    const un = parentTopic?.unitId
      ? unitById.get(parentTopic.unitId)
      : ch?.unitId
        ? unitById.get(ch.unitId)
        : undefined;
    const sid = material.subjectId || parentTopic?.subjectId || ch?.subjectId || un?.subjectId || '';
    const targetCourse = resolvedSubjectTargets.get(sid);
    if (!targetCourse) continue;
    const cleaned = omitLegacyParentCourseField(material as unknown as Record<string, unknown>);
    operations.push({
      collectionName: 'studyMaterials',
      id: material.id,
      isEdit: true,
      payload: {
        ...cleaned,
        id: material.id,
        courseId: targetCourse.id,
      },
    });
  }

  for (const test of childIssues.tests) {
    const parentTopic = test.topicId ? topicById.get(test.topicId) : undefined;
    const ch = parentTopic?.chapterId ? chapterById.get(parentTopic.chapterId) : undefined;
    const sid = test.subjectId || parentTopic?.subjectId || ch?.subjectId || '';
    const targetCourse =
      (sid ? resolvedSubjectTargets.get(sid) : undefined) ??
      (ukpcsCourse && test.examinationId === ukpcsCourse.examinationId ? ukpcsCourse : undefined);
    if (!targetCourse) continue;
    const cleaned = omitLegacyParentCourseField(test as unknown as Record<string, unknown>);
    operations.push({
      collectionName: 'tests',
      id: test.id,
      isEdit: true,
      payload: {
        ...cleaned,
        id: test.id,
        courseId: targetCourse.id,
        examinationId: test.examinationId && examsById.has(test.examinationId)
          ? test.examinationId
          : targetCourse.examinationId,
      },
    });
  }

  for (const question of childIssues.questions) {
    const parentTopic = question.topicId ? topicById.get(question.topicId) : undefined;
    const ch = parentTopic?.chapterId ? chapterById.get(parentTopic.chapterId) : undefined;
    const sid = question.subjectId || parentTopic?.subjectId || ch?.subjectId || '';
    const targetCourse = sid ? resolvedSubjectTargets.get(sid) : undefined;
    if (!targetCourse) continue;
    const cleaned = omitLegacyParentCourseField(question as unknown as Record<string, unknown>);
    operations.push({
      collectionName: 'questions',
      id: question.id,
      isEdit: true,
      payload: {
        ...cleaned,
        id: question.id,
        examinationId: targetCourse.examinationId,
      },
    });
  }

  return { operations, repairedSubjects, unresolvedSubjects };
}

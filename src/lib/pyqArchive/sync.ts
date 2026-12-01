import { discoverPrimaryUkpcsCourse } from '../courseRelationshipRepair';
import { normalizeTextKey, resolveCanonicalSubjectDefinition } from '../syllabusHierarchy';
import { normalizeQuestionKey } from '../topicContent/types';
import { clampString } from '../../services/firestoreService';
import type { BatchWriteOperation } from '../../services/firestoreService';
import {
  Chapter,
  Course,
  Examination,
  Question,
  Subject,
  Topic,
} from '../../types/academic';
import { CuratedPyqRecord } from './types';

export type PyqSyncMode = 'skip_existing' | 'upsert_existing';

export interface PyqSyncPlanStats {
  totalArchiveRecords: number;
  selectedRecords: number;
  verifiedPublishedSelected: number;
  pendingDraftSelected: number;
  alreadySyncedCount: number;
  duplicatesSkipped: number;
  unmappedCount: number;
  exactTopicMatchedCount: number;
  subjectFallbackMatchedCount: number;
  operationsCount: number;
  createCount: number;
  updateCount: number;
  resolvedCourseId: string;
  resolvedCourseTitle: string;
  resolvedExaminationId: string;
  touchedTopicIds: string[];
  unmappedSamples: Array<{ id: string; examYear: number; questionNumber: string; targetTopicTitles: string[] }>;
}

export interface PyqSyncPlan {
  operations: BatchWriteOperation<Question>[];
  stats: PyqSyncPlanStats;
}

function buildPaperSlotKey(params: {
  examName?: string;
  examYear?: number;
  paperName?: string;
  questionNumber?: string;
}): string {
  if (!params.examName || !params.examYear || !params.paperName || !params.questionNumber) {
    return '';
  }
  return [
    normalizeTextKey(params.examName),
    String(params.examYear),
    normalizeTextKey(params.paperName),
    normalizeTextKey(params.questionNumber),
  ].join('|');
}

export function buildPyqArchiveSyncPlan(params: {
  records: CuratedPyqRecord[];
  adminUid: string;
  examinations: Examination[];
  courses: Course[];
  subjects: Subject[];
  chapters: Chapter[];
  topics: Topic[];
  existingQuestions: Question[];
  mode?: PyqSyncMode;
  includePendingVerification?: boolean;
  filterYears?: number[];
}): PyqSyncPlan {
  const {
    records,
    adminUid,
    examinations,
    courses,
    subjects,
    chapters,
    topics,
    existingQuestions,
    mode = 'skip_existing',
    includePendingVerification = true,
    filterYears,
  } = params;

  const ukpcsCourse = discoverPrimaryUkpcsCourse(courses, examinations, subjects);
  const ukpscExam =
    (ukpcsCourse ? examinations.find((e) => e.id === ukpcsCourse.examinationId) : undefined) ??
    examinations.find(
      (e) =>
        e.category === 'UKPSC' ||
        normalizeTextKey(e.code).includes('ukpsc') ||
        normalizeTextKey(e.title).includes('ukpsc')
    ) ??
    examinations[0];

  const resolvedCourseId = ukpcsCourse?.id ?? '';
  const resolvedCourseTitle = ukpcsCourse?.title ?? 'UKPCS';
  const resolvedExaminationId = ukpscExam?.id ?? ukpcsCourse?.examinationId ?? '';

  const subjectById = new Map(subjects.map((s) => [s.id, s]));
  const chapterById = new Map(chapters.map((c) => [c.id, c]));

  const scoreTopicCandidate = (topic: Topic): number => {
    const subj = subjectById.get(topic.subjectId);
    const belongsToUkpcs =
      (resolvedCourseId && topic.courseId === resolvedCourseId) ||
      (resolvedCourseId && subj?.courseId === resolvedCourseId) ||
      (resolvedCourseId && Boolean(subj?.linkedCourseIds?.includes(resolvedCourseId))) ||
      (resolvedCourseId && Boolean(topic.linkedCourseIds?.includes(resolvedCourseId)));
    let score = 0;
    if (belongsToUkpcs) score += 100;
    if (topic.isPublished) score += 20;
    if (subj?.isPublished) score += 10;
    return score;
  };

  // Index topics by normalized title -> best topic first
  const topicsByNormTitle = new Map<string, Topic[]>();
  for (const topic of topics) {
    const key = normalizeTextKey(topic.title);
    if (!key) continue;
    const list = topicsByNormTitle.get(key) ?? [];
    list.push(topic);
    topicsByNormTitle.set(key, list);
  }
  for (const [key, list] of topicsByNormTitle.entries()) {
    list.sort((a, b) => scoreTopicCandidate(b) - scoreTopicCandidate(a));
    topicsByNormTitle.set(key, list);
  }

  // Index fallback topics by canonical subject slug
  const topicsBySubjectKey = new Map<string, Topic[]>();
  for (const topic of topics) {
    const subj = subjectById.get(topic.subjectId);
    if (!subj) continue;
    const rawKey = normalizeTextKey(subj.title);
    const canon = resolveCanonicalSubjectDefinition(subj.title);
    for (const k of [rawKey, canon?.slug ?? '']) {
      if (!k) continue;
      const list = topicsBySubjectKey.get(k) ?? [];
      list.push(topic);
      topicsBySubjectKey.set(k, list);
    }
  }
  for (const [k, list] of topicsBySubjectKey.entries()) {
    list.sort((a, b) => scoreTopicCandidate(b) - scoreTopicCandidate(a));
    topicsBySubjectKey.set(k, list);
  }

  const existingById = new Map(existingQuestions.map((q) => [q.id, q]));
  const existingStemKeys = new Set(
    existingQuestions.map((q) => normalizeQuestionKey(q.stem)).filter(Boolean)
  );
  const existingPaperKeys = new Set(
    existingQuestions
      .map((q) =>
        buildPaperSlotKey({
          examName: q.examName,
          examYear: q.examYear,
          paperName: q.paperName,
          questionNumber: q.questionNumber,
        })
      )
      .filter(Boolean)
  );

  const selectedRecords = records.filter((rec) => {
    if (filterYears && filterYears.length > 0 && !filterYears.includes(rec.examYear)) {
      return false;
    }
    if (!includePendingVerification && (!rec.isPublished || !rec.isVerified)) {
      return false;
    }
    return true;
  });

  const operations: BatchWriteOperation<Question>[] = [];
  const touchedTopicIds = new Set<string>();
  const unmappedSamples: PyqSyncPlanStats['unmappedSamples'] = [];

  let alreadySyncedCount = 0;
  let duplicatesSkipped = 0;
  let unmappedCount = 0;
  let exactTopicMatchedCount = 0;
  let subjectFallbackMatchedCount = 0;
  let createCount = 0;
  let updateCount = 0;
  let verifiedPublishedSelected = 0;
  let pendingDraftSelected = 0;

  for (const rec of selectedRecords) {
    const isPending =
      rec.verificationStatus === 'paper_only_no_key' ||
      rec.verificationStatus === 'key_only_no_paper' ||
      rec.verificationStatus === 'unverified';
    if (isPending || !rec.isPublished || !rec.isVerified) {
      pendingDraftSelected += 1;
    } else {
      verifiedPublishedSelected += 1;
    }

    // Resolve target topic
    let matchedTopic: Topic | undefined;
    let matchedByExactTitle = false;
    for (const candidateTitle of rec.targetTopicTitles) {
      const candidates = topicsByNormTitle.get(normalizeTextKey(candidateTitle));
      if (candidates && candidates.length > 0) {
        matchedTopic = candidates[0];
        matchedByExactTitle = true;
        break;
      }
    }

    if (!matchedTopic) {
      const rawSubjKey = normalizeTextKey(rec.targetSubjectTitle);
      const canon = resolveCanonicalSubjectDefinition(rec.targetSubjectTitle);
      const fallbackList =
        topicsBySubjectKey.get(rawSubjKey) ??
        (canon ? topicsBySubjectKey.get(canon.slug) : undefined);
      if (fallbackList && fallbackList.length > 0) {
        matchedTopic = fallbackList[0];
      }
    }

    if (!matchedTopic || !matchedTopic.chapterId || !resolvedExaminationId) {
      unmappedCount += 1;
      if (unmappedSamples.length < 10) {
        unmappedSamples.push({
          id: rec.id,
          examYear: rec.examYear,
          questionNumber: rec.questionNumber,
          targetTopicTitles: rec.targetTopicTitles,
        });
      }
      continue;
    }

    if (matchedByExactTitle) exactTopicMatchedCount += 1;
    else subjectFallbackMatchedCount += 1;

    const existingDoc = existingById.get(rec.id);
    if (existingDoc) {
      alreadySyncedCount += 1;
      if (mode === 'skip_existing') {
        duplicatesSkipped += 1;
        continue;
      }
    } else {
      const stemKey = normalizeQuestionKey(rec.stem);
      const paperKey = buildPaperSlotKey({
        examName: rec.examName,
        examYear: rec.examYear,
        paperName: rec.paperName,
        questionNumber: rec.questionNumber,
      });
      if ((stemKey && existingStemKeys.has(stemKey)) || (paperKey && existingPaperKeys.has(paperKey))) {
        duplicatesSkipped += 1;
        continue;
      }
    }

    const chapter = chapterById.get(matchedTopic.chapterId);
    const subjectId = matchedTopic.subjectId || chapter?.subjectId || '';
    const subject = subjectById.get(subjectId);
    const courseId =
      resolvedCourseId || matchedTopic.courseId || chapter?.courseId || subject?.courseId || '';
    const examinationId =
      resolvedExaminationId || subject?.examinationId || ukpscExam?.id || '';

    if (!subjectId || !examinationId) {
      unmappedCount += 1;
      continue;
    }

    // Strict verification invariant enforcement
    const safeVerified = !isPending && rec.isVerified;
    const safePublished = safeVerified && rec.isPublished;
    const safeCorrectOptionIndex =
      rec.isDeletedQuestion || isPending || rec.questionFormat !== 'objective'
        ? -1
        : Math.min(Math.max(0, rec.correctOptionIndex), Math.max(0, rec.options.length - 1));

    const payload: Omit<Question, 'createdAt' | 'updatedAt'> = {
      id: rec.id,
      topicId: matchedTopic.id,
      chapterId: matchedTopic.chapterId,
      subjectId,
      examinationId,
      ...(courseId ? { courseId } : {}),
      questionType: 'pyq',
      questionFormat: rec.questionFormat,
      examCommission: rec.examCommission,
      stage: rec.stage,
      stem: clampString(rec.stem, 5000),
      options: rec.options.map((o) => clampString(o, 1000)).slice(0, 5),
      correctOptionIndex: safeCorrectOptionIndex,
      ...(rec.explanation.trim() ? { explanation: clampString(rec.explanation, 6000) } : {}),
      difficulty: rec.difficulty,
      examName: clampString(rec.examName, 120),
      examYear: rec.examYear,
      paperName: clampString(rec.paperName, 160),
      paperNumber: clampString(rec.paperNumber, 60),
      language: rec.language,
      recruitingAuthority: clampString(rec.recruitingAuthority, 60),
      recruitmentName: clampString(rec.recruitmentName, 180),
      ...(rec.marks !== undefined ? { marks: rec.marks } : {}),
      ...(rec.wordLimit !== undefined ? { wordLimit: rec.wordLimit } : {}),
      questionNumber: clampString(rec.questionNumber, 40),
      ...(rec.modelAnswer?.trim() ? { modelAnswer: clampString(rec.modelAnswer, 6000) } : {}),
      sourceReference: clampString(rec.sourceReference, 500),
      officialPaperUrl: clampString(rec.officialPaperUrl, 1000),
      answerKeySource: clampString(rec.answerKeySource, 300),
      verificationStatus: rec.verificationStatus,
      ...(rec.disputeOrDeletionNote?.trim()
        ? { disputeOrDeletionNote: clampString(rec.disputeOrDeletionNote, 500) }
        : {}),
      ...(rec.isDeletedQuestion !== undefined ? { isDeletedQuestion: rec.isDeletedQuestion } : {}),
      isVerified: safeVerified,
      isPublished: safePublished,
      createdBy: existingDoc?.createdBy || adminUid,
    };

    const isEdit = Boolean(existingDoc);
    if (isEdit) updateCount += 1;
    else createCount += 1;

    touchedTopicIds.add(matchedTopic.id);
    operations.push({
      collectionName: 'questions',
      id: rec.id,
      payload,
      isEdit,
    });
  }

  return {
    operations,
    stats: {
      totalArchiveRecords: records.length,
      selectedRecords: selectedRecords.length,
      verifiedPublishedSelected,
      pendingDraftSelected,
      alreadySyncedCount,
      duplicatesSkipped,
      unmappedCount,
      exactTopicMatchedCount,
      subjectFallbackMatchedCount,
      operationsCount: operations.length,
      createCount,
      updateCount,
      resolvedCourseId,
      resolvedCourseTitle,
      resolvedExaminationId,
      touchedTopicIds: Array.from(touchedTopicIds),
      unmappedSamples,
    },
  };
}

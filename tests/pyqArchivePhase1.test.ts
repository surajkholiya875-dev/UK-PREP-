import test from 'node:test';
import assert from 'node:assert/strict';
import type { Timestamp } from 'firebase/firestore';
import { prepareAdminImportRecord } from '../src/lib/adminImportExport';
import {
  buildPyqArchiveSyncPlan,
  PHASE1_PAPER_SUMMARIES,
  PHASE1_UKPSC_PRELIMS_2024_2025_RECORDS,
} from '../src/lib/pyqArchive';
import { normalizeTextKey } from '../src/lib/syllabusHierarchy';
import {
  ALL_TOPIC_CONTENT_PACKAGES,
  TOPIC_CONTENT_BY_NORMALIZED_TITLE,
} from '../src/lib/topicContent';
import type {
  Chapter,
  Course,
  Examination,
  Question,
  Subject,
  Topic,
} from '../src/types/academic';

const mockTs = null as unknown as Timestamp;

function buildSyntheticHierarchy() {
  const exam: Examination = {
    id: 'exam-ukpsc-pcs',
    title: 'UKPSC Combined State Civil / Upper Subordinate Services',
    code: 'UKPSC',
    category: 'UKPSC',
    isPublished: true,
    sortOrder: 1,
    createdBy: 'admin-test',
    createdAt: mockTs,
    updatedAt: mockTs,
  };

  const course: Course = {
    id: 'ukpcs-course-1',
    examinationId: exam.id,
    title: 'UKPCS',
    slug: 'ukpcs',
    level: 'Integrated',
    language: 'Bilingual',
    isPublished: true,
    sortOrder: 1,
    createdBy: 'admin-test',
    createdAt: mockTs,
    updatedAt: mockTs,
  };

  const subjectsMap = new Map<string, Subject>();
  const chaptersMap = new Map<string, Chapter>();
  const topics: Topic[] = [];

  const subjectByTopicTitle = new Map<string, string>();
  for (const rec of PHASE1_UKPSC_PRELIMS_2024_2025_RECORDS) {
    if (rec.targetTopicTitles[0]) {
      subjectByTopicTitle.set(normalizeTextKey(rec.targetTopicTitles[0]), rec.targetSubjectTitle);
    }
  }

  let idx = 0;
  for (const pkg of ALL_TOPIC_CONTENT_PACKAGES) {
    idx += 1;
    const resolvedSubjectTitle = subjectByTopicTitle.get(normalizeTextKey(pkg.topicTitle)) || 'General Studies';
    const subjSlug = normalizeTextKey(resolvedSubjectTitle).replace(/[^a-z0-9]+/g, '-').slice(0, 48) || 'general';
    const subjId = `subj-${subjSlug}`;
    if (!subjectsMap.has(subjId)) {
      subjectsMap.set(subjId, {
        id: subjId,
        courseId: course.id,
        examinationId: exam.id,
        title: resolvedSubjectTitle,
        scope: resolvedSubjectTitle.toLowerCase().includes('uttarakhand') ? 'uttarakhand' : 'general',
        sortOrder: subjectsMap.size + 1,
        isPublished: true,
        createdBy: 'admin-test',
        createdAt: mockTs,
        updatedAt: mockTs,
      });
    }
    const chapId = `chap-${subjSlug}-1`;
    if (!chaptersMap.has(chapId)) {
      chaptersMap.set(chapId, {
        id: chapId,
        unitId: `unit-${subjSlug}-1`,
        subjectId: subjId,
        courseId: course.id,
        title: `${resolvedSubjectTitle} Chapter 1`,
        sortOrder: 1,
        isPublished: true,
        createdBy: 'admin-test',
        createdAt: mockTs,
        updatedAt: mockTs,
      });
    }
    topics.push({
      id: `topic-${idx}`,
      chapterId: chapId,
      unitId: `unit-${subjSlug}-1`,
      subjectId: subjId,
      courseId: course.id,
      title: pkg.topicTitle,
      sortOrder: idx,
      isPublished: true,
      createdBy: 'admin-test',
      createdAt: mockTs,
      updatedAt: mockTs,
    });
  }

  return {
    examinations: [exam],
    courses: [course],
    subjects: Array.from(subjectsMap.values()),
    chapters: Array.from(chaptersMap.values()),
    topics,
  };
}

test('Phase 1 dataset has exact expected record counts and breakdown across 4 papers', () => {
  assert.equal(PHASE1_PAPER_SUMMARIES.length, 4);
  assert.equal(PHASE1_UKPSC_PRELIMS_2024_2025_RECORDS.length, 468);

  const gs2025 = PHASE1_UKPSC_PRELIMS_2024_2025_RECORDS.filter(
    (r) => r.examYear === 2025 && r.paperNumber === 'Paper I'
  );
  const csat2025 = PHASE1_UKPSC_PRELIMS_2024_2025_RECORDS.filter(
    (r) => r.examYear === 2025 && r.paperNumber === 'Paper II'
  );
  const gs2024 = PHASE1_UKPSC_PRELIMS_2024_2025_RECORDS.filter(
    (r) => r.examYear === 2024 && r.paperNumber === 'Paper I'
  );
  const csat2024 = PHASE1_UKPSC_PRELIMS_2024_2025_RECORDS.filter(
    (r) => r.examYear === 2024 && r.paperNumber === 'Paper II'
  );

  assert.equal(gs2025.length, 150);
  assert.equal(csat2025.length, 92);
  assert.equal(gs2024.length, 150);
  assert.equal(csat2024.length, 76);

  const verifiedPublished = PHASE1_UKPSC_PRELIMS_2024_2025_RECORDS.filter(
    (r) => r.isPublished && r.isVerified
  );
  const pendingDrafts = PHASE1_UKPSC_PRELIMS_2024_2025_RECORDS.filter(
    (r) => r.verificationStatus === 'paper_only_no_key'
  );

  assert.equal(verifiedPublished.length, 392);
  assert.equal(pendingDrafts.length, 76);
});

test('Phase 1 strictly prevents publishing any unverified or paper_only_no_key question', () => {
  const blockedStatuses = new Set(['paper_only_no_key', 'key_only_no_paper', 'unverified']);
  for (const rec of PHASE1_UKPSC_PRELIMS_2024_2025_RECORDS) {
    if (blockedStatuses.has(rec.verificationStatus) || !rec.isVerified) {
      assert.equal(rec.isPublished, false, `${rec.id} must NOT be published`);
      assert.equal(rec.isVerified, false, `${rec.id} must have isVerified=false`);
      assert.equal(rec.correctOptionIndex, -1, `${rec.id} must have correctOptionIndex=-1`);
    } else {
      assert.equal(rec.isPublished, true, `${rec.id} verified record should be published`);
      assert.ok(
        rec.isDeletedQuestion ? rec.correctOptionIndex === -1 : rec.correctOptionIndex >= 0 && rec.correctOptionIndex < rec.options.length,
        `${rec.id} must have valid correctOptionIndex or deleted flag`
      );
    }
  }
});

test('Phase 1 preserves cleaned text, recovered passages, matched pairs, and deleted Q62 metadata', () => {
  const gs2025Q38 = PHASE1_UKPSC_PRELIMS_2024_2025_RECORDS.find(
    (r) => r.examYear === 2025 && r.paperNumber === 'Paper I' && r.questionNumber === 'Q38'
  );
  assert.ok(gs2025Q38);
  assert.ok(gs2025Q38.options.some((o) => o.includes('$300 Million')));
  assert.ok(!gs2025Q38.options.some((o) => o.includes('$$300')));

  const gs2025Q135 = PHASE1_UKPSC_PRELIMS_2024_2025_RECORDS.find(
    (r) => r.examYear === 2025 && r.paperNumber === 'Paper I' && r.questionNumber === 'Q135'
  );
  assert.ok(gs2025Q135);
  assert.ok(gs2025Q135.stem.includes('Margaret Alva'));
  assert.ok(gs2025Q135.stem.includes('1.') && gs2025Q135.stem.includes('4.'));

  const csat2025Q62 = PHASE1_UKPSC_PRELIMS_2024_2025_RECORDS.find(
    (r) => r.examYear === 2025 && r.paperNumber === 'Paper II' && r.questionNumber === 'Q62'
  );
  assert.ok(csat2025Q62);
  assert.equal(csat2025Q62.isDeletedQuestion, true);
  assert.equal(csat2025Q62.correctOptionIndex, -1);
  assert.equal(csat2025Q62.isPublished, true);
  assert.ok(csat2025Q62.disputeOrDeletionNote?.includes('Deleted by UKPSC'));

  for (const qNo of ['Q81', 'Q82', 'Q83', 'Q85']) {
    const q = PHASE1_UKPSC_PRELIMS_2024_2025_RECORDS.find(
      (r) => r.examYear === 2025 && r.paperNumber === 'Paper II' && r.questionNumber === qNo
    );
    assert.ok(q, `Missing 2025 CSAT ${qNo}`);
    assert.equal(q.language, 'Hindi');
    assert.ok(q.stem.includes('गद्यांश'), `${qNo} should include Hindi passage context`);
  }

  for (const qNo of ['Q24', 'Q25', 'Q26']) {
    const q = PHASE1_UKPSC_PRELIMS_2024_2025_RECORDS.find(
      (r) => r.examYear === 2024 && r.paperNumber === 'Paper II' && r.questionNumber === qNo
    );
    assert.ok(q, `Missing 2024 CSAT ${qNo}`);
    assert.ok(q.stem.includes('24 to 26') || q.stem.includes('Directions'), `${qNo} should include directions`);
  }

  const csat2024Q80 = PHASE1_UKPSC_PRELIMS_2024_2025_RECORDS.find(
    (r) => r.examYear === 2024 && r.paperNumber === 'Paper II' && r.questionNumber === 'Q80'
  );
  assert.ok(csat2024Q80);
  assert.ok(csat2024Q80.stem.includes('TR4 : XC64 :: AC3 : EN27 :: FP6 : ?'));

  for (const qNo of ['Q84', 'Q85', 'Q86']) {
    const q = PHASE1_UKPSC_PRELIMS_2024_2025_RECORDS.find(
      (r) => r.examYear === 2024 && r.paperNumber === 'Paper II' && r.questionNumber === qNo
    );
    assert.ok(q, `Missing 2024 CSAT ${qNo}`);
    assert.ok(q.stem.toLowerCase().includes('passage'), `${qNo} should include English passage context`);
  }
});

test('Every Phase 1 primary target topic matches canonical ALL_TOPIC_CONTENT_PACKAGES titles', () => {
  for (const rec of PHASE1_UKPSC_PRELIMS_2024_2025_RECORDS) {
    assert.ok(rec.targetTopicTitles.length > 0, `${rec.id} missing targetTopicTitles`);
    const primary = normalizeTextKey(rec.targetTopicTitles[0]);
    assert.ok(
      TOPIC_CONTENT_BY_NORMALIZED_TITLE.has(primary),
      `${rec.id} primary topic "${rec.targetTopicTitles[0]}" not found in canonical topic packages`
    );
  }
});

test('buildPyqArchiveSyncPlan resolves UKPCS, enforces idempotent dedupe, and passes prepareAdminImportRecord', () => {
  const { examinations, courses, subjects, chapters, topics } = buildSyntheticHierarchy();

  const plan = buildPyqArchiveSyncPlan({
    records: PHASE1_UKPSC_PRELIMS_2024_2025_RECORDS,
    adminUid: 'admin-test',
    examinations,
    courses,
    subjects,
    chapters,
    topics,
    existingQuestions: [],
    mode: 'skip_existing',
    includePendingVerification: true,
  });

  assert.equal(plan.stats.resolvedCourseId, 'ukpcs-course-1');
  assert.equal(plan.stats.resolvedExaminationId, 'exam-ukpsc-pcs');
  assert.equal(plan.stats.unmappedCount, 0);
  assert.equal(plan.stats.exactTopicMatchedCount, 468);
  assert.equal(plan.stats.operationsCount, 468);
  assert.equal(plan.stats.createCount, 468);
  assert.equal(plan.stats.updateCount, 0);
  assert.ok(plan.stats.touchedTopicIds.length >= 60, 'Should span dozens of specific UKPCS topics');

  // Verify every operation passes strict schema normalization in adminImportExport
  const existingIdsByCollection: Record<string, Set<string>> = {
    examinations: new Set(examinations.map((e) => e.id)),
    courses: new Set(courses.map((c) => c.id)),
    subjects: new Set(subjects.map((s) => s.id)),
    chapters: new Set(chapters.map((c) => c.id)),
    topics: new Set(topics.map((t) => t.id)),
    questions: new Set(),
  };

  for (const op of plan.operations) {
    const prepared = prepareAdminImportRecord(
      'questions',
      op.payload as unknown as Record<string, unknown>,
      { existingIdsByCollection, adminUid: 'admin-test' }
    );
    assert.deepEqual(prepared.errors, [], `Validation errors on ${op.id}: ${prepared.errors.join(', ')}`);
  }

  // Simulate re-run with all 468 questions already in Firestore
  const syncedQuestions = plan.operations.map((op) => ({
    ...(op.payload as Question),
    createdAt: mockTs,
    updatedAt: mockTs,
  }));

  const rerunSkip = buildPyqArchiveSyncPlan({
    records: PHASE1_UKPSC_PRELIMS_2024_2025_RECORDS,
    adminUid: 'admin-test',
    examinations,
    courses,
    subjects,
    chapters,
    topics,
    existingQuestions: syncedQuestions,
    mode: 'skip_existing',
    includePendingVerification: true,
  });

  assert.equal(rerunSkip.stats.alreadySyncedCount, 468);
  assert.equal(rerunSkip.stats.duplicatesSkipped, 468);
  assert.equal(rerunSkip.stats.operationsCount, 0);

  const rerunUpsert = buildPyqArchiveSyncPlan({
    records: PHASE1_UKPSC_PRELIMS_2024_2025_RECORDS,
    adminUid: 'admin-test',
    examinations,
    courses,
    subjects,
    chapters,
    topics,
    existingQuestions: syncedQuestions,
    mode: 'upsert_existing',
    includePendingVerification: true,
  });

  assert.equal(rerunUpsert.stats.updateCount, 468);
  assert.equal(rerunUpsert.stats.createCount, 0);

  const verifiedOnlyPlan = buildPyqArchiveSyncPlan({
    records: PHASE1_UKPSC_PRELIMS_2024_2025_RECORDS,
    adminUid: 'admin-test',
    examinations,
    courses,
    subjects,
    chapters,
    topics,
    existingQuestions: [],
    mode: 'skip_existing',
    includePendingVerification: false,
  });

  assert.equal(verifiedOnlyPlan.stats.operationsCount, 392);
});

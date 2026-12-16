import assert from 'node:assert/strict';
import {
  buildBatchContentAccessSummary,
  collectCourseContentIds,
  getAccessibleCourseIds,
  getBatchStatusDisplay,
  hasContentAccess,
  isBatchPubliclyVisible,
  isBatchStudentAccessible,
  normalizeUniqueIdArray,
  resolveBatchLearningResources,
  validateBatchInput,
} from '../src/lib/batchAccess';
import type {
  Batch,
  BatchEnrollment,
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
} from '../src/types/academic';

function runTests() {
  let passed = 0;
  const ts = '2026-01-01T00:00:00Z';

  const exams: Examination[] = [
    {
      id: 'exam-ukpsc',
      title: 'UKPSC Combined State Civil Services',
      code: 'UKPSC',
      category: 'UKPSC',
      isPublished: true,
      sortOrder: 1,
      createdBy: 'admin-1',
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'exam-uksssc',
      title: 'UKSSSC Graduate Level',
      code: 'UKSSSC',
      category: 'UKSSSC',
      isPublished: true,
      sortOrder: 2,
      createdBy: 'admin-1',
      createdAt: ts,
      updatedAt: ts,
    },
  ];

  const courses: Course[] = [
    {
      id: 'ukpcs',
      examinationId: 'exam-ukpsc',
      title: 'UKPSC Upper PCS Integrated',
      slug: 'ukpcs',
      level: 'Integrated',
      language: 'Bilingual',
      isPublished: true,
      sortOrder: 1,
      createdBy: 'admin-1',
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'uksssc-vdo',
      examinationId: 'exam-uksssc',
      title: 'UKSSSC VDO / VPDO',
      slug: 'uksssc-vdo',
      level: 'Foundation',
      language: 'Hindi',
      isPublished: true,
      sortOrder: 2,
      createdBy: 'admin-1',
      createdAt: ts,
      updatedAt: ts,
    },
  ];

  const subjects: Subject[] = [
    {
      id: 'uk-polity',
      courseId: 'ukpcs',
      linkedCourseIds: ['uksssc-vdo'],
      examinationId: 'exam-ukpsc',
      title: 'Polity',
      scope: 'general',
      sortOrder: 1,
      isPublished: true,
      createdBy: 'admin-1',
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'uk-history',
      courseId: 'ukpcs',
      examinationId: 'exam-ukpsc',
      title: 'Uttarakhand History',
      scope: 'uttarakhand',
      sortOrder: 2,
      isPublished: true,
      createdBy: 'admin-1',
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'vdo-hindi',
      courseId: 'uksssc-vdo',
      examinationId: 'exam-uksssc',
      title: 'General Hindi',
      scope: 'general',
      sortOrder: 3,
      isPublished: true,
      createdBy: 'admin-1',
      createdAt: ts,
      updatedAt: ts,
    },
  ];

  const units: Unit[] = [
    {
      id: 'unit-polity-1',
      subjectId: 'uk-polity',
      courseId: 'ukpcs',
      title: 'Constitutional Framework',
      sortOrder: 1,
      isPublished: true,
      createdBy: 'admin-1',
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'unit-hist-1',
      subjectId: 'uk-history',
      courseId: 'ukpcs',
      title: 'Katyuri & Chand Dynasty',
      sortOrder: 2,
      isPublished: true,
      createdBy: 'admin-1',
      createdAt: ts,
      updatedAt: ts,
    },
  ];

  const chapters: Chapter[] = [
    {
      id: 'chap-polity-1',
      unitId: 'unit-polity-1',
      subjectId: 'uk-polity',
      courseId: 'ukpcs',
      title: 'Fundamental Rights',
      sortOrder: 1,
      isPublished: true,
      createdBy: 'admin-1',
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'chap-hist-1',
      unitId: 'unit-hist-1',
      subjectId: 'uk-history',
      courseId: 'ukpcs',
      title: 'Chand Rulers',
      sortOrder: 2,
      isPublished: true,
      createdBy: 'admin-1',
      createdAt: ts,
      updatedAt: ts,
    },
  ];

  const topics: Topic[] = [
    {
      id: 'topic-fr-1',
      chapterId: 'chap-polity-1',
      unitId: 'unit-polity-1',
      subjectId: 'uk-polity',
      courseId: 'ukpcs',
      title: 'Article 14–18 Equality',
      sortOrder: 1,
      isPublished: true,
      createdBy: 'admin-1',
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'topic-hist-1',
      chapterId: 'chap-hist-1',
      unitId: 'unit-hist-1',
      subjectId: 'uk-history',
      courseId: 'ukpcs',
      title: 'Som Chand Administration',
      sortOrder: 2,
      isPublished: true,
      createdBy: 'admin-1',
      createdAt: ts,
      updatedAt: ts,
    },
  ];

  const studyMaterials: StudyMaterial[] = [
    {
      id: 'mat-fr-1',
      topicId: 'topic-fr-1',
      chapterId: 'chap-polity-1',
      subjectId: 'uk-polity',
      courseId: 'ukpcs',
      title: 'Right to Equality Notes',
      materialType: 'notes',
      estimatedMinutes: 20,
      isPublished: true,
      createdBy: 'admin-1',
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'mat-hist-1',
      topicId: 'topic-hist-1',
      chapterId: 'chap-hist-1',
      subjectId: 'uk-history',
      courseId: 'ukpcs',
      title: 'Chand Administration Summary',
      materialType: 'summary',
      estimatedMinutes: 15,
      isPublished: true,
      createdBy: 'admin-1',
      createdAt: ts,
      updatedAt: ts,
    },
  ];

  const questions: Question[] = [
    {
      id: 'q-mcq-1',
      topicId: 'topic-fr-1',
      chapterId: 'chap-polity-1',
      subjectId: 'uk-polity',
      examinationId: 'exam-ukpsc',
      courseId: 'ukpcs',
      questionType: 'mcq',
      stem: 'Which Article abolishes untouchability?',
      options: ['Art 14', 'Art 15', 'Art 17', 'Art 18'],
      correctOptionIndex: 2,
      explanation: 'Article 17 abolishes untouchability.',
      difficulty: 'foundation',
      isVerified: true,
      isPublished: true,
      createdBy: 'admin-1',
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'q-pyq-verified',
      topicId: 'topic-hist-1',
      chapterId: 'chap-hist-1',
      subjectId: 'uk-history',
      examinationId: 'exam-ukpsc',
      courseId: 'ukpcs',
      questionType: 'pyq',
      stem: 'Who founded the Chand dynasty in Kumaon?',
      options: ['Som Chand', 'Baz Bahadur', 'Kalyan Chand', 'Rudra Chand'],
      correctOptionIndex: 0,
      explanation: 'Som Chand established the Chand dynasty.',
      difficulty: 'standard',
      examName: 'UKPSC Prelims',
      examYear: 2024,
      verificationStatus: 'verified_final_key',
      isVerified: true,
      isPublished: true,
      createdBy: 'admin-1',
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'q-pyq-unverified',
      topicId: 'topic-hist-1',
      chapterId: 'chap-hist-1',
      subjectId: 'uk-history',
      examinationId: 'exam-ukpsc',
      courseId: 'ukpcs',
      questionType: 'pyq',
      stem: 'Unverified disputed question',
      options: ['A', 'B', 'C', 'D'],
      correctOptionIndex: -1,
      explanation: '',
      difficulty: 'advanced',
      isVerified: false,
      isPublished: true,
      createdBy: 'admin-1',
      createdAt: ts,
      updatedAt: ts,
    },
  ];

  const tests: TestPaper[] = [
    {
      id: 'test-polity-1',
      examinationId: 'exam-ukpsc',
      courseId: 'ukpcs',
      subjectId: 'uk-polity',
      topicId: 'topic-fr-1',
      title: 'Polity Practice Test 1',
      testType: 'topic',
      durationMinutes: 30,
      totalMarks: 50,
      negativeMarking: 0.25,
      questionCount: 25,
      questionIds: ['q-mcq-1'],
      isPublished: true,
      createdBy: 'admin-1',
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'test-vdo-1',
      examinationId: 'exam-uksssc',
      courseId: 'uksssc-vdo',
      subjectId: 'vdo-hindi',
      title: 'VDO Hindi Test',
      testType: 'sectional',
      durationMinutes: 45,
      totalMarks: 100,
      negativeMarking: 0.25,
      questionCount: 50,
      questionIds: [],
      isPublished: true,
      createdBy: 'admin-1',
      createdAt: ts,
      updatedAt: ts,
    },
  ];

  // 1. Input validation & normalization
  {
    const badExam = validateBatchInput(
      {
        name: 'UKPSC 2026 Batch',
        examinationId: 'missing-exam',
        courseId: 'ukpcs',
        sessionYear: '2026',
        status: 'published',
        assignedCourseIds: [],
        assignedSubjectIds: [],
        assignedUnitIds: [],
        assignedChapterIds: [],
        assignedTopicIds: [],
        assignedMaterialIds: [],
        assignedQuestionIds: [],
        assignedTestIds: [],
      },
      exams,
      courses
    );
    assert.equal(badExam.valid, false);

    const wrongCourseExam = validateBatchInput(
      {
        name: 'Mismatched Batch',
        examinationId: 'exam-ukpsc',
        courseId: 'uksssc-vdo',
        sessionYear: '2026',
        status: 'draft',
        assignedCourseIds: [],
        assignedSubjectIds: [],
        assignedUnitIds: [],
        assignedChapterIds: [],
        assignedTopicIds: [],
        assignedMaterialIds: [],
        assignedQuestionIds: [],
        assignedTestIds: [],
      },
      exams,
      courses
    );
    assert.equal(wrongCourseExam.valid, false);

    const badDateOrder = validateBatchInput(
      {
        name: 'Date Error Batch',
        examinationId: 'exam-ukpsc',
        courseId: 'ukpcs',
        sessionYear: '2026',
        startDate: '2026-08-10',
        endDate: '2026-08-01',
        status: 'published',
        assignedCourseIds: [],
        assignedSubjectIds: [],
        assignedUnitIds: [],
        assignedChapterIds: [],
        assignedTopicIds: [],
        assignedMaterialIds: [],
        assignedQuestionIds: [],
        assignedTestIds: [],
      },
      exams,
      courses
    );
    assert.equal(badDateOrder.valid, false);

    const ok = validateBatchInput(
      {
        name: 'UKPSC 2026 Mains & Prelims Cohort',
        examinationId: 'exam-ukpsc',
        courseId: 'ukpcs',
        sessionYear: '2026-27',
        startDate: '2026-05-01',
        endDate: '2026-12-31',
        status: 'published',
        assignedCourseIds: ['ukpcs', 'ukpcs', 'bad id with spaces'],
        assignedSubjectIds: ['uk-polity'],
        assignedUnitIds: [],
        assignedChapterIds: [],
        assignedTopicIds: [],
        assignedMaterialIds: [],
        assignedQuestionIds: [],
        assignedTestIds: ['test-polity-1'],
      },
      exams,
      courses
    );
    assert.equal(ok.valid, true);
    assert.equal(ok.normalized?.isPublished, true);
    assert.deepEqual(ok.normalized?.assignedCourseIds, ['ukpcs']);
    passed += 1;
  }

  // 2. Auto-select course content collects hierarchy & deduplicates IDs
  {
    const collected = collectCourseContentIds('ukpcs', {
      subjects,
      units,
      chapters,
      topics,
      studyMaterials,
      questions,
      tests,
    });
    assert.deepEqual(collected.assignedCourseIds, ['ukpcs']);
    assert.deepEqual(collected.assignedSubjectIds.sort(), ['uk-history', 'uk-polity']);
    assert.deepEqual(collected.assignedTopicIds.sort(), ['topic-fr-1', 'topic-hist-1']);
    assert.deepEqual(collected.assignedTestIds, ['test-polity-1']);
    assert.deepEqual(normalizeUniqueIdArray(['a', 'a', 'b', '']), ['a', 'b']);
    passed += 1;
  }

  // 3. Hierarchy inheritance & separation of MCQs vs verified PYQs
  {
    const subjectOnlyBatch: Batch = {
      id: 'batch-polity-2026',
      name: 'Polity Focus Batch',
      examinationId: 'exam-ukpsc',
      courseId: 'ukpcs',
      sessionYear: '2026',
      status: 'published',
      isPublished: true,
      assignedCourseIds: [],
      assignedSubjectIds: ['uk-polity'],
      assignedUnitIds: [],
      assignedChapterIds: [],
      assignedTopicIds: [],
      assignedMaterialIds: [],
      assignedQuestionIds: ['q-pyq-verified', 'q-pyq-unverified'],
      assignedTestIds: [],
      createdBy: 'admin-1',
      createdAt: ts,
      updatedAt: ts,
    };

    const resolved = resolveBatchLearningResources(subjectOnlyBatch, {
      courses,
      subjects,
      units,
      chapters,
      topics,
      studyMaterials,
      questions,
      tests,
    });
    assert.equal(resolved.counts.subjects, 1);
    assert.equal(resolved.subjects[0].id, 'uk-polity');
    assert.equal(resolved.topics.some((t) => t.id === 'topic-fr-1'), true);
    assert.equal(resolved.topics.some((t) => t.id === 'topic-hist-1'), false);
    assert.equal(resolved.studyMaterials.some((m) => m.id === 'mat-fr-1'), true);
    assert.equal(resolved.tests.some((t) => t.id === 'test-polity-1'), true);
    assert.equal(resolved.mcqs.some((q) => q.id === 'q-mcq-1'), true);
    // Unverified PYQ is excluded from verifiedPyqs
    assert.deepEqual(
      resolved.verifiedPyqs.map((q) => q.id),
      ['q-pyq-verified']
    );
    passed += 1;
  }

  // 4. Access control: published/archived + active vs draft/unpublished/revoked, while preserving legacy enrollments
  {
    const publishedBatch: Batch = {
      id: 'batch-pub-2026',
      name: 'VDO 2026 Batch',
      examinationId: 'exam-uksssc',
      courseId: 'uksssc-vdo',
      sessionYear: '2026',
      status: 'published',
      isPublished: true,
      assignedCourseIds: ['uksssc-vdo'],
      assignedSubjectIds: [],
      assignedUnitIds: [],
      assignedChapterIds: [],
      assignedTopicIds: [],
      assignedMaterialIds: [],
      assignedQuestionIds: [],
      assignedTestIds: ['test-vdo-1'],
      createdBy: 'admin-1',
      createdAt: ts,
      updatedAt: ts,
    };
    const draftBatch: Batch = {
      ...publishedBatch,
      id: 'batch-draft-2026',
      status: 'draft',
      isPublished: false,
      assignedCourseIds: [],
      assignedSubjectIds: ['uk-history'],
      assignedTestIds: [],
    };
    const archivedBatch: Batch = {
      ...publishedBatch,
      id: 'batch-arch-2025',
      status: 'archived',
      isPublished: false,
      assignedCourseIds: [],
      assignedSubjectIds: ['uk-history'],
      assignedTestIds: [],
    };

    assert.equal(isBatchPubliclyVisible(publishedBatch), true);
    assert.equal(isBatchPubliclyVisible(draftBatch), false);
    assert.equal(isBatchPubliclyVisible(archivedBatch), false);

    const activeVdoEnrollment: BatchEnrollment = {
      id: 'stu1_batch-pub-2026',
      userId: 'stu1',
      batchId: 'batch-pub-2026',
      examinationId: 'exam-uksssc',
      courseId: 'uksssc-vdo',
      status: 'active',
      accessSource: 'student_enroll',
      enrolledAt: '2026-01-01',
      updatedAt: ts,
    };
    const draftEnrollment: BatchEnrollment = {
      ...activeVdoEnrollment,
      id: 'stu1_batch-draft-2026',
      batchId: 'batch-draft-2026',
    };
    const revokedArchivedEnrollment: BatchEnrollment = {
      ...activeVdoEnrollment,
      id: 'stu1_batch-arch-2025',
      batchId: 'batch-arch-2025',
      status: 'revoked',
    };

    assert.equal(isBatchStudentAccessible(publishedBatch, activeVdoEnrollment), true);
    assert.equal(isBatchStudentAccessible(draftBatch, draftEnrollment), false);
    assert.equal(isBatchStudentAccessible(archivedBatch, revokedArchivedEnrollment), false);
    assert.equal(
      isBatchStudentAccessible(archivedBatch, { ...revokedArchivedEnrollment, status: 'active' }),
      true
    );

    const legacyCourseEnrollments: Enrollment[] = [
      {
        id: 'stu1_ukpcs',
        userId: 'stu1',
        courseId: 'ukpcs',
        examinationId: 'exam-ukpsc',
        status: 'active',
        enrolledAt: '2025-10-01',
        updatedAt: ts,
      },
    ];

    const summary = buildBatchContentAccessSummary(
      [publishedBatch, draftBatch, archivedBatch],
      [activeVdoEnrollment, draftEnrollment, revokedArchivedEnrollment],
      { courses, subjects, units, chapters, topics, studyMaterials, questions, tests }
    );

    const accessibleCourses = getAccessibleCourseIds(legacyCourseEnrollments, summary);
    assert.equal(accessibleCourses.has('ukpcs'), true);
    assert.equal(accessibleCourses.has('uksssc-vdo'), true);

    const subjectById = new Map(subjects.map((s) => [s.id, s]));
    const topicById = new Map(topics.map((t) => [t.id, t]));

    // Active batch grants VDO test
    assert.equal(
      hasContentAccess(
        { courseId: 'uksssc-vdo', testId: 'test-vdo-1' },
        [],
        summary,
        { subjectById, topicById }
      ),
      true
    );

    // Draft batch & revoked archived batch must NOT grant uk-history
    assert.equal(
      hasContentAccess(
        { courseId: 'ukpcs', subjectId: 'uk-history', topicId: 'topic-hist-1' },
        [],
        summary,
        { subjectById, topicById }
      ),
      false
    );

    // Existing course enrollment still grants uk-history
    assert.equal(
      hasContentAccess(
        { courseId: 'ukpcs', subjectId: 'uk-history', topicId: 'topic-hist-1' },
        legacyCourseEnrollments,
        summary,
        { subjectById, topicById }
      ),
      true
    );

    assert.equal(getBatchStatusDisplay('archived').label, 'Archived');
    assert.equal(getBatchStatusDisplay('published').tone, 'emerald');
    passed += 1;
  }

  console.log(`batchManagement.test.ts: ${passed} test suites passed`);
}

runTests();

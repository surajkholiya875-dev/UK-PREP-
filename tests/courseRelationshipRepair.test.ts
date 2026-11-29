import assert from 'node:assert/strict';
import type { Timestamp } from 'firebase/firestore';
import {
  buildCourseRelationshipAudit,
  buildCourseRelationshipRepairOperations,
  discoverPrimaryUkpcsCourse,
} from '../src/lib/courseRelationshipRepair';
import { prepareAdminImportRecord } from '../src/lib/adminImportExport';
import type {
  Chapter,
  Course,
  Examination,
  Question,
  StudyMaterial,
  Subject,
  TestPaper,
  Topic,
  Unit,
} from '../src/types/academic';

const mockTimestamp = null as unknown as Timestamp;

function withMeta<T extends object>(record: T): T & { createdAt: Timestamp; updatedAt: Timestamp } {
  return {
    ...record,
    createdAt: mockTimestamp,
    updatedAt: mockTimestamp,
  };
}

function runTests() {
  let passed = 0;

  const examinations: Examination[] = [
    withMeta({
      id: 'exam-ukpsc-pcs',
      title: 'UKPSC Combined State Civil / Upper Subordinate Services',
      code: 'UKPSC-PCS',
      category: 'UKPSC' as const,
      isPublished: true,
      sortOrder: 1,
      createdBy: 'admin-1',
    }),
    withMeta({
      id: 'exam-uksssc-vdo',
      title: 'UKSSSC Graduate Level / VDO',
      code: 'UKSSSC-VDO',
      category: 'UKSSSC' as const,
      isPublished: true,
      sortOrder: 2,
      createdBy: 'admin-1',
    }),
  ];

  const courses: Course[] = [
    withMeta({
      id: 'course-ukpcs-main-99',
      examinationId: 'exam-ukpsc-pcs',
      title: 'UKPCS',
      slug: 'ukpcs',
      level: 'Integrated' as const,
      language: 'Bilingual' as const,
      isPublished: true,
      sortOrder: 1,
      createdBy: 'admin-1',
    }),
    withMeta({
      id: 'course-uksssc-vdo-1',
      examinationId: 'exam-uksssc-vdo',
      title: 'UKSSSC VDO Batch',
      slug: 'uksssc-vdo',
      level: 'Foundation' as const,
      language: 'Bilingual' as const,
      isPublished: true,
      sortOrder: 2,
      createdBy: 'admin-1',
    }),
  ];

  // 1. Discover primary UKPCS course without assuming 'ukpsc-integrated-gs'
  {
    const discovered = discoverPrimaryUkpcsCourse(courses, examinations);
    assert.ok(discovered, 'Should discover UKPCS course');
    assert.equal(discovered.id, 'course-ukpcs-main-99');
    assert.equal(discovered.title, 'UKPCS');
    passed += 1;
  }

  // 2. Audit & repair orphaned uk-polity + child hierarchy while isolating unrelated UKSSSC subjects
  {
    const subjects: Array<Subject & { parentCourseId?: string }> = [
      withMeta({
        id: 'uk-polity',
        courseId: 'ukpsc-integrated-gs',
        parentCourseId: 'ukpsc-integrated-gs',
        examinationId: 'exam-ukpsc-pcs',
        title: 'Polity',
        scope: 'general' as const,
        description: 'Indian Polity & Constitution',
        sortOrder: 3,
        isPublished: true,
        createdBy: 'admin-1',
      }),
      withMeta({
        id: 'uk-history',
        courseId: 'course-ukpcs-main-99',
        examinationId: 'exam-ukpsc-pcs',
        title: 'History',
        scope: 'general' as const,
        sortOrder: 2,
        isPublished: true,
        createdBy: 'admin-1',
      }),
      withMeta({
        id: 'uksssc-reasoning',
        courseId: 'legacy-unknown-course',
        examinationId: 'exam-missing',
        title: 'General Intelligence',
        scope: 'general' as const,
        sortOrder: 1,
        isPublished: true,
        createdBy: 'admin-1',
      }),
    ];

    const units: Unit[] = [
      withMeta({
        id: 'unit-pol-1',
        subjectId: 'uk-polity',
        courseId: 'ukpsc-integrated-gs',
        title: 'Constitutional Framework',
        sortOrder: 1,
        isPublished: true,
        createdBy: 'admin-1',
      }),
    ];

    const chapters: Chapter[] = [
      withMeta({
        id: 'chap-pol-1',
        unitId: 'unit-pol-1',
        subjectId: 'uk-polity',
        courseId: 'ukpsc-integrated-gs',
        title: 'Fundamental Rights',
        sortOrder: 1,
        isPublished: true,
        createdBy: 'admin-1',
      }),
    ];

    const topics: Topic[] = [
      withMeta({
        id: 'top-pol-fr',
        chapterId: 'chap-pol-1',
        unitId: 'unit-pol-1',
        subjectId: 'uk-polity',
        courseId: 'ukpsc-integrated-gs',
        title: 'Right to Equality (Articles 14-18)',
        sortOrder: 1,
        isPublished: true,
        createdBy: 'admin-1',
      }),
    ];

    const studyMaterials: StudyMaterial[] = [
      withMeta({
        id: 'mat-pol-fr-1',
        topicId: 'top-pol-fr',
        chapterId: 'chap-pol-1',
        subjectId: 'uk-polity',
        courseId: 'ukpsc-integrated-gs',
        title: 'Articles 14-18 Detailed Notes',
        materialType: 'notes' as const,
        contentMarkdown: '# Articles 14-18\nDetailed constitutional notes.',
        estimatedMinutes: 25,
        isPublished: true,
        createdBy: 'admin-1',
      }),
    ];

    const tests: TestPaper[] = [
      withMeta({
        id: 'tst-pol-fr-1',
        examinationId: 'exam-ukpsc-pcs',
        courseId: 'ukpsc-integrated-gs',
        subjectId: 'uk-polity',
        topicId: 'top-pol-fr',
        title: 'Practice Assessment: Fundamental Rights',
        testType: 'topic' as const,
        durationMinutes: 15,
        totalMarks: 10,
        negativeMarking: 0.25,
        questionCount: 1,
        questionIds: ['q-pol-1'],
        isPublished: true,
        createdBy: 'admin-1',
      }),
    ];

    const questions: Question[] = [
      withMeta({
        id: 'q-pol-1',
        topicId: 'top-pol-fr',
        chapterId: 'chap-pol-1',
        subjectId: 'uk-polity',
        examinationId: '',
        questionType: 'mcq' as const,
        stem: 'Which Article abolishes untouchability in India?',
        options: ['Article 14', 'Article 15', 'Article 17', 'Article 18'],
        correctOptionIndex: 2,
        difficulty: 'foundation' as const,
        isPublished: true,
        createdBy: 'admin-1',
      }),
    ];

    const audit = buildCourseRelationshipAudit({
      examinations,
      courses,
      subjects,
      units,
      chapters,
      topics,
      studyMaterials,
      questions,
      tests,
    });

    assert.equal(audit.ukpcsCourse?.id, 'course-ukpcs-main-99');
    assert.deepEqual(audit.orphanedCourseIdsFound, ['legacy-unknown-course', 'ukpsc-integrated-gs']);
    assert.equal(audit.subjectIssues.length, 2);

    const polityIssue = audit.subjectIssues.find((i) => i.subject.id === 'uk-polity');
    assert.ok(polityIssue, 'uk-polity should be flagged');
    assert.equal(polityIssue.reason, 'missing_course_record');
    assert.equal(polityIssue.recommendedCourse?.id, 'course-ukpcs-main-99');
    assert.equal(polityIssue.topicCount, 1);

    const unrelatedIssue = audit.subjectIssues.find((i) => i.subject.id === 'uksssc-reasoning');
    assert.ok(unrelatedIssue, 'uksssc-reasoning should be flagged');
    assert.equal(
      unrelatedIssue.recommendedCourse,
      null,
      'Must not blindly assign unrelated subject with missing exam/course to UKPCS'
    );

    const plan = buildCourseRelationshipRepairOperations({
      audit,
      subjects,
      units,
      chapters,
      topics,
    });

    assert.equal(plan.repairedSubjects, 1);
    assert.equal(plan.unresolvedSubjects.length, 1);
    assert.equal(plan.unresolvedSubjects[0].subject.id, 'uksssc-reasoning');
    assert.equal(plan.operations.length, 7, 'Should update subject, unit, chapter, topic, material, test, question');

    const subjectOp = plan.operations.find((op) => op.collectionName === 'subjects' && op.id === 'uk-polity');
    assert.ok(subjectOp);
    assert.equal(subjectOp.isEdit, true);
    assert.equal(subjectOp.payload.courseId, 'course-ukpcs-main-99');
    assert.equal(subjectOp.payload.examinationId, 'exam-ukpsc-pcs');
    assert.equal('parentCourseId' in subjectOp.payload, false, 'Legacy parentCourseId must be stripped');

    const materialOp = plan.operations.find((op) => op.collectionName === 'studyMaterials');
    assert.equal(materialOp?.payload.courseId, 'course-ukpcs-main-99');

    const testOp = plan.operations.find((op) => op.collectionName === 'tests');
    assert.equal(testOp?.payload.courseId, 'course-ukpcs-main-99');

    const questionOp = plan.operations.find((op) => op.collectionName === 'questions');
    assert.equal(questionOp?.payload.examinationId, 'exam-ukpsc-pcs');

    passed += 1;
  }

  // 3. Manual override support for unresolved subject
  {
    const subjects: Subject[] = [
      withMeta({
        id: 'uksssc-reasoning',
        courseId: 'legacy-unknown-course',
        examinationId: 'exam-missing',
        title: 'General Intelligence',
        scope: 'general' as const,
        sortOrder: 1,
        isPublished: true,
        createdBy: 'admin-1',
      }),
    ];
    const overrides = { 'uksssc-reasoning': 'course-uksssc-vdo-1' };
    const audit = buildCourseRelationshipAudit({
      examinations,
      courses,
      subjects,
      units: [],
      chapters: [],
      topics: [],
      studyMaterials: [],
      questions: [],
      tests: [],
      subjectTargetOverrides: overrides,
    });
    const plan = buildCourseRelationshipRepairOperations({
      audit,
      subjectTargetOverrides: overrides,
      subjects,
      units: [],
      chapters: [],
      topics: [],
    });
    assert.equal(plan.repairedSubjects, 1);
    assert.equal(plan.unresolvedSubjects.length, 0);
    assert.equal(plan.operations[0].payload.courseId, 'course-uksssc-vdo-1');
    assert.equal(plan.operations[0].payload.examinationId, 'exam-uksssc-vdo');
    passed += 1;
  }

  // 4. Import normalization accepts legacy parentCourseId and outputs canonical courseId
  {
    const prepared = prepareAdminImportRecord(
      'subjects',
      {
        id: 'uk-polity',
        parentCourseId: 'course-ukpcs-main-99',
        examinationId: 'exam-ukpsc-pcs',
        title: 'Polity',
        scope: 'general',
        isPublished: true,
      },
      {
        adminUid: 'admin-1',
        existingIdsByCollection: {
          courses: new Set(['course-ukpcs-main-99']),
        },
      }
    );
    assert.equal(prepared.errors.length, 0);
    assert.equal(prepared.payload.courseId, 'course-ukpcs-main-99');
    assert.equal('parentCourseId' in prepared.payload, false);
    passed += 1;
  }

  console.log(`All ${passed} course relationship audit & repair checks passed.`);
}

runTests();

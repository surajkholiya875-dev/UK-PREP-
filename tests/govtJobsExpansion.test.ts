import assert from 'node:assert/strict';
import type { Timestamp } from 'firebase/firestore';
import {
  CATALOGUE_CATEGORIES,
  SEED_GOVT_JOB_COURSES,
} from '../src/data/uttarakhandGovtJobsCatalog';
import { prepareAdminImportRecord } from '../src/lib/adminImportExport';
import {
  buildGovtJobsCatalogSyncPlan,
  inferCourseCatalogueMetadata,
  isPrimaryUkpcsCourse,
  parseSyllabusStagesJson,
} from '../src/lib/govtJobsCatalogSync';
import {
  buildCanonicalSubjectGroups,
  isMaterialInCourse,
  isSubjectInCourse,
  isTestInCourse,
  isTopicInCourse,
} from '../src/lib/syllabusHierarchy';
import type {
  Course,
  Examination,
  StudyMaterial,
  Subject,
  TestPaper,
  Topic,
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

  // 1. Catalog sync preserves existing UKPCS ID, title, slug & links shared subjects safely
  {
    const existingUkpcsExam: Examination = withMeta({
      id: 'exam-ukpsc-pcs',
      title: 'UKPSC Combined State Civil / Upper Subordinate Services',
      code: 'UKPSC',
      category: 'UKPSC',
      isPublished: true,
      sortOrder: 1,
      createdBy: 'admin-1',
    });

    const existingUkpcsCourse: Course = withMeta({
      id: 'ukpcs-course-legacy',
      examinationId: 'exam-ukpsc-pcs',
      title: 'UKPCS',
      slug: 'ukpcs',
      summary: 'Original UKPCS course',
      level: 'Integrated',
      language: 'Bilingual',
      isPublished: true,
      sortOrder: 1,
      createdBy: 'admin-1',
    });

    const existingPolity: Subject = withMeta({
      id: 'uk-polity',
      courseId: 'ukpcs-course-legacy',
      examinationId: 'exam-ukpsc-pcs',
      title: 'Polity',
      scope: 'general',
      sortOrder: 5,
      isPublished: true,
      createdBy: 'admin-1',
    });

    const plan = buildGovtJobsCatalogSyncPlan({
      adminUid: 'admin-1',
      examinations: [existingUkpcsExam],
      courses: [existingUkpcsCourse],
      courseSyllabi: [],
      subjects: [existingPolity],
      announcements: [],
    });

    assert.equal(plan.existingUkpcsCourseId, 'ukpcs-course-legacy');
    assert.ok(plan.newCoursesCount >= 40, 'Should create remaining Uttarakhand Govt Job courses');
    assert.ok(plan.newSyllabusVersionsCount >= 7, 'Should create verified syllabus version records');
    assert.ok(plan.newAnnouncementsCount >= 4, 'Should create official portal notices');
    assert.equal(plan.updatedSubjectLinksCount, 1, 'Should update linkedCourseIds on Polity');

    // Existing UKPCS course title & slug MUST NOT be overwritten or duplicated
    const duplicateUkpcsCreates = plan.operations.filter(
      (op) =>
        op.collectionName === 'courses' &&
        !op.isEdit &&
        String(op.payload.slug).toLowerCase() === 'ukpcs'
    );
    assert.equal(duplicateUkpcsCreates.length, 0);

    const ukpcsMetaPatch = plan.operations.find(
      (op) => op.collectionName === 'courses' && op.id === 'ukpcs-course-legacy'
    );
    assert.ok(ukpcsMetaPatch);
    assert.equal(ukpcsMetaPatch.payload.title, 'UKPCS');
    assert.equal(ukpcsMetaPatch.payload.slug, 'ukpcs');

    const polityUpdate = plan.operations.find(
      (op) => op.collectionName === 'subjects' && op.id === 'uk-polity'
    );
    assert.ok(polityUpdate);
    assert.equal(polityUpdate.payload.courseId, 'ukpcs-course-legacy');
    const linked = polityUpdate.payload.linkedCourseIds as string[];
    assert.ok(Array.isArray(linked) && linked.length > 0);
    assert.ok(!linked.includes('ukpcs-course-legacy'));
    passed += 1;
  }

  // 2. All 8 catalogue categories (A-H) exist & metadata inference handles UTET, Police, & pending status honestly
  {
    assert.equal(CATALOGUE_CATEGORIES.length, 8);
    assert.ok(SEED_GOVT_JOB_COURSES.length >= 30);

    const utetCourse = SEED_GOVT_JOB_COURSES.find((c) => c.id === 'utet-paper-1');
    assert.ok(utetCourse);
    const utetMeta = inferCourseCatalogueMetadata(
      withMeta({
        ...utetCourse,
        status: 'active',
        isPublished: true,
        createdBy: 'admin-1',
      })
    );
    assert.equal(utetMeta.catalogueCategory, 'teaching');
    assert.ok(utetMeta.teachingQualificationNote.toLowerCase().includes('eligibility'));

    const policeConstable = SEED_GOVT_JOB_COURSES.find((c) => c.id === 'uk-police-constable');
    assert.ok(policeConstable);
    const policeMeta = inferCourseCatalogueMetadata(
      withMeta({
        ...policeConstable,
        status: 'active',
        isPublished: true,
        createdBy: 'admin-1',
      })
    );
    assert.equal(policeMeta.catalogueCategory, 'police');
    assert.equal(policeMeta.physicalTestRequired, true);
    assert.ok(policeMeta.physicalMedicalStandards.length > 20);

    const nursingCourse = SEED_GOVT_JOB_COURSES.find((c) => c.id === 'uk-medical-nursing-officer');
    assert.ok(nursingCourse);
    assert.equal(nursingCourse.verificationStatus, 'pending_verification');

    const ukpcsSeed = SEED_GOVT_JOB_COURSES.find((c) => c.id === 'ukpcs')!;
    assert.equal(
      isPrimaryUkpcsCourse(
        withMeta({
          ...ukpcsSeed,
          isPublished: true,
          createdBy: 'admin-1',
        })
      ),
      true
    );
    passed += 1;
  }

  // 3. Multi-course subject/topic/material/test links & UKPCS-only subject exclusion
  {
    const sharedPolity: Subject = withMeta({
      id: 'uk-polity',
      courseId: 'ukpcs',
      linkedCourseIds: ['ukpsc-lower-pcs', 'uksssc-vdo'],
      examinationId: 'auth-ukpsc',
      title: 'Polity',
      scope: 'general',
      sortOrder: 5,
      isPublished: true,
      createdBy: 'admin-1',
    });

    const ukpcsExcludedReasoning: Subject = withMeta({
      id: 'ukpcs-reasoning-legacy',
      courseId: 'ukpcs',
      examinationId: 'auth-ukpsc',
      title: 'Logical Reasoning',
      scope: 'general',
      sortOrder: 18,
      isPublished: true,
      createdBy: 'admin-1',
    });

    const ukssscReasoning: Subject = withMeta({
      id: 'uksssc-reasoning',
      courseId: 'uksssc-vdo',
      examinationId: 'auth-uksssc',
      title: 'Logical Reasoning',
      scope: 'general',
      sortOrder: 18,
      isPublished: true,
      createdBy: 'admin-1',
    });

    assert.equal(isSubjectInCourse(sharedPolity, 'ukpcs'), true);
    assert.equal(isSubjectInCourse(sharedPolity, 'uksssc-vdo'), true);
    assert.equal(isSubjectInCourse(sharedPolity, 'ukmssb-nursing-officer'), false);

    // UKPCS keeps Logical Reasoning excluded, while UKSSSC retains it
    const ukpcsGroups = buildCanonicalSubjectGroups([sharedPolity, ukpcsExcludedReasoning], {
      courseId: 'ukpcs',
    });
    assert.equal(ukpcsGroups.length, 1);
    assert.equal(ukpcsGroups[0].title, 'Polity');

    const ukssscGroups = buildCanonicalSubjectGroups([sharedPolity, ukssscReasoning], {
      courseId: 'uksssc-vdo',
    });
    assert.equal(ukssscGroups.length, 2);
    assert.ok(ukssscGroups.some((g) => g.title === 'Logical Reasoning'));

    const linkedTopic: Topic = withMeta({
      id: 't-linked-1',
      courseId: 'ukpcs',
      linkedCourseIds: ['ukpsc-ro-aro'],
      subjectId: 'uk-polity',
      unitId: 'u1',
      chapterId: 'c1',
      title: 'Governor & State Executive',
      sortOrder: 1,
      isPublished: true,
      createdBy: 'admin-1',
    });
    assert.equal(isTopicInCourse(linkedTopic, 'ukpsc-ro-aro'), true);
    assert.equal(isTopicInCourse(linkedTopic, 'uksssc-vdo', new Set(['uk-polity'])), true);

    const linkedMat: StudyMaterial = withMeta({
      id: 'm-linked-1',
      courseId: 'ukpcs',
      linkedCourseIds: ['ukpsc-ro-aro'],
      subjectId: 'uk-polity',
      chapterId: 'c1',
      topicId: 't-linked-1',
      title: 'State Executive Notes',
      materialType: 'notes',
      estimatedMinutes: 15,
      isPublished: true,
      createdBy: 'admin-1',
    });
    assert.equal(isMaterialInCourse(linkedMat, 'ukpsc-ro-aro'), true);

    const linkedTest: TestPaper = withMeta({
      id: 'tst-1',
      examinationId: 'auth-ukpsc',
      courseId: 'ukpsc-lower-pcs',
      linkedCourseIds: ['ukpsc-ro-aro'],
      title: 'Combined Prelims GS Mock',
      testType: 'mock',
      durationMinutes: 120,
      totalMarks: 150,
      negativeMarking: 0.25,
      questionCount: 100,
      questionIds: [],
      isPublished: true,
      createdBy: 'admin-1',
    });
    assert.equal(isTestInCourse(linkedTest, 'ukpsc-lower-pcs'), true);
    assert.equal(isTestInCourse(linkedTest, 'ukpsc-ro-aro'), true);
    assert.equal(isTestInCourse(linkedTest, 'utet-paper-1-2'), false);
    passed += 1;
  }

  // 4. Import/Export validation for courseSyllabi, linkedCourseIds, advertisement announcements & syllabus stages JSON
  {
    const ctx = {
      adminUid: 'admin-1',
      existingIdsByCollection: {
        examinations: new Set(['auth-ukpsc']),
        courses: new Set(['ukpsc-lower-pcs', 'ukpsc-ro-aro']),
        courseSyllabi: new Set<string>(),
        subjects: new Set(['uk-polity']),
        units: new Set<string>(),
        chapters: new Set<string>(),
        topics: new Set<string>(),
        studyMaterials: new Set<string>(),
        questions: new Set<string>(),
        tests: new Set<string>(),
        announcements: new Set<string>(),
        currentAffairs: new Set<string>(),
      },
    };

    const sampleStages = [
      {
        id: 'prelims',
        title: 'Preliminary Exam',
        papers: [
          {
            id: 'p1',
            name: 'General Studies & Aptitude',
            mode: 'Objective',
            marks: 150,
            duration: '2 Hours',
            units: [{ id: 'u1', title: 'Uttarakhand GK', topics: ['History', 'Geography'] }],
          },
        ],
      },
    ];
    const stagesJson = JSON.stringify(sampleStages);
    assert.equal(parseSyllabusStagesJson(stagesJson).length, 1);
    assert.equal(parseSyllabusStagesJson('invalid-json').length, 0);

    const preparedSyllabus = prepareAdminImportRecord(
      'courseSyllabi',
      {
        id: 'syl-lower-2025',
        courseId: 'ukpsc-lower-pcs',
        examinationId: 'auth-ukpsc',
        versionLabel: 'UKPSC Lower PCS 2025 Notification',
        notificationNumber: 'Advt. No. A-1/2025',
        notificationYear: '2025',
        verificationStatus: 'verified',
        stagesJson,
        isActiveVersion: true,
        isArchived: false,
        isPublished: true,
      },
      ctx
    );
    assert.equal(preparedSyllabus.errors.length, 0);
    assert.equal(preparedSyllabus.payload.verificationStatus, 'verified');

    const preparedAd = prepareAdminImportRecord(
      'announcements',
      {
        id: 'advt-lower-2025',
        title: 'UKPSC Lower PCS Recruitment 2025',
        body: 'Official notification released for Naib Tehsildar and Deputy Jailor posts.',
        category: 'advertisement',
        examinationId: 'auth-ukpsc',
        courseId: 'ukpsc-lower-pcs',
        advertisementNumber: 'A-1/DR/2025',
        vacancyCount: '113',
        applicationEndDate: '2025-05-15',
        sourceUrl: 'https://psc.uk.gov.in/',
        isPinned: true,
        isPublished: true,
      },
      ctx
    );
    assert.equal(preparedAd.errors.length, 0);
    assert.equal(preparedAd.payload.category, 'advertisement');
    assert.equal(preparedAd.payload.vacancyCount, '113');
    passed += 1;
  }

  console.log(`All ${passed} Uttarakhand Govt Jobs expansion tests passed.`);
}

runTests();

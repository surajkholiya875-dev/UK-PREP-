import assert from 'node:assert/strict';
import type { Timestamp } from 'firebase/firestore';
import {
  CATALOGUE_CATEGORIES,
  SEED_GOVT_JOB_COURSES,
} from '../src/data/uttarakhandGovtJobsCatalog';
import { UKPSC_PCS_2024_METADATA } from '../src/data/ukpscPcs2024Syllabus';
import { prepareAdminImportRecord } from '../src/lib/adminImportExport';
import {
  buildGovtJobsCatalogSyncPlan,
  inferCourseCatalogueMetadata,
  isPrimaryUkpcsCourse,
  parseSyllabusStagesJson,
  resolveCourseSyllabusStages,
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
  CourseSyllabusVersion,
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

  // 5. Official UKPSC Syllabus cleanup & verified vs pending_verification catalog rules
  {
    assert.equal(UKPSC_PCS_2024_METADATA.pageHeading, 'Official UKPSC Syllabus');
    assert.equal(UKPSC_PCS_2024_METADATA.versionLabel, 'Official UKPSC Syllabus');
    assert.ok(!UKPSC_PCS_2024_METADATA.sourceUrl.includes('746895957.pdf'));
    assert.ok(!JSON.stringify(UKPSC_PCS_2024_METADATA).includes('UKPSC PCS 2024'));

    const ukpcsSeed = SEED_GOVT_JOB_COURSES.find((c) => c.id === 'ukpcs')!;
    assert.ok(!String(ukpcsSeed.syllabusNotificationNo || '').includes('746895957.pdf'));
    assert.ok(!ukpcsSeed.syllabusSourceUrl.includes('746895957.pdf'));
    // UKPCS keeps distinct GS I-VI subjects without collapsing Mains papers
    for (const slug of [
      'general-studies',
      'csat',
      'general-hindi',
      'essay',
      'art-and-culture',
      'history',
      'geography',
      'society-and-social-justice',
      'polity',
      'economy',
      'science-and-technology',
      'environment',
      'security-and-disaster-management',
      'ethics-and-aptitude',
      'uttarakhand-special',
      'uttarakhand-gk',
    ]) {
      assert.ok(ukpcsSeed.commonSubjectSlugs.includes(slug), `UKPCS must map ${slug}`);
    }

    const pendingCourses = SEED_GOVT_JOB_COURSES.filter(
      (c) => c.verificationStatus === 'pending_verification'
    );
    assert.ok(pendingCourses.length > 0);
    for (const pending of pendingCourses) {
      assert.equal(
        pending.commonSubjectSlugs.length,
        0,
        `Pending course ${pending.id} must not publish guessed subjects`
      );
      assert.equal(
        pending.syllabusVersion,
        undefined,
        `Pending course ${pending.id} must not publish unverified stages`
      );
    }

    const verifiedNonUkpcs = SEED_GOVT_JOB_COURSES.filter(
      (c) => c.verificationStatus === 'verified' && !c.isPrimaryUkpcsAlias
    );
    for (const verified of verifiedNonUkpcs) {
      assert.ok(verified.syllabusVersion, `Verified course ${verified.id} needs syllabusVersion`);
      assert.ok(
        (verified.syllabusVersion.stages ?? []).length > 0,
        `Verified course ${verified.id} needs official stages`
      );
      assert.ok(verified.commonSubjectSlugs.length > 0, `Verified course ${verified.id} needs subjects`);
    }
    passed += 1;
  }

  // 6. Existing-subject reuse, missing-subject provisioning, and re-sync metadata reconciliation
  {
    const legacyUkpcs: Course = withMeta({
      id: 'ukpcs-main',
      examinationId: 'auth-ukpsc',
      title: 'UKPCS',
      slug: 'ukpcs',
      level: 'Integrated',
      language: 'Bilingual',
      catalogueCategory: 'ukpsc',
      verificationStatus: 'verified',
      syllabusNotificationNo: 'UKPSC Examination Scheme 2024 (746895957.pdf)',
      syllabusSourceUrl: 'https://psc.uk.gov.in/public/uploads/syllabus/746895957.pdf',
      isPublished: true,
      sortOrder: 1,
      createdBy: 'admin-1',
    });

    const existingEthicsEssay: Subject = withMeta({
      id: 'uk-ethics-essay',
      courseId: 'ukpcs-main',
      examinationId: 'auth-ukpsc',
      title: 'Ethics & Essay',
      scope: 'general',
      sortOrder: 17,
      isPublished: true,
      createdBy: 'admin-1',
    });

    const staleForestGuard: Course = withMeta({
      id: 'uksssc-forest-guard',
      examinationId: 'auth-uksssc',
      title: 'UKSSSC Forest Guard (Van Rakshak) / Scaler',
      slug: 'uksssc-forest-guard',
      level: 'Foundation',
      language: 'Bilingual',
      verificationStatus: 'verified',
      isPublished: true,
      sortOrder: 16,
      createdBy: 'admin-1',
    });

    const staleLowerSv: CourseSyllabusVersion = withMeta({
      id: 'syl-ukpsc-lower-pcs-v1',
      courseId: 'ukpsc-lower-pcs',
      examinationId: 'auth-ukpsc',
      versionLabel: 'UKPSC Lower PCS Official Scheme',
      verificationStatus: 'verified',
      stagesJson: '[]',
      isActiveVersion: true,
      isArchived: false,
      isPublished: true,
      createdBy: 'admin-1',
    });

    const plan = buildGovtJobsCatalogSyncPlan({
      adminUid: 'admin-1',
      examinations: [],
      courses: [legacyUkpcs, staleForestGuard],
      courseSyllabi: [staleLowerSv],
      subjects: [existingEthicsEssay],
      announcements: [],
    });

    const ukpcsCleanOp = plan.operations.find(
      (op) => op.collectionName === 'courses' && op.id === 'ukpcs-main'
    );
    assert.ok(ukpcsCleanOp);
    assert.ok(!String(ukpcsCleanOp.payload.syllabusNotificationNo || '').includes('746895957.pdf'));
    assert.ok(!String(ukpcsCleanOp.payload.syllabusSourceUrl || '').includes('746895957.pdf'));

    const forestGuardCleanOp = plan.operations.find(
      (op) => op.collectionName === 'courses' && op.id === 'uksssc-forest-guard'
    );
    assert.ok(forestGuardCleanOp);
    assert.equal(forestGuardCleanOp.payload.title, 'UKSSSC Forest Guard (Van Rakshak)');

    const lowerSvPatch = plan.operations.find(
      (op) => op.collectionName === 'courseSyllabi' && op.id === 'syl-ukpsc-lower-pcs-v1'
    );
    assert.ok(lowerSvPatch && lowerSvPatch.isEdit);

    // Reuses existing Ethics & Essay rather than creating duplicate Essay/Ethics subjects
    const createdSubjectIds = new Set(
      plan.operations
        .filter((op) => op.collectionName === 'subjects' && !op.isEdit)
        .map((op) => op.id)
    );
    assert.ok(!createdSubjectIds.has('subj-essay'));
    assert.ok(!createdSubjectIds.has('subj-ethics-and-aptitude'));
    assert.ok(createdSubjectIds.has('subj-computer-knowledge'));
    assert.ok(createdSubjectIds.has('subj-child-development-pedagogy'));

    // Pending course IDs must never appear in any subject's courseId or linkedCourseIds
    const pendingIds = new Set(
      SEED_GOVT_JOB_COURSES.filter((c) => c.verificationStatus === 'pending_verification').map(
        (c) => c.id
      )
    );
    for (const op of plan.operations.filter((o) => o.collectionName === 'subjects')) {
      assert.ok(!pendingIds.has(String(op.payload.courseId)));
      const linked = (op.payload.linkedCourseIds as string[] | undefined) ?? [];
      for (const cid of linked) {
        assert.ok(!pendingIds.has(cid), `Pending course ${cid} must not be linked to ${op.id}`);
      }
    }
    passed += 1;
  }

  // 7. Course Detail stage resolution uses active syllabus stages, verified template fallback, and hides pending_verification stages
  {
    const lowerSeed = SEED_GOVT_JOB_COURSES.find((c) => c.id === 'ukpsc-lower-pcs')!;
    const lowerCourse: Course = withMeta({
      id: lowerSeed.id,
      examinationId: lowerSeed.examinationId,
      title: lowerSeed.title,
      slug: lowerSeed.slug,
      level: lowerSeed.level,
      language: lowerSeed.language,
      verificationStatus: 'verified',
      isPublished: true,
      sortOrder: lowerSeed.sortOrder,
      createdBy: 'admin-1',
    });

    const fallbackStages = resolveCourseSyllabusStages(lowerCourse, null, 'verified');
    assert.ok(fallbackStages.length > 0, 'Verified non-UKPCS course falls back to official template stages');

    const customStagesJson = JSON.stringify([
      {
        id: 'custom-stage',
        title: 'Custom Published Stage',
        papers: [
          {
            id: 'custom-p1',
            name: 'Paper I',
            mode: 'Objective',
            marks: 100,
            duration: '2 Hours',
            units: [{ id: 'u1', title: 'Custom Unit', topics: ['Topic A'] }],
          },
        ],
      },
    ]);
    const activeSv: CourseSyllabusVersion = withMeta({
      id: 'syl-lower-custom',
      courseId: lowerCourse.id,
      examinationId: lowerCourse.examinationId,
      versionLabel: 'Custom Official Version',
      verificationStatus: 'verified',
      stagesJson: customStagesJson,
      isActiveVersion: true,
      isArchived: false,
      isPublished: true,
      createdBy: 'admin-1',
    });
    const activeStages = resolveCourseSyllabusStages(lowerCourse, activeSv, 'verified');
    assert.equal(activeStages.length, 1);
    assert.equal(activeStages[0].id, 'custom-stage');

    const pendingCourse: Course = withMeta({
      id: 'uk-medical-nursing-officer',
      examinationId: 'auth-ukmssb',
      title: 'UKMSSB Nursing Officer',
      slug: 'uk-medical-nursing-officer',
      level: 'Graduation' as unknown as Course['level'],
      language: 'Bilingual',
      verificationStatus: 'pending_verification',
      isPublished: true,
      sortOrder: 30,
      createdBy: 'admin-1',
    });
    assert.equal(resolveCourseSyllabusStages(pendingCourse, null, 'pending_verification').length, 0);
    passed += 1;
  }

  console.log(`All ${passed} Uttarakhand Govt Jobs expansion tests passed.`);
}

runTests();

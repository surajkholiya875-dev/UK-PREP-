import { Timestamp } from 'firebase/firestore';
import {
  CATALOGUE_CATEGORIES,
  SEED_AUTHORITIES,
  SEED_GOVT_JOB_COURSES,
  SEED_OFFICIAL_ANNOUNCEMENTS,
  SeedCourseTemplate,
  SyllabusStagePayload,
} from '../data/uttarakhandGovtJobsCatalog';
import { discoverPrimaryUkpcsCourse } from './courseRelationshipRepair';
import { getDefaultCoursePricing, isPrimaryUkpcsCourse } from './coursePricing';
import {
  CANONICAL_SUBJECT_DEFINITIONS,
  normalizeTextKey,
  resolveCanonicalSubjectDefinition,
} from './syllabusHierarchy';
import type { BatchWriteOperation } from '../services/firestoreService';
import type {
  Announcement,
  CatalogueCategory,
  Course,
  CourseStatus,
  CourseSyllabusVersion,
  ExamMode,
  Examination,
  QualificationLevel,
  Subject,
  VerificationStatus,
} from '../types/academic';

const TEMPLATE_BY_SLUG = new Map<string, SeedCourseTemplate>(
  SEED_GOVT_JOB_COURSES.map((item) => [item.slug.toLowerCase(), item])
);
const TEMPLATE_BY_ID = new Map<string, SeedCourseTemplate>(
  SEED_GOVT_JOB_COURSES.map((item) => [item.id.toLowerCase(), item])
);
const CANONICAL_DEF_BY_SLUG = new Map(
  CANONICAL_SUBJECT_DEFINITIONS.map((def) => [def.slug, def])
);

const PRIMARY_SEED_COURSE_BY_SUBJECT_SLUG: Record<string, string> = {
  'computer-knowledge': 'ukpsc-ro-aro',
  'reasoning-mental-ability': 'ukpsc-ro-aro',
  'mathematics-aptitude': 'uk-police-si',
  'child-development-pedagogy': 'utet-paper-1',
  'general-english': 'utet-paper-1',
  essay: 'ukpcs',
  'ethics-and-aptitude': 'ukpcs',
  'security-and-disaster-management': 'ukpcs',
  'society-and-social-justice': 'ukpcs',
  'general-hindi': 'ukpcs',
};

export interface ResolvedCourseMeta {
  catalogueCategory: CatalogueCategory;
  categoryLabel: string;
  authorityName: string;
  department: string;
  qualificationLevel: QualificationLevel;
  examMode: ExamMode;
  physicalTestRequired: boolean;
  typingTestRequired: boolean;
  technicalQualificationRequired: boolean;
  status: CourseStatus;
  verificationStatus: VerificationStatus;
  eligibilityDetails: string;
  ageLimitSummary: string;
  selectionProcessSummary: string;
  examPatternSummary: string;
  physicalMedicalStandards: string;
  teachingQualificationNote: string;
  syllabusNotificationNo: string;
  syllabusYear: string;
  syllabusSourceUrl: string;
}

export { isPrimaryUkpcsCourse };

export function inferCourseCatalogueMetadata(
  course: Course,
  exam?: Examination
): ResolvedCourseMeta {
  const primaryUkpcs = isPrimaryUkpcsCourse(course, exam);
  const template =
    (primaryUkpcs ? TEMPLATE_BY_ID.get('ukpcs') : undefined) ??
    TEMPLATE_BY_ID.get(course.id.toLowerCase()) ??
    TEMPLATE_BY_SLUG.get((course.slug || '').toLowerCase());

  let catalogueCategory: CatalogueCategory =
    course.catalogueCategory ?? template?.catalogueCategory ?? 'other';
  if (!course.catalogueCategory && !template) {
    const text = `${course.title} ${exam?.title ?? ''} ${exam?.category ?? ''}`.toLowerCase();
    if (text.includes('police') || text.includes('constable') || text.includes('sub-inspector')) {
      catalogueCategory = 'police';
    } else if (text.includes('utet') || text.includes('teacher') || text.includes('lecturer') || text.includes('lt grade')) {
      catalogueCategory = 'teaching';
    } else if (text.includes('forest') || text.includes('van rakshak') || text.includes('scaler')) {
      catalogueCategory = 'forest';
    } else if (text.includes('nursing') || text.includes('medical') || text.includes('pharmacist') || text.includes('ukmssb')) {
      catalogueCategory = 'medical';
    } else if (text.includes('judge') || text.includes('court') || text.includes('judicial') || text.includes('stenographer')) {
      catalogueCategory = 'judicial';
    } else if (exam?.category === 'UKPSC' || text.includes('ukpsc') || text.includes('ukpcs')) {
      catalogueCategory = 'ukpsc';
    } else if (exam?.category === 'UKSSSC' || text.includes('uksssc')) {
      catalogueCategory = 'uksssc';
    }
  }

  const catInfo = CATALOGUE_CATEGORIES.find((c) => c.id === catalogueCategory) ?? CATALOGUE_CATEGORIES[7];

  const qualificationLevel: QualificationLevel =
    course.qualificationLevel ??
    template?.qualificationLevel ??
    (course.level === 'Foundation' ? '12th' : 'Graduation');

  const examMode: ExamMode =
    course.examMode ??
    template?.examMode ??
    (course.level === 'Integrated' || course.level === 'Mains' ? 'Both' : 'Objective');

  const status: CourseStatus =
    course.status ?? (course.isPublished ? 'active' : 'draft');

  const verificationStatus: VerificationStatus =
    course.verificationStatus ?? template?.verificationStatus ?? 'pending_verification';

  return {
    catalogueCategory,
    categoryLabel: catInfo.label,
    authorityName:
      course.authorityName ??
      template?.authorityName ??
      exam?.authorityName ??
      exam?.title ??
      'Uttarakhand Recruiting Authority',
    department:
      course.department ??
      template?.department ??
      exam?.department ??
      'Government of Uttarakhand',
    qualificationLevel,
    examMode,
    physicalTestRequired:
      typeof course.physicalTestRequired === 'boolean'
        ? course.physicalTestRequired
        : template?.physicalTestRequired ?? false,
    typingTestRequired:
      typeof course.typingTestRequired === 'boolean'
        ? course.typingTestRequired
        : template?.typingTestRequired ?? false,
    technicalQualificationRequired:
      typeof course.technicalQualificationRequired === 'boolean'
        ? course.technicalQualificationRequired
        : template?.technicalQualificationRequired ?? false,
    status,
    verificationStatus,
    eligibilityDetails:
      course.eligibilityDetails ??
      template?.eligibilityDetails ??
      exam?.eligibilitySummary ??
      'Refer to official recruitment notification for detailed eligibility.',
    ageLimitSummary:
      course.ageLimitSummary ?? template?.ageLimitSummary ?? 'As per official notification.',
    selectionProcessSummary:
      course.selectionProcessSummary ??
      template?.selectionProcessSummary ??
      'Written examination and document verification as notified.',
    examPatternSummary:
      course.examPatternSummary ??
      template?.examPatternSummary ??
      'Syllabus Verification Pending.',
    physicalMedicalStandards:
      course.physicalMedicalStandards ?? template?.physicalMedicalStandards ?? '',
    teachingQualificationNote:
      course.teachingQualificationNote ?? template?.teachingQualificationNote ?? '',
    syllabusNotificationNo:
      course.syllabusNotificationNo ?? template?.syllabusNotificationNo ?? '',
    syllabusYear: course.syllabusYear ?? template?.syllabusYear ?? '',
    syllabusSourceUrl:
      course.syllabusSourceUrl ??
      template?.syllabusSourceUrl ??
      exam?.officialPortalUrl ??
      'https://psc.uk.gov.in/',
  };
}

export function parseSyllabusStagesJson(stagesJson?: string): SyllabusStagePayload[] {
  if (!stagesJson || !stagesJson.trim()) return [];
  try {
    const parsed = JSON.parse(stagesJson) as unknown;
    return Array.isArray(parsed) ? (parsed as SyllabusStagePayload[]) : [];
  } catch {
    return [];
  }
}

export function resolveCourseSyllabusStages(
  course: Course,
  activeSyllabus: CourseSyllabusVersion | null,
  verificationStatus: VerificationStatus
): SyllabusStagePayload[] {
  const fromSyllabus = parseSyllabusStagesJson(activeSyllabus?.stagesJson);
  if (fromSyllabus.length > 0) return fromSyllabus;
  if (verificationStatus !== 'verified') return [];
  const template =
    TEMPLATE_BY_ID.get(course.id.toLowerCase()) ??
    TEMPLATE_BY_SLUG.get((course.slug || '').toLowerCase());
  return template?.syllabusVersion?.stages ?? [];
}

export interface GovtJobsCatalogSyncPreview {
  existingUkpcsCourseId: string | null;
  newAuthoritiesCount: number;
  newCoursesCount: number;
  updatedCoursesMetadataCount: number;
  newSyllabusVersionsCount: number;
  newSubjectsCount: number;
  updatedSubjectLinksCount: number;
  newAnnouncementsCount: number;
  operations: BatchWriteOperation[];
}

function hasOldPdfReference(value?: string): boolean {
  return Boolean(value && value.includes('746895957.pdf'));
}

export function buildGovtJobsCatalogSyncPlan(params: {
  adminUid: string;
  examinations: Examination[];
  courses: Course[];
  courseSyllabi: CourseSyllabusVersion[];
  subjects: Subject[];
  announcements: Announcement[];
}): GovtJobsCatalogSyncPreview {
  const { adminUid, examinations, courses, courseSyllabi, subjects, announcements } = params;
  const operations: BatchWriteOperation[] = [];

  const existingExamById = new Map(examinations.map((e) => [e.id, e]));
  const existingExamByCode = new Map(
    examinations.map((e) => [normalizeTextKey(e.code), e])
  );
  const existingCourseById = new Map(courses.map((c) => [c.id, c]));
  const existingCourseBySlug = new Map(
    courses.map((c) => [normalizeTextKey(c.slug), c])
  );
  const existingSyllabusById = new Map(courseSyllabi.map((s) => [s.id, s]));
  const existingSubjectById = new Map(subjects.map((s) => [s.id, s]));
  const existingAnnouncementById = new Set(announcements.map((a) => a.id));

  const primaryUkpcsCourse = discoverPrimaryUkpcsCourse(courses, examinations);

  let newAuthoritiesCount = 0;
  let newCoursesCount = 0;
  let updatedCoursesMetadataCount = 0;
  let newSyllabusVersionsCount = 0;
  let newSubjectsCount = 0;
  let updatedSubjectLinksCount = 0;
  let newAnnouncementsCount = 0;

  // 1. Ensure recruiting authorities exist (match by ID or code to avoid duplicates)
  const resolvedAuthorityIdBySeedId = new Map<string, string>();
  for (const authTemplate of SEED_AUTHORITIES) {
    const existingById = existingExamById.get(authTemplate.id);
    const existingByCode = existingExamByCode.get(normalizeTextKey(authTemplate.code));
    const matched = existingById ?? existingByCode;

    if (matched) {
      resolvedAuthorityIdBySeedId.set(authTemplate.id, matched.id);
      continue;
    }

    resolvedAuthorityIdBySeedId.set(authTemplate.id, authTemplate.id);
    newAuthoritiesCount += 1;
    operations.push({
      collectionName: 'examinations',
      id: authTemplate.id,
      isEdit: false,
      payload: {
        id: authTemplate.id,
        title: authTemplate.title,
        code: authTemplate.code,
        category: authTemplate.category,
        authorityName: authTemplate.authorityName,
        authorityCode: authTemplate.authorityCode,
        officialPortalUrl: authTemplate.officialPortalUrl,
        authorityType: authTemplate.authorityType,
        department: authTemplate.department,
        description: authTemplate.description,
        eligibilitySummary: authTemplate.eligibilitySummary,
        isPublished: true,
        sortOrder: authTemplate.sortOrder,
        createdBy: adminUid,
      },
    });
  }

  // 2. Ensure courses exist cleanly & never duplicate or overwrite existing UKPCS course title/slug
  const resolvedCourseIdBySeedId = new Map<string, string>();

  for (const courseTemplate of SEED_GOVT_JOB_COURSES) {
    if (courseTemplate.isPrimaryUkpcsAlias && primaryUkpcsCourse) {
      resolvedCourseIdBySeedId.set(courseTemplate.id, primaryUkpcsCourse.id);

      const primaryDefaults = getDefaultCoursePricing(primaryUkpcsCourse);
      const needsPrimaryPatch =
        !primaryUkpcsCourse.catalogueCategory ||
        !primaryUkpcsCourse.verificationStatus ||
        hasOldPdfReference(primaryUkpcsCourse.syllabusNotificationNo) ||
        hasOldPdfReference(primaryUkpcsCourse.syllabusSourceUrl) ||
        !primaryUkpcsCourse.syllabusVerifiedAt ||
        typeof primaryUkpcsCourse.isFree !== 'boolean' ||
        typeof primaryUkpcsCourse.priceInr !== 'number';

      if (needsPrimaryPatch) {
        updatedCoursesMetadataCount += 1;
        const cleanNotifNo = hasOldPdfReference(primaryUkpcsCourse.syllabusNotificationNo)
          ? courseTemplate.syllabusNotificationNo
          : primaryUkpcsCourse.syllabusNotificationNo ?? courseTemplate.syllabusNotificationNo;
        const cleanSourceUrl = hasOldPdfReference(primaryUkpcsCourse.syllabusSourceUrl)
          ? courseTemplate.syllabusSourceUrl
          : primaryUkpcsCourse.syllabusSourceUrl ?? courseTemplate.syllabusSourceUrl;

        operations.push({
          collectionName: 'courses',
          id: primaryUkpcsCourse.id,
          isEdit: true,
          payload: {
            id: primaryUkpcsCourse.id,
            examinationId: primaryUkpcsCourse.examinationId,
            title: primaryUkpcsCourse.title,
            slug: primaryUkpcsCourse.slug,
            ...(primaryUkpcsCourse.summary ? { summary: primaryUkpcsCourse.summary } : {}),
            level: primaryUkpcsCourse.level,
            language: primaryUkpcsCourse.language,
            catalogueCategory: primaryUkpcsCourse.catalogueCategory ?? 'ukpsc',
            authorityName: primaryUkpcsCourse.authorityName ?? 'UKPSC',
            department: primaryUkpcsCourse.department ?? courseTemplate.department,
            qualificationLevel: primaryUkpcsCourse.qualificationLevel ?? 'Graduation',
            examMode: primaryUkpcsCourse.examMode ?? 'Both',
            physicalTestRequired: primaryUkpcsCourse.physicalTestRequired ?? false,
            typingTestRequired: primaryUkpcsCourse.typingTestRequired ?? false,
            technicalQualificationRequired:
              primaryUkpcsCourse.technicalQualificationRequired ?? false,
            status: primaryUkpcsCourse.status ?? 'active',
            verificationStatus: primaryUkpcsCourse.verificationStatus ?? 'verified',
            eligibilityDetails:
              primaryUkpcsCourse.eligibilityDetails ?? courseTemplate.eligibilityDetails,
            ageLimitSummary:
              primaryUkpcsCourse.ageLimitSummary ?? courseTemplate.ageLimitSummary,
            selectionProcessSummary:
              primaryUkpcsCourse.selectionProcessSummary ??
              courseTemplate.selectionProcessSummary,
            examPatternSummary:
              primaryUkpcsCourse.examPatternSummary ?? courseTemplate.examPatternSummary,
            ...(cleanNotifNo ? { syllabusNotificationNo: cleanNotifNo } : {}),
            syllabusYear: primaryUkpcsCourse.syllabusYear ?? courseTemplate.syllabusYear,
            syllabusSourceUrl: cleanSourceUrl,
            ...(primaryUkpcsCourse.syllabusVerifiedAt || courseTemplate.syllabusVerifiedAt
              ? {
                  syllabusVerifiedAt:
                    primaryUkpcsCourse.syllabusVerifiedAt ?? courseTemplate.syllabusVerifiedAt,
                }
              : {}),
            isFree:
              typeof primaryUkpcsCourse.isFree === 'boolean'
                ? primaryUkpcsCourse.isFree
                : primaryDefaults.isFree,
            priceInr:
              typeof primaryUkpcsCourse.priceInr === 'number'
                ? primaryUkpcsCourse.priceInr
                : primaryDefaults.priceInr,
            ...(typeof primaryUkpcsCourse.discountedPriceInr === 'number'
              ? { discountedPriceInr: primaryUkpcsCourse.discountedPriceInr }
              : {}),
            currency: primaryUkpcsCourse.currency ?? 'INR',
            isPublished: primaryUkpcsCourse.isPublished,
            sortOrder: primaryUkpcsCourse.sortOrder,
            createdBy: primaryUkpcsCourse.createdBy || adminUid,
          },
        });
      }
      continue;
    }

    const existing =
      existingCourseById.get(courseTemplate.id) ??
      existingCourseBySlug.get(normalizeTextKey(courseTemplate.slug));

    if (existing) {
      resolvedCourseIdBySeedId.set(courseTemplate.id, existing.id);

      const expectedTitle =
        existing.id === 'uksssc-forest-guard' &&
        existing.title === 'UKSSSC Forest Guard (Van Rakshak) / Scaler'
          ? courseTemplate.title
          : existing.title;
      const expectedSummary =
        existing.id === 'uksssc-forest-guard' &&
        (existing.summary || '').includes('Scaler')
          ? courseTemplate.summary
          : existing.summary ?? courseTemplate.summary;

      const templatePricing = getDefaultCoursePricing({
        id: existing.id,
        slug: existing.slug,
        title: expectedTitle,
        catalogueCategory: existing.catalogueCategory ?? courseTemplate.catalogueCategory,
      });

      const needsExistingMetaSync =
        existing.verificationStatus !== courseTemplate.verificationStatus ||
        expectedTitle !== existing.title ||
        expectedSummary !== existing.summary ||
        (existing.examPatternSummary || '') !== courseTemplate.examPatternSummary ||
        (existing.selectionProcessSummary || '') !== courseTemplate.selectionProcessSummary ||
        (existing.physicalMedicalStandards || '') !==
          (courseTemplate.physicalMedicalStandards || '') ||
        (existing.syllabusNotificationNo || '') !==
          (courseTemplate.syllabusNotificationNo || '') ||
        (existing.syllabusSourceUrl || '') !== courseTemplate.syllabusSourceUrl ||
        (existing.syllabusVerifiedAt || '') !== (courseTemplate.syllabusVerifiedAt || '') ||
        (existing.activeSyllabusVersionId || '') !==
          (courseTemplate.syllabusVersion?.id || '') ||
        typeof existing.isFree !== 'boolean' ||
        typeof existing.priceInr !== 'number';

      if (needsExistingMetaSync) {
        updatedCoursesMetadataCount += 1;
        operations.push({
          collectionName: 'courses',
          id: existing.id,
          isEdit: true,
          payload: {
            id: existing.id,
            examinationId: existing.examinationId,
            title: expectedTitle,
            slug: existing.slug,
            ...(expectedSummary ? { summary: expectedSummary } : {}),
            level: existing.level,
            language: existing.language,
            catalogueCategory: existing.catalogueCategory ?? courseTemplate.catalogueCategory,
            authorityName: existing.authorityName ?? courseTemplate.authorityName,
            department: existing.department ?? courseTemplate.department,
            qualificationLevel:
              existing.qualificationLevel ?? courseTemplate.qualificationLevel,
            examMode: existing.examMode ?? courseTemplate.examMode,
            physicalTestRequired:
              typeof existing.physicalTestRequired === 'boolean'
                ? existing.physicalTestRequired
                : courseTemplate.physicalTestRequired,
            typingTestRequired:
              typeof existing.typingTestRequired === 'boolean'
                ? existing.typingTestRequired
                : courseTemplate.typingTestRequired,
            technicalQualificationRequired:
              typeof existing.technicalQualificationRequired === 'boolean'
                ? existing.technicalQualificationRequired
                : courseTemplate.technicalQualificationRequired,
            status: existing.status ?? (existing.isPublished ? 'active' : 'draft'),
            verificationStatus: courseTemplate.verificationStatus,
            eligibilityDetails: courseTemplate.eligibilityDetails,
            ageLimitSummary: courseTemplate.ageLimitSummary,
            selectionProcessSummary: courseTemplate.selectionProcessSummary,
            examPatternSummary: courseTemplate.examPatternSummary,
            ...(courseTemplate.physicalMedicalStandards
              ? { physicalMedicalStandards: courseTemplate.physicalMedicalStandards }
              : existing.physicalMedicalStandards
                ? { physicalMedicalStandards: existing.physicalMedicalStandards }
                : {}),
            ...(courseTemplate.teachingQualificationNote
              ? { teachingQualificationNote: courseTemplate.teachingQualificationNote }
              : existing.teachingQualificationNote
                ? { teachingQualificationNote: existing.teachingQualificationNote }
                : {}),
            ...(courseTemplate.syllabusNotificationNo
              ? { syllabusNotificationNo: courseTemplate.syllabusNotificationNo }
              : {}),
            ...(courseTemplate.syllabusYear
              ? { syllabusYear: courseTemplate.syllabusYear }
              : existing.syllabusYear
                ? { syllabusYear: existing.syllabusYear }
                : {}),
            syllabusSourceUrl: courseTemplate.syllabusSourceUrl,
            ...(courseTemplate.syllabusVerifiedAt
              ? { syllabusVerifiedAt: courseTemplate.syllabusVerifiedAt }
              : {}),
            ...(courseTemplate.syllabusVersion
              ? { activeSyllabusVersionId: courseTemplate.syllabusVersion.id }
              : {}),
            isFree:
              typeof existing.isFree === 'boolean' ? existing.isFree : templatePricing.isFree,
            priceInr:
              typeof existing.priceInr === 'number'
                ? existing.priceInr
                : templatePricing.priceInr,
            ...(typeof existing.discountedPriceInr === 'number'
              ? { discountedPriceInr: existing.discountedPriceInr }
              : {}),
            currency: existing.currency ?? 'INR',
            isPublished: existing.isPublished,
            sortOrder: existing.sortOrder,
            createdBy: existing.createdBy || adminUid,
          },
        });
      }
      continue;
    }

    const targetExamId =
      resolvedAuthorityIdBySeedId.get(courseTemplate.examinationId) ??
      courseTemplate.examinationId;

    resolvedCourseIdBySeedId.set(courseTemplate.id, courseTemplate.id);
    newCoursesCount += 1;
    const newPricing = getDefaultCoursePricing({
      id: courseTemplate.id,
      slug: courseTemplate.slug,
      title: courseTemplate.title,
      catalogueCategory: courseTemplate.catalogueCategory,
    });

    operations.push({
      collectionName: 'courses',
      id: courseTemplate.id,
      isEdit: false,
      payload: {
        id: courseTemplate.id,
        examinationId: targetExamId,
        title: courseTemplate.title,
        slug: courseTemplate.slug,
        summary: courseTemplate.summary,
        level: courseTemplate.level,
        language: courseTemplate.language,
        catalogueCategory: courseTemplate.catalogueCategory,
        authorityName: courseTemplate.authorityName,
        department: courseTemplate.department,
        qualificationLevel: courseTemplate.qualificationLevel,
        examMode: courseTemplate.examMode,
        physicalTestRequired: courseTemplate.physicalTestRequired,
        typingTestRequired: courseTemplate.typingTestRequired,
        technicalQualificationRequired: courseTemplate.technicalQualificationRequired,
        status: 'active',
        verificationStatus: courseTemplate.verificationStatus,
        eligibilityDetails: courseTemplate.eligibilityDetails,
        ageLimitSummary: courseTemplate.ageLimitSummary,
        selectionProcessSummary: courseTemplate.selectionProcessSummary,
        examPatternSummary: courseTemplate.examPatternSummary,
        ...(courseTemplate.physicalMedicalStandards
          ? { physicalMedicalStandards: courseTemplate.physicalMedicalStandards }
          : {}),
        ...(courseTemplate.teachingQualificationNote
          ? { teachingQualificationNote: courseTemplate.teachingQualificationNote }
          : {}),
        ...(courseTemplate.syllabusNotificationNo
          ? { syllabusNotificationNo: courseTemplate.syllabusNotificationNo }
          : {}),
        ...(courseTemplate.syllabusYear ? { syllabusYear: courseTemplate.syllabusYear } : {}),
        syllabusSourceUrl: courseTemplate.syllabusSourceUrl,
        ...(courseTemplate.syllabusVerifiedAt
          ? { syllabusVerifiedAt: courseTemplate.syllabusVerifiedAt }
          : {}),
        ...(courseTemplate.syllabusVersion
          ? { activeSyllabusVersionId: courseTemplate.syllabusVersion.id }
          : {}),
        isFree: newPricing.isFree,
        priceInr: newPricing.priceInr,
        currency: 'INR',
        isPublished: true,
        sortOrder: courseTemplate.sortOrder,
        createdBy: adminUid,
      },
    });
  }

  // 3. Create or reconcile verified CourseSyllabusVersion baseline records
  for (const courseTemplate of SEED_GOVT_JOB_COURSES) {
    if (!courseTemplate.syllabusVersion) continue;
    const sv = courseTemplate.syllabusVersion;
    const targetCourseId =
      resolvedCourseIdBySeedId.get(courseTemplate.id) ?? courseTemplate.id;
    const targetExamId =
      resolvedAuthorityIdBySeedId.get(courseTemplate.examinationId) ??
      courseTemplate.examinationId;
    const nextStagesJson = sv.stages ? JSON.stringify(sv.stages) : undefined;
    const existingSv = existingSyllabusById.get(sv.id);

    if (existingSv) {
      if (existingSv.isArchived) continue;
      const needsSyllabusPatch =
        existingSv.verificationStatus !== sv.verificationStatus ||
        (existingSv.stagesJson || '') !== (nextStagesJson || '') ||
        (existingSv.examPatternSummary || '') !== sv.examPatternSummary ||
        (existingSv.selectionProcessSummary || '') !== sv.selectionProcessSummary ||
        (existingSv.physicalMedicalStandards || '') !==
          (sv.physicalMedicalStandards || '') ||
        (existingSv.sourceUrl || '') !== sv.sourceUrl ||
        (existingSv.notificationNumber || '') !== (sv.notificationNumber || '');

      if (needsSyllabusPatch) {
        operations.push({
          collectionName: 'courseSyllabi',
          id: existingSv.id,
          isEdit: true,
          payload: {
            id: existingSv.id,
            courseId: existingSv.courseId,
            examinationId: existingSv.examinationId,
            versionLabel: sv.versionLabel,
            ...(sv.notificationNumber ? { notificationNumber: sv.notificationNumber } : {}),
            ...(sv.notificationYear ? { notificationYear: sv.notificationYear } : {}),
            ...(sv.publishedDate ? { publishedDate: sv.publishedDate } : {}),
            sourceUrl: sv.sourceUrl,
            verificationStatus: sv.verificationStatus,
            examPatternSummary: sv.examPatternSummary,
            selectionProcessSummary: sv.selectionProcessSummary,
            ...(sv.physicalMedicalStandards
              ? { physicalMedicalStandards: sv.physicalMedicalStandards }
              : {}),
            eligibilityDetails: sv.eligibilityDetails,
            ageLimitSummary: sv.ageLimitSummary,
            ...(nextStagesJson ? { stagesJson: nextStagesJson } : {}),
            ...(sv.notes ? { notes: sv.notes } : {}),
            isActiveVersion: existingSv.isActiveVersion,
            isArchived: existingSv.isArchived,
            isPublished: existingSv.isPublished,
            createdBy: existingSv.createdBy || adminUid,
          },
        });
      }
      continue;
    }

    newSyllabusVersionsCount += 1;
    operations.push({
      collectionName: 'courseSyllabi',
      id: sv.id,
      isEdit: false,
      payload: {
        id: sv.id,
        courseId: targetCourseId,
        examinationId: targetExamId,
        versionLabel: sv.versionLabel,
        ...(sv.notificationNumber ? { notificationNumber: sv.notificationNumber } : {}),
        ...(sv.notificationYear ? { notificationYear: sv.notificationYear } : {}),
        ...(sv.publishedDate ? { publishedDate: sv.publishedDate } : {}),
        sourceUrl: sv.sourceUrl,
        verificationStatus: sv.verificationStatus,
        examPatternSummary: sv.examPatternSummary,
        selectionProcessSummary: sv.selectionProcessSummary,
        ...(sv.physicalMedicalStandards
          ? { physicalMedicalStandards: sv.physicalMedicalStandards }
          : {}),
        eligibilityDetails: sv.eligibilityDetails,
        ageLimitSummary: sv.ageLimitSummary,
        ...(nextStagesJson ? { stagesJson: nextStagesJson } : {}),
        ...(sv.notes ? { notes: sv.notes } : {}),
        isActiveVersion: true,
        isArchived: false,
        isPublished: true,
        createdBy: adminUid,
      },
    });
  }

  // 4. Link existing subjects across verified courses first, then create missing canonical subjects
  // (Never links pending_verification courses, never overwrites UKPCS subjects/topics/notes, zero duplicates)
  const slugToTargetCourseIds = new Map<string, Set<string>>();
  for (const courseTemplate of SEED_GOVT_JOB_COURSES) {
    if (courseTemplate.verificationStatus !== 'verified') continue;
    const targetCourseId =
      resolvedCourseIdBySeedId.get(courseTemplate.id) ?? courseTemplate.id;
    for (const subjectSlug of courseTemplate.commonSubjectSlugs) {
      let bucket = slugToTargetCourseIds.get(subjectSlug);
      if (!bucket) {
        bucket = new Set<string>();
        slugToTargetCourseIds.set(subjectSlug, bucket);
      }
      bucket.add(targetCourseId);
    }
  }

  // Reuse an existing combined "Ethics & Essay" subject if present without separate Essay/Ethics docs
  const hasEthicsAndEssay = subjects.some(
    (s) => resolveCanonicalSubjectDefinition(s.title)?.slug === 'ethics-and-essay'
  );
  const hasSeparateEssay = subjects.some(
    (s) => resolveCanonicalSubjectDefinition(s.title)?.slug === 'essay'
  );
  const hasSeparateEthics = subjects.some(
    (s) => resolveCanonicalSubjectDefinition(s.title)?.slug === 'ethics-and-aptitude'
  );
  if (hasEthicsAndEssay && !hasSeparateEssay && !hasSeparateEthics) {
    const merged = new Set<string>([
      ...(slugToTargetCourseIds.get('ethics-and-essay') ?? []),
      ...(slugToTargetCourseIds.get('essay') ?? []),
      ...(slugToTargetCourseIds.get('ethics-and-aptitude') ?? []),
    ]);
    if (merged.size > 0) {
      slugToTargetCourseIds.set('ethics-and-essay', merged);
    }
    slugToTargetCourseIds.delete('essay');
    slugToTargetCourseIds.delete('ethics-and-aptitude');
  }

  const handledSlugs = new Set<string>();
  const orderedSubjects = [...subjects].sort((a, b) => {
    const aPrimary = primaryUkpcsCourse && a.courseId === primaryUkpcsCourse.id ? 0 : 1;
    const bPrimary = primaryUkpcsCourse && b.courseId === primaryUkpcsCourse.id ? 0 : 1;
    return aPrimary - bPrimary || (a.sortOrder ?? 999) - (b.sortOrder ?? 999);
  });

  for (const subject of orderedSubjects) {
    const def = resolveCanonicalSubjectDefinition(subject.title);
    if (!def || handledSlugs.has(def.slug)) continue;
    const desiredCourseIds = slugToTargetCourseIds.get(def.slug);
    if (!desiredCourseIds || desiredCourseIds.size === 0) continue;

    handledSlugs.add(def.slug);
    const currentLinked = new Set(subject.linkedCourseIds ?? []);
    let changed = false;
    for (const cid of desiredCourseIds) {
      if (cid !== subject.courseId && !currentLinked.has(cid)) {
        currentLinked.add(cid);
        changed = true;
      }
    }

    if (changed) {
      updatedSubjectLinksCount += 1;
      operations.push({
        collectionName: 'subjects',
        id: subject.id,
        isEdit: true,
        payload: {
          id: subject.id,
          courseId: subject.courseId,
          linkedCourseIds: Array.from(currentLinked).slice(0, 50),
          examinationId: subject.examinationId,
          title: subject.title,
          scope: subject.scope,
          ...(subject.description !== undefined ? { description: subject.description } : {}),
          sortOrder: subject.sortOrder,
          isPublished: subject.isPublished,
          createdBy: subject.createdBy || adminUid,
        },
      });
    }
  }

  // Provision missing canonical subjects required by verified official syllabi
  const templateByIdMap = new Map(SEED_GOVT_JOB_COURSES.map((c) => [c.id, c]));
  for (const [slug, desiredCourseIds] of slugToTargetCourseIds.entries()) {
    if (handledSlugs.has(slug) || desiredCourseIds.size === 0) continue;
    const def = CANONICAL_DEF_BY_SLUG.get(slug);
    if (!def) continue;

    const deterministicId = `subj-${def.slug}`;
    if (existingSubjectById.has(deterministicId)) {
      handledSlugs.add(slug);
      continue;
    }

    const preferredSeedCourseId = PRIMARY_SEED_COURSE_BY_SUBJECT_SLUG[slug];
    const preferredResolvedId = preferredSeedCourseId
      ? resolvedCourseIdBySeedId.get(preferredSeedCourseId) ?? preferredSeedCourseId
      : undefined;
    const primaryCourseId =
      (preferredResolvedId && desiredCourseIds.has(preferredResolvedId)
        ? preferredResolvedId
        : undefined) ?? Array.from(desiredCourseIds)[0];

    const matchingTemplate = preferredSeedCourseId
      ? templateByIdMap.get(preferredSeedCourseId)
      : SEED_GOVT_JOB_COURSES.find(
          (t) =>
            (resolvedCourseIdBySeedId.get(t.id) ?? t.id) === primaryCourseId
        );

    const existingPrimaryCourse = existingCourseById.get(primaryCourseId);
    const targetExamId =
      existingPrimaryCourse?.examinationId ??
      (matchingTemplate
        ? resolvedAuthorityIdBySeedId.get(matchingTemplate.examinationId) ??
          matchingTemplate.examinationId
        : resolvedAuthorityIdBySeedId.get('auth-ukpsc') ?? 'auth-ukpsc');

    const linkedCourseIds = Array.from(desiredCourseIds)
      .filter((cid) => cid !== primaryCourseId)
      .slice(0, 50);

    handledSlugs.add(slug);
    newSubjectsCount += 1;
    operations.push({
      collectionName: 'subjects',
      id: deterministicId,
      isEdit: false,
      payload: {
        id: deterministicId,
        courseId: primaryCourseId,
        ...(linkedCourseIds.length > 0 ? { linkedCourseIds } : {}),
        examinationId: targetExamId,
        title: def.title,
        scope: def.scope,
        sortOrder: def.sortOrder,
        isPublished: true,
        createdBy: adminUid,
      },
    });
  }

  // 5. Ensure official portal & advertisement notices exist
  for (const annTemplate of SEED_OFFICIAL_ANNOUNCEMENTS) {
    if (existingAnnouncementById.has(annTemplate.id)) continue;
    const targetExamId =
      resolvedAuthorityIdBySeedId.get(annTemplate.examinationId) ??
      annTemplate.examinationId;
    const targetCourseId = annTemplate.courseId
      ? resolvedCourseIdBySeedId.get(annTemplate.courseId) ?? annTemplate.courseId
      : undefined;

    newAnnouncementsCount += 1;
    operations.push({
      collectionName: 'announcements',
      id: annTemplate.id,
      isEdit: false,
      payload: {
        id: annTemplate.id,
        title: annTemplate.title,
        body: annTemplate.body,
        category: annTemplate.category,
        examinationId: targetExamId,
        ...(targetCourseId ? { courseId: targetCourseId } : {}),
        ...(annTemplate.advertisementNumber
          ? { advertisementNumber: annTemplate.advertisementNumber }
          : {}),
        sourceUrl: annTemplate.sourceUrl,
        isPinned: annTemplate.isPinned,
        isPublished: true,
        publishedAt: Timestamp.now(),
        createdBy: adminUid,
      },
    });
  }

  return {
    existingUkpcsCourseId: primaryUkpcsCourse?.id ?? null,
    newAuthoritiesCount,
    newCoursesCount,
    updatedCoursesMetadataCount,
    newSyllabusVersionsCount,
    newSubjectsCount,
    updatedSubjectLinksCount,
    newAnnouncementsCount,
    operations,
  };
}

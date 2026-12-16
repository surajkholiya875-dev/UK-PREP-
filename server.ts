import dotenv from 'dotenv';
import express, { Request, Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  AuthenticatedRequest,
  requireAdminRole,
  requireVerifiedEmail,
  resolveOptionalBearerToken,
  verifyBearerToken,
  getAdminDatabase,
  getAdminDatabaseInfo,
} from './server/authMiddleware';
import {
  FirestoreRestError,
  fsRestCreateDoc,
  fsRestGetDoc,
  fsRestListCollection,
  fsRestQueryEq,
  fsRestUpdateDoc,
} from './server/firestoreRest';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'crypto';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { GoogleGenAI, Type } from '@google/genai';
import WordExtractor from 'word-extractor';
import {
  getCourseIdsForSubject,
  isPrimaryUkpcsCourse,
  isTestAccessibleToCourses,
  isTopicAccessibleToCourses,
  resolveEffectiveCoursePricing,
} from './src/lib/coursePricing';
import {
  SEED_AUTHORITIES,
  SEED_GOVT_JOB_COURSES,
} from './src/data/uttarakhandGovtJobsCatalog';
import {
  buildBatchContentAccessSummary,
  hasContentAccess,
  resolveBatchLearningResources,
  validateBatchInput,
  type BatchContentAccessSummary,
} from './src/lib/batchAccess';
import type {
  Batch,
  BatchEnrollment,
  BatchStatus,
  Chapter,
  Course,
  CourseSyllabusVersion,
  Enrollment,
  Examination,
  Question,
  StudyMaterial,
  Subject,
  TestPaper,
  Topic,
  Unit,
} from './src/types/academic';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isProduction = process.env.NODE_ENV === 'production';

function getCliArg(name: string): string | undefined {
  const exactPrefix = `--${name}=`;
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i].startsWith(exactPrefix)) {
      return argv[i].slice(exactPrefix.length);
    }
    if (argv[i] === `--${name}` && argv[i + 1] && !argv[i + 1].startsWith('--')) {
      return argv[i + 1];
    }
  }
  return undefined;
}

function resolvePort(): number {
  const cliPort = Number(getCliArg('port'));
  if (Number.isInteger(cliPort) && cliPort > 0 && cliPort < 65536) {
    return cliPort;
  }
  const envPort = Number(process.env.PORT);
  const nginxPort = Number(process.env.NGINX_PORT);
  const defaultAppPort = Number(process.env.DEFAULT_APP_PORT) || 3000;
  // In dev preview behind Nginx, avoid colliding with NGINX_PORT if PORT=8080 is inherited
  if (!isProduction && envPort && nginxPort && envPort === nginxPort) {
    return defaultAppPort;
  }
  if (Number.isInteger(envPort) && envPort > 0 && envPort < 65536) {
    return envPort;
  }
  return defaultAppPort;
}

const PORT = resolvePort();
const HOST = getCliArg('host') || process.env.HOST || '0.0.0.0';

interface ContactPayload {
  fullName?: unknown;
  email?: unknown;
  phone?: unknown;
  subject?: unknown;
  message?: unknown;
}

function isNonEmptyString(value: unknown, min: number, max: number): value is string {
  return typeof value === 'string' && value.trim().length >= min && value.trim().length <= max;
}

interface PaymentOrderSecretRecord {
  orderNonce: string;
  verificationDigest: string;
  userId: string;
  courseId: string;
  amountPaise: number;
  expiresAtMs: number;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

function isValidFirestoreId(value: unknown): value is string {
  return typeof value === 'string' && VALID_ID_REGEX.test(value.trim());
}

function safeTimingEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
  } catch {
    return false;
  }
}

function computeCheckoutTokenDigest(token: string, orderNonce: string): string {
  return createHmac('sha256', orderNonce).update(token).digest('hex');
}

function resolveRazorpayConfig(): {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  enabled: boolean;
} {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim() || '';
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || '';
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || '';
  return {
    keyId,
    keySecret,
    webhookSecret,
    enabled: Boolean(keyId && keySecret),
  };
}

interface UserAccessContext {
  courseEnrollments: Enrollment[];
  activeCourseIds: Set<string>;
  batchAccess: BatchContentAccessSummary;
  subjectById: Map<string, Pick<Subject, 'courseId' | 'linkedCourseIds'>>;
  topicById: Map<string, Pick<Topic, 'courseId' | 'linkedCourseIds' | 'subjectId' | 'unitId' | 'chapterId'>>;
}

async function getUserAccessContext(
  db: FirebaseFirestore.Firestore,
  uid: string
): Promise<UserAccessContext> {
  const [enrSnap, batchEnrSnap, subjectsSnap, topicsSnap] = await Promise.all([
    db.collection('enrollments').where('userId', '==', uid).get(),
    db.collection('batchEnrollments').where('userId', '==', uid).get(),
    db.collection('subjects').where('isPublished', '==', true).get(),
    db.collection('topics').where('isPublished', '==', true).get(),
  ]);

  const courseEnrollments = enrSnap.docs.map((d) => ({ ...(d.data() as Enrollment), id: d.id }));
  const batchEnrollments = batchEnrSnap.docs.map((d) => ({
    ...(d.data() as BatchEnrollment),
    id: d.id,
  }));

  const activeBatchIds = Array.from(
    new Set(
      batchEnrollments
        .filter((e) => e.status === 'active' && e.batchId)
        .map((e) => e.batchId)
    )
  );

  let enrolledBatches: Batch[] = [];
  let courses: Course[] = [];
  let units: Unit[] = [];
  let chapters: Chapter[] = [];
  let studyMaterials: StudyMaterial[] = [];
  let questions: Question[] = [];
  let tests: TestPaper[] = [];

  const subjects = subjectsSnap.docs.map((d) => ({ ...(d.data() as Subject), id: d.id }));
  const topics = topicsSnap.docs.map((d) => ({ ...(d.data() as Topic), id: d.id }));

  if (activeBatchIds.length > 0) {
    const [batchDocs, coursesSnap, unitsSnap, chaptersSnap, materialsSnap, questionsSnap, testsSnap] =
      await Promise.all([
        Promise.all(activeBatchIds.map((bid) => db.collection('batches').doc(bid).get())),
        db.collection('courses').where('isPublished', '==', true).get(),
        db.collection('units').where('isPublished', '==', true).get(),
        db.collection('chapters').where('isPublished', '==', true).get(),
        db.collection('studyMaterials').where('isPublished', '==', true).get(),
        db.collection('questions').where('isPublished', '==', true).limit(1000).get(),
        db.collection('tests').where('isPublished', '==', true).get(),
      ]);

    enrolledBatches = batchDocs
      .filter((d) => d.exists)
      .map((d) => ({ ...(d.data() as Batch), id: d.id }));
    courses = coursesSnap.docs.map((d) => ({ ...(d.data() as Course), id: d.id }));
    units = unitsSnap.docs.map((d) => ({ ...(d.data() as Unit), id: d.id }));
    chapters = chaptersSnap.docs.map((d) => ({ ...(d.data() as Chapter), id: d.id }));
    studyMaterials = materialsSnap.docs.map((d) => ({ ...(d.data() as StudyMaterial), id: d.id }));
    questions = questionsSnap.docs.map((d) => ({ ...(d.data() as Question), id: d.id }));
    tests = testsSnap.docs.map((d) => ({ ...(d.data() as TestPaper), id: d.id }));
  }

  const batchAccess = buildBatchContentAccessSummary(enrolledBatches, batchEnrollments, {
    courses,
    subjects,
    units,
    chapters,
    topics,
    studyMaterials,
    questions,
    tests,
  });

  const activeCourseIds = new Set<string>();
  for (const enr of courseEnrollments) {
    if (enr.status === 'active' && enr.courseId) activeCourseIds.add(enr.courseId);
  }
  for (const cid of batchAccess.courseIds) {
    activeCourseIds.add(cid);
  }

  const subjectById = new Map<string, Pick<Subject, 'courseId' | 'linkedCourseIds'>>();
  for (const subj of subjects) {
    subjectById.set(subj.id, {
      courseId: String(subj.courseId || ''),
      linkedCourseIds: Array.isArray(subj.linkedCourseIds) ? subj.linkedCourseIds : undefined,
    });
  }

  const topicById = new Map<
    string,
    Pick<Topic, 'courseId' | 'linkedCourseIds' | 'subjectId' | 'unitId' | 'chapterId'>
  >();
  for (const topic of topics) {
    topicById.set(topic.id, {
      courseId: String(topic.courseId || ''),
      linkedCourseIds: Array.isArray(topic.linkedCourseIds) ? topic.linkedCourseIds : undefined,
      subjectId: String(topic.subjectId || ''),
      unitId: String(topic.unitId || ''),
      chapterId: String(topic.chapterId || ''),
    });
  }

  return {
    courseEnrollments,
    activeCourseIds,
    batchAccess,
    subjectById,
    topicById,
  };
}

function isQuestionAccessibleWithBatch(params: {
  question: Record<string, unknown>;
  context: UserAccessContext;
  restrictedCourseId?: string;
}): boolean {
  const { question, context, restrictedCourseId } = params;
  if (restrictedCourseId) {
    const singleCourseSet = new Set([restrictedCourseId]);
    const directCourseId = typeof question.courseId === 'string' ? question.courseId.trim() : '';
    if (directCourseId && singleCourseSet.has(directCourseId)) return true;
    const subjectId = typeof question.subjectId === 'string' ? question.subjectId.trim() : '';
    if (subjectId) {
      const subj = context.subjectById.get(subjectId);
      if (subj && getCourseIdsForSubject(subj).some((cid) => singleCourseSet.has(cid))) {
        return true;
      }
    }
    const topicId = typeof question.topicId === 'string' ? question.topicId.trim() : '';
    if (topicId) {
      const topic = context.topicById.get(topicId);
      if (topic && isTopicAccessibleToCourses(topic, singleCourseSet, context.subjectById)) {
        return true;
      }
    }
    return false;
  }

  return hasContentAccess(
    {
      courseId: typeof question.courseId === 'string' ? question.courseId.trim() : undefined,
      subjectId: typeof question.subjectId === 'string' ? question.subjectId.trim() : undefined,
      chapterId: typeof question.chapterId === 'string' ? question.chapterId.trim() : undefined,
      topicId: typeof question.topicId === 'string' ? question.topicId.trim() : undefined,
      questionId: typeof question.id === 'string' ? question.id.trim() : undefined,
    },
    context.courseEnrollments,
    context.batchAccess,
    {
      subjectById: context.subjectById,
      topicById: context.topicById,
    }
  );
}

async function createServer() {
  const app = express();

  const defaultJsonParser = express.json({
    limit: '256kb',
    verify: (req: Request & { rawBody?: Buffer }, _res, buf) => {
      if (req.originalUrl === '/api/webhooks/razorpay') {
        req.rawBody = buf;
      }
    },
  });
  const bulkUploadJsonParser = express.json({ limit: '20mb' });
  app.use('/api/admin/bulk-questions', bulkUploadJsonParser);
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/admin/bulk-questions')) {
      return next();
    }
    return defaultJsonParser(req, res, next);
  });

  // Basic security headers suitable for iframe + standalone deployment
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Health check endpoint
  app.get('/api/health', (_req: Request, res: Response) => {
    res.status(200).json({
      status: 'ok',
      service: 'uk-prep-server',
      timestamp: new Date().toISOString(),
    });
  });

  // Public platform metadata endpoint
  app.get('/api/platform/meta', (_req: Request, res: Response) => {
    res.status(200).json({
      name: 'UK Prep – Uttarakhand Exam Preparation Platform',
      supportedExaminations: ['UKPSC', 'UKSSSC', 'UPSC'],
      environment: isProduction ? 'production' : 'development',
    });
  });

  // Server-verified session inspection (never trusts client-supplied role parameters)
  app.get(
    '/api/auth/session',
    verifyBearerToken,
    (req: AuthenticatedRequest, res: Response) => {
      res.status(200).json({
        uid: req.authUser!.uid,
        email: req.authUser!.email,
        emailVerified: req.authUser!.emailVerified,
        role: req.authUser!.role,
      });
    }
  );

  // Protected student verification check endpoint
  app.get(
    '/api/student/verify',
    verifyBearerToken,
    requireVerifiedEmail,
    (req: AuthenticatedRequest, res: Response) => {
      res.status(200).json({
        authorized: true,
        uid: req.authUser!.uid,
        role: req.authUser!.role,
      });
    }
  );

  // Protected admin verification check endpoint
  app.get(
    '/api/admin/verify',
    verifyBearerToken,
    requireAdminRole,
    (req: AuthenticatedRequest, res: Response) => {
      res.status(200).json({
        authorized: true,
        uid: req.authUser!.uid,
        role: req.authUser!.role,
      });
    }
  );

  function isFirestorePermissionError(err: unknown): boolean {
    if (!err || typeof err !== 'object') return false;
    if (err instanceof FirestoreRestError) return false;
    const code = 'code' in err ? (err as { code?: unknown }).code : undefined;
    const msg = err instanceof Error ? err.message : String(err);
    return code === 7 || code === 'permission-denied' || /PERMISSION_DENIED/i.test(msg);
  }

  function buildSeedPublicCourses() {
    const authById = new Map(SEED_AUTHORITIES.map((a) => [a.id, a]));
    return SEED_GOVT_JOB_COURSES.map((seed) => {
      const auth = authById.get(seed.examinationId);
      const courseLike = {
        id: seed.id,
        slug: seed.slug,
        title: seed.title,
        catalogueCategory: seed.catalogueCategory,
      };
      const examLike = auth ? { category: auth.category } : undefined;
      return {
        id: seed.id,
        examinationId: seed.examinationId,
        title: seed.title,
        slug: seed.slug,
        summary: seed.summary,
        level: seed.level,
        language: seed.language,
        catalogueCategory: seed.catalogueCategory,
        authorityName: seed.authorityName || auth?.authorityName || auth?.title || '',
        department: seed.department || auth?.department || '',
        qualificationLevel: seed.qualificationLevel,
        examMode: seed.examMode,
        status: 'active' as const,
        verificationStatus: seed.verificationStatus,
        sortOrder: seed.sortOrder,
        isPrimaryUkpcs: isPrimaryUkpcsCourse(courseLike, examLike),
        pricing: resolveEffectiveCoursePricing(courseLike, examLike),
      };
    }).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title));
  }

  // Public course catalogue & single-course overview (never auto-enrolls, never exposes paid notes/questions)
  app.get('/api/public/courses', async (_req: Request, res: Response) => {
    try {
      const db = getAdminDatabase();
      const [coursesSnap, examsSnap] = await Promise.all([
        db.collection('courses').where('isPublished', '==', true).get(),
        db.collection('examinations').where('isPublished', '==', true).get(),
      ]);

      const examMap = new Map<string, Examination>();
      for (const docSnap of examsSnap.docs) {
        const d = docSnap.data() as Examination;
        examMap.set(docSnap.id, { ...d, id: docSnap.id });
      }

      const courses = coursesSnap.docs
        .map((docSnap) => {
          const course = { ...(docSnap.data() as Course), id: docSnap.id };
          const exam = examMap.get(course.examinationId);
          return {
            id: course.id,
            examinationId: course.examinationId,
            title: course.title,
            slug: course.slug,
            summary: course.summary || '',
            level: course.level,
            language: course.language,
            catalogueCategory: course.catalogueCategory,
            authorityName: course.authorityName || exam?.authorityName || exam?.title || '',
            department: course.department || exam?.department || '',
            qualificationLevel: course.qualificationLevel,
            examMode: course.examMode,
            status: course.status || 'active',
            verificationStatus: course.verificationStatus,
            sortOrder: course.sortOrder ?? 0,
            isPrimaryUkpcs: isPrimaryUkpcsCourse(course, exam),
            pricing: resolveEffectiveCoursePricing(course, exam),
          };
        })
        .filter((c) => c.status !== 'archived')
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title));

      return res.status(200).json({ courses });
    } catch (error) {
      if (isFirestorePermissionError(error)) {
        return res.status(200).json({ courses: buildSeedPublicCourses(), catalogFallback: true });
      }
      console.error('Public courses fetch failed:', error);
      return res.status(500).json({ error: 'Unable to load courses right now.' });
    }
  });

  app.get('/api/public/courses/:courseId', async (req: Request, res: Response) => {
    const rawParam = String(req.params.courseId || '').trim();
    if (!isValidFirestoreId(rawParam)) {
      return res.status(400).json({ error: 'Invalid course identifier.' });
    }

    try {
      const db = getAdminDatabase();
      let courseSnap = await db.collection('courses').doc(rawParam).get();
      if (!courseSnap.exists) {
        const slugQuery = await db
          .collection('courses')
          .where('slug', '==', rawParam)
          .where('isPublished', '==', true)
          .limit(1)
          .get();
        if (!slugQuery.empty) {
          courseSnap = slugQuery.docs[0];
        }
      }

      if (!courseSnap.exists || courseSnap.data()?.isPublished !== true) {
        return res.status(404).json({ error: 'Course not found.' });
      }

      const course = { ...(courseSnap.data() as Course), id: courseSnap.id };
      if (course.status === 'archived') {
        return res.status(404).json({ error: 'This course batch is archived.' });
      }

      const [examSnap, subjectsSnap, syllabiSnap] = await Promise.all([
        db.collection('examinations').doc(course.examinationId).get(),
        db.collection('subjects').where('isPublished', '==', true).get(),
        db
          .collection('courseSyllabi')
          .where('courseId', '==', course.id)
          .where('isPublished', '==', true)
          .get(),
      ]);

      const exam = examSnap.exists
        ? ({ ...(examSnap.data() as Examination), id: examSnap.id } as Examination)
        : undefined;

      const subjects = subjectsSnap.docs
        .map((docSnap) => ({ ...(docSnap.data() as Subject), id: docSnap.id }))
        .filter(
          (subj) =>
            subj.courseId === course.id ||
            (Array.isArray(subj.linkedCourseIds) && subj.linkedCourseIds.includes(course.id))
        )
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title))
        .map((subj) => ({
          id: subj.id,
          title: subj.title,
          scope: subj.scope,
          description: subj.description || '',
          sortOrder: subj.sortOrder ?? 0,
        }));

      const activeSyllabus =
        syllabiSnap.docs
          .map((d) => ({ ...(d.data() as CourseSyllabusVersion), id: d.id }))
          .find((s) => s.isArchived !== true && s.isActiveVersion === true) ?? null;

      return res.status(200).json({
        course: {
          id: course.id,
          examinationId: course.examinationId,
          title: course.title,
          slug: course.slug,
          summary: course.summary || '',
          level: course.level,
          language: course.language,
          catalogueCategory: course.catalogueCategory,
          authorityName: course.authorityName || exam?.authorityName || exam?.title || '',
          department: course.department || exam?.department || '',
          qualificationLevel: course.qualificationLevel,
          examMode: course.examMode,
          eligibilityDetails: course.eligibilityDetails,
          ageLimitSummary: course.ageLimitSummary,
          selectionProcessSummary: course.selectionProcessSummary,
          examPatternSummary: course.examPatternSummary,
          physicalMedicalStandards: course.physicalMedicalStandards,
          teachingQualificationNote: course.teachingQualificationNote,
          syllabusNotificationNo: course.syllabusNotificationNo,
          syllabusYear: course.syllabusYear,
          syllabusSourceUrl: course.syllabusSourceUrl,
          verificationStatus: course.verificationStatus,
          status: course.status || 'active',
          isPrimaryUkpcs: isPrimaryUkpcsCourse(course, exam),
        },
        examination: exam
          ? {
              id: exam.id,
              title: exam.title,
              code: exam.code,
              category: exam.category,
              officialPortalUrl: exam.officialPortalUrl || '',
            }
          : null,
        pricing: resolveEffectiveCoursePricing(course, exam),
        subjects,
        syllabusSummary: activeSyllabus
          ? {
              id: activeSyllabus.id,
              versionLabel: activeSyllabus.versionLabel,
              examPatternSummary: activeSyllabus.examPatternSummary,
              selectionProcessSummary: activeSyllabus.selectionProcessSummary,
            }
          : null,
      });
    } catch (error) {
      if (isFirestorePermissionError(error)) {
        const seed = SEED_GOVT_JOB_COURSES.find(
          (c) => c.id === rawParam || c.slug === rawParam
        );
        if (!seed) {
          return res.status(404).json({ error: 'Course not found.' });
        }
        const auth = SEED_AUTHORITIES.find((a) => a.id === seed.examinationId);
        const courseLike = {
          id: seed.id,
          slug: seed.slug,
          title: seed.title,
          catalogueCategory: seed.catalogueCategory,
        };
        const examLike = auth ? { category: auth.category } : undefined;
        return res.status(200).json({
          course: {
            id: seed.id,
            examinationId: seed.examinationId,
            title: seed.title,
            slug: seed.slug,
            summary: seed.summary,
            level: seed.level,
            language: seed.language,
            catalogueCategory: seed.catalogueCategory,
            authorityName: seed.authorityName || auth?.authorityName || auth?.title || '',
            department: seed.department || auth?.department || '',
            qualificationLevel: seed.qualificationLevel,
            examMode: seed.examMode,
            eligibilityDetails: seed.eligibilityDetails,
            ageLimitSummary: seed.ageLimitSummary,
            selectionProcessSummary: seed.selectionProcessSummary,
            examPatternSummary: seed.examPatternSummary,
            physicalMedicalStandards: seed.physicalMedicalStandards,
            teachingQualificationNote: seed.teachingQualificationNote,
            syllabusNotificationNo: seed.syllabusNotificationNo,
            syllabusYear: seed.syllabusYear,
            syllabusSourceUrl: seed.syllabusSourceUrl,
            verificationStatus: seed.verificationStatus,
            status: 'active',
            isPrimaryUkpcs: isPrimaryUkpcsCourse(courseLike, examLike),
          },
          examination: auth
            ? {
                id: auth.id,
                title: auth.title,
                code: auth.code,
                category: auth.category,
                officialPortalUrl: auth.officialPortalUrl || '',
              }
            : null,
          pricing: resolveEffectiveCoursePricing(courseLike, examLike),
          subjects: seed.commonSubjectSlugs.map((slug, idx) => ({
            id: slug,
            title: slug
              .replace(/^uk-/, '')
              .replace(/-/g, ' ')
              .replace(/\b\w/g, (ch) => ch.toUpperCase()),
            scope: slug.startsWith('uk-') ? 'uttarakhand_specific' : 'general',
            description: 'Included batch syllabus module.',
            sortOrder: idx + 1,
          })),
          syllabusSummary: seed.syllabusVersion
            ? {
                id: seed.syllabusVersion.id,
                versionLabel: seed.syllabusVersion.versionLabel,
                examPatternSummary: seed.syllabusVersion.examPatternSummary,
                selectionProcessSummary: seed.syllabusVersion.selectionProcessSummary,
              }
            : null,
          catalogFallback: true,
        });
      }
      console.error('Public single course fetch failed:', error);
      return res.status(500).json({ error: 'Unable to load course preview right now.' });
    }
  });

  function formatBatchOverviewPayload(params: {
    batch: Batch;
    exam: Examination | null;
    courses: Course[];
    subjects: Subject[];
    units: Unit[];
    chapters: Chapter[];
    topics: Topic[];
    studyMaterials: StudyMaterial[];
    questions: Question[];
    tests: TestPaper[];
    partialFallback?: boolean;
  }) {
    const {
      batch,
      exam,
      courses,
      subjects,
      units,
      chapters,
      topics,
      studyMaterials,
      questions,
      tests,
      partialFallback,
    } = params;

    const resolved = resolveBatchLearningResources(batch, {
      courses,
      subjects,
      units,
      chapters,
      topics,
      studyMaterials,
      questions,
      tests,
    });

    const parentCourse = courses.find((c) => c.id === batch.courseId) || null;

    return {
      batch: {
        id: batch.id,
        name: batch.name,
        examinationId: batch.examinationId,
        courseId: batch.courseId,
        sessionYear: batch.sessionYear,
        description: batch.description || '',
        startDate: batch.startDate || '',
        endDate: batch.endDate || '',
        status: batch.status,
        isPublished: batch.status === 'published',
        assignedCourseIds: Array.isArray(batch.assignedCourseIds) ? batch.assignedCourseIds : [],
        assignedSubjectIds: Array.isArray(batch.assignedSubjectIds) ? batch.assignedSubjectIds : [],
        assignedUnitIds: Array.isArray(batch.assignedUnitIds) ? batch.assignedUnitIds : [],
        assignedChapterIds: Array.isArray(batch.assignedChapterIds) ? batch.assignedChapterIds : [],
        assignedTopicIds: Array.isArray(batch.assignedTopicIds) ? batch.assignedTopicIds : [],
        assignedMaterialIds: Array.isArray(batch.assignedMaterialIds) ? batch.assignedMaterialIds : [],
        assignedQuestionIds: Array.isArray(batch.assignedQuestionIds) ? batch.assignedQuestionIds : [],
        assignedTestIds: Array.isArray(batch.assignedTestIds) ? batch.assignedTestIds : [],
      },
      examination: exam
        ? {
            id: exam.id,
            title: exam.title,
            code: exam.code,
            category: exam.category,
          }
        : null,
      parentCourse: parentCourse
        ? {
            id: parentCourse.id,
            title: parentCourse.title,
            slug: parentCourse.slug,
            summary: parentCourse.summary || '',
          }
        : null,
      includedCourses: resolved.courses.map((c) => ({
        id: c.id,
        title: c.title,
        slug: c.slug,
        level: c.level,
        language: c.language,
      })),
      includedSubjects: resolved.subjects.map((s) => ({
        id: s.id,
        title: s.title,
        scope: s.scope,
        description: s.description || '',
        sortOrder: s.sortOrder ?? 0,
      })),
      resourceCounts: partialFallback
        ? {
            courses: Array.isArray(batch.assignedCourseIds) ? batch.assignedCourseIds.length : 0,
            subjects: Array.isArray(batch.assignedSubjectIds) ? batch.assignedSubjectIds.length : 0,
            units: Array.isArray(batch.assignedUnitIds) ? batch.assignedUnitIds.length : 0,
            chapters: Array.isArray(batch.assignedChapterIds) ? batch.assignedChapterIds.length : 0,
            topics: Array.isArray(batch.assignedTopicIds) ? batch.assignedTopicIds.length : 0,
            studyMaterials: Array.isArray(batch.assignedMaterialIds) ? batch.assignedMaterialIds.length : 0,
            mcqs: 0,
            verifiedPyqs: 0,
            tests: Array.isArray(batch.assignedTestIds) ? batch.assignedTestIds.length : 0,
          }
        : resolved.counts,
      topics: resolved.topics.map((t) => ({
        id: t.id,
        title: t.title,
        subjectId: t.subjectId,
        chapterId: t.chapterId,
      })),
      studyMaterials: resolved.studyMaterials.map((m) => ({
        id: m.id,
        title: m.title,
        materialType: m.materialType,
        topicId: m.topicId,
        subjectId: m.subjectId,
        estimatedMinutes: m.estimatedMinutes ?? 10,
      })),
      tests: resolved.tests.map((t) => ({
        id: t.id,
        title: t.title,
        testType: t.testType,
        durationMinutes: t.durationMinutes,
        totalMarks: t.totalMarks,
        questionCount: t.questionCount,
      })),
      // Never expose answer keys or explanations in batch overviews
      mcqs: resolved.mcqs.slice(0, 100).map((q) => ({
        id: q.id,
        stem: q.stem,
        difficulty: q.difficulty,
        subjectId: q.subjectId,
        topicId: q.topicId,
      })),
      verifiedPyqs: resolved.verifiedPyqs.slice(0, 100).map((q) => ({
        id: q.id,
        stem: q.stem,
        examName: q.examName,
        examYear: q.examYear,
        paperName: q.paperName,
        subjectId: q.subjectId,
        topicId: q.topicId,
      })),
      ...(partialFallback ? { partialOverview: true } : {}),
    };
  }

  async function buildBatchOverviewPayload(
    db: FirebaseFirestore.Firestore,
    batch: Batch
  ) {
    const [examSnap, coursesSnap, subjectsSnap, unitsSnap, chaptersSnap, topicsSnap, materialsSnap, questionsSnap, testsSnap] =
      await Promise.all([
        db.collection('examinations').doc(batch.examinationId).get(),
        db.collection('courses').where('isPublished', '==', true).get(),
        db.collection('subjects').where('isPublished', '==', true).get(),
        db.collection('units').where('isPublished', '==', true).get(),
        db.collection('chapters').where('isPublished', '==', true).get(),
        db.collection('topics').where('isPublished', '==', true).get(),
        db.collection('studyMaterials').where('isPublished', '==', true).get(),
        db.collection('questions').where('isPublished', '==', true).limit(1000).get(),
        db.collection('tests').where('isPublished', '==', true).get(),
      ]);

    const exam = examSnap.exists
      ? ({ ...(examSnap.data() as Examination), id: examSnap.id } as Examination)
      : null;

    return formatBatchOverviewPayload({
      batch,
      exam,
      courses: coursesSnap.docs.map((d) => ({ ...(d.data() as Course), id: d.id })),
      subjects: subjectsSnap.docs.map((d) => ({ ...(d.data() as Subject), id: d.id })),
      units: unitsSnap.docs.map((d) => ({ ...(d.data() as Unit), id: d.id })),
      chapters: chaptersSnap.docs.map((d) => ({ ...(d.data() as Chapter), id: d.id })),
      topics: topicsSnap.docs.map((d) => ({ ...(d.data() as Topic), id: d.id })),
      studyMaterials: materialsSnap.docs.map((d) => ({ ...(d.data() as StudyMaterial), id: d.id })),
      questions: questionsSnap.docs.map((d) => ({ ...(d.data() as Question), id: d.id })),
      tests: testsSnap.docs.map((d) => ({ ...(d.data() as TestPaper), id: d.id })),
    });
  }

  async function buildBatchOverviewPayloadRest(batch: Batch, idToken?: string) {
    if (!idToken) {
      return formatBatchOverviewPayload({
        batch,
        exam: null,
        courses: [],
        subjects: [],
        units: [],
        chapters: [],
        topics: [],
        studyMaterials: [],
        questions: [],
        tests: [],
        partialFallback: true,
      });
    }

    const [examRes, courses, subjects, units, chapters, topics, studyMaterials, questions, tests] =
      await Promise.all([
        fsRestGetDoc<Examination>('examinations', batch.examinationId, idToken).catch(() => null),
        fsRestQueryEq<Course>('courses', 'isPublished', true, idToken).catch(() => [] as Course[]),
        fsRestQueryEq<Subject>('subjects', 'isPublished', true, idToken).catch(() => [] as Subject[]),
        fsRestQueryEq<Unit>('units', 'isPublished', true, idToken).catch(() => [] as Unit[]),
        fsRestQueryEq<Chapter>('chapters', 'isPublished', true, idToken).catch(() => [] as Chapter[]),
        fsRestQueryEq<Topic>('topics', 'isPublished', true, idToken).catch(() => [] as Topic[]),
        fsRestQueryEq<StudyMaterial>('studyMaterials', 'isPublished', true, idToken).catch(() => [] as StudyMaterial[]),
        fsRestQueryEq<Question>('questions', 'isPublished', true, idToken, 1000).catch(() => [] as Question[]),
        fsRestQueryEq<TestPaper>('tests', 'isPublished', true, idToken).catch(() => [] as TestPaper[]),
      ]);

    return formatBatchOverviewPayload({
      batch,
      exam: examRes?.exists && examRes.data ? examRes.data : null,
      courses,
      subjects,
      units,
      chapters,
      topics,
      studyMaterials,
      questions,
      tests,
    });
  }

  function formatPublicBatchRow(b: Batch) {
    return {
      id: b.id,
      name: b.name,
      examinationId: b.examinationId,
      courseId: b.courseId,
      sessionYear: b.sessionYear,
      description: b.description || '',
      startDate: b.startDate || '',
      endDate: b.endDate || '',
      status: b.status,
      isPublished: true,
      assignedCourseIds: Array.isArray(b.assignedCourseIds) ? b.assignedCourseIds : [],
      assignedSubjectIds: Array.isArray(b.assignedSubjectIds) ? b.assignedSubjectIds : [],
      assignedUnitIds: Array.isArray(b.assignedUnitIds) ? b.assignedUnitIds : [],
      assignedChapterIds: Array.isArray(b.assignedChapterIds) ? b.assignedChapterIds : [],
      assignedTopicIds: Array.isArray(b.assignedTopicIds) ? b.assignedTopicIds : [],
      assignedMaterialIds: Array.isArray(b.assignedMaterialIds) ? b.assignedMaterialIds : [],
      assignedQuestionIds: Array.isArray(b.assignedQuestionIds) ? b.assignedQuestionIds : [],
      assignedTestIds: Array.isArray(b.assignedTestIds) ? b.assignedTestIds : [],
    };
  }

  // Public published batches catalogue (never auto-enrolls, never exposes draft/unpublished/archived batches)
  app.get('/api/public/batches', async (_req: Request, res: Response) => {
    try {
      const db = getAdminDatabase();
      const snap = await db.collection('batches').where('status', '==', 'published').get();
      const batches = snap.docs
        .map((d) => ({ ...(d.data() as Batch), id: d.id }))
        .map(formatPublicBatchRow)
        .sort((a, b) => b.sessionYear.localeCompare(a.sessionYear) || a.name.localeCompare(b.name));

      return res.status(200).json({ batches });
    } catch (error) {
      if (isFirestorePermissionError(error)) {
        try {
          const restDocs = await fsRestQueryEq<Batch>('batches', 'status', 'published');
          const batches = restDocs
            .map(formatPublicBatchRow)
            .sort((a, b) => b.sessionYear.localeCompare(a.sessionYear) || a.name.localeCompare(b.name));
          return res.status(200).json({ batches });
        } catch (restError) {
          console.error('Public batches REST fetch failed:', restError);
          return res.status(200).json({ batches: [], fallbackRequired: true });
        }
      }
      console.error('Public batches fetch failed:', error);
      return res.status(500).json({ error: 'Unable to load published batches.' });
    }
  });

  // Public batch details preview (published batches only; never auto-enrolls)
  app.get('/api/public/batches/:batchId', async (req: Request, res: Response) => {
    const batchId = String(req.params.batchId || '').trim();
    if (!isValidFirestoreId(batchId)) {
      return res.status(400).json({ error: 'Invalid batch identifier.' });
    }
    try {
      const db = getAdminDatabase();
      const batchSnap = await db.collection('batches').doc(batchId).get();
      if (!batchSnap.exists) {
        return res.status(404).json({ error: 'Batch not found.' });
      }
      const batch = { ...(batchSnap.data() as Batch), id: batchSnap.id };
      if (batch.status !== 'published') {
        return res.status(404).json({ error: 'This batch is not publicly available.' });
      }
      const payload = await buildBatchOverviewPayload(db, batch);
      return res.status(200).json(payload);
    } catch (error) {
      if (isFirestorePermissionError(error)) {
        try {
          const optionalAuth = await resolveOptionalBearerToken(req);
          const batchDoc = await fsRestGetDoc<Batch>('batches', batchId, optionalAuth?.idToken);
          if (!batchDoc.exists || !batchDoc.data) {
            return res.status(404).json({ error: 'Batch not found.' });
          }
          if (batchDoc.data.status !== 'published') {
            return res.status(404).json({ error: 'This batch is not publicly available.' });
          }
          const payload = await buildBatchOverviewPayloadRest(batchDoc.data, optionalAuth?.idToken);
          return res.status(200).json(payload);
        } catch (restError) {
          if (restError instanceof FirestoreRestError && restError.code === 'permission-denied') {
            return res.status(404).json({ error: 'This batch is not publicly available.' });
          }
          console.error('Public batch overview REST fetch failed:', restError);
          return res.status(500).json({ error: 'Unable to load batch details.' });
        }
      }
      console.error('Public batch overview fetch failed:', error);
      return res.status(500).json({ error: 'Unable to load batch details.' });
    }
  });

  // Student explicit batch enrollment (prevents duplicates, blocks revoked access, never auto-enrolls on GET)
  app.post(
    '/api/student/batches/:batchId/enroll',
    verifyBearerToken,
    requireVerifiedEmail,
    async (req: AuthenticatedRequest, res: Response) => {
      const batchId = String(req.params.batchId || '').trim();
      if (!isValidFirestoreId(batchId)) {
        return res.status(400).json({ error: 'Invalid batch identifier.' });
      }
      const uid = req.authUser!.uid;
      const enrollmentId = `${uid}_${batchId}`;

      try {
        const db = getAdminDatabase();
        const batchSnap = await db.collection('batches').doc(batchId).get();
        if (!batchSnap.exists) {
          return res.status(404).json({ error: 'Batch not found.' });
        }
        const batch = { ...(batchSnap.data() as Batch), id: batchSnap.id };
        if (batch.status !== 'published') {
          return res.status(400).json({
            error: 'Only published batches accept student enrollments.',
          });
        }

        const ref = db.collection('batchEnrollments').doc(enrollmentId);
        const existingSnap = await ref.get();

        if (existingSnap.exists) {
          const existing = existingSnap.data() as BatchEnrollment;
          if (existing.status === 'revoked') {
            return res.status(403).json({
              code: 'ACCESS_REVOKED',
              error: 'Your access to this batch was revoked by an administrator.',
            });
          }
          if (existing.status === 'active') {
            return res.status(200).json({
              enrolled: true,
              alreadyEnrolled: true,
              enrollmentId,
              batchId: batch.id,
              enrollment: { ...existing, id: enrollmentId },
            });
          }
        }

        const now = FieldValue.serverTimestamp();
        const payload = {
          id: enrollmentId,
          userId: uid,
          batchId: batch.id,
          examinationId: batch.examinationId,
          courseId: batch.courseId,
          status: 'active' as const,
          accessSource: 'student_enroll' as const,
          enrolledAt: now,
          updatedAt: now,
        };
        await ref.create(payload);

        return res.status(201).json({
          enrolled: true,
          alreadyEnrolled: false,
          enrollmentId,
          batchId: batch.id,
          enrollment: {
            ...payload,
            enrolledAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        });
      } catch (error) {
        if (isFirestorePermissionError(error)) {
          const idToken = req.rawIdToken;
          if (!idToken) {
            return res.status(401).json({ error: 'Authentication required.' });
          }
          try {
            let batchDoc;
            try {
              batchDoc = await fsRestGetDoc<Batch>('batches', batchId, idToken);
            } catch (batchReadErr) {
              if (batchReadErr instanceof FirestoreRestError && batchReadErr.code === 'permission-denied') {
                return res.status(400).json({
                  error: 'Only published batches accept student enrollments.',
                });
              }
              throw batchReadErr;
            }
            if (!batchDoc.exists || !batchDoc.data) {
              return res.status(404).json({ error: 'Batch not found.' });
            }
            const batch = batchDoc.data;
            if (batch.status !== 'published') {
              return res.status(400).json({
                error: 'Only published batches accept student enrollments.',
              });
            }

            const existingDoc = await fsRestGetDoc<BatchEnrollment>(
              'batchEnrollments',
              enrollmentId,
              idToken
            );
            if (existingDoc.exists && existingDoc.data) {
              if (existingDoc.data.status === 'revoked') {
                return res.status(403).json({
                  code: 'ACCESS_REVOKED',
                  error: 'Your access to this batch was revoked by an administrator.',
                });
              }
              if (existingDoc.data.status === 'active') {
                return res.status(200).json({
                  enrolled: true,
                  alreadyEnrolled: true,
                  enrollmentId,
                  batchId: batch.id,
                  enrollment: existingDoc.data,
                });
              }
            }

            const basePayload = {
              id: enrollmentId,
              userId: uid,
              batchId: batch.id,
              examinationId: batch.examinationId,
              courseId: batch.courseId,
              status: 'active' as const,
              accessSource: 'student_enroll' as const,
            };

            try {
              await fsRestCreateDoc(
                'batchEnrollments',
                enrollmentId,
                basePayload,
                ['enrolledAt', 'updatedAt'],
                idToken
              );
            } catch (createErr) {
              if (createErr instanceof FirestoreRestError && createErr.code === 'already-exists') {
                const raced = await fsRestGetDoc<BatchEnrollment>(
                  'batchEnrollments',
                  enrollmentId,
                  idToken
                );
                if (raced.exists && raced.data) {
                  if (raced.data.status === 'revoked') {
                    return res.status(403).json({
                      code: 'ACCESS_REVOKED',
                      error: 'Your access to this batch was revoked by an administrator.',
                    });
                  }
                  return res.status(200).json({
                    enrolled: true,
                    alreadyEnrolled: true,
                    enrollmentId,
                    batchId: batch.id,
                    enrollment: raced.data,
                  });
                }
              }
              throw createErr;
            }

            const nowIso = new Date().toISOString();
            return res.status(201).json({
              enrolled: true,
              alreadyEnrolled: false,
              enrollmentId,
              batchId: batch.id,
              enrollment: {
                ...basePayload,
                enrolledAt: nowIso,
                updatedAt: nowIso,
              },
            });
          } catch (restError) {
            if (restError instanceof FirestoreRestError && restError.code === 'permission-denied') {
              return res.status(403).json({
                error: 'You are not permitted to enroll in this batch.',
              });
            }
            console.error('Batch enrollment REST fallback error:', restError);
            return res.status(500).json({ error: 'Unable to complete batch enrollment.' });
          }
        }
        console.error('Batch enrollment error:', error);
        return res.status(500).json({ error: 'Unable to complete batch enrollment.' });
      }
    }
  );

  // Student protected batch content access (requires active batch enrollment or admin role)
  app.get(
    '/api/student/batches/:batchId/content',
    verifyBearerToken,
    requireVerifiedEmail,
    async (req: AuthenticatedRequest, res: Response) => {
      const batchId = String(req.params.batchId || '').trim();
      if (!isValidFirestoreId(batchId)) {
        return res.status(400).json({ error: 'Invalid batch identifier.' });
      }
      const isAdminUser = req.authUser!.role === 'admin';
      const enrollmentId = `${req.authUser!.uid}_${batchId}`;

      try {
        const db = getAdminDatabase();
        const batchSnap = await db.collection('batches').doc(batchId).get();
        if (!batchSnap.exists) {
          return res.status(404).json({ error: 'Batch not found.' });
        }
        const batch = { ...(batchSnap.data() as Batch), id: batchSnap.id };

        if (!isAdminUser) {
          if (batch.status === 'draft' || batch.status === 'unpublished') {
            return res.status(403).json({
              code: 'BATCH_UNAVAILABLE',
              error: 'This batch is currently unpublished.',
            });
          }
          const enrSnap = await db.collection('batchEnrollments').doc(enrollmentId).get();
          if (!enrSnap.exists || enrSnap.data()?.status !== 'active') {
            return res.status(403).json({
              code: enrSnap.exists && enrSnap.data()?.status === 'revoked' ? 'ACCESS_REVOKED' : 'ENROLLMENT_REQUIRED',
              error:
                enrSnap.exists && enrSnap.data()?.status === 'revoked'
                  ? 'Your access to this batch was revoked by an administrator.'
                  : 'Enroll in this batch before accessing its assigned learning resources.',
            });
          }
        }

        const payload = await buildBatchOverviewPayload(db, batch);
        return res.status(200).json(payload);
      } catch (error) {
        if (isFirestorePermissionError(error)) {
          const idToken = req.rawIdToken;
          if (!idToken) {
            return res.status(401).json({ error: 'Authentication required.' });
          }
          try {
            let batchDoc;
            try {
              batchDoc = await fsRestGetDoc<Batch>('batches', batchId, idToken);
            } catch (batchErr) {
              if (batchErr instanceof FirestoreRestError && batchErr.code === 'permission-denied') {
                const enrDoc = await fsRestGetDoc<BatchEnrollment>(
                  'batchEnrollments',
                  enrollmentId,
                  idToken
                ).catch(() => null);
                if (enrDoc?.exists && enrDoc.data?.status === 'revoked') {
                  return res.status(403).json({
                    code: 'ACCESS_REVOKED',
                    error: 'Your access to this batch was revoked by an administrator.',
                  });
                }
                return res.status(403).json({
                  code: 'ENROLLMENT_REQUIRED',
                  error: 'Enroll in this batch before accessing its assigned learning resources.',
                });
              }
              throw batchErr;
            }

            if (!batchDoc.exists || !batchDoc.data) {
              return res.status(404).json({ error: 'Batch not found.' });
            }
            const batch = batchDoc.data;

            if (!isAdminUser) {
              if (batch.status === 'draft' || batch.status === 'unpublished') {
                return res.status(403).json({
                  code: 'BATCH_UNAVAILABLE',
                  error: 'This batch is currently unpublished.',
                });
              }
              const enrDoc = await fsRestGetDoc<BatchEnrollment>(
                'batchEnrollments',
                enrollmentId,
                idToken
              );
              if (!enrDoc.exists || enrDoc.data?.status !== 'active') {
                return res.status(403).json({
                  code:
                    enrDoc.exists && enrDoc.data?.status === 'revoked'
                      ? 'ACCESS_REVOKED'
                      : 'ENROLLMENT_REQUIRED',
                  error:
                    enrDoc.exists && enrDoc.data?.status === 'revoked'
                      ? 'Your access to this batch was revoked by an administrator.'
                      : 'Enroll in this batch before accessing its assigned learning resources.',
                });
              }
            }

            const payload = await buildBatchOverviewPayloadRest(batch, idToken);
            return res.status(200).json(payload);
          } catch (restError) {
            console.error('Student batch content REST fetch failed:', restError);
            return res.status(500).json({ error: 'Unable to load batch content.' });
          }
        }
        console.error('Student batch content fetch failed:', error);
        return res.status(500).json({ error: 'Unable to load batch content.' });
      }
    }
  );

  // Server-authoritative FREE batch enrollment (allowed ONLY for courses whose effective pricing is free)
  app.post(
    '/api/student/enroll/free',
    verifyBearerToken,
    requireVerifiedEmail,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const courseId = typeof req.body?.courseId === 'string' ? req.body.courseId.trim() : '';
        if (!isValidFirestoreId(courseId)) {
          return res.status(400).json({ error: 'Valid courseId is required.' });
        }

        const db = getAdminDatabase();
        const courseSnap = await db.collection('courses').doc(courseId).get();
        if (!courseSnap.exists || courseSnap.data()?.isPublished !== true) {
          return res.status(404).json({ error: 'Course not found or not published.' });
        }

        const course = { ...(courseSnap.data() as Course), id: courseSnap.id };
        if (course.status === 'archived') {
          return res.status(400).json({ error: 'This batch is archived and cannot accept enrollments.' });
        }

        const examSnap = await db.collection('examinations').doc(course.examinationId).get();
        const exam = examSnap.exists
          ? ({ ...(examSnap.data() as Examination), id: examSnap.id } as Examination)
          : undefined;

        const pricing = resolveEffectiveCoursePricing(course, exam);
        if (!pricing.isFree) {
          return res.status(403).json({
            code: 'PAYMENT_REQUIRED',
            error: `This is a paid batch (₹${pricing.payableInr}). Payment verification is required before enrollment.`,
            pricing,
          });
        }

        const uid = req.authUser!.uid;
        const enrollmentId = `${uid}_${course.id}`;
        const enrollmentRef = db.collection('enrollments').doc(enrollmentId);
        const existingSnap = await enrollmentRef.get();

        if (existingSnap.exists) {
          const existing = existingSnap.data()!;
          if (existing.status === 'revoked') {
            return res.status(403).json({
              code: 'ACCESS_REVOKED',
              error: 'Your access to this batch was revoked by an administrator. Contact support to restore access.',
            });
          }
          if (existing.status === 'active') {
            return res.status(200).json({
              enrolled: true,
              alreadyEnrolled: true,
              enrollmentId,
              courseId: course.id,
            });
          }
          await enrollmentRef.update({
            status: 'active',
            paymentStatus: existing.paymentStatus || 'free',
            accessSource: existing.accessSource || 'free_batch',
            amountPaidInr: existing.amountPaidInr ?? 0,
            updatedAt: FieldValue.serverTimestamp(),
          });
          return res.status(200).json({ enrolled: true, enrollmentId, courseId: course.id });
        }

        await enrollmentRef.create({
          id: enrollmentId,
          userId: uid,
          courseId: course.id,
          examinationId: course.examinationId,
          status: 'active',
          paymentStatus: 'free',
          accessSource: 'free_batch',
          amountPaidInr: 0,
          enrolledAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });

        return res.status(201).json({
          enrolled: true,
          enrollmentId,
          courseId: course.id,
        });
      } catch (error) {
        console.error('Free batch enrollment failed:', error);
        return res.status(500).json({ error: 'Unable to enroll in free batch right now.' });
      }
    }
  );

  // Create server-priced payment order for a paid batch
  app.post(
    '/api/student/payments/create-order',
    verifyBearerToken,
    requireVerifiedEmail,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const courseId = typeof req.body?.courseId === 'string' ? req.body.courseId.trim() : '';
        if (!isValidFirestoreId(courseId)) {
          return res.status(400).json({ error: 'Valid courseId is required.' });
        }

        const db = getAdminDatabase();
        const courseSnap = await db.collection('courses').doc(courseId).get();
        if (!courseSnap.exists || courseSnap.data()?.isPublished !== true) {
          return res.status(404).json({ error: 'Course not found or not published.' });
        }
        const course = { ...(courseSnap.data() as Course), id: courseSnap.id };
        if (course.status === 'archived') {
          return res.status(400).json({ error: 'This batch is archived and unavailable for purchase.' });
        }

        const examSnap = await db.collection('examinations').doc(course.examinationId).get();
        const exam = examSnap.exists
          ? ({ ...(examSnap.data() as Examination), id: examSnap.id } as Examination)
          : undefined;

        const pricing = resolveEffectiveCoursePricing(course, exam);
        if (pricing.isFree || pricing.payableInr <= 0) {
          return res.status(400).json({
            code: 'COURSE_IS_FREE',
            error: 'This course is free and does not require a payment order.',
          });
        }

        const uid = req.authUser!.uid;
        const enrollmentId = `${uid}_${course.id}`;
        const existingEnrollment = await db.collection('enrollments').doc(enrollmentId).get();
        if (existingEnrollment.exists) {
          const existing = existingEnrollment.data()!;
          if (existing.status === 'active') {
            return res.status(409).json({ error: 'You are already enrolled in this course.' });
          }
          if (existing.status === 'revoked') {
            return res.status(403).json({
              error: 'Your access to this batch was revoked by an administrator. Contact support before purchasing.',
            });
          }
        }

        const userSnap = await db.collection('users').doc(uid).get();
        const userName =
          typeof userSnap.data()?.fullName === 'string'
            ? userSnap.data()!.fullName.slice(0, 120)
            : '';

        const orderId = `ord_${randomUUID().replace(/-/g, '').slice(0, 24)}`;
        const amountInr = pricing.payableInr;
        const amountPaise = Math.round(amountInr * 100);
        const expiresAtMs = Date.now() + 30 * 60 * 1000;
        const razorpay = resolveRazorpayConfig();

        let razorpayOrderId: string | undefined;
        let provider: 'razorpay' | 'ukprep_checkout' = 'ukprep_checkout';

        if (razorpay.enabled) {
          const authHeader = Buffer.from(`${razorpay.keyId}:${razorpay.keySecret}`).toString('base64');
          const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
            method: 'POST',
            headers: {
              Authorization: `Basic ${authHeader}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              amount: amountPaise,
              currency: 'INR',
              receipt: orderId,
              notes: {
                courseId: course.id,
                userId: uid,
                courseTitle: course.title.slice(0, 120),
              },
            }),
          });
          const rzpPayload = (await rzpRes.json().catch(() => ({}))) as {
            id?: string;
            error?: { description?: string };
          };
          if (!rzpRes.ok || !rzpPayload.id) {
            console.error('Razorpay order creation failed:', rzpPayload);
            return res.status(502).json({
              error:
                rzpPayload.error?.description ||
                'Payment gateway order could not be initialized. Please try again.',
            });
          }
          provider = 'razorpay';
          razorpayOrderId = rzpPayload.id;
        }

        const orderDoc = {
          id: orderId,
          userId: uid,
          ...(req.authUser!.email ? { userEmail: req.authUser!.email.slice(0, 160) } : {}),
          ...(userName ? { userName } : {}),
          courseId: course.id,
          courseTitle: course.title.slice(0, 180),
          examinationId: course.examinationId,
          amountInr,
          amountPaise,
          currency: 'INR' as const,
          provider,
          ...(razorpayOrderId ? { razorpayOrderId } : {}),
          status: 'created' as const,
          verifiedOnServer: false,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
          expiresAt: Timestamp.fromMillis(expiresAtMs),
        };

        await db.collection('paymentOrders').doc(orderId).set(orderDoc);

        let verificationToken: string | undefined;
        if (provider === 'ukprep_checkout') {
          const orderNonce = randomBytes(24).toString('hex');
          verificationToken = randomBytes(24).toString('hex');
          const verificationDigest = computeCheckoutTokenDigest(verificationToken, orderNonce);
          const secretRecord: PaymentOrderSecretRecord = {
            orderNonce,
            verificationDigest,
            userId: uid,
            courseId: course.id,
            amountPaise,
            expiresAtMs,
          };
          await db.collection('paymentOrderSecrets').doc(orderId).set(secretRecord);
        }

        return res.status(201).json({
          order: {
            id: orderId,
            courseId: course.id,
            courseTitle: course.title,
            amountInr,
            amountPaise,
            currency: 'INR',
            provider,
            ...(razorpayOrderId ? { razorpayOrderId } : {}),
            status: 'created',
            expiresAtMs,
          },
          checkoutConfig:
            provider === 'razorpay'
              ? {
                  provider: 'razorpay' as const,
                  keyId: razorpay.keyId,
                  razorpayOrderId,
                  amountPaise,
                  currency: 'INR',
                  prefill: {
                    name: userName,
                    email: req.authUser!.email || '',
                  },
                }
              : {
                  provider: 'ukprep_checkout' as const,
                  verificationToken,
                  amountPaise,
                  amountInr,
                  currency: 'INR',
                },
        });
      } catch (error) {
        console.error('Create payment order failed:', error);
        return res.status(500).json({ error: 'Unable to initialize payment order.' });
      }
    }
  );

  // Server-authoritative payment verification — NEVER trusts client payment-success flags or client prices
  app.post(
    '/api/student/payments/verify',
    verifyBearerToken,
    requireVerifiedEmail,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const orderId = typeof req.body?.orderId === 'string' ? req.body.orderId.trim() : '';
        if (!isValidFirestoreId(orderId)) {
          return res.status(400).json({ error: 'Valid orderId is required.' });
        }

        const db = getAdminDatabase();
        const orderRef = db.collection('paymentOrders').doc(orderId);
        const orderSnap = await orderRef.get();
        if (!orderSnap.exists) {
          return res.status(404).json({ error: 'Payment order not found.' });
        }

        const order = orderSnap.data()!;
        const uid = req.authUser!.uid;
        if (order.userId !== uid) {
          return res.status(403).json({ error: 'This payment order does not belong to your account.' });
        }

        const enrollmentId = `${uid}_${order.courseId}`;
        const enrollmentRef = db.collection('enrollments').doc(enrollmentId);

        if (order.status === 'paid' && order.verifiedOnServer === true) {
          const enrSnap = await enrollmentRef.get();
          if (enrSnap.exists && enrSnap.data()?.status === 'active') {
            return res.status(200).json({
              verified: true,
              alreadyVerified: true,
              orderId,
              enrollmentId,
              courseId: order.courseId,
            });
          }
        }

        if (order.status === 'refunded') {
          return res.status(409).json({ error: 'This payment order has been refunded.' });
        }

        const expiresAtMs =
          order.expiresAt?.toMillis?.() ?? Date.now() + 60 * 1000;
        if (Date.now() > expiresAtMs) {
          await orderRef.update({
            status: 'failed',
            failureReason: 'Payment session expired before verification.',
            updatedAt: FieldValue.serverTimestamp(),
          });
          return res.status(410).json({ error: 'Payment session expired. Start a new order.' });
        }

        let providerPaymentId = '';
        let paymentMethod: 'upi' | 'card' | 'netbanking' | 'razorpay' = 'razorpay';
        let payerReference = '';

        if (order.provider === 'razorpay') {
          const razorpay = resolveRazorpayConfig();
          if (!razorpay.enabled) {
            return res.status(503).json({ error: 'Razorpay verification is not configured on the server.' });
          }

          const rzpOrderId =
            typeof req.body?.razorpay_order_id === 'string'
              ? req.body.razorpay_order_id.trim()
              : '';
          const rzpPaymentId =
            typeof req.body?.razorpay_payment_id === 'string'
              ? req.body.razorpay_payment_id.trim()
              : '';
          const rzpSignature =
            typeof req.body?.razorpay_signature === 'string'
              ? req.body.razorpay_signature.trim()
              : '';

          if (!rzpOrderId || !rzpPaymentId || !rzpSignature || rzpOrderId !== order.razorpayOrderId) {
            return res.status(400).json({ error: 'Missing or mismatched Razorpay payment credentials.' });
          }

          const expectedSig = createHmac('sha256', razorpay.keySecret)
            .update(`${rzpOrderId}|${rzpPaymentId}`)
            .digest('hex');
          if (!safeTimingEqualHex(expectedSig, rzpSignature)) {
            await orderRef.update({
              status: 'failed',
              failureReason: 'Invalid Razorpay signature verification.',
              updatedAt: FieldValue.serverTimestamp(),
            });
            return res.status(403).json({ error: 'Payment signature verification failed.' });
          }

          // Cross-verify directly with Razorpay Payments API
          const authHeader = Buffer.from(`${razorpay.keyId}:${razorpay.keySecret}`).toString('base64');
          const rzpPayRes = await fetch(
            `https://api.razorpay.com/v1/payments/${encodeURIComponent(rzpPaymentId)}`,
            { headers: { Authorization: `Basic ${authHeader}` } }
          );
          const rzpPay = (await rzpPayRes.json().catch(() => ({}))) as {
            id?: string;
            order_id?: string;
            amount?: number;
            currency?: string;
            status?: string;
          };
          if (
            !rzpPayRes.ok ||
            rzpPay.order_id !== order.razorpayOrderId ||
            rzpPay.amount !== order.amountPaise ||
            rzpPay.currency !== 'INR' ||
            (rzpPay.status !== 'captured' && rzpPay.status !== 'authorized')
          ) {
            await orderRef.update({
              status: 'failed',
              failureReason: `Gateway payment status invalid (${String(rzpPay.status || 'unknown')}).`,
              updatedAt: FieldValue.serverTimestamp(),
            });
            return res.status(402).json({
              error: 'Gateway did not confirm a captured payment for the required amount.',
            });
          }

          providerPaymentId = rzpPaymentId;
          paymentMethod = 'razorpay';
          payerReference = rzpPaymentId;
        } else {
          // Server-signed sandbox checkout verification
          const verificationToken =
            typeof req.body?.verificationToken === 'string' ? req.body.verificationToken.trim() : '';
          const rawMethod =
            typeof req.body?.paymentMethod === 'string' ? req.body.paymentMethod.trim() : '';
          const rawRef =
            typeof req.body?.payerReference === 'string' ? req.body.payerReference.trim() : '';

          if (!['upi', 'card', 'netbanking'].includes(rawMethod)) {
            return res.status(400).json({ error: 'Select a valid payment method (UPI, Card, or NetBanking).' });
          }
          if (rawRef.length < 6 || rawRef.length > 80 || !/^[a-zA-Z0-9@_.\-\s]+$/.test(rawRef)) {
            return res.status(400).json({
              error: 'Enter a valid payment transaction reference / UPI ID / card reference (at least 6 characters).',
            });
          }
          if (!verificationToken) {
            return res.status(403).json({ error: 'Missing server payment verification token.' });
          }

          const secretSnap = await db.collection('paymentOrderSecrets').doc(orderId).get();
          if (!secretSnap.exists) {
            return res.status(403).json({ error: 'Payment session token expired or missing.' });
          }
          const secret = secretSnap.data() as PaymentOrderSecretRecord;
          if (
            secret.userId !== uid ||
            secret.courseId !== order.courseId ||
            secret.amountPaise !== order.amountPaise ||
            Date.now() > secret.expiresAtMs
          ) {
            return res.status(403).json({ error: 'Payment session integrity check failed.' });
          }
          const incomingDigest = computeCheckoutTokenDigest(verificationToken, secret.orderNonce);
          if (!safeTimingEqualHex(incomingDigest, secret.verificationDigest)) {
            return res.status(403).json({ error: 'Invalid payment verification token.' });
          }

          paymentMethod = rawMethod as 'upi' | 'card' | 'netbanking';
          payerReference = rawRef;
          providerPaymentId = `ukpay_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
        }

        // Re-verify course still exists and is published before granting access
        const courseSnap = await db.collection('courses').doc(order.courseId).get();
        if (!courseSnap.exists || courseSnap.data()?.isPublished !== true) {
          return res.status(404).json({ error: 'Course is no longer published.' });
        }

        await db.runTransaction(async (tx) => {
          const freshOrder = await tx.get(orderRef);
          if (!freshOrder.exists) throw new Error('Order disappeared during verification.');
          const freshEnrollment = await tx.get(enrollmentRef);
          if (freshEnrollment.exists && freshEnrollment.data()?.status === 'revoked') {
            throw new Error('Enrollment access for this course was revoked by an administrator.');
          }

          const now = FieldValue.serverTimestamp();
          tx.update(orderRef, {
            status: 'paid',
            providerPaymentId,
            paymentMethod,
            payerReference,
            verifiedOnServer: true,
            paidAt: now,
            updatedAt: now,
          });

          if (freshEnrollment.exists) {
            tx.update(enrollmentRef, {
              status: 'active',
              paymentStatus: 'paid',
              accessSource: 'payment',
              paymentOrderId: orderId,
              amountPaidInr: order.amountInr,
              paidAt: now,
              updatedAt: now,
            });
          } else {
            tx.create(enrollmentRef, {
              id: enrollmentId,
              userId: uid,
              courseId: order.courseId,
              examinationId: order.examinationId,
              status: 'active',
              paymentStatus: 'paid',
              accessSource: 'payment',
              paymentOrderId: orderId,
              amountPaidInr: order.amountInr,
              paidAt: now,
              enrolledAt: now,
              updatedAt: now,
            });
          }
        });

        // Clean up single-use verification secret
        await db.collection('paymentOrderSecrets').doc(orderId).delete().catch(() => {});

        return res.status(200).json({
          verified: true,
          orderId,
          enrollmentId,
          courseId: order.courseId,
          amountPaidInr: order.amountInr,
          providerPaymentId,
        });
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Payment verification failed.';
        if (msg.includes('revoked')) {
          return res.status(403).json({ error: msg });
        }
        console.error('Payment verification error:', error);
        return res.status(500).json({ error: 'Unable to verify payment right now.' });
      }
    }
  );

  // Record cancelled/failed payment attempts cleanly (can NEVER mark an order as paid)
  app.post(
    '/api/student/payments/mark-failed',
    verifyBearerToken,
    requireVerifiedEmail,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const orderId = typeof req.body?.orderId === 'string' ? req.body.orderId.trim() : '';
        const reason =
          typeof req.body?.reason === 'string'
            ? req.body.reason.trim().slice(0, 400)
            : 'Payment cancelled or failed before confirmation.';
        if (!isValidFirestoreId(orderId)) {
          return res.status(400).json({ error: 'Valid orderId is required.' });
        }
        const db = getAdminDatabase();
        const orderRef = db.collection('paymentOrders').doc(orderId);
        const snap = await orderRef.get();
        if (!snap.exists) return res.status(404).json({ error: 'Order not found.' });
        const order = snap.data()!;
        if (order.userId !== req.authUser!.uid) {
          return res.status(403).json({ error: 'Not authorized for this order.' });
        }
        if (order.status === 'created') {
          await orderRef.update({
            status: 'failed',
            failureReason: reason,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
        return res.status(200).json({ updated: true, status: order.status === 'paid' ? 'paid' : 'failed' });
      } catch (error) {
        console.error('Mark failed order error:', error);
        return res.status(500).json({ error: 'Unable to update failed order state.' });
      }
    }
  );

  // Razorpay server webhook for asynchronous payment capture confirmation
  app.post('/api/webhooks/razorpay', async (req: Request & { rawBody?: Buffer }, res: Response) => {
    try {
      const razorpay = resolveRazorpayConfig();
      if (!razorpay.webhookSecret) {
        return res.status(503).json({ error: 'Webhook secret not configured.' });
      }
      const signature = String(req.headers['x-razorpay-signature'] || '');
      const rawPayload = req.rawBody ? req.rawBody : Buffer.from(JSON.stringify(req.body || {}));
      const expected = createHmac('sha256', razorpay.webhookSecret).update(rawPayload).digest('hex');
      if (!safeTimingEqualHex(expected, signature)) {
        return res.status(403).json({ error: 'Invalid webhook signature.' });
      }

      const event = req.body?.event;
      const paymentEntity = req.body?.payload?.payment?.entity;
      if (event === 'payment.captured' && paymentEntity?.order_id) {
        const db = getAdminDatabase();
        const orderSnap = await db
          .collection('paymentOrders')
          .where('razorpayOrderId', '==', String(paymentEntity.order_id))
          .limit(1)
          .get();
        if (!orderSnap.empty) {
          const orderDoc = orderSnap.docs[0];
          const order = orderDoc.data();
          if (paymentEntity.amount === order.amountPaise && paymentEntity.currency === 'INR') {
            const enrollmentId = `${order.userId}_${order.courseId}`;
            const enrollmentRef = db.collection('enrollments').doc(enrollmentId);
            await db.runTransaction(async (tx) => {
              const enrSnap = await tx.get(enrollmentRef);
              if (enrSnap.exists && enrSnap.data()?.status === 'revoked') return;
              const now = FieldValue.serverTimestamp();
              tx.update(orderDoc.ref, {
                status: 'paid',
                providerPaymentId: String(paymentEntity.id || ''),
                paymentMethod: 'razorpay',
                verifiedOnServer: true,
                paidAt: now,
                updatedAt: now,
              });
              if (enrSnap.exists) {
                tx.update(enrollmentRef, {
                  status: 'active',
                  paymentStatus: 'paid',
                  accessSource: 'payment',
                  paymentOrderId: orderDoc.id,
                  amountPaidInr: order.amountInr,
                  paidAt: now,
                  updatedAt: now,
                });
              } else {
                tx.create(enrollmentRef, {
                  id: enrollmentId,
                  userId: order.userId,
                  courseId: order.courseId,
                  examinationId: order.examinationId,
                  status: 'active',
                  paymentStatus: 'paid',
                  accessSource: 'payment',
                  paymentOrderId: orderDoc.id,
                  amountPaidInr: order.amountInr,
                  paidAt: now,
                  enrolledAt: now,
                  updatedAt: now,
                });
              }
            });
          }
        }
      }
      return res.status(200).json({ received: true });
    } catch (error) {
      console.error('Razorpay webhook processing error:', error);
      return res.status(500).json({ error: 'Webhook processing error.' });
    }
  });

  // Admin: inspect all enrollments, payment orders, and active enrollment counts per course
  app.get(
    '/api/admin/enrollments',
    verifyBearerToken,
    requireAdminRole,
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const db = getAdminDatabase();
        const [enrollmentsSnap, ordersSnap] = await Promise.all([
          db.collection('enrollments').get(),
          db.collection('paymentOrders').limit(500).get(),
        ]);

        const enrollments = enrollmentsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
        const paymentOrders = ordersSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

        const enrollmentCountsByCourse: Record<string, number> = {};
        for (const enr of enrollments as Array<{ courseId?: string; status?: string }>) {
          if (enr.status === 'active' && enr.courseId) {
            enrollmentCountsByCourse[enr.courseId] = (enrollmentCountsByCourse[enr.courseId] || 0) + 1;
          }
        }

        return res.status(200).json({
          enrollments,
          paymentOrders,
          enrollmentCountsByCourse,
        });
      } catch (error) {
        console.error('Admin enrollments fetch failed:', error);
        return res.status(500).json({ error: 'Unable to load enrollments and payment orders.' });
      }
    }
  );

  // Admin: manually enroll a student into any batch (free, paid, or admin granted)
  app.post(
    '/api/admin/enrollments/manual',
    verifyBearerToken,
    requireAdminRole,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const userId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
        const courseId = typeof req.body?.courseId === 'string' ? req.body.courseId.trim() : '';
        const paymentStatus =
          typeof req.body?.paymentStatus === 'string' &&
          ['manual_admin', 'paid', 'free'].includes(req.body.paymentStatus)
            ? req.body.paymentStatus
            : 'manual_admin';
        const notes =
          typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 500) : '';
        const rawAmount = Number(req.body?.amountPaidInr);
        const amountPaidInr =
          Number.isFinite(rawAmount) && rawAmount >= 0 && rawAmount <= 100000
            ? Math.round(rawAmount)
            : 0;

        if (!isValidFirestoreId(userId) || !isValidFirestoreId(courseId)) {
          return res.status(400).json({ error: 'Valid userId and courseId are required.' });
        }

        const db = getAdminDatabase();
        const [userSnap, courseSnap] = await Promise.all([
          db.collection('users').doc(userId).get(),
          db.collection('courses').doc(courseId).get(),
        ]);

        if (!userSnap.exists) return res.status(404).json({ error: 'Student account not found.' });
        if (!courseSnap.exists) return res.status(404).json({ error: 'Target course not found.' });
        const course = courseSnap.data()!;

        const enrollmentId = `${userId}_${courseId}`;
        const ref = db.collection('enrollments').doc(enrollmentId);
        const existingSnap = await ref.get();
        const now = FieldValue.serverTimestamp();

        if (existingSnap.exists) {
          await ref.update({
            status: 'active',
            paymentStatus,
            accessSource: 'admin_manual',
            amountPaidInr,
            grantedByAdminUid: req.authUser!.uid,
            ...(notes ? { notes } : {}),
            revokedAt: FieldValue.delete(),
            revokedByAdminUid: FieldValue.delete(),
            updatedAt: now,
          });
        } else {
          await ref.create({
            id: enrollmentId,
            userId,
            courseId,
            examinationId: String(course.examinationId || ''),
            status: 'active',
            paymentStatus,
            accessSource: 'admin_manual',
            amountPaidInr,
            grantedByAdminUid: req.authUser!.uid,
            ...(notes ? { notes } : {}),
            enrolledAt: now,
            updatedAt: now,
          });
        }

        return res.status(200).json({ enrolled: true, enrollmentId });
      } catch (error) {
        console.error('Admin manual enrollment failed:', error);
        return res.status(500).json({ error: 'Unable to enroll student.' });
      }
    }
  );

  // Admin: revoke student course access
  app.post(
    '/api/admin/enrollments/revoke',
    verifyBearerToken,
    requireAdminRole,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const enrollmentIdRaw =
          typeof req.body?.enrollmentId === 'string' ? req.body.enrollmentId.trim() : '';
        const userId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
        const courseId = typeof req.body?.courseId === 'string' ? req.body.courseId.trim() : '';
        const enrollmentId =
          enrollmentIdRaw || (userId && courseId ? `${userId}_${courseId}` : '');
        if (!isValidFirestoreId(enrollmentId)) {
          return res.status(400).json({ error: 'Valid enrollmentId (or userId + courseId) is required.' });
        }
        const notes =
          typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 500) : '';

        const db = getAdminDatabase();
        const ref = db.collection('enrollments').doc(enrollmentId);
        const snap = await ref.get();
        if (!snap.exists) return res.status(404).json({ error: 'Enrollment record not found.' });

        await ref.update({
          status: 'revoked',
          paymentStatus: 'revoked',
          revokedAt: FieldValue.serverTimestamp(),
          revokedByAdminUid: req.authUser!.uid,
          ...(notes ? { notes } : {}),
          updatedAt: FieldValue.serverTimestamp(),
        });

        return res.status(200).json({ revoked: true, enrollmentId });
      } catch (error) {
        console.error('Admin revoke enrollment failed:', error);
        return res.status(500).json({ error: 'Unable to revoke enrollment.' });
      }
    }
  );

  // Admin: restore a revoked or archived enrollment
  app.post(
    '/api/admin/enrollments/restore',
    verifyBearerToken,
    requireAdminRole,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const enrollmentIdRaw =
          typeof req.body?.enrollmentId === 'string' ? req.body.enrollmentId.trim() : '';
        if (!isValidFirestoreId(enrollmentIdRaw)) {
          return res.status(400).json({ error: 'Valid enrollmentId is required.' });
        }
        const db = getAdminDatabase();
        const ref = db.collection('enrollments').doc(enrollmentIdRaw);
        const snap = await ref.get();
        if (!snap.exists) return res.status(404).json({ error: 'Enrollment record not found.' });
        const existing = snap.data()!;
        const restoredPaymentStatus = existing.paymentOrderId
          ? 'paid'
          : existing.accessSource === 'free_batch'
            ? 'free'
            : 'manual_admin';

        await ref.update({
          status: 'active',
          paymentStatus: restoredPaymentStatus,
          grantedByAdminUid: req.authUser!.uid,
          revokedAt: FieldValue.delete(),
          revokedByAdminUid: FieldValue.delete(),
          updatedAt: FieldValue.serverTimestamp(),
        });

        return res.status(200).json({ restored: true, enrollmentId: enrollmentIdRaw });
      } catch (error) {
        console.error('Admin restore enrollment failed:', error);
        return res.status(500).json({ error: 'Unable to restore enrollment.' });
      }
    }
  );

  // Admin Batch Management Endpoints
  app.get(
    '/api/admin/batches',
    verifyBearerToken,
    requireAdminRole,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = getAdminDatabase();
        const [batchesSnap, batchEnrSnap] = await Promise.all([
          db.collection('batches').get(),
          db.collection('batchEnrollments').get(),
        ]);
        const batches = batchesSnap.docs.map((d) => ({ ...(d.data() as Batch), id: d.id }));
        const enrollments = batchEnrSnap.docs.map((d) => ({
          ...(d.data() as BatchEnrollment),
          id: d.id,
        }));
        return res.status(200).json({ batches, enrollments });
      } catch (error) {
        if (isFirestorePermissionError(error)) {
          try {
            const idToken = req.rawIdToken!;
            const [batches, enrollments] = await Promise.all([
              fsRestListCollection<Batch>('batches', idToken),
              fsRestListCollection<BatchEnrollment>('batchEnrollments', idToken),
            ]);
            return res.status(200).json({ batches, enrollments });
          } catch (restError) {
            console.error('Admin batches REST fetch failed:', restError);
            return res.status(500).json({ error: 'Unable to load batches.' });
          }
        }
        console.error('Admin batches fetch failed:', error);
        return res.status(500).json({ error: 'Unable to load batches.' });
      }
    }
  );

  app.post(
    '/api/admin/batches',
    verifyBearerToken,
    requireAdminRole,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = getAdminDatabase();
        const [examsSnap, coursesSnap] = await Promise.all([
          db.collection('examinations').get(),
          db.collection('courses').get(),
        ]);
        const exams = examsSnap.docs.map((d) => ({ id: d.id, title: String(d.data().title || '') }));
        const courses = coursesSnap.docs.map((d) => ({
          id: d.id,
          examinationId: String(d.data().examinationId || ''),
          title: String(d.data().title || ''),
        }));
        const validation = validateBatchInput(req.body || {}, exams, courses);
        if (!validation.valid || !validation.normalized) {
          return res.status(400).json({ error: validation.error || 'Invalid batch payload.' });
        }

        const requestedId = typeof req.body?.id === 'string' ? req.body.id.trim() : '';
        const batchId = isValidFirestoreId(requestedId)
          ? requestedId
          : `batch-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;

        const ref = db.collection('batches').doc(batchId);
        const existingSnap = await ref.get();
        if (existingSnap.exists) {
          return res.status(409).json({ error: 'A batch with this ID already exists.' });
        }

        const now = FieldValue.serverTimestamp();
        await ref.create({
          id: batchId,
          ...validation.normalized,
          createdBy: req.authUser!.uid,
          createdAt: now,
          updatedAt: now,
        });

        return res.status(201).json({ created: true, id: batchId });
      } catch (error) {
        if (isFirestorePermissionError(error)) {
          try {
            const idToken = req.rawIdToken!;
            const [examDocs, courseDocs] = await Promise.all([
              fsRestListCollection<Examination>('examinations', idToken),
              fsRestListCollection<Course>('courses', idToken),
            ]);
            const exams = examDocs.map((d) => ({ id: d.id, title: String(d.title || '') }));
            const courses = courseDocs.map((d) => ({
              id: d.id,
              examinationId: String(d.examinationId || ''),
              title: String(d.title || ''),
            }));
            const validation = validateBatchInput(req.body || {}, exams, courses);
            if (!validation.valid || !validation.normalized) {
              return res.status(400).json({ error: validation.error || 'Invalid batch payload.' });
            }

            const requestedId = typeof req.body?.id === 'string' ? req.body.id.trim() : '';
            const batchId = isValidFirestoreId(requestedId)
              ? requestedId
              : `batch-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;

            const existingDoc = await fsRestGetDoc<Batch>('batches', batchId, idToken);
            if (existingDoc.exists) {
              return res.status(409).json({ error: 'A batch with this ID already exists.' });
            }

            await fsRestCreateDoc(
              'batches',
              batchId,
              {
                id: batchId,
                ...validation.normalized,
                createdBy: req.authUser!.uid,
              },
              ['createdAt', 'updatedAt'],
              idToken
            );

            return res.status(201).json({ created: true, id: batchId });
          } catch (restError) {
            if (restError instanceof FirestoreRestError && restError.code === 'already-exists') {
              return res.status(409).json({ error: 'A batch with this ID already exists.' });
            }
            console.error('Admin create batch REST failed:', restError);
            return res.status(500).json({ error: 'Unable to create batch.' });
          }
        }
        console.error('Admin create batch failed:', error);
        return res.status(500).json({ error: 'Unable to create batch.' });
      }
    }
  );

  app.put(
    '/api/admin/batches/:batchId',
    verifyBearerToken,
    requireAdminRole,
    async (req: AuthenticatedRequest, res: Response) => {
      const batchId = String(req.params.batchId || '').trim();
      if (!isValidFirestoreId(batchId)) {
        return res.status(400).json({ error: 'Invalid batch ID.' });
      }
      try {
        const db = getAdminDatabase();
        const ref = db.collection('batches').doc(batchId);
        const existingSnap = await ref.get();
        if (!existingSnap.exists) {
          return res.status(404).json({ error: 'Batch not found.' });
        }
        const [examsSnap, coursesSnap] = await Promise.all([
          db.collection('examinations').get(),
          db.collection('courses').get(),
        ]);
        const exams = examsSnap.docs.map((d) => ({ id: d.id, title: String(d.data().title || '') }));
        const courses = coursesSnap.docs.map((d) => ({
          id: d.id,
          examinationId: String(d.data().examinationId || ''),
          title: String(d.data().title || ''),
        }));
        const validation = validateBatchInput(req.body || {}, exams, courses);
        if (!validation.valid || !validation.normalized) {
          return res.status(400).json({ error: validation.error || 'Invalid batch payload.' });
        }

        await ref.update({
          ...validation.normalized,
          updatedAt: FieldValue.serverTimestamp(),
        });
        return res.status(200).json({ updated: true, id: batchId });
      } catch (error) {
        if (isFirestorePermissionError(error)) {
          try {
            const idToken = req.rawIdToken!;
            const existingDoc = await fsRestGetDoc<Batch>('batches', batchId, idToken);
            if (!existingDoc.exists) {
              return res.status(404).json({ error: 'Batch not found.' });
            }
            const [examDocs, courseDocs] = await Promise.all([
              fsRestListCollection<Examination>('examinations', idToken),
              fsRestListCollection<Course>('courses', idToken),
            ]);
            const exams = examDocs.map((d) => ({ id: d.id, title: String(d.title || '') }));
            const courses = courseDocs.map((d) => ({
              id: d.id,
              examinationId: String(d.examinationId || ''),
              title: String(d.title || ''),
            }));
            const validation = validateBatchInput(req.body || {}, exams, courses);
            if (!validation.valid || !validation.normalized) {
              return res.status(400).json({ error: validation.error || 'Invalid batch payload.' });
            }

            await fsRestUpdateDoc(
              'batches',
              batchId,
              { ...validation.normalized },
              ['updatedAt'],
              idToken
            );
            return res.status(200).json({ updated: true, id: batchId });
          } catch (restError) {
            console.error('Admin update batch REST failed:', restError);
            return res.status(500).json({ error: 'Unable to update batch.' });
          }
        }
        console.error('Admin update batch failed:', error);
        return res.status(500).json({ error: 'Unable to update batch.' });
      }
    }
  );

  app.patch(
    '/api/admin/batches/:batchId/status',
    verifyBearerToken,
    requireAdminRole,
    async (req: AuthenticatedRequest, res: Response) => {
      const batchId = String(req.params.batchId || '').trim();
      const status = String(req.body?.status || '').trim() as BatchStatus;
      if (!isValidFirestoreId(batchId)) {
        return res.status(400).json({ error: 'Invalid batch ID.' });
      }
      if (!['draft', 'published', 'unpublished', 'archived'].includes(status)) {
        return res.status(400).json({ error: 'Invalid batch status.' });
      }
      try {
        const db = getAdminDatabase();
        const ref = db.collection('batches').doc(batchId);
        const snap = await ref.get();
        if (!snap.exists) {
          return res.status(404).json({ error: 'Batch not found.' });
        }
        await ref.update({
          status,
          isPublished: status === 'published',
          updatedAt: FieldValue.serverTimestamp(),
        });
        return res.status(200).json({ updated: true, id: batchId, status });
      } catch (error) {
        if (isFirestorePermissionError(error)) {
          try {
            const idToken = req.rawIdToken!;
            const snap = await fsRestGetDoc<Batch>('batches', batchId, idToken);
            if (!snap.exists) {
              return res.status(404).json({ error: 'Batch not found.' });
            }
            await fsRestUpdateDoc(
              'batches',
              batchId,
              { status, isPublished: status === 'published' },
              ['updatedAt'],
              idToken
            );
            return res.status(200).json({ updated: true, id: batchId, status });
          } catch (restError) {
            console.error('Admin update batch status REST failed:', restError);
            return res.status(500).json({ error: 'Unable to update batch status.' });
          }
        }
        console.error('Admin update batch status failed:', error);
        return res.status(500).json({ error: 'Unable to update batch status.' });
      }
    }
  );

  app.get(
    '/api/admin/batch-enrollments',
    verifyBearerToken,
    requireAdminRole,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const db = getAdminDatabase();
        const snap = await db.collection('batchEnrollments').get();
        const enrollments = snap.docs.map((d) => ({
          ...(d.data() as BatchEnrollment),
          id: d.id,
        }));
        return res.status(200).json({ enrollments });
      } catch (error) {
        if (isFirestorePermissionError(error)) {
          try {
            const enrollments = await fsRestListCollection<BatchEnrollment>(
              'batchEnrollments',
              req.rawIdToken!
            );
            return res.status(200).json({ enrollments });
          } catch (restError) {
            console.error('Admin batch enrollments REST fetch failed:', restError);
            return res.status(500).json({ error: 'Unable to load batch enrollments.' });
          }
        }
        console.error('Admin batch enrollments fetch failed:', error);
        return res.status(500).json({ error: 'Unable to load batch enrollments.' });
      }
    }
  );

  app.post(
    '/api/admin/batch-enrollments/grant',
    verifyBearerToken,
    requireAdminRole,
    async (req: AuthenticatedRequest, res: Response) => {
      const userId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
      const batchId = typeof req.body?.batchId === 'string' ? req.body.batchId.trim() : '';
      const notes =
        typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 500) : '';
      if (!isValidFirestoreId(userId) || !isValidFirestoreId(batchId)) {
        return res.status(400).json({ error: 'Valid userId and batchId are required.' });
      }
      const enrollmentId = `${userId}_${batchId}`;
      try {
        const db = getAdminDatabase();
        const [userSnap, batchSnap] = await Promise.all([
          db.collection('users').doc(userId).get(),
          db.collection('batches').doc(batchId).get(),
        ]);
        if (!userSnap.exists) return res.status(404).json({ error: 'Student account not found.' });
        if (!batchSnap.exists) return res.status(404).json({ error: 'Target batch not found.' });
        const batch = batchSnap.data() as Batch;

        const ref = db.collection('batchEnrollments').doc(enrollmentId);
        const existingSnap = await ref.get();
        const now = FieldValue.serverTimestamp();

        if (existingSnap.exists) {
          await ref.update({
            status: 'active',
            accessSource: 'admin_manual',
            grantedByAdminUid: req.authUser!.uid,
            notes,
            updatedAt: now,
          });
        } else {
          await ref.create({
            id: enrollmentId,
            userId,
            batchId,
            examinationId: batch.examinationId,
            courseId: batch.courseId,
            status: 'active',
            accessSource: 'admin_manual',
            grantedByAdminUid: req.authUser!.uid,
            notes,
            enrolledAt: now,
            updatedAt: now,
          });
        }
        return res.status(200).json({ granted: true, enrollmentId });
      } catch (error) {
        if (isFirestorePermissionError(error)) {
          try {
            const idToken = req.rawIdToken!;
            const [userDoc, batchDoc] = await Promise.all([
              fsRestGetDoc('users', userId, idToken),
              fsRestGetDoc<Batch>('batches', batchId, idToken),
            ]);
            if (!userDoc.exists) return res.status(404).json({ error: 'Student account not found.' });
            if (!batchDoc.exists || !batchDoc.data) {
              return res.status(404).json({ error: 'Target batch not found.' });
            }
            const batch = batchDoc.data;
            const existingDoc = await fsRestGetDoc<BatchEnrollment>(
              'batchEnrollments',
              enrollmentId,
              idToken
            );
            if (existingDoc.exists) {
              await fsRestUpdateDoc(
                'batchEnrollments',
                enrollmentId,
                {
                  status: 'active',
                  accessSource: 'admin_manual',
                  grantedByAdminUid: req.authUser!.uid,
                  notes,
                },
                ['updatedAt'],
                idToken
              );
            } else {
              await fsRestCreateDoc(
                'batchEnrollments',
                enrollmentId,
                {
                  id: enrollmentId,
                  userId,
                  batchId,
                  examinationId: batch.examinationId,
                  courseId: batch.courseId,
                  status: 'active',
                  accessSource: 'admin_manual',
                  grantedByAdminUid: req.authUser!.uid,
                  notes,
                },
                ['enrolledAt', 'updatedAt'],
                idToken
              );
            }
            return res.status(200).json({ granted: true, enrollmentId });
          } catch (restError) {
            console.error('Admin grant batch access REST failed:', restError);
            return res.status(500).json({ error: 'Unable to grant batch access.' });
          }
        }
        console.error('Admin grant batch access failed:', error);
        return res.status(500).json({ error: 'Unable to grant batch access.' });
      }
    }
  );

  app.post(
    '/api/admin/batch-enrollments/revoke',
    verifyBearerToken,
    requireAdminRole,
    async (req: AuthenticatedRequest, res: Response) => {
      const enrollmentIdRaw =
        typeof req.body?.enrollmentId === 'string' ? req.body.enrollmentId.trim() : '';
      const userId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
      const batchId = typeof req.body?.batchId === 'string' ? req.body.batchId.trim() : '';
      const enrollmentId = enrollmentIdRaw || (userId && batchId ? `${userId}_${batchId}` : '');
      const notes =
        typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 500) : '';
      if (!isValidFirestoreId(enrollmentId)) {
        return res.status(400).json({ error: 'Valid enrollmentId (or userId + batchId) is required.' });
      }
      try {
        const db = getAdminDatabase();
        const ref = db.collection('batchEnrollments').doc(enrollmentId);
        const snap = await ref.get();
        if (!snap.exists) return res.status(404).json({ error: 'Batch enrollment not found.' });
        await ref.update({
          status: 'revoked',
          revokedAt: FieldValue.serverTimestamp(),
          revokedByAdminUid: req.authUser!.uid,
          ...(notes ? { notes } : {}),
          updatedAt: FieldValue.serverTimestamp(),
        });
        return res.status(200).json({ revoked: true, enrollmentId });
      } catch (error) {
        if (isFirestorePermissionError(error)) {
          try {
            const idToken = req.rawIdToken!;
            const snap = await fsRestGetDoc<BatchEnrollment>(
              'batchEnrollments',
              enrollmentId,
              idToken
            );
            if (!snap.exists) return res.status(404).json({ error: 'Batch enrollment not found.' });
            await fsRestUpdateDoc(
              'batchEnrollments',
              enrollmentId,
              {
                status: 'revoked',
                revokedByAdminUid: req.authUser!.uid,
                ...(notes ? { notes } : {}),
              },
              ['revokedAt', 'updatedAt'],
              idToken
            );
            return res.status(200).json({ revoked: true, enrollmentId });
          } catch (restError) {
            console.error('Admin revoke batch access REST failed:', restError);
            return res.status(500).json({ error: 'Unable to revoke batch access.' });
          }
        }
        console.error('Admin revoke batch access failed:', error);
        return res.status(500).json({ error: 'Unable to revoke batch access.' });
      }
    }
  );

  app.post(
    '/api/admin/batch-enrollments/restore',
    verifyBearerToken,
    requireAdminRole,
    async (req: AuthenticatedRequest, res: Response) => {
      const enrollmentId =
        typeof req.body?.enrollmentId === 'string' ? req.body.enrollmentId.trim() : '';
      if (!isValidFirestoreId(enrollmentId)) {
        return res.status(400).json({ error: 'Valid enrollmentId is required.' });
      }
      try {
        const db = getAdminDatabase();
        const ref = db.collection('batchEnrollments').doc(enrollmentId);
        const snap = await ref.get();
        if (!snap.exists) return res.status(404).json({ error: 'Batch enrollment not found.' });
        await ref.update({
          status: 'active',
          grantedByAdminUid: req.authUser!.uid,
          updatedAt: FieldValue.serverTimestamp(),
        });
        return res.status(200).json({ restored: true, enrollmentId });
      } catch (error) {
        if (isFirestorePermissionError(error)) {
          try {
            const idToken = req.rawIdToken!;
            const snap = await fsRestGetDoc<BatchEnrollment>(
              'batchEnrollments',
              enrollmentId,
              idToken
            );
            if (!snap.exists) return res.status(404).json({ error: 'Batch enrollment not found.' });
            await fsRestUpdateDoc(
              'batchEnrollments',
              enrollmentId,
              {
                status: 'active',
                grantedByAdminUid: req.authUser!.uid,
              },
              ['updatedAt'],
              idToken
            );
            return res.status(200).json({ restored: true, enrollmentId });
          } catch (restError) {
            console.error('Admin restore batch access REST failed:', restError);
            return res.status(500).json({ error: 'Unable to restore batch access.' });
          }
        }
        console.error('Admin restore batch access failed:', error);
        return res.status(500).json({ error: 'Unable to restore batch access.' });
      }
    }
  );

  // Admin: non-destructive backfill of default pricing across existing Firestore courses
  app.post(
    '/api/admin/courses/apply-default-pricing',
    verifyBearerToken,
    requireAdminRole,
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const db = getAdminDatabase();
        const [coursesSnap, examsSnap] = await Promise.all([
          db.collection('courses').get(),
          db.collection('examinations').get(),
        ]);
        const examMap = new Map<string, Examination>();
        for (const docSnap of examsSnap.docs) {
          examMap.set(docSnap.id, { ...(docSnap.data() as Examination), id: docSnap.id });
        }

        let updatedCount = 0;
        const batch = db.batch();
        for (const docSnap of coursesSnap.docs) {
          const course = { ...(docSnap.data() as Course), id: docSnap.id };
          const exam = examMap.get(course.examinationId);
          const resolved = resolveEffectiveCoursePricing(course, exam);
          const needsUpdate =
            typeof course.isFree !== 'boolean' ||
            typeof course.priceInr !== 'number' ||
            course.currency !== 'INR';
          if (needsUpdate) {
            batch.update(docSnap.ref, {
              isFree: resolved.isFree,
              priceInr: resolved.priceInr,
              currency: 'INR',
              updatedAt: FieldValue.serverTimestamp(),
            });
            updatedCount += 1;
          }
        }
        if (updatedCount > 0) {
          await batch.commit();
        }
        return res.status(200).json({ updatedCount });
      } catch (error) {
        console.error('Apply default course pricing failed:', error);
        return res.status(500).json({ error: 'Unable to apply default course pricing.' });
      }
    }
  );

  // Admin-only legacy .doc (OLE2 binary Word) text extractor
  app.post(
    '/api/admin/bulk-questions/parse-doc',
    verifyBearerToken,
    requireAdminRole,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : 'document.doc';
        const base64 = typeof req.body?.base64 === 'string' ? req.body.base64.trim() : '';
        if (!base64) {
          return res.status(400).json({ error: 'Missing base64 file content for .doc extraction.' });
        }
        const cleanBase64 = base64.replace(/^data:[^;]+;base64,/, '');
        const buffer = Buffer.from(cleanBase64, 'base64');
        if (buffer.length === 0 || buffer.length > 15 * 1024 * 1024) {
          return res.status(400).json({ error: 'Uploaded .doc file must be between 1 byte and 15 MB.' });
        }

        const extractor = new WordExtractor();
        const extracted = await extractor.extract(buffer);
        const body = extracted.getBody({ includeHeadersAndFooters: false }) || '';
        const textboxes = typeof extracted.getTextboxes === 'function' ? extracted.getTextboxes() || '' : '';
        const combinedText = [body.trim(), textboxes.trim()].filter(Boolean).join('\n\n');

        if (!combinedText) {
          return res.status(422).json({
            error: `No readable text was found inside "${fileName}". Convert it to .docx or PDF with selectable text if it contains embedded images.`,
          });
        }

        return res.status(200).json({ fileName, text: combinedText });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unable to extract text from .doc file.';
        console.error('Admin .doc parse failed:', error);
        return res.status(422).json({
          error: `Could not read legacy .doc file (${message}). Save the file as .docx, .pdf, or .txt and retry.`,
        });
      }
    }
  );

  // Admin-only OCR endpoint for scanned / image-based PDFs (verbatim Hindi Devanagari + English text)
  app.post(
    '/api/admin/bulk-questions/ocr',
    verifyBearerToken,
    requireAdminRole,
    async (req: AuthenticatedRequest, res: Response) => {
      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        return res.status(503).json({
          code: 'OCR_UNAVAILABLE',
          error:
            'This PDF appears scanned or image-based without a readable text layer, and server OCR (GEMINI_API_KEY) is not configured. Upload a text-selectable PDF, DOCX, XLSX, CSV, or TXT file, or configure GEMINI_API_KEY in server secrets.',
        });
      }

      try {
        const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : 'document.pdf';
        const pages = Array.isArray(req.body?.pages) ? req.body.pages : [];
        const pdfBase64 = typeof req.body?.pdfBase64 === 'string' ? req.body.pdfBase64.trim() : '';

        if (pages.length === 0 && !pdfBase64) {
          return res.status(400).json({ error: 'Provide rendered PDF page images or pdfBase64 for OCR.' });
        }
        if (pages.length > 25) {
          return res.status(400).json({ error: 'OCR batch limit is 25 pages per request.' });
        }

        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: {
            headers: {
              'User-Agent': 'aistudio-build',
            },
          },
        });

        const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [];
        if (pages.length > 0) {
          for (const page of pages) {
            const pageNum = Number(page?.pageNumber) || parts.length + 1;
            const mimeType =
              typeof page?.mimeType === 'string' && /^image\/(png|jpeg|webp)$/i.test(page.mimeType)
                ? page.mimeType
                : 'image/jpeg';
            const data =
              typeof page?.imageBase64 === 'string'
                ? page.imageBase64.replace(/^data:[^;]+;base64,/, '').trim()
                : '';
            if (!data) continue;
            parts.push({ text: `--- Page ${pageNum} ---` });
            parts.push({ inlineData: { mimeType, data } });
          }
        } else if (pdfBase64) {
          const cleanPdf = pdfBase64.replace(/^data:[^;]+;base64,/, '').trim();
          const pdfBytes = Buffer.from(cleanPdf, 'base64');
          if (pdfBytes.length === 0 || pdfBytes.length > 14 * 1024 * 1024) {
            return res.status(400).json({ error: 'PDF payload for OCR must be under 14 MB.' });
          }
          parts.push({ inlineData: { mimeType: 'application/pdf', data: cleanPdf } });
        }

        if (parts.length === 0) {
          return res.status(400).json({ error: 'No valid image or PDF page data provided for OCR.' });
        }

        parts.push({
          text: [
            'Transcribe every visible question, option, answer key, explanation, exam header, year, paper name, marks, and word limit from these exam pages verbatim.',
            'Preserve Hindi Devanagari script and English text accurately in reading order.',
            'Keep question numbers (e.g., Q.1, 1., प्र. 1), option labels ((a), (b), (c), (d) or (अ), (ब), (स), (द)), marks (e.g., [10 Marks]), word limits, and page breaks.',
            'CRITICAL: Do NOT invent, guess, or fill in missing answer keys, options, years, marks, or explanations that are not actually printed on the pages.',
            'Return structured JSON matching the schema with one entry per page.',
          ].join(' '),
        });

        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: { parts },
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                pages: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      pageNumber: { type: Type.INTEGER },
                      text: { type: Type.STRING },
                    },
                    required: ['pageNumber', 'text'],
                  },
                },
              },
              required: ['pages'],
            },
          },
        });

        const rawJson = (response.text ?? '').trim();
        let parsedPages: Array<{ pageNumber: number; text: string }> = [];
        try {
          const parsed = JSON.parse(rawJson) as { pages?: Array<{ pageNumber?: unknown; text?: unknown }> };
          if (Array.isArray(parsed.pages)) {
            parsedPages = parsed.pages
              .map((p, idx) => ({
                pageNumber: Number.isInteger(p.pageNumber) ? Number(p.pageNumber) : idx + 1,
                text: typeof p.text === 'string' ? p.text.trim() : '',
              }))
              .filter((p) => p.text.length > 0);
          }
        } catch {
          if (rawJson) {
            parsedPages = [{ pageNumber: 1, text: rawJson }];
          }
        }

        if (parsedPages.length === 0) {
          return res.status(422).json({
            error: `OCR completed for "${fileName}" but detected no readable question text.`,
          });
        }

        const combinedText = parsedPages
          .map((p) => `[Page ${p.pageNumber}]\n${p.text}`)
          .join('\n\n');

        return res.status(200).json({
          fileName,
          model: 'gemini-4-hydrogen',
          pages: parsedPages,
          text: combinedText,
        });
      } catch (error) {
        console.error('Admin PDF OCR failed:', error);
        const msg = error instanceof Error ? error.message : 'OCR processing failed.';
        return res.status(502).json({
          error: `OCR failed while processing scanned PDF: ${msg}`,
        });
      }
    }
  );

  // Public contact form: persist validated inquiries in Firestore.
  app.post('/api/contact', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as ContactPayload;
    if (!isNonEmptyString(body.fullName, 2, 120)) return res.status(400).json({ error: 'Please provide your full name (2 to 120 characters).' });
    if (!isNonEmptyString(body.email, 5, 160) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim())) return res.status(400).json({ error: 'Please provide a valid email address.' });
    if (body.phone !== undefined && body.phone !== '' && !isNonEmptyString(body.phone, 7, 20)) return res.status(400).json({ error: 'Phone number must be between 7 and 20 characters.' });
    if (!isNonEmptyString(body.subject, 3, 200)) return res.status(400).json({ error: 'Please provide an inquiry subject (3 to 200 characters).' });
    if (!isNonEmptyString(body.message, 10, 3000)) return res.status(400).json({ error: 'Please enter a message of at least 10 characters.' });
    try {
      const id = randomUUID().replace(/-/g, '');
      await getAdminDatabase().collection('contactInquiries').doc(id).set({
        id, userId: 'public', fullName: body.fullName.trim(), email: body.email.trim().toLowerCase(),
        ...(typeof body.phone === 'string' && body.phone.trim() ? { phone: body.phone.trim() } : {}),
        subject: body.subject.trim(), message: body.message.trim(), status: 'new',
        createdAt: FieldValue.serverTimestamp(),
      });
      return res.status(201).json({ accepted: true, referenceId: 'INQ-' + id.slice(0, 10).toUpperCase(), message: 'Your inquiry has been saved. Please keep the reference ID.' });
    } catch (error) {
      console.error('Contact inquiry persistence failed:', error);
      return res.status(503).json({ error: 'We could not save your inquiry right now. Please try again later.' });
    }
  });

  // Student practice delivery: answer keys are never sent with the question list, and paid courses require active enrollment.
  app.get('/api/student/questions', verifyBearerToken, requireVerifiedEmail, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const db = getAdminDatabase();
      const requestedCourseId = typeof req.query.courseId === 'string' ? req.query.courseId.trim() : '';
      const requestedTopicId = typeof req.query.topicId === 'string' ? req.query.topicId.trim() : '';
      const requestedType = typeof req.query.questionType === 'string' ? req.query.questionType.trim() : '';
      const requestedYearRaw = typeof req.query.examYear === 'string' ? req.query.examYear.trim() : '';
      const requestedStage = typeof req.query.stage === 'string' ? req.query.stage.trim() : '';
      if (requestedCourseId && !/^[a-zA-Z0-9_-]{1,128}$/.test(requestedCourseId)) {
        return res.status(400).json({ error: 'Invalid course filter.' });
      }
      if (requestedTopicId && !/^[a-zA-Z0-9_-]{1,128}$/.test(requestedTopicId)) {
        return res.status(400).json({ error: 'Invalid topic filter.' });
      }
      if (requestedType && !['mcq', 'pyq', 'current_affairs'].includes(requestedType)) {
        return res.status(400).json({ error: 'Invalid question type filter.' });
      }
      let requestedYear: number | undefined;
      if (requestedYearRaw) {
        const parsedYear = Number(requestedYearRaw);
        if (!Number.isInteger(parsedYear) || parsedYear < 1950 || parsedYear > 2100) {
          return res.status(400).json({ error: 'Invalid exam year filter.' });
        }
        requestedYear = parsedYear;
      }
      if (requestedStage && !['Prelims', 'Mains', 'Screening', 'Other'].includes(requestedStage)) {
        return res.status(400).json({ error: 'Invalid exam stage filter.' });
      }

      const accessContext = await getUserAccessContext(db, req.authUser!.uid);
      const { activeCourseIds, batchAccess, subjectById, topicById } = accessContext;

      if (requestedCourseId && !activeCourseIds.has(requestedCourseId)) {
        return res.status(403).json({
          code: 'ENROLLMENT_REQUIRED',
          error: 'You must enroll in a batch or course before accessing its practice questions.',
        });
      }

      if (requestedTopicId) {
        const topicSnap = await db.collection('topics').doc(requestedTopicId).get();
        if (!topicSnap.exists || topicSnap.data()?.isPublished !== true) {
          return res.status(404).json({ error: 'Topic not found.' });
        }
        const t = topicSnap.data()!;
        const allowedTopic = hasContentAccess(
          {
            courseId: String(t.courseId || ''),
            linkedCourseIds: Array.isArray(t.linkedCourseIds) ? t.linkedCourseIds : undefined,
            subjectId: String(t.subjectId || ''),
            unitId: String(t.unitId || ''),
            chapterId: String(t.chapterId || ''),
            topicId: topicSnap.id,
          },
          accessContext.courseEnrollments,
          batchAccess,
          { subjectById, topicById }
        );
        if (!allowedTopic) {
          return res.status(403).json({
            code: 'ENROLLMENT_REQUIRED',
            error: 'Enroll in an active batch or course to unlock practice questions for this topic.',
          });
        }
      }

      const snapshot = requestedTopicId
        ? await db.collection('questions').where('topicId', '==', requestedTopicId).limit(1000).get()
        : requestedType
          ? await db.collection('questions').where('questionType', '==', requestedType).limit(1000).get()
          : await db.collection('questions').where('isPublished', '==', true).limit(1000).get();

      const extractQuestionNumberOrder = (qNum: unknown): number => {
        if (typeof qNum !== 'string') return Number.MAX_SAFE_INTEGER;
        const m = qNum.match(/\d+/);
        return m ? Number(m[0]) : Number.MAX_SAFE_INTEGER;
      };

      const filteredQuestions = snapshot.docs
        .map((document) => ({ id: document.id, ...document.data() }))
        .filter((question: any) => {
          if (question.isPublished !== true) return false;
          if (requestedTopicId && question.topicId !== requestedTopicId) return false;
          if (requestedType && question.questionType !== requestedType) return false;
          if (requestedYear !== undefined && question.examYear !== requestedYear) return false;
          if (requestedStage && question.stage !== requestedStage) return false;
          if (
            !isQuestionAccessibleWithBatch({
              question,
              context: accessContext,
              restrictedCourseId: requestedCourseId || undefined,
            })
          ) {
            return false;
          }
          if (question.questionType === 'pyq') {
            const hasVerifiedExam =
              typeof question.examName === 'string' &&
              question.examName.trim().length > 0 &&
              Number.isInteger(question.examYear);
            const blockedVerification = ['paper_only_no_key', 'key_only_no_paper', 'unverified'].includes(
              String(question.verificationStatus || '')
            );
            if (question.isVerified === false || !hasVerifiedExam || blockedVerification) {
              return false;
            }
          }
          return true;
        });

      if (requestedType === 'pyq') {
        filteredQuestions.sort((a: any, b: any) => {
          const yearDiff = (Number(b.examYear) || 0) - (Number(a.examYear) || 0);
          if (yearDiff !== 0) return yearDiff;
          const paperCompare = String(a.paperName || '').localeCompare(String(b.paperName || ''));
          if (paperCompare !== 0) return paperCompare;
          return extractQuestionNumberOrder(a.questionNumber) - extractQuestionNumberOrder(b.questionNumber);
        });
      }

      const questions = filteredQuestions
        .slice(0, 1000)
        .map((question: any) => ({
          id: question.id,
          topicId: question.topicId,
          chapterId: question.chapterId,
          subjectId: question.subjectId,
          examinationId: question.examinationId,
          ...(typeof question.courseId === 'string' && question.courseId.trim()
            ? { courseId: question.courseId.trim() }
            : {}),
          questionType: question.questionType,
          ...(typeof question.questionFormat === 'string' && question.questionFormat.trim()
            ? { questionFormat: question.questionFormat.trim() }
            : {}),
          ...(typeof question.examCommission === 'string' && question.examCommission.trim()
            ? { examCommission: question.examCommission.trim() }
            : {}),
          ...(typeof question.stage === 'string' && question.stage.trim()
            ? { stage: question.stage.trim() }
            : {}),
          stem: question.stem,
          options: Array.isArray(question.options) ? question.options : [],
          difficulty: question.difficulty,
          ...(typeof question.examName === 'string' && question.examName.trim()
            ? { examName: question.examName.trim() }
            : {}),
          ...(Number.isInteger(question.examYear) ? { examYear: question.examYear } : {}),
          ...(typeof question.paperName === 'string' && question.paperName.trim()
            ? { paperName: question.paperName.trim() }
            : {}),
          ...(typeof question.paperNumber === 'string' && question.paperNumber.trim()
            ? { paperNumber: question.paperNumber.trim() }
            : {}),
          ...(typeof question.language === 'string' && question.language.trim()
            ? { language: question.language.trim() }
            : {}),
          ...(typeof question.recruitingAuthority === 'string' && question.recruitingAuthority.trim()
            ? { recruitingAuthority: question.recruitingAuthority.trim() }
            : {}),
          ...(typeof question.recruitmentName === 'string' && question.recruitmentName.trim()
            ? { recruitmentName: question.recruitmentName.trim() }
            : {}),
          ...(typeof question.marks === 'number' && Number.isFinite(question.marks)
            ? { marks: question.marks }
            : {}),
          ...(Number.isInteger(question.wordLimit) ? { wordLimit: question.wordLimit } : {}),
          ...(typeof question.questionNumber === 'string' && question.questionNumber.trim()
            ? { questionNumber: question.questionNumber.trim() }
            : {}),
          ...(typeof question.modelAnswer === 'string' && question.modelAnswer.trim()
            ? { modelAnswer: question.modelAnswer.trim() }
            : {}),
          ...(typeof question.sourceReference === 'string' && question.sourceReference.trim()
            ? { sourceReference: question.sourceReference.trim() }
            : {}),
          ...(typeof question.officialPaperUrl === 'string' && question.officialPaperUrl.trim()
            ? { officialPaperUrl: question.officialPaperUrl.trim() }
            : {}),
          ...(typeof question.answerKeySource === 'string' && question.answerKeySource.trim()
            ? { answerKeySource: question.answerKeySource.trim() }
            : {}),
          ...(typeof question.verificationStatus === 'string' && question.verificationStatus.trim()
            ? { verificationStatus: question.verificationStatus.trim() }
            : {}),
          ...(typeof question.disputeOrDeletionNote === 'string' && question.disputeOrDeletionNote.trim()
            ? { disputeOrDeletionNote: question.disputeOrDeletionNote.trim() }
            : {}),
          ...(typeof question.isDeletedQuestion === 'boolean'
            ? { isDeletedQuestion: question.isDeletedQuestion }
            : {}),
          ...(typeof question.isVerified === 'boolean' ? { isVerified: question.isVerified } : {}),
        }));

      return res.status(200).json({ questions });
    } catch (error) {
      const firestoreCode = typeof error === 'object' && error !== null && 'code' in error
        ? (error as { code?: unknown }).code
        : undefined;
      let databaseInfo: ReturnType<typeof getAdminDatabaseInfo> | null = null;
      try { databaseInfo = getAdminDatabaseInfo(); } catch { /* Preserve the original Firestore failure. */ }
      console.error('Unable to deliver practice questions:', {
        code: firestoreCode,
        message: error instanceof Error ? error.message : String(error),
        ...databaseInfo,
        firestoreDatabaseEnvOverride: process.env.FIRESTORE_DATABASE_ID && process.env.FIRESTORE_DATABASE_ID !== 'firebase-applet-config.json'
          ? process.env.FIRESTORE_DATABASE_ID
          : undefined,
      });
      if (firestoreCode === 5 || firestoreCode === 'not-found') {
        return res.status(503).json({
          error: 'The configured Firestore database could not be found. Verify the database ID and Firebase project in the app configuration.',
          code: 'FIRESTORE_DATABASE_NOT_FOUND',
        });
      }
      if (firestoreCode === 7 || firestoreCode === 'permission-denied') {
        return res.status(503).json({
          error: 'Firestore rejected the server Admin SDK request. The Google service identity used by this server needs Firestore data access in the configured Firebase project. Ask the project owner to verify its IAM role; do not make the questions collection public.',
          code: 'FIRESTORE_PERMISSION_DENIED',
        });
      }
      return res.status(500).json({ error: 'Unable to load practice questions. Check the server log for the Firestore error code.' });
    }
  });

  // Answer checking is server-side. The correct option is disclosed only after the student answers.
  app.post('/api/student/questions/:questionId/answer', verifyBearerToken, requireVerifiedEmail, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const questionId = String(req.params.questionId || '');
      const optionIndex = req.body?.optionIndex;
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(questionId) ||
          !Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex > 7) {
        return res.status(400).json({ error: 'Invalid question or answer selection.' });
      }

      const db = getAdminDatabase();
      const questionSnap = await db.collection('questions').doc(questionId).get();
      if (!questionSnap.exists || questionSnap.data()?.isPublished !== true) {
        return res.status(404).json({ error: 'Published question not found.' });
      }
      const question = questionSnap.data()!;

      const accessContext = await getUserAccessContext(db, req.authUser!.uid);
      if (
        !isQuestionAccessibleWithBatch({
          question: { id: questionSnap.id, ...question },
          context: accessContext,
        })
      ) {
        return res.status(403).json({
          code: 'ENROLLMENT_REQUIRED',
          error: 'Enroll in an active batch or course before checking practice answers.',
        });
      }
      if (
        question.isDeletedQuestion === true ||
        ['paper_only_no_key', 'key_only_no_paper', 'unverified'].includes(String(question.verificationStatus || ''))
      ) {
        return res.status(409).json({
          error:
            question.isDeletedQuestion === true
              ? 'This question was officially deleted by the commission in the final answer key and is excluded from scoring.'
              : 'Official answer key verification is pending for this question.',
        });
      }
      if (question.questionFormat === 'descriptive' || question.questionFormat === 'other' || !Array.isArray(question.options) || question.options.length < 2) {
        return res.status(400).json({ error: 'Descriptive or non-MCQ questions do not use option-based answer checking.' });
      }
      if (optionIndex >= question.options.length ||
          !Number.isInteger(question.correctOptionIndex) || question.correctOptionIndex < 0 ||
          question.correctOptionIndex >= question.options.length) {
        return res.status(409).json({ error: 'This question has invalid answer settings.' });
      }

      return res.status(200).json({
        correct: optionIndex === question.correctOptionIndex,
        correctOptionIndex: question.correctOptionIndex,
        explanation: typeof question.explanation === 'string' ? question.explanation : '',
      });
    } catch (error) {
      const firestoreCode = typeof error === 'object' && error !== null && 'code' in error
        ? (error as { code?: unknown }).code
        : undefined;
      console.error('Unable to check practice answer:', {
        code: firestoreCode,
        message: error instanceof Error ? error.message : String(error),
        ...(() => { try { return getAdminDatabaseInfo(); } catch { return {}; } })(),
      });
      if (firestoreCode === 7 || firestoreCode === 'permission-denied') {
        return res.status(503).json({
          error: 'Firestore rejected the server Admin SDK request. The Google service identity used by this server needs Firestore data access in the configured Firebase project.',
          code: 'FIRESTORE_PERMISSION_DENIED',
        });
      }
      return res.status(500).json({ error: 'Unable to check this answer right now.' });
    }
  });

  // Test delivery and grading happen on the trusted server. Correct answers never reach the browser.
  app.post('/api/student/tests/:testId/start', verifyBearerToken, requireVerifiedEmail, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const db = getAdminDatabase();
      const testId = String(req.params.testId || '');
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(testId)) return res.status(400).json({ error: 'Invalid test ID.' });
      const testSnap = await db.collection('tests').doc(testId).get();
      if (!testSnap.exists || testSnap.data()?.isPublished !== true) return res.status(404).json({ error: 'Test not found or not published.' });
      const test = testSnap.data()! as TestPaper;

      const accessContext = await getUserAccessContext(db, req.authUser!.uid);
      const allowedTest =
        isTestAccessibleToCourses(
          test,
          accessContext.activeCourseIds,
          accessContext.subjectById,
          accessContext.topicById
        ) ||
        hasContentAccess(
          {
            courseId: test.courseId,
            linkedCourseIds: test.linkedCourseIds,
            subjectId: test.subjectId,
            topicId: test.topicId,
            testId,
          },
          accessContext.courseEnrollments,
          accessContext.batchAccess,
          {
            subjectById: accessContext.subjectById,
            topicById: accessContext.topicById,
          }
        );

      if (!allowedTest) {
        return res.status(403).json({
          code: 'ENROLLMENT_REQUIRED',
          error: 'You must enroll in a matching batch or course before starting this test.',
        });
      }

      const durationMinutes = Number(test.durationMinutes);
      const totalMarks = Number(test.totalMarks);
      const negativeMarking = Number(test.negativeMarking ?? 0);
      const ids = Array.isArray(test.questionIds) ? test.questionIds : [];
      if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 600 ||
          !Number.isFinite(totalMarks) || totalMarks <= 0 || !Number.isFinite(negativeMarking) || negativeMarking < 0 ||
          ids.length < 1 || ids.length > 200 || ids.some((id: unknown) => typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(id))) {
        return res.status(400).json({ error: 'This test has invalid settings or question references.' });
      }
      if (new Set(ids).size !== ids.length) return res.status(400).json({ error: 'This test contains duplicate question references.' });
      const docs = await Promise.all(ids.map((id: string) => db.collection('questions').doc(id).get()));
      const questionDocs = docs.map((d) => d.exists ? d.data()! : null);
      if (questionDocs.some((q) => !q || q.isPublished !== true || !Number.isInteger(q.correctOptionIndex) || !Array.isArray(q.options) || q.options.length < 2 || q.options.length > 8 || q.options.some((option: unknown) => typeof option !== 'string'))) {
        return res.status(409).json({ error: 'This test contains an unavailable or invalid question.' });
      }
      const attemptId = randomUUID().replace(/-/g, '');
      const startedAt = FieldValue.serverTimestamp();
      const topicId = typeof test.topicId === 'string' ? test.topicId : '';
      await db.collection('testAttempts').doc(attemptId).create({
        id: attemptId, userId: req.authUser!.uid, testId,
        ...(topicId ? { topicId } : {}),
        testTitle: String(test.title ?? 'Test').slice(0, 200),
        status: 'in_progress', score: 0, totalMarks, correctCount: 0,
        incorrectCount: 0, unansweredCount: ids.length, durationSeconds: 0, durationLimitSeconds: durationMinutes * 60,
        startedAt, updatedAt: startedAt,
      });
      const questions = questionDocs.map((q: any, index: number) => ({
        id: ids[index],
        stem: q.stem,
        options: q.options,
        questionType: typeof q.questionType === 'string' ? q.questionType : 'mcq',
        ...(q.questionType === 'pyq' && typeof q.examName === 'string' && q.examName.trim()
          ? { examName: q.examName.trim() }
          : {}),
        ...(q.questionType === 'pyq' && Number.isInteger(q.examYear)
          ? { examYear: q.examYear }
          : {}),
      }));
      return res.status(200).json({ attemptId, startedAt: Date.now(), test: { id: testId, topicId, testType: test.testType, title: test.title, durationMinutes, totalMarks, negativeMarking, questionCount: ids.length }, questions });
    } catch (error) {
      console.error('Unable to start test:', error);
      return res.status(500).json({ error: 'Unable to start test attempt.' });
    }
  });

  app.post('/api/student/tests/attempts/:attemptId/submit', verifyBearerToken, requireVerifiedEmail, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const attemptId = String(req.params.attemptId || '');
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(attemptId)) return res.status(400).json({ error: 'Invalid attempt ID.' });
      const answers = req.body?.answers;
      if (!answers || typeof answers !== 'object' || Array.isArray(answers) || Object.keys(answers).length > 200 ||
          Object.values(answers).some((value) => !Number.isInteger(value) || (value as number) < 0 || (value as number) > 7)) {
        return res.status(400).json({ error: 'Invalid answer submission.' });
      }
      const db = getAdminDatabase();
      const attemptRef = db.collection('testAttempts').doc(attemptId);
      const attemptSnap = await attemptRef.get();
      if (!attemptSnap.exists) return res.status(404).json({ error: 'Attempt not found.' });
      const attempt = attemptSnap.data()!;
      if (attempt.userId !== req.authUser!.uid) return res.status(403).json({ error: 'This attempt does not belong to you.' });
      if (attempt.status !== 'in_progress') return res.status(409).json({ error: 'This attempt has already been submitted.' });
      const testSnap = await db.collection('tests').doc(attempt.testId).get();
      if (!testSnap.exists) return res.status(404).json({ error: 'Test configuration not found.' });
      const test = testSnap.data()!;
      const ids: string[] = Array.isArray(test.questionIds) ? test.questionIds : [];
      if (!ids.length || ids.length > 200) return res.status(409).json({ error: 'Test configuration is invalid.' });
      const questionDocs = await Promise.all(ids.map((id) => db.collection('questions').doc(id).get()));
      let correct = 0, incorrect = 0, unanswered = 0;
      questionDocs.forEach((snap, index) => {
        const q = snap.data();
        const selected = answers[ids[index]];
        if (!snap.exists || !q || !Number.isInteger(q.correctOptionIndex) || !Array.isArray(q.options)) throw new Error('Invalid question answer key.');
        if (selected === undefined) unanswered += 1;
        else if (selected >= q.options.length) incorrect += 1;
        else if (selected === q.correctOptionIndex) correct += 1;
        else incorrect += 1;
      });
      const startedAt = attempt.startedAt?.toDate?.();
      if (!startedAt || Number.isNaN(startedAt.getTime())) return res.status(409).json({ error: 'Attempt start time is invalid. Please contact support.' });
      const durationLimit = Number(attempt.durationLimitSeconds) || Math.max(60, Number(test.durationMinutes) * 60);
      const elapsed = Math.max(0, Math.floor((Date.now() - startedAt.getTime()) / 1000));
      const expired = elapsed > durationLimit + 10;
      // A short network grace period supports automatic client submission; late submissions score as unanswered.
      if (expired) {
        correct = 0;
        incorrect = 0;
        unanswered = ids.length;
      }
      const review = questionDocs.map((snap, index) => {
        const q = snap.data()!;
        const qId = ids[index];
        const rawSelected = answers[qId];
        const selectedIndex =
          !expired && Number.isInteger(rawSelected) && rawSelected >= 0 && rawSelected < q.options.length
            ? rawSelected
            : null;
        const isCorrect = !expired && selectedIndex !== null && selectedIndex === q.correctOptionIndex;
        return {
          questionId: qId,
          stem: String(q.stem || ''),
          options: Array.isArray(q.options) ? q.options.map((item: unknown) => String(item)) : [],
          selectedIndex,
          correctOptionIndex: q.correctOptionIndex,
          isCorrect,
          explanation: typeof q.explanation === 'string' ? q.explanation : '',
        };
      });
      const durationSeconds = Math.min(elapsed, durationLimit);
      const perQuestionMarks = ids.length ? Number(test.totalMarks) / ids.length : 0;
      const score = Math.round((correct * perQuestionMarks - incorrect * Number(test.negativeMarking || 0)) * 100) / 100;
      const result = { status: 'submitted', score, correctCount: correct, incorrectCount: incorrect, unansweredCount: unanswered,
        durationSeconds, expired, review, submittedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() };
      await db.runTransaction(async (transaction) => {
        const fresh = await transaction.get(attemptRef);
        if (!fresh.exists || fresh.data()?.userId !== req.authUser!.uid) throw new Error('Attempt not found or not owned by this user.');
        if (fresh.data()?.status !== 'in_progress') throw new Error('This attempt has already been submitted.');
        transaction.update(attemptRef, result);
      });
      return res.status(200).json({ score, correct, incorrect, unanswered, totalMarks: Number(test.totalMarks), expired, durationSeconds, review });
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('already been submitted')) return res.status(409).json({ error: message });
      if (message.includes('not owned')) return res.status(403).json({ error: message });
      console.error('Unable to grade test:', error);
      return res.status(500).json({ error: 'Unable to grade test submission.' });
    }
  });

  const httpServer = http.createServer(app);
  httpServer.on('error', (err) => {
    console.error(`HTTP server error on ${HOST}:${PORT}:`, err);
    process.exit(1);
  });

  if (!isProduction) {
    // AI Studio's reverse proxy may not expose Vite's HMR WebSocket reliably.
    // Keep HMR off by default; enable only when the environment explicitly opts in.
    const hmrDisabled = process.env.ENABLE_HMR !== 'true';
    const viteReady = import('vite').then(({ createServer: createViteServer }) =>
      createViteServer({
        server: {
          middlewareMode: true,
          hmr: hmrDisabled ? false : { server: httpServer },
          ws: hmrDisabled ? false : { server: httpServer },
          watch: hmrDisabled ? null : {},
        },
        appType: 'spa',
      })
    );

    viteReady.catch((err) => {
      console.error('Failed to initialize Vite dev middleware:', err);
      process.exit(1);
    });

    app.use(async (req, res, next) => {
      try {
        const vite = await viteReady;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    } else {
      app.get('*', (_req: Request, res: Response) => {
        res.status(503).send('Application build directory not found. Run npm run build first.');
      });
    }
  }

  httpServer.listen(PORT, HOST, () => {
    console.log(`UK Prep server running on http://${HOST}:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start UK Prep server:', err);
  process.exit(1);
});

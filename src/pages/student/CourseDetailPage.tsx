import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  ExternalLink,
  Lock,
} from 'lucide-react';
import { CourseCheckoutModal } from '../../components/student/CourseCheckoutModal';
import { SubjectCardsSection } from '../../components/student/SubjectCardsSection';
import { AppShell } from '../../components/ui/AppShell';
import { EmptyState, ErrorState, LoadingState, SuccessBanner } from '../../components/ui/StateBlocks';
import { STUDENT_NAV_ITEMS } from '../../config/navigation';
import { useAuth } from '../../context/AuthContext';
import { buildBatchContentAccessSummary } from '../../lib/batchAccess';
import { formatInr, resolveEffectiveCoursePricing } from '../../lib/coursePricing';
import {
  inferCourseCatalogueMetadata,
  isPrimaryUkpcsCourse,
  resolveCourseSyllabusStages,
} from '../../lib/govtJobsCatalogSync';
import { buildCanonicalSubjectGroups, safeSortOrder } from '../../lib/syllabusHierarchy';
import {
  enrollFreeBatch,
  fetchPublishedCollection,
  fetchStudentBatchAccessData,
  fetchStudentOwned,
  subscribePublishedCollection,
} from '../../services/firestoreService';
import {
  Batch,
  BatchEnrollment,
  Chapter,
  Course,
  CourseSyllabusVersion,
  Enrollment,
  Examination,
  LearningProgress,
  Subject,
  Topic,
  Unit,
} from '../../types/academic';

const UKPSC_PAPER_TO_SUBJECT_MAPPINGS = [
  {
    paper: 'Prelims Paper I (150)',
    subjects: 'General Studies, History, Geography, Polity, Economy, Science, Current Affairs & Uttarakhand',
  },
  {
    paper: 'Prelims Paper II (150)',
    subjects: 'CSAT (General Aptitude Test)',
  },
  {
    paper: 'Mains Paper I: General Hindi (150)',
    subjects: 'General Hindi',
  },
  {
    paper: 'Mains Paper II: Essay (150)',
    subjects: 'Essay',
  },
  {
    paper: 'Mains Paper III: GS I (200)',
    subjects: 'Art & Culture, History, Geography & Society',
  },
  {
    paper: 'Mains Paper IV: GS II (200)',
    subjects: 'Indian Polity, Governance, Social Justice & IR',
  },
  {
    paper: 'Mains Paper V: GS III (200)',
    subjects: 'Science & Tech, Economy, Environment & Security / Disaster Mgmt',
  },
  {
    paper: 'Mains Paper VI: GS IV (200)',
    subjects: 'Ethics, Integrity and Aptitude',
  },
  {
    paper: 'Mains Paper VII: GS V (200)',
    subjects: 'Uttarakhand Special (History, Culture & Society)',
  },
  {
    paper: 'Mains Paper VIII: GS VI (200)',
    subjects: 'Uttarakhand General Knowledge (Polity, Economy, Geography & Admin)',
  },
] as const;

export function CourseDetailPage() {
  const { courseId } = useParams<{ courseId: string }>();
  const { firebaseUser } = useAuth();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [exams, setExams] = useState<Examination[]>([]);
  const [courseSyllabi, setCourseSyllabi] = useState<CourseSyllabusVersion[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [isEnrolled, setIsEnrolled] = useState(false);
  const [isRevoked, setIsRevoked] = useState(false);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [batchEnrollments, setBatchEnrollments] = useState<BatchEnrollment[]>([]);
  const [enrollingFree, setEnrollingFree] = useState(false);
  const [showCheckout, setShowCheckout] = useState(false);
  const [completedTopicIds, setCompletedTopicIds] = useState<Set<string>>(new Set());

  const loadDetail = async () => {
    if (!firebaseUser || !courseId) return;
    setLoading(true);
    setError(null);
    try {
      const [crs, exms, syls, subjs, unts, chaps, tpcs, enrs, batchData, prog] =
        await Promise.all([
          fetchPublishedCollection<Course>('courses'),
          fetchPublishedCollection<Examination>('examinations'),
          fetchPublishedCollection<CourseSyllabusVersion>('courseSyllabi'),
          fetchPublishedCollection<Subject>('subjects'),
          fetchPublishedCollection<Unit>('units'),
          fetchPublishedCollection<Chapter>('chapters'),
          fetchPublishedCollection<Topic>('topics'),
          fetchStudentOwned<Enrollment>('enrollments', firebaseUser.uid),
          fetchStudentBatchAccessData(firebaseUser.uid),
          fetchStudentOwned<LearningProgress>('learningProgress', firebaseUser.uid),
        ]);

      setCourses(crs);
      setExams(exms);
      setCourseSyllabi(syls);
      setSubjects([...subjs].sort((a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder)));
      setUnits([...unts].sort((a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder)));
      setChapters([...chaps].sort((a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder)));
      setTopics([...tpcs].sort((a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder)));
      setIsEnrolled(enrs.some((e) => e.courseId === courseId && e.status === 'active'));
      setIsRevoked(enrs.some((e) => e.courseId === courseId && e.status === 'revoked'));
      setBatches(batchData.batches);
      setBatchEnrollments(batchData.batchEnrollments);
      setCompletedTopicIds(
        new Set(prog.filter((p) => p.completionStatus === 'completed').map((p) => p.topicId))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load course details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDetail();
    if (!firebaseUser || !courseId) return undefined;

    const sortByOrder = <T extends { sortOrder?: number }>(items: T[]) =>
      [...items].sort((a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder));

    const unsubCourses = subscribePublishedCollection<Course>('courses', setCourses);
    const unsubExams = subscribePublishedCollection<Examination>('examinations', setExams);
    const unsubSyllabi = subscribePublishedCollection<CourseSyllabusVersion>(
      'courseSyllabi',
      setCourseSyllabi
    );
    const unsubSubjects = subscribePublishedCollection<Subject>('subjects', (items) =>
      setSubjects(sortByOrder(items))
    );
    const unsubUnits = subscribePublishedCollection<Unit>('units', (items) =>
      setUnits(sortByOrder(items))
    );
    const unsubChapters = subscribePublishedCollection<Chapter>('chapters', (items) =>
      setChapters(sortByOrder(items))
    );
    const unsubTopics = subscribePublishedCollection<Topic>('topics', (items) =>
      setTopics(sortByOrder(items))
    );

    return () => {
      unsubCourses();
      unsubExams();
      unsubSyllabi();
      unsubSubjects();
      unsubUnits();
      unsubChapters();
      unsubTopics();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId, firebaseUser?.uid]);

  const course = useMemo(
    () => (courseId ? courses.find((c) => c.id === courseId) ?? null : null),
    [courses, courseId]
  );

  const exam = useMemo(
    () => (course ? exams.find((e) => e.id === course.examinationId) ?? null : null),
    [course, exams]
  );

  const meta = useMemo(
    () => (course ? inferCourseCatalogueMetadata(course, exam ?? undefined) : null),
    [course, exam]
  );

  const pricing = useMemo(
    () => (course ? resolveEffectiveCoursePricing(course, exam ?? undefined) : null),
    [course, exam]
  );

  const primaryUkpcs = useMemo(
    () => (course ? isPrimaryUkpcsCourse(course, exam ?? undefined) : false),
    [course, exam]
  );

  const matchingSyllabi = useMemo(() => {
    if (!course) return [];
    return courseSyllabi
      .filter((s) => s.courseId === course.id)
      .sort(
        (a, b) =>
          Number(b.isActiveVersion) - Number(a.isActiveVersion) ||
          Number(a.isArchived) - Number(b.isArchived) ||
          (b.notificationYear || '').localeCompare(a.notificationYear || '')
      );
  }, [course, courseSyllabi]);

  const activeSyllabus = useMemo(
    () =>
      matchingSyllabi.find((s) => s.isActiveVersion && !s.isArchived) ??
      matchingSyllabi.find((s) => !s.isArchived) ??
      matchingSyllabi[0] ??
      null,
    [matchingSyllabi]
  );

  const effectiveVerificationStatus =
    activeSyllabus?.verificationStatus ?? meta?.verificationStatus ?? 'pending_verification';

  const examSpecificStages = useMemo(() => {
    if (!course || primaryUkpcs) return [];
    return resolveCourseSyllabusStages(course, activeSyllabus, effectiveVerificationStatus);
  }, [course, primaryUkpcs, activeSyllabus, effectiveVerificationStatus]);

  const batchAccess = useMemo(
    () =>
      buildBatchContentAccessSummary(batches, batchEnrollments, {
        courses,
        subjects,
        units,
        chapters,
        topics,
      }),
    [batches, batchEnrollments, courses, subjects, units, chapters, topics]
  );

  const hasBatchCourseAccess = Boolean(course && batchAccess.courseIds.has(course.id));
  const hasEffectiveCourseAccess = isEnrolled || hasBatchCourseAccess;

  const lockedSubjectKeys = useMemo(() => {
    if (hasEffectiveCourseAccess || !course) return undefined;
    const groups = buildCanonicalSubjectGroups(subjects, { courseId: course.id });
    const locked = new Set<string>();
    for (const group of groups) {
      const unlockedByBatch = group.memberSubjects.some(
        (subj) =>
          batchAccess.subjectIds.has(subj.id) ||
          topics.some((t) => t.subjectId === subj.id && batchAccess.topicIds.has(t.id))
      );
      if (!unlockedByBatch) {
        locked.add(group.routeKey);
      }
    }
    return locked;
  }, [hasEffectiveCourseAccess, course, subjects, batchAccess, topics]);

  const handleEnrollFree = async () => {
    if (!firebaseUser || !course || enrollingFree) return;
    setEnrollingFree(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await enrollFreeBatch(course.id);
      setIsEnrolled(true);
      setSuccessMsg(`Enrolled in "${course.title}" successfully.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not enroll.');
    } finally {
      setEnrollingFree(false);
    }
  };

  return (
    <AppShell
      workspaceTitle="Student LMS"
      navItems={STUDENT_NAV_ITEMS}
      pageTitle={course?.title || 'Course Detail'}
      breadcrumb="UK Prep / Student / Course Detail"
      headerAction={
        <Link
          to="/student/courses"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-ink hover:underline whitespace-nowrap"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Govt Jobs Catalogue</span>
        </Link>
      }
    >
      {loading ? (
        <LoadingState label="Loading course hierarchy..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadDetail()} />
      ) : !course || !meta ? (
        <EmptyState
          title="Course not found"
          description="This course does not exist or has not been published yet."
          action={
            <Link
              to="/student/courses"
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-accent text-accent-ink hover:bg-accent-hover transition-colors"
            >
              Return to Catalogue
            </Link>
          }
        />
      ) : (
        <div className="space-y-6">
          {successMsg && <SuccessBanner message={successMsg} />}

          {/* 1. Course Header */}
          <div className="bg-panel border border-edge rounded-xl px-4 py-3 md:min-h-[56px] flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 shadow-sm">
            <div className="min-w-0 flex flex-col md:flex-row md:items-center gap-1 md:gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-base md:text-lg font-bold text-ink truncate">
                  {course.title}
                </h2>
                <span className="hidden lg:inline-flex shrink-0 text-[11px] font-medium text-ink-faint border border-edge rounded px-1.5 py-0.5">
                  {meta.authorityName} · {meta.qualificationLevel} · {course.language}
                </span>
              </div>
              {course.summary && (
                <p
                  className="text-xs text-ink-muted truncate max-w-xl"
                  title={course.summary}
                >
                  {course.summary}
                </p>
              )}
            </div>

            <div className="shrink-0 flex flex-wrap items-center gap-2.5">
              {pricing && !hasEffectiveCourseAccess && (
                <div className="flex items-baseline gap-1.5 px-2.5 py-1 rounded-lg border border-edge bg-field text-xs">
                  <span className={`font-mono font-bold ${pricing.isFree ? 'text-emerald-400' : 'text-amber-400'}`}>
                    {pricing.isFree ? 'FREE' : formatInr(pricing.payableInr)}
                  </span>
                  {pricing.hasDiscount && (
                    <span className="font-mono text-[11px] line-through text-ink-faint">
                      {formatInr(pricing.priceInr)}
                    </span>
                  )}
                </div>
              )}
              {completedTopicIds.size > 0 && hasEffectiveCourseAccess && (
                <span className="hidden md:inline text-xs font-mono text-ink-faint tabular-nums">
                  {completedTopicIds.size} topics completed overall
                </span>
              )}
              {hasEffectiveCourseAccess ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900">
                  <Check className="w-3.5 h-3.5" />
                  <span>{isEnrolled ? 'Enrolled' : 'Batch Access Active'}</span>
                </span>
              ) : isRevoked ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-lg bg-red-500/10 text-red-400 border border-red-500/40">
                  <Lock className="w-3.5 h-3.5" />
                  <span>Access Revoked</span>
                </span>
              ) : pricing?.isFree ? (
                <button
                  type="button"
                  disabled={enrollingFree}
                  onClick={() => void handleEnrollFree()}
                  className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60 transition-colors whitespace-nowrap"
                >
                  {enrollingFree ? 'Enrolling...' : 'Enroll Free'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowCheckout(true)}
                  className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-accent text-accent-ink hover:bg-accent-hover transition-colors whitespace-nowrap"
                >
                  Buy Now · {pricing ? formatInr(pricing.payableInr) : ''}
                </button>
              )}
            </div>
          </div>

          {/* 2. Official Syllabus */}
          {primaryUkpcs ? (
            <Link
              to={`/student/courses/${encodeURIComponent(course.id)}/syllabus`}
              className="group block rounded-xl border-2 border-amber-400 bg-gradient-to-r from-slate-900 to-slate-800 p-6 shadow-sm transition hover:border-amber-300 focus:outline-none focus:ring-2 focus:ring-amber-400"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="text-xs font-bold uppercase tracking-[0.16em] text-amber-300">
                    Official Syllabus
                    {matchingSyllabi.length > 0
                      ? ` · ${matchingSyllabi.length} syllabus version${matchingSyllabi.length === 1 ? '' : 's'} tracked`
                      : ''}
                  </div>
                  <h3 className="mt-2 text-xl font-bold text-white">Official UKPSC Syllabus</h3>
                  <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-200">
                    Official UKPSC Uttarakhand Combined State Civil / Upper Subordinate Services (PCS) syllabus — Preliminary Examination, all 8 compulsory Main Examination papers, Interview &amp; Examination Scheme.
                  </p>
                </div>
                <span className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-amber-400 px-4 py-2.5 text-sm font-bold text-slate-950 group-hover:bg-amber-300 whitespace-nowrap">
                  Open syllabus <ChevronRight className="h-4 w-4" />
                </span>
              </div>
            </Link>
          ) : (
            <div className="rounded-xl border border-amber-400/50 bg-panel p-5 sm:p-6 shadow-sm space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                    <span className="font-semibold text-amber-400">{meta.authorityName}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        effectiveVerificationStatus === 'verified'
                          ? 'text-emerald-400 font-semibold'
                          : 'text-amber-300 font-semibold'
                      }
                    >
                      {effectiveVerificationStatus === 'verified'
                        ? 'Official Syllabus Verified'
                        : 'Syllabus Verification Pending'}
                    </span>
                    {(activeSyllabus?.notificationNumber || meta.syllabusNotificationNo) && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-ink-faint">
                          {activeSyllabus?.notificationNumber || meta.syllabusNotificationNo}
                        </span>
                      </>
                    )}
                  </div>
                  <h3 className="text-lg sm:text-xl font-bold text-ink">
                    {activeSyllabus?.versionLabel || `${course.title} — Official Syllabus`}
                  </h3>
                  <p className="text-xs sm:text-sm text-ink-muted leading-relaxed max-w-3xl">
                    {activeSyllabus?.examPatternSummary || meta.examPatternSummary}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  {(activeSyllabus?.sourceUrl || meta.syllabusSourceUrl) && (
                    <a
                      href={activeSyllabus?.sourceUrl || meta.syllabusSourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-edge-strong bg-field px-3.5 py-2 text-xs font-medium text-ink hover:border-amber-400 whitespace-nowrap"
                    >
                      <span>Official Portal</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                  <Link
                    to={`/student/courses/${encodeURIComponent(course.id)}/syllabus`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs sm:text-sm font-bold text-accent-ink hover:bg-accent-hover whitespace-nowrap"
                  >
                    <span>Open syllabus</span>
                    <ChevronRight className="w-4 h-4" />
                  </Link>
                </div>
              </div>

              {meta.teachingQualificationNote && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200 leading-relaxed">
                  <strong>Eligibility Notice:</strong> {meta.teachingQualificationNote}
                </div>
              )}
            </div>
          )}

          {/* 3. Paper-to-Subject Mapping / Examination Structure */}
          {primaryUkpcs ? (
            <section className="bg-panel border border-edge rounded-xl p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-ink">
                    UKPSC PCS Paper-to-Subject Mapping (Prelims &amp; Mains Papers I–VIII)
                  </h3>
                  <p className="text-xs text-ink-muted">
                    Each Preliminary and Main Examination paper maps directly to its corresponding subjects below.
                  </p>
                </div>
                <Link
                  to={`/student/courses/${encodeURIComponent(course.id)}/syllabus`}
                  className="text-xs font-semibold text-amber-400 hover:underline whitespace-nowrap"
                >
                  Full unit-wise syllabus
                </Link>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
                {UKPSC_PAPER_TO_SUBJECT_MAPPINGS.map((item) => (
                  <div
                    key={item.paper}
                    className="rounded-lg border border-edge bg-field px-3 py-2.5 space-y-1"
                  >
                    <div className="font-semibold text-amber-400">{item.paper}</div>
                    <div className="text-ink-muted leading-snug">{item.subjects}</div>
                  </div>
                ))}
              </div>
            </section>
          ) : (
            examSpecificStages.length > 0 && (
              <section className="bg-panel border border-edge rounded-xl p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-ink">
                      Examination &amp; Paper Structure
                    </h3>
                    <p className="text-xs text-ink-muted">
                      Official stage-wise paper pattern and subject coverage for {course.title}.
                    </p>
                  </div>
                  <Link
                    to={`/student/courses/${encodeURIComponent(course.id)}/syllabus`}
                    className="text-xs font-semibold text-amber-400 hover:underline whitespace-nowrap"
                  >
                    Full unit-wise syllabus
                  </Link>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                  {examSpecificStages.flatMap((stage) =>
                    stage.papers.map((paper) => {
                      const unitSummary =
                        paper.units.map((u) => u.title).join(' · ') ||
                        paper.qualifyingNote ||
                        paper.mode;
                      const marksLabel =
                        paper.marks > 0 ? `${paper.marks} marks` : paper.mode;
                      const durationLabel =
                        paper.duration && paper.duration !== 'N/A'
                          ? ` · ${paper.duration}`
                          : '';
                      return (
                        <div
                          key={`${stage.id}-${paper.id}`}
                          className="rounded-lg border border-edge bg-field px-3 py-2.5 space-y-1"
                        >
                          <div className="text-[11px] font-mono text-ink-faint">
                            {stage.title}
                          </div>
                          <div className="font-semibold text-amber-400">
                            {paper.name} ({marksLabel}
                            {durationLabel})
                          </div>
                          <div className="text-ink-muted leading-snug">{unitSummary}</div>
                        </div>
                      );
                    })
                  )}
                </div>
              </section>
            )
          )}

          {/* 4. Subjects */}
          {!hasEffectiveCourseAccess && (
            <div className="rounded-xl border border-amber-400/40 bg-amber-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-ink">
                <Lock className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  {isRevoked
                    ? 'Your enrollment access for this batch was revoked by an administrator.'
                    : pricing?.isFree
                      ? 'Enroll free in UKPCS Batch 1 to unlock study notes, topic MCQs, PYQs, and assessments.'
                      : `Purchase this batch (${pricing ? formatInr(pricing.payableInr) : ''}) or join a cohort batch to unlock subject study materials, practice MCQs, and mock tests.`}
                </span>
              </div>
              {!isRevoked && pricing && (
                <button
                  type="button"
                  disabled={enrollingFree}
                  onClick={() => {
                    if (pricing.isFree) {
                      void handleEnrollFree();
                    } else {
                      setShowCheckout(true);
                    }
                  }}
                  className="rounded-lg bg-accent px-3.5 py-1.5 text-xs font-bold text-accent-ink hover:bg-accent-hover shrink-0"
                >
                  {pricing.isFree
                    ? enrollingFree
                      ? 'Enrolling...'
                      : 'Enroll Free'
                    : `Buy Now · ${formatInr(pricing.payableInr)}`}
                </button>
              )}
            </div>
          )}

          <SubjectCardsSection
            subjects={subjects}
            units={units}
            chapters={chapters}
            topics={topics}
            courseId={course.id}
            heading="Subjects"
            emptyTitle="No subjects assigned to this course yet"
            emptyDescription="Assign subjects or link shared Uttarakhand/General subjects to this course from Admin Workspace → Subject Management."
            isCourseLocked={false}
            lockedSubjectKeys={lockedSubjectKeys}
            onLockedClick={() => {
              if (isRevoked) return;
              if (pricing?.isFree) {
                void handleEnrollFree();
              } else {
                setShowCheckout(true);
              }
            }}
          />
        </div>
      )}

      {showCheckout && course && pricing && (
        <CourseCheckoutModal
          course={{ id: course.id, title: course.title, summary: course.summary }}
          pricing={pricing}
          onClose={() => setShowCheckout(false)}
          onSuccess={() => {
            setShowCheckout(false);
            setIsEnrolled(true);
            setSuccessMsg(`Payment verified! Access unlocked for "${course.title}".`);
            void loadDetail();
          }}
        />
      )}
    </AppShell>
  );
}

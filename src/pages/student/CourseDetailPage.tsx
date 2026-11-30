import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Check,
  ChevronRight,
  Clock,
  ExternalLink,
  ShieldCheck,
} from 'lucide-react';
import { SubjectCardsSection } from '../../components/student/SubjectCardsSection';
import { AppShell } from '../../components/ui/AppShell';
import { EmptyState, ErrorState, LoadingState, SuccessBanner } from '../../components/ui/StateBlocks';
import { STUDENT_NAV_ITEMS } from '../../config/navigation';
import { useAuth } from '../../context/AuthContext';
import { inferCourseCatalogueMetadata, isPrimaryUkpcsCourse } from '../../lib/govtJobsCatalogSync';
import { isTestInCourse, safeSortOrder } from '../../lib/syllabusHierarchy';
import {
  enrollInCourse,
  fetchPublishedCollection,
  fetchStudentOwned,
  subscribePublishedCollection,
} from '../../services/firestoreService';
import {
  Announcement,
  Chapter,
  Course,
  CourseSyllabusVersion,
  Enrollment,
  Examination,
  LearningProgress,
  Subject,
  TestPaper,
  Topic,
  Unit,
} from '../../types/academic';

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
  const [tests, setTests] = useState<TestPaper[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [isEnrolled, setIsEnrolled] = useState(false);
  const [completedTopicIds, setCompletedTopicIds] = useState<Set<string>>(new Set());

  const loadDetail = async () => {
    if (!firebaseUser || !courseId) return;
    setLoading(true);
    setError(null);
    try {
      const [crs, exms, syls, subjs, unts, chaps, tpcs, tsts, anns, enrs, prog] =
        await Promise.all([
          fetchPublishedCollection<Course>('courses'),
          fetchPublishedCollection<Examination>('examinations'),
          fetchPublishedCollection<CourseSyllabusVersion>('courseSyllabi'),
          fetchPublishedCollection<Subject>('subjects'),
          fetchPublishedCollection<Unit>('units'),
          fetchPublishedCollection<Chapter>('chapters'),
          fetchPublishedCollection<Topic>('topics'),
          fetchPublishedCollection<TestPaper>('tests'),
          fetchPublishedCollection<Announcement>('announcements'),
          fetchStudentOwned<Enrollment>('enrollments', firebaseUser.uid),
          fetchStudentOwned<LearningProgress>('learningProgress', firebaseUser.uid),
        ]);

      setCourses(crs);
      setExams(exms);
      setCourseSyllabi(syls);
      setSubjects([...subjs].sort((a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder)));
      setUnits([...unts].sort((a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder)));
      setChapters([...chaps].sort((a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder)));
      setTopics([...tpcs].sort((a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder)));
      setTests(tsts);
      setAnnouncements(anns);
      setIsEnrolled(enrs.some((e) => e.courseId === courseId && e.status === 'active'));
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
    const unsubTests = subscribePublishedCollection<TestPaper>('tests', setTests);
    const unsubAnns = subscribePublishedCollection<Announcement>('announcements', setAnnouncements);

    return () => {
      unsubCourses();
      unsubExams();
      unsubSyllabi();
      unsubSubjects();
      unsubUnits();
      unsubChapters();
      unsubTopics();
      unsubTests();
      unsubAnns();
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

  const courseTests = useMemo(() => {
    if (!course) return [];
    return tests.filter((t) => isTestInCourse(t, course.id));
  }, [tests, course]);

  const courseAnnouncements = useMemo(() => {
    if (!course) return [];
    return [...announcements]
      .filter((a) => a.courseId === course.id || (course.examinationId && a.examinationId === course.examinationId))
      .sort((a, b) => Number(b.isPinned) - Number(a.isPinned));
  }, [announcements, course]);

  const handleEnroll = async () => {
    if (!firebaseUser || !course) return;
    try {
      await enrollInCourse(firebaseUser.uid, course.id, course.examinationId);
      setIsEnrolled(true);
      setSuccessMsg('Enrolled in course successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not enroll.');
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

          {/* Compact Header Bar (preserves Enrolled status & UKPCS layout) */}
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

            <div className="shrink-0 flex items-center gap-2">
              {completedTopicIds.size > 0 && (
                <span className="hidden md:inline text-xs font-mono text-ink-faint tabular-nums">
                  {completedTopicIds.size} topics completed overall
                </span>
              )}
              {isEnrolled ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900">
                  <Check className="w-3.5 h-3.5" />
                  <span>Enrolled</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleEnroll()}
                  className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-accent text-accent-ink hover:bg-accent-hover transition-colors whitespace-nowrap"
                >
                  Enroll in Course
                </button>
              )}
            </div>
          </div>

          {/* Syllabus Banner */}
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
            <div className="space-y-4">
              {/* Non-UKPCS Official Syllabus & Pattern Card */}
              <div className="rounded-xl border border-amber-400/50 bg-panel p-5 sm:p-6 shadow-sm space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                      <span className="font-semibold text-amber-400">{meta.authorityName}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          (activeSyllabus?.verificationStatus ?? meta.verificationStatus) === 'verified'
                            ? 'text-emerald-400 font-semibold'
                            : 'text-amber-300 font-semibold'
                        }
                      >
                        {(activeSyllabus?.verificationStatus ?? meta.verificationStatus) === 'verified'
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
                      {activeSyllabus?.versionLabel || `${course.title} — Official Syllabus & Pattern`}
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

              {/* Overview Grid: Eligibility, Selection Process & Physical/Medical Standards */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-panel border border-edge rounded-xl p-5 space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                    Eligibility &amp; Qualification
                  </div>
                  <div className="text-xs text-ink-faint">
                    Qualification: <strong className="text-ink">{meta.qualificationLevel}</strong> · Age Limit:{' '}
                    <strong className="text-ink">{activeSyllabus?.ageLimitSummary || meta.ageLimitSummary}</strong>
                  </div>
                  <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
                    {activeSyllabus?.eligibilityDetails || meta.eligibilityDetails}
                  </p>
                </div>

                <div className="bg-panel border border-edge rounded-xl p-5 space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                    Selection Process &amp; Exam Mode
                  </div>
                  <div className="text-xs text-ink-faint">
                    Mode: <strong className="text-ink">{meta.examMode}</strong> · Department:{' '}
                    <strong className="text-ink">{meta.department}</strong>
                  </div>
                  <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
                    {activeSyllabus?.selectionProcessSummary || meta.selectionProcessSummary}
                  </p>
                </div>

                {(meta.physicalTestRequired || meta.physicalMedicalStandards || activeSyllabus?.physicalMedicalStandards) && (
                  <div className="lg:col-span-2 bg-panel border border-amber-400/40 rounded-xl p-5 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-400">
                      <ShieldCheck className="w-4 h-4" />
                      <span>Physical Standards (PST / PET) &amp; Medical Requirements (Separate from Written Exam)</span>
                    </div>
                    <p className="text-xs sm:text-sm text-ink-muted leading-relaxed whitespace-pre-wrap">
                      {activeSyllabus?.physicalMedicalStandards ||
                        meta.physicalMedicalStandards ||
                        'Physical Measurement Test (PST), Physical Efficiency Test (PET), and Medical fitness qualifying stages apply as per official notification.'}
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* UKPSC PCS Paper-to-Subject Structure (Prelims & Mains GS I–VI) */}
          {primaryUkpcs && (
            <section className="bg-panel border border-edge rounded-xl p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-ink">
                    UKPSC PCS Paper-to-Subject Mapping (Prelims &amp; Mains GS Papers I–VI)
                  </h3>
                  <p className="text-xs text-ink-muted">
                    Each Preliminary and Main Examination paper maps to dedicated subjects below without collapsing Mains GS Papers I–VI.
                  </p>
                </div>
                <Link
                  to={`/student/courses/${encodeURIComponent(course.id)}/syllabus`}
                  className="text-xs font-semibold text-amber-400 hover:underline whitespace-nowrap"
                >
                  Full unit-wise syllabus
                </Link>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                {[
                  { paper: 'Prelims Paper I (150)', subjects: 'General Studies, History, Geography, Polity, Economy, Science, Current Affairs & Uttarakhand' },
                  { paper: 'Prelims Paper II (150)', subjects: 'CSAT (General Aptitude Test)' },
                  { paper: 'Mains Paper I & II (150+150)', subjects: 'General Hindi & Essay' },
                  { paper: 'Mains GS I (200)', subjects: 'Art & Culture, History, Geography & Society' },
                  { paper: 'Mains GS II (200)', subjects: 'Indian Polity, Governance, Social Justice & IR' },
                  { paper: 'Mains GS III (200)', subjects: 'Science & Tech, Economy, Environment & Security / Disaster Mgmt' },
                  { paper: 'Mains GS IV (200)', subjects: 'Ethics, Integrity and Aptitude' },
                  { paper: 'Mains GS V & VI (200+200)', subjects: 'Uttarakhand Special & Uttarakhand General Knowledge' },
                ].map((item) => (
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
          )}

          {/* Subjects & Topics (Shared Canonical + Multi-Course Links) */}
          <SubjectCardsSection
            subjects={subjects}
            units={units}
            chapters={chapters}
            topics={topics}
            courseId={course.id}
            heading="Subjects & Study Materials"
            emptyTitle="No subjects assigned to this course yet"
            emptyDescription="Assign subjects or link shared Uttarakhand/General subjects to this course from Admin Workspace → Subject Management."
          />

          {/* Linked Mock Tests & PYQ Papers */}
          {courseTests.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-ink">
                  Mock Tests &amp; Practice Assessments ({courseTests.length})
                </h3>
                <Link
                  to="/student/tests"
                  className="text-xs font-semibold text-amber-400 hover:underline"
                >
                  View all tests
                </Link>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {courseTests.map((test) => (
                  <div
                    key={test.id}
                    className="bg-panel border border-edge rounded-xl p-5 flex flex-col justify-between gap-4"
                  >
                    <div>
                      <div className="text-[11px] font-mono text-amber-400 uppercase">
                        {test.testType.replace('_', ' ')} · {test.questionCount} Qs · {test.totalMarks} marks
                      </div>
                      <h4 className="mt-1.5 text-sm font-bold text-ink">{test.title}</h4>
                    </div>
                    <div className="flex items-center justify-between border-t border-edge pt-3 text-xs">
                      <span className="inline-flex items-center gap-1 font-mono text-ink-muted tabular-nums">
                        <Clock className="w-3.5 h-3.5 text-amber-400" />
                        {test.durationMinutes} mins
                      </span>
                      <Link
                        to={`/student/tests/${encodeURIComponent(test.id)}`}
                        className="inline-flex items-center gap-1 font-semibold text-amber-400 hover:underline whitespace-nowrap"
                      >
                        <span>Start Test</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Official Recruitment Advertisements & Commission Notices */}
          {courseAnnouncements.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-ink">
                  Recruitment Advertisements &amp; Official Notices ({courseAnnouncements.length})
                </h3>
                <Link
                  to="/student/announcements"
                  className="text-xs font-semibold text-amber-400 hover:underline"
                >
                  All announcements
                </Link>
              </div>
              <div className="bg-panel border border-edge rounded-xl divide-y divide-edge">
                {courseAnnouncements.map((item) => (
                  <article key={item.id} className="p-4 sm:p-5 space-y-2">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-amber-400 font-medium">
                      <Bell className="w-3.5 h-3.5 shrink-0" />
                      <span className="uppercase">{item.category.replace('_', ' ')}</span>
                      {item.advertisementNumber && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-ink-muted">{item.advertisementNumber}</span>
                        </>
                      )}
                      {item.vacancyCount && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-emerald-400">Vacancies: {item.vacancyCount}</span>
                        </>
                      )}
                      {item.applicationEndDate && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-ink-faint">Last Date: {item.applicationEndDate}</span>
                        </>
                      )}
                    </div>
                    <h4 className="text-sm sm:text-base font-semibold text-ink">{item.title}</h4>
                    <p className="text-xs sm:text-sm text-ink-muted leading-relaxed whitespace-pre-wrap">
                      {item.body}
                    </p>
                    {item.sourceUrl && (
                      <a
                        href={item.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 hover:underline"
                      >
                        <span>View official advertisement / portal</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </article>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </AppShell>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Bell,
  BookMarked,
  BookOpen,
  ClipboardCheck,
  ExternalLink,
  FileText,
  FolderKanban,
  TrendingUp,
} from 'lucide-react';
import { AppShell } from '../../components/ui/AppShell';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/StateBlocks';
import { STUDENT_NAV_ITEMS } from '../../config/navigation';
import { useAuth } from '../../context/AuthContext';
import {
  isBatchStudentAccessible,
  resolveBatchLearningResources,
} from '../../lib/batchAccess';
import { getActiveEnrolledCourseIds } from '../../lib/coursePricing';
import { inferCourseCatalogueMetadata } from '../../lib/govtJobsCatalogSync';
import { isSubjectInCourse, isTopicInCourse } from '../../lib/syllabusHierarchy';
import {
  fetchPublishedCollection,
  fetchStudentBatchAccessData,
  fetchStudentOwned,
  subscribePublishedBatches,
  subscribePublishedCollection,
} from '../../services/firestoreService';
import {
  Announcement,
  Batch,
  BatchEnrollment,
  Bookmark,
  Course,
  CourseSyllabusVersion,
  Enrollment,
  Examination,
  LearningProgress,
  Subject,
  TestAttempt,
  Topic,
} from '../../types/academic';

export function StudentDashboardPage() {
  const { firebaseUser, profile } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [batchEnrollments, setBatchEnrollments] = useState<BatchEnrollment[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [exams, setExams] = useState<Examination[]>([]);
  const [courseSyllabi, setCourseSyllabi] = useState<CourseSyllabusVersion[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [progress, setProgress] = useState<LearningProgress[]>([]);
  const [attempts, setAttempts] = useState<TestAttempt[]>([]);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);

  const loadDashboard = async () => {
    if (!firebaseUser) return;
    setLoading(true);
    setError(null);
    try {
      const [enr, batchData, crs, exms, syls, subjs, tpcs, prog, att, bm, ann] = await Promise.all([
        fetchStudentOwned<Enrollment>('enrollments', firebaseUser.uid),
        fetchStudentBatchAccessData(firebaseUser.uid),
        fetchPublishedCollection<Course>('courses'),
        fetchPublishedCollection<Examination>('examinations'),
        fetchPublishedCollection<CourseSyllabusVersion>('courseSyllabi'),
        fetchPublishedCollection<Subject>('subjects'),
        fetchPublishedCollection<Topic>('topics'),
        fetchStudentOwned<LearningProgress>('learningProgress', firebaseUser.uid),
        fetchStudentOwned<TestAttempt>('testAttempts', firebaseUser.uid),
        fetchStudentOwned<Bookmark>('bookmarks', firebaseUser.uid),
        fetchPublishedCollection<Announcement>('announcements'),
      ]);
      setEnrollments(enr);
      setBatches(batchData.batches);
      setBatchEnrollments(batchData.batchEnrollments);
      setCourses(crs);
      setExams(exms);
      setCourseSyllabi(syls);
      setSubjects(subjs);
      setTopics(tpcs);
      setProgress(prog);
      setAttempts(att);
      setBookmarks(bm);
      setAnnouncements(ann);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDashboard();
    if (!firebaseUser) return undefined;

    const unsubCourses = subscribePublishedCollection<Course>('courses', setCourses);
    const unsubExams = subscribePublishedCollection<Examination>('examinations', setExams);
    const unsubSyllabi = subscribePublishedCollection<CourseSyllabusVersion>(
      'courseSyllabi',
      setCourseSyllabi
    );
    const unsubSubjects = subscribePublishedCollection<Subject>('subjects', setSubjects);
    const unsubTopics = subscribePublishedCollection<Topic>('topics', setTopics);
    const unsubAnns = subscribePublishedCollection<Announcement>('announcements', setAnnouncements);
    const unsubBatches = subscribePublishedBatches((published) => {
      setBatches((prev) => {
        const merged = new Map<string, Batch>();
        for (const existing of prev) {
          if (existing.status === 'archived') merged.set(existing.id, existing);
        }
        for (const pub of published) merged.set(pub.id, pub);
        return Array.from(merged.values());
      });
    });

    return () => {
      unsubCourses();
      unsubExams();
      unsubSyllabi();
      unsubSubjects();
      unsubTopics();
      unsubAnns();
      unsubBatches();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firebaseUser?.uid]);

  const completedTopicIdSet = useMemo(
    () =>
      new Set(
        progress
          .filter((p) => p.completionStatus === 'completed')
          .map((p) => p.topicId)
      ),
    [progress]
  );

  const submittedAttempts = useMemo(
    () => attempts.filter((a) => a.status === 'submitted'),
    [attempts]
  );

  const averageTestPercent = useMemo(() => {
    if (submittedAttempts.length === 0) return null;
    const sum = submittedAttempts.reduce((acc, item) => {
      const pct = item.totalMarks > 0 ? Math.max(0, (item.score / item.totalMarks) * 100) : 0;
      return acc + pct;
    }, 0);
    return Math.round(sum / submittedAttempts.length);
  }, [submittedAttempts]);

  const examMap = useMemo(() => new Map(exams.map((e) => [e.id, e])), [exams]);
  const courseMap = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);

  const enrolledBatchCards = useMemo(() => {
    const enrollmentByBatchId = new Map(batchEnrollments.map((e) => [e.batchId, e]));
    return batches
      .filter((batch) => isBatchStudentAccessible(batch, enrollmentByBatchId.get(batch.id)))
      .map((batch) => {
        const exam = examMap.get(batch.examinationId);
        const parentCourse = courseMap.get(batch.courseId);
        const resolved = resolveBatchLearningResources(batch, {
          courses,
          subjects,
          topics,
        });
        return {
          batch,
          exam,
          parentCourse,
          subjectCount: resolved.counts.subjects,
          topicCount: resolved.counts.topics,
          testCount: batch.assignedTestIds.length,
        };
      })
      .sort(
        (a, b) =>
          b.batch.sessionYear.localeCompare(a.batch.sessionYear) ||
          a.batch.name.localeCompare(b.batch.name)
      );
  }, [batches, batchEnrollments, examMap, courseMap, courses, subjects, topics]);

  const enrolledCourseCards = useMemo(() => {
    const activeIds = getActiveEnrolledCourseIds(enrollments);
    return courses
      .filter((c) => activeIds.has(c.id))
      .map((course) => {
        const exam = examMap.get(course.examinationId);
        const meta = inferCourseCatalogueMetadata(course, exam);
        const courseSubjects = subjects.filter((s) => isSubjectInCourse(s, course.id));
        const courseSubjectIds = new Set(courseSubjects.map((s) => s.id));
        const courseTopics = topics.filter((t) => isTopicInCourse(t, course.id, courseSubjectIds));
        const completed = courseTopics.filter((t) => completedTopicIdSet.has(t.id)).length;
        const percent =
          courseTopics.length > 0 ? Math.round((completed / courseTopics.length) * 100) : 0;
        const activeSyl =
          courseSyllabi.find((s) => s.courseId === course.id && s.isActiveVersion && !s.isArchived) ??
          courseSyllabi.find((s) => s.courseId === course.id && !s.isArchived) ??
          null;
        return {
          course,
          meta,
          subjectCount: courseSubjects.length,
          topicCount: courseTopics.length,
          completedCount: completed,
          percent,
          activeSyl,
        };
      });
  }, [enrollments, courses, examMap, subjects, topics, completedTopicIdSet, courseSyllabi]);

  const sortedAnnouncements = useMemo(
    () =>
      [...announcements]
        .sort(
          (a, b) =>
            Number(b.isPinned) - Number(a.isPinned) ||
            Number(b.category === 'advertisement') - Number(a.category === 'advertisement')
        )
        .slice(0, 5),
    [announcements]
  );

  return (
    <AppShell
      workspaceTitle="Student LMS"
      navItems={STUDENT_NAV_ITEMS}
      pageTitle="Student Dashboard"
      breadcrumb="UK Prep / Student Portal"
      headerAction={
        <Link
          to="/student/courses"
          className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-accent text-accent-ink hover:bg-accent-hover transition-colors whitespace-nowrap"
        >
          Browse Government Jobs
        </Link>
      }
    >
      <div className="space-y-8">
        <div className="bg-panel border border-edge rounded-xl p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="text-xs text-ink-muted">
              Target Examination · {profile?.primaryTargetExam || profile?.targetExam || 'Uttarakhand State Services'}
            </div>
            <h2 className="mt-1 text-xl font-bold text-ink">
              Welcome, {profile?.fullName || profile?.displayName || firebaseUser?.displayName || 'Aspirant'}
            </h2>
            <p className="mt-1.5 text-sm text-ink-muted">
              Track your enrolled Uttarakhand Government Job courses, syllabus trackers, recruitment advertisements, mock performance, and saved notes.
            </p>
          </div>
          <Link
            to="/student/courses"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg border border-amber-400/60 bg-field text-amber-400 hover:bg-subtle whitespace-nowrap self-start md:self-center"
          >
            <span>Explore Govt Exams (UKPSC · UKSSSC · Police · UTET)</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {loading ? (
          <LoadingState label="Loading your academic workspace..." />
        ) : error ? (
          <ErrorState message={error} onRetry={() => void loadDashboard()} />
        ) : (
          <>
            {/* Top Metrics */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-panel border border-edge rounded-xl p-5 shadow-sm">
                <div className="flex items-center justify-between text-ink-muted text-xs font-medium">
                  <span>Courses &amp; Batches</span>
                  <BookOpen className="w-4 h-4 text-accent-text" />
                </div>
                <div className="mt-3 flex items-baseline gap-2">
                  <span className="text-2xl font-bold font-mono tabular-nums text-ink">
                    {enrolledCourseCards.length}
                  </span>
                  <span className="text-xs text-ink-faint font-mono tabular-nums">
                    courses · {enrolledBatchCards.length} batches
                  </span>
                </div>
              </div>

              <div className="bg-panel border border-edge rounded-xl p-5 shadow-sm">
                <div className="flex items-center justify-between text-ink-muted text-xs font-medium">
                  <span>Topics Completed</span>
                  <TrendingUp className="w-4 h-4 text-accent-text" />
                </div>
                <div className="mt-3 text-2xl font-bold font-mono tabular-nums text-ink">
                  {completedTopicIdSet.size}
                </div>
              </div>

              <div className="bg-panel border border-edge rounded-xl p-5 shadow-sm">
                <div className="flex items-center justify-between text-ink-muted text-xs font-medium">
                  <span>Mock Performance</span>
                  <ClipboardCheck className="w-4 h-4 text-accent-text" />
                </div>
                <div className="mt-3 flex items-baseline gap-2">
                  <span className="text-2xl font-bold font-mono tabular-nums text-ink">
                    {submittedAttempts.length}
                  </span>
                  <span className="text-xs text-ink-faint">
                    {averageTestPercent !== null ? `tests · ${averageTestPercent}% avg` : 'tests submitted'}
                  </span>
                </div>
              </div>

              <div className="bg-panel border border-edge rounded-xl p-5 shadow-sm">
                <div className="flex items-center justify-between text-ink-muted text-xs font-medium">
                  <span>Saved Notes &amp; Bookmarks</span>
                  <BookMarked className="w-4 h-4 text-accent-text" />
                </div>
                <div className="mt-3 text-2xl font-bold font-mono tabular-nums text-ink">
                  {bookmarks.length}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* My Batches + Enrolled Courses + Exam-Wise Syllabus Tracker */}
              <div className="lg:col-span-7 space-y-6">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-semibold text-ink flex items-center gap-2">
                      <FolderKanban className="w-4 h-4 text-accent-text" />
                      <span>My Batches</span>
                    </h3>
                    <Link
                      to="/student/batches"
                      className="text-xs font-medium text-accent-text hover:text-accent-hover hover:underline"
                    >
                      Browse batches
                    </Link>
                  </div>

                  {enrolledBatchCards.length === 0 ? (
                    <div className="bg-panel border border-edge rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="text-xs text-ink-muted">
                        You are not enrolled in any study batch yet. Browse published cohorts to unlock curated syllabus modules and tests.
                      </div>
                      <Link
                        to="/student/batches"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-edge-strong bg-field text-ink hover:border-amber-400 shrink-0 self-start sm:self-center"
                      >
                        <span>Explore Batches</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {enrolledBatchCards.map(
                        ({ batch, exam, parentCourse, subjectCount, topicCount, testCount }) => (
                          <div
                            key={batch.id}
                            className="bg-panel border border-edge rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm hover:border-amber-400/60 transition-colors"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                                <span className="font-semibold text-amber-400">
                                  {exam?.code || 'Exam'} · {batch.sessionYear}
                                </span>
                                {batch.status === 'archived' && (
                                  <span className="text-ink-faint">· Archived Cohort</span>
                                )}
                              </div>
                              <Link
                                to={`/student/batches/${encodeURIComponent(batch.id)}`}
                                className="mt-1 block text-sm sm:text-base font-bold text-ink hover:text-amber-400 transition-colors truncate"
                              >
                                {batch.name}
                              </Link>
                              <div className="mt-1 text-xs text-ink-faint tabular-nums">
                                {parentCourse ? `${parentCourse.title} · ` : ''}
                                {subjectCount} subjects · {topicCount} topics · {testCount} tests
                              </div>
                            </div>
                            <Link
                              to={`/student/batches/${encodeURIComponent(batch.id)}`}
                              className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink hover:bg-accent-hover whitespace-nowrap shrink-0 self-start sm:self-center"
                            >
                              <span>Open Batch</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </Link>
                          </div>
                        )
                      )}
                    </div>
                  )}
                </div>

                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-semibold text-ink">
                      My Enrolled Courses &amp; Study Progress
                    </h3>
                    <Link
                      to="/student/courses"
                      className="text-xs font-medium text-accent-text hover:text-accent-hover hover:underline"
                    >
                      All courses
                    </Link>
                  </div>

                  {enrolledCourseCards.length === 0 ? (
                    <EmptyState
                      title="No active course enrollments"
                      description="Browse the Uttarakhand Government Jobs catalogue to enroll in UKPSC, UKSSSC, Police, UTET, Forest, Medical, or Judicial courses."
                      action={
                        <Link
                          to="/student/courses"
                          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-accent text-accent-ink hover:bg-accent-hover transition-colors"
                        >
                          <span>Explore Uttarakhand Govt Jobs</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </Link>
                      }
                    />
                  ) : (
                    <div className="space-y-3">
                      {enrolledCourseCards.map(
                        ({ course, meta, subjectCount, topicCount, completedCount, percent, activeSyl }) => (
                          <div
                            key={course.id}
                            className="bg-panel border border-edge rounded-xl p-5 space-y-3 shadow-sm hover:border-amber-400/60 transition-colors"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-amber-400">
                                {meta.authorityName} · {meta.qualificationLevel}
                              </span>
                              <span
                                className={
                                  (activeSyl?.verificationStatus ?? meta.verificationStatus) ===
                                  'verified'
                                    ? 'text-emerald-400'
                                    : 'text-amber-300'
                                }
                              >
                                {(activeSyl?.verificationStatus ?? meta.verificationStatus) ===
                                'verified'
                                  ? 'Official Syllabus Verified'
                                  : 'Syllabus verification pending'}
                              </span>
                            </div>

                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div className="min-w-0">
                                <Link
                                  to={`/student/courses/${encodeURIComponent(course.id)}`}
                                  className="text-base font-bold text-ink hover:text-amber-400 transition-colors"
                                >
                                  {course.title}
                                </Link>
                                <div className="mt-1 text-xs text-ink-faint tabular-nums">
                                  {subjectCount} subjects · {topicCount} topics
                                  {activeSyl?.notificationNumber
                                    ? ` · ${activeSyl.notificationNumber}`
                                    : ''}
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <Link
                                  to={`/student/courses/${encodeURIComponent(course.id)}/syllabus`}
                                  className="inline-flex items-center gap-1 rounded-lg border border-edge-strong bg-field px-3 py-1.5 text-xs font-medium text-ink hover:border-amber-400 whitespace-nowrap"
                                >
                                  <FileText className="w-3.5 h-3.5 text-amber-400" />
                                  <span>Syllabus</span>
                                </Link>
                                <Link
                                  to={`/student/courses/${encodeURIComponent(course.id)}`}
                                  className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink hover:bg-accent-hover whitespace-nowrap"
                                >
                                  <span>Study</span>
                                  <ArrowRight className="w-3.5 h-3.5" />
                                </Link>
                              </div>
                            </div>

                            {topicCount > 0 && (
                              <div className="space-y-1">
                                <div className="flex items-center justify-between text-[11px] text-ink-faint tabular-nums">
                                  <span>
                                    {completedCount} of {topicCount} topics completed
                                  </span>
                                  <span className="font-semibold text-ink">{percent}%</span>
                                </div>
                                <div className="h-1.5 w-full rounded-full bg-subtle overflow-hidden">
                                  <div
                                    className="h-full bg-accent transition-all"
                                    style={{ width: `${percent}%` }}
                                  />
                                </div>
                              </div>
                            )}
                          </div>
                        )
                      )}
                    </div>
                  )}
                </div>

                {/* Recent Mock Attempts & Saved Bookmarks */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="bg-panel border border-edge rounded-xl p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                        Recent Mock Attempts
                      </h4>
                      <Link
                        to="/student/attempts"
                        className="text-xs text-accent-text hover:underline"
                      >
                        History
                      </Link>
                    </div>
                    {submittedAttempts.length === 0 ? (
                      <p className="text-xs text-ink-faint">
                        No tests submitted yet. Attempt a mock test from Tests &amp; Mock Exams.
                      </p>
                    ) : (
                      <div className="divide-y divide-edge text-xs">
                        {submittedAttempts.slice(0, 3).map((att) => (
                          <div key={att.id} className="py-2 flex items-center justify-between gap-2">
                            <span className="truncate text-ink">{att.testTitle}</span>
                            <span className="font-mono text-amber-400 tabular-nums shrink-0">
                              {att.score}/{att.totalMarks}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="bg-panel border border-edge rounded-xl p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                        Saved Bookmarks
                      </h4>
                      <Link
                        to="/student/bookmarks"
                        className="text-xs text-accent-text hover:underline"
                      >
                        View all
                      </Link>
                    </div>
                    {bookmarks.length === 0 ? (
                      <p className="text-xs text-ink-faint">
                        Bookmark topics or study notes while reading to access them here.
                      </p>
                    ) : (
                      <div className="divide-y divide-edge text-xs">
                        {bookmarks.slice(0, 3).map((bm) => (
                          <div key={bm.id} className="py-2">
                            <div className="truncate font-medium text-ink">{bm.title}</div>
                            {bm.subjectTitle && (
                              <div className="text-[11px] text-ink-faint truncate">
                                {bm.subjectTitle}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Upcoming Exam Notifications & Recruitment Advertisements */}
              <div className="lg:col-span-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-semibold text-ink">
                    Notifications &amp; Advertisements
                  </h3>
                  <Link
                    to="/student/announcements"
                    className="text-xs font-medium text-accent-text hover:text-accent-hover hover:underline"
                  >
                    All notices
                  </Link>
                </div>

                {sortedAnnouncements.length === 0 ? (
                  <EmptyState
                    title="No announcements published"
                    description="Official commission notices, recruitment advertisements, and syllabus updates will appear here."
                  />
                ) : (
                  <div className="bg-panel border border-edge rounded-xl divide-y divide-edge shadow-sm">
                    {sortedAnnouncements.map((item) => (
                      <div key={item.id} className="p-4 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-accent-text font-medium">
                          <Bell className="w-3.5 h-3.5 shrink-0" />
                          <span className="uppercase">{item.category.replace('_', ' ')}</span>
                          {item.isPinned && <span>· Pinned</span>}
                          {item.advertisementNumber && (
                            <span className="font-mono text-ink-faint">
                              · {item.advertisementNumber}
                            </span>
                          )}
                          {item.vacancyCount && (
                            <span className="text-emerald-400">· {item.vacancyCount} posts</span>
                          )}
                        </div>
                        <h4 className="text-sm font-semibold text-ink">{item.title}</h4>
                        <p className="text-xs text-ink-muted line-clamp-2">{item.body}</p>
                        {(item.applicationEndDate || item.examDate || item.sourceUrl) && (
                          <div className="pt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-faint">
                            <span>
                              {item.applicationEndDate
                                ? `Apply by ${item.applicationEndDate}`
                                : item.examDate
                                ? `Exam ${item.examDate}`
                                : ''}
                            </span>
                            {item.sourceUrl && (
                              <a
                                href={item.sourceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-amber-400 hover:underline font-medium"
                              >
                                <span>Official Link</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}

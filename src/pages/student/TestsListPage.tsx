import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Clock, Lock } from 'lucide-react';
import { CourseCheckoutModal } from '../../components/student/CourseCheckoutModal';
import { AppShell } from '../../components/ui/AppShell';
import { EmptyState, ErrorState, LoadingState, SuccessBanner } from '../../components/ui/StateBlocks';
import { STUDENT_NAV_ITEMS } from '../../config/navigation';
import { useAuth } from '../../context/AuthContext';
import {
  buildBatchContentAccessSummary,
  hasContentAccess,
} from '../../lib/batchAccess';
import {
  CoursePricingResolution,
  formatInr,
  getCourseIdsForTest,
  resolveEffectiveCoursePricing,
} from '../../lib/coursePricing';
import { isTestInCourse, safeSortOrder } from '../../lib/syllabusHierarchy';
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
  Course,
  Enrollment,
  Examination,
  Subject,
  TestPaper,
  TestType,
  Topic,
} from '../../types/academic';

export function TestsListPage() {
  const { firebaseUser } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tests, setTests] = useState<TestPaper[]>([]);
  const [exams, setExams] = useState<Examination[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [batchEnrollments, setBatchEnrollments] = useState<BatchEnrollment[]>([]);
  const [typeFilter, setTypeFilter] = useState<'all' | TestType>('all');
  const [courseFilter, setCourseFilter] = useState<string>('ALL');
  const [enrollingId, setEnrollingId] = useState<string | null>(null);
  const [checkoutTarget, setCheckoutTarget] = useState<{
    course: Course;
    pricing: CoursePricingResolution;
  } | null>(null);

  const loadTests = async () => {
    setLoading(true);
    setError(null);
    try {
      const [ts, ex, crs, subjs, tpcs, enrs, batchData] = await Promise.all([
        fetchPublishedCollection<TestPaper>('tests'),
        fetchPublishedCollection<Examination>('examinations'),
        fetchPublishedCollection<Course>('courses'),
        fetchPublishedCollection<Subject>('subjects'),
        fetchPublishedCollection<Topic>('topics'),
        firebaseUser ? fetchStudentOwned<Enrollment>('enrollments', firebaseUser.uid) : Promise.resolve<Enrollment[]>([]),
        firebaseUser ? fetchStudentBatchAccessData(firebaseUser.uid) : Promise.resolve({ batches: [] as Batch[], batchEnrollments: [] as BatchEnrollment[] }),
      ]);
      setTests(ts);
      setExams(ex);
      setCourses(
        [...crs]
          .filter((c) => c.status !== 'archived')
          .sort((a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder) || a.title.localeCompare(b.title))
      );
      setSubjects(subjs);
      setTopics(tpcs);
      setEnrollments(enrs);
      setBatches(batchData.batches);
      setBatchEnrollments(batchData.batchEnrollments);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load mock tests.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadTests();
    const unsubTests = subscribePublishedCollection<TestPaper>('tests', setTests);
    const unsubExams = subscribePublishedCollection<Examination>('examinations', setExams);
    const unsubCourses = subscribePublishedCollection<Course>('courses', (crs) => {
      setCourses(
        [...crs]
          .filter((c) => c.status !== 'archived')
          .sort((a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder) || a.title.localeCompare(b.title))
      );
    });
    return () => {
      unsubTests();
      unsubExams();
      unsubCourses();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firebaseUser?.uid]);

  const courseMap = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);
  const examMap = useMemo(() => new Map(exams.map((e) => [e.id, e])), [exams]);
  const subjectById = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);
  const topicById = useMemo(() => new Map(topics.map((t) => [t.id, t])), [topics]);
  const batchAccess = useMemo(
    () =>
      buildBatchContentAccessSummary(batches, batchEnrollments, {
        courses,
        subjects,
        topics,
        tests,
      }),
    [batches, batchEnrollments, courses, subjects, topics, tests]
  );

  const filtered = useMemo(
    () =>
      tests.filter((t) => {
        if (typeFilter !== 'all' && t.testType !== typeFilter) return false;
        if (courseFilter !== 'ALL' && !isTestInCourse(t, courseFilter)) return false;
        return true;
      }),
    [tests, typeFilter, courseFilter]
  );

  const handleEnrollFree = async (course: Course) => {
    setEnrollingId(course.id);
    setError(null);
    setNotice(null);
    try {
      const created = await enrollFreeBatch(course.id);
      setEnrollments((prev) => [...prev.filter((e) => e.courseId !== course.id), created]);
      setNotice(`Enrolled in "${course.title}". Tests unlocked.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to enroll in batch.');
    } finally {
      setEnrollingId(null);
    }
  };

  return (
    <AppShell
      workspaceTitle="Student LMS"
      navItems={STUDENT_NAV_ITEMS}
      pageTitle="Tests & Mock Examinations"
      breadcrumb="UK Prep / Student / Tests"
    >
      <div className="space-y-6">
        {notice && <SuccessBanner message={notice} />}

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-field border border-edge rounded-lg w-fit">
            {(
              [
                { id: 'all', label: 'All Tests' },
                { id: 'mock', label: 'Full Mock' },
                { id: 'sectional', label: 'Sectional' },
                { id: 'topic', label: 'Topic Practice' },
                { id: 'pyq', label: 'PYQ Papers' },
                { id: 'current_affairs', label: 'Current Affairs' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTypeFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  typeFilter === tab.id
                    ? 'bg-accent text-accent-ink font-semibold shadow-sm'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter tests by course"
            value={courseFilter}
            onChange={(e) => setCourseFilter(e.target.value)}
            className="rounded-lg border border-edge-strong bg-field px-3 py-2 text-xs text-ink md:w-72"
          >
            <option value="ALL">All Government Job Courses</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <LoadingState label="Loading examination test papers..." />
        ) : error ? (
          <ErrorState message={error} onRetry={() => void loadTests()} />
        ) : filtered.length === 0 ? (
          <EmptyState
            title="No published mock tests"
            description="Mock examinations, sectional tests, and previous-year question papers configured in the Admin Workspace will appear here once published."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filtered.map((test) => {
              const exam = exams.find((e) => e.id === test.examinationId);
              const candidateCourseIds = getCourseIdsForTest(test, subjectById, topicById);
              const primaryCourse =
                (test.courseId ? courseMap.get(test.courseId) : undefined) ||
                candidateCourseIds.map((cid) => courseMap.get(cid)).find(Boolean);
              const primaryExam = primaryCourse ? examMap.get(primaryCourse.examinationId) : exam;
              const pricing = primaryCourse
                ? resolveEffectiveCoursePricing(primaryCourse, primaryExam)
                : null;
              const isUnlocked = hasContentAccess(
                {
                  courseId: test.courseId,
                  linkedCourseIds: test.linkedCourseIds,
                  subjectId: test.subjectId,
                  topicId: test.topicId,
                  testId: test.id,
                },
                enrollments,
                batchAccess,
                { subjectById, topicById }
              );

              return (
                <div
                  key={test.id}
                  className="bg-panel border border-edge rounded-xl p-6 flex flex-col justify-between shadow-sm"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs text-ink-faint">
                      <span className="truncate">
                        {exam?.code || 'Exam'} · {test.testType.toUpperCase()}
                        {primaryCourse ? ` · ${primaryCourse.title}` : ''}
                      </span>
                      {!isUnlocked && pricing && (
                        <span className="inline-flex items-center gap-1 font-mono font-semibold text-amber-400 shrink-0">
                          <Lock className="w-3 h-3" />
                          <span>{pricing.isFree ? 'FREE' : formatInr(pricing.payableInr)}</span>
                        </span>
                      )}
                    </div>
                    <h2 className="mt-2 text-lg font-semibold text-ink">{test.title}</h2>
                    <div className="mt-4 grid grid-cols-3 gap-2 pt-3 border-t border-edge text-xs">
                      <div>
                        <div className="text-ink-faint">Questions</div>
                        <div className="font-mono font-semibold tabular-nums text-ink mt-0.5">
                          {test.questionCount}
                        </div>
                      </div>
                      <div>
                        <div className="text-ink-faint">Marks</div>
                        <div className="font-mono font-semibold tabular-nums text-ink mt-0.5">
                          {test.totalMarks}
                        </div>
                      </div>
                      <div>
                        <div className="text-ink-faint">Neg. Mark</div>
                        <div className="font-mono font-semibold tabular-nums text-ink mt-0.5">
                          -{test.negativeMarking}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="mt-6 pt-4 border-t border-edge flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums text-ink-muted">
                      <Clock className="w-3.5 h-3.5 text-accent-text" />
                      {test.durationMinutes} mins
                    </span>
                    {isUnlocked ? (
                      <Link
                        to={`/student/tests/${test.id}`}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-accent text-accent-ink hover:bg-accent-hover transition-colors whitespace-nowrap"
                      >
                        <span>Start Test</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    ) : primaryCourse && pricing ? (
                      pricing.isFree ? (
                        <button
                          type="button"
                          disabled={enrollingId === primaryCourse.id}
                          onClick={() => void handleEnrollFree(primaryCourse)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60 whitespace-nowrap"
                        >
                          <Lock className="w-3.5 h-3.5" />
                          <span>
                            {enrollingId === primaryCourse.id ? 'Enrolling...' : 'Enroll Free'}
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setCheckoutTarget({ course: primaryCourse, pricing })}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-accent text-accent-ink hover:bg-accent-hover whitespace-nowrap"
                        >
                          <Lock className="w-3.5 h-3.5" />
                          <span>Buy Batch · {formatInr(pricing.payableInr)}</span>
                        </button>
                      )
                    ) : (
                      <Link
                        to="/student/courses"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-edge-strong bg-field text-amber-400 hover:border-amber-400 whitespace-nowrap"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        <span>Enroll Required</span>
                      </Link>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {checkoutTarget && (
        <CourseCheckoutModal
          course={{
            id: checkoutTarget.course.id,
            title: checkoutTarget.course.title,
            summary: checkoutTarget.course.summary,
          }}
          pricing={checkoutTarget.pricing}
          onClose={() => setCheckoutTarget(null)}
          onSuccess={() => {
            setCheckoutTarget(null);
            setNotice(`Payment verified! Test access unlocked for "${checkoutTarget.course.title}".`);
            void loadTests();
          }}
        />
      )}
    </AppShell>
  );
}

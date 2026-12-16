import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Clock } from 'lucide-react';
import { CourseCheckoutModal, CourseLockPaywallCard } from '../../components/student/CourseCheckoutModal';
import { AppShell } from '../../components/ui/AppShell';
import { EmptyState, ErrorState, LoadingState, SuccessBanner } from '../../components/ui/StateBlocks';
import { TestReviewSection } from '../../components/ui/TestReviewSection';
import { STUDENT_NAV_ITEMS } from '../../config/navigation';
import { useAuth } from '../../context/AuthContext';
import {
  buildBatchContentAccessSummary,
  hasContentAccess,
} from '../../lib/batchAccess';
import {
  getCourseIdsForTest,
  resolveEffectiveCoursePricing,
} from '../../lib/coursePricing';
import {
  enrollFreeBatch,
  fetchPublishedCollection,
  fetchStudentBatchAccessData,
  fetchStudentOwned,
} from '../../services/firestoreService';
import {
  Batch,
  BatchEnrollment,
  Course,
  Enrollment,
  Examination,
  Subject,
  TestAttemptReviewItem,
  TestPaper,
  Topic,
} from '../../types/academic';

type SafeQuestion = { id: string; stem: string; options: string[] };

export function TestRunnerPage() {
  const { testId } = useParams<{ testId: string }>();
  const { firebaseUser } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [test, setTest] = useState<TestPaper | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [exams, setExams] = useState<Examination[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [batchEnrollments, setBatchEnrollments] = useState<BatchEnrollment[]>([]);
  const [enrollingFree, setEnrollingFree] = useState(false);
  const [showCheckout, setShowCheckout] = useState(false);
  const [questions, setQuestions] = useState<SafeQuestion[]>([]);
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [starting, setStarting] = useState(false);
  const [submittedResult, setSubmittedResult] = useState<{
    score: number;
    correct: number;
    incorrect: number;
    unanswered: number;
    expired?: boolean;
    durationSeconds?: number;
    review: TestAttemptReviewItem[];
  } | null>(null);

  const loadRunnerData = async () => {
    if (!testId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [tests, crs, exms, subjs, tpcs, enrs, batchData] = await Promise.all([
        fetchPublishedCollection<TestPaper>('tests'),
        fetchPublishedCollection<Course>('courses'),
        fetchPublishedCollection<Examination>('examinations'),
        fetchPublishedCollection<Subject>('subjects'),
        fetchPublishedCollection<Topic>('topics'),
        firebaseUser
          ? fetchStudentOwned<Enrollment>('enrollments', firebaseUser.uid)
          : Promise.resolve<Enrollment[]>([]),
        firebaseUser
          ? fetchStudentBatchAccessData(firebaseUser.uid)
          : Promise.resolve({ batches: [] as Batch[], batchEnrollments: [] as BatchEnrollment[] }),
      ]);
      setTest(tests.find((item) => item.id === testId) ?? null);
      setCourses(crs);
      setExams(exms);
      setSubjects(subjs);
      setTopics(tpcs);
      setEnrollments(enrs);
      setBatches(batchData.batches);
      setBatchEnrollments(batchData.batchEnrollments);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load test paper.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadRunnerData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [testId, firebaseUser?.uid]);

  const subjectById = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);
  const topicById = useMemo(() => new Map(topics.map((t) => [t.id, t])), [topics]);
  const batchAccess = useMemo(
    () =>
      buildBatchContentAccessSummary(batches, batchEnrollments, {
        courses,
        subjects,
        topics,
        tests: test ? [test] : [],
      }),
    [batches, batchEnrollments, courses, subjects, topics, test]
  );

  const hasAccess = useMemo(() => {
    if (!test) return false;
    return hasContentAccess(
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
  }, [test, enrollments, batchAccess, subjectById, topicById]);

  const unlockTargetCourse = useMemo(() => {
    if (!test) return null;
    const candidateIds = new Set(getCourseIdsForTest(test, subjectById, topicById));
    const candidates = courses.filter((c) => candidateIds.has(c.id));
    if (candidates.length === 0) return null;
    return (
      candidates.find((c) => {
        const ex = exams.find((e) => e.id === c.examinationId);
        return resolveEffectiveCoursePricing(c, ex).isFree;
      }) ?? candidates[0]
    );
  }, [test, courses, exams, subjectById, topicById]);

  const unlockTargetPricing = useMemo(() => {
    if (!unlockTargetCourse) return null;
    const ex = exams.find((e) => e.id === unlockTargetCourse.examinationId);
    return resolveEffectiveCoursePricing(unlockTargetCourse, ex);
  }, [unlockTargetCourse, exams]);

  const isTargetRevoked = Boolean(
    unlockTargetCourse &&
      enrollments.some((e) => e.courseId === unlockTargetCourse.id && e.status === 'revoked')
  );

  const handleEnrollTargetFree = async () => {
    if (!unlockTargetCourse || enrollingFree) return;
    setEnrollingFree(true);
    setError(null);
    try {
      const created = await enrollFreeBatch(unlockTargetCourse.id);
      setEnrollments((prev) => [
        ...prev.filter((e) => e.courseId !== unlockTargetCourse.id),
        created,
      ]);
      setNotice(`Enrolled in "${unlockTargetCourse.title}". You can begin your test now.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to enroll in batch.');
    } finally {
      setEnrollingFree(false);
    }
  };

  const authenticatedRequest = async (url: string, body?: unknown) => {
    if (!firebaseUser) throw new Error('Please sign in again to continue.');
    const token = await firebaseUser.getIdToken();
    const response = await fetch(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'The request could not be completed.');
    return data;
  };

  const handleBeginAttempt = async () => {
    if (!testId || !test || starting) return;
    setStarting(true);
    try {
      setError(null);
      const data = await authenticatedRequest('/api/student/tests/' + encodeURIComponent(testId) + '/start');
      setAttemptId(data.attemptId);
      setQuestions(data.questions as SafeQuestion[]);
      setAnswers({});
      setElapsedSeconds(0);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not start test attempt.'); }
    finally { setStarting(false); }
  };

  const handleSubmit = async () => {
    if (!attemptId || submitting) return;
    setSubmitting(true);
    try {
      const data = await authenticatedRequest('/api/student/tests/attempts/' + encodeURIComponent(attemptId) + '/submit', { answers });
      setSubmittedResult({
        score: data.score,
        correct: data.correct,
        incorrect: data.incorrect,
        unanswered: data.unanswered,
        expired: Boolean(data.expired),
        durationSeconds: typeof data.durationSeconds === 'number' ? data.durationSeconds : elapsedSeconds,
        review: Array.isArray(data.review) ? (data.review as TestAttemptReviewItem[]) : [],
      });
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to submit test attempt.'); }
    finally { setSubmitting(false); }
  };

  const timeLimitSeconds = Math.max(60, Number(test?.durationMinutes || 1) * 60);

  useEffect(() => {
    if (!attemptId || submittedResult) return;
    const timer = window.setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [attemptId, submittedResult]);

  useEffect(() => {
    if (attemptId && !submittedResult && !submitting && elapsedSeconds >= timeLimitSeconds) {
      void handleSubmit();
    }
  }, [attemptId, elapsedSeconds, submittedResult, submitting, timeLimitSeconds]);

  const formatClock = (secs: number) => String(Math.floor(secs / 60)).padStart(2, '0') + ':' + String(secs % 60).padStart(2, '0');

  return (
    <AppShell
      workspaceTitle="Student LMS"
      navItems={STUDENT_NAV_ITEMS}
      pageTitle={test?.title || 'Test Session'}
      breadcrumb="UK Prep / Student / Tests / Session"
      headerAction={
        <Link
          to={test?.topicId ? `/student/topics/${encodeURIComponent(test.topicId)}` : '/student/tests'}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-ink hover:underline whitespace-nowrap"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>{test?.topicId ? 'Back to Topic' : 'All Tests'}</span>
        </Link>
      }
    >
      {notice && <SuccessBanner message={notice} />}
      {loading ? (
        <LoadingState label="Preparing examination paper..." />
      ) : error && !test ? (
        <ErrorState message={error} />
      ) : !test ? (
        <EmptyState title="Test paper not found" description="This test may be unpublished or removed." />
      ) : !hasAccess ? (
        <CourseLockPaywallCard
          course={unlockTargetCourse}
          pricing={unlockTargetPricing}
          isRevoked={isTargetRevoked}
          enrollingFree={enrollingFree}
          onEnrollFree={() => void handleEnrollTargetFree()}
          onBuyNow={() => setShowCheckout(true)}
          backHref="/student/tests"
          backLabel="Back to All Tests"
          contextDescription={`Timed examination "${test.title}" belongs to ${unlockTargetCourse?.title || 'a paid batch'}. Complete enrollment or purchase to start this test.`}
        />
      ) : submittedResult ? (
        <div className="space-y-6">
          <SuccessBanner
            message={
              submittedResult.expired
                ? 'Time expired. Your saved answers were submitted and graded.'
                : 'Test attempt submitted and recorded to your Attempt History.'
            }
          />
          <div className="bg-panel border border-edge rounded-xl p-6 grid grid-cols-2 sm:grid-cols-4 gap-4 shadow-sm">
            <div>
              <div className="text-xs text-ink-faint">Score</div>
              <div className="text-2xl font-bold font-mono text-ink mt-1">
                {submittedResult.score} / {test.totalMarks}
              </div>
            </div>
            <div>
              <div className="text-xs text-ink-faint">Correct</div>
              <div className="text-2xl font-bold text-emerald-600 mt-1">{submittedResult.correct}</div>
            </div>
            <div>
              <div className="text-xs text-ink-faint">Incorrect</div>
              <div className="text-2xl font-bold text-red-600 mt-1">{submittedResult.incorrect}</div>
            </div>
            <div>
              <div className="text-xs text-ink-faint">Unanswered</div>
              <div className="text-2xl font-bold text-ink-muted mt-1">{submittedResult.unanswered}</div>
            </div>
          </div>

          <TestReviewSection
            review={submittedResult.review}
            initialFilter={submittedResult.incorrect > 0 ? 'incorrect' : 'all'}
          />

          <div className="flex flex-wrap gap-3">
            <Link to="/student/attempts" className="inline-block px-4 py-2 text-xs font-semibold rounded-lg bg-accent text-accent-ink">
              View Attempt History
            </Link>
            {test.topicId && (
              <Link
                to={`/student/topics/${encodeURIComponent(test.topicId)}`}
                className="inline-block px-4 py-2 text-xs font-semibold rounded-lg border border-edge-strong bg-panel text-ink hover:border-accent"
              >
                Return to Topic
              </Link>
            )}
          </div>
        </div>
      ) : !attemptId ? (
        <div className="bg-panel border border-edge rounded-xl p-8 max-w-2xl shadow-sm">
          {error && <ErrorState message={error} />}
          <h2 className="text-xl font-bold text-ink">{test.title}</h2>
          <p className="mt-2 text-sm text-ink-muted">
            Questions: <span className="font-mono text-ink">{test.questionCount}</span> · Duration:{' '}
            <span className="font-mono text-ink">{test.durationMinutes} minutes</span> · Total Marks:{' '}
            <span className="font-mono text-ink">{test.totalMarks}</span> · Negative Marking:{' '}
            <span className="font-mono text-ink">{test.negativeMarking}</span>
          </p>
          <button
            type="button"
            disabled={starting}
            onClick={() => void handleBeginAttempt()}
            className="mt-6 px-5 py-2.5 text-sm font-semibold rounded-lg bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60"
          >
            {starting ? 'Starting...' : 'Begin Timed Examination'}
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="bg-panel border border-edge rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 sticky top-16 z-20 shadow-sm">
            <div className="flex items-center gap-4 text-sm font-mono text-ink">
              <span className="inline-flex items-center gap-2">
                <Clock className="w-4 h-4 text-accent-text" />
                <span>Time left: {formatClock(Math.max(0, timeLimitSeconds - elapsedSeconds))}</span>
              </span>
              <span className="text-xs text-ink-muted">
                Answered: {Object.keys(answers).length}/{questions.length}
              </span>
            </div>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSubmit()}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-accent text-accent-ink disabled:opacity-60"
            >
              {submitting ? 'Submitting...' : 'Submit Examination'}
            </button>
          </div>
          {error && <ErrorState message={error} />}
          <div className="space-y-4">
            {questions.map((q, idx) => (
              <div key={q.id} className="bg-panel border border-edge rounded-xl p-6 space-y-3 shadow-sm">
                <div className="text-xs font-mono text-ink-faint">Question {idx + 1}</div>
                <p className="text-sm sm:text-base font-medium text-ink">{q.stem}</p>
                <div className="space-y-2 pt-1">
                  {q.options.map((opt, optIdx) => {
                    const selected = answers[q.id] === optIdx;
                    return (
                      <button
                        key={optIdx}
                        type="button"
                        onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: optIdx }))}
                        className={
                          'w-full text-left px-4 py-2.5 rounded-lg border text-sm transition-colors ' +
                          (selected
                            ? 'border-accent bg-accent/15 text-ink font-medium'
                            : 'border-edge-strong bg-field text-ink hover:bg-subtle')
                        }
                      >
                        <span className="font-mono text-xs mr-2 text-accent-text">
                          {String.fromCharCode(65 + optIdx)}.
                        </span>
                        {opt}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {showCheckout && unlockTargetCourse && unlockTargetPricing && (
        <CourseCheckoutModal
          course={{
            id: unlockTargetCourse.id,
            title: unlockTargetCourse.title,
            summary: unlockTargetCourse.summary,
          }}
          pricing={unlockTargetPricing}
          onClose={() => setShowCheckout(false)}
          onSuccess={() => {
            setShowCheckout(false);
            setNotice(`Payment verified! Access unlocked for "${unlockTargetCourse.title}".`);
            void loadRunnerData();
          }}
        />
      )}
    </AppShell>
  );
}

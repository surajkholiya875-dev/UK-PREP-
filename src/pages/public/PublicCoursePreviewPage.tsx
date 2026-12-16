import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  ExternalLink,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { CourseCheckoutModal } from '../../components/student/CourseCheckoutModal';
import { BrandMark } from '../../components/ui/BrandMark';
import { EmptyState, ErrorState, LoadingState, SuccessBanner } from '../../components/ui/StateBlocks';
import { ThemeToggle } from '../../components/ui/ThemeToggle';
import { useAuth } from '../../context/AuthContext';
import { formatInr, hasActiveCourseAccess } from '../../lib/coursePricing';
import {
  enrollFreeBatch,
  fetchPublicCourseOverview,
  fetchStudentOwned,
  PublicCourseOverviewResponse,
} from '../../services/firestoreService';
import { Enrollment } from '../../types/academic';

export function PublicCoursePreviewPage() {
  const { courseId } = useParams<{ courseId: string }>();
  const navigate = useNavigate();
  const { firebaseUser, needsEmailVerification, isAdmin } = useAuth();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [overview, setOverview] = useState<PublicCourseOverviewResponse | null>(null);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [enrolling, setEnrolling] = useState(false);
  const [showCheckout, setShowCheckout] = useState(false);

  const loadPreview = async () => {
    if (!courseId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchPublicCourseOverview(courseId);
      setOverview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load course details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId]);

  useEffect(() => {
    let active = true;
    const loadOwnEnrollments = async () => {
      if (!firebaseUser || needsEmailVerification || isAdmin) {
        if (active) setEnrollments([]);
        return;
      }
      try {
        const list = await fetchStudentOwned<Enrollment>('enrollments', firebaseUser.uid);
        if (active) setEnrollments(list);
      } catch {
        // Non-blocking: unauthenticated or restricted readers still view public preview cleanly
      }
    };
    void loadOwnEnrollments();
    return () => {
      active = false;
    };
  }, [firebaseUser?.uid, needsEmailVerification, isAdmin]);

  const resolvedCourseId = overview?.course.id || courseId || '';
  const isEnrolled = hasActiveCourseAccess(enrollments, resolvedCourseId);
  const isRevoked = enrollments.some(
    (e) => e.courseId === resolvedCourseId && e.status === 'revoked'
  );
  const loginRedirectPath = `/student/courses/${encodeURIComponent(resolvedCourseId)}`;

  const handleEnrollFree = async () => {
    if (!overview) return;
    if (!firebaseUser) {
      navigate(`/login?redirect=${encodeURIComponent(loginRedirectPath)}`);
      return;
    }
    if (needsEmailVerification) {
      navigate('/verify-email');
      return;
    }
    setEnrolling(true);
    setError(null);
    setNotice(null);
    try {
      const created = await enrollFreeBatch(overview.course.id);
      setEnrollments((prev) => [...prev.filter((e) => e.courseId !== overview.course.id), created]);
      setNotice(`Enrolled in "${overview.course.title}" successfully.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not enroll in free batch.');
    } finally {
      setEnrolling(false);
    }
  };

  const handleBuyClick = () => {
    if (!overview) return;
    if (!firebaseUser) {
      navigate(`/login?redirect=${encodeURIComponent(loginRedirectPath)}`);
      return;
    }
    if (needsEmailVerification) {
      navigate('/verify-email');
      return;
    }
    setShowCheckout(true);
  };

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col">
      <header className="sticky top-0 z-40 h-16 px-4 sm:px-8 border-b border-edge bg-surface/95 backdrop-blur flex items-center justify-between gap-4">
        <BrandMark to="/" />
        <div className="flex items-center gap-3">
          <ThemeToggle compact />
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-ink"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Home</span>
          </Link>
          {firebaseUser ? (
            <Link
              to={isAdmin ? '/admin/overview' : '/student/courses'}
              className="rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
            >
              Open Portal
            </Link>
          ) : (
            <Link
              to={`/login?redirect=${encodeURIComponent(loginRedirectPath)}`}
              className="rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
            >
              Sign In
            </Link>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {notice && <SuccessBanner message={notice} />}

        {loading ? (
          <LoadingState label="Loading course overview..." />
        ) : error && !overview ? (
          <ErrorState message={error} onRetry={() => void loadPreview()} />
        ) : !overview ? (
          <EmptyState
            title="Course not found"
            description="This batch is unavailable or not published."
            action={
              <Link
                to="/"
                className="rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-accent-ink"
              >
                Back to UK Prep Home
              </Link>
            }
          />
        ) : (
          <>
            {error && <ErrorState message={error} />}

            {/* Course Header + Explicit Pricing & Action (No auto-enrollment) */}
            <section className="rounded-2xl border border-edge bg-panel p-6 sm:p-8 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="space-y-2.5 max-w-3xl">
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                  <span className="text-amber-400">
                    {overview.course.authorityName || overview.examination?.code || 'Uttarakhand Exam'}
                  </span>
                  {overview.course.qualificationLevel && (
                    <>
                      <span className="text-ink-faint">·</span>
                      <span className="text-ink-muted">{overview.course.qualificationLevel}</span>
                    </>
                  )}
                  {overview.course.examMode && (
                    <>
                      <span className="text-ink-faint">·</span>
                      <span className="text-ink-muted">{overview.course.examMode}</span>
                    </>
                  )}
                  <span className="text-ink-faint">·</span>
                  <span className="text-ink-muted">{overview.course.language}</span>
                </div>

                <h1 className="text-2xl sm:text-3xl font-bold text-ink">{overview.course.title}</h1>
                {overview.course.summary && (
                  <p className="text-sm text-ink-muted leading-relaxed">{overview.course.summary}</p>
                )}
              </div>

              <div className="rounded-xl border border-edge bg-field p-5 min-w-[260px] space-y-4 shrink-0">
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-ink-faint">
                    {overview.pricing.tierLabel}
                  </div>
                  <div className="mt-1 flex items-baseline gap-2.5">
                    <span className="text-2xl font-bold font-mono text-ink">
                      {overview.pricing.isFree ? 'FREE' : formatInr(overview.pricing.payableInr)}
                    </span>
                    {overview.pricing.hasDiscount && (
                      <>
                        <span className="text-xs line-through font-mono text-ink-faint">
                          {formatInr(overview.pricing.priceInr)}
                        </span>
                        <span className="text-xs font-semibold text-emerald-400">
                          {overview.pricing.discountPercent}% OFF
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {isEnrolled ? (
                  <div className="space-y-2">
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                      <Check className="w-4 h-4" />
                      <span>Active Enrollment</span>
                    </div>
                    <Link
                      to={`/student/courses/${encodeURIComponent(overview.course.id)}`}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-xs sm:text-sm font-bold text-accent-ink hover:bg-accent-hover"
                    >
                      <span>Open Batch Study Portal</span>
                      <ArrowRight className="w-4 h-4" />
                    </Link>
                  </div>
                ) : isRevoked ? (
                  <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-400">
                    Access revoked by administrator. Contact support to restore.
                  </div>
                ) : !firebaseUser ? (
                  <div className="space-y-2">
                    <Link
                      to={`/login?redirect=${encodeURIComponent(loginRedirectPath)}`}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-xs sm:text-sm font-bold text-accent-ink hover:bg-accent-hover"
                    >
                      <span>
                        {overview.pricing.isFree
                          ? 'Sign In to Enroll Free'
                          : `Sign In & Buy Now · ${formatInr(overview.pricing.payableInr)}`}
                      </span>
                      <ArrowRight className="w-4 h-4" />
                    </Link>
                    <Link
                      to={`/register?redirect=${encodeURIComponent(loginRedirectPath)}`}
                      className="w-full inline-flex items-center justify-center rounded-lg border border-edge-strong bg-panel px-4 py-2 text-xs font-semibold text-ink hover:border-amber-400"
                    >
                      Create New Aspirant Account
                    </Link>
                  </div>
                ) : overview.pricing.isFree ? (
                  <button
                    type="button"
                    disabled={enrolling}
                    onClick={() => void handleEnrollFree()}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-xs sm:text-sm font-bold text-accent-ink hover:bg-accent-hover disabled:opacity-60"
                  >
                    <span>{enrolling ? 'Enrolling...' : 'Enroll Free'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleBuyClick}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-xs sm:text-sm font-bold text-accent-ink hover:bg-accent-hover"
                  >
                    <span>Buy Now · {formatInr(overview.pricing.payableInr)}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                )}

                <div className="flex items-center gap-1.5 text-[11px] text-ink-faint">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>
                    {overview.pricing.isFree
                      ? 'Only UKPCS Batch 1 includes free open enrollment.'
                      : 'Access activates strictly after backend payment verification.'}
                  </span>
                </div>
              </div>
            </section>

            {/* Syllabus & Examination Overview */}
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="rounded-xl border border-edge bg-panel p-5 space-y-3">
                <h2 className="text-base font-bold text-ink">Examination Pattern &amp; Syllabus</h2>
                <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
                  {overview.syllabusSummary?.examPatternSummary ||
                    overview.course.examPatternSummary ||
                    'Covers full official examination stages, unit-wise study notes, practice MCQs, and verified previous-year papers.'}
                </p>
                {overview.course.eligibilityDetails && (
                  <div className="pt-2 border-t border-edge text-xs text-ink-muted">
                    <strong className="text-ink">Eligibility: </strong>
                    {overview.course.eligibilityDetails}
                  </div>
                )}
                {overview.course.syllabusSourceUrl && (
                  <a
                    href={overview.course.syllabusSourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400 hover:underline"
                  >
                    <span>Official Commission Portal</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>

              <div className="rounded-xl border border-edge bg-panel p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-ink flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-amber-400" />
                    <span>Subjects Included ({overview.subjects.length})</span>
                  </h2>
                  {!isEnrolled && !overview.pricing.isFree && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-400">
                      <Lock className="w-3 h-3" />
                      <span>Purchase to unlock study material</span>
                    </span>
                  )}
                </div>

                {overview.subjects.length === 0 ? (
                  <p className="text-xs text-ink-muted">
                    Subject mapping will appear here once published.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {overview.subjects.map((subj) => (
                      <div
                        key={subj.id}
                        className="rounded-lg border border-edge bg-field px-3.5 py-2.5 space-y-1"
                      >
                        <div className="text-xs font-semibold text-ink">{subj.title}</div>
                        {subj.description && (
                          <div className="text-[11px] text-ink-muted line-clamp-2">
                            {subj.description}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </>
        )}
      </main>

      {showCheckout && overview && (
        <CourseCheckoutModal
          course={{
            id: overview.course.id,
            title: overview.course.title,
            summary: overview.course.summary,
          }}
          pricing={overview.pricing}
          onClose={() => setShowCheckout(false)}
          onSuccess={(paidCourseId) => {
            setShowCheckout(false);
            navigate(`/student/courses/${encodeURIComponent(paidCourseId)}`);
          }}
        />
      )}
    </div>
  );
}

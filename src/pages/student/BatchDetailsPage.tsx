import { ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  FolderKanban,
  HelpCircle,
  Lock,
  ShieldAlert,
} from 'lucide-react';
import { AppShell } from '../../components/ui/AppShell';
import { BrandMark } from '../../components/ui/BrandMark';
import { EmptyState, ErrorState, LoadingState, SuccessBanner } from '../../components/ui/StateBlocks';
import { ThemeToggle } from '../../components/ui/ThemeToggle';
import { STUDENT_NAV_ITEMS } from '../../config/navigation';
import { useAuth } from '../../context/AuthContext';
import {
  getBatchStatusDisplay,
  isBatchStudentAccessible,
  resolveBatchLearningResources,
} from '../../lib/batchAccess';
import {
  enrollInBatch,
  fetchBatchDocFromFirestore,
  fetchPublicBatchOverview,
  fetchPublishedCollection,
  fetchStudentBatchContent,
  fetchStudentOwned,
  PublicBatchOverviewResponse,
} from '../../services/firestoreService';
import {
  Batch,
  BatchEnrollment,
  Chapter,
  Course,
  Examination,
  StudyMaterial,
  Subject,
  TestPaper,
  Topic,
  Unit,
} from '../../types/academic';

type ResourceTab = 'topics' | 'materials' | 'mcqs' | 'pyqs' | 'tests';

export function BatchDetailsPage() {
  const { batchId } = useParams<{ batchId: string }>();
  const navigate = useNavigate();
  const { firebaseUser, needsEmailVerification, isAdmin } = useAuth();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [overview, setOverview] = useState<PublicBatchOverviewResponse | null>(null);
  const [batchEnrollments, setBatchEnrollments] = useState<BatchEnrollment[]>([]);
  const [enrolling, setEnrolling] = useState(false);
  const [activeTab, setActiveTab] = useState<ResourceTab>('topics');
  const [clientFallbackNotice, setClientFallbackNotice] = useState<string | null>(null);

  const buildClientFallbackOverview = useCallback(
    async (batch: Batch, isAuthenticatedReader: boolean): Promise<PublicBatchOverviewResponse> => {
      if (!isAuthenticatedReader) {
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
            isPublished: batch.isPublished,
            assignedCourseIds: batch.assignedCourseIds || [],
            assignedSubjectIds: batch.assignedSubjectIds || [],
            assignedUnitIds: batch.assignedUnitIds || [],
            assignedChapterIds: batch.assignedChapterIds || [],
            assignedTopicIds: batch.assignedTopicIds || [],
            assignedMaterialIds: batch.assignedMaterialIds || [],
            assignedQuestionIds: batch.assignedQuestionIds || [],
            assignedTestIds: batch.assignedTestIds || [],
          },
          examination: null,
          parentCourse: null,
          includedCourses: [],
          includedSubjects: [],
          resourceCounts: {
            courses: batch.assignedCourseIds?.length || 0,
            subjects: batch.assignedSubjectIds?.length || 0,
            units: batch.assignedUnitIds?.length || 0,
            chapters: batch.assignedChapterIds?.length || 0,
            topics: batch.assignedTopicIds?.length || 0,
            studyMaterials: batch.assignedMaterialIds?.length || 0,
            mcqs: 0,
            verifiedPyqs: 0,
            tests: batch.assignedTestIds?.length || 0,
          },
          topics: [],
          studyMaterials: [],
          tests: [],
          mcqs: [],
          verifiedPyqs: [],
        };
      }

      const [exms, crs, subjs, unts, chaps, tpcs, mats, tsts] = await Promise.all([
        fetchPublishedCollection<Examination>('examinations').catch(() => [] as Examination[]),
        fetchPublishedCollection<Course>('courses').catch(() => [] as Course[]),
        fetchPublishedCollection<Subject>('subjects').catch(() => [] as Subject[]),
        fetchPublishedCollection<Unit>('units').catch(() => [] as Unit[]),
        fetchPublishedCollection<Chapter>('chapters').catch(() => [] as Chapter[]),
        fetchPublishedCollection<Topic>('topics').catch(() => [] as Topic[]),
        fetchPublishedCollection<StudyMaterial>('studyMaterials').catch(() => [] as StudyMaterial[]),
        fetchPublishedCollection<TestPaper>('tests').catch(() => [] as TestPaper[]),
      ]);

      const exam = exms.find((e) => e.id === batch.examinationId) ?? null;
      const parentCourse = crs.find((c) => c.id === batch.courseId) ?? null;
      const resolved = resolveBatchLearningResources(batch, {
        courses: crs,
        subjects: subjs,
        units: unts,
        chapters: chaps,
        topics: tpcs,
        studyMaterials: mats,
        tests: tsts,
      });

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
          isPublished: batch.isPublished,
          assignedCourseIds: batch.assignedCourseIds || [],
          assignedSubjectIds: batch.assignedSubjectIds || [],
          assignedUnitIds: batch.assignedUnitIds || [],
          assignedChapterIds: batch.assignedChapterIds || [],
          assignedTopicIds: batch.assignedTopicIds || [],
          assignedMaterialIds: batch.assignedMaterialIds || [],
          assignedQuestionIds: batch.assignedQuestionIds || [],
          assignedTestIds: batch.assignedTestIds || [],
        },
        examination: exam
          ? { id: exam.id, title: exam.title, code: exam.code, category: exam.category }
          : null,
        parentCourse: parentCourse
          ? {
              id: parentCourse.id,
              title: parentCourse.title,
              slug: parentCourse.slug,
              summary: parentCourse.summary,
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
          description: s.description,
          sortOrder: s.sortOrder,
        })),
        resourceCounts: resolved.counts,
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
          estimatedMinutes: m.estimatedMinutes,
        })),
        tests: resolved.tests.map((t) => ({
          id: t.id,
          title: t.title,
          testType: t.testType,
          durationMinutes: t.durationMinutes,
          totalMarks: t.totalMarks,
          questionCount: t.questionCount,
        })),
        mcqs: [],
        verifiedPyqs: [],
      };
    },
    []
  );

  const loadBatchDetails = useCallback(async () => {
    if (!batchId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    setClientFallbackNotice(null);

    let ownEnrollments: BatchEnrollment[] = [];
    if (firebaseUser && !needsEmailVerification && !isAdmin) {
      try {
        ownEnrollments = await fetchStudentOwned<BatchEnrollment>('batchEnrollments', firebaseUser.uid);
        setBatchEnrollments(ownEnrollments);
      } catch {
        setBatchEnrollments([]);
      }
    } else {
      setBatchEnrollments([]);
    }

    const hasActiveEnrollment = ownEnrollments.some(
      (e) => e.batchId === batchId && e.status === 'active'
    );

    try {
      const data =
        hasActiveEnrollment && firebaseUser
          ? await fetchStudentBatchContent(batchId)
          : await fetchPublicBatchOverview(batchId);
      setOverview(data);
      if (data.partialOverview && !firebaseUser) {
        setClientFallbackNotice(
          'Sign in with a verified student account to inspect the full syllabus breakdown and enroll in this batch.'
        );
      }
    } catch (apiErr) {
      // Fallback to Firestore client SDK when preview Admin SDK lacks Cloud Datastore IAM
      try {
        const batchDoc = await fetchBatchDocFromFirestore(batchId);
        if (!batchDoc) {
          setOverview(null);
          setError('Batch not found or is no longer available.');
        } else {
          const fallback = await buildClientFallbackOverview(batchDoc, Boolean(firebaseUser));
          setOverview(fallback);
          if (!firebaseUser) {
            setClientFallbackNotice(
              'Sign in with a verified student account to inspect the full syllabus breakdown and enroll in this batch.'
            );
          }
        }
      } catch {
        setOverview(null);
        setError(apiErr instanceof Error ? apiErr.message : 'Unable to load batch details.');
      }
    } finally {
      setLoading(false);
    }
  }, [batchId, buildClientFallbackOverview, firebaseUser, isAdmin, needsEmailVerification]);

  useEffect(() => {
    void loadBatchDetails();
  }, [loadBatchDetails]);

  const activeEnrollment = useMemo(
    () => batchEnrollments.find((e) => e.batchId === batchId),
    [batchEnrollments, batchId]
  );
  const isEnrolled = Boolean(
    overview &&
      (isAdmin || isBatchStudentAccessible({ status: overview.batch.status }, activeEnrollment))
  );
  const isRevoked = activeEnrollment?.status === 'revoked';
  const loginRedirectPath = `/student/batches/${encodeURIComponent(batchId || '')}`;

  const handleEnroll = async () => {
    if (!overview || enrolling) return;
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
      const res = await enrollInBatch(overview.batch.id);
      if (res.enrollment) {
        setBatchEnrollments((prev) => [
          ...prev.filter((e) => e.batchId !== overview.batch.id),
          res.enrollment!,
        ]);
      } else {
        await loadBatchDetails();
      }
      setNotice(`Enrolled in "${overview.batch.name}" successfully.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not complete batch enrollment.');
    } finally {
      setEnrolling(false);
    }
  };

  const renderMainContent = () => {
    if (loading) {
      return <LoadingState label="Loading batch curriculum and resources..." />;
    }
    if (error && !overview) {
      return <ErrorState message={error} onRetry={() => void loadBatchDetails()} />;
    }
    if (!overview) {
      return (
        <EmptyState
          title="Batch not found"
          description="This academic batch may be unpublished, in draft, or removed."
          action={
            <Link
              to={firebaseUser ? '/student/batches' : '/'}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-accent text-accent-ink hover:bg-accent-hover"
            >
              {firebaseUser ? 'Browse Batches' : 'Back to Home'}
            </Link>
          }
        />
      );
    }

    const { batch, examination, parentCourse, includedCourses, includedSubjects, resourceCounts } =
      overview;
    const statusDisplay = getBatchStatusDisplay(batch.status);
    const totalQuestionsCount = Math.max(
      resourceCounts.mcqs + resourceCounts.verifiedPyqs,
      batch.assignedQuestionIds.length
    );

    return (
      <div className="space-y-6">
        {notice && <SuccessBanner message={notice} />}
        {error && <ErrorState message={error} onRetry={() => void loadBatchDetails()} />}
        {clientFallbackNotice && (
          <div className="rounded-xl border border-amber-400/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 flex items-center justify-between gap-3">
            <span>{clientFallbackNotice}</span>
            <Link
              to={`/login?redirect=${encodeURIComponent(loginRedirectPath)}`}
              className="shrink-0 rounded-lg bg-accent px-3 py-1.5 font-semibold text-accent-ink hover:bg-accent-hover"
            >
              Sign In
            </Link>
          </div>
        )}

        {/* Batch Overview Header */}
        <section className="bg-panel border border-edge rounded-xl p-6 shadow-sm space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
            <div className="space-y-2 min-w-0">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                <span className="font-semibold text-amber-400">
                  {examination ? `${examination.code} · ${examination.title}` : batch.examinationId}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-ink-muted">Session {batch.sessionYear}</span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    statusDisplay.tone === 'emerald'
                      ? 'text-emerald-400 font-semibold'
                      : 'text-ink-faint font-medium'
                  }
                >
                  {statusDisplay.label}
                </span>
              </div>

              <h1 className="text-xl sm:text-2xl font-bold text-ink">{batch.name}</h1>

              {parentCourse && (
                <div className="text-xs text-ink-muted">
                  Parent Course:{' '}
                  <span className="text-ink font-medium">{parentCourse.title}</span>
                </div>
              )}

              {batch.description && (
                <p className="text-sm text-ink-muted leading-relaxed max-w-3xl">
                  {batch.description}
                </p>
              )}

              {(batch.startDate || batch.endDate) && (
                <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-ink-faint pt-1">
                  <Calendar className="w-3.5 h-3.5 text-amber-400" />
                  <span>
                    Schedule: {batch.startDate || 'Immediate'}
                    {batch.endDate ? ` — ${batch.endDate}` : ''}
                  </span>
                </div>
              )}
            </div>

            {/* Enrollment Status & Explicit Action */}
            <div className="shrink-0 flex flex-col items-start lg:items-end gap-2">
              {isEnrolled ? (
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-400">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{isAdmin ? 'Admin Preview Access' : 'Enrolled · Access Active'}</span>
                </div>
              ) : isRevoked ? (
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2 text-xs font-semibold text-red-400">
                  <ShieldAlert className="w-4 h-4" />
                  <span>Batch Access Revoked by Admin</span>
                </div>
              ) : !firebaseUser ? (
                <Link
                  to={`/login?redirect=${encodeURIComponent(loginRedirectPath)}`}
                  className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-xs font-bold text-accent-ink hover:bg-accent-hover transition-colors"
                >
                  <span>Sign In to Enroll</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              ) : needsEmailVerification ? (
                <Link
                  to="/verify-email"
                  className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-xs font-bold text-accent-ink hover:bg-accent-hover transition-colors"
                >
                  <span>Verify Email to Enroll</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              ) : batch.status === 'published' ? (
                <button
                  type="button"
                  disabled={enrolling}
                  onClick={() => void handleEnroll()}
                  className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-xs font-bold text-accent-ink hover:bg-accent-hover disabled:opacity-60 transition-colors"
                >
                  <span>{enrolling ? 'Enrolling...' : 'Enroll in Batch'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-edge px-3.5 py-2 text-xs text-ink-faint">
                  <Lock className="w-3.5 h-3.5" />
                  <span>Enrollment Closed</span>
                </span>
              )}

              <span className="text-[11px] text-ink-faint">
                {isEnrolled
                  ? 'All included subjects, study notes, PYQs, and tests are unlocked.'
                  : isRevoked
                    ? 'Contact support or an administrator to restore cohort access.'
                    : 'Enrollment is manual — click Enroll in Batch when ready to join.'}
              </span>
            </div>
          </div>

          {/* Learning Resource Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-4 border-t border-edge">
            <div className="rounded-lg border border-edge bg-field px-3 py-2.5">
              <div className="text-[11px] text-ink-faint">Courses</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-ink">
                {resourceCounts.courses}
              </div>
            </div>
            <div className="rounded-lg border border-edge bg-field px-3 py-2.5">
              <div className="text-[11px] text-ink-faint">Subjects</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-ink">
                {resourceCounts.subjects}
              </div>
            </div>
            <div className="rounded-lg border border-edge bg-field px-3 py-2.5">
              <div className="text-[11px] text-ink-faint">Topics</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-ink">
                {resourceCounts.topics}
              </div>
            </div>
            <div className="rounded-lg border border-edge bg-field px-3 py-2.5">
              <div className="text-[11px] text-ink-faint">Study Notes</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-ink">
                {resourceCounts.studyMaterials}
              </div>
            </div>
            <div className="rounded-lg border border-edge bg-field px-3 py-2.5">
              <div className="text-[11px] text-ink-faint">MCQs &amp; PYQs</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-ink">
                {totalQuestionsCount}
              </div>
            </div>
            <div className="rounded-lg border border-edge bg-field px-3 py-2.5">
              <div className="text-[11px] text-ink-faint">Practice Tests</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-ink">
                {resourceCounts.tests}
              </div>
            </div>
          </div>
        </section>

        {/* Included Courses & Subjects */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-panel border border-edge rounded-xl p-5 space-y-3 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-ink flex items-center gap-2">
                <FolderKanban className="w-4 h-4 text-accent-text" />
                <span>Included Courses ({includedCourses.length})</span>
              </h2>
            </div>
            {includedCourses.length === 0 ? (
              <p className="text-xs text-ink-faint">
                {parentCourse
                  ? `This batch curates targeted modules under ${parentCourse.title}.`
                  : 'No full courses assigned directly — check included subjects and topics below.'}
              </p>
            ) : (
              <div className="divide-y divide-edge">
                {includedCourses.map((c) => (
                  <div key={c.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-ink truncate">{c.title}</div>
                      <div className="text-[11px] text-ink-faint">
                        {c.level} · {c.language}
                      </div>
                    </div>
                    {isEnrolled ? (
                      <Link
                        to={`/student/courses/${encodeURIComponent(c.id)}`}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 hover:underline shrink-0"
                      >
                        <span>Open Course</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] text-ink-faint shrink-0">
                        <Lock className="w-3 h-3" />
                        <span>Enroll to unlock</span>
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="bg-panel border border-edge rounded-xl p-5 space-y-3 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-ink flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-accent-text" />
                <span>Included Subjects ({includedSubjects.length})</span>
              </h2>
            </div>
            {includedSubjects.length === 0 ? (
              <p className="text-xs text-ink-faint">
                No published subjects resolved for this batch yet.
              </p>
            ) : (
              <div className="divide-y divide-edge max-h-80 overflow-y-auto pr-1">
                {includedSubjects.map((s) => (
                  <div key={s.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-ink truncate">{s.title}</div>
                      <div className="text-[11px] text-ink-faint">
                        {s.scope === 'uttarakhand' ? 'Uttarakhand Focus' : 'General Studies'}
                      </div>
                    </div>
                    {isEnrolled ? (
                      <Link
                        to={`/student/syllabus/${encodeURIComponent(s.id)}`}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 hover:underline shrink-0"
                      >
                        <span>Study Subject</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] text-ink-faint shrink-0">
                        <Lock className="w-3 h-3" />
                        <span>Locked</span>
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Available Learning Resources Explorer */}
        <section
          id="batch-resources"
          className="bg-panel border border-edge rounded-xl p-5 space-y-4 shadow-sm"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-ink">Available Learning Resources</h2>
              <p className="text-xs text-ink-muted">
                {isEnrolled
                  ? 'Click any unlocked topic, study note, or mock test below to begin studying.'
                  : 'Preview of syllabus topics, study notes, verified PYQs, and tests assigned to this batch.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 bg-field border border-edge rounded-lg">
              {(
                [
                  { id: 'topics', label: `Topics (${overview.topics.length})` },
                  { id: 'materials', label: `Notes (${overview.studyMaterials.length})` },
                  { id: 'mcqs', label: `MCQs (${overview.mcqs.length})` },
                  { id: 'pyqs', label: `Verified PYQs (${overview.verifiedPyqs.length})` },
                  { id: 'tests', label: `Tests (${overview.tests.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    activeTab === tab.id
                      ? 'bg-accent text-accent-ink font-semibold'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {activeTab === 'topics' && (
            <div className="divide-y divide-edge">
              {overview.topics.length === 0 ? (
                <p className="py-4 text-xs text-ink-faint">
                  No syllabus topics resolved in this batch preview.
                </p>
              ) : (
                overview.topics.map((topic) => (
                  <div key={topic.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0 flex items-center gap-2.5">
                      <BookOpen className="w-4 h-4 text-amber-400 shrink-0" />
                      <span className="text-sm font-medium text-ink truncate">{topic.title}</span>
                    </div>
                    {isEnrolled ? (
                      <Link
                        to={`/student/topics/${encodeURIComponent(topic.id)}`}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 hover:underline shrink-0"
                      >
                        <span>Open Topic</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs text-ink-faint shrink-0">
                        <Lock className="w-3.5 h-3.5" />
                        <span>Locked</span>
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'materials' && (
            <div className="divide-y divide-edge">
              {overview.studyMaterials.length === 0 ? (
                <p className="py-4 text-xs text-ink-faint">
                  No study materials assigned to this batch yet.
                </p>
              ) : (
                overview.studyMaterials.map((mat) => (
                  <div key={mat.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0 flex items-center gap-2.5">
                      <FileText className="w-4 h-4 text-amber-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-ink truncate">{mat.title}</div>
                        <div className="text-[11px] text-ink-faint font-mono tabular-nums">
                          {mat.materialType.replace('_', ' ')} · {mat.estimatedMinutes} min read
                        </div>
                      </div>
                    </div>
                    {isEnrolled && mat.topicId ? (
                      <Link
                        to={`/student/topics/${encodeURIComponent(mat.topicId)}`}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 hover:underline shrink-0"
                      >
                        <span>Read Notes</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs text-ink-faint shrink-0">
                        <Lock className="w-3.5 h-3.5" />
                        <span>Locked</span>
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'mcqs' && (
            <div className="divide-y divide-edge">
              {overview.mcqs.length === 0 ? (
                <p className="py-4 text-xs text-ink-faint">
                  {batch.assignedQuestionIds.length > 0
                    ? `${batch.assignedQuestionIds.length} questions linked to this batch. Open any unlocked topic to practice its MCQs and PYQs.`
                    : 'No standalone MCQs listed in this view. Open unlocked topics to practice MCQs.'}
                </p>
              ) : (
                overview.mcqs.map((q) => (
                  <div key={q.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0 flex items-start gap-2.5">
                      <HelpCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm text-ink line-clamp-2">{q.stem}</div>
                        <div className="text-[11px] text-ink-faint mt-0.5 capitalize">
                          Difficulty: {q.difficulty}
                        </div>
                      </div>
                    </div>
                    {isEnrolled && q.topicId ? (
                      <Link
                        to={`/student/topics/${encodeURIComponent(q.topicId)}`}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 hover:underline shrink-0"
                      >
                        <span>Practice</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs text-ink-faint shrink-0">
                        <Lock className="w-3.5 h-3.5" />
                        <span>Locked</span>
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'pyqs' && (
            <div className="divide-y divide-edge">
              {overview.verifiedPyqs.length === 0 ? (
                <p className="py-4 text-xs text-ink-faint">
                  No verified PYQs listed directly in this view. Open unlocked topics to practice topic PYQs.
                </p>
              ) : (
                overview.verifiedPyqs.map((q) => (
                  <div key={q.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0 flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm text-ink line-clamp-2">{q.stem}</div>
                        <div className="text-[11px] text-ink-faint font-mono tabular-nums mt-0.5">
                          {[q.examName, q.examYear, q.paperName].filter(Boolean).join(' · ') ||
                            'Verified PYQ'}
                        </div>
                      </div>
                    </div>
                    {isEnrolled && q.topicId ? (
                      <Link
                        to={`/student/topics/${encodeURIComponent(q.topicId)}`}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 hover:underline shrink-0"
                      >
                        <span>Solve PYQ</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs text-ink-faint shrink-0">
                        <Lock className="w-3.5 h-3.5" />
                        <span>Locked</span>
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'tests' && (
            <div className="divide-y divide-edge">
              {overview.tests.length === 0 ? (
                <p className="py-4 text-xs text-ink-faint">
                  No timed practice tests assigned to this batch yet.
                </p>
              ) : (
                overview.tests.map((test) => (
                  <div key={test.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0 flex items-center gap-2.5">
                      <ClipboardCheck className="w-4 h-4 text-amber-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-ink truncate">{test.title}</div>
                        <div className="text-[11px] text-ink-faint font-mono tabular-nums">
                          {test.testType.toUpperCase()} · {test.questionCount} questions ·{' '}
                          {test.totalMarks} marks · {test.durationMinutes} mins
                        </div>
                      </div>
                    </div>
                    {isEnrolled ? (
                      <Link
                        to={`/student/tests/${encodeURIComponent(test.id)}`}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink hover:bg-accent-hover shrink-0"
                      >
                        <span>Start Test</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs text-ink-faint shrink-0">
                        <Lock className="w-3.5 h-3.5" />
                        <span>Locked</span>
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </section>
      </div>
    );
  };

  const wrapLayout = (children: ReactNode) => {
    if (firebaseUser && !needsEmailVerification) {
      return (
        <AppShell
          workspaceTitle="Student LMS"
          navItems={STUDENT_NAV_ITEMS}
          pageTitle={overview?.batch.name || 'Batch Details'}
          breadcrumb="UK Prep / Student / Batches / Details"
          headerAction={
            <Link
              to="/student/batches"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-ink hover:underline whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>All Batches</span>
            </Link>
          }
        >
          {children}
        </AppShell>
      );
    }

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
            <Link
              to={`/login?redirect=${encodeURIComponent(loginRedirectPath)}`}
              className="rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-accent-ink hover:bg-accent-hover"
            >
              Sign In
            </Link>
          </div>
        </header>
        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
          {children}
        </main>
      </div>
    );
  };

  return wrapLayout(renderMainContent());
}

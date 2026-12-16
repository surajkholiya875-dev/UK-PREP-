import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  FolderKanban,
  Layers,
  Lock,
  Search,
} from 'lucide-react';
import { AppShell } from '../../components/ui/AppShell';
import { EmptyState, ErrorState, LoadingState, SuccessBanner } from '../../components/ui/StateBlocks';
import { STUDENT_NAV_ITEMS } from '../../config/navigation';
import { useAuth } from '../../context/AuthContext';
import {
  getBatchStatusDisplay,
  isBatchStudentAccessible,
  resolveBatchLearningResources,
} from '../../lib/batchAccess';
import { safeSortOrder } from '../../lib/syllabusHierarchy';
import {
  enrollInBatch,
  fetchPublishedCollection,
  fetchStudentBatchAccessData,
  subscribePublishedBatches,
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

export function StudentBatchesPage() {
  const { firebaseUser } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [batches, setBatches] = useState<Batch[]>([]);
  const [batchEnrollments, setBatchEnrollments] = useState<BatchEnrollment[]>([]);
  const [examinations, setExaminations] = useState<Examination[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [studyMaterials, setStudyMaterials] = useState<StudyMaterial[]>([]);
  const [tests, setTests] = useState<TestPaper[]>([]);

  const [searchTerm, setSearchTerm] = useState('');
  const [examFilter, setExamFilter] = useState('ALL');
  const [yearFilter, setYearFilter] = useState('ALL');
  const [enrollingBatchId, setEnrollingBatchId] = useState<string | null>(null);

  const loadBatches = useCallback(async () => {
    if (!firebaseUser) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [accessData, exms, crs, subjs, unts, chaps, tpcs, mats, tsts] = await Promise.all([
        fetchStudentBatchAccessData(firebaseUser.uid),
        fetchPublishedCollection<Examination>('examinations'),
        fetchPublishedCollection<Course>('courses'),
        fetchPublishedCollection<Subject>('subjects'),
        fetchPublishedCollection<Unit>('units'),
        fetchPublishedCollection<Chapter>('chapters'),
        fetchPublishedCollection<Topic>('topics'),
        fetchPublishedCollection<StudyMaterial>('studyMaterials'),
        fetchPublishedCollection<TestPaper>('tests'),
      ]);

      setBatches(accessData.batches);
      setBatchEnrollments(accessData.batchEnrollments);
      setExaminations(
        [...exms].sort((a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder))
      );
      setCourses(
        [...crs].sort((a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder))
      );
      setSubjects(
        [...subjs].sort((a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder))
      );
      setUnits(unts);
      setChapters(chaps);
      setTopics(tpcs);
      setStudyMaterials(mats);
      setTests(tsts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load batches.');
    } finally {
      setLoading(false);
    }
  }, [firebaseUser]);

  useEffect(() => {
    void loadBatches();
    if (!firebaseUser) return undefined;

    const unsubPublished = subscribePublishedBatches((published) => {
      setBatches((prev) => {
        const merged = new Map<string, Batch>();
        for (const existing of prev) {
          if (existing.status === 'archived') {
            merged.set(existing.id, existing);
          }
        }
        for (const pub of published) {
          merged.set(pub.id, pub);
        }
        return Array.from(merged.values());
      });
    });

    return () => {
      unsubPublished();
    };
  }, [firebaseUser, loadBatches]);

  const examMap = useMemo(() => new Map(examinations.map((e) => [e.id, e])), [examinations]);
  const courseMap = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);
  const enrollmentByBatchId = useMemo(
    () => new Map(batchEnrollments.map((e) => [e.batchId, e])),
    [batchEnrollments]
  );

  const availableYears = useMemo(() => {
    const years = new Set<string>();
    for (const b of batches) {
      if (b.sessionYear) years.add(b.sessionYear);
    }
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [batches]);

  const matchesFilter = useCallback(
    (batch: Batch) => {
      if (examFilter !== 'ALL' && batch.examinationId !== examFilter) return false;
      if (yearFilter !== 'ALL' && batch.sessionYear !== yearFilter) return false;
      const needle = searchTerm.trim().toLowerCase();
      if (!needle) return true;
      const exam = examMap.get(batch.examinationId);
      const course = courseMap.get(batch.courseId);
      return (
        batch.name.toLowerCase().includes(needle) ||
        (batch.description || '').toLowerCase().includes(needle) ||
        batch.sessionYear.toLowerCase().includes(needle) ||
        (exam?.title || '').toLowerCase().includes(needle) ||
        (exam?.code || '').toLowerCase().includes(needle) ||
        (course?.title || '').toLowerCase().includes(needle)
      );
    },
    [courseMap, examFilter, examMap, searchTerm, yearFilter]
  );

  const enrolledBatches = useMemo(
    () =>
      batches
        .filter((batch) => isBatchStudentAccessible(batch, enrollmentByBatchId.get(batch.id)))
        .filter(matchesFilter)
        .sort((a, b) => b.sessionYear.localeCompare(a.sessionYear) || a.name.localeCompare(b.name)),
    [batches, enrollmentByBatchId, matchesFilter]
  );

  const publishedBatches = useMemo(
    () =>
      batches
        .filter((batch) => batch.status === 'published')
        .filter(matchesFilter)
        .sort((a, b) => b.sessionYear.localeCompare(a.sessionYear) || a.name.localeCompare(b.name)),
    [batches, matchesFilter]
  );

  const hierarchyCollections = useMemo(
    () => ({
      courses,
      subjects,
      units,
      chapters,
      topics,
      studyMaterials,
      tests,
    }),
    [courses, subjects, units, chapters, topics, studyMaterials, tests]
  );

  const handleExplicitEnroll = async (batch: Batch) => {
    if (enrollingBatchId) return;
    setEnrollingBatchId(batch.id);
    setError(null);
    setNotice(null);
    try {
      const result = await enrollInBatch(batch.id);
      if (result.enrollment) {
        setBatchEnrollments((prev) => [
          ...prev.filter((e) => e.batchId !== batch.id),
          result.enrollment!,
        ]);
      } else {
        await loadBatches();
      }
      setNotice(`Enrolled in "${batch.name}" successfully. All assigned batch resources are unlocked.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to enroll in batch.');
    } finally {
      setEnrollingBatchId(null);
    }
  };

  const renderBatchCard = (batch: Batch, section: 'enrolled' | 'published') => {
    const exam = examMap.get(batch.examinationId);
    const parentCourse = courseMap.get(batch.courseId);
    const enrollment = enrollmentByBatchId.get(batch.id);
    const isEnrolled = isBatchStudentAccessible(batch, enrollment);
    const isRevoked = enrollment?.status === 'revoked';
    const statusDisplay = getBatchStatusDisplay(batch.status);
    const resolved = resolveBatchLearningResources(batch, hierarchyCollections);
    const assignedQuestionsCount = Math.max(
      resolved.counts.mcqs + resolved.counts.verifiedPyqs,
      batch.assignedQuestionIds.length
    );

    return (
      <div
        key={`${section}-${batch.id}`}
        className="bg-panel border border-edge rounded-xl p-5 flex flex-col justify-between gap-4 shadow-sm hover:border-amber-400/60 transition-colors"
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-amber-400 truncate">
              {exam?.code || 'Exam'} · {batch.sessionYear}
            </span>
            {isEnrolled ? (
              <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{batch.status === 'archived' ? 'Enrolled · Archived Cohort' : 'Enrolled'}</span>
              </span>
            ) : isRevoked ? (
              <span className="inline-flex items-center gap-1 text-red-400 font-semibold">
                <Lock className="w-3.5 h-3.5" />
                <span>Access Revoked</span>
              </span>
            ) : (
              <span className="text-ink-faint font-medium">{statusDisplay.label}</span>
            )}
          </div>

          <div>
            <Link
              to={`/student/batches/${encodeURIComponent(batch.id)}`}
              className="text-lg font-bold text-ink hover:text-amber-400 transition-colors line-clamp-2"
            >
              {batch.name}
            </Link>
            <div className="mt-1 text-xs text-ink-muted truncate">
              {exam?.title || batch.examinationId}
              {parentCourse ? ` · ${parentCourse.title}` : ''}
            </div>
          </div>

          {batch.description && (
            <p className="text-xs text-ink-muted line-clamp-2 leading-relaxed">
              {batch.description}
            </p>
          )}

          {(batch.startDate || batch.endDate) && (
            <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums text-ink-faint">
              <Calendar className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>
                {batch.startDate || 'Flexible start'}
                {batch.endDate ? ` → ${batch.endDate}` : ''}
              </span>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2 pt-3 border-t border-edge text-xs">
            <div>
              <div className="text-ink-faint">Subjects</div>
              <div className="font-mono font-semibold tabular-nums text-ink mt-0.5">
                {resolved.counts.subjects}
              </div>
            </div>
            <div>
              <div className="text-ink-faint">Topics / Notes</div>
              <div className="font-mono font-semibold tabular-nums text-ink mt-0.5">
                {resolved.counts.topics} · {resolved.counts.studyMaterials}
              </div>
            </div>
            <div>
              <div className="text-ink-faint">Tests / Qs</div>
              <div className="font-mono font-semibold tabular-nums text-ink mt-0.5">
                {resolved.counts.tests} · {assignedQuestionsCount}
              </div>
            </div>
          </div>
        </div>

        <div className="pt-3 border-t border-edge flex flex-wrap items-center justify-between gap-2">
          <Link
            to={`/student/batches/${encodeURIComponent(batch.id)}`}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-muted hover:text-ink"
          >
            <span>{isEnrolled ? 'Open Batch Study' : 'View Batch Details'}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>

          {!isEnrolled && !isRevoked && batch.status === 'published' && (
            <button
              type="button"
              disabled={enrollingBatchId === batch.id}
              onClick={() => void handleExplicitEnroll(batch)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <span>{enrollingBatchId === batch.id ? 'Enrolling...' : 'Enroll in Batch'}</span>
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <AppShell
      workspaceTitle="Student LMS"
      navItems={STUDENT_NAV_ITEMS}
      pageTitle="Batches"
      breadcrumb="UK Prep / Student / Batches"
      headerAction={
        <Link
          to="/student/courses"
          className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-edge-strong bg-field text-ink hover:border-amber-400 whitespace-nowrap"
        >
          Govt Jobs Catalogue
        </Link>
      }
    >
      <div className="space-y-6">
        {notice && <SuccessBanner message={notice} />}

        {/* Summary Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-panel border border-edge rounded-xl p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs text-ink-muted">
              <span>My Enrolled Batches</span>
              <FolderKanban className="w-4 h-4 text-accent-text" />
            </div>
            <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-ink">
              {batchEnrollments.filter((e) => e.status === 'active').length}
            </div>
          </div>
          <div className="bg-panel border border-edge rounded-xl p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs text-ink-muted">
              <span>Published Batches</span>
              <Layers className="w-4 h-4 text-accent-text" />
            </div>
            <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-ink">
              {batches.filter((b) => b.status === 'published').length}
            </div>
          </div>
          <div className="bg-panel border border-edge rounded-xl p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs text-ink-muted">
              <span>Examinations Covered</span>
              <BookOpen className="w-4 h-4 text-accent-text" />
            </div>
            <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-ink">
              {new Set(batches.map((b) => b.examinationId)).size}
            </div>
          </div>
        </div>

        {/* Search & Filters */}
        <div className="bg-panel border border-edge rounded-xl p-4 flex flex-col md:flex-row md:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-ink-faint absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search batches by name, exam, course, or year..."
              className="w-full rounded-lg border border-edge-strong bg-field pl-9 pr-3 py-2 text-xs text-ink placeholder:text-ink-faint focus:border-amber-400 focus:outline-none"
            />
          </div>
          <select
            aria-label="Filter batches by examination"
            value={examFilter}
            onChange={(e) => setExamFilter(e.target.value)}
            className="rounded-lg border border-edge-strong bg-field px-3 py-2 text-xs text-ink md:w-64"
          >
            <option value="ALL">All Examinations</option>
            {examinations.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.code} — {ex.title}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter batches by session year"
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            className="rounded-lg border border-edge-strong bg-field px-3 py-2 text-xs text-ink md:w-40"
          >
            <option value="ALL">All Years</option>
            {availableYears.map((yr) => (
              <option key={yr} value={yr}>
                {yr}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <LoadingState label="Loading academic batches..." />
        ) : error && batches.length === 0 ? (
          <ErrorState message={error} onRetry={() => void loadBatches()} />
        ) : (
          <div className="space-y-8">
            {error && <ErrorState message={error} onRetry={() => void loadBatches()} />}

            {/* My Enrolled Batches */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-ink">My Enrolled Batches</h2>
                <span className="text-xs font-mono tabular-nums text-ink-faint">
                  {enrolledBatches.length} active
                </span>
              </div>

              {enrolledBatches.length === 0 ? (
                <EmptyState
                  title="No enrolled batches yet"
                  description="Enroll in any published cohort below or contact an administrator to be added to an academic batch."
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {enrolledBatches.map((b) => renderBatchCard(b, 'enrolled'))}
                </div>
              )}
            </section>

            {/* Available Published Batches */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-ink">Published Batches</h2>
                <span className="text-xs font-mono tabular-nums text-ink-faint">
                  {publishedBatches.length} available
                </span>
              </div>

              {publishedBatches.length === 0 ? (
                <EmptyState
                  title="No published batches match your filters"
                  description="Published study batches configured in the Admin Workspace will appear here."
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {publishedBatches.map((b) => renderBatchCard(b, 'published'))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </AppShell>
  );
}

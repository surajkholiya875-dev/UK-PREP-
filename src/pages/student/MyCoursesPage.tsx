import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, ExternalLink, Lock, RotateCcw, Search, SlidersHorizontal } from 'lucide-react';
import { CourseCheckoutModal } from '../../components/student/CourseCheckoutModal';
import { AppShell } from '../../components/ui/AppShell';
import { EmptyState, ErrorState, LoadingState, SuccessBanner } from '../../components/ui/StateBlocks';
import { STUDENT_NAV_ITEMS } from '../../config/navigation';
import { useAuth } from '../../context/AuthContext';
import { CATALOGUE_CATEGORIES } from '../../data/uttarakhandGovtJobsCatalog';
import {
  CoursePricingResolution,
  formatInr,
  resolveEffectiveCoursePricing,
} from '../../lib/coursePricing';
import { inferCourseCatalogueMetadata, ResolvedCourseMeta } from '../../lib/govtJobsCatalogSync';
import { isSubjectInCourse, isTopicInCourse, safeSortOrder } from '../../lib/syllabusHierarchy';
import {
  enrollFreeBatch,
  fetchPublishedCollection,
  fetchStudentOwned,
  subscribePublishedCollection,
} from '../../services/firestoreService';
import {
  CatalogueCategory,
  Course,
  Enrollment,
  Examination,
  ExamMode,
  LearningProgress,
  QualificationLevel,
  Subject,
  Topic,
  VerificationStatus,
} from '../../types/academic';

type View = 'explore' | 'mine';
type TriStateFilter = 'ALL' | 'yes' | 'no';

interface EnrichedCourseItem {
  course: Course;
  exam?: Examination;
  meta: ResolvedCourseMeta;
  pricing: CoursePricingResolution;
  subjectCount: number;
  topicCount: number;
  completedTopicCount: number;
  completionPercent: number;
  isEnrolled: boolean;
  isRevoked: boolean;
}

const QUALIFICATION_OPTIONS: QualificationLevel[] = [
  '10th',
  '12th',
  'Graduation',
  'Postgraduate',
  'Diploma / Technical',
];

const EXAM_MODE_OPTIONS: ExamMode[] = ['Objective', 'Descriptive', 'Both'];

export function MyCoursesPage() {
  const { firebaseUser } = useAuth();
  const [view, setView] = useState<View>('explore');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [exams, setExams] = useState<Examination[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [progress, setProgress] = useState<LearningProgress[]>([]);
  const [enrollingId, setEnrollingId] = useState<string | null>(null);
  const [checkoutTarget, setCheckoutTarget] = useState<{
    course: Course;
    pricing: CoursePricingResolution;
  } | null>(null);

  // 9 required filters + keyword search
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | CatalogueCategory>('ALL');
  const [authorityFilter, setAuthorityFilter] = useState<string>('ALL');
  const [qualificationFilter, setQualificationFilter] = useState<'ALL' | QualificationLevel>('ALL');
  const [departmentFilter, setDepartmentFilter] = useState<string>('ALL');
  const [physicalFilter, setPhysicalFilter] = useState<TriStateFilter>('ALL');
  const [typingFilter, setTypingFilter] = useState<TriStateFilter>('ALL');
  const [technicalFilter, setTechnicalFilter] = useState<TriStateFilter>('ALL');
  const [examModeFilter, setExamModeFilter] = useState<'ALL' | ExamMode>('ALL');
  const [verificationFilter, setVerificationFilter] = useState<'ALL' | VerificationStatus>('ALL');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  const loadData = async () => {
    if (!firebaseUser) return;
    setLoading(true);
    setError(null);
    try {
      const [crs, exm, subjs, tpcs, enr, prog] = await Promise.all([
        fetchPublishedCollection<Course>('courses'),
        fetchPublishedCollection<Examination>('examinations'),
        fetchPublishedCollection<Subject>('subjects'),
        fetchPublishedCollection<Topic>('topics'),
        fetchStudentOwned<Enrollment>('enrollments', firebaseUser.uid),
        fetchStudentOwned<LearningProgress>('learningProgress', firebaseUser.uid),
      ]);
      setCourses(crs);
      setExams(exm);
      setSubjects(subjs);
      setTopics(tpcs);
      setEnrollments(enr);
      setProgress(prog);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load government job courses.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    if (!firebaseUser) return undefined;
    const unsubCourses = subscribePublishedCollection<Course>('courses', setCourses);
    const unsubExams = subscribePublishedCollection<Examination>('examinations', setExams);
    const unsubSubjects = subscribePublishedCollection<Subject>('subjects', setSubjects);
    const unsubTopics = subscribePublishedCollection<Topic>('topics', setTopics);
    return () => {
      unsubCourses();
      unsubExams();
      unsubSubjects();
      unsubTopics();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firebaseUser?.uid]);

  const activeEnrollmentIds = useMemo(
    () => new Set(enrollments.filter((e) => e.status === 'active').map((e) => e.courseId)),
    [enrollments]
  );
  const revokedEnrollmentIds = useMemo(
    () => new Set(enrollments.filter((e) => e.status === 'revoked').map((e) => e.courseId)),
    [enrollments]
  );

  const completedTopicIdSet = useMemo(
    () =>
      new Set(
        progress
          .filter((p) => p.completionStatus === 'completed')
          .map((p) => p.topicId)
      ),
    [progress]
  );

  const examMap = useMemo(() => new Map(exams.map((e) => [e.id, e])), [exams]);

  const enrichedCourses = useMemo<EnrichedCourseItem[]>(() => {
    return [...courses]
      .sort((a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder) || a.title.localeCompare(b.title))
      .map((course) => {
        const exam = examMap.get(course.examinationId);
        const meta = inferCourseCatalogueMetadata(course, exam);
        const pricing = resolveEffectiveCoursePricing(course, exam);
        const courseSubjects = subjects.filter((s) => isSubjectInCourse(s, course.id));
        const courseSubjectIds = new Set(courseSubjects.map((s) => s.id));
        const courseTopics = topics.filter((t) => isTopicInCourse(t, course.id, courseSubjectIds));
        const completedCount = courseTopics.filter((t) => completedTopicIdSet.has(t.id)).length;
        const completionPercent =
          courseTopics.length > 0 ? Math.round((completedCount / courseTopics.length) * 100) : 0;

        return {
          course,
          exam,
          meta,
          pricing,
          subjectCount: courseSubjects.length,
          topicCount: courseTopics.length,
          completedTopicCount: completedCount,
          completionPercent,
          isEnrolled: activeEnrollmentIds.has(course.id),
          isRevoked: revokedEnrollmentIds.has(course.id),
        };
      });
  }, [courses, examMap, subjects, topics, completedTopicIdSet, activeEnrollmentIds, revokedEnrollmentIds]);

  const explorePool = useMemo(
    () =>
      enrichedCourses.filter(
        ({ course, meta }) => meta.status !== 'archived' && meta.status !== 'draft' && course.status !== 'archived' && course.status !== 'draft'
      ),
    [enrichedCourses]
  );

  const enrolledItems = useMemo(
    () => enrichedCourses.filter((item) => item.isEnrolled),
    [enrichedCourses]
  );

  const authorityOptions = useMemo(() => {
    const vals = new Set<string>();
    for (const item of explorePool) {
      if (item.meta.authorityName) vals.add(item.meta.authorityName);
    }
    return Array.from(vals).sort((a, b) => a.localeCompare(b));
  }, [explorePool]);

  const departmentOptions = useMemo(() => {
    const vals = new Set<string>();
    for (const item of explorePool) {
      if (item.meta.department) vals.add(item.meta.department);
    }
    return Array.from(vals).sort((a, b) => a.localeCompare(b));
  }, [explorePool]);

  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (categoryFilter !== 'ALL') count += 1;
    if (authorityFilter !== 'ALL') count += 1;
    if (qualificationFilter !== 'ALL') count += 1;
    if (departmentFilter !== 'ALL') count += 1;
    if (physicalFilter !== 'ALL') count += 1;
    if (typingFilter !== 'ALL') count += 1;
    if (technicalFilter !== 'ALL') count += 1;
    if (examModeFilter !== 'ALL') count += 1;
    if (verificationFilter !== 'ALL') count += 1;
    if (searchTerm.trim()) count += 1;
    return count;
  }, [
    categoryFilter,
    authorityFilter,
    qualificationFilter,
    departmentFilter,
    physicalFilter,
    typingFilter,
    technicalFilter,
    examModeFilter,
    verificationFilter,
    searchTerm,
  ]);

  const clearAllFilters = () => {
    setSearchTerm('');
    setCategoryFilter('ALL');
    setAuthorityFilter('ALL');
    setQualificationFilter('ALL');
    setDepartmentFilter('ALL');
    setPhysicalFilter('ALL');
    setTypingFilter('ALL');
    setTechnicalFilter('ALL');
    setExamModeFilter('ALL');
    setVerificationFilter('ALL');
  };

  const filteredExploreItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return explorePool.filter(({ course, exam, meta }) => {
      if (categoryFilter !== 'ALL' && meta.catalogueCategory !== categoryFilter) return false;
      if (authorityFilter !== 'ALL' && meta.authorityName !== authorityFilter) return false;
      if (qualificationFilter !== 'ALL' && meta.qualificationLevel !== qualificationFilter) return false;
      if (departmentFilter !== 'ALL' && meta.department !== departmentFilter) return false;
      if (physicalFilter === 'yes' && !meta.physicalTestRequired) return false;
      if (physicalFilter === 'no' && meta.physicalTestRequired) return false;
      if (typingFilter === 'yes' && !meta.typingTestRequired) return false;
      if (typingFilter === 'no' && meta.typingTestRequired) return false;
      if (technicalFilter === 'yes' && !meta.technicalQualificationRequired) return false;
      if (technicalFilter === 'no' && meta.technicalQualificationRequired) return false;
      if (examModeFilter !== 'ALL' && meta.examMode !== examModeFilter) return false;
      if (verificationFilter !== 'ALL' && meta.verificationStatus !== verificationFilter) return false;
      if (q) {
        const haystack = [
          course.title,
          course.summary,
          meta.authorityName,
          meta.department,
          meta.qualificationLevel,
          meta.categoryLabel,
          exam?.title,
          exam?.code,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [
    explorePool,
    categoryFilter,
    authorityFilter,
    qualificationFilter,
    departmentFilter,
    physicalFilter,
    typingFilter,
    technicalFilter,
    examModeFilter,
    verificationFilter,
    searchTerm,
  ]);

  const groupedExploreSections = useMemo(() => {
    return CATALOGUE_CATEGORIES.map((cat) => ({
      category: cat,
      items: filteredExploreItems.filter((item) => item.meta.catalogueCategory === cat.id),
    })).filter((section) => section.items.length > 0);
  }, [filteredExploreItems]);

  const handleEnrollFree = async (course: Course) => {
    if (!firebaseUser) return;
    setEnrollingId(course.id);
    setError(null);
    setSuccessMsg(null);
    try {
      const created = await enrollFreeBatch(course.id);
      setEnrollments((prev) => [...prev.filter((e) => e.courseId !== course.id), created]);
      setSuccessMsg(`You are enrolled in "${course.title}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Enrollment failed.');
    } finally {
      setEnrollingId(null);
    }
  };

  const renderCourseCard = ({
    course,
    meta,
    pricing,
    subjectCount,
    topicCount,
    completedTopicCount,
    completionPercent,
    isEnrolled,
    isRevoked,
  }: EnrichedCourseItem) => (
    <article
      key={course.id}
      className="flex flex-col justify-between rounded-xl border border-edge bg-panel p-5 shadow-sm transition-colors hover:border-amber-400/60"
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium">
          <span className="text-amber-400 font-semibold">{meta.authorityName}</span>
          <span
            className={
              meta.verificationStatus === 'verified'
                ? 'text-emerald-400'
                : 'text-amber-300/90'
            }
          >
            {meta.verificationStatus === 'verified'
              ? 'Official Syllabus Verified'
              : 'Syllabus Verification Pending'}
          </span>
        </div>

        <div>
          <h3 className="text-base font-bold text-ink leading-snug">{course.title}</h3>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-faint tabular-nums">
            <span>{meta.qualificationLevel}</span>
            <span aria-hidden="true">·</span>
            <span>{meta.examMode}</span>
            <span aria-hidden="true">·</span>
            <span>{course.language}</span>
            {meta.physicalTestRequired && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-300">Physical (PST/PET)</span>
              </>
            )}
            {meta.typingTestRequired && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-300">Typing / Skill Test</span>
              </>
            )}
            {meta.technicalQualificationRequired && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-300">Technical Qual.</span>
              </>
            )}
          </div>
        </div>

        <p className="text-xs sm:text-sm leading-relaxed text-ink-muted line-clamp-3">
          {course.summary || meta.selectionProcessSummary}
        </p>

        {meta.teachingQualificationNote && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-200">
            {meta.teachingQualificationNote}
          </div>
        )}

        <div className="pt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted tabular-nums">
          <span>
            {subjectCount} {subjectCount === 1 ? 'subject' : 'subjects'}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {topicCount} {topicCount === 1 ? 'topic' : 'topics'}
          </span>
          {meta.syllabusNotificationNo && (
            <>
              <span aria-hidden="true">·</span>
              <span className="truncate max-w-[200px]" title={meta.syllabusNotificationNo}>
                {meta.syllabusNotificationNo}
              </span>
            </>
          )}
        </div>

        {isEnrolled && topicCount > 0 && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-ink-faint tabular-nums">
              <span>
                Progress: {completedTopicCount}/{topicCount} topics
              </span>
              <span className="font-semibold text-ink">{completionPercent}%</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-subtle overflow-hidden">
              <div
                className="h-full bg-accent transition-all"
                style={{ width: `${completionPercent}%` }}
              />
            </div>
          </div>
        )}
        <div className="pt-1 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-baseline gap-2">
            <span
              className={`font-mono text-sm font-bold ${
                pricing.isFree ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {pricing.isFree ? 'FREE' : formatInr(pricing.payableInr)}
            </span>
            {pricing.hasDiscount && (
              <>
                <span className="font-mono text-[11px] text-ink-faint line-through">
                  {formatInr(pricing.priceInr)}
                </span>
                <span className="text-[11px] font-semibold text-emerald-400">
                  {pricing.discountPercent}% OFF
                </span>
              </>
            )}
          </div>
          <span className="text-[11px] text-ink-faint">{pricing.tierLabel}</span>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-edge pt-4">
        <div className="flex items-center gap-3">
          <Link
            to={`/student/courses/${encodeURIComponent(course.id)}`}
            className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 hover:underline whitespace-nowrap"
          >
            <span>Open Course</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
          <Link
            to={`/student/courses/${encodeURIComponent(course.id)}/syllabus`}
            className="text-xs font-medium text-ink-muted hover:text-ink hover:underline whitespace-nowrap"
          >
            Syllabus
          </Link>
          {meta.syllabusSourceUrl && (
            <a
              href={meta.syllabusSourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Official portal for ${course.title}`}
              className="text-ink-faint hover:text-ink"
              title="Official Recruiting Portal"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>

        {isEnrolled ? (
          <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-semibold text-emerald-400 whitespace-nowrap">
            <Check className="h-3.5 w-3.5" />
            <span>Enrolled</span>
          </span>
        ) : isRevoked ? (
          <span className="inline-flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-xs font-semibold text-red-400 whitespace-nowrap">
            <Lock className="h-3.5 w-3.5" />
            <span>Revoked</span>
          </span>
        ) : pricing.isFree ? (
          <button
            type="button"
            disabled={enrollingId === course.id}
            onClick={() => void handleEnrollFree(course)}
            className="rounded-lg bg-accent px-3.5 py-1.5 text-xs font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-60 whitespace-nowrap transition-colors"
          >
            {enrollingId === course.id ? 'Enrolling...' : 'Enroll Free'}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setCheckoutTarget({ course, pricing })}
            className="rounded-lg bg-accent px-3.5 py-1.5 text-xs font-semibold text-accent-ink hover:bg-accent-hover whitespace-nowrap transition-colors"
          >
            Buy Now · {formatInr(pricing.payableInr)}
          </button>
        )}
      </div>
    </article>
  );

  return (
    <AppShell
      workspaceTitle="Student LMS"
      navItems={STUDENT_NAV_ITEMS}
      pageTitle="Uttarakhand Government Jobs"
      breadcrumb="UK Prep / Student / Uttarakhand Government Jobs"
    >
      <div className="space-y-6">
        {successMsg && <SuccessBanner message={successMsg} />}
        {error && <ErrorState message={error} onRetry={() => void loadData()} />}

        {/* Header + View Switcher */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-ink">Uttarakhand Government Jobs</h1>
            <p className="mt-1 text-sm text-ink-muted">
              Structured preparation across UKPSC, UKSSSC Group C, Uttarakhand Police, Teaching &amp; UTET, Forest, Medical, Judicial, and State Department examinations.
            </p>
          </div>
          <div className="inline-flex rounded-xl border border-edge bg-panel p-1 shrink-0 self-start">
            <button
              type="button"
              onClick={() => setView('explore')}
              className={`rounded-lg px-4 py-2 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors ${
                view === 'explore'
                  ? 'bg-accent text-accent-ink'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              Explore Government Jobs ({explorePool.length})
            </button>
            <button
              type="button"
              onClick={() => setView('mine')}
              className={`rounded-lg px-4 py-2 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors ${
                view === 'mine'
                  ? 'bg-accent text-accent-ink'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              My Enrolled Courses ({enrolledItems.length})
            </button>
          </div>
        </div>

        {/* Filters Panel (Explore View) */}
        {view === 'explore' && (
          <section className="bg-panel border border-edge rounded-xl p-4 sm:p-5 space-y-4">
            {/* Category A-H Strip */}
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Exam category filter">
              <button
                type="button"
                onClick={() => setCategoryFilter('ALL')}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  categoryFilter === 'ALL'
                    ? 'border-amber-400 bg-amber-400 font-semibold text-slate-950'
                    : 'border-edge bg-field text-ink-muted hover:border-amber-400/60 hover:text-ink'
                }`}
              >
                All Categories
              </button>
              {CATALOGUE_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryFilter(cat.id)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    categoryFilter === cat.id
                      ? 'border-amber-400 bg-amber-400 font-semibold text-slate-950'
                      : 'border-edge bg-field text-ink-muted hover:border-amber-400/60 hover:text-ink'
                  }`}
                >
                  {cat.code}. {cat.shortLabel}
                </button>
              ))}
            </div>

            {/* Primary Search + Quick Selects */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="relative">
                <Search className="w-4 h-4 text-ink-faint absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search exam, post, authority..."
                  aria-label="Search government job courses"
                  className="w-full rounded-lg border border-edge-strong bg-field py-2 pl-9 pr-3 text-xs sm:text-sm text-ink focus:outline-none focus:border-amber-400"
                />
              </div>

              <select
                aria-label="Filter by recruiting authority"
                value={authorityFilter}
                onChange={(e) => setAuthorityFilter(e.target.value)}
                className="rounded-lg border border-edge-strong bg-field px-3 py-2 text-xs sm:text-sm text-ink"
              >
                <option value="ALL">All Recruiting Authorities</option>
                {authorityOptions.map((auth) => (
                  <option key={auth} value={auth}>
                    {auth}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by qualification"
                value={qualificationFilter}
                onChange={(e) =>
                  setQualificationFilter(e.target.value as 'ALL' | QualificationLevel)
                }
                className="rounded-lg border border-edge-strong bg-field px-3 py-2 text-xs sm:text-sm text-ink"
              >
                <option value="ALL">All Qualifications</option>
                {QUALIFICATION_OPTIONS.map((q) => (
                  <option key={q} value={q}>
                    {q}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAdvancedFilters((prev) => !prev)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-edge-strong bg-field px-3 py-2 text-xs font-medium text-ink hover:border-amber-400 whitespace-nowrap"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
                  <span>{showAdvancedFilters ? 'Hide Filters' : 'More Filters'}</span>
                </button>
                {activeFiltersCount > 0 && (
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="inline-flex items-center gap-1 rounded-lg border border-edge-strong bg-field px-3 py-2 text-xs font-medium text-ink-muted hover:text-ink whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Clear ({activeFiltersCount})</span>
                  </button>
                )}
              </div>
            </div>

            {/* Remaining Filters: Department, Exam Mode, Physical, Typing, Technical, Status */}
            {showAdvancedFilters && (
              <div className="pt-3 border-t border-edge grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                <select
                  aria-label="Filter by department"
                  value={departmentFilter}
                  onChange={(e) => setDepartmentFilter(e.target.value)}
                  className="rounded-lg border border-edge-strong bg-field px-3 py-2 text-xs text-ink lg:col-span-2"
                >
                  <option value="ALL">All Departments</option>
                  {departmentOptions.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter by exam mode"
                  value={examModeFilter}
                  onChange={(e) => setExamModeFilter(e.target.value as 'ALL' | ExamMode)}
                  className="rounded-lg border border-edge-strong bg-field px-3 py-2 text-xs text-ink"
                >
                  <option value="ALL">Exam Mode: All</option>
                  {EXAM_MODE_OPTIONS.map((mode) => (
                    <option key={mode} value={mode}>
                      {mode}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter by physical test requirement"
                  value={physicalFilter}
                  onChange={(e) => setPhysicalFilter(e.target.value as TriStateFilter)}
                  className="rounded-lg border border-edge-strong bg-field px-3 py-2 text-xs text-ink"
                >
                  <option value="ALL">Physical Test: All</option>
                  <option value="yes">Physical Required</option>
                  <option value="no">No Physical Test</option>
                </select>

                <select
                  aria-label="Filter by typing test requirement"
                  value={typingFilter}
                  onChange={(e) => setTypingFilter(e.target.value as TriStateFilter)}
                  className="rounded-lg border border-edge-strong bg-field px-3 py-2 text-xs text-ink"
                >
                  <option value="ALL">Typing Test: All</option>
                  <option value="yes">Typing Required</option>
                  <option value="no">No Typing Test</option>
                </select>

                <div className="grid grid-cols-2 gap-2 lg:col-span-1">
                  <select
                    aria-label="Filter by technical qualification"
                    value={technicalFilter}
                    onChange={(e) => setTechnicalFilter(e.target.value as TriStateFilter)}
                    className="rounded-lg border border-edge-strong bg-field px-2 py-2 text-xs text-ink"
                  >
                    <option value="ALL">Tech: All</option>
                    <option value="yes">Tech Req.</option>
                    <option value="no">Non-Tech</option>
                  </select>

                  <select
                    aria-label="Filter by verification status"
                    value={verificationFilter}
                    onChange={(e) =>
                      setVerificationFilter(e.target.value as 'ALL' | VerificationStatus)
                    }
                    className="rounded-lg border border-edge-strong bg-field px-2 py-2 text-xs text-ink"
                  >
                    <option value="ALL">Status: All</option>
                    <option value="verified">Verified</option>
                    <option value="pending_verification">Pending</option>
                  </select>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between text-xs text-ink-faint tabular-nums">
              <span>
                Showing {filteredExploreItems.length} of {explorePool.length} government job courses
              </span>
            </div>
          </section>
        )}

        {/* Main Content */}
        {loading ? (
          <LoadingState label="Loading Uttarakhand Government Jobs catalogue..." />
        ) : view === 'mine' ? (
          enrolledItems.length === 0 ? (
            <EmptyState
              title="No enrolled courses yet"
              description="Explore the Uttarakhand Government Jobs catalogue and enroll in your target examinations."
              action={
                <button
                  type="button"
                  onClick={() => setView('explore')}
                  className="rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-accent-ink"
                >
                  Explore Government Jobs
                </button>
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
              {enrolledItems.map((item) => renderCourseCard(item))}
            </div>
          )
        ) : groupedExploreSections.length === 0 ? (
          <EmptyState
            title="No matching courses found"
            description="Adjust your filters or search keywords to view available Uttarakhand Government Job courses."
            action={
              activeFiltersCount > 0 ? (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-accent-ink"
                >
                  Reset All Filters
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="space-y-8">
            {groupedExploreSections.map(({ category, items }) => (
              <section key={category.id} className="space-y-4">
                <div className="border-b border-edge pb-2.5 flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
                  <div>
                    <h2 className="text-lg font-bold text-ink">{category.label}</h2>
                    <p className="text-xs text-ink-muted">{category.description}</p>
                  </div>
                  <span className="text-xs font-mono text-amber-400 tabular-nums shrink-0">
                    {items.length} {items.length === 1 ? 'course' : 'courses'}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
                  {items.map((item) => renderCourseCard(item))}
                </div>
              </section>
            ))}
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
          onSuccess={(paidCourseId) => {
            setCheckoutTarget(null);
            setSuccessMsg(
              `Payment verified and access unlocked for "${checkoutTarget.course.title}".`
            );
            void loadData();
            void paidCourseId;
          }}
        />
      )}
    </AppShell>
  );
}

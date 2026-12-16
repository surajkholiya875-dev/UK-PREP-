import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Archive,
  CheckCircle2,
  Library,
  Pencil,
  Plus,
  RotateCcw,
  ScrollText,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { AppShell } from '../../components/ui/AppShell';
import { EmptyState, ErrorState, LoadingState, SuccessBanner } from '../../components/ui/StateBlocks';
import { ADMIN_NAV_ITEMS } from '../../config/navigation';
import { useAuth } from '../../context/AuthContext';
import { CATALOGUE_CATEGORIES } from '../../data/uttarakhandGovtJobsCatalog';
import { formatInr, resolveEffectiveCoursePricing } from '../../lib/coursePricing';
import { buildGovtJobsCatalogSyncPlan, isPrimaryUkpcsCourse } from '../../lib/govtJobsCatalogSync';
import {
  adminApplyDefaultCoursePricing,
  clampString,
  deleteAdminEntity,
  fetchAdminEnrollmentsSummary,
  fetchAllAdminCollection,
  formatFirestoreErrorMessage,
  generateSafeId,
  resilientBatchUpsertAdminEntities,
  upsertAdminEntity,
} from '../../services/firestoreService';
import {
  Announcement,
  CatalogueCategory,
  Course,
  CourseLanguage,
  CourseLevel,
  CourseStatus,
  CourseSyllabusVersion,
  ExamMode,
  Examination,
  QualificationLevel,
  Subject,
  VerificationStatus,
} from '../../types/academic';

const createInitialForm = (examId = '') => ({
  examinationId: examId,
  title: '',
  slug: '',
  summary: '',
  level: 'Integrated' as CourseLevel,
  language: 'Bilingual' as CourseLanguage,
  catalogueCategory: 'ukpsc' as CatalogueCategory,
  authorityName: '',
  department: '',
  qualificationLevel: 'Graduation' as QualificationLevel,
  examMode: 'Objective' as ExamMode,
  physicalTestRequired: false,
  typingTestRequired: false,
  technicalQualificationRequired: false,
  status: 'active' as CourseStatus,
  verificationStatus: 'pending_verification' as VerificationStatus,
  eligibilityDetails: '',
  ageLimitSummary: '',
  selectionProcessSummary: '',
  examPatternSummary: '',
  physicalMedicalStandards: '',
  teachingQualificationNote: '',
  syllabusNotificationNo: '',
  syllabusYear: '',
  syllabusSourceUrl: '',
  externalSyllabusPdfUrl: '',
  sortOrder: 1,
  isFree: false,
  priceInr: 499,
  discountedPriceInr: '' as number | '',
  isPublished: true,
});

export function AdminCoursesPage() {
  const { firebaseUser } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [applyingDefaultPricing, setApplyingDefaultPricing] = useState(false);
  const [syncingCatalog, setSyncingCatalog] = useState(false);
  const [syncProgress, setSyncProgress] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [courses, setCourses] = useState<Course[]>([]);
  const [exams, setExams] = useState<Examination[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [courseSyllabi, setCourseSyllabi] = useState<CourseSyllabusVersion[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [enrollmentCounts, setEnrollmentCounts] = useState<Record<string, number>>({});

  const [selectedExamId, setSelectedExamId] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | CourseStatus>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(() => createInitialForm(''));

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [crs, exms, subjs, syls, anns, enrollSummary] = await Promise.all([
        fetchAllAdminCollection<Course>('courses'),
        fetchAllAdminCollection<Examination>('examinations'),
        fetchAllAdminCollection<Subject>('subjects'),
        fetchAllAdminCollection<CourseSyllabusVersion>('courseSyllabi'),
        fetchAllAdminCollection<Announcement>('announcements'),
        fetchAdminEnrollmentsSummary().catch(() => ({
          enrollments: [],
          paymentOrders: [],
          enrollmentCountsByCourse: {} as Record<string, number>,
        })),
      ]);
      setCourses([...crs].sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999)));
      setExams([...exms].sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999)));
      setSubjects(subjs);
      setCourseSyllabi(syls);
      setAnnouncements(anns);
      setEnrollmentCounts(enrollSummary.enrollmentCountsByCourse || {});
      if (exms.length > 0) {
        setForm((p) => (p.examinationId ? p : { ...p, examinationId: exms[0].id }));
      }
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Unable to load courses.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const examMap = useMemo(() => new Map(exams.map((e) => [e.id, e])), [exams]);

  const syncPlan = useMemo(() => {
    if (!firebaseUser) return null;
    return buildGovtJobsCatalogSyncPlan({
      adminUid: firebaseUser.uid,
      examinations: exams,
      courses,
      courseSyllabi,
      subjects,
      announcements,
    });
  }, [firebaseUser, exams, courses, courseSyllabi, subjects, announcements]);

  const handleSyncGovtJobsCatalogue = async () => {
    if (!syncPlan || syncPlan.operations.length === 0 || syncingCatalog) return;
    setSyncingCatalog(true);
    setSyncProgress('Preparing Uttarakhand Government Jobs catalogue sync...');
    setError(null);
    setNotice(null);

    try {
      // Execute in safe dependency order: examinations -> courses -> courseSyllabi -> subjects -> announcements
      const phaseOrder: Array<{ col: string; label: string }> = [
        { col: 'examinations', label: 'Recruiting Authorities' },
        { col: 'courses', label: 'Government Exam Courses' },
        { col: 'courseSyllabi', label: 'Official Syllabi' },
        { col: 'subjects', label: 'Common Subject Course Links' },
        { col: 'announcements', label: 'Official Notices' },
      ];

      let totalCreated = 0;
      let totalUpdated = 0;
      let totalFailed = 0;
      const errors: string[] = [];

      for (const phase of phaseOrder) {
        const ops = syncPlan.operations.filter((op) => op.collectionName === phase.col);
        if (ops.length === 0) continue;
        const result = await resilientBatchUpsertAdminEntities(ops, ({ processed, total }) => {
          setSyncProgress(`Syncing ${phase.label} (${processed}/${total})...`);
        });
        totalCreated += result.createdCount;
        totalUpdated += result.updatedCount;
        totalFailed += result.failedCount;
        for (const out of result.outcomes) {
          if (out.action === 'failed' && out.error) {
            errors.push(`${out.collectionName}/${out.id}: ${out.error}`);
          }
        }
      }

      await loadData();
      if (totalFailed > 0) {
        setError(
          `Catalogue sync finished with ${totalFailed} issue(s): ${errors.slice(0, 3).join('; ')}`
        );
      }
      setNotice(
        `Uttarakhand Government Jobs Catalogue synchronized: ${totalCreated} record(s) created, ${totalUpdated} record(s) updated. Existing UKPCS course, subjects, topics, and student progress remain intact.`
      );
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Failed to sync Uttarakhand Govt Jobs catalogue.'));
    } finally {
      setSyncingCatalog(false);
      setSyncProgress(null);
    }
  };

  const handleApplyDefaultPricing = async () => {
    if (applyingDefaultPricing) return;
    setApplyingDefaultPricing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await adminApplyDefaultCoursePricing();
      await loadData();
      setNotice(
        res.updatedCount > 0
          ? `Applied default INR pricing to ${res.updatedCount} batch(es). Only UKPCS Batch 1 remains Free; all other batches require paid enrollment.`
          : 'All courses already have valid Free/Paid pricing configured.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to apply default batch pricing.');
    } finally {
      setApplyingDefaultPricing(false);
    }
  };

  const visibleCourses = useMemo(() => {
    return courses.filter((course) => {
      if (selectedExamId && course.examinationId !== selectedExamId) return false;
      const effectiveStatus: CourseStatus =
        course.status ?? (course.isPublished ? 'active' : 'draft');
      if (statusFilter !== 'all' && effectiveStatus !== statusFilter) return false;
      return true;
    });
  }, [courses, selectedExamId, statusFilter]);

  const resetForm = (clearFeedback = false, defaultExamId?: string) => {
    setEditingId(null);
    setForm({
      ...createInitialForm(defaultExamId ?? (selectedExamId || exams[0]?.id || '')),
      sortOrder: courses.length + 1,
    });
    if (clearFeedback) {
      setError(null);
      setNotice(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!firebaseUser) {
      setError('Admin session expired. Please sign in again.');
      return;
    }
    if (!form.examinationId) {
      setError('Select a parent Examination before saving.');
      return;
    }
    const trimmedTitle = clampString(form.title, 180);
    if (trimmedTitle.length < 2) {
      setError('Course title must be at least 2 characters.');
      return;
    }
    const rawSlug =
      form.slug.trim() ||
      trimmedTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');
    const slug = clampString(rawSlug || 'course', 128);
    if (slug.length < 2) {
      setError('Course slug must be at least 2 characters.');
      return;
    }

    const isEdit = Boolean(editingId);
    const id = editingId || generateSafeId('crs');
    const existingCourse = isEdit ? courses.find((c) => c.id === editingId) : undefined;
    const isPublishedValue = form.status === 'archived' ? false : form.isPublished;

    const normalizedPrice = form.isFree ? 0 : Math.round(Number(form.priceInr) || 0);
    if (!form.isFree && (normalizedPrice <= 0 || normalizedPrice > 100000)) {
      setError('Paid batch price must be between ₹1 and ₹1,00,000.');
      return;
    }

    const rawDiscount =
      !form.isFree && form.discountedPriceInr !== '' && Number(form.discountedPriceInr) > 0
        ? Math.round(Number(form.discountedPriceInr))
        : 0;
    if (rawDiscount > 0 && rawDiscount >= normalizedPrice) {
      setError('Discounted price must be lower than the regular batch price.');
      return;
    }

    setSaving(true);
    setError(null);
    setNotice(null);

    try {
      await upsertAdminEntity<Course>(
        'courses',
        id,
        {
          id,
          examinationId: form.examinationId,
          title: trimmedTitle,
          slug,
          summary: clampString(form.summary, 2500),
          level: form.level,
          language: form.language,
          catalogueCategory: form.catalogueCategory,
          authorityName: clampString(form.authorityName, 160),
          department: clampString(form.department, 160),
          qualificationLevel: form.qualificationLevel,
          examMode: form.examMode,
          physicalTestRequired: form.physicalTestRequired,
          typingTestRequired: form.typingTestRequired,
          technicalQualificationRequired: form.technicalQualificationRequired,
          status: form.status,
          verificationStatus: form.verificationStatus,
          eligibilityDetails: clampString(form.eligibilityDetails, 4000),
          ageLimitSummary: clampString(form.ageLimitSummary, 1000),
          selectionProcessSummary: clampString(form.selectionProcessSummary, 3000),
          examPatternSummary: clampString(form.examPatternSummary, 4000),
          physicalMedicalStandards: clampString(form.physicalMedicalStandards, 4000),
          teachingQualificationNote: clampString(form.teachingQualificationNote, 1500),
          syllabusNotificationNo: clampString(form.syllabusNotificationNo, 160),
          syllabusYear: clampString(form.syllabusYear, 20),
          syllabusSourceUrl: clampString(form.syllabusSourceUrl, 1000),
          externalSyllabusPdfUrl: clampString(form.externalSyllabusPdfUrl, 1000),
          ...(existingCourse?.activeSyllabusVersionId
            ? { activeSyllabusVersionId: existingCourse.activeSyllabusVersionId }
            : {}),
          isFree: form.isFree,
          priceInr: normalizedPrice,
          discountedPriceInr: form.isFree ? 0 : rawDiscount,
          currency: 'INR',
          sortOrder: Math.min(Math.max(0, Number(form.sortOrder) || 0), 10000),
          isPublished: isPublishedValue,
          createdBy: existingCourse?.createdBy ?? firebaseUser.uid,
        },
        isEdit
      );

      let cascaded = 0;
      if (isEdit && existingCourse && existingCourse.examinationId !== form.examinationId) {
        for (const subj of subjects.filter((s) => s.courseId === id)) {
          await upsertAdminEntity<Subject>(
            'subjects',
            subj.id,
            { ...subj, examinationId: form.examinationId },
            true
          );
          cascaded += 1;
        }
      }

      const savedExamId = form.examinationId;
      await loadData();
      resetForm(false, savedExamId);
      setNotice(
        isEdit
          ? cascaded > 0
            ? `Course "${trimmedTitle}" updated and ${cascaded} linked subject(s) synchronized.`
            : `Course "${trimmedTitle}" updated.`
          : `Course "${trimmedTitle}" created.`
      );
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Failed to save course.'));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleArchiveCourse = async (course: Course) => {
    const isArchived = course.status === 'archived';
    const nextStatus: CourseStatus = isArchived ? 'active' : 'archived';
    const nextPublished = isArchived ? true : false;
    setError(null);
    setNotice(null);
    try {
      await upsertAdminEntity<Course>(
        'courses',
        course.id,
        {
          ...course,
          status: nextStatus,
          isPublished: nextPublished,
        },
        true
      );
      await loadData();
      setNotice(
        isArchived
          ? `Course "${course.title}" restored to Active catalogue.`
          : `Course "${course.title}" archived (existing student data preserved).`
      );
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Failed to update course status.'));
    }
  };

  return (
    <AppShell
      workspaceTitle="Admin Workspace"
      navItems={ADMIN_NAV_ITEMS}
      pageTitle="Course Catalogue Management"
      breadcrumb="UK Prep / Admin / Courses"
      isAdminWorkspace
    >
      <div className="space-y-6">
        {!loading && syncPlan && (
          <div className="rounded-xl border border-accent/40 bg-panel p-5 shadow-sm space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-accent-text">
                  <Library className="w-3.5 h-3.5" />
                  <span>Uttarakhand Government Jobs Expansion</span>
                </div>
                <h2 className="mt-1 text-base font-semibold text-ink">
                  {syncPlan.operations.length > 0
                    ? 'Sync Complete Uttarakhand Government Jobs Catalogue (8 Categories)'
                    : 'Uttarakhand Government Jobs Catalogue Fully Synchronized'}
                </h2>
                <p className="mt-1 text-xs text-ink-muted max-w-3xl">
                  Non-destructively provisions missing recruiting authorities (UKPSC, UKSSSC, Police, UBSE, Forest, UKMSSB, High Court), 30+ Uttarakhand recruitment courses across Categories A–H, official syllabus version baselines, official portal notices, and multi-course links on shared Uttarakhand/GS subjects. Existing UKPCS ({syncPlan.existingUkpcsCourseId || 'auto-detected'}) subjects, 207 topics, notes, MCQs, and progress are strictly preserved.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={applyingDefaultPricing}
                  onClick={() => void handleApplyDefaultPricing()}
                  className="px-3 py-2 text-xs font-medium rounded-lg border border-edge-strong bg-subtle text-ink hover:border-accent disabled:opacity-60 whitespace-nowrap"
                >
                  {applyingDefaultPricing ? 'Applying Pricing...' : 'Apply Default Batch Pricing'}
                </button>
                <Link
                  to="/admin/syllabi"
                  className="px-3 py-2 text-xs font-medium rounded-lg border border-edge-strong bg-subtle text-ink hover:border-accent whitespace-nowrap"
                >
                  Open Syllabi &amp; Patterns
                </Link>
                {syncPlan.operations.length > 0 ? (
                  <button
                    type="button"
                    disabled={syncingCatalog}
                    onClick={() => void handleSyncGovtJobsCatalogue()}
                    className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>
                      {syncingCatalog
                        ? syncProgress || 'Syncing Catalogue...'
                        : 'Sync Uttarakhand Govt Jobs Catalogue'}
                    </span>
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>All seed records synced</span>
                  </span>
                )}
              </div>
            </div>

            {syncPlan.operations.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-[11px] font-mono tabular-nums">
                <div className="rounded-lg border border-edge bg-subtle px-3 py-2">
                  <div className="text-ink-faint">Authorities</div>
                  <div className="font-semibold text-accent-text">+{syncPlan.newAuthoritiesCount}</div>
                </div>
                <div className="rounded-lg border border-edge bg-subtle px-3 py-2">
                  <div className="text-ink-faint">New Courses</div>
                  <div className="font-semibold text-accent-text">+{syncPlan.newCoursesCount}</div>
                </div>
                <div className="rounded-lg border border-edge bg-subtle px-3 py-2">
                  <div className="text-ink-faint">UKPCS Meta</div>
                  <div className="font-semibold text-ink">{syncPlan.updatedCoursesMetadataCount} enrich</div>
                </div>
                <div className="rounded-lg border border-edge bg-subtle px-3 py-2">
                  <div className="text-ink-faint">Official Syllabi</div>
                  <div className="font-semibold text-accent-text">+{syncPlan.newSyllabusVersionsCount}</div>
                </div>
                <div className="rounded-lg border border-edge bg-subtle px-3 py-2">
                  <div className="text-ink-faint">Subjects</div>
                  <div className="font-semibold text-accent-text">
                    +{syncPlan.newSubjectsCount} new · {syncPlan.updatedSubjectLinksCount} links
                  </div>
                </div>
                <div className="rounded-lg border border-edge bg-subtle px-3 py-2">
                  <div className="text-ink-faint">Notices</div>
                  <div className="font-semibold text-accent-text">+{syncPlan.newAnnouncementsCount}</div>
                </div>
              </div>
            )}
          </div>
        )}

        {notice && <SuccessBanner message={notice} />}
        {error && <ErrorState message={error} onRetry={() => void loadData()} />}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-panel border border-edge rounded-xl p-6 shadow-sm h-fit">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-ink">
                {editingId ? 'Edit Course' : 'Create Course'}
              </h2>
              {editingId && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => resetForm(true)}
                  className="inline-flex items-center gap-1 text-xs text-ink-muted hover:text-ink disabled:opacity-60"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Cancel</span>
                </button>
              )}
            </div>
            {exams.length === 0 ? (
              <p className="text-xs text-accent-text">
                Please create an Examination or run the Catalogue Sync above before creating a Course.
              </p>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-3.5">
                <div>
                  <label htmlFor="crs-exam" className="block text-xs font-medium text-ink-muted mb-1">
                    Recruiting Authority / Examination
                  </label>
                  <select
                    id="crs-exam"
                    required
                    value={form.examinationId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      const ex = examMap.get(nextId);
                      setForm((p) => ({
                        ...p,
                        examinationId: nextId,
                        authorityName: p.authorityName || ex?.authorityName || ex?.code || '',
                      }));
                    }}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink focus:outline-none focus:ring-2 focus:ring-accent"
                  >
                    {Boolean(form.examinationId) &&
                      !exams.some((ex) => ex.id === form.examinationId) && (
                        <option value={form.examinationId}>
                          Missing Examination ({form.examinationId})
                        </option>
                      )}
                    {exams.map((ex) => (
                      <option key={ex.id} value={ex.id}>
                        {ex.code} — {ex.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="crs-title" className="block text-xs font-medium text-ink-muted mb-1">
                    Course Title
                  </label>
                  <input
                    id="crs-title"
                    type="text"
                    required
                    minLength={2}
                    maxLength={180}
                    value={form.title}
                    onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink focus:outline-none focus:ring-2 focus:ring-accent"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="crs-cat" className="block text-xs font-medium text-ink-muted mb-1">
                      Govt Jobs Category
                    </label>
                    <select
                      id="crs-cat"
                      value={form.catalogueCategory}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          catalogueCategory: e.target.value as CatalogueCategory,
                        }))
                      }
                      className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                    >
                      {CATALOGUE_CATEGORIES.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="crs-ver" className="block text-xs font-medium text-ink-muted mb-1">
                      Syllabus Verification
                    </label>
                    <select
                      id="crs-ver"
                      value={form.verificationStatus}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          verificationStatus: e.target.value as VerificationStatus,
                        }))
                      }
                      className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                    >
                      <option value="verified">Verified</option>
                      <option value="pending_verification">Pending Verification</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="crs-auth" className="block text-xs font-medium text-ink-muted mb-1">
                      Authority Short Name
                    </label>
                    <input
                      id="crs-auth"
                      type="text"
                      maxLength={160}
                      value={form.authorityName}
                      onChange={(e) => setForm((p) => ({ ...p, authorityName: e.target.value }))}
                      placeholder="UKPSC / UKSSSC / UBSE"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                    />
                  </div>
                  <div>
                    <label htmlFor="crs-dept" className="block text-xs font-medium text-ink-muted mb-1">
                      Department
                    </label>
                    <input
                      id="crs-dept"
                      type="text"
                      maxLength={160}
                      value={form.department}
                      onChange={(e) => setForm((p) => ({ ...p, department: e.target.value }))}
                      placeholder="Revenue / Home / Forest"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label htmlFor="crs-qual" className="block text-xs font-medium text-ink-muted mb-1">
                      Qualification
                    </label>
                    <select
                      id="crs-qual"
                      value={form.qualificationLevel}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          qualificationLevel: e.target.value as QualificationLevel,
                        }))
                      }
                      className="w-full px-2.5 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                    >
                      <option value="10th">10th</option>
                      <option value="12th">12th</option>
                      <option value="Graduation">Graduation</option>
                      <option value="Postgraduate">Postgraduate</option>
                      <option value="Diploma / Technical">Diploma / Technical</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="crs-mode" className="block text-xs font-medium text-ink-muted mb-1">
                      Exam Mode
                    </label>
                    <select
                      id="crs-mode"
                      value={form.examMode}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, examMode: e.target.value as ExamMode }))
                      }
                      className="w-full px-2.5 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                    >
                      <option value="Objective">Objective</option>
                      <option value="Descriptive">Descriptive</option>
                      <option value="Both">Both</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="crs-status" className="block text-xs font-medium text-ink-muted mb-1">
                      Status
                    </label>
                    <select
                      id="crs-status"
                      value={form.status}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, status: e.target.value as CourseStatus }))
                      }
                      className="w-full px-2.5 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                    >
                      <option value="active">Active</option>
                      <option value="draft">Draft</option>
                      <option value="archived">Archived</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label htmlFor="crs-level" className="block text-xs font-medium text-ink-muted mb-1">
                      Stage Level
                    </label>
                    <select
                      id="crs-level"
                      value={form.level}
                      onChange={(e) => setForm((p) => ({ ...p, level: e.target.value as CourseLevel }))}
                      className="w-full px-2.5 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                    >
                      <option value="Prelims">Prelims</option>
                      <option value="Mains">Mains</option>
                      <option value="Integrated">Integrated</option>
                      <option value="Foundation">Foundation</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="crs-lang" className="block text-xs font-medium text-ink-muted mb-1">
                      Language
                    </label>
                    <select
                      id="crs-lang"
                      value={form.language}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, language: e.target.value as CourseLanguage }))
                      }
                      className="w-full px-2.5 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                    >
                      <option value="English">English</option>
                      <option value="Hindi">Hindi</option>
                      <option value="Bilingual">Bilingual</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="crs-order" className="block text-xs font-medium text-ink-muted mb-1">
                      Order
                    </label>
                    <input
                      id="crs-order"
                      type="number"
                      min={0}
                      max={10000}
                      value={form.sortOrder}
                      onChange={(e) => setForm((p) => ({ ...p, sortOrder: Number(e.target.value) }))}
                      className="w-full px-2.5 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink font-mono"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-3 text-xs text-ink">
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={form.physicalTestRequired}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, physicalTestRequired: e.target.checked }))
                      }
                      className="accent-accent"
                    />
                    <span>Physical Test</span>
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={form.typingTestRequired}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, typingTestRequired: e.target.checked }))
                      }
                      className="accent-accent"
                    />
                    <span>Typing Test</span>
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={form.technicalQualificationRequired}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, technicalQualificationRequired: e.target.checked }))
                      }
                      className="accent-accent"
                    />
                    <span>Technical Qual.</span>
                  </label>
                </div>

                <div>
                  <label htmlFor="crs-summary" className="block text-xs font-medium text-ink-muted mb-1">
                    Course Summary
                  </label>
                  <textarea
                    id="crs-summary"
                    rows={2}
                    maxLength={2500}
                    value={form.summary}
                    onChange={(e) => setForm((p) => ({ ...p, summary: e.target.value }))}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="crs-elig" className="block text-xs font-medium text-ink-muted mb-1">
                      Eligibility Criteria
                    </label>
                    <textarea
                      id="crs-elig"
                      rows={2}
                      maxLength={4000}
                      value={form.eligibilityDetails}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, eligibilityDetails: e.target.value }))
                      }
                      className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                    />
                  </div>
                  <div>
                    <label htmlFor="crs-age" className="block text-xs font-medium text-ink-muted mb-1">
                      Age Limit &amp; Relaxations
                    </label>
                    <textarea
                      id="crs-age"
                      rows={2}
                      maxLength={1000}
                      value={form.ageLimitSummary}
                      onChange={(e) => setForm((p) => ({ ...p, ageLimitSummary: e.target.value }))}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="crs-sel" className="block text-xs font-medium text-ink-muted mb-1">
                      Selection Process
                    </label>
                    <textarea
                      id="crs-sel"
                      rows={2}
                      maxLength={3000}
                      value={form.selectionProcessSummary}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, selectionProcessSummary: e.target.value }))
                      }
                      className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                    />
                  </div>
                  <div>
                    <label htmlFor="crs-pattern" className="block text-xs font-medium text-ink-muted mb-1">
                      Exam Pattern Summary
                    </label>
                    <textarea
                      id="crs-pattern"
                      rows={2}
                      maxLength={4000}
                      value={form.examPatternSummary}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, examPatternSummary: e.target.value }))
                      }
                      className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                    />
                  </div>
                </div>

                {form.physicalTestRequired && (
                  <div>
                    <label htmlFor="crs-phys" className="block text-xs font-medium text-ink-muted mb-1">
                      Physical &amp; Medical Standards
                    </label>
                    <textarea
                      id="crs-phys"
                      rows={2}
                      maxLength={4000}
                      value={form.physicalMedicalStandards}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, physicalMedicalStandards: e.target.value }))
                      }
                      className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                    />
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label htmlFor="crs-notno" className="block text-xs font-medium text-ink-muted mb-1">
                      Syllabus Ref No.
                    </label>
                    <input
                      id="crs-notno"
                      type="text"
                      maxLength={160}
                      value={form.syllabusNotificationNo}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, syllabusNotificationNo: e.target.value }))
                      }
                      className="w-full px-2.5 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                    />
                  </div>
                  <div>
                    <label htmlFor="crs-year" className="block text-xs font-medium text-ink-muted mb-1">
                      Year
                    </label>
                    <input
                      id="crs-year"
                      type="text"
                      maxLength={20}
                      value={form.syllabusYear}
                      onChange={(e) => setForm((p) => ({ ...p, syllabusYear: e.target.value }))}
                      className="w-full px-2.5 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink font-mono"
                    />
                  </div>
                  <div>
                    <label htmlFor="crs-src" className="block text-xs font-medium text-ink-muted mb-1">
                      Source URL
                    </label>
                    <input
                      id="crs-src"
                      type="url"
                      maxLength={1000}
                      value={form.syllabusSourceUrl}
                      onChange={(e) => setForm((p) => ({ ...p, syllabusSourceUrl: e.target.value }))}
                      placeholder="https://..."
                      className="w-full px-2.5 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                    />
                  </div>
                </div>

                <div className="rounded-lg border border-edge bg-subtle p-3 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-ink">Batch Access &amp; Pricing (INR)</span>
                    <label className="inline-flex items-center gap-1.5 text-xs font-medium text-ink cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.isFree}
                        onChange={(e) => {
                          const nextFree = e.target.checked;
                          setForm((p) => ({
                            ...p,
                            isFree: nextFree,
                            priceInr: nextFree ? 0 : p.priceInr > 0 ? p.priceInr : 499,
                            discountedPriceInr: nextFree ? '' : p.discountedPriceInr,
                          }));
                        }}
                        className="accent-accent"
                      />
                      <span>Free Batch (₹0)</span>
                    </label>
                  </div>
                  {!form.isFree && (
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="crs-price" className="block text-[11px] font-medium text-ink-muted mb-1">
                          Batch Price (₹)
                        </label>
                        <input
                          id="crs-price"
                          type="number"
                          min={1}
                          max={100000}
                          required={!form.isFree}
                          value={form.priceInr}
                          onChange={(e) =>
                            setForm((p) => ({ ...p, priceInr: Number(e.target.value) }))
                          }
                          className="w-full px-2.5 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink font-mono"
                        />
                      </div>
                      <div>
                        <label htmlFor="crs-discount" className="block text-[11px] font-medium text-ink-muted mb-1">
                          Offer Price (₹, optional)
                        </label>
                        <input
                          id="crs-discount"
                          type="number"
                          min={0}
                          max={100000}
                          placeholder="Leave blank"
                          value={form.discountedPriceInr}
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              discountedPriceInr: e.target.value === '' ? '' : Number(e.target.value),
                            }))
                          }
                          className="w-full px-2.5 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink font-mono"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <label className="flex items-center gap-2 text-xs font-medium text-ink">
                  <input
                    type="checkbox"
                    checked={form.isPublished}
                    onChange={(e) => setForm((p) => ({ ...p, isPublished: e.target.checked }))}
                    className="accent-accent"
                  />
                  <span>Published to Students</span>
                </label>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60 transition-colors"
                  >
                    {editingId ? <Pencil className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                    <span>
                      {saving
                        ? editingId
                          ? 'Updating Course...'
                          : 'Creating Course...'
                        : editingId
                          ? 'Update Course'
                          : 'Create Course'}
                    </span>
                  </button>
                  {editingId && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => resetForm(true)}
                      className="px-3 py-2 text-xs font-medium rounded-lg border border-edge-strong bg-subtle text-ink hover:bg-canvas"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>
            )}
          </div>

          <div className="lg:col-span-7 space-y-4">
            <div className="bg-panel border border-edge rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="course-exam-filter" className="block text-xs font-medium text-ink-muted mb-1">
                  Filter by Examination / Authority
                </label>
                <select
                  id="course-exam-filter"
                  value={selectedExamId}
                  onChange={(e) => setSelectedExamId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                >
                  <option value="">All authorities ({courses.length} courses)</option>
                  {exams.map((exam) => (
                    <option key={exam.id} value={exam.id}>
                      {exam.code} — {exam.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="course-status-filter" className="block text-xs font-medium text-ink-muted mb-1">
                  Course Status
                </label>
                <select
                  id="course-status-filter"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'all' | CourseStatus)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                >
                  <option value="all">All Statuses</option>
                  <option value="active">Active</option>
                  <option value="draft">Draft</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
            </div>

            {loading ? (
              <LoadingState label="Loading courses..." />
            ) : visibleCourses.length === 0 ? (
              <EmptyState
                title="No courses match these filters"
                description="Create a course on the left or sync the Uttarakhand Government Jobs catalogue above."
              />
            ) : (
              <div className="bg-panel border border-edge rounded-xl shadow-sm divide-y divide-edge">
                {visibleCourses.map((c) => {
                  const ex = examMap.get(c.examinationId);
                  const isUkpcs = isPrimaryUkpcsCourse(c, ex);
                  const pricing = resolveEffectiveCoursePricing(c, ex);
                  const enrolledCount = enrollmentCounts[c.id] ?? 0;
                  const sylCount = courseSyllabi.filter((s) => s.courseId === c.id).length;
                  const effectiveStatus: CourseStatus =
                    c.status ?? (c.isPublished ? 'active' : 'draft');

                  return (
                    <div key={c.id} className="p-4 flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <div className="text-xs font-mono text-accent-text">
                          {c.authorityName || ex?.code || c.examinationId}
                          {c.qualificationLevel ? ` · ${c.qualificationLevel}` : ''}
                          {c.examMode ? ` · ${c.examMode}` : ''}
                          {' · '}
                          {c.verificationStatus === 'verified' ? 'Verified' : 'Pending verification'}
                          {' · '}
                          {effectiveStatus.toUpperCase()}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-ink">
                            {c.title}
                            {isUkpcs && (
                              <span className="ml-2 text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                                [Primary UKPCS Preserved]
                              </span>
                            )}
                          </h3>
                          {pricing.isFree ? (
                            <span className="px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold uppercase tracking-wide">
                              FREE
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-[10px] font-mono font-semibold">
                              {formatInr(pricing.payableInr)}
                              {pricing.hasDiscount ? ` (MRP ${formatInr(pricing.priceInr)})` : ''}
                            </span>
                          )}
                          <span className="px-2 py-0.5 rounded bg-subtle border border-edge text-ink-muted text-[10px] font-mono">
                            Enrolled: {enrolledCount}
                          </span>
                        </div>
                        {c.summary && (
                          <p className="mt-1 text-xs text-ink-muted line-clamp-2">{c.summary}</p>
                        )}
                        <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px]">
                          <Link
                            to={`/admin/syllabi?courseId=${encodeURIComponent(c.id)}`}
                            className="inline-flex items-center gap-1 font-semibold text-accent-text hover:underline"
                          >
                            <ScrollText className="w-3 h-3" />
                            <span>Manage Syllabi ({sylCount})</span>
                          </Link>
                          <button
                            type="button"
                            onClick={() => void handleToggleArchiveCourse(c)}
                            className="inline-flex items-center gap-1 text-ink-muted hover:text-ink"
                          >
                            {effectiveStatus === 'archived' ? (
                              <>
                                <RotateCcw className="w-3 h-3" />
                                <span>Restore Active</span>
                              </>
                            ) : (
                              <>
                                <Archive className="w-3 h-3" />
                                <span>Archive</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label={`Edit ${c.title}`}
                          onClick={() => {
                            const effectivePricing = resolveEffectiveCoursePricing(c, ex);
                            setEditingId(c.id);
                            setForm({
                              examinationId: c.examinationId,
                              title: c.title,
                              slug: c.slug,
                              summary: c.summary || '',
                              level: c.level,
                              language: c.language,
                              catalogueCategory: c.catalogueCategory ?? 'ukpsc',
                              authorityName: c.authorityName || '',
                              department: c.department || '',
                              qualificationLevel: c.qualificationLevel ?? 'Graduation',
                              examMode: c.examMode ?? 'Objective',
                              physicalTestRequired: Boolean(c.physicalTestRequired),
                              typingTestRequired: Boolean(c.typingTestRequired),
                              technicalQualificationRequired: Boolean(
                                c.technicalQualificationRequired
                              ),
                              status: effectiveStatus,
                              verificationStatus: c.verificationStatus ?? 'pending_verification',
                              eligibilityDetails: c.eligibilityDetails || '',
                              ageLimitSummary: c.ageLimitSummary || '',
                              selectionProcessSummary: c.selectionProcessSummary || '',
                              examPatternSummary: c.examPatternSummary || '',
                              physicalMedicalStandards: c.physicalMedicalStandards || '',
                              teachingQualificationNote: c.teachingQualificationNote || '',
                              syllabusNotificationNo: c.syllabusNotificationNo || '',
                              syllabusYear: c.syllabusYear || '',
                              syllabusSourceUrl: c.syllabusSourceUrl || '',
                              externalSyllabusPdfUrl: c.externalSyllabusPdfUrl || '',
                              sortOrder: c.sortOrder,
                              isFree: effectivePricing.isFree,
                              priceInr: effectivePricing.priceInr,
                              discountedPriceInr: effectivePricing.discountedPriceInr ?? '',
                              isPublished: c.isPublished,
                            });
                            setConfirmDeleteId(null);
                            setError(null);
                            setNotice(null);
                          }}
                          className="p-2 rounded-lg text-ink-muted hover:text-ink hover:bg-subtle transition-colors"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        {confirmDeleteId === c.id ? (
                          <div className="inline-flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/10 px-2 py-1 text-[11px]">
                            <button
                              type="button"
                              disabled={deletingId === c.id}
                              onClick={async () => {
                                setDeletingId(c.id);
                                setError(null);
                                setNotice(null);
                                try {
                                  await deleteAdminEntity('courses', c.id);
                                  setConfirmDeleteId(null);
                                  if (editingId === c.id) resetForm();
                                  await loadData();
                                  setNotice(`Course "${c.title}" deleted.`);
                                } catch (err) {
                                  setError(
                                    formatFirestoreErrorMessage(
                                      err,
                                      `Failed to delete course "${c.title}".`
                                    )
                                  );
                                } finally {
                                  setDeletingId(null);
                                }
                              }}
                              className="font-semibold text-red-600 dark:text-red-400 hover:underline disabled:opacity-60"
                            >
                              {deletingId === c.id ? 'Deleting...' : 'Confirm'}
                            </button>
                            <span className="text-ink-faint">/</span>
                            <button
                              type="button"
                              disabled={deletingId === c.id}
                              onClick={() => setConfirmDeleteId(null)}
                              className="text-ink-muted hover:text-ink disabled:opacity-60"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            aria-label={`Delete ${c.title}`}
                            onClick={() => setConfirmDeleteId(c.id)}
                            className="p-2 rounded-lg text-ink-muted hover:text-red-500 hover:bg-red-500/10 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

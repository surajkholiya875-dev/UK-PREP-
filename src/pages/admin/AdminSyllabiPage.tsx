import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Archive,
  CheckCircle2,
  ExternalLink,
  FileCode2,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { AppShell } from '../../components/ui/AppShell';
import { EmptyState, ErrorState, LoadingState, SuccessBanner } from '../../components/ui/StateBlocks';
import { ADMIN_NAV_ITEMS } from '../../config/navigation';
import { useAuth } from '../../context/AuthContext';
import { parseSyllabusStagesJson } from '../../lib/govtJobsCatalogSync';
import {
  BatchWriteOperation,
  batchUpsertAdminEntities,
  clampString,
  deleteAdminEntity,
  fetchAllAdminCollection,
  formatFirestoreErrorMessage,
  generateSafeId,
  upsertAdminEntity,
} from '../../services/firestoreService';
import {
  BLUEPRINT_LIMITS,
  Course,
  CourseSyllabusVersion,
  Examination,
  VerificationStatus,
} from '../../types/academic';

const SAMPLE_STAGES_TEMPLATE = JSON.stringify(
  [
    {
      id: 'stage-written',
      title: 'Written Examination (Objective)',
      marks: '100 Marks',
      duration: '2 Hours',
      negativeMarking: '0.25 (1/4th) negative marking',
      papers: [
        {
          id: 'paper-1',
          title: 'General Studies & Uttarakhand Knowledge',
          marks: '100 Marks',
          units: [
            {
              title: 'Unit 1: General Hindi',
              topics: ['Grammar, Vocabulary, Idioms & Comprehension (20 Marks)'],
            },
            {
              title: 'Unit 2: General Knowledge & Aptitude',
              topics: ['History, Polity, Geography, Economy, Science & Reasoning (40 Marks)'],
            },
            {
              title: 'Unit 3: Uttarakhand Specific Studies',
              topics: ['Uttarakhand History, Geography, Culture, Polity & Economy (40 Marks)'],
            },
          ],
        },
      ],
    },
  ],
  null,
  2
);

const createInitialForm = (defaultCourseId = '') => ({
  courseId: defaultCourseId,
  versionLabel: '',
  notificationNumber: '',
  notificationYear: String(new Date().getFullYear()),
  publishedDate: '',
  sourceUrl: '',
  verificationStatus: 'verified' as VerificationStatus,
  examPatternSummary: '',
  selectionProcessSummary: '',
  physicalMedicalStandards: '',
  eligibilityDetails: '',
  ageLimitSummary: '',
  stagesJson: '',
  notes: '',
  isActiveVersion: true,
  isArchived: false,
  isPublished: true,
});

export function AdminSyllabiPage() {
  const { firebaseUser } = useAuth();
  const [searchParams] = useSearchParams();
  const queryCourseId = searchParams.get('courseId') || '';

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [syllabi, setSyllabi] = useState<CourseSyllabusVersion[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [examinations, setExaminations] = useState<Examination[]>([]);

  const [courseFilter, setCourseFilter] = useState(queryCourseId);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [form, setForm] = useState(() => createInitialForm(queryCourseId));

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [syls, crs, exams] = await Promise.all([
        fetchAllAdminCollection<CourseSyllabusVersion>('courseSyllabi'),
        fetchAllAdminCollection<Course>('courses'),
        fetchAllAdminCollection<Examination>('examinations'),
      ]);
      const sortedCourses = [...crs].sort(
        (a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || a.title.localeCompare(b.title)
      );
      const sortedSyllabi = [...syls].sort((a, b) => {
        if (a.isActiveVersion !== b.isActiveVersion) return a.isActiveVersion ? -1 : 1;
        return (b.notificationYear || '').localeCompare(a.notificationYear || '');
      });
      setCourses(sortedCourses);
      setExaminations(exams);
      setSyllabi(sortedSyllabi);
      if (sortedCourses.length > 0) {
        setForm((prev) =>
          prev.courseId
            ? prev
            : {
                ...prev,
                courseId:
                  queryCourseId && sortedCourses.some((c) => c.id === queryCourseId)
                    ? queryCourseId
                    : sortedCourses[0].id,
              }
        );
      }
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Unable to load syllabus versions.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const courseMap = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);
  const examMap = useMemo(() => new Map(examinations.map((e) => [e.id, e])), [examinations]);

  const stagesValidation = useMemo(() => {
    const raw = form.stagesJson.trim();
    if (!raw) return { valid: true, stageCount: 0, paperCount: 0, error: '' };
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) {
        return {
          valid: false,
          stageCount: 0,
          paperCount: 0,
          error: 'Stages JSON must be an array of stage objects.',
        };
      }
      const stages = parseSyllabusStagesJson(raw);
      const paperCount = stages.reduce((acc, st) => acc + (st.papers?.length ?? 0), 0);
      return { valid: true, stageCount: stages.length, paperCount, error: '' };
    } catch (err) {
      return {
        valid: false,
        stageCount: 0,
        paperCount: 0,
        error: err instanceof Error ? err.message : 'Invalid JSON format.',
      };
    }
  }, [form.stagesJson]);

  const handleLoadFromCourseDefaults = (courseId: string) => {
    const course = courseMap.get(courseId);
    if (!course) return;
    setForm((prev) => ({
      ...prev,
      courseId,
      sourceUrl: prev.sourceUrl || course.syllabusSourceUrl || '',
      notificationNumber: prev.notificationNumber || course.syllabusNotificationNo || '',
      notificationYear: prev.notificationYear || course.syllabusYear || String(new Date().getFullYear()),
      examPatternSummary: prev.examPatternSummary || course.examPatternSummary || '',
      selectionProcessSummary: prev.selectionProcessSummary || course.selectionProcessSummary || '',
      physicalMedicalStandards: prev.physicalMedicalStandards || course.physicalMedicalStandards || '',
      eligibilityDetails: prev.eligibilityDetails || course.eligibilityDetails || '',
      ageLimitSummary: prev.ageLimitSummary || course.ageLimitSummary || '',
    }));
  };

  const handleStagesFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setForm((prev) => ({ ...prev, stagesJson: text }));
      setNotice(`Loaded syllabus file "${file.name}". Review and save below.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to read syllabus JSON file.');
    }
  };

  const resetForm = (clearFeedback = false, keepCourseId = true) => {
    setEditingId(null);
    setForm((prev) =>
      createInitialForm(keepCourseId ? prev.courseId || courses[0]?.id || '' : courses[0]?.id || '')
    );
    if (clearFeedback) {
      setError(null);
      setNotice(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError(null);
    setNotice(null);

    if (!firebaseUser) {
      setError('Admin session expired. Please sign in again.');
      return;
    }

    const parentCourse = courseMap.get(form.courseId);
    if (!parentCourse) {
      setError('Select a valid parent Course before saving.');
      return;
    }

    const cleanLabel = clampString(form.versionLabel, 120);
    if (cleanLabel.length < 2) {
      setError('Version label must be at least 2 characters (e.g., 2025 Official Notification).');
      return;
    }

    if (!stagesValidation.valid) {
      setError(`Stages JSON error: ${stagesValidation.error}`);
      return;
    }

    if (form.stagesJson.trim().length > BLUEPRINT_LIMITS.MAX_SYLLABUS_STAGES_JSON) {
      setError(
        `Stages JSON exceeds ${BLUEPRINT_LIMITS.MAX_SYLLABUS_STAGES_JSON.toLocaleString()} characters.`
      );
      return;
    }

    const isEdit = Boolean(editingId);
    const id = editingId || generateSafeId('syl');
    const existing = isEdit ? syllabi.find((s) => s.id === editingId) : undefined;
    const makeActive = form.isActiveVersion && !form.isArchived;

    setSaving(true);
    try {
      const payload: Omit<CourseSyllabusVersion, 'createdAt' | 'updatedAt'> = {
        id,
        courseId: parentCourse.id,
        examinationId: parentCourse.examinationId,
        versionLabel: cleanLabel,
        notificationNumber: clampString(form.notificationNumber, 160),
        notificationYear: clampString(form.notificationYear, 20),
        publishedDate: clampString(form.publishedDate, 30),
        sourceUrl: clampString(form.sourceUrl, 1000),
        verificationStatus: form.verificationStatus,
        examPatternSummary: clampString(form.examPatternSummary, 5000),
        selectionProcessSummary: clampString(form.selectionProcessSummary, 4000),
        physicalMedicalStandards: clampString(form.physicalMedicalStandards, 4000),
        eligibilityDetails: clampString(form.eligibilityDetails, 4000),
        ageLimitSummary: clampString(form.ageLimitSummary, 1000),
        stagesJson: form.stagesJson.trim()
          ? clampString(form.stagesJson.trim(), BLUEPRINT_LIMITS.MAX_SYLLABUS_STAGES_JSON)
          : '',
        notes: clampString(form.notes, 4000),
        isActiveVersion: makeActive,
        isArchived: form.isArchived,
        isPublished: form.isPublished,
        createdBy: existing?.createdBy ?? firebaseUser.uid,
      };

      const ops: BatchWriteOperation[] = [
        {
          collectionName: 'courseSyllabi',
          id,
          isEdit,
          payload,
        },
      ];

      // Preserve prior versions cleanly: demote other active versions for same course without deleting them
      if (makeActive) {
        for (const other of syllabi) {
          if (other.courseId === parentCourse.id && other.id !== id && other.isActiveVersion) {
            ops.push({
              collectionName: 'courseSyllabi',
              id: other.id,
              isEdit: true,
              payload: {
                ...other,
                isActiveVersion: false,
              },
            });
          }
        }

        // Sync active syllabus metadata onto parent Course
        ops.push({
          collectionName: 'courses',
          id: parentCourse.id,
          isEdit: true,
          payload: {
            ...parentCourse,
            activeSyllabusVersionId: id,
            verificationStatus: form.verificationStatus,
            ...(form.notificationNumber.trim()
              ? { syllabusNotificationNo: clampString(form.notificationNumber, 160) }
              : {}),
            ...(form.notificationYear.trim()
              ? { syllabusYear: clampString(form.notificationYear, 20) }
              : {}),
            ...(form.sourceUrl.trim()
              ? { syllabusSourceUrl: clampString(form.sourceUrl, 1000) }
              : {}),
            ...(form.examPatternSummary.trim()
              ? { examPatternSummary: clampString(form.examPatternSummary, 4000) }
              : {}),
            ...(form.selectionProcessSummary.trim()
              ? { selectionProcessSummary: clampString(form.selectionProcessSummary, 3000) }
              : {}),
            ...(form.physicalMedicalStandards.trim()
              ? { physicalMedicalStandards: clampString(form.physicalMedicalStandards, 4000) }
              : {}),
            ...(form.eligibilityDetails.trim()
              ? { eligibilityDetails: clampString(form.eligibilityDetails, 4000) }
              : {}),
            ...(form.ageLimitSummary.trim()
              ? { ageLimitSummary: clampString(form.ageLimitSummary, 1000) }
              : {}),
          },
        });
      }

      await batchUpsertAdminEntities(ops);
      await loadData();
      resetForm(false, true);
      setNotice(
        isEdit
          ? `Syllabus version "${cleanLabel}" updated${makeActive ? ' and set as active for students' : ''}.`
          : `New syllabus version "${cleanLabel}" published${makeActive ? ' (prior versions preserved in history)' : ''}.`
      );
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Failed to save syllabus version.'));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleArchive = async (item: CourseSyllabusVersion) => {
    setError(null);
    setNotice(null);
    const nextArchived = !item.isArchived;
    try {
      await upsertAdminEntity<CourseSyllabusVersion>(
        'courseSyllabi',
        item.id,
        {
          ...item,
          isArchived: nextArchived,
          isActiveVersion: nextArchived ? false : item.isActiveVersion,
        },
        true
      );
      await loadData();
      setNotice(
        nextArchived
          ? `Syllabus version "${item.versionLabel}" archived (preserved in version history).`
          : `Syllabus version "${item.versionLabel}" restored.`
      );
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Failed to update archive status.'));
    }
  };

  const handleSetActive = async (item: CourseSyllabusVersion) => {
    const parentCourse = courseMap.get(item.courseId);
    if (!parentCourse) {
      setError('Parent course no longer exists.');
      return;
    }
    setError(null);
    setNotice(null);
    try {
      const ops: BatchWriteOperation[] = [
        {
          collectionName: 'courseSyllabi',
          id: item.id,
          isEdit: true,
          payload: { ...item, isActiveVersion: true, isArchived: false, isPublished: true },
        },
      ];
      for (const other of syllabi) {
        if (other.courseId === item.courseId && other.id !== item.id && other.isActiveVersion) {
          ops.push({
            collectionName: 'courseSyllabi',
            id: other.id,
            isEdit: true,
            payload: { ...other, isActiveVersion: false },
          });
        }
      }
      ops.push({
        collectionName: 'courses',
        id: parentCourse.id,
        isEdit: true,
        payload: {
          ...parentCourse,
          activeSyllabusVersionId: item.id,
          verificationStatus: item.verificationStatus,
          ...(item.notificationNumber ? { syllabusNotificationNo: item.notificationNumber } : {}),
          ...(item.notificationYear ? { syllabusYear: item.notificationYear } : {}),
          ...(item.sourceUrl ? { syllabusSourceUrl: item.sourceUrl } : {}),
        },
      });
      await batchUpsertAdminEntities(ops);
      await loadData();
      setNotice(`"${item.versionLabel}" activated for ${parentCourse.title}.`);
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Failed to activate syllabus version.'));
    }
  };

  const handleDelete = async (item: CourseSyllabusVersion) => {
    if (deletingId) return;
    setDeletingId(item.id);
    setError(null);
    setNotice(null);
    try {
      await deleteAdminEntity('courseSyllabi', item.id);
      setConfirmDeleteId(null);
      if (editingId === item.id) resetForm();
      await loadData();
      setNotice(`Syllabus version "${item.versionLabel}" deleted.`);
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Failed to delete syllabus version.'));
    } finally {
      setDeletingId(null);
    }
  };

  const visibleSyllabi = useMemo(
    () => (courseFilter ? syllabi.filter((s) => s.courseId === courseFilter) : syllabi),
    [syllabi, courseFilter]
  );

  return (
    <AppShell
      workspaceTitle="Admin Workspace"
      navItems={ADMIN_NAV_ITEMS}
      pageTitle="Official Syllabi & Exam Patterns"
      breadcrumb="UK Prep / Admin / Syllabi & Patterns"
      isAdminWorkspace
    >
      <div className="space-y-6">
        <div className="bg-panel border border-edge rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-ink">
              Time-Based Syllabus &amp; Pattern Version Manager
            </h2>
            <p className="mt-1 text-xs text-ink-muted max-w-2xl">
              Upload new official syllabi, revised exam patterns, and notification PDFs as Uttarakhand commissions release updates over time. Setting a new version as Active automatically preserves previous versions in version history without deleting student records.
            </p>
          </div>
          <Link
            to="/admin/courses"
            className="text-xs font-semibold text-accent-text hover:underline whitespace-nowrap shrink-0"
          >
            Back to Course Catalogue →
          </Link>
        </div>

        {notice && <SuccessBanner message={notice} />}
        {error && <ErrorState message={error} onRetry={() => void loadData()} />}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 bg-panel border border-edge rounded-xl p-6 shadow-sm h-fit">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-ink">
                {editingId ? 'Edit Syllabus Version' : 'Upload New Syllabus Version'}
              </h2>
              {editingId && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => resetForm(true)}
                  className="inline-flex items-center gap-1 text-xs text-ink-muted hover:text-ink"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Cancel</span>
                </button>
              )}
            </div>

            {courses.length === 0 ? (
              <p className="text-xs text-accent-text">
                Create or sync Courses first before uploading course syllabi.
              </p>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="syl-course" className="text-xs font-medium text-ink-muted">
                      Target Course
                    </label>
                    {form.courseId && (
                      <button
                        type="button"
                        onClick={() => handleLoadFromCourseDefaults(form.courseId)}
                        className="text-[11px] font-semibold text-accent-text hover:underline"
                      >
                        Prefill from Course Overview
                      </button>
                    )}
                  </div>
                  <select
                    id="syl-course"
                    required
                    value={form.courseId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setForm((p) => ({ ...p, courseId: nextId }));
                      setCourseFilter(nextId);
                    }}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink focus:outline-none focus:ring-2 focus:ring-accent"
                  >
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title} ({c.authorityName || examMap.get(c.examinationId)?.code || 'Course'})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="syl-label" className="block text-xs font-medium text-ink-muted mb-1">
                      Version Label
                    </label>
                    <input
                      id="syl-label"
                      type="text"
                      required
                      minLength={2}
                      maxLength={120}
                      value={form.versionLabel}
                      onChange={(e) => setForm((p) => ({ ...p, versionLabel: e.target.value }))}
                      placeholder="e.g., 2025 Revised Official Syllabus"
                      className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink focus:outline-none focus:ring-2 focus:ring-accent"
                    />
                  </div>
                  <div>
                    <label htmlFor="syl-ver" className="block text-xs font-medium text-ink-muted mb-1">
                      Verification Status
                    </label>
                    <select
                      id="syl-ver"
                      value={form.verificationStatus}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          verificationStatus: e.target.value as VerificationStatus,
                        }))
                      }
                      className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink focus:outline-none focus:ring-2 focus:ring-accent"
                    >
                      <option value="verified">Official Syllabus Verified</option>
                      <option value="pending_verification">Syllabus Verification Pending</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="syl-adv" className="block text-xs font-medium text-ink-muted mb-1">
                      Notification / Advt No.
                    </label>
                    <input
                      id="syl-adv"
                      type="text"
                      maxLength={160}
                      value={form.notificationNumber}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, notificationNumber: e.target.value }))
                      }
                      placeholder="Advt / Syllabus No."
                      className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                    />
                  </div>
                  <div>
                    <label htmlFor="syl-year" className="block text-xs font-medium text-ink-muted mb-1">
                      Year
                    </label>
                    <input
                      id="syl-year"
                      type="text"
                      maxLength={20}
                      value={form.notificationYear}
                      onChange={(e) => setForm((p) => ({ ...p, notificationYear: e.target.value }))}
                      placeholder="2025"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink font-mono"
                    />
                  </div>
                  <div>
                    <label htmlFor="syl-date" className="block text-xs font-medium text-ink-muted mb-1">
                      Published Date
                    </label>
                    <input
                      id="syl-date"
                      type="date"
                      value={form.publishedDate}
                      onChange={(e) => setForm((p) => ({ ...p, publishedDate: e.target.value }))}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="syl-url" className="block text-xs font-medium text-ink-muted mb-1">
                    Official Notification / Syllabus PDF URL
                  </label>
                  <input
                    id="syl-url"
                    type="url"
                    maxLength={1000}
                    value={form.sourceUrl}
                    onChange={(e) => setForm((p) => ({ ...p, sourceUrl: e.target.value }))}
                    placeholder="https://psc.uk.gov.in/... or https://sssc.uk.gov.in/..."
                    className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink"
                  />
                </div>

                <div>
                  <label htmlFor="syl-pattern" className="block text-xs font-medium text-ink-muted mb-1">
                    Exam Pattern &amp; Marking Scheme Summary
                  </label>
                  <textarea
                    id="syl-pattern"
                    rows={2}
                    maxLength={5000}
                    value={form.examPatternSummary}
                    onChange={(e) => setForm((p) => ({ ...p, examPatternSummary: e.target.value }))}
                    placeholder="Papers, total marks, duration, negative marking rules..."
                    className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="syl-sel" className="block text-xs font-medium text-ink-muted mb-1">
                      Selection Process
                    </label>
                    <textarea
                      id="syl-sel"
                      rows={2}
                      maxLength={4000}
                      value={form.selectionProcessSummary}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, selectionProcessSummary: e.target.value }))
                      }
                      placeholder="Prelims → Mains → Interview / PET / Typing..."
                      className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                    />
                  </div>
                  <div>
                    <label htmlFor="syl-elig" className="block text-xs font-medium text-ink-muted mb-1">
                      Eligibility &amp; Age Limit
                    </label>
                    <textarea
                      id="syl-elig"
                      rows={2}
                      maxLength={4000}
                      value={form.eligibilityDetails}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, eligibilityDetails: e.target.value }))
                      }
                      placeholder="Educational qualification, essential certificates..."
                      className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="syl-age" className="block text-xs font-medium text-ink-muted mb-1">
                      Age Limit Summary
                    </label>
                    <input
                      id="syl-age"
                      type="text"
                      maxLength={1000}
                      value={form.ageLimitSummary}
                      onChange={(e) => setForm((p) => ({ ...p, ageLimitSummary: e.target.value }))}
                      placeholder="e.g., 21–42 years (with UK domicile relaxations)"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                    />
                  </div>
                  <div>
                    <label htmlFor="syl-notes" className="block text-xs font-medium text-ink-muted mb-1">
                      Revision / Change Notes
                    </label>
                    <input
                      id="syl-notes"
                      type="text"
                      maxLength={4000}
                      value={form.notes}
                      onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                      placeholder="What changed in this notification..."
                      className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="syl-phys" className="block text-xs font-medium text-ink-muted mb-1">
                    Physical &amp; Medical Standards (if applicable)
                  </label>
                  <textarea
                    id="syl-phys"
                    rows={2}
                    maxLength={4000}
                    value={form.physicalMedicalStandards}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, physicalMedicalStandards: e.target.value }))
                    }
                    placeholder="PST height/chest measurements, PET running/throw events, medical vision norms..."
                    className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                  />
                </div>

                <div className="rounded-lg border border-edge bg-subtle p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="syl-stages" className="text-xs font-medium text-ink">
                      Structured Syllabus Stages &amp; Topics (JSON)
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setForm((p) => ({ ...p, stagesJson: SAMPLE_STAGES_TEMPLATE }))}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent-text hover:underline"
                      >
                        <FileCode2 className="w-3 h-3" />
                        <span>Insert Template</span>
                      </button>
                      <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-ink cursor-pointer hover:text-accent-text">
                        <Upload className="w-3 h-3" />
                        <span>Upload JSON</span>
                        <input
                          type="file"
                          accept=".json,application/json"
                          onChange={(e) => void handleStagesFileUpload(e)}
                          className="sr-only"
                        />
                      </label>
                    </div>
                  </div>
                  <textarea
                    id="syl-stages"
                    rows={6}
                    value={form.stagesJson}
                    onChange={(e) => setForm((p) => ({ ...p, stagesJson: e.target.value }))}
                    placeholder='[{"id":"stage-1","title":"Written Exam","marks":"100","papers":[...]}]'
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-edge-strong bg-field text-ink"
                  />
                  <div className="text-[11px]">
                    {stagesValidation.valid ? (
                      <span className="text-emerald-600 dark:text-emerald-400 font-mono tabular-nums">
                        {stagesValidation.stageCount > 0
                          ? `Valid JSON: ${stagesValidation.stageCount} stage(s), ${stagesValidation.paperCount} paper(s)`
                          : 'Optional structured JSON (empty = pattern summary only)'}
                      </span>
                    ) : (
                      <span className="text-red-500">{stagesValidation.error}</span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-ink">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={form.isActiveVersion}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          isActiveVersion: e.target.checked,
                          isArchived: e.target.checked ? false : p.isArchived,
                        }))
                      }
                      className="accent-accent"
                    />
                    <span>Set as Active Official Syllabus</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={form.isPublished}
                      onChange={(e) => setForm((p) => ({ ...p, isPublished: e.target.checked }))}
                      className="accent-accent"
                    />
                    <span>Published to Students</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={form.isArchived}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          isArchived: e.target.checked,
                          isActiveVersion: e.target.checked ? false : p.isActiveVersion,
                        }))
                      }
                      className="accent-accent"
                    />
                    <span>Archived</span>
                  </label>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    {editingId ? <Pencil className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                    <span>
                      {saving
                        ? 'Saving Version...'
                        : editingId
                          ? 'Update Syllabus Version'
                          : 'Publish Syllabus Version'}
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

          <div className="lg:col-span-6 space-y-4">
            <div className="bg-panel border border-edge rounded-xl p-4">
              <label htmlFor="syl-course-filter" className="block text-xs font-medium text-ink-muted mb-1">
                Filter Syllabus Versions by Course ({visibleSyllabi.length})
              </label>
              <select
                id="syl-course-filter"
                value={courseFilter}
                onChange={(e) => setCourseFilter(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink"
              >
                <option value="">All Courses ({syllabi.length} syllabus versions)</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </div>

            {loading ? (
              <LoadingState label="Loading syllabus versions..." />
            ) : visibleSyllabi.length === 0 ? (
              <EmptyState
                title="No syllabus versions recorded yet"
                description="Upload a course syllabus version on the left, or sync the Uttarakhand Government Jobs catalogue from Course Management."
              />
            ) : (
              <div className="bg-panel border border-edge rounded-xl shadow-sm divide-y divide-edge">
                {visibleSyllabi.map((item) => {
                  const course = courseMap.get(item.courseId);
                  const stageCount = parseSyllabusStagesJson(item.stagesJson).length;
                  return (
                    <div
                      key={item.id}
                      className={`p-4 space-y-2 ${editingId === item.id ? 'bg-accent/5' : ''}`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-mono text-accent-text">
                            {item.isActiveVersion ? 'ACTIVE' : item.isArchived ? 'ARCHIVED' : 'HISTORY'}
                            {' · '}
                            {item.verificationStatus === 'verified'
                              ? 'Verified Official'
                              : 'Verification Pending'}
                            {item.notificationYear ? ` · ${item.notificationYear}` : ''}
                            {stageCount > 0 ? ` · ${stageCount} stages` : ''}
                          </div>
                          <h3 className="mt-1 text-sm font-semibold text-ink">
                            {item.versionLabel}
                          </h3>
                          <div className="text-xs text-ink-muted">
                            {course?.title || item.courseId}
                            {item.notificationNumber ? ` · ${item.notificationNumber}` : ''}
                          </div>
                          {item.examPatternSummary && (
                            <p className="mt-1.5 text-xs text-ink-muted line-clamp-2">
                              {item.examPatternSummary}
                            </p>
                          )}
                          <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px]">
                            {item.sourceUrl && (
                              <a
                                href={item.sourceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-accent-text hover:underline"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span>Official Source</span>
                              </a>
                            )}
                            {!item.isActiveVersion && !item.isArchived && (
                              <button
                                type="button"
                                onClick={() => void handleSetActive(item)}
                                className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Make Active</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleToggleArchive(item)}
                              className="inline-flex items-center gap-1 text-ink-muted hover:text-ink"
                            >
                              {item.isArchived ? (
                                <>
                                  <RotateCcw className="w-3 h-3" />
                                  <span>Restore</span>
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
                            aria-label={`Edit ${item.versionLabel}`}
                            onClick={() => {
                              setEditingId(item.id);
                              setForm({
                                courseId: item.courseId,
                                versionLabel: item.versionLabel,
                                notificationNumber: item.notificationNumber || '',
                                notificationYear: item.notificationYear || '',
                                publishedDate: item.publishedDate || '',
                                sourceUrl: item.sourceUrl || '',
                                verificationStatus: item.verificationStatus,
                                examPatternSummary: item.examPatternSummary || '',
                                selectionProcessSummary: item.selectionProcessSummary || '',
                                physicalMedicalStandards: item.physicalMedicalStandards || '',
                                eligibilityDetails: item.eligibilityDetails || '',
                                ageLimitSummary: item.ageLimitSummary || '',
                                stagesJson: item.stagesJson || '',
                                notes: item.notes || '',
                                isActiveVersion: item.isActiveVersion,
                                isArchived: item.isArchived,
                                isPublished: item.isPublished,
                              });
                              setConfirmDeleteId(null);
                              setError(null);
                              setNotice(null);
                            }}
                            className="p-2 rounded-lg text-ink-muted hover:text-ink hover:bg-subtle transition-colors"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>

                          {confirmDeleteId === item.id ? (
                            <div className="inline-flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/10 px-2 py-1 text-[11px]">
                              <button
                                type="button"
                                disabled={deletingId === item.id}
                                onClick={() => void handleDelete(item)}
                                className="font-semibold text-red-600 dark:text-red-400 hover:underline"
                              >
                                {deletingId === item.id ? 'Deleting...' : 'Confirm'}
                              </button>
                              <span className="text-ink-faint">/</span>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="text-ink-muted hover:text-ink"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              aria-label={`Delete ${item.versionLabel}`}
                              onClick={() => setConfirmDeleteId(item.id)}
                              className="p-2 rounded-lg text-ink-muted hover:text-red-500 hover:bg-red-500/10 transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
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

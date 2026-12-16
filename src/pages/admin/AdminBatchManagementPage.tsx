import { FormEvent, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Archive,
  ArrowUpDown,
  CheckCircle2,
  EyeOff,
  Layers,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { AppShell } from '../../components/ui/AppShell';
import { EmptyState, ErrorState, LoadingState, SuccessBanner } from '../../components/ui/StateBlocks';
import { ADMIN_NAV_ITEMS } from '../../config/navigation';
import { useAuth } from '../../context/AuthContext';
import {
  collectCourseContentIds,
  getBatchStatusDisplay,
  normalizeUniqueIdArray,
  validateBatchInput,
} from '../../lib/batchAccess';
import { safeSortOrder } from '../../lib/syllabusHierarchy';
import {
  fetchAllAdminCollection,
  formatFirestoreErrorMessage,
  generateSafeId,
  saveBatchByAdmin,
  updateBatchStatusByAdmin,
} from '../../services/firestoreService';
import {
  BLUEPRINT_LIMITS,
  Batch,
  BatchEnrollment,
  BatchStatus,
  Chapter,
  Course,
  Examination,
  Question,
  StudyMaterial,
  Subject,
  TestPaper,
  Topic,
  Unit,
} from '../../types/academic';

type ContentTabKey =
  | 'courses'
  | 'subjects'
  | 'units'
  | 'chapters'
  | 'topics'
  | 'materials'
  | 'questions'
  | 'tests';

type SortField = 'updatedAt' | 'name' | 'sessionYear' | 'students' | 'status';

interface BatchFormState {
  name: string;
  examinationId: string;
  courseId: string;
  sessionYear: string;
  description: string;
  startDate: string;
  endDate: string;
  status: BatchStatus;
  assignedCourseIds: string[];
  assignedSubjectIds: string[];
  assignedUnitIds: string[];
  assignedChapterIds: string[];
  assignedTopicIds: string[];
  assignedMaterialIds: string[];
  assignedQuestionIds: string[];
  assignedTestIds: string[];
}

function createEmptyBatchForm(examId = '', courseId = ''): BatchFormState {
  return {
    name: '',
    examinationId: examId,
    courseId,
    sessionYear: String(new Date().getFullYear()),
    description: '',
    startDate: '',
    endDate: '',
    status: 'draft',
    assignedCourseIds: courseId ? [courseId] : [],
    assignedSubjectIds: [],
    assignedUnitIds: [],
    assignedChapterIds: [],
    assignedTopicIds: [],
    assignedMaterialIds: [],
    assignedQuestionIds: [],
    assignedTestIds: [],
  };
}

function formatTimestampDate(value: unknown): string {
  if (!value) return '—';
  if (typeof value === 'string') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? '—' : parsed.toLocaleDateString('en-IN');
  }
  if (typeof value === 'object' && value !== null) {
    const record = value as { toDate?: () => Date; seconds?: number };
    if (typeof record.toDate === 'function') {
      return record.toDate().toLocaleDateString('en-IN');
    }
    if (typeof record.seconds === 'number') {
      return new Date(record.seconds * 1000).toLocaleDateString('en-IN');
    }
  }
  return '—';
}

function toTimestampMillis(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? 0 : ms;
  }
  if (typeof value === 'object' && value !== null) {
    const record = value as { toMillis?: () => number; seconds?: number };
    if (typeof record.toMillis === 'function') return record.toMillis();
    if (typeof record.seconds === 'number') return record.seconds * 1000;
  }
  return 0;
}

function statusToneClasses(tone: 'emerald' | 'amber' | 'slate' | 'red'): string {
  switch (tone) {
    case 'emerald':
      return 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300';
    case 'amber':
      return 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300';
    case 'red':
      return 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300';
    default:
      return 'bg-subtle border-edge text-ink-muted';
  }
}

export function AdminBatchManagementPage() {
  const { firebaseUser } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [mutatingId, setMutatingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [batches, setBatches] = useState<Batch[]>([]);
  const [batchEnrollments, setBatchEnrollments] = useState<BatchEnrollment[]>([]);
  const [exams, setExams] = useState<Examination[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [studyMaterials, setStudyMaterials] = useState<StudyMaterial[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [tests, setTests] = useState<TestPaper[]>([]);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<BatchFormState>(() => createEmptyBatchForm());
  const [contentTab, setContentTab] = useState<ContentTabKey>('subjects');
  const [contentSearch, setContentSearch] = useState('');

  // Table search, filter, sort
  const [searchTerm, setSearchTerm] = useState('');
  const [examFilter, setExamFilter] = useState('ALL');
  const [courseFilter, setCourseFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | BatchStatus>('ALL');
  const [yearFilter, setYearFilter] = useState('ALL');
  const [sortField, setSortField] = useState<SortField>('updatedAt');
  const [sortAsc, setSortAsc] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [
        batchList,
        enrollmentList,
        examList,
        courseList,
        subjectList,
        unitList,
        chapterList,
        topicList,
        materialList,
        questionList,
        testList,
      ] = await Promise.all([
        fetchAllAdminCollection<Batch>('batches'),
        fetchAllAdminCollection<BatchEnrollment>('batchEnrollments'),
        fetchAllAdminCollection<Examination>('examinations'),
        fetchAllAdminCollection<Course>('courses'),
        fetchAllAdminCollection<Subject>('subjects'),
        fetchAllAdminCollection<Unit>('units'),
        fetchAllAdminCollection<Chapter>('chapters'),
        fetchAllAdminCollection<Topic>('topics'),
        fetchAllAdminCollection<StudyMaterial>('studyMaterials'),
        fetchAllAdminCollection<Question>('questions'),
        fetchAllAdminCollection<TestPaper>('tests'),
      ]);

      const sortedExams = [...examList].sort((a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder));
      const sortedCourses = [...courseList].sort((a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder));
      const sortedSubjects = [...subjectList].sort((a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder));

      setBatches(batchList);
      setBatchEnrollments(enrollmentList);
      setExams(sortedExams);
      setCourses(sortedCourses);
      setSubjects(sortedSubjects);
      setUnits([...unitList].sort((a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder)));
      setChapters([...chapterList].sort((a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder)));
      setTopics([...topicList].sort((a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder)));
      setStudyMaterials(materialList);
      setQuestions(questionList);
      setTests(testList);

      if (!form.examinationId && sortedExams[0]) {
        const defaultCourse = sortedCourses.find((c) => c.examinationId === sortedExams[0].id);
        setForm((prev) =>
          prev.examinationId
            ? prev
            : createEmptyBatchForm(sortedExams[0].id, defaultCourse?.id || '')
        );
      }
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Unable to load batch management workspace.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const examMap = useMemo(() => new Map(exams.map((e) => [e.id, e])), [exams]);
  const courseMap = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);
  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  const activeEnrollmentCountByBatch = useMemo(() => {
    const map = new Map<string, number>();
    for (const enr of batchEnrollments) {
      if (enr.status === 'active') {
        map.set(enr.batchId, (map.get(enr.batchId) || 0) + 1);
      }
    }
    return map;
  }, [batchEnrollments]);

  const coursesForSelectedFormExam = useMemo(
    () => courses.filter((c) => !form.examinationId || c.examinationId === form.examinationId),
    [courses, form.examinationId]
  );

  const coursesForFilterExam = useMemo(
    () => (examFilter === 'ALL' ? courses : courses.filter((c) => c.examinationId === examFilter)),
    [courses, examFilter]
  );

  const distinctYears = useMemo(() => {
    const set = new Set<string>();
    for (const b of batches) {
      if (b.sessionYear) set.add(b.sessionYear);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [batches]);

  const kpis = useMemo(() => {
    let published = 0;
    let draftOrUnpublished = 0;
    let archived = 0;
    for (const b of batches) {
      if (b.status === 'published') published += 1;
      else if (b.status === 'archived') archived += 1;
      else draftOrUnpublished += 1;
    }
    const activeStudents = batchEnrollments.filter((e) => e.status === 'active').length;
    return {
      total: batches.length,
      published,
      draftOrUnpublished,
      archived,
      activeStudents,
    };
  }, [batches, batchEnrollments]);

  const filteredAndSortedBatches = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = batches.filter((b) => {
      if (examFilter !== 'ALL' && b.examinationId !== examFilter) return false;
      if (courseFilter !== 'ALL' && b.courseId !== courseFilter) return false;
      if (statusFilter !== 'ALL' && b.status !== statusFilter) return false;
      if (yearFilter !== 'ALL' && b.sessionYear !== yearFilter) return false;
      if (!q) return true;
      const examTitle = examMap.get(b.examinationId)?.title || '';
      const courseTitle = courseMap.get(b.courseId)?.title || '';
      return (
        b.name.toLowerCase().includes(q) ||
        b.id.toLowerCase().includes(q) ||
        b.sessionYear.toLowerCase().includes(q) ||
        examTitle.toLowerCase().includes(q) ||
        courseTitle.toLowerCase().includes(q)
      );
    });

    list.sort((a, b) => {
      let cmp = 0;
      if (sortField === 'name') cmp = a.name.localeCompare(b.name);
      else if (sortField === 'sessionYear') cmp = a.sessionYear.localeCompare(b.sessionYear);
      else if (sortField === 'status') cmp = a.status.localeCompare(b.status);
      else if (sortField === 'students') {
        cmp = (activeEnrollmentCountByBatch.get(a.id) || 0) - (activeEnrollmentCountByBatch.get(b.id) || 0);
      } else {
        cmp = toTimestampMillis(a.updatedAt) - toTimestampMillis(b.updatedAt);
      }
      return sortAsc ? cmp : -cmp;
    });

    return list;
  }, [
    batches,
    searchTerm,
    examFilter,
    courseFilter,
    statusFilter,
    yearFilter,
    sortField,
    sortAsc,
    examMap,
    courseMap,
    activeEnrollmentCountByBatch,
  ]);

  const handleToggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortAsc((prev) => !prev);
    } else {
      setSortField(field);
      setSortAsc(field === 'name');
    }
  };

  const openCreateForm = () => {
    const defaultExamId = exams[0]?.id || '';
    const defaultCourseId = courses.find((c) => c.examinationId === defaultExamId)?.id || '';
    setEditingId(null);
    setForm(createEmptyBatchForm(defaultExamId, defaultCourseId));
    setContentTab('subjects');
    setContentSearch('');
    setShowForm(true);
    setError(null);
    setNotice(null);
  };

  const openEditForm = (batch: Batch) => {
    setEditingId(batch.id);
    setForm({
      name: batch.name,
      examinationId: batch.examinationId,
      courseId: batch.courseId,
      sessionYear: batch.sessionYear,
      description: batch.description || '',
      startDate: batch.startDate || '',
      endDate: batch.endDate || '',
      status: batch.status,
      assignedCourseIds: normalizeUniqueIdArray(batch.assignedCourseIds),
      assignedSubjectIds: normalizeUniqueIdArray(batch.assignedSubjectIds),
      assignedUnitIds: normalizeUniqueIdArray(batch.assignedUnitIds),
      assignedChapterIds: normalizeUniqueIdArray(batch.assignedChapterIds),
      assignedTopicIds: normalizeUniqueIdArray(batch.assignedTopicIds),
      assignedMaterialIds: normalizeUniqueIdArray(batch.assignedMaterialIds),
      assignedQuestionIds: normalizeUniqueIdArray(batch.assignedQuestionIds),
      assignedTestIds: normalizeUniqueIdArray(batch.assignedTestIds),
    });
    setContentTab('subjects');
    setContentSearch('');
    setShowForm(true);
    setError(null);
    setNotice(null);
  };

  const handleAutoSelectCourseContent = () => {
    if (!form.courseId) return;
    const collected = collectCourseContentIds(form.courseId, {
      courses,
      subjects,
      units,
      chapters,
      topics,
      studyMaterials,
      questions,
      tests,
    });
    setForm((prev) => ({
      ...prev,
      ...collected,
    }));
    setNotice(
      `Connected ${collected.assignedSubjectIds.length} subjects, ${collected.assignedTopicIds.length} topics, ${collected.assignedMaterialIds.length} materials, ${collected.assignedQuestionIds.length} questions, and ${collected.assignedTestIds.length} tests from "${courseMap.get(form.courseId)?.title || form.courseId}".`
    );
  };

  const handleClearSelections = () => {
    setForm((prev) => ({
      ...prev,
      assignedCourseIds: [],
      assignedSubjectIds: [],
      assignedUnitIds: [],
      assignedChapterIds: [],
      assignedTopicIds: [],
      assignedMaterialIds: [],
      assignedQuestionIds: [],
      assignedTestIds: [],
    }));
  };

  const toggleAssignedId = (
    field:
      | 'assignedCourseIds'
      | 'assignedSubjectIds'
      | 'assignedUnitIds'
      | 'assignedChapterIds'
      | 'assignedTopicIds'
      | 'assignedMaterialIds'
      | 'assignedQuestionIds'
      | 'assignedTestIds',
    id: string
  ) => {
    setForm((prev) => {
      const current = prev[field];
      if (current.includes(id)) {
        return { ...prev, [field]: current.filter((item) => item !== id) };
      }
      if (current.length >= BLUEPRINT_LIMITS.MAX_BATCH_ASSIGNED_ITEMS) {
        setError(`Maximum ${BLUEPRINT_LIMITS.MAX_BATCH_ASSIGNED_ITEMS} items can be assigned per category.`);
        return prev;
      }
      return { ...prev, [field]: [...current, id] };
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || saving) return;

    setError(null);
    setNotice(null);

    const validation = validateBatchInput(form, exams, courses);
    if (!validation.valid || !validation.normalized) {
      setError(validation.error || 'Please check the batch form fields.');
      return;
    }

    setSaving(true);
    try {
      const targetId = editingId || generateSafeId('batch');
      await saveBatchByAdmin({
        id: targetId,
        payload: validation.normalized,
        adminUid: firebaseUser.uid,
        isEdit: Boolean(editingId),
      });

      await loadData();
      setNotice(
        editingId
          ? `Updated batch "${validation.normalized.name}" successfully.`
          : `Created batch "${validation.normalized.name}" (${validation.normalized.status}).`
      );
      setShowForm(false);
      setEditingId(null);
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Failed to save batch.'));
    } finally {
      setSaving(false);
    }
  };

  const handleStatusTransition = async (batch: Batch, nextStatus: BatchStatus) => {
    if (mutatingId) return;
    setMutatingId(batch.id);
    setError(null);
    setNotice(null);
    try {
      await updateBatchStatusByAdmin(batch.id, nextStatus);
      setBatches((prev) =>
        prev.map((item) =>
          item.id === batch.id
            ? { ...item, status: nextStatus, isPublished: nextStatus === 'published' }
            : item
        )
      );
      setNotice(`Updated "${batch.name}" status to ${nextStatus}.`);
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Failed to update batch status.'));
    } finally {
      setMutatingId(null);
    }
  };

  const contentSelectorItems = useMemo(() => {
    const q = contentSearch.trim().toLowerCase();
    const matchText = (text: string) => !q || text.toLowerCase().includes(q);

    switch (contentTab) {
      case 'courses':
        return courses
          .filter((c) => c.status !== 'archived' && matchText(`${c.title} ${c.id}`))
          .map((c) => ({
            id: c.id,
            title: c.title,
            meta: `${examMap.get(c.examinationId)?.code || c.examinationId} · ${c.level}`,
            checked: form.assignedCourseIds.includes(c.id),
            field: 'assignedCourseIds' as const,
          }));
      case 'subjects':
        return subjects
          .filter((s) => matchText(`${s.title} ${s.id}`))
          .map((s) => ({
            id: s.id,
            title: s.title,
            meta: `${courseMap.get(s.courseId)?.title || s.courseId} · ${s.scope}`,
            checked: form.assignedSubjectIds.includes(s.id),
            field: 'assignedSubjectIds' as const,
          }));
      case 'units':
        return units
          .filter((u) => matchText(`${u.title} ${u.id}`))
          .map((u) => ({
            id: u.id,
            title: u.title,
            meta: subjectMap.get(u.subjectId)?.title || u.subjectId,
            checked: form.assignedUnitIds.includes(u.id),
            field: 'assignedUnitIds' as const,
          }));
      case 'chapters':
        return chapters
          .filter((c) => matchText(`${c.title} ${c.id}`))
          .map((c) => ({
            id: c.id,
            title: c.title,
            meta: subjectMap.get(c.subjectId)?.title || c.subjectId,
            checked: form.assignedChapterIds.includes(c.id),
            field: 'assignedChapterIds' as const,
          }));
      case 'topics':
        return topics
          .filter((t) => matchText(`${t.title} ${t.id}`))
          .slice(0, 250)
          .map((t) => ({
            id: t.id,
            title: t.title,
            meta: subjectMap.get(t.subjectId)?.title || t.subjectId,
            checked: form.assignedTopicIds.includes(t.id),
            field: 'assignedTopicIds' as const,
          }));
      case 'materials':
        return studyMaterials
          .filter((m) => matchText(`${m.title} ${m.materialType} ${m.id}`))
          .slice(0, 250)
          .map((m) => ({
            id: m.id,
            title: m.title,
            meta: `${m.materialType} · ${subjectMap.get(m.subjectId)?.title || m.subjectId}`,
            checked: form.assignedMaterialIds.includes(m.id),
            field: 'assignedMaterialIds' as const,
          }));
      case 'questions':
        return questions
          .filter((item) =>
            matchText(`${item.stem} ${item.questionType} ${item.examName || ''} ${item.examYear || ''} ${item.id}`)
          )
          .slice(0, 250)
          .map((item) => ({
            id: item.id,
            title: item.stem.slice(0, 140),
            meta: `${item.questionType === 'pyq' ? `Verified PYQ ${item.examName || ''} ${item.examYear || ''}` : item.questionType.toUpperCase()} · ${subjectMap.get(item.subjectId)?.title || item.subjectId}`,
            checked: form.assignedQuestionIds.includes(item.id),
            field: 'assignedQuestionIds' as const,
          }));
      case 'tests':
        return tests
          .filter((t) => matchText(`${t.title} ${t.testType} ${t.id}`))
          .map((t) => ({
            id: t.id,
            title: t.title,
            meta: `${t.testType} · ${t.questionCount} Qs · ${t.totalMarks} marks`,
            checked: form.assignedTestIds.includes(t.id),
            field: 'assignedTestIds' as const,
          }));
    }
  }, [
    contentTab,
    contentSearch,
    courses,
    subjects,
    units,
    chapters,
    topics,
    studyMaterials,
    questions,
    tests,
    examMap,
    courseMap,
    subjectMap,
    form,
  ]);

  const contentTabs: Array<{ id: ContentTabKey; label: string; count: number }> = [
    { id: 'courses', label: 'Courses', count: form.assignedCourseIds.length },
    { id: 'subjects', label: 'Subjects', count: form.assignedSubjectIds.length },
    { id: 'units', label: 'Units', count: form.assignedUnitIds.length },
    { id: 'chapters', label: 'Chapters', count: form.assignedChapterIds.length },
    { id: 'topics', label: 'Topics', count: form.assignedTopicIds.length },
    { id: 'materials', label: 'Materials', count: form.assignedMaterialIds.length },
    { id: 'questions', label: 'MCQs & PYQs', count: form.assignedQuestionIds.length },
    { id: 'tests', label: 'Tests', count: form.assignedTestIds.length },
  ];

  return (
    <AppShell
      workspaceTitle="Admin Workspace"
      navItems={ADMIN_NAV_ITEMS}
      pageTitle="Batch Management"
      breadcrumb="UK Prep / Admin / Batches"
      isAdminWorkspace
      headerAction={
        <button
          type="button"
          onClick={openCreateForm}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-accent text-accent-ink text-xs font-semibold hover:bg-accent-hover transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>Create Batch</span>
        </button>
      }
    >
      <div className="space-y-6">
        {/* Live KPI Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {[
            { label: 'Total Batches', value: kpis.total },
            { label: 'Published', value: kpis.published },
            { label: 'Draft / Unpublished', value: kpis.draftOrUnpublished },
            { label: 'Archived', value: kpis.archived },
            { label: 'Active Batch Enrollments', value: kpis.activeStudents },
          ].map((stat) => (
            <div key={stat.label} className="bg-panel border border-edge rounded-xl p-4 shadow-sm">
              <div className="text-xs font-medium text-ink-muted">{stat.label}</div>
              <div className="mt-1 text-2xl font-bold text-ink tabular-nums">{stat.value}</div>
            </div>
          ))}
        </section>

        {notice && <SuccessBanner message={notice} />}
        {error && <ErrorState message={error} />}

        {/* Create / Edit Batch Drawer Card */}
        {showForm && (
          <form
            onSubmit={handleSubmit}
            className="bg-panel border border-edge rounded-xl p-5 md:p-6 shadow-sm space-y-5"
          >
            <div className="flex items-center justify-between border-b border-edge pb-3">
              <div>
                <h2 className="text-base font-semibold text-ink">
                  {editingId ? 'Edit Batch & Academic Content' : 'Create New Cohort Batch'}
                </h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Connect existing UK Prep examinations, courses, and academic resources without duplicating records.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  setEditingId(null);
                }}
                className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-subtle"
                aria-label="Close batch form"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2">
                <label htmlFor="batch-name" className="block text-xs font-medium text-ink-muted mb-1">
                  Batch Name *
                </label>
                <input
                  id="batch-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={160}
                  value={form.name}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="e.g., UKPSC Upper PCS Integrated Batch 2026"
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>

              <div>
                <label htmlFor="batch-session" className="block text-xs font-medium text-ink-muted mb-1">
                  Academic / Session Year *
                </label>
                <input
                  id="batch-session"
                  type="text"
                  required
                  minLength={4}
                  maxLength={20}
                  value={form.sessionYear}
                  onChange={(e) => setForm((p) => ({ ...p, sessionYear: e.target.value }))}
                  placeholder="e.g., 2026 or 2026-27"
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink font-mono focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>

              <div>
                <label htmlFor="batch-exam" className="block text-xs font-medium text-ink-muted mb-1">
                  Examination *
                </label>
                <select
                  id="batch-exam"
                  required
                  value={form.examinationId}
                  onChange={(e) => {
                    const nextExamId = e.target.value;
                    const firstCourse = courses.find((c) => c.examinationId === nextExamId);
                    setForm((p) => ({
                      ...p,
                      examinationId: nextExamId,
                      courseId: firstCourse?.id || '',
                      assignedCourseIds: firstCourse ? [firstCourse.id] : [],
                    }));
                  }}
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink"
                >
                  {exams.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.title} ({ex.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="batch-course" className="block text-xs font-medium text-ink-muted mb-1">
                  Parent Course *
                </label>
                <select
                  id="batch-course"
                  required
                  value={form.courseId}
                  onChange={(e) => {
                    const nextCourseId = e.target.value;
                    setForm((p) => ({
                      ...p,
                      courseId: nextCourseId,
                      assignedCourseIds:
                        p.assignedCourseIds.length === 0 && nextCourseId
                          ? [nextCourseId]
                          : p.assignedCourseIds,
                    }));
                  }}
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink"
                >
                  <option value="">Select parent course</option>
                  {coursesForSelectedFormExam.map((crs) => (
                    <option key={crs.id} value={crs.id}>
                      {crs.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="batch-status" className="block text-xs font-medium text-ink-muted mb-1">
                  Batch Status *
                </label>
                <select
                  id="batch-status"
                  value={form.status}
                  onChange={(e) => setForm((p) => ({ ...p, status: e.target.value as BatchStatus }))}
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink"
                >
                  <option value="draft">Draft (Admin only)</option>
                  <option value="published">Published (Visible to students)</option>
                  <option value="unpublished">Unpublished (Hidden)</option>
                  <option value="archived">Archived (Read-only historical)</option>
                </select>
              </div>

              <div>
                <label htmlFor="batch-start" className="block text-xs font-medium text-ink-muted mb-1">
                  Start Date
                </label>
                <input
                  id="batch-start"
                  type="date"
                  value={form.startDate}
                  onChange={(e) => setForm((p) => ({ ...p, startDate: e.target.value }))}
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink font-mono"
                />
              </div>

              <div>
                <label htmlFor="batch-end" className="block text-xs font-medium text-ink-muted mb-1">
                  End Date
                </label>
                <input
                  id="batch-end"
                  type="date"
                  value={form.endDate}
                  onChange={(e) => setForm((p) => ({ ...p, endDate: e.target.value }))}
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink font-mono"
                />
              </div>

              <div className="md:col-span-3">
                <label htmlFor="batch-desc" className="block text-xs font-medium text-ink-muted mb-1">
                  Batch Description
                </label>
                <textarea
                  id="batch-desc"
                  rows={3}
                  maxLength={3000}
                  value={form.description}
                  onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder="Outline cohort schedule, target examination stages, and included study resources..."
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink"
                />
              </div>
            </div>

            {/* Connect Existing Academic Content */}
            <div className="border border-edge rounded-xl p-4 bg-canvas space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-ink">
                    Assign Existing Academic Content
                  </h3>
                  <p className="text-xs text-ink-muted">
                    Link existing courses, subjects, units, chapters, topics, materials, MCQs, verified PYQs, and tests by ID.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!form.courseId}
                    onClick={handleAutoSelectCourseContent}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-accent/40 bg-accent/10 text-accent-text text-xs font-semibold hover:bg-accent/20 disabled:opacity-50 transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Auto-Select Course Content</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleClearSelections}
                    className="px-3 py-1.5 rounded-lg border border-edge-strong bg-subtle text-xs font-medium text-ink-muted hover:text-ink transition-colors"
                  >
                    Clear All
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {contentTabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setContentTab(tab.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors tabular-nums ${
                      contentTab === tab.id
                        ? 'bg-accent text-accent-ink border-accent'
                        : 'bg-panel text-ink-muted border-edge hover:text-ink'
                    }`}
                  >
                    {tab.label} ({tab.count})
                  </button>
                ))}
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-ink-faint absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={contentSearch}
                  onChange={(e) => setContentSearch(e.target.value)}
                  placeholder={`Filter ${contentTab}...`}
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                />
              </div>

              <div className="max-h-64 overflow-y-auto border border-edge rounded-lg bg-panel divide-y divide-edge">
                {contentSelectorItems.length === 0 ? (
                  <div className="p-4 text-xs text-ink-muted text-center">
                    No matching records found in {contentTab}.
                  </div>
                ) : (
                  contentSelectorItems.map((item) => (
                    <label
                      key={item.id}
                      className="flex items-start gap-3 px-3 py-2.5 text-xs hover:bg-subtle cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={item.checked}
                        onChange={() => toggleAssignedId(item.field, item.id)}
                        className="mt-0.5 rounded border-edge-strong text-accent focus:ring-accent"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-ink truncate">{item.title}</div>
                        <div className="text-[11px] text-ink-muted truncate">{item.meta}</div>
                      </div>
                    </label>
                  ))
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-edge">
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  setEditingId(null);
                }}
                className="px-4 py-2 rounded-lg border border-edge-strong bg-subtle text-xs font-medium text-ink hover:bg-canvas"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-accent text-accent-ink text-xs font-semibold hover:bg-accent-hover disabled:opacity-60"
              >
                {saving ? 'Saving Batch...' : editingId ? 'Save Changes' : 'Create Batch'}
              </button>
            </div>
          </form>
        )}

        {/* Filters & Search Toolbar */}
        <section className="bg-panel border border-edge rounded-xl p-4 shadow-sm space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            <div className="relative md:col-span-2">
              <Search className="w-4 h-4 text-ink-faint absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search batch name, ID, exam, course, or year..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
              />
            </div>

            <select
              aria-label="Filter by examination"
              value={examFilter}
              onChange={(e) => {
                setExamFilter(e.target.value);
                setCourseFilter('ALL');
              }}
              className="px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
            >
              <option value="ALL">All Examinations</option>
              {exams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.title}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by course"
              value={courseFilter}
              onChange={(e) => setCourseFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
            >
              <option value="ALL">All Courses</option>
              {coursesForFilterExam.map((crs) => (
                <option key={crs.id} value={crs.id}>
                  {crs.title}
                </option>
              ))}
            </select>

            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'ALL' | BatchStatus)}
                className="px-2.5 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
              >
                <option value="ALL">All Status</option>
                <option value="published">Published</option>
                <option value="draft">Draft</option>
                <option value="unpublished">Unpublished</option>
                <option value="archived">Archived</option>
              </select>

              <select
                aria-label="Filter by session year"
                value={yearFilter}
                onChange={(e) => setYearFilter(e.target.value)}
                className="px-2.5 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink font-mono"
              >
                <option value="ALL">All Years</option>
                {distinctYears.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>

        {/* Batches Table */}
        {loading ? (
          <LoadingState label="Loading cohort batches..." />
        ) : filteredAndSortedBatches.length === 0 ? (
          <EmptyState
            title="No batches match your filters"
            description="Create a batch to organize courses, subjects, study materials, MCQs, verified PYQs, and tests for a session year."
            action={
              <button
                type="button"
                onClick={openCreateForm}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-accent text-accent-ink text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create First Batch</span>
              </button>
            }
          />
        ) : (
          <div className="bg-panel border border-edge rounded-xl shadow-sm overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-edge text-xs text-ink-muted">
                  <th className="py-3 px-4 font-medium">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('name')}
                      className="inline-flex items-center gap-1 hover:text-ink"
                    >
                      <span>Batch</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4 font-medium">Examination &amp; Course</th>
                  <th className="py-3 px-4 font-medium">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('sessionYear')}
                      className="inline-flex items-center gap-1 hover:text-ink"
                    >
                      <span>Session &amp; Schedule</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4 font-medium">Assigned Content</th>
                  <th className="py-3 px-4 font-medium">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('students')}
                      className="inline-flex items-center gap-1 hover:text-ink"
                    >
                      <span>Students</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4 font-medium">
                    <button
                      type="button"
                      onClick={() => handleToggleSort('status')}
                      className="inline-flex items-center gap-1 hover:text-ink"
                    >
                      <span>Status</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-edge">
                {filteredAndSortedBatches.map((batch) => {
                  const exam = examMap.get(batch.examinationId);
                  const course = courseMap.get(batch.courseId);
                  const studentCount = activeEnrollmentCountByBatch.get(batch.id) || 0;
                  const statusDisplay = getBatchStatusDisplay(batch.status);
                  const isBusy = mutatingId === batch.id;

                  return (
                    <tr key={batch.id} className="align-top">
                      <td className="py-3.5 px-4">
                        <div className="font-medium text-ink flex items-center gap-1.5">
                          <Layers className="w-3.5 h-3.5 text-accent-text shrink-0" />
                          <span>{batch.name}</span>
                        </div>
                        <div className="text-[11px] font-mono text-ink-faint mt-0.5">{batch.id}</div>
                      </td>

                      <td className="py-3.5 px-4 text-xs">
                        <div className="font-medium text-ink">{course?.title || batch.courseId}</div>
                        <div className="text-ink-muted mt-0.5">
                          {exam?.title || batch.examinationId}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-xs tabular-nums">
                        <div className="font-mono font-semibold text-ink">{batch.sessionYear}</div>
                        <div className="text-ink-muted mt-0.5">
                          {batch.startDate || 'Open'} — {batch.endDate || 'Ongoing'}
                        </div>
                        <div className="text-[11px] text-ink-faint mt-0.5">
                          Updated {formatTimestampDate(batch.updatedAt)}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-xs text-ink-muted tabular-nums">
                        <div>
                          {batch.assignedCourseIds.length} courses · {batch.assignedSubjectIds.length} subjects
                        </div>
                        <div className="mt-0.5">
                          {batch.assignedTopicIds.length} topics · {batch.assignedMaterialIds.length} materials
                        </div>
                        <div className="mt-0.5">
                          {batch.assignedQuestionIds.length} Qs · {batch.assignedTestIds.length} tests
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-xs tabular-nums">
                        <Link
                          to={`/admin/students?tab=batch-enrollments&batchId=${encodeURIComponent(batch.id)}`}
                          className="inline-flex items-center gap-1 font-semibold text-accent-text hover:underline"
                        >
                          <Users className="w-3.5 h-3.5" />
                          <span>{studentCount} enrolled</span>
                        </Link>
                      </td>

                      <td className="py-3.5 px-4 text-xs">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-semibold ${statusToneClasses(statusDisplay.tone)}`}
                        >
                          {statusDisplay.label}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditForm(batch)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-edge-strong bg-subtle text-ink hover:bg-canvas"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>Edit</span>
                          </button>

                          {batch.status !== 'published' ? (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleStatusTransition(batch, 'published')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-60"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Publish</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleStatusTransition(batch, 'unpublished')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 disabled:opacity-60"
                            >
                              <EyeOff className="w-3 h-3" />
                              <span>Unpublish</span>
                            </button>
                          )}

                          {batch.status !== 'archived' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleStatusTransition(batch, 'archived')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-edge-strong bg-subtle text-ink-muted hover:text-ink disabled:opacity-60"
                            >
                              <Archive className="w-3 h-3" />
                              <span>Archive</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AppShell>
  );
}

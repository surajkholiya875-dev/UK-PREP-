import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, GitMerge, Pencil, Plus, Trash2, X } from 'lucide-react';
import { LinkedCoursesSelector } from '../../components/admin/LinkedCoursesSelector';
import { OrphanedCourseRepairCard } from '../../components/admin/OrphanedCourseRepairCard';
import { UnassignedSubjectRepairCard } from '../../components/admin/UnassignedSubjectRepairCard';
import { AppShell } from '../../components/ui/AppShell';
import { EmptyState, ErrorState, LoadingState, SuccessBanner } from '../../components/ui/StateBlocks';
import { ADMIN_NAV_ITEMS } from '../../config/navigation';
import { useAuth } from '../../context/AuthContext';
import { discoverPrimaryUkpcsCourse } from '../../lib/courseRelationshipRepair';
import {
  buildSubjectConsolidationPlan,
  CANONICAL_SUBJECT_PRESETS,
  resolveOrderedTopicsForSubjectIds,
  safeSortOrder,
} from '../../lib/syllabusHierarchy';
import {
  clampString,
  deleteAdminEntity,
  fetchAllAdminCollection,
  formatFirestoreErrorMessage,
  generateSafeId,
  upsertAdminEntity,
} from '../../services/firestoreService';
import {
  Chapter,
  Course,
  Examination,
  Question,
  StudyMaterial,
  Subject,
  SubjectScope,
  TestPaper,
  Topic,
  Unit,
} from '../../types/academic';

export function AdminSubjectsPage() {
  const { firebaseUser } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [examinations, setExaminations] = useState<Examination[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [materials, setMaterials] = useState<StudyMaterial[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [tests, setTests] = useState<TestPaper[]>([]);

  const [selectedExaminationId, setSelectedExaminationId] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [consolidating, setConsolidating] = useState(false);

  const [form, setForm] = useState({
    courseId: '',
    linkedCourseIds: [] as string[],
    title: '',
    scope: 'general' as SubjectScope,
    description: '',
    sortOrder: 1,
    isPublished: true,
  });

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [subs, crs, exs, unts, chps, tpcs, mats, qs, tsts] = await Promise.all([
        fetchAllAdminCollection<Subject>('subjects'),
        fetchAllAdminCollection<Course>('courses'),
        fetchAllAdminCollection<Examination>('examinations'),
        fetchAllAdminCollection<Unit>('units'),
        fetchAllAdminCollection<Chapter>('chapters'),
        fetchAllAdminCollection<Topic>('topics'),
        fetchAllAdminCollection<StudyMaterial>('studyMaterials'),
        fetchAllAdminCollection<Question>('questions'),
        fetchAllAdminCollection<TestPaper>('tests'),
      ]);
      const sortedSubs = [...subs].sort(
        (a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder)
      );
      const sortedCourses = [...crs].sort(
        (a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder)
      );
      const sortedExams = [...exs].sort(
        (a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder)
      );
      setSubjects(sortedSubs);
      setCourses(sortedCourses);
      setExaminations(sortedExams);
      setUnits(unts);
      setChapters(chps);
      setTopics(tpcs);
      setMaterials(mats);
      setQuestions(qs);
      setTests(tsts);
      if (sortedCourses.length > 0) {
        const preferredCourse =
          discoverPrimaryUkpcsCourse(sortedCourses, sortedExams, sortedSubs) ?? sortedCourses[0];
        setForm((prev) =>
          prev.courseId ? prev : { ...prev, courseId: preferredCourse.id }
        );
        setSelectedExaminationId((prev) => prev || preferredCourse.examinationId);
      }
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Unable to load subjects.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const resetForm = (options?: {
    defaultExamId?: string;
    defaultCourseId?: string;
    clearFeedback?: boolean;
    nextSortOrder?: number;
  }) => {
    const preferredCourse = discoverPrimaryUkpcsCourse(courses, examinations, subjects);
    const targetExamId =
      options?.defaultExamId ??
      (selectedExaminationId || preferredCourse?.examinationId || courses[0]?.examinationId || '');
    const matchingCourse =
      courses.find((c) => c.id === options?.defaultCourseId) ||
      (preferredCourse && (!targetExamId || preferredCourse.examinationId === targetExamId)
        ? preferredCourse
        : undefined) ||
      courses.find((c) => c.examinationId === targetExamId) ||
      courses[0];

    setEditingId(null);
    if (targetExamId !== undefined) {
      setSelectedExaminationId(targetExamId);
    }
    setForm({
      courseId: matchingCourse?.id ?? '',
      linkedCourseIds: [],
      title: '',
      scope: 'general',
      description: '',
      sortOrder: options?.nextSortOrder ?? Math.max(1, subjects.length + 1),
      isPublished: true,
    });
    if (options?.clearFeedback) {
      setError(null);
      setNotice(null);
    }
  };

  const consolidationPlans = useMemo(
    () =>
      buildSubjectConsolidationPlan({
        subjects,
        units,
        chapters,
        topics,
        studyMaterials: materials,
        questions,
        tests,
      }),
    [subjects, units, chapters, topics, materials, questions, tests]
  );

  const handleConsolidateHierarchy = async () => {
    if (!firebaseUser) {
      setError('Admin session expired. Please sign in again.');
      return;
    }
    if (consolidationPlans.length === 0) return;
    setConsolidating(true);
    setError(null);
    setNotice(null);
    let updatedSubjects = 0;
    let movedRecords = 0;
    let removedShells = 0;

    try {
      for (const plan of consolidationPlans) {
        const target = plan.targetSubject;

        if (plan.needsTargetRename) {
          await upsertAdminEntity<Subject>(
            'subjects',
            target.id,
            {
              ...target,
              title: clampString(plan.canonicalTitle, 160),
              scope: plan.canonicalScope,
              sortOrder: Math.min(Math.max(0, plan.canonicalSortOrder), 10000),
            },
            true
          );
          updatedSubjects += 1;
        }

        for (const unit of plan.unitsToReassign) {
          await upsertAdminEntity<Unit>(
            'units',
            unit.id,
            {
              ...unit,
              subjectId: target.id,
              courseId: target.courseId,
            },
            true
          );
          movedRecords += 1;
        }

        for (const chapter of plan.chaptersToReassign) {
          await upsertAdminEntity<Chapter>(
            'chapters',
            chapter.id,
            {
              ...chapter,
              subjectId: target.id,
              courseId: target.courseId,
            },
            true
          );
          movedRecords += 1;
        }

        for (const topic of plan.topicsToReassign) {
          await upsertAdminEntity<Topic>(
            'topics',
            topic.id,
            {
              ...topic,
              subjectId: target.id,
              courseId: target.courseId,
            },
            true
          );
          movedRecords += 1;
        }

        for (const material of plan.materialsToReassign) {
          await upsertAdminEntity<StudyMaterial>(
            'studyMaterials',
            material.id,
            {
              ...material,
              subjectId: target.id,
              courseId: target.courseId,
            },
            true
          );
          movedRecords += 1;
        }

        for (const question of plan.questionsToReassign) {
          await upsertAdminEntity<Question>(
            'questions',
            question.id,
            {
              ...question,
              subjectId: target.id,
            },
            true
          );
          movedRecords += 1;
        }

        for (const test of plan.testsToReassign) {
          await upsertAdminEntity<TestPaper>(
            'tests',
            test.id,
            {
              ...test,
              subjectId: target.id,
            },
            true
          );
          movedRecords += 1;
        }

        for (const source of plan.sourceSubjects) {
          if (source.id === target.id) continue;
          await deleteAdminEntity('subjects', source.id);
          removedShells += 1;
        }
      }

      await loadData();
      setNotice(
        `Consolidated syllabus hierarchy: ${updatedSubjects} subject(s) standardized, ${movedRecords} child record(s) re-associated, and ${removedShells} duplicate/split subject shell(s) removed.`
      );
    } catch (err) {
      setError(
        formatFirestoreErrorMessage(
          err,
          'Failed to consolidate subject hierarchy. Please reload and retry.'
        )
      );
    } finally {
      setConsolidating(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    if (!firebaseUser) {
      setError('Admin session expired. Please sign in again.');
      return;
    }
    if (!form.courseId) {
      setError('Select a parent course before saving.');
      return;
    }
    const parentCourse = courses.find((c) => c.id === form.courseId);
    if (!parentCourse) {
      setError('Selected parent course was not found. Choose a valid course and retry.');
      return;
    }
    const trimmedTitle = clampString(form.title, 160);
    if (trimmedTitle.length < 2) {
      setError('Subject title must be at least 2 characters.');
      return;
    }
    const parsedSortOrder = Number(form.sortOrder);
    if (!Number.isFinite(parsedSortOrder) || parsedSortOrder < 0 || parsedSortOrder > 10000) {
      setError('Sort order must be a number between 0 and 10000.');
      return;
    }

    const isEdit = Boolean(editingId);
    const id = editingId || generateSafeId('subj');
    const existingSubject = isEdit ? subjects.find((s) => s.id === editingId) : undefined;
    if (isEdit && !existingSubject) {
      setError('This subject could not be matched to a loaded record. Please reload and try again.');
      return;
    }

    setSaving(true);
    setError(null);
    setNotice(null);

    try {
      const cleanedLinkedCourses = form.linkedCourseIds
        .filter((cid) => cid !== parentCourse.id)
        .slice(0, 50);

      await upsertAdminEntity<Subject>(
        'subjects',
        id,
        {
          id,
          courseId: parentCourse.id,
          ...(isEdit || cleanedLinkedCourses.length > 0
            ? { linkedCourseIds: cleanedLinkedCourses }
            : {}),
          examinationId: parentCourse.examinationId,
          title: trimmedTitle,
          scope: form.scope,
          description: clampString(form.description, 2000),
          sortOrder: Math.round(parsedSortOrder),
          isPublished: form.isPublished,
          createdBy: existingSubject?.createdBy ?? firebaseUser.uid,
        },
        isEdit
      );

      let cascaded = 0;
      if (isEdit && existingSubject) {
        const subjectUnits = units.filter((u) => u.subjectId === id);
        for (const unit of subjectUnits) {
          if (unit.courseId !== parentCourse.id) {
            await upsertAdminEntity<Unit>(
              'units',
              unit.id,
              { ...unit, courseId: parentCourse.id },
              true
            );
            cascaded += 1;
          }
        }
        const unitIds = new Set(subjectUnits.map((u) => u.id));

        const subjectChapters = chapters.filter(
          (c) => c.subjectId === id || (Boolean(c.unitId) && unitIds.has(c.unitId))
        );
        for (const chapter of subjectChapters) {
          if (chapter.courseId !== parentCourse.id) {
            await upsertAdminEntity<Chapter>(
              'chapters',
              chapter.id,
              { ...chapter, courseId: parentCourse.id },
              true
            );
            cascaded += 1;
          }
        }
        const chapterIds = new Set(subjectChapters.map((c) => c.id));

        const subjectTopics = topics.filter(
          (t) =>
            t.subjectId === id ||
            (Boolean(t.unitId) && unitIds.has(t.unitId)) ||
            (Boolean(t.chapterId) && chapterIds.has(t.chapterId))
        );
        for (const topic of subjectTopics) {
          if (topic.courseId !== parentCourse.id) {
            await upsertAdminEntity<Topic>(
              'topics',
              topic.id,
              { ...topic, courseId: parentCourse.id },
              true
            );
            cascaded += 1;
          }
        }
        const topicIds = new Set(subjectTopics.map((t) => t.id));

        for (const material of materials.filter(
          (m) => m.subjectId === id || topicIds.has(m.topicId)
        )) {
          if (material.courseId !== parentCourse.id) {
            await upsertAdminEntity<StudyMaterial>(
              'studyMaterials',
              material.id,
              { ...material, courseId: parentCourse.id },
              true
            );
            cascaded += 1;
          }
        }

        for (const test of tests.filter(
          (tst) => tst.subjectId === id || (tst.topicId ? topicIds.has(tst.topicId) : false)
        )) {
          if (test.courseId !== parentCourse.id) {
            await upsertAdminEntity<TestPaper>(
              'tests',
              test.id,
              { ...test, courseId: parentCourse.id },
              true
            );
            cascaded += 1;
          }
        }
      }

      await loadData();
      resetForm({
        defaultExamId: parentCourse.examinationId,
        defaultCourseId: parentCourse.id,
        nextSortOrder: isEdit ? subjects.length + 1 : subjects.length + 2,
      });
      setNotice(
        isEdit
          ? cascaded > 0
            ? `Subject "${trimmedTitle}" updated and ${cascaded} linked record(s) synchronized to the new parent course.`
            : `Subject "${trimmedTitle}" updated.`
          : `Subject "${trimmedTitle}" created.`
      );
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Failed to save subject.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (subject: Subject) => {
    if (deletingId) return;
    setDeletingId(subject.id);
    setError(null);
    setNotice(null);
    try {
      await deleteAdminEntity('subjects', subject.id);
      setConfirmDeleteId(null);
      if (editingId === subject.id) {
        resetForm();
      }
      await loadData();
      setNotice(`Subject "${subject.title}" deleted.`);
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, `Failed to delete "${subject.title}".`));
    } finally {
      setDeletingId(null);
    }
  };

  const handlePublishAllDrafts = async () => {
    if (!firebaseUser) {
      setError('Admin session expired. Please sign in again.');
      return;
    }
    const drafts = visibleSubjects.filter((subject) => !subject.isPublished);
    if (drafts.length === 0) {
      setNotice('There are no draft subjects in the current view.');
      return;
    }
    setPublishing(true);
    setError(null);
    setNotice(null);
    try {
      for (const subject of drafts) {
        await upsertAdminEntity<Subject>(
          'subjects',
          subject.id,
          {
            ...subject,
            isPublished: true,
          },
          true
        );
      }
      await loadData();
      setNotice(`Published ${drafts.length} subject${drafts.length === 1 ? '' : 's'} for students.`);
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Unable to publish draft subjects.'));
    } finally {
      setPublishing(false);
    }
  };

  const examinationCourses = selectedExaminationId
    ? courses.filter((course) => course.examinationId === selectedExaminationId)
    : courses;
  const courseOptionMissingFromExam =
    Boolean(form.courseId) && !examinationCourses.some((c) => c.id === form.courseId);
  const fallbackSelectedCourse = courseOptionMissingFromExam
    ? courses.find((c) => c.id === form.courseId)
    : undefined;
  const selectedCourseExistsInDb = Boolean(form.courseId) && courses.some((c) => c.id === form.courseId);
  const suggestedValidCourse = useMemo(() => {
    const ukpcs = discoverPrimaryUkpcsCourse(courses, examinations, subjects);
    if (selectedExaminationId) {
      if (ukpcs && ukpcs.examinationId === selectedExaminationId) return ukpcs;
      return courses.find((c) => c.examinationId === selectedExaminationId) ?? ukpcs ?? courses[0] ?? null;
    }
    return ukpcs ?? courses[0] ?? null;
  }, [courses, examinations, subjects, selectedExaminationId]);

  const visibleSubjects = selectedExaminationId
    ? subjects.filter((subject) => {
        const crs = courses.find((c) => c.id === subject.courseId);
        return (
          subject.examinationId === selectedExaminationId ||
          crs?.examinationId === selectedExaminationId
        );
      })
    : subjects;

  const topicCountBySubjectId = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of subjects) {
      const ordered = resolveOrderedTopicsForSubjectIds({
        subjectIds: new Set([s.id]),
        allUnits: units,
        allChapters: chapters,
        allTopics: topics,
      });
      map.set(s.id, ordered.length);
    }
    return map;
  }, [subjects, units, chapters, topics]);

  return (
    <AppShell
      workspaceTitle="Admin Workspace"
      navItems={ADMIN_NAV_ITEMS}
      pageTitle="Subject Management"
      breadcrumb="UK Prep / Admin / Subjects"
      isAdminWorkspace
    >
      <div className="space-y-6">
        {notice && <SuccessBanner message={notice} />}
        {error && <ErrorState message={error} onRetry={() => void loadData()} />}

        {!loading && (
          <OrphanedCourseRepairCard
            examinations={examinations}
            courses={courses}
            subjects={subjects}
            units={units}
            chapters={chapters}
            topics={topics}
            studyMaterials={materials}
            questions={questions}
            tests={tests}
            onRefresh={loadData}
          />
        )}

        {!loading && (
          <UnassignedSubjectRepairCard
            subjects={subjects}
            courses={courses}
            units={units}
            chapters={chapters}
            topics={topics}
            onRefresh={loadData}
          />
        )}

        {!loading && consolidationPlans.length > 0 && (
          <div className="rounded-xl border border-accent/40 bg-panel p-5 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-accent-text">
                  Syllabus Data Structure Audit
                </div>
                <h2 className="mt-1 text-base font-semibold text-ink">
                  Consolidate Split Topics Stored as Subjects
                </h2>
                <p className="mt-1 text-sm text-ink-muted">
                  Records like &ldquo;Geography of Uttarakhand&rdquo; or &ldquo;History of Uttarakhand&rdquo; are currently stored as separate subject entries. Consolidate and re-associate all existing units, chapters, topics, study materials, and questions under top-level subjects without duplicating or losing records.
                </p>
              </div>
              <button
                type="button"
                disabled={consolidating}
                onClick={() => void handleConsolidateHierarchy()}
                className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-xs font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-60 transition-colors"
              >
                <GitMerge className="h-4 w-4" />
                <span>
                  {consolidating ? 'Consolidating Hierarchy...' : 'Consolidate & Re-associate'}
                </span>
              </button>
            </div>

            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {consolidationPlans.map((plan) => {
                const courseTitle = courses.find((c) => c.id === plan.courseId)?.title || plan.courseId;
                const sourceNames = [
                  ...(plan.needsTargetRename ? [plan.targetSubject.title] : []),
                  ...plan.sourceSubjects.map((s) => s.title),
                ];
                return (
                  <div
                    key={`${plan.courseId}-${plan.canonicalTitle}`}
                    className="rounded-lg border border-edge bg-subtle p-3 text-xs space-y-1"
                  >
                    <div className="font-semibold text-ink">→ {plan.canonicalTitle}</div>
                    <div className="text-ink-faint">{courseTitle}</div>
                    <div className="text-ink-muted">
                      From: {sourceNames.join(', ')}
                    </div>
                    <div className="font-mono text-accent-text">
                      {plan.topicsToReassign.length} topic move(s) ·{' '}
                      {plan.materialsToReassign.length} material move(s) ·{' '}
                      {plan.questionsToReassign.length} question move(s)
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-panel border border-edge rounded-xl p-6 shadow-sm h-fit">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-semibold text-ink">
                  {editingId ? 'Edit Subject' : 'Create Subject'}
                </h2>
                {editingId && (
                  <p className="mt-0.5 text-[11px] font-mono text-ink-faint">
                    ID: {editingId}
                  </p>
                )}
              </div>
              {editingId && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => resetForm({ clearFeedback: true })}
                  className="inline-flex items-center gap-1 text-xs text-ink-muted hover:text-ink disabled:opacity-60"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Cancel</span>
                </button>
              )}
            </div>

            {courses.length === 0 ? (
              <p className="text-xs text-accent-text">
                Create a Course first before adding Subjects.
              </p>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="subj-examination"
                    className="block text-xs font-medium text-ink-muted mb-1"
                  >
                    Examination Body
                  </label>
                  <select
                    id="subj-examination"
                    value={selectedExaminationId}
                    onChange={(e) => {
                      const nextExamId = e.target.value;
                      const nextCourse = nextExamId
                        ? courses.find((course) => course.examinationId === nextExamId)
                        : courses[0];
                      setSelectedExaminationId(nextExamId);
                      setForm((p) => ({
                        ...p,
                        courseId:
                          editingId && nextExamId === ''
                            ? p.courseId
                            : nextCourse?.id || '',
                      }));
                    }}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink"
                  >
                    <option value="">All examination bodies</option>
                    {examinations
                      .filter((exam) =>
                        courses.some((course) => course.examinationId === exam.id)
                      )
                      .map((exam) => (
                        <option key={exam.id} value={exam.id}>
                          {exam.title} ({exam.category})
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="subj-course"
                    className="block text-xs font-medium text-ink-muted mb-1"
                  >
                    Parent Course
                  </label>
                  <select
                    id="subj-course"
                    required
                    value={form.courseId}
                    onChange={(e) => setForm((p) => ({ ...p, courseId: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
                  >
                    {examinationCourses.length === 0 && (
                      <option value="">Choose parent course...</option>
                    )}
                    {courseOptionMissingFromExam && form.courseId && (
                      <option value={form.courseId}>
                        {fallbackSelectedCourse
                          ? `${fallbackSelectedCourse.title} (Linked Course)`
                          : `Missing Course (${form.courseId})`}
                      </option>
                    )}
                    {examinationCourses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title} ({c.id})
                      </option>
                    ))}
                  </select>
                  {Boolean(form.courseId) && !selectedCourseExistsInDb && (
                    <div className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-800 dark:text-amber-200 space-y-1.5">
                      <div className="flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>
                          This subject currently references a non-existent course ID (
                          <code className="font-mono font-semibold">{form.courseId}</code>). Select a valid parent course above before saving.
                        </span>
                      </div>
                      {suggestedValidCourse && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedExaminationId(suggestedValidCourse.examinationId);
                            setForm((p) => ({ ...p, courseId: suggestedValidCourse.id }));
                            setError(null);
                          }}
                          className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-panel px-2 py-1 font-semibold text-accent-text hover:border-accent"
                        >
                          Use {suggestedValidCourse.title} ({suggestedValidCourse.id})
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <LinkedCoursesSelector
                  courses={courses}
                  examinations={examinations}
                  primaryCourseId={form.courseId}
                  selectedIds={form.linkedCourseIds}
                  onChange={(linkedCourseIds) => setForm((p) => ({ ...p, linkedCourseIds }))}
                  label="Also Link Subject to Other Courses"
                  helperText="Common subjects like Uttarakhand GK, General Hindi, Polity, or Reasoning can appear inside multiple exam courses without duplicating topics."
                />

                <div>
                  <label
                    htmlFor="subj-template"
                    className="block text-xs font-medium text-ink-muted mb-1"
                  >
                    Top-Level Subject Preset (Optional)
                  </label>
                  <select
                    id="subj-template"
                    value=""
                    onChange={(e) => {
                      const preset = CANONICAL_SUBJECT_PRESETS.find(
                        (item) => item.title === e.target.value
                      );
                      if (preset) {
                        setForm((p) => ({
                          ...p,
                          title: preset.title,
                          scope: preset.scope,
                          sortOrder: preset.sortOrder,
                        }));
                      }
                    }}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-subtle text-ink focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
                  >
                    <option value="">Choose top-level subject (Geography, History, Polity...)...</option>
                    {CANONICAL_SUBJECT_PRESETS.map((preset) => (
                      <option key={preset.title} value={preset.title}>
                        {preset.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="subj-scope"
                      className="block text-xs font-medium text-ink-muted mb-1"
                    >
                      Syllabus Scope
                    </label>
                    <select
                      id="subj-scope"
                      value={form.scope}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, scope: e.target.value as SubjectScope }))
                      }
                      className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
                    >
                      <option value="general">General Competitive Subject</option>
                      <option value="uttarakhand">Uttarakhand-Specific Subject</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="subj-order"
                      className="block text-xs font-medium text-ink-muted mb-1"
                    >
                      Sort Order
                    </label>
                    <input
                      id="subj-order"
                      type="number"
                      min={0}
                      max={10000}
                      value={form.sortOrder}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, sortOrder: Number(e.target.value) }))
                      }
                      className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink font-mono focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="subj-title"
                    className="block text-xs font-medium text-ink-muted mb-1"
                  >
                    Subject Title
                  </label>
                  <input
                    id="subj-title"
                    type="text"
                    required
                    minLength={2}
                    maxLength={160}
                    placeholder="e.g., Geography, History, Polity"
                    value={form.title}
                    onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
                  />
                </div>

                <div>
                  <label
                    htmlFor="subj-desc"
                    className="block text-xs font-medium text-ink-muted mb-1"
                  >
                    Description
                  </label>
                  <textarea
                    id="subj-desc"
                    rows={3}
                    maxLength={2000}
                    value={form.description}
                    onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
                  />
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

                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60 transition-colors"
                  >
                    {editingId ? <Pencil className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                    <span>
                      {saving
                        ? editingId
                          ? 'Updating Subject...'
                          : 'Creating Subject...'
                        : editingId
                          ? 'Update Subject'
                          : 'Create Subject'}
                    </span>
                  </button>
                  {editingId && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => resetForm({ clearFeedback: true })}
                      className="px-3 py-2 text-xs font-medium rounded-lg border border-edge-strong bg-subtle text-ink hover:bg-canvas disabled:opacity-60 transition-colors"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>
            )}
          </div>

          <div className="lg:col-span-7 space-y-4">
            {!loading && visibleSubjects.some((subject) => !subject.isPublished) && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-edge bg-subtle p-4">
                <p className="text-sm text-ink-muted">
                  {visibleSubjects.filter((subject) => !subject.isPublished).length} draft subjects
                  are hidden from students.
                </p>
                <button
                  type="button"
                  disabled={publishing}
                  onClick={() => void handlePublishAllDrafts()}
                  className="shrink-0 rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-accent-ink disabled:opacity-60"
                >
                  {publishing ? 'Publishing…' : 'Publish all drafts'}
                </button>
              </div>
            )}

            {loading ? (
              <LoadingState label="Loading subjects..." />
            ) : visibleSubjects.length === 0 ? (
              <EmptyState
                title="No subjects created"
                description="No subjects exist for the selected examination body yet. Choose its course and add top-level subjects."
              />
            ) : (
              <div className="bg-panel border border-edge rounded-xl shadow-sm divide-y divide-edge">
                {visibleSubjects.map((s) => {
                  const crs = courses.find((c) => c.id === s.courseId);
                  const topicCount = topicCountBySubjectId.get(s.id) ?? 0;
                  const isEditingThis = editingId === s.id;
                  return (
                    <div
                      key={s.id}
                      className={`p-4 flex items-start justify-between gap-4 transition-colors ${
                        isEditingThis ? 'bg-accent/5' : !crs ? 'bg-amber-500/5' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono text-accent-text">
                          {crs ? (
                            <span>{crs.title}</span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                              <AlertTriangle className="w-3 h-3" />
                              Missing Course ({s.courseId || 'empty'})
                            </span>
                          )}
                          <span>·</span>
                          <span>{s.scope === 'uttarakhand' ? 'Uttarakhand' : 'General'}</span>
                          <span>·</span>
                          <span>#{s.sortOrder}</span>
                          <span>·</span>
                          <span>
                            {topicCount} topic{topicCount === 1 ? '' : 's'}
                          </span>
                          {(s.linkedCourseIds?.length ?? 0) > 0 && (
                            <>
                              <span>·</span>
                              <span className="tabular-nums">
                                +{s.linkedCourseIds!.length} linked course
                                {s.linkedCourseIds!.length === 1 ? '' : 's'}
                              </span>
                            </>
                          )}
                          <span>·</span>
                          <span>{s.isPublished ? 'Published' : 'Draft'}</span>
                        </div>
                        <h3 className="mt-1 text-sm font-semibold text-ink">{s.title}</h3>
                        {s.description && (
                          <p className="mt-1 text-xs text-ink-muted line-clamp-2">
                            {s.description}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label={`Edit ${s.title}`}
                          onClick={() => {
                            const parentCourse = courses.find((c) => c.id === s.courseId);
                            const examHasCourses = Boolean(
                              s.examinationId &&
                                examinations.some((ex) => ex.id === s.examinationId) &&
                                courses.some((c) => c.examinationId === s.examinationId)
                            );
                            const resolvedExamId =
                              parentCourse?.examinationId ||
                              (examHasCourses ? s.examinationId : '');
                            setEditingId(s.id);
                            setSelectedExaminationId(resolvedExamId);
                            setForm({
                              courseId: s.courseId,
                              linkedCourseIds: s.linkedCourseIds ?? [],
                              title: s.title,
                              scope: s.scope,
                              description: s.description || '',
                              sortOrder:
                                safeSortOrder(s.sortOrder) === Number.MAX_SAFE_INTEGER
                                  ? 0
                                  : s.sortOrder,
                              isPublished: s.isPublished,
                            });
                            setConfirmDeleteId(null);
                            setError(null);
                            setNotice(null);
                          }}
                          className="p-2 rounded-lg text-ink-muted hover:text-ink hover:bg-subtle transition-colors"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        {confirmDeleteId === s.id ? (
                          <div className="inline-flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/10 px-2 py-1 text-[11px]">
                            <button
                              type="button"
                              disabled={deletingId === s.id}
                              onClick={() => void handleDelete(s)}
                              className="font-semibold text-red-600 dark:text-red-400 hover:underline disabled:opacity-60"
                            >
                              {deletingId === s.id ? 'Deleting...' : 'Confirm'}
                            </button>
                            <span className="text-ink-faint">/</span>
                            <button
                              type="button"
                              disabled={deletingId === s.id}
                              onClick={() => setConfirmDeleteId(null)}
                              className="text-ink-muted hover:text-ink disabled:opacity-60"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            aria-label={`Delete ${s.title}`}
                            onClick={() => setConfirmDeleteId(s.id)}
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

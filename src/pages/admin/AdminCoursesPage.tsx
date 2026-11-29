import React, { useEffect, useState } from 'react';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import { AppShell } from '../../components/ui/AppShell';
import { EmptyState, ErrorState, LoadingState, SuccessBanner } from '../../components/ui/StateBlocks';
import { ADMIN_NAV_ITEMS } from '../../config/navigation';
import { useAuth } from '../../context/AuthContext';
import {
  clampString,
  deleteAdminEntity,
  fetchAllAdminCollection,
  formatFirestoreErrorMessage,
  generateSafeId,
  upsertAdminEntity,
} from '../../services/firestoreService';
import { Course, CourseLanguage, CourseLevel, Examination, Subject } from '../../types/academic';

export function AdminCoursesPage() {
  const { firebaseUser } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [exams, setExams] = useState<Examination[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [selectedExamId, setSelectedExamId] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);

  const [form, setForm] = useState({
    examinationId: '',
    title: '',
    slug: '',
    summary: '',
    level: 'Integrated' as CourseLevel,
    language: 'Bilingual' as CourseLanguage,
    sortOrder: 1,
    isPublished: true,
  });

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [crs, exms, subjs] = await Promise.all([
        fetchAllAdminCollection<Course>('courses'),
        fetchAllAdminCollection<Examination>('examinations'),
        fetchAllAdminCollection<Subject>('subjects'),
      ]);
      setCourses(crs.sort((a, b) => a.sortOrder - b.sortOrder));
      setExams(exms);
      setSubjects(subjs);
      if (exms.length > 0) {
        setForm((p) => (p.examinationId ? p : { ...p, examinationId: exms[0].id }));
        setSelectedExamId((prev) => prev || exms[0].id);
      }
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Unable to load courses.'));
    } finally {
      setLoading(false);
    }
  };

  const visibleCourses = selectedExamId
    ? courses.filter((course) => course.examinationId === selectedExamId)
    : courses;

  useEffect(() => {
    void loadData();
  }, []);

  const resetForm = (clearFeedback = false, defaultExamId?: string) => {
    setEditingId(null);
    setForm({
      examinationId: defaultExamId ?? (selectedExamId || exams[0]?.id || ''),
      title: '',
      slug: '',
      summary: '',
      level: 'Integrated',
      language: 'Bilingual',
      sortOrder: courses.length + 1,
      isPublished: true,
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
          sortOrder: Math.min(Math.max(0, Number(form.sortOrder) || 0), 10000),
          isPublished: form.isPublished,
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

  return (
    <AppShell
      workspaceTitle="Admin Workspace"
      navItems={ADMIN_NAV_ITEMS}
      pageTitle="Course Catalogue Management"
      breadcrumb="UK Prep / Admin / Courses"
      isAdminWorkspace
    >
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
              Please create an Examination first before creating a Course.
            </p>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="crs-exam" className="block text-xs font-medium text-ink-muted mb-1">
                  Parent Examination
                </label>
                <select
                  id="crs-exam"
                  required
                  value={form.examinationId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedExamId(nextId);
                    setForm((p) => ({ ...p, examinationId: nextId }));
                  }}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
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
                  className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="crs-level" className="block text-xs font-medium text-ink-muted mb-1">
                    Level
                  </label>
                  <select
                    id="crs-level"
                    value={form.level}
                    onChange={(e) => setForm((p) => ({ ...p, level: e.target.value as CourseLevel }))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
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
                    className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
                  >
                    <option value="English">English</option>
                    <option value="Hindi">Hindi</option>
                    <option value="Bilingual">Bilingual</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="crs-summary" className="block text-xs font-medium text-ink-muted mb-1">
                  Summary
                </label>
                <textarea
                  id="crs-summary"
                  rows={3}
                  maxLength={2500}
                  value={form.summary}
                  onChange={(e) => setForm((p) => ({ ...p, summary: e.target.value }))}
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
          {notice && <SuccessBanner message={notice} />}
          {error && <ErrorState message={error} onRetry={() => void loadData()} />}

          <div className="bg-panel border border-edge rounded-xl p-4">
            <label htmlFor="course-exam-filter" className="block text-xs font-medium text-ink-muted mb-1">
              Show courses for examination body
            </label>
            <select
              id="course-exam-filter"
              value={selectedExamId}
              onChange={(e) => setSelectedExamId(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink"
            >
              <option value="">All examination bodies</option>
              {exams.map((exam) => (
                <option key={exam.id} value={exam.id}>
                  {exam.code} — {exam.title}
                </option>
              ))}
            </select>
          </div>
          {loading ? (
            <LoadingState label="Loading courses..." />
          ) : visibleCourses.length === 0 ? (
            <EmptyState
              title="No courses for this examination body"
              description="Create a course for the selected examination body using the form."
            />
          ) : (
            <div className="bg-panel border border-edge rounded-xl shadow-sm divide-y divide-edge">
              {visibleCourses.map((c) => {
                const ex = exams.find((e) => e.id === c.examinationId);
                return (
                  <div key={c.id} className="p-4 flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-xs font-mono text-accent-text">
                        {ex?.code || c.examinationId} · {c.level} · {c.language} ·{' '}
                        {c.isPublished ? 'Published' : 'Draft'}
                      </div>
                      <h3 className="mt-1 text-sm font-semibold text-ink">
                        {c.title}
                      </h3>
                      {c.summary && (
                        <p className="mt-1 text-xs text-ink-muted line-clamp-2">{c.summary}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={`Edit ${c.title}`}
                        onClick={() => {
                          setEditingId(c.id);
                          setSelectedExamId(c.examinationId);
                          setForm({
                            examinationId: c.examinationId,
                            title: c.title,
                            slug: c.slug,
                            summary: c.summary || '',
                            level: c.level,
                            language: c.language,
                            sortOrder: c.sortOrder,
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
    </AppShell>
  );
}

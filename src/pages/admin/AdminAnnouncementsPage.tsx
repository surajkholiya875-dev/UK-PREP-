import React, { useEffect, useMemo, useState } from 'react';
import { serverTimestamp } from 'firebase/firestore';
import { ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react';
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
import { Announcement, AnnouncementCategory, Course, Examination } from '../../types/academic';

const createInitialForm = () => ({
  title: '',
  body: '',
  category: 'advertisement' as AnnouncementCategory,
  examinationId: '',
  courseId: '',
  advertisementNumber: '',
  notificationDate: '',
  applicationStartDate: '',
  applicationEndDate: '',
  examDate: '',
  vacancyCount: '',
  sourceUrl: '',
  isPinned: false,
  isPublished: true,
});

export function AdminAnnouncementsPage() {
  const { firebaseUser } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [items, setItems] = useState<Announcement[]>([]);
  const [examinations, setExaminations] = useState<Examination[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(createInitialForm);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [anns, exams, crs] = await Promise.all([
        fetchAllAdminCollection<Announcement>('announcements'),
        fetchAllAdminCollection<Examination>('examinations'),
        fetchAllAdminCollection<Course>('courses'),
      ]);
      setItems(anns);
      setExaminations([...exams].sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999)));
      setCourses([...crs].sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999)));
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Unable to load announcements.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const examMap = useMemo(() => new Map(examinations.map((e) => [e.id, e])), [examinations]);
  const courseMap = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);

  const filteredCourseOptions = useMemo(
    () =>
      form.examinationId
        ? courses.filter((c) => c.examinationId === form.examinationId)
        : courses,
    [courses, form.examinationId]
  );

  const resetForm = () => {
    setEditingId(null);
    setForm(createInitialForm());
    setError(null);
    setNotice(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError(null);
    setNotice(null);

    if (!firebaseUser) {
      setError('Your admin session is not active. Please sign in again before saving.');
      return;
    }

    const cleanTitle = clampString(form.title, 200);
    const cleanBody = clampString(form.body, 5000);

    if (cleanTitle.length < 2) {
      setError('Announcement title must be at least 2 characters long.');
      return;
    }
    if (cleanBody.length < 2) {
      setError('Message body must be at least 2 characters long.');
      return;
    }

    const isEdit = Boolean(editingId);
    const existingItem = isEdit ? items.find((item) => item.id === editingId) : undefined;
    if (isEdit && !existingItem) {
      setError('The selected announcement no longer exists. Please refresh the list.');
      return;
    }

    const id = editingId ?? generateSafeId('ann');
    setSaving(true);
    try {
      await upsertAdminEntity<Announcement>(
        'announcements',
        id,
        {
          id,
          title: cleanTitle,
          body: cleanBody,
          category: form.category,
          examinationId: clampString(form.examinationId, 128),
          courseId: clampString(form.courseId, 128),
          advertisementNumber: clampString(form.advertisementNumber, 120),
          notificationDate: clampString(form.notificationDate, 30),
          applicationStartDate: clampString(form.applicationStartDate, 30),
          applicationEndDate: clampString(form.applicationEndDate, 30),
          examDate: clampString(form.examDate, 60),
          vacancyCount: clampString(form.vacancyCount, 60),
          sourceUrl: clampString(form.sourceUrl, 1000),
          isPinned: form.isPinned,
          isPublished: form.isPublished,
          publishedAt: existingItem?.publishedAt ?? serverTimestamp(),
          createdBy: existingItem?.createdBy || firebaseUser.uid,
        },
        isEdit
      );
      await loadData();
      setEditingId(null);
      setForm(createInitialForm());
      setNotice(
        isEdit ? 'Notice / advertisement updated.' : 'Notice / advertisement published.'
      );
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Failed to publish announcement.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: Announcement) => {
    if (deletingId) return;
    setDeletingId(item.id);
    setError(null);
    setNotice(null);
    try {
      await deleteAdminEntity('announcements', item.id);
      if (editingId === item.id) {
        setEditingId(null);
        setForm(createInitialForm());
      }
      setConfirmDeleteId(null);
      await loadData();
      setNotice('Announcement deleted.');
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Failed to delete announcement.'));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <AppShell
      workspaceTitle="Admin Workspace"
      navItems={ADMIN_NAV_ITEMS}
      pageTitle="Recruitment Advertisements & Announcements"
      breadcrumb="UK Prep / Admin / Announcements"
      isAdminWorkspace
    >
      <div className="space-y-4">
        {notice && <SuccessBanner message={notice} />}
        {error && <ErrorState message={error} onRetry={() => void loadData()} />}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-panel border border-edge rounded-xl p-6 shadow-sm h-fit">
            <h2 className="text-base font-semibold text-ink mb-4">
              {editingId ? 'Edit Notice / Advertisement' : 'Upload New Advertisement / Notice'}
            </h2>
            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div>
                <label htmlFor="ann-title" className="block text-xs font-medium text-ink-muted mb-1">
                  Title
                </label>
                <input
                  id="ann-title"
                  type="text"
                  required
                  maxLength={200}
                  value={form.title}
                  onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                  placeholder="e.g., UKPSC Lower PCS 2025 Advertisement & Application Dates"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ann-cat" className="block text-xs font-medium text-ink-muted mb-1">
                    Category
                  </label>
                  <select
                    id="ann-cat"
                    value={form.category}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, category: e.target.value as AnnouncementCategory }))
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                  >
                    <option value="advertisement">Recruitment Advertisement</option>
                    <option value="exam_notice">Exam Notice / Admit Card</option>
                    <option value="syllabus">Syllabus / Pattern Update</option>
                    <option value="current_affairs">Current Affairs</option>
                    <option value="platform">Platform</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="ann-adv" className="block text-xs font-medium text-ink-muted mb-1">
                    Advertisement No.
                  </label>
                  <input
                    id="ann-adv"
                    type="text"
                    maxLength={120}
                    value={form.advertisementNumber}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, advertisementNumber: e.target.value }))
                    }
                    placeholder="e.g., Advt No. 58/UKSSSC/2025"
                    className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ann-exam" className="block text-xs font-medium text-ink-muted mb-1">
                    Authority / Examination
                  </label>
                  <select
                    id="ann-exam"
                    value={form.examinationId}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        examinationId: e.target.value,
                        courseId: '',
                      }))
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                  >
                    <option value="">All Authorities</option>
                    {examinations.map((ex) => (
                      <option key={ex.id} value={ex.id}>
                        {ex.code} — {ex.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="ann-course" className="block text-xs font-medium text-ink-muted mb-1">
                    Target Course (Optional)
                  </label>
                  <select
                    id="ann-course"
                    value={form.courseId}
                    onChange={(e) => setForm((p) => ({ ...p, courseId: e.target.value }))}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                  >
                    <option value="">General / Multiple Courses</option>
                    {filteredCourseOptions.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ann-notif-date" className="block text-xs font-medium text-ink-muted mb-1">
                    Notification Date
                  </label>
                  <input
                    id="ann-notif-date"
                    type="date"
                    value={form.notificationDate}
                    onChange={(e) => setForm((p) => ({ ...p, notificationDate: e.target.value }))}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                  />
                </div>
                <div>
                  <label htmlFor="ann-vacancies" className="block text-xs font-medium text-ink-muted mb-1">
                    Vacancy Count (Optional)
                  </label>
                  <input
                    id="ann-vacancies"
                    type="text"
                    maxLength={60}
                    value={form.vacancyCount}
                    onChange={(e) => setForm((p) => ({ ...p, vacancyCount: e.target.value }))}
                    placeholder="e.g., 222 Posts"
                    className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label htmlFor="ann-start" className="block text-xs font-medium text-ink-muted mb-1">
                    Apply Start
                  </label>
                  <input
                    id="ann-start"
                    type="date"
                    value={form.applicationStartDate}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, applicationStartDate: e.target.value }))
                    }
                    className="w-full px-2.5 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                  />
                </div>
                <div>
                  <label htmlFor="ann-end" className="block text-xs font-medium text-ink-muted mb-1">
                    Last Date
                  </label>
                  <input
                    id="ann-end"
                    type="date"
                    value={form.applicationEndDate}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, applicationEndDate: e.target.value }))
                    }
                    className="w-full px-2.5 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                  />
                </div>
                <div>
                  <label htmlFor="ann-examdate" className="block text-xs font-medium text-ink-muted mb-1">
                    Exam Date
                  </label>
                  <input
                    id="ann-examdate"
                    type="text"
                    maxLength={60}
                    value={form.examDate}
                    onChange={(e) => setForm((p) => ({ ...p, examDate: e.target.value }))}
                    placeholder="e.g., July 2025"
                    className="w-full px-2.5 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="ann-url" className="block text-xs font-medium text-ink-muted mb-1">
                  Official Notification / Portal URL
                </label>
                <input
                  id="ann-url"
                  type="url"
                  maxLength={1000}
                  value={form.sourceUrl}
                  onChange={(e) => setForm((p) => ({ ...p, sourceUrl: e.target.value }))}
                  placeholder="https://psc.uk.gov.in/... or https://sssc.uk.gov.in/..."
                  className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                />
              </div>

              <div>
                <label htmlFor="ann-body" className="block text-xs font-medium text-ink-muted mb-1">
                  Details / Summary
                </label>
                <textarea
                  id="ann-body"
                  rows={4}
                  required
                  maxLength={5000}
                  value={form.body}
                  onChange={(e) => setForm((p) => ({ ...p, body: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>

              <div className="flex items-center gap-4 text-xs font-medium text-ink">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={form.isPinned}
                    onChange={(e) => setForm((p) => ({ ...p, isPinned: e.target.checked }))}
                    className="accent-accent"
                  />
                  <span>Pin Notice</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={form.isPublished}
                    onChange={(e) => setForm((p) => ({ ...p, isPublished: e.target.checked }))}
                    className="accent-accent"
                  />
                  <span>Published</span>
                </label>
              </div>
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-accent text-accent-ink hover:bg-accent-hover transition-colors disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>
                    {saving
                      ? editingId
                        ? 'Updating...'
                        : 'Publishing...'
                      : editingId
                        ? 'Update Notice'
                        : 'Publish Notice'}
                  </span>
                </button>
                {editingId && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={resetForm}
                    className="px-3 py-2 text-xs font-medium rounded-lg border border-edge-strong text-ink-muted hover:text-ink disabled:opacity-50"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>
          </div>

          <div className="lg:col-span-7 space-y-4">
            {loading ? (
              <LoadingState label="Loading announcements..." />
            ) : items.length === 0 ? (
              <EmptyState
                title="No announcements"
                description="Create exam advertisements, syllabus updates, and official notifications here."
              />
            ) : (
              <div className="bg-panel border border-edge rounded-xl shadow-sm divide-y divide-edge">
                {items.map((item) => {
                  const exam = item.examinationId ? examMap.get(item.examinationId) : undefined;
                  const course = item.courseId ? courseMap.get(item.courseId) : undefined;
                  return (
                    <div
                      key={item.id}
                      className={`p-4 flex items-start justify-between gap-4 ${
                        editingId === item.id ? 'bg-accent/5' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-mono uppercase text-accent-text">
                          {item.category.replace('_', ' ')}
                          {exam ? ` · ${exam.code}` : ''}
                          {item.isPinned ? ' · PINNED' : ''} ·{' '}
                          {item.isPublished ? 'Published' : 'Draft'}
                        </div>
                        <h3 className="mt-1 text-sm font-semibold text-ink">{item.title}</h3>
                        {(course || item.advertisementNumber || item.vacancyCount) && (
                          <div className="mt-1 text-[11px] font-mono text-ink-faint">
                            {[
                              course?.title,
                              item.advertisementNumber,
                              item.vacancyCount,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        )}
                        {(item.applicationEndDate || item.examDate || item.notificationDate) && (
                          <div className="mt-1 text-[11px] font-mono text-ink-muted tabular-nums">
                            {[
                              item.notificationDate ? `Notified: ${item.notificationDate}` : '',
                              item.applicationEndDate ? `Last Date: ${item.applicationEndDate}` : '',
                              item.examDate ? `Exam: ${item.examDate}` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        )}
                        <p className="mt-1.5 text-xs text-ink-muted">{item.body}</p>
                        {item.sourceUrl && (
                          <a
                            href={item.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-accent-text hover:underline"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>Official Notification Link</span>
                          </a>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          aria-label={`Edit ${item.title}`}
                          onClick={() => {
                            setError(null);
                            setNotice(null);
                            setConfirmDeleteId(null);
                            setEditingId(item.id);
                            setForm({
                              title: item.title,
                              body: item.body,
                              category: item.category,
                              examinationId: item.examinationId || '',
                              courseId: item.courseId || '',
                              advertisementNumber: item.advertisementNumber || '',
                              notificationDate: item.notificationDate || '',
                              applicationStartDate: item.applicationStartDate || '',
                              applicationEndDate: item.applicationEndDate || '',
                              examDate: item.examDate || '',
                              vacancyCount: item.vacancyCount || '',
                              sourceUrl: item.sourceUrl || '',
                              isPinned: item.isPinned,
                              isPublished: item.isPublished,
                            });
                          }}
                          className="p-2 rounded-lg text-ink-muted hover:text-ink hover:bg-subtle transition-colors"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        {confirmDeleteId === item.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={deletingId === item.id}
                              onClick={() => void handleDelete(item)}
                              className="px-2 py-1 text-[11px] font-semibold rounded bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
                            >
                              {deletingId === item.id ? 'Deleting...' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              disabled={deletingId === item.id}
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 text-[11px] font-medium rounded border border-edge-strong text-ink-muted hover:text-ink"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            aria-label={`Delete ${item.title}`}
                            onClick={() => setConfirmDeleteId(item.id)}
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

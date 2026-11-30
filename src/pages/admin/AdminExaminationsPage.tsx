import React, { useEffect, useState } from 'react';
import { ExternalLink, Pencil, Plus, Trash2, X } from 'lucide-react';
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
import { AuthorityType, ExamCategory, Examination } from '../../types/academic';

export function AdminExaminationsPage() {
  const { firebaseUser } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [items, setItems] = useState<Examination[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [form, setForm] = useState({
    title: '',
    code: '',
    category: 'UKPSC' as ExamCategory,
    authorityName: '',
    authorityCode: '',
    authorityType: 'commission' as AuthorityType,
    department: '',
    officialPortalUrl: '',
    description: '',
    eligibilitySummary: '',
    sortOrder: 1,
    isPublished: true,
  });

  const loadItems = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAllAdminCollection<Examination>('examinations');
      setItems(data.sort((a, b) => a.sortOrder - b.sortOrder));
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Unable to load examinations.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadItems();
  }, []);

  const resetForm = (clearFeedback = false) => {
    setEditingId(null);
    setForm({
      title: '',
      code: '',
      category: 'UKPSC',
      authorityName: '',
      authorityCode: '',
      authorityType: 'commission',
      department: '',
      officialPortalUrl: '',
      description: '',
      eligibilitySummary: '',
      sortOrder: items.length + 1,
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
    const trimmedTitle = clampString(form.title, 160);
    const trimmedCode = clampString(form.code, 40);
    if (trimmedTitle.length < 2) {
      setError('Examination title must be at least 2 characters.');
      return;
    }
    if (trimmedCode.length < 2) {
      setError('Examination code must be at least 2 characters.');
      return;
    }

    const isEdit = Boolean(editingId);
    const id = editingId || generateSafeId('exam');
    const existingExam = isEdit ? items.find((item) => item.id === editingId) : undefined;

    setSaving(true);
    setError(null);
    setNotice(null);

    try {
      await upsertAdminEntity<Examination>(
        'examinations',
        id,
        {
          id,
          title: trimmedTitle,
          code: trimmedCode,
          category: form.category,
          authorityName: clampString(form.authorityName, 160),
          authorityCode: clampString(form.authorityCode, 40),
          authorityType: form.authorityType,
          department: clampString(form.department, 160),
          officialPortalUrl: clampString(form.officialPortalUrl, 500),
          description: clampString(form.description, 2000),
          eligibilitySummary: clampString(form.eligibilitySummary, 1000),
          sortOrder: Math.min(Math.max(0, Number(form.sortOrder) || 0), 10000),
          isPublished: form.isPublished,
          createdBy: existingExam?.createdBy ?? firebaseUser.uid,
        },
        isEdit
      );
      await loadItems();
      resetForm();
      setNotice(isEdit ? `Examination "${trimmedTitle}" updated.` : `Examination "${trimmedTitle}" created.`);
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Failed to save examination.'));
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (exam: Examination) => {
    setEditingId(exam.id);
    setForm({
      title: exam.title,
      code: exam.code,
      category: exam.category,
      authorityName: exam.authorityName || '',
      authorityCode: exam.authorityCode || '',
      authorityType: exam.authorityType || 'commission',
      department: exam.department || '',
      officialPortalUrl: exam.officialPortalUrl || '',
      description: exam.description || '',
      eligibilitySummary: exam.eligibilitySummary || '',
      sortOrder: exam.sortOrder,
      isPublished: exam.isPublished,
    });
    setConfirmDeleteId(null);
    setError(null);
    setNotice(null);
  };

  const handleDelete = async (exam: Examination) => {
    if (deletingId) return;
    setDeletingId(exam.id);
    setError(null);
    setNotice(null);
    try {
      await deleteAdminEntity('examinations', exam.id);
      setConfirmDeleteId(null);
      if (editingId === exam.id) resetForm();
      await loadItems();
      setNotice(`Examination "${exam.title}" removed.`);
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, `Failed to delete "${exam.title}".`));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <AppShell
      workspaceTitle="Admin Workspace"
      navItems={ADMIN_NAV_ITEMS}
      pageTitle="Examination Management"
      breadcrumb="UK Prep / Admin / Examinations"
      isAdminWorkspace
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-panel border border-edge rounded-xl p-6 shadow-sm h-fit">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-ink">
              {editingId ? 'Edit Examination' : 'Create Examination'}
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
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="exam-title" className="block text-xs font-medium text-ink-muted mb-1">
                Examination Title
              </label>
              <input
                id="exam-title"
                type="text"
                required
                minLength={2}
                maxLength={160}
                value={form.title}
                onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                placeholder="e.g., UKPSC Combined State Civil Services"
                className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="exam-code" className="block text-xs font-medium text-ink-muted mb-1">
                  Code
                </label>
                <input
                  id="exam-code"
                  type="text"
                  required
                  minLength={2}
                  maxLength={40}
                  value={form.code}
                  onChange={(e) => setForm((p) => ({ ...p, code: e.target.value }))}
                  placeholder="UKPSC-PCS"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent font-mono"
                />
              </div>

              <div>
                <label htmlFor="exam-category" className="block text-xs font-medium text-ink-muted mb-1">
                  Category
                </label>
                <select
                  id="exam-category"
                  value={form.category}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, category: e.target.value as ExamCategory }))
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
                >
                  <option value="UKPSC">UKPSC</option>
                  <option value="UKSSSC">UKSSSC</option>
                  <option value="UPSC">UPSC</option>
                  <option value="Other">Other</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="exam-auth-name" className="block text-xs font-medium text-ink-muted mb-1">
                  Recruiting Authority
                </label>
                <input
                  id="exam-auth-name"
                  type="text"
                  maxLength={160}
                  value={form.authorityName}
                  onChange={(e) => setForm((p) => ({ ...p, authorityName: e.target.value }))}
                  placeholder="e.g., Uttarakhand Public Service Commission"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                />
              </div>
              <div>
                <label htmlFor="exam-auth-type" className="block text-xs font-medium text-ink-muted mb-1">
                  Authority Type
                </label>
                <select
                  id="exam-auth-type"
                  value={form.authorityType}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, authorityType: e.target.value as AuthorityType }))
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                >
                  <option value="constitutional">Constitutional Commission</option>
                  <option value="commission">Selection Commission</option>
                  <option value="department">State Department</option>
                  <option value="board">State Board</option>
                  <option value="court">High Court / Judicial</option>
                  <option value="other">Other Authority</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="exam-dept" className="block text-xs font-medium text-ink-muted mb-1">
                  Department / Wing
                </label>
                <input
                  id="exam-dept"
                  type="text"
                  maxLength={160}
                  value={form.department}
                  onChange={(e) => setForm((p) => ({ ...p, department: e.target.value }))}
                  placeholder="e.g., Home / Revenue / Education"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                />
              </div>
              <div>
                <label htmlFor="exam-portal" className="block text-xs font-medium text-ink-muted mb-1">
                  Official Portal URL
                </label>
                <input
                  id="exam-portal"
                  type="url"
                  maxLength={500}
                  value={form.officialPortalUrl}
                  onChange={(e) => setForm((p) => ({ ...p, officialPortalUrl: e.target.value }))}
                  placeholder="https://psc.uk.gov.in/"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                />
              </div>
            </div>

            <div>
              <label htmlFor="exam-desc" className="block text-xs font-medium text-ink-muted mb-1">
                Description
              </label>
              <textarea
                id="exam-desc"
                rows={2}
                maxLength={2000}
                value={form.description}
                onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
              />
            </div>

            <div>
              <label htmlFor="exam-elig" className="block text-xs font-medium text-ink-muted mb-1">
                General Eligibility Summary
              </label>
              <input
                id="exam-elig"
                type="text"
                maxLength={1000}
                value={form.eligibilitySummary}
                onChange={(e) => setForm((p) => ({ ...p, eligibilitySummary: e.target.value }))}
                placeholder="Default qualification & age limit notes..."
                className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
              />
            </div>

            <div className="grid grid-cols-2 gap-3 items-center">
              <div>
                <label htmlFor="exam-order" className="block text-xs font-medium text-ink-muted mb-1">
                  Sort Order
                </label>
                <input
                  id="exam-order"
                  type="number"
                  min={0}
                  max={10000}
                  value={form.sortOrder}
                  onChange={(e) => setForm((p) => ({ ...p, sortOrder: Number(e.target.value) }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent font-mono"
                />
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-ink pt-5">
                <input
                  type="checkbox"
                  checked={form.isPublished}
                  onChange={(e) => setForm((p) => ({ ...p, isPublished: e.target.checked }))}
                  className="accent-accent"
                />
                <span>Published to Students</span>
              </label>
            </div>

            <div className="flex items-center gap-2 pt-2">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60 transition-colors"
              >
                {editingId ? <Pencil className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                <span>
                  {saving
                    ? editingId
                      ? 'Updating Examination...'
                      : 'Creating Examination...'
                    : editingId
                      ? 'Update Examination'
                      : 'Create Examination'}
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
        </div>

        <div className="lg:col-span-7 space-y-4">
          {notice && <SuccessBanner message={notice} />}
          {error && <ErrorState message={error} onRetry={() => void loadItems()} />}

          {loading ? (
            <LoadingState label="Loading examinations..." />
          ) : items.length === 0 ? (
            <EmptyState
              title="No examinations configured"
              description="Create your first examination category (e.g. UKPSC, UKSSSC, UPSC) using the form to start building courses."
            />
          ) : (
            <div className="bg-panel border border-edge rounded-xl shadow-sm divide-y divide-edge">
              {items.map((item) => (
                <div key={item.id} className="p-4 flex items-start justify-between gap-4">
                  <div>
                    <div className="text-xs font-mono text-accent-text">
                      {item.category} · {item.code}
                      {item.authorityType ? ` · ${item.authorityType}` : ''} ·{' '}
                      {item.isPublished ? 'Published' : 'Draft'}
                    </div>
                    <h3 className="mt-1 text-sm font-semibold text-ink">
                      {item.title}
                    </h3>
                    {(item.authorityName || item.department) && (
                      <div className="mt-0.5 text-[11px] text-ink-faint">
                        {[item.authorityName, item.department].filter(Boolean).join(' · ')}
                      </div>
                    )}
                    {item.description && (
                      <p className="mt-1 text-xs text-ink-muted">
                        {item.description}
                      </p>
                    )}
                    {item.officialPortalUrl && (
                      <a
                        href={item.officialPortalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-accent-text hover:underline"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>{item.officialPortalUrl}</span>
                      </a>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleEdit(item)}
                      aria-label={`Edit ${item.title}`}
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
                          className="font-semibold text-red-600 dark:text-red-400 hover:underline disabled:opacity-60"
                        >
                          {deletingId === item.id ? 'Deleting...' : 'Confirm'}
                        </button>
                        <span className="text-ink-faint">/</span>
                        <button
                          type="button"
                          disabled={deletingId === item.id}
                          onClick={() => setConfirmDeleteId(null)}
                          className="text-ink-muted hover:text-ink disabled:opacity-60"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(item.id)}
                        aria-label={`Delete ${item.title}`}
                        className="p-2 rounded-lg text-ink-muted hover:text-red-500 hover:bg-red-500/10 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}

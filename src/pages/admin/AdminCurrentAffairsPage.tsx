import React, { useEffect, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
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
import { CurrentAffairsEntry, CurrentAffairsScope } from '../../types/academic';

const createInitialForm = () => ({
  title: '',
  summary: '',
  scope: 'uttarakhand' as CurrentAffairsScope,
  eventDate: new Date().toISOString().slice(0, 10),
  subjectTag: '',
  isPublished: true,
});

export function AdminCurrentAffairsPage() {
  const { firebaseUser } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [items, setItems] = useState<CurrentAffairsEntry[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(createInitialForm);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      setItems(await fetchAllAdminCollection<CurrentAffairsEntry>('currentAffairs'));
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Unable to load current affairs.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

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
    const cleanSummary = clampString(form.summary, 6000);
    const cleanDate = clampString(form.eventDate, 20);

    if (cleanTitle.length < 2) {
      setError('Headline must be at least 2 characters long.');
      return;
    }
    if (cleanSummary.length < 2) {
      setError('Editorial summary must be at least 2 characters long.');
      return;
    }
    if (!cleanDate) {
      setError('Please select a valid event date.');
      return;
    }

    const isEdit = Boolean(editingId);
    const existingItem = isEdit ? items.find((item) => item.id === editingId) : undefined;
    if (isEdit && !existingItem) {
      setError('The selected current affairs entry no longer exists. Please refresh the list.');
      return;
    }

    const id = editingId ?? generateSafeId('ca');
    setSaving(true);
    try {
      await upsertAdminEntity<CurrentAffairsEntry>(
        'currentAffairs',
        id,
        {
          id,
          title: cleanTitle,
          summary: cleanSummary,
          scope: form.scope,
          eventDate: cleanDate,
          subjectTag: clampString(form.subjectTag, 120),
          isPublished: form.isPublished,
          createdBy: existingItem?.createdBy || firebaseUser.uid,
        },
        isEdit
      );
      await loadData();
      setEditingId(null);
      setForm(createInitialForm());
      setNotice(isEdit ? 'Current affairs brief updated.' : 'Current affairs brief saved.');
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Failed to save current affairs brief.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: CurrentAffairsEntry) => {
    if (deletingId) return;
    setDeletingId(item.id);
    setError(null);
    setNotice(null);
    try {
      await deleteAdminEntity('currentAffairs', item.id);
      if (editingId === item.id) {
        setEditingId(null);
        setForm(createInitialForm());
      }
      setConfirmDeleteId(null);
      await loadData();
      setNotice('Current affairs entry deleted.');
    } catch (err) {
      setError(formatFirestoreErrorMessage(err, 'Failed to delete current affairs entry.'));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <AppShell
      workspaceTitle="Admin Workspace"
      navItems={ADMIN_NAV_ITEMS}
      pageTitle="Current Affairs Management"
      breadcrumb="UK Prep / Admin / Current Affairs"
      isAdminWorkspace
    >
      <div className="space-y-4">
        {notice && <SuccessBanner message={notice} />}
        {error && <ErrorState message={error} onRetry={() => void loadData()} />}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-panel border border-edge rounded-xl p-6 shadow-sm h-fit">
            <h2 className="text-base font-semibold text-ink mb-4">
              {editingId ? 'Edit Current Affairs Brief' : 'Publish Current Affairs Brief'}
            </h2>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="ca-title" className="block text-xs font-medium text-ink-muted mb-1">
                  Headline
                </label>
                <input
                  id="ca-title"
                  type="text"
                  required
                  value={form.title}
                  onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ca-scope" className="block text-xs font-medium text-ink-muted mb-1">
                    Scope
                  </label>
                  <select
                    id="ca-scope"
                    value={form.scope}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, scope: e.target.value as CurrentAffairsScope }))
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
                  >
                    <option value="uttarakhand">Uttarakhand</option>
                    <option value="national">National</option>
                    <option value="international">International</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="ca-date" className="block text-xs font-medium text-ink-muted mb-1">
                    Event Date
                  </label>
                  <input
                    id="ca-date"
                    type="date"
                    required
                    value={form.eventDate}
                    onChange={(e) => setForm((p) => ({ ...p, eventDate: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent font-mono"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="ca-tag" className="block text-xs font-medium text-ink-muted mb-1">
                  Subject Link
                </label>
                <input
                  id="ca-tag"
                  type="text"
                  placeholder="e.g. Environment & Ecology"
                  value={form.subjectTag}
                  onChange={(e) => setForm((p) => ({ ...p, subjectTag: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
                />
              </div>
              <div>
                <label htmlFor="ca-summary" className="block text-xs font-medium text-ink-muted mb-1">
                  Editorial Summary
                </label>
                <textarea
                  id="ca-summary"
                  rows={4}
                  required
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
                <span>Published</span>
              </label>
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
                        : 'Saving...'
                      : editingId
                        ? 'Update Entry'
                        : 'Save Entry'}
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
              <LoadingState label="Loading current affairs..." />
            ) : items.length === 0 ? (
              <EmptyState
                title="No current affairs entries"
                description="Publish Uttarakhand state and national current affairs briefs here."
              />
            ) : (
              <div className="bg-panel border border-edge rounded-xl shadow-sm divide-y divide-edge">
                {items.map((item) => (
                  <div
                    key={item.id}
                    className={`p-4 flex items-start justify-between gap-4 ${
                      editingId === item.id ? 'bg-accent/5' : ''
                    }`}
                  >
                    <div>
                      <div className="text-xs font-mono text-accent-text">
                        {item.scope.toUpperCase()} · {item.eventDate}{' '}
                        {item.subjectTag ? `· ${item.subjectTag}` : ''} ·{' '}
                        {item.isPublished ? 'Published' : 'Draft'}
                      </div>
                      <h3 className="mt-1 text-sm font-semibold text-ink">{item.title}</h3>
                      <p className="mt-1 text-xs text-ink-muted">{item.summary}</p>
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
                            summary: item.summary,
                            scope: item.scope,
                            eventDate: item.eventDate,
                            subjectTag: item.subjectTag ?? '',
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
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

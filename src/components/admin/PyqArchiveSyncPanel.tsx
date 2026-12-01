import { useMemo, useState } from 'react';
import { CheckCircle2, DatabaseZap, Download, FileCheck2, Info, ShieldAlert } from 'lucide-react';
import {
  buildPyqArchiveSyncPlan,
  PHASE1_PAPER_SUMMARIES,
  PHASE1_UKPSC_PRELIMS_2024_2025_RECORDS,
  PyqSyncMode,
} from '../../lib/pyqArchive';
import {
  resilientBatchUpsertAdminEntities,
  ResilientBatchResult,
} from '../../services/firestoreService';
import {
  Chapter,
  Course,
  Examination,
  Question,
  Subject,
  Topic,
} from '../../types/academic';

interface PyqArchiveSyncPanelProps {
  adminUid: string;
  getIdToken: () => Promise<string>;
  examinations: Examination[];
  courses: Course[];
  subjects: Subject[];
  chapters: Chapter[];
  topics: Topic[];
  existingQuestions: Question[];
  onSyncComplete: () => Promise<void>;
}

export function PyqArchiveSyncPanel({
  adminUid,
  getIdToken,
  examinations,
  courses,
  subjects,
  chapters,
  topics,
  existingQuestions,
  onSyncComplete,
}: PyqArchiveSyncPanelProps) {
  const [syncMode, setSyncMode] = useState<PyqSyncMode>('skip_existing');
  const [includePendingDrafts, setIncludePendingDrafts] = useState(true);
  const [expandedPapers, setExpandedPapers] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncResult, setSyncResult] = useState<ResilientBatchResult | null>(null);

  const plan = useMemo(
    () =>
      buildPyqArchiveSyncPlan({
        records: PHASE1_UKPSC_PRELIMS_2024_2025_RECORDS,
        adminUid,
        examinations,
        courses,
        subjects,
        chapters,
        topics,
        existingQuestions,
        mode: syncMode,
        includePendingVerification: includePendingDrafts,
      }),
    [
      adminUid,
      examinations,
      courses,
      subjects,
      chapters,
      topics,
      existingQuestions,
      syncMode,
      includePendingDrafts,
    ]
  );

  const phase1Totals = useMemo(() => {
    const totalExtracted = PHASE1_PAPER_SUMMARIES.reduce((s, p) => s + p.extractedCount, 0);
    const verifiedPublished = PHASE1_PAPER_SUMMARIES.reduce((s, p) => s + p.verifiedPublishedCount, 0);
    const pendingDrafts = PHASE1_PAPER_SUMMARIES.reduce((s, p) => s + p.pendingVerificationCount, 0);
    const deletedCount = PHASE1_PAPER_SUMMARIES.reduce((s, p) => s + p.deletedInFinalKeyCount, 0);
    return { totalExtracted, verifiedPublished, pendingDrafts, deletedCount };
  }, []);

  const handleSync = async () => {
    if (syncing || plan.operations.length === 0) return;
    setSyncing(true);
    setSyncError(null);
    setSyncResult(null);
    setProgressText('Refreshing administrator token...');

    try {
      await getIdToken();
      const result = await resilientBatchUpsertAdminEntities(
        plan.operations,
        ({ processed, total }) => {
          setProgressText(`Syncing Phase 1 PYQs to Firestore: ${processed}/${total} processed...`);
        }
      );
      setSyncResult(result);
      await onSyncComplete();
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Phase 1 PYQ sync failed.');
    } finally {
      setSyncing(false);
      setProgressText(null);
    }
  };

  const handleDownloadJson = () => {
    const fullPlan = buildPyqArchiveSyncPlan({
      records: PHASE1_UKPSC_PRELIMS_2024_2025_RECORDS,
      adminUid,
      examinations,
      courses,
      subjects,
      chapters,
      topics,
      existingQuestions: [],
      mode: 'upsert_existing',
      includePendingVerification: includePendingDrafts,
    });
    const payload = {
      exportedAt: new Date().toISOString(),
      platform: 'UK Prep',
      phase: 'Phase 1 — UKPSC PCS Prelims 2025 & 2024',
      collections: {
        questions: fullPlan.operations.map((op) => op.payload),
      },
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ukprep-pyq-phase1-ukpsc-prelims-2024-2025.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="rounded-xl border border-edge bg-panel p-5 sm:p-6 shadow-sm space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-accent-text">
            <FileCheck2 className="w-3.5 h-3.5" />
            <span>Official PYQ Archive Sync · Phase 1 (UKPSC PCS Prelims 2025 &amp; 2024)</span>
          </div>
          <h2 className="mt-1 text-base font-semibold text-ink">
            Verified UKPSC PCS Preliminary Archive
          </h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Cross-verified against official UKPSC Provisional / Final Answer Keys and mapped to canonical{' '}
            <span className="font-medium text-ink">{plan.stats.resolvedCourseTitle}</span> syllabus topics.
            Unverified papers remain strictly unpublished drafts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setExpandedPapers((prev) => !prev)}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-edge-strong bg-field text-ink hover:border-accent transition-colors"
          >
            {expandedPapers ? 'Hide Paper Breakdown' : 'View Paper Breakdown (4 Papers)'}
          </button>
          <button
            type="button"
            onClick={handleDownloadJson}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-edge-strong bg-field text-ink hover:border-accent transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export JSON</span>
          </button>
          <button
            type="button"
            disabled={syncing || plan.operations.length === 0 || !plan.stats.resolvedExaminationId}
            onClick={() => void handleSync()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-50 transition-colors"
          >
            <DatabaseZap className="w-3.5 h-3.5" />
            <span>
              {syncing
                ? 'Syncing...'
                : plan.operations.length === 0
                  ? 'All Selected PYQs Synced'
                  : `Sync ${plan.operations.length} PYQ${plan.operations.length === 1 ? '' : 's'} to Firestore`}
            </span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
        <div className="rounded-lg border border-edge bg-subtle/60 px-3 py-2.5">
          <div className="text-ink-muted">Phase 1 Extracted</div>
          <div className="mt-0.5 font-mono tabular-nums font-bold text-ink">
            {phase1Totals.totalExtracted}
          </div>
        </div>
        <div className="rounded-lg border border-edge bg-subtle/60 px-3 py-2.5">
          <div className="text-ink-muted">Verified &amp; Published</div>
          <div className="mt-0.5 font-mono tabular-nums font-bold text-emerald-600 dark:text-emerald-400">
            {phase1Totals.verifiedPublished}
            <span className="ml-1 text-[10px] font-normal text-ink-muted">
              ({phase1Totals.deletedCount} deleted)
            </span>
          </div>
        </div>
        <div className="rounded-lg border border-edge bg-subtle/60 px-3 py-2.5">
          <div className="text-ink-muted">Pending Key (Draft)</div>
          <div className="mt-0.5 font-mono tabular-nums font-bold text-amber-600 dark:text-amber-400">
            {phase1Totals.pendingDrafts}
          </div>
        </div>
        <div className="rounded-lg border border-edge bg-subtle/60 px-3 py-2.5">
          <div className="text-ink-muted">Already in DB</div>
          <div className="mt-0.5 font-mono tabular-nums font-bold text-ink">
            {plan.stats.alreadySyncedCount}
          </div>
        </div>
        <div className="rounded-lg border border-edge bg-subtle/60 px-3 py-2.5">
          <div className="text-ink-muted">Ready to Write</div>
          <div className="mt-0.5 font-mono tabular-nums font-bold text-accent-text">
            {plan.operations.length}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-edge bg-subtle/40 px-3.5 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <label className="inline-flex items-center gap-1.5 text-ink cursor-pointer">
            <input
              type="radio"
              name="pyq-sync-mode"
              checked={syncMode === 'skip_existing'}
              onChange={() => setSyncMode('skip_existing')}
              className="accent-accent"
            />
            <span>Create missing only (skip duplicates)</span>
          </label>
          <label className="inline-flex items-center gap-1.5 text-ink cursor-pointer">
            <input
              type="radio"
              name="pyq-sync-mode"
              checked={syncMode === 'upsert_existing'}
              onChange={() => setSyncMode('upsert_existing')}
              className="accent-accent"
            />
            <span>Create &amp; update existing Phase 1 PYQs</span>
          </label>
        </div>

        <label className="inline-flex items-center gap-1.5 text-ink cursor-pointer">
          <input
            type="checkbox"
            checked={includePendingDrafts}
            onChange={(e) => setIncludePendingDrafts(e.target.checked)}
            className="accent-accent"
          />
          <span>Include 2024 Paper II CSAT unpublished drafts (76 · pending official key)</span>
        </label>
      </div>

      {plan.stats.unmappedCount > 0 && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            {plan.stats.unmappedCount} record(s) could not match a Firestore topic yet. Ensure the UKPCS
            course topics are seeded before syncing.
          </div>
        </div>
      )}

      {progressText && (
        <div className="rounded-lg border border-edge bg-subtle px-3.5 py-2.5 text-xs font-medium text-ink">
          {progressText}
        </div>
      )}

      {syncError && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
          {syncError}
        </div>
      )}

      {syncResult && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>
            Phase 1 sync finished: {syncResult.createdCount} created, {syncResult.updatedCount} updated,{' '}
            {syncResult.failedCount} failed ({plan.stats.exactTopicMatchedCount} exact topic matches).
          </span>
        </div>
      )}

      {expandedPapers && (
        <div className="overflow-x-auto rounded-lg border border-edge">
          <table className="w-full text-left text-xs">
            <thead className="bg-subtle text-ink-muted border-b border-edge">
              <tr>
                <th className="px-3 py-2 font-semibold">Paper</th>
                <th className="px-3 py-2 font-semibold">Year</th>
                <th className="px-3 py-2 font-semibold text-right">Extracted / Paper</th>
                <th className="px-3 py-2 font-semibold text-right">Published</th>
                <th className="px-3 py-2 font-semibold text-right">Pending Draft</th>
                <th className="px-3 py-2 font-semibold">Answer Key Status &amp; Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-edge">
              {PHASE1_PAPER_SUMMARIES.map((paper) => (
                <tr key={paper.paperId} className="align-top">
                  <td className="px-3 py-2.5">
                    <div className="font-medium text-ink">{paper.paperName}</div>
                    <div className="text-[11px] text-ink-faint">{paper.examName}</div>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-ink">{paper.examYear}</td>
                  <td className="px-3 py-2.5 font-mono text-right text-ink">
                    {paper.extractedCount}/{paper.totalQuestionsInOfficialPaper}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-right text-emerald-600 dark:text-emerald-400">
                    {paper.verifiedPublishedCount}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-right text-amber-600 dark:text-amber-400">
                    {paper.pendingVerificationCount}
                  </td>
                  <td className="px-3 py-2.5 text-[11px] text-ink-muted space-y-1">
                    <div className="font-medium text-ink">{paper.answerKeySource}</div>
                    {paper.omissionNote && (
                      <div className="inline-flex items-start gap-1 text-ink-faint">
                        <Info className="w-3 h-3 shrink-0 mt-0.5" />
                        <span>{paper.omissionNote}</span>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Eye, Link2, ShieldCheck } from 'lucide-react';
import {
  buildCourseRelationshipAudit,
  buildCourseRelationshipRepairOperations,
} from '../../lib/courseRelationshipRepair';
import {
  formatFirestoreErrorMessage,
  resilientBatchUpsertAdminEntities,
} from '../../services/firestoreService';
import {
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

interface OrphanedCourseRepairCardProps {
  examinations: Examination[];
  courses: Course[];
  subjects: Subject[];
  units: Unit[];
  chapters: Chapter[];
  topics: Topic[];
  studyMaterials: StudyMaterial[];
  questions: Question[];
  tests: TestPaper[];
  onRefresh: () => Promise<void>;
}

interface RepairSummary {
  ukpcsCourseId: string | null;
  ukpcsCourseTitle: string | null;
  subjectsUpdated: number;
  unitsUpdated: number;
  chaptersUpdated: number;
  topicsUpdated: number;
  materialsUpdated: number;
  testsUpdated: number;
  questionsUpdated: number;
  failedCount: number;
  failedDetails: string[];
}

export function OrphanedCourseRepairCard({
  examinations,
  courses,
  subjects,
  units,
  chapters,
  topics,
  studyMaterials,
  questions,
  tests,
  onRefresh,
}: OrphanedCourseRepairCardProps) {
  const [subjectTargetOverrides, setSubjectTargetOverrides] = useState<Record<string, string>>({});
  const [showDetails, setShowDetails] = useState(true);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [repairing, setRepairing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<RepairSummary | null>(null);

  const audit = useMemo(
    () =>
      buildCourseRelationshipAudit({
        examinations,
        courses,
        subjects,
        units,
        chapters,
        topics,
        studyMaterials,
        questions,
        tests,
        subjectTargetOverrides,
      }),
    [
      examinations,
      courses,
      subjects,
      units,
      chapters,
      topics,
      studyMaterials,
      questions,
      tests,
      subjectTargetOverrides,
    ]
  );

  const repairPlan = useMemo(
    () =>
      buildCourseRelationshipRepairOperations({
        audit,
        subjectTargetOverrides,
        subjects,
        units,
        chapters,
        topics,
      }),
    [audit, subjectTargetOverrides, subjects, units, chapters, topics]
  );

  if (audit.totalIssues === 0 && !summary) {
    return null;
  }

  const handleRunRepair = async () => {
    if (repairing || repairPlan.operations.length === 0) return;
    setRepairing(true);
    setError(null);

    try {
      const result = await resilientBatchUpsertAdminEntities(repairPlan.operations);
      const countsByCollection = new Map<string, number>();
      const failedDetails: string[] = [];

      for (const outcome of result.outcomes) {
        if (outcome.action === 'created' || outcome.action === 'updated') {
          countsByCollection.set(
            outcome.collectionName,
            (countsByCollection.get(outcome.collectionName) ?? 0) + 1
          );
        } else if (outcome.action === 'failed') {
          failedDetails.push(
            `${outcome.collectionName}/${outcome.id}: ${outcome.error || 'Write failed'}`
          );
        }
      }

      const nextSummary: RepairSummary = {
        ukpcsCourseId: audit.ukpcsCourse?.id ?? null,
        ukpcsCourseTitle: audit.ukpcsCourse?.title ?? null,
        subjectsUpdated: countsByCollection.get('subjects') ?? 0,
        unitsUpdated: countsByCollection.get('units') ?? 0,
        chaptersUpdated: countsByCollection.get('chapters') ?? 0,
        topicsUpdated: countsByCollection.get('topics') ?? 0,
        materialsUpdated: countsByCollection.get('studyMaterials') ?? 0,
        testsUpdated: countsByCollection.get('tests') ?? 0,
        questionsUpdated: countsByCollection.get('questions') ?? 0,
        failedCount: result.failedCount,
        failedDetails,
      };

      setConfirmOpen(false);
      await onRefresh();
      setSummary(nextSummary);

      if (result.failedCount > 0) {
        setError(
          `${result.failedCount} record(s) failed to update: ${failedDetails.slice(0, 3).join('; ')}`
        );
      }
    } catch (err) {
      setError(
        formatFirestoreErrorMessage(
          err,
          'Failed to repair parent course relationships. Existing records were not deleted.'
        )
      );
    } finally {
      setRepairing(false);
    }
  };

  return (
    <div className="rounded-xl border border-amber-500/50 bg-panel p-5 shadow-sm space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-300">
            <Link2 className="w-3.5 h-3.5" />
            <span>Database Course Relationship Audit</span>
          </div>
          <h2 className="text-base font-semibold text-ink">
            {audit.totalIssues > 0
              ? 'Repair Missing & Orphaned Parent Course References'
              : 'Parent Course Relationships Synchronized'}
          </h2>
          <p className="text-xs sm:text-sm text-ink-muted">
            {audit.ukpcsCourse ? (
              <>
                Discovered existing UKPCS course{' '}
                <strong className="text-ink">{audit.ukpcsCourse.title}</strong> with primary ID{' '}
                <code className="font-mono text-xs px-1.5 py-0.5 rounded bg-subtle text-accent-text">
                  {audit.ukpcsCourse.id}
                </code>
                . Repairing updates only <code className="font-mono text-xs">courseId</code> /{' '}
                <code className="font-mono text-xs">examinationId</code> in-place while preserving all subject IDs, units, chapters, topics, notes, MCQs, PYQs, assessments, and student progress.
              </>
            ) : (
              'Inspect and repair subjects or child hierarchy records referencing a missing courseId.'
            )}
          </p>
        </div>

        {audit.totalIssues > 0 && !confirmOpen && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowDetails((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-edge-strong bg-subtle text-ink hover:bg-canvas transition-colors"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>{showDetails ? 'Hide Audit Details' : 'Inspect Affected Records'}</span>
            </button>
            <button
              type="button"
              disabled={repairPlan.operations.length === 0}
              onClick={() => {
                setError(null);
                setSummary(null);
                setConfirmOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-50 transition-colors"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Repair Relationships ({repairPlan.operations.length})</span>
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-600 dark:text-red-300">
          {error}
        </div>
      )}

      {summary && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs space-y-1">
          <div className="flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              Repaired {summary.subjectsUpdated} subject(s), {summary.unitsUpdated} unit(s),{' '}
              {summary.chaptersUpdated} chapter(s), {summary.topicsUpdated} topic(s),{' '}
              {summary.materialsUpdated} study material(s), {summary.testsUpdated} test(s), and{' '}
              {summary.questionsUpdated} question(s)
              {summary.ukpcsCourseId
                ? ` under ${summary.ukpcsCourseTitle} (${summary.ukpcsCourseId}).`
                : '.'}
            </span>
          </div>
        </div>
      )}

      {audit.orphanedCourseIdsFound.length > 0 && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            Missing referenced course ID(s) detected in database:{' '}
            <span className="font-mono font-semibold">
              {audit.orphanedCourseIdsFound.join(', ')}
            </span>
          </span>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
        <div className="rounded-lg border border-edge bg-subtle px-3 py-2">
          <div className="text-ink-muted">Subjects</div>
          <div className="mt-0.5 font-mono font-semibold text-ink">{audit.subjectIssues.length}</div>
        </div>
        <div className="rounded-lg border border-edge bg-subtle px-3 py-2">
          <div className="text-ink-muted">Units</div>
          <div className="mt-0.5 font-mono font-semibold text-ink">{audit.childIssues.units.length}</div>
        </div>
        <div className="rounded-lg border border-edge bg-subtle px-3 py-2">
          <div className="text-ink-muted">Chapters</div>
          <div className="mt-0.5 font-mono font-semibold text-ink">{audit.childIssues.chapters.length}</div>
        </div>
        <div className="rounded-lg border border-edge bg-subtle px-3 py-2">
          <div className="text-ink-muted">Topics</div>
          <div className="mt-0.5 font-mono font-semibold text-ink">{audit.childIssues.topics.length}</div>
        </div>
        <div className="rounded-lg border border-edge bg-subtle px-3 py-2">
          <div className="text-ink-muted">Study Materials</div>
          <div className="mt-0.5 font-mono font-semibold text-ink">
            {audit.childIssues.studyMaterials.length}
          </div>
        </div>
        <div className="rounded-lg border border-edge bg-subtle px-3 py-2">
          <div className="text-ink-muted">Tests / Questions</div>
          <div className="mt-0.5 font-mono font-semibold text-ink">
            {audit.childIssues.tests.length} / {audit.childIssues.questions.length}
          </div>
        </div>
      </div>

      {confirmOpen && (
        <div className="rounded-xl border border-accent bg-subtle p-4 space-y-3">
          <div className="text-xs sm:text-sm font-semibold text-ink">
            Confirm In-Place Course Relationship Repair
          </div>
          <p className="text-xs text-ink-muted leading-relaxed">
            This will update <strong>{repairPlan.operations.length} record(s)</strong> in Firestore (
            <strong>{repairPlan.repairedSubjects} subject(s)</strong> and linked child hierarchy
            documents) using their existing document IDs. No courses will be duplicated, and no
            subjects, topics, study materials, questions, tests, or student progress will be
            deleted.
            {repairPlan.unresolvedSubjects.length > 0 && (
              <>
                {' '}
                <strong>{repairPlan.unresolvedSubjects.length} subject(s)</strong> have no selected
                target course and will remain untouched until you select a target course below.
              </>
            )}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={repairing}
              onClick={() => void handleRunRepair()}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60 transition-colors"
            >
              {repairing ? 'Repairing Database...' : 'Confirm & Repair Relationships'}
            </button>
            <button
              type="button"
              disabled={repairing}
              onClick={() => setConfirmOpen(false)}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-edge-strong bg-panel text-ink hover:bg-canvas disabled:opacity-60 transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {showDetails && audit.subjectIssues.length > 0 && (
        <div className="rounded-lg border border-edge bg-subtle divide-y divide-edge text-xs">
          {audit.subjectIssues.map((issue) => {
            const selectedCourseId =
              subjectTargetOverrides[issue.subject.id] ?? issue.recommendedCourse?.id ?? '';
            return (
              <div
                key={issue.subject.id}
                className="px-3.5 py-2.5 flex flex-col md:flex-row md:items-center justify-between gap-2.5"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-ink">
                    {issue.subject.title}{' '}
                    <span className="font-mono text-[11px] font-normal text-ink-muted">
                      ({issue.subject.id})
                    </span>
                  </div>
                  <div className="text-[11px] text-ink-muted font-mono mt-0.5">
                    Current courseId: {issue.currentCourseId || '(empty)'} ·{' '}
                    {issue.topicCount} topic{issue.topicCount === 1 ? '' : 's'} ·{' '}
                    {issue.reason === 'exam_mismatch'
                      ? 'Examination mismatch'
                      : 'Orphaned course reference'}
                  </div>
                </div>
                <div className="shrink-0 flex items-center gap-2">
                  <label
                    htmlFor={`repair-course-${issue.subject.id}`}
                    className="text-[11px] text-ink-muted"
                  >
                    Target Course:
                  </label>
                  <select
                    id={`repair-course-${issue.subject.id}`}
                    value={selectedCourseId}
                    onChange={(e) =>
                      setSubjectTargetOverrides((prev) => ({
                        ...prev,
                        [issue.subject.id]: e.target.value,
                      }))
                    }
                    className="px-2.5 py-1.5 text-xs rounded-lg border border-edge-strong bg-panel text-ink"
                  >
                    <option value="">Leave untouched (choose course...)</option>
                    {courses.map((c) => {
                      const ex = audit.examsById.get(c.examinationId);
                      return (
                        <option key={c.id} value={c.id}>
                          {c.title} ({c.id}){ex ? ` · ${ex.code}` : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

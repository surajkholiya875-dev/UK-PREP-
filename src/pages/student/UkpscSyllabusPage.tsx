import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  ExternalLink,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { AppShell } from '../../components/ui/AppShell';
import { STUDENT_NAV_ITEMS } from '../../config/navigation';
import { useAuth } from '../../context/AuthContext';
import { SyllabusStagePayload } from '../../data/uttarakhandGovtJobsCatalog';
import {
  getAllUkpscSyllabusTopicIds,
  SyllabusPaper,
  SyllabusStageId,
  SyllabusTopicItem,
  SyllabusUnit,
  UKPSC_EXAM_SCHEME_ROWS,
  UKPSC_INTERVIEW_PAPERS,
  UKPSC_MAINS_PAPERS,
  UKPSC_PRELIMS_PAPERS,
  UKPSC_PCS_2024_METADATA,
} from '../../data/ukpscPcs2024Syllabus';
import {
  inferCourseCatalogueMetadata,
  isPrimaryUkpcsCourse,
  parseSyllabusStagesJson,
} from '../../lib/govtJobsCatalogSync';
import {
  fetchPublishedCollection,
  subscribePublishedCollection,
} from '../../services/firestoreService';
import { Course, CourseSyllabusVersion, Examination } from '../../types/academic';

type SyllabusTabId = SyllabusStageId | 'scheme';

const SYLLABUS_TABS: Array<{
  id: SyllabusTabId;
  label: string;
  marksLabel: string;
  papers: SyllabusPaper[];
}> = [
  {
    id: 'prelims',
    label: 'Preliminary Examination',
    marksLabel: '300 Marks',
    papers: UKPSC_PRELIMS_PAPERS,
  },
  {
    id: 'mains',
    label: 'Main Examination',
    marksLabel: '1500 Marks',
    papers: UKPSC_MAINS_PAPERS,
  },
  {
    id: 'interview',
    label: 'Interview',
    marksLabel: '150 Marks',
    papers: UKPSC_INTERVIEW_PAPERS,
  },
  {
    id: 'scheme',
    label: 'Examination Scheme',
    marksLabel: '1650 Final Merit',
    papers: [],
  },
];

function getStorageKey(uid?: string | null): string {
  return `ukprep_ukpsc_pcs_2024_progress_${uid || 'guest'}`;
}

function loadCheckedTopics(storageKey: string): Record<string, boolean> {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const result: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (value === true) result[key] = true;
    }
    return result;
  } catch {
    return {};
  }
}

function saveCheckedTopics(storageKey: string, map: Record<string, boolean>): void {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

function topicMatchesQuery(
  topic: SyllabusTopicItem,
  unit: SyllabusUnit,
  paper: SyllabusPaper,
  normalizedQuery: string
): boolean {
  if (!normalizedQuery) return true;
  if (topic.title.toLowerCase().includes(normalizedQuery)) return true;
  if (topic.marksLabel?.toLowerCase().includes(normalizedQuery)) return true;
  if (topic.subtopics.some((s) => s.toLowerCase().includes(normalizedQuery))) return true;
  if (unit.title.toLowerCase().includes(normalizedQuery) || unit.code.toLowerCase().includes(normalizedQuery)) {
    return true;
  }
  if (paper.title.toLowerCase().includes(normalizedQuery) || paper.paperNumber.toLowerCase().includes(normalizedQuery)) {
    return true;
  }
  return false;
}

function highlightText(text: string, query: string): React.ReactNode {
  const trimmed = query.trim();
  if (!trimmed) return text;
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'ig');
  const parts = text.split(regex);
  if (parts.length === 1) return text;
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark
        key={idx}
        className="rounded bg-amber-400/25 px-0.5 text-amber-200 dark:text-amber-200 font-medium"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

function countPapersTopics(
  papers: SyllabusPaper[],
  checkedMap: Record<string, boolean>
): { total: number; done: number } {
  let total = 0;
  let done = 0;
  for (const paper of papers) {
    for (const unit of paper.units) {
      for (const topic of unit.topics) {
        total += 1;
        if (checkedMap[topic.id]) done += 1;
      }
    }
  }
  return { total, done };
}

function countFilteredTopics(papers: SyllabusPaper[], normalizedQuery: string): number {
  let count = 0;
  for (const paper of papers) {
    for (const unit of paper.units) {
      for (const topic of unit.topics) {
        if (topicMatchesQuery(topic, unit, paper, normalizedQuery)) {
          count += 1;
        }
      }
    }
  }
  return count;
}

export function UkpscSyllabusPage() {
  const { courseId } = useParams<{ courseId?: string }>();
  const { firebaseUser } = useAuth();
  const storageKey = getStorageKey(firebaseUser?.uid);

  const [loadingCourse, setLoadingCourse] = useState(Boolean(courseId));
  const [courses, setCourses] = useState<Course[]>([]);
  const [exams, setExams] = useState<Examination[]>([]);
  const [courseSyllabi, setCourseSyllabi] = useState<CourseSyllabusVersion[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState<string>('baseline_ukpsc_2024');
  const [dynamicStageId, setDynamicStageId] = useState<string>('');
  const [dynamicSearch, setDynamicSearch] = useState('');
  const [expandedDynamicPapers, setExpandedDynamicPapers] = useState<Record<string, boolean>>({});
  const [activeTab, setActiveTab] = useState<SyllabusTabId>('prelims');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);

  const [checkedTopics, setCheckedTopics] = useState<Record<string, boolean>>(() =>
    loadCheckedTopics(storageKey)
  );

  // Expand both Prelims papers & first Mains papers by default so content is immediately inspectable
  const [expandedPapers, setExpandedPapers] = useState<Record<string, boolean>>({
    'pre-paper-1': true,
    'pre-paper-2': true,
    'mains-paper-1': true,
    'mains-paper-2': true,
    'mains-paper-3': false,
    'mains-paper-4': false,
    'mains-paper-5': false,
    'mains-paper-6': false,
    'mains-paper-7': false,
    'mains-paper-8': false,
    'interview-personality-test': true,
  });

  const [expandedUnits, setExpandedUnits] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const paper of [...UKPSC_PRELIMS_PAPERS, ...UKPSC_MAINS_PAPERS, ...UKPSC_INTERVIEW_PAPERS]) {
      for (const unit of paper.units) {
        initial[unit.id] = true;
      }
    }
    return initial;
  });

  useEffect(() => {
    setCheckedTopics(loadCheckedTopics(storageKey));
  }, [storageKey]);

  useEffect(() => {
    if (!firebaseUser) {
      setLoadingCourse(false);
      return;
    }
    let cancelled = false;
    setLoadingCourse(Boolean(courseId));

    Promise.all([
      fetchPublishedCollection<Course>('courses'),
      fetchPublishedCollection<Examination>('examinations'),
      fetchPublishedCollection<CourseSyllabusVersion>('courseSyllabi'),
    ])
      .then(([crs, exms, syls]) => {
        if (cancelled) return;
        setCourses(crs);
        setExams(exms);
        setCourseSyllabi(syls);
      })
      .catch(() => {
        // Non-blocking fallback for baseline UKPSC view
      })
      .finally(() => {
        if (!cancelled) setLoadingCourse(false);
      });

    const unsubCourses = subscribePublishedCollection<Course>('courses', setCourses);
    const unsubExams = subscribePublishedCollection<Examination>('examinations', setExams);
    const unsubSyllabi = subscribePublishedCollection<CourseSyllabusVersion>(
      'courseSyllabi',
      setCourseSyllabi
    );

    return () => {
      cancelled = true;
      unsubCourses();
      unsubExams();
      unsubSyllabi();
    };
  }, [courseId, firebaseUser]);

  const currentCourse = useMemo(
    () => (courseId ? courses.find((c) => c.id === courseId) ?? null : null),
    [courses, courseId]
  );
  const currentExam = useMemo(
    () => (currentCourse ? exams.find((e) => e.id === currentCourse.examinationId) ?? null : null),
    [currentCourse, exams]
  );
  const currentMeta = useMemo(
    () =>
      currentCourse
        ? inferCourseCatalogueMetadata(currentCourse, currentExam ?? undefined)
        : null,
    [currentCourse, currentExam]
  );
  const isUkpcsBaselineCourse = useMemo(() => {
    if (!courseId) return true;
    if (!currentCourse) {
      const lower = courseId.toLowerCase();
      return lower === 'ukpcs' || lower.includes('ukpsc-pcs') || lower.includes('ukpsc_pcs');
    }
    return isPrimaryUkpcsCourse(currentCourse, currentExam ?? undefined);
  }, [courseId, currentCourse, currentExam]);

  const courseTitle = currentCourse?.title ?? null;

  const versionsForCourse = useMemo(() => {
    if (!courseId) return [];
    return courseSyllabi
      .filter((s) => s.courseId === courseId)
      .sort(
        (a, b) =>
          Number(b.isActiveVersion) - Number(a.isActiveVersion) ||
          Number(a.isArchived) - Number(b.isArchived) ||
          (b.notificationYear || '').localeCompare(a.notificationYear || '')
      );
  }, [courseId, courseSyllabi]);

  useEffect(() => {
    if (isUkpcsBaselineCourse) {
      const customActive = versionsForCourse.find(
        (v) => v.isActiveVersion && !v.isArchived && v.id !== 'ukpcs-syllabus-2024'
      );
      setSelectedVersionId(customActive ? customActive.id : 'baseline_ukpsc_2024');
    } else if (versionsForCourse.length > 0) {
      const active =
        versionsForCourse.find((v) => v.isActiveVersion && !v.isArchived) ??
        versionsForCourse[0];
      setSelectedVersionId(active.id);
    } else {
      setSelectedVersionId('');
    }
    setDynamicSearch('');
  }, [courseId, isUkpcsBaselineCourse, versionsForCourse]);

  const selectedCustomVersion = useMemo(
    () =>
      selectedVersionId && selectedVersionId !== 'baseline_ukpsc_2024'
        ? versionsForCourse.find((v) => v.id === selectedVersionId) ?? null
        : null,
    [selectedVersionId, versionsForCourse]
  );

  const parsedDynamicStages = useMemo<SyllabusStagePayload[]>(
    () => parseSyllabusStagesJson(selectedCustomVersion?.stagesJson),
    [selectedCustomVersion?.stagesJson]
  );

  useEffect(() => {
    if (parsedDynamicStages.length > 0) {
      setDynamicStageId(parsedDynamicStages[0].id);
      const initialExpanded: Record<string, boolean> = {};
      for (const st of parsedDynamicStages) {
        for (const paper of st.papers) {
          initialExpanded[paper.id] = true;
        }
      }
      setExpandedDynamicPapers(initialExpanded);
    } else {
      setDynamicStageId('');
    }
  }, [parsedDynamicStages]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const isSearching = normalizedQuery.length > 0;

  const allTopicIds = useMemo(() => getAllUkpscSyllabusTopicIds(), []);
  const totalTopicsCount = allTopicIds.length;
  const completedTopicsCount = useMemo(
    () => allTopicIds.filter((id) => checkedTopics[id]).length,
    [allTopicIds, checkedTopics]
  );
  const overallPercent =
    totalTopicsCount > 0 ? Math.round((completedTopicsCount / totalTopicsCount) * 100) : 0;

  const stageStats = useMemo(() => {
    return {
      prelims: countPapersTopics(UKPSC_PRELIMS_PAPERS, checkedTopics),
      mains: countPapersTopics(UKPSC_MAINS_PAPERS, checkedTopics),
      interview: countPapersTopics(UKPSC_INTERVIEW_PAPERS, checkedTopics),
      scheme: { total: 0, done: 0 },
    };
  }, [checkedTopics]);

  const searchMatchesByStage = useMemo(() => {
    if (!isSearching) {
      return { prelims: 0, mains: 0, interview: 0, scheme: 0 };
    }
    return {
      prelims: countFilteredTopics(UKPSC_PRELIMS_PAPERS, normalizedQuery),
      mains: countFilteredTopics(UKPSC_MAINS_PAPERS, normalizedQuery),
      interview: countFilteredTopics(UKPSC_INTERVIEW_PAPERS, normalizedQuery),
      scheme: 0,
    };
  }, [isSearching, normalizedQuery]);

  const totalSearchMatches =
    searchMatchesByStage.prelims + searchMatchesByStage.mains + searchMatchesByStage.interview;

  const activeTabConfig = SYLLABUS_TABS.find((t) => t.id === activeTab) || SYLLABUS_TABS[0];

  const toggleTopic = (topicId: string) => {
    setCheckedTopics((prev) => {
      const next = { ...prev };
      if (next[topicId]) {
        delete next[topicId];
      } else {
        next[topicId] = true;
      }
      saveCheckedTopics(storageKey, next);
      return next;
    });
  };

  const togglePaper = (paperId: string) => {
    setExpandedPapers((prev) => ({ ...prev, [paperId]: !prev[paperId] }));
  };

  const toggleUnit = (unitId: string) => {
    setExpandedUnits((prev) => ({ ...prev, [unitId]: !prev[unitId] }));
  };

  const expandAllActive = () => {
    const nextPapers = { ...expandedPapers };
    const nextUnits = { ...expandedUnits };
    for (const paper of activeTabConfig.papers) {
      nextPapers[paper.id] = true;
      for (const unit of paper.units) {
        nextUnits[unit.id] = true;
      }
    }
    setExpandedPapers(nextPapers);
    setExpandedUnits(nextUnits);
  };

  const collapseAllActive = () => {
    const nextPapers = { ...expandedPapers };
    const nextUnits = { ...expandedUnits };
    for (const paper of activeTabConfig.papers) {
      nextPapers[paper.id] = false;
      for (const unit of paper.units) {
        nextUnits[unit.id] = false;
      }
    }
    setExpandedPapers(nextPapers);
    setExpandedUnits(nextUnits);
  };

  const handleResetProgress = () => {
    setCheckedTopics({});
    saveCheckedTopics(storageKey, {});
    setConfirmReset(false);
  };

  const backHref = courseId ? `/student/courses/${encodeURIComponent(courseId)}` : '/student/courses';
  const backLabel = courseTitle ? `Back to ${courseTitle}` : 'Back to Course';

  const useUkpscBuiltInView =
    isUkpcsBaselineCourse &&
    (!selectedCustomVersion || selectedCustomVersion.id === 'ukpcs-syllabus-2024');

  const activeDynamicStage =
    parsedDynamicStages.find((s) => s.id === dynamicStageId) ?? parsedDynamicStages[0] ?? null;

  const effectivePageTitle = useUkpscBuiltInView
    ? 'UKPSC PCS — Official Examination Syllabus'
    : `${courseTitle || 'Examination'} — Official Syllabus`;

  return (
    <AppShell
      workspaceTitle="Student LMS"
      navItems={STUDENT_NAV_ITEMS}
      pageTitle={effectivePageTitle}
      breadcrumb={`UK Prep / Student / ${courseTitle ? `${courseTitle} / ` : ''}Official Syllabus`}
      headerAction={
        <Link
          to={backHref}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-ink hover:underline whitespace-nowrap"
        >
          <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate max-w-[180px]">{backLabel}</span>
        </Link>
      }
    >
      <div className="space-y-6">
        {/* Time-Based Syllabus Version Switcher (whenever version history exists) */}
        {courseId && (versionsForCourse.length > 0 || isUkpcsBaselineCourse) && (
          <div className="bg-panel border border-edge rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-ink-muted">
              <strong className="text-ink">Syllabus Version / Notification:</strong>{' '}
              Switch between active and archived official syllabus updates over time.
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {isUkpcsBaselineCourse && (
                <button
                  type="button"
                  onClick={() => setSelectedVersionId('baseline_ukpsc_2024')}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    useUkpscBuiltInView
                      ? 'border-amber-400 bg-amber-400 font-semibold text-slate-950'
                      : 'border-edge bg-field text-ink-muted hover:border-amber-400/60 hover:text-ink'
                  }`}
                >
                  UKPSC PCS 2024 (Official Full Tree)
                </button>
              )}
              {versionsForCourse
                .filter((v) => !(isUkpcsBaselineCourse && v.id === 'ukpcs-syllabus-2024'))
                .map((ver) => {
                  const selected = selectedVersionId === ver.id;
                  return (
                    <button
                      key={ver.id}
                      type="button"
                      onClick={() => setSelectedVersionId(ver.id)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                        selected
                          ? 'border-amber-400 bg-amber-400 font-semibold text-slate-950'
                          : 'border-edge bg-field text-ink-muted hover:border-amber-400/60 hover:text-ink'
                      }`}
                    >
                      {ver.versionLabel}
                      {ver.isActiveVersion && !ver.isArchived
                        ? ' (Active)'
                        : ver.isArchived
                        ? ' (Archived)'
                        : ''}
                    </button>
                  );
                })}
            </div>
          </div>
        )}

        {!useUkpscBuiltInView ? (
          loadingCourse && !currentCourse ? (
            <div className="bg-panel border border-edge rounded-xl p-8 text-center text-sm text-ink-muted">
              Loading official course syllabus...
            </div>
          ) : (
            <div className="space-y-6">
              {/* Dynamic Course Syllabus Header */}
              <section className="bg-panel border border-edge rounded-xl p-5 sm:p-6 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="space-y-2 max-w-3xl">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                      <span className="font-semibold text-amber-400">
                        {currentMeta?.authorityName || currentExam?.authorityName || 'Uttarakhand Recruiting Authority'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          (selectedCustomVersion?.verificationStatus ??
                            currentMeta?.verificationStatus) === 'verified'
                            ? 'text-emerald-400 font-semibold'
                            : 'text-amber-300 font-semibold'
                        }
                      >
                        {(selectedCustomVersion?.verificationStatus ??
                          currentMeta?.verificationStatus) === 'verified'
                          ? 'Official Syllabus Verified'
                          : 'Syllabus verification pending'}
                      </span>
                      {(selectedCustomVersion?.notificationNumber ||
                        currentMeta?.syllabusNotificationNo) && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-ink-faint">
                            {selectedCustomVersion?.notificationNumber ||
                              currentMeta?.syllabusNotificationNo}
                          </span>
                        </>
                      )}
                      {selectedCustomVersion?.publishedDate && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-ink-faint">
                            Published {selectedCustomVersion.publishedDate}
                          </span>
                        </>
                      )}
                    </div>

                    <h2 className="text-xl sm:text-2xl font-bold text-ink">
                      {selectedCustomVersion?.versionLabel ||
                        `${courseTitle || 'Course'} — Syllabus & Examination Scheme`}
                    </h2>

                    <p className="text-sm text-ink-muted leading-relaxed">
                      {selectedCustomVersion?.examPatternSummary ||
                        currentMeta?.examPatternSummary ||
                        currentCourse?.summary}
                    </p>
                  </div>

                  {(selectedCustomVersion?.sourceUrl || currentMeta?.syllabusSourceUrl) && (
                    <a
                      href={selectedCustomVersion?.sourceUrl || currentMeta?.syllabusSourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-edge-strong bg-field px-4 py-2 text-xs font-semibold text-ink hover:border-amber-400 whitespace-nowrap self-start"
                    >
                      <span>Official Commission Portal</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>

                {currentMeta?.teachingQualificationNote && (
                  <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 leading-relaxed">
                    <strong>Teacher Eligibility Notice:</strong> {currentMeta.teachingQualificationNote}
                  </div>
                )}

                <div className="pt-4 border-t border-edge grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="rounded-lg border border-edge bg-surface p-4 space-y-1.5">
                    <div className="font-semibold text-amber-400 uppercase tracking-wider">
                      Eligibility &amp; Age Limit
                    </div>
                    <p className="text-ink-muted leading-relaxed">
                      {selectedCustomVersion?.eligibilityDetails ||
                        currentMeta?.eligibilityDetails}
                    </p>
                    <p className="text-ink-faint">
                      Age Limit: {selectedCustomVersion?.ageLimitSummary || currentMeta?.ageLimitSummary}
                    </p>
                  </div>

                  <div className="rounded-lg border border-edge bg-surface p-4 space-y-1.5">
                    <div className="font-semibold text-amber-400 uppercase tracking-wider">
                      Selection Process
                    </div>
                    <p className="text-ink-muted leading-relaxed">
                      {selectedCustomVersion?.selectionProcessSummary ||
                        currentMeta?.selectionProcessSummary}
                    </p>
                    {selectedCustomVersion?.notes && (
                      <p className="text-ink-faint pt-1">{selectedCustomVersion.notes}</p>
                    )}
                  </div>

                  {(selectedCustomVersion?.physicalMedicalStandards ||
                    currentMeta?.physicalMedicalStandards) && (
                    <div className="md:col-span-2 rounded-lg border border-amber-400/40 bg-surface p-4 space-y-1.5">
                      <div className="font-semibold text-amber-400 uppercase tracking-wider">
                        Physical &amp; Medical Standards (Separate from Written Examination)
                      </div>
                      <p className="text-ink-muted leading-relaxed whitespace-pre-wrap">
                        {selectedCustomVersion?.physicalMedicalStandards ||
                          currentMeta?.physicalMedicalStandards}
                      </p>
                    </div>
                  )}
                </div>
              </section>

              {/* Dynamic Syllabus Stage/Paper/Unit/Topic Tree */}
              {parsedDynamicStages.length === 0 ? (
                <section className="bg-panel border border-amber-500/40 rounded-xl p-6 space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                    Syllabus verification pending
                  </div>
                  <h3 className="text-base font-bold text-ink">
                    Detailed topic-wise syllabus for this recruitment is awaiting official upload
                  </h3>
                  <p className="text-sm text-ink-muted leading-relaxed max-w-3xl">
                    To avoid displaying inaccurate or guessed syllabus topics, detailed unit-by-unit topics are shown only after an administrator verifies and uploads the official notification PDF/syllabus JSON. Use the official portal link above to verify the latest commission advertisement, or explore linked shared Uttarakhand &amp; General Studies subjects from the Course Detail page.
                  </p>
                </section>
              ) : (
                <section className="space-y-4">
                  <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                    <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-surface border border-edge">
                      {parsedDynamicStages.map((stage) => {
                        const isActive = activeDynamicStage?.id === stage.id;
                        return (
                          <button
                            key={stage.id}
                            type="button"
                            onClick={() => setDynamicStageId(stage.id)}
                            className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
                              isActive
                                ? 'bg-accent text-accent-ink font-semibold shadow-sm'
                                : 'text-ink-muted hover:text-ink hover:bg-subtle'
                            }`}
                          >
                            {stage.title}
                          </button>
                        );
                      })}
                    </div>

                    <div className="relative flex-1 xl:max-w-sm">
                      <Search className="w-4 h-4 text-ink-faint absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={dynamicSearch}
                        onChange={(e) => setDynamicSearch(e.target.value)}
                        placeholder="Search papers, units, or topics..."
                        className="w-full min-h-[40px] pl-9 pr-3 py-2 text-sm rounded-lg border border-edge bg-field text-ink placeholder:text-ink-faint focus:outline-none focus:border-amber-400"
                      />
                    </div>
                  </div>

                  {activeDynamicStage && (
                    <div className="space-y-4">
                      {activeDynamicStage.subtitle && (
                        <p className="text-xs sm:text-sm text-ink-muted">
                          {activeDynamicStage.subtitle}
                        </p>
                      )}
                      {activeDynamicStage.papers.map((paper) => {
                        const q = dynamicSearch.trim().toLowerCase();
                        const filteredUnits = paper.units
                          .map((u) => ({
                            ...u,
                            topics: q
                              ? u.topics.filter(
                                  (t) =>
                                    t.toLowerCase().includes(q) ||
                                    u.title.toLowerCase().includes(q) ||
                                    paper.name.toLowerCase().includes(q)
                                )
                              : u.topics,
                          }))
                          .filter((u) => !q || u.topics.length > 0);

                        if (q && filteredUnits.length === 0) return null;
                        const isExpanded = q ? true : expandedDynamicPapers[paper.id] !== false;

                        return (
                          <article
                            key={paper.id}
                            className="bg-panel border border-edge rounded-xl overflow-hidden"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedDynamicPapers((prev) => ({
                                  ...prev,
                                  [paper.id]: !isExpanded,
                                }))
                              }
                              className="w-full text-left px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-subtle/40 transition-colors"
                            >
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-x-2 text-xs text-amber-400 font-semibold tabular-nums">
                                  <span>{paper.mode}</span>
                                  <span>·</span>
                                  <span>{paper.marks} Marks</span>
                                  <span>·</span>
                                  <span>{paper.duration}</span>
                                  {paper.questionsCount !== undefined && (
                                    <>
                                      <span>·</span>
                                      <span>{paper.questionsCount} Questions</span>
                                    </>
                                  )}
                                  {paper.negativeMarking && (
                                    <>
                                      <span>·</span>
                                      <span className="text-ink-muted">{paper.negativeMarking}</span>
                                    </>
                                  )}
                                </div>
                                <h3 className="text-base sm:text-lg font-bold text-ink">
                                  {paper.name}
                                </h3>
                                {paper.qualifyingNote && (
                                  <p className="text-xs text-ink-muted">{paper.qualifyingNote}</p>
                                )}
                              </div>
                              <span className="shrink-0 text-ink-muted">
                                {isExpanded ? (
                                  <ChevronDown className="w-4 h-4" />
                                ) : (
                                  <ChevronRight className="w-4 h-4" />
                                )}
                              </span>
                            </button>

                            {isExpanded && (
                              <div className="border-t border-edge px-5 py-4 space-y-4 bg-surface/35">
                                {filteredUnits.map((unit) => (
                                  <div
                                    key={unit.id}
                                    className="rounded-lg border border-edge bg-panel p-4 space-y-2"
                                  >
                                    <h4 className="text-sm font-semibold text-amber-400">
                                      {unit.title}
                                    </h4>
                                    <ul className="space-y-1 text-xs sm:text-sm text-ink-muted list-disc pl-5 leading-relaxed">
                                      {unit.topics.map((topicLabel, idx) => (
                                        <li key={idx}>
                                          {highlightText(topicLabel, dynamicSearch)}
                                        </li>
                                      ))}
                                    </ul>
                                  </div>
                                ))}
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}
            </div>
          )
        ) : (
          <>
            {/* Official Source & Progress Overview */}
        <section className="bg-panel border border-edge rounded-xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
            <div className="space-y-2 max-w-3xl">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-muted">
                <span className="font-semibold text-amber-400">
                  {UKPSC_PCS_2024_METADATA.versionLabel}
                </span>
                <span aria-hidden="true">·</span>
                <span>{UKPSC_PCS_2024_METADATA.examName}</span>
                <span aria-hidden="true">·</span>
                <a
                  href={UKPSC_PCS_2024_METADATA.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-ink hover:text-amber-400 underline underline-offset-2 transition-colors"
                >
                  <span>Official UKPSC PDF ({UKPSC_PCS_2024_METADATA.sourceFileName})</span>
                  <ExternalLink className="w-3 h-3 shrink-0" />
                </a>
              </div>

              <h2 className="text-xl sm:text-2xl font-bold text-ink tracking-tight text-balance">
                UKPSC PCS — Official Examination Syllabus
              </h2>

              <p className="text-sm text-ink-muted leading-relaxed">
                Complete official syllabus for Preliminary Examination (General Studies Paper I &amp;
                General Aptitude Test Paper II), Main Examination (all 8 compulsory papers including
                General Hindi, Essay, GS I–IV, and Uttarakhand State Knowledge GS V &amp; VI), and
                Interview.
              </p>
            </div>

            {/* Syllabus Coverage Progress */}
            <div className="lg:w-72 shrink-0 bg-surface border border-edge rounded-lg p-4 space-y-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-medium text-ink-muted">Syllabus Coverage</span>
                <span className="text-lg font-bold text-ink tabular-nums">
                  {overallPercent}%
                </span>
              </div>
              <div
                className="h-2 w-full rounded-full bg-subtle overflow-hidden"
                role="progressbar"
                aria-valuenow={overallPercent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Overall UKPSC PCS 2024 syllabus completion"
              >
                <div
                  className="h-full bg-accent transition-all duration-200"
                  style={{ width: `${overallPercent}%` }}
                />
              </div>
              <div className="flex items-center justify-between gap-2 text-xs text-ink-faint tabular-nums">
                <span>
                  {completedTopicsCount} of {totalTopicsCount} topics covered
                </span>
                {completedTopicsCount > 0 && !confirmReset && (
                  <button
                    type="button"
                    onClick={() => setConfirmReset(true)}
                    className="inline-flex items-center gap-1 text-ink-muted hover:text-ink transition-colors"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset</span>
                  </button>
                )}
              </div>
              {confirmReset && (
                <div className="pt-1 flex items-center justify-between gap-2 border-t border-edge text-xs">
                  <span className="text-amber-300">Clear saved progress?</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleResetProgress}
                      className="font-semibold text-rose-400 hover:underline"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="text-ink-muted hover:text-ink"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Quick Examination Stage Overview Cards */}
          <div className="pt-4 border-t border-edge grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            {UKPSC_EXAM_SCHEME_ROWS.map((row) => {
              const isSelectedStage = activeTab === row.stage;
              return (
                <button
                  key={row.stage}
                  type="button"
                  onClick={() => setActiveTab(row.stage)}
                  className={`text-left rounded-lg border p-3.5 transition-colors ${
                    isSelectedStage
                      ? 'bg-surface border-amber-400/70'
                      : 'bg-surface/60 border-edge hover:border-edge-strong'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-medium text-ink-muted truncate">
                      {row.stage === 'prelims'
                        ? 'Preliminary Examination'
                        : row.stage === 'mains'
                        ? 'Main Examination (8 Papers)'
                        : 'Interview / Personality Test'}
                    </span>
                    <span className="text-base font-bold text-ink tabular-nums shrink-0">
                      {row.totalMarks} Marks
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-ink-faint leading-relaxed line-clamp-2">
                    {row.qualifyingSummary}
                  </p>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setActiveTab('scheme')}
              className={`text-left rounded-lg border p-3.5 transition-colors ${
                activeTab === 'scheme'
                  ? 'bg-surface border-amber-400/70'
                  : 'bg-surface/60 border-edge hover:border-edge-strong'
              }`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-medium text-amber-400">Final Merit Grand Total</span>
                <span className="text-base font-bold text-ink tabular-nums shrink-0">
                  {UKPSC_PCS_2024_METADATA.finalMeritGrandTotal} Marks
                </span>
              </div>
              <p className="mt-1.5 text-xs text-ink-faint leading-relaxed line-clamp-2">
                Mains Written (1500 Marks) + Interview (150 Marks). Open Examination Scheme for full paper-wise breakdown.
              </p>
            </button>
          </div>
        </section>

        {/* 4 Stage Tabs + Search + Expand/Collapse Toolbar */}
        <section className="space-y-4">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            {/* Tabs */}
            <div
              className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-surface border border-edge"
              role="tablist"
              aria-label="UKPSC PCS 2024 Official Syllabus Sections"
            >
              {SYLLABUS_TABS.map((tab) => {
                const isActive = activeTab === tab.id;
                const stats = stageStats[tab.id];
                const matchCount = searchMatchesByStage[tab.id];
                const metaText =
                  tab.id === 'scheme'
                    ? tab.marksLabel
                    : isSearching
                    ? `${matchCount} match${matchCount === 1 ? '' : 'es'}`
                    : `${tab.marksLabel} · ${stats.done}/${stats.total}`;

                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveTab(tab.id)}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap min-h-[40px] ${
                      isActive
                        ? 'bg-accent text-accent-ink font-semibold shadow-sm'
                        : 'text-ink-muted hover:text-ink hover:bg-subtle'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`text-xs tabular-nums ${
                        isActive ? 'text-accent-ink/80' : 'text-ink-faint'
                      }`}
                    >
                      · {metaText}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Search & Expand Controls */}
            {activeTab !== 'scheme' && (
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1 xl:max-w-xl xl:justify-end">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-ink-faint absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search papers, units, or syllabus topics..."
                    aria-label="Search UKPSC PCS 2024 syllabus topics"
                    className="w-full min-h-[40px] pl-9 pr-8 py-2 text-sm rounded-lg border border-edge bg-field text-ink placeholder:text-ink-faint focus:outline-none focus:border-amber-400"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-ink-faint hover:text-ink"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={expandAllActive}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium rounded-lg border border-edge bg-panel text-ink-muted hover:text-ink hover:bg-subtle transition-colors whitespace-nowrap"
                  >
                    <ChevronsUpDown className="w-3.5 h-3.5 shrink-0" />
                    <span>Expand All</span>
                  </button>
                  <button
                    type="button"
                    onClick={collapseAllActive}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium rounded-lg border border-edge bg-panel text-ink-muted hover:text-ink hover:bg-subtle transition-colors whitespace-nowrap"
                  >
                    <ChevronsDownUp className="w-3.5 h-3.5 shrink-0" />
                    <span>Collapse All</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Search summary banner across stages */}
          {isSearching && activeTab !== 'scheme' && (
            <div className="rounded-lg border border-edge bg-surface px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
              <span>
                Showing matches for <strong className="text-ink">&ldquo;{searchQuery.trim()}&rdquo;</strong>{' '}
                across UKPSC PCS 2024 ({totalSearchMatches} topic{totalSearchMatches === 1 ? '' : 's'} matched):
                {' '}Preliminary ({searchMatchesByStage.prelims}) · Main ({searchMatchesByStage.mains}) · Interview ({searchMatchesByStage.interview})
              </span>
              {searchMatchesByStage[activeTab] === 0 && totalSearchMatches > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    if (searchMatchesByStage.prelims > 0) setActiveTab('prelims');
                    else if (searchMatchesByStage.mains > 0) setActiveTab('mains');
                    else if (searchMatchesByStage.interview > 0) setActiveTab('interview');
                  }}
                  className="font-semibold text-amber-400 hover:underline whitespace-nowrap"
                >
                  Jump to matching stage
                </button>
              )}
            </div>
          )}

          {/* Tab 4: Examination Scheme */}
          {activeTab === 'scheme' ? (
            <div className="space-y-6">
              <div className="bg-panel border border-edge rounded-xl p-5 sm:p-6 space-y-5">
                <div className="space-y-1">
                  <h3 className="text-lg font-bold text-ink">
                    Complete Examination Scheme — UKPSC PCS 2024
                  </h3>
                  <p className="text-sm text-ink-muted">
                    Three-stage sequential selection structure: Preliminary Examination (300 Marks screening), Main Written Examination (1500 Marks across 8 compulsory papers), and Interview / Personality Test (150 Marks).
                  </p>
                </div>

                {/* Stage-by-stage overview table */}
                <div className="overflow-x-auto rounded-lg border border-edge">
                  <table className="w-full text-left text-xs sm:text-sm border-collapse">
                    <thead className="bg-surface text-ink-muted border-b border-edge">
                      <tr>
                        <th className="py-3 px-4 font-semibold">Examination Stage</th>
                        <th className="py-3 px-4 font-semibold">Papers &amp; Structure</th>
                        <th className="py-3 px-4 font-semibold text-right tabular-nums">Marks</th>
                        <th className="py-3 px-4 font-semibold">Merit &amp; Qualifying Rules</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-edge bg-panel">
                      {UKPSC_EXAM_SCHEME_ROWS.map((row) => (
                        <tr key={row.stage} className="align-top">
                          <td className="py-3.5 px-4 font-semibold text-ink whitespace-nowrap">
                            {row.stageLabel}
                          </td>
                          <td className="py-3.5 px-4 text-ink-muted">{row.papersSummary}</td>
                          <td className="py-3.5 px-4 text-right font-bold text-ink tabular-nums whitespace-nowrap">
                            {row.totalMarks}
                          </td>
                          <td className="py-3.5 px-4 text-ink-muted">{row.qualifyingSummary}</td>
                        </tr>
                      ))}
                      <tr className="bg-surface/70 font-semibold">
                        <td className="py-3.5 px-4 text-amber-400">Final Selection Merit Total</td>
                        <td className="py-3.5 px-4 text-ink-muted">
                          Main Written Examination (1500) + Interview / Personality Test (150)
                        </td>
                        <td className="py-3.5 px-4 text-right font-bold text-amber-400 tabular-nums whitespace-nowrap">
                          {UKPSC_PCS_2024_METADATA.finalMeritGrandTotal}
                        </td>
                        <td className="py-3.5 px-4 text-ink-muted">
                          Preliminary marks are not added to final merit.
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* All 11 Exam Components Breakdown */}
                <div className="space-y-3">
                  <h4 className="text-sm font-semibold text-ink">
                    Paper-Wise Marks, Duration &amp; Negative Marking Schedule
                  </h4>
                  <div className="overflow-x-auto rounded-lg border border-edge">
                    <table className="w-full text-left text-xs sm:text-sm border-collapse">
                      <thead className="bg-surface text-ink-muted border-b border-edge">
                        <tr>
                          <th className="py-2.5 px-4 font-semibold">Stage</th>
                          <th className="py-2.5 px-4 font-semibold">Paper</th>
                          <th className="py-2.5 px-4 font-semibold text-right tabular-nums">Questions</th>
                          <th className="py-2.5 px-4 font-semibold text-right tabular-nums">Max Marks</th>
                          <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Duration</th>
                          <th className="py-2.5 px-4 font-semibold">Nature &amp; Qualifying Rule</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-edge bg-panel">
                        {[
                          ...UKPSC_PRELIMS_PAPERS.map((p) => ({ stage: 'Preliminary', paper: p })),
                          ...UKPSC_MAINS_PAPERS.map((p) => ({ stage: 'Main (Written)', paper: p })),
                          ...UKPSC_INTERVIEW_PAPERS.map((p) => ({ stage: 'Interview', paper: p })),
                        ].map(({ stage, paper }) => (
                          <tr key={paper.id} className="align-top">
                            <td className="py-2.5 px-4 text-ink-faint whitespace-nowrap">{stage}</td>
                            <td className="py-2.5 px-4 font-medium text-ink">
                              {paper.paperNumber}: {paper.title}
                            </td>
                            <td className="py-2.5 px-4 text-right text-ink-muted tabular-nums">
                              {paper.questionsCount ?? 'Descriptive / Oral'}
                            </td>
                            <td className="py-2.5 px-4 text-right font-semibold text-ink tabular-nums">
                              {paper.marks}
                            </td>
                            <td className="py-2.5 px-4 text-ink-muted whitespace-nowrap">
                              {paper.duration}
                            </td>
                            <td className="py-2.5 px-4 text-ink-muted">
                              {paper.qualifyingRule}
                              {paper.negativeMarking ? ` · ${paper.negativeMarking}` : ''}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Official Rules List */}
                <div className="rounded-lg border border-edge bg-surface p-4 space-y-2">
                  <div className="text-xs font-semibold text-ink">
                    Official Qualifying, Merit &amp; Negative Marking Rules
                  </div>
                  <ul className="space-y-1.5 text-xs sm:text-[13px] text-ink-muted leading-relaxed list-disc pl-4">
                    {UKPSC_PCS_2024_METADATA.rules.map((rule, idx) => (
                      <li key={idx}>{rule}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          ) : (
            /* Tabs 1–3: Preliminary Examination, Main Examination, Interview */
            <div className="space-y-4">
              {activeTabConfig.papers.map((paper) => {
                const paperCounts = countPapersTopics([paper], checkedTopics);
                const filteredUnits = paper.units
                  .map((unit) => ({
                    unit,
                    topics: unit.topics.filter((topic) =>
                      topicMatchesQuery(topic, unit, paper, normalizedQuery)
                    ),
                  }))
                  .filter((entry) => !isSearching || entry.topics.length > 0);

                if (isSearching && filteredUnits.length === 0) {
                  return null;
                }

                const isPaperExpanded = isSearching ? true : Boolean(expandedPapers[paper.id]);
                const paperPercent =
                  paperCounts.total > 0 ? Math.round((paperCounts.done / paperCounts.total) * 100) : 0;

                return (
                  <article
                    key={paper.id}
                    className="bg-panel border border-edge rounded-xl overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => !isSearching && togglePaper(paper.id)}
                      aria-expanded={isPaperExpanded}
                      className="w-full text-left px-4 sm:px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-subtle/40 transition-colors"
                    >
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted tabular-nums">
                          <span className="font-semibold text-amber-400">{paper.paperNumber}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-ink">{paper.marks} Marks</span>
                          <span aria-hidden="true">·</span>
                          <span>Duration: {paper.duration}</span>
                          {paper.questionsCount !== undefined && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{paper.questionsCount} Questions</span>
                            </>
                          )}
                          {paper.marksPerQuestion !== undefined && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{paper.marksPerQuestion} Mark/Q</span>
                            </>
                          )}
                        </div>

                        <h3 className="text-base sm:text-lg font-bold text-ink">
                          {highlightText(paper.title, searchQuery)}
                        </h3>

                        {paper.subtitle && (
                          <p className="text-xs text-ink-muted">{paper.subtitle}</p>
                        )}
                      </div>

                      <div className="flex items-center justify-between md:justify-end gap-4 shrink-0">
                        <div className="text-left md:text-right space-y-1">
                          <div className="text-xs font-medium text-ink tabular-nums">
                            {paperCounts.done}/{paperCounts.total} covered ({paperPercent}%)
                          </div>
                          <div className="text-[11px] text-ink-faint">{paper.meritRole}</div>
                        </div>
                        <span className="p-1.5 rounded-lg border border-edge bg-surface text-ink-muted">
                          {isPaperExpanded ? (
                            <ChevronDown className="w-4 h-4" />
                          ) : (
                            <ChevronRight className="w-4 h-4" />
                          )}
                        </span>
                      </div>
                    </button>

                    {isPaperExpanded && (
                      <div className="border-t border-edge px-4 sm:px-6 py-4 space-y-4 bg-surface/35">
                        {/* Paper-level rules & notes */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs text-ink-muted pb-2 border-b border-edge/80">
                          <div>
                            <span className="font-semibold text-ink">Qualifying &amp; Merit Rule: </span>
                            <span>{paper.qualifyingRule}</span>
                          </div>
                          {paper.negativeMarking ? (
                            <div>
                              <span className="font-semibold text-ink">Negative Marking: </span>
                              <span>{paper.negativeMarking}</span>
                            </div>
                          ) : (
                            <div>
                              <span className="font-semibold text-ink">Paper Structure: </span>
                              <span>
                                Compulsory paper · {paper.marks} Marks · {paper.duration}
                              </span>
                            </div>
                          )}
                        </div>

                        {paper.notes && paper.notes.length > 0 && (
                          <div className="rounded-lg border border-edge bg-surface p-3.5 space-y-1.5 text-xs text-ink-muted leading-relaxed">
                            {paper.notes.map((note, idx) => (
                              <p key={idx}>{note}</p>
                            ))}
                          </div>
                        )}

                        {/* Units */}
                        <div className="space-y-3">
                          {filteredUnits.map(({ unit, topics }) => {
                            const unitTotal = unit.topics.length;
                            const unitDone = unit.topics.filter((t) => checkedTopics[t.id]).length;
                            const isUnitExpanded = isSearching ? true : Boolean(expandedUnits[unit.id]);

                            return (
                              <div
                                key={unit.id}
                                className="rounded-lg border border-edge bg-panel overflow-hidden"
                              >
                                <button
                                  type="button"
                                  onClick={() => !isSearching && toggleUnit(unit.id)}
                                  aria-expanded={isUnitExpanded}
                                  className="w-full text-left px-4 py-3 flex items-center justify-between gap-3 hover:bg-subtle/40 transition-colors"
                                >
                                  <div className="min-w-0 space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-faint tabular-nums">
                                      <span className="font-semibold text-amber-400">{unit.code}</span>
                                      {unit.questionsCount !== undefined && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span>{unit.questionsCount} Questions</span>
                                        </>
                                      )}
                                      {unit.marks !== undefined && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span>{unit.marks} Marks</span>
                                        </>
                                      )}
                                      <span aria-hidden="true">·</span>
                                      <span>
                                        {unitDone}/{unitTotal} topics
                                      </span>
                                    </div>
                                    <div className="text-sm font-semibold text-ink">
                                      {highlightText(unit.title, searchQuery)}
                                    </div>
                                  </div>

                                  <span className="shrink-0 text-ink-muted">
                                    {isUnitExpanded ? (
                                      <ChevronDown className="w-4 h-4" />
                                    ) : (
                                      <ChevronRight className="w-4 h-4" />
                                    )}
                                  </span>
                                </button>

                                {isUnitExpanded && (
                                  <div className="border-t border-edge divide-y divide-edge/70">
                                    {topics.map((topic) => {
                                      const isChecked = Boolean(checkedTopics[topic.id]);
                                      return (
                                        <div
                                          key={topic.id}
                                          className={`px-4 py-3.5 transition-colors ${
                                            isChecked ? 'bg-emerald-950/15' : ''
                                          }`}
                                        >
                                          <label className="flex items-start gap-3 cursor-pointer select-none">
                                            <span className="relative flex items-center justify-center pt-0.5 shrink-0">
                                              <input
                                                type="checkbox"
                                                checked={isChecked}
                                                onChange={() => toggleTopic(topic.id)}
                                                className="sr-only"
                                              />
                                              <span
                                                aria-hidden="true"
                                                className={`w-5 h-5 rounded border flex items-center justify-center transition-colors ${
                                                  isChecked
                                                    ? 'bg-accent border-accent text-accent-ink'
                                                    : 'border-edge-strong bg-field text-transparent hover:border-amber-400'
                                                }`}
                                              >
                                                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                                              </span>
                                            </span>

                                            <div className="min-w-0 flex-1 space-y-2">
                                              <div className="flex flex-wrap items-baseline justify-between gap-2">
                                                <span
                                                  className={`text-sm font-semibold leading-snug ${
                                                    isChecked ? 'text-ink-muted line-through' : 'text-ink'
                                                  }`}
                                                >
                                                  {highlightText(topic.title, searchQuery)}
                                                </span>
                                                {topic.marksLabel && (
                                                  <span className="text-xs font-medium text-amber-400 tabular-nums shrink-0">
                                                    {highlightText(topic.marksLabel, searchQuery)}
                                                  </span>
                                                )}
                                              </div>

                                              <ul className="space-y-1 text-xs sm:text-[13px] text-ink-muted leading-relaxed list-disc pl-4">
                                                {topic.subtopics.map((subtopic, idx) => (
                                                  <li key={idx}>
                                                    {highlightText(subtopic, searchQuery)}
                                                  </li>
                                                ))}
                                              </ul>
                                            </div>
                                          </label>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}

              {isSearching && searchMatchesByStage[activeTab] === 0 && (
                <div className="bg-panel border border-edge rounded-xl p-8 text-center space-y-2">
                  <p className="text-sm font-semibold text-ink">
                    No matching topics in {activeTabConfig.label}
                  </p>
                  <p className="text-xs text-ink-muted">
                    Try another search term or switch to a stage tab with matches above.
                  </p>
                </div>
              )}
            </div>
          )}
        </section>
          </>
        )}
      </div>
    </AppShell>
  );
}

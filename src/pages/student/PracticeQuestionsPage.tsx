import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Bookmark as BookmarkIcon, CheckCircle2, ShieldCheck, XCircle } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { AppShell } from '../../components/ui/AppShell';
import { EmptyState, ErrorState, LoadingState, SuccessBanner } from '../../components/ui/StateBlocks';
import { STUDENT_NAV_ITEMS } from '../../config/navigation';
import { useAuth } from '../../context/AuthContext';
import {
  fetchPublishedCollection,
  fetchStudentOwned,
  subscribePublishedCollection,
  toggleBookmark,
} from '../../services/firestoreService';
import { Bookmark, ExamStage, PyqVerificationStatus, QuestionLanguage, QuestionType, Subject, Topic } from '../../types/academic';

interface PracticeQuestion {
  id: string;
  topicId: string;
  subjectId: string;
  questionType: QuestionType;
  questionFormat?: 'objective' | 'descriptive' | 'other';
  examCommission?: string;
  stage?: ExamStage;
  stem: string;
  options: string[];
  difficulty: string;
  examName?: string;
  examYear?: number;
  paperName?: string;
  paperNumber?: string;
  language?: QuestionLanguage;
  questionNumber?: string;
  marks?: number;
  wordLimit?: number;
  modelAnswer?: string;
  sourceReference?: string;
  answerKeySource?: string;
  verificationStatus?: PyqVerificationStatus;
  disputeOrDeletionNote?: string;
  isDeletedQuestion?: boolean;
}

interface AnswerFeedback {
  selectedIndex: number;
  correctOptionIndex: number;
  correct: boolean;
  explanation: string;
}

const PAGE_SIZE = 40;

export function PracticeQuestionsPage() {
  const { firebaseUser } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const topicFilter = searchParams.get('topicId') || 'all';
  const initialTypeParam = searchParams.get('questionType');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [questions, setQuestions] = useState<PracticeQuestion[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [typeFilter, setTypeFilter] = useState<'all' | QuestionType>(
    initialTypeParam === 'mcq' || initialTypeParam === 'pyq' || initialTypeParam === 'current_affairs'
      ? initialTypeParam
      : 'all'
  );
  const [yearFilter, setYearFilter] = useState<string>('all');
  const [paperFilter, setPaperFilter] = useState<string>('all');
  const [visibleLimit, setVisibleLimit] = useState<number>(PAGE_SIZE);
  const [feedback, setFeedback] = useState<Record<string, AnswerFeedback>>({});
  const [revealedModelAnswers, setRevealedModelAnswers] = useState<Record<string, boolean>>({});
  const [checkingId, setCheckingId] = useState<string | null>(null);

  const loadPractice = async () => {
    if (!firebaseUser) return;
    setLoading(true);
    setError(null);
    try {
      const token = await firebaseUser.getIdToken();
      const params = new URLSearchParams();
      if (topicFilter !== 'all') params.set('topicId', topicFilter);
      if (typeFilter !== 'all') params.set('questionType', typeFilter);
      const queryStr = params.toString();
      const endpoint = queryStr ? `/api/student/questions?${queryStr}` : '/api/student/questions';
      const response = await fetch(endpoint, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Unable to load practice question bank.');
      const [subjs, tpcs, bm] = await Promise.all([
        fetchPublishedCollection<Subject>('subjects'),
        fetchPublishedCollection<Topic>('topics'),
        fetchStudentOwned<Bookmark>('bookmarks', firebaseUser.uid),
      ]);
      setQuestions(Array.isArray(payload.questions) ? payload.questions : []);
      setSubjects(subjs);
      setTopics(tpcs);
      setBookmarks(bm);
      setFeedback({});
      setVisibleLimit(PAGE_SIZE);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load practice question bank.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPractice();
    if (!firebaseUser) return undefined;
    const unsubscribeSubjects = subscribePublishedCollection<Subject>('subjects', (subjs) => {
      setSubjects(subjs);
    });
    return () => {
      unsubscribeSubjects();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firebaseUser?.uid, topicFilter, typeFilter]);

  const availableYears = useMemo(() => {
    const set = new Set<number>();
    for (const q of questions) {
      if (typeof q.examYear === 'number') set.add(q.examYear);
    }
    return Array.from(set).sort((a, b) => b - a);
  }, [questions]);

  const availablePapers = useMemo(() => {
    const set = new Set<string>();
    for (const q of questions) {
      if (q.paperName) set.add(q.paperName);
    }
    return Array.from(set).sort();
  }, [questions]);

  const filtered = useMemo(
    () =>
      questions.filter((question) => {
        if (typeFilter !== 'all' && question.questionType !== typeFilter) return false;
        if (yearFilter !== 'all' && String(question.examYear ?? '') !== yearFilter) return false;
        if (paperFilter !== 'all' && (question.paperName ?? '') !== paperFilter) return false;
        return true;
      }),
    [questions, typeFilter, yearFilter, paperFilter]
  );

  const visibleQuestions = useMemo(
    () => filtered.slice(0, visibleLimit),
    [filtered, visibleLimit]
  );

  const handleAnswer = async (question: PracticeQuestion, optionIndex: number) => {
    if (!firebaseUser || feedback[question.id] || question.isDeletedQuestion) return;
    setCheckingId(question.id);
    setError(null);
    try {
      const token = await firebaseUser.getIdToken();
      const response = await fetch(`/api/student/questions/${encodeURIComponent(question.id)}/answer`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ optionIndex }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to check this answer.');
      setFeedback((previous) => ({
        ...previous,
        [question.id]: {
          selectedIndex: optionIndex,
          correctOptionIndex: result.correctOptionIndex,
          correct: Boolean(result.correct),
          explanation: typeof result.explanation === 'string' ? result.explanation : '',
        },
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check this answer.');
    } finally {
      setCheckingId(null);
    }
  };

  const handleBookmark = async (question: PracticeQuestion) => {
    if (!firebaseUser) return;
    try {
      const subject = subjects.find((item) => item.id === question.subjectId);
      const result = await toggleBookmark(
        firebaseUser.uid,
        'question',
        question.id,
        question.stem.slice(0, 140),
        subject?.title || ''
      );
      setNotice(result.saved ? 'Question saved to bookmarks.' : 'Question removed from bookmarks.');
      setBookmarks(await fetchStudentOwned<Bookmark>('bookmarks', firebaseUser.uid));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update bookmark.');
    }
  };

  return (
    <AppShell
      workspaceTitle="Student LMS"
      navItems={STUDENT_NAV_ITEMS}
      pageTitle="Practice Questions"
      breadcrumb="UK Prep / Student / Topic-wise MCQ & PYQ Practice"
    >
      <div className="space-y-6">
        <section className="rounded-xl border border-edge bg-panel p-5 shadow-sm space-y-4">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-accent-text">Practice & Assessment</div>
            <h2 className="mt-1 text-xl font-bold text-ink">Topic-wise question bank</h2>
            <p className="mt-1 text-sm text-ink-muted">Choose a syllabus topic and practise its MCQs, previous-year questions and current-affairs questions. Answer keys are checked securely by the server.</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(220px,0.7fr)] gap-3">
            <select
              value={topicFilter}
              onChange={(e) => {
                setYearFilter('all');
                setPaperFilter('all');
                setSearchParams(e.target.value === 'all' ? {} : { topicId: e.target.value });
              }}
              className="w-full rounded-lg border border-edge-strong bg-field px-3 py-2.5 text-sm text-ink outline-none focus:ring-2 focus:ring-accent"
            >
              <option value="all">All syllabus topics</option>
              {topics.map((topic) => (
                <option key={topic.id} value={topic.id}>
                  {subjects.find((subject) => subject.id === topic.subjectId)?.title || 'Subject'} — {topic.title}
                </option>
              ))}
            </select>
            <div className="flex flex-wrap gap-2">
              {([
                { id: 'all', label: 'All Questions' },
                { id: 'mcq', label: 'MCQs' },
                { id: 'pyq', label: 'PYQs' },
                { id: 'current_affairs', label: 'Current Affairs' },
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setTypeFilter(tab.id);
                    setYearFilter('all');
                    setPaperFilter('all');
                  }}
                  className={`rounded-full border px-3 py-2 text-xs font-semibold ${
                    typeFilter === tab.id
                      ? 'border-accent bg-accent text-accent-ink'
                      : 'border-edge-strong bg-subtle text-ink-muted hover:text-ink'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {(availableYears.length > 0 || availablePapers.length > 0) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              {availableYears.length > 0 && (
                <select
                  aria-label="Filter by exam year"
                  value={yearFilter}
                  onChange={(e) => {
                    setYearFilter(e.target.value);
                    setVisibleLimit(PAGE_SIZE);
                  }}
                  className="rounded-lg border border-edge-strong bg-field px-3 py-2 text-xs text-ink outline-none focus:ring-2 focus:ring-accent"
                >
                  <option value="all">All Exam Years</option>
                  {availableYears.map((yr) => (
                    <option key={yr} value={String(yr)}>
                      {yr}
                    </option>
                  ))}
                </select>
              )}
              {availablePapers.length > 0 && (
                <select
                  aria-label="Filter by paper"
                  value={paperFilter}
                  onChange={(e) => {
                    setPaperFilter(e.target.value);
                    setVisibleLimit(PAGE_SIZE);
                  }}
                  className="rounded-lg border border-edge-strong bg-field px-3 py-2 text-xs text-ink outline-none focus:ring-2 focus:ring-accent"
                >
                  <option value="all">All Official Papers</option>
                  {availablePapers.map((paper) => (
                    <option key={paper} value={paper}>
                      {paper}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <span>
              Showing {visibleQuestions.length} of {filtered.length} question{filtered.length === 1 ? '' : 's'}
            </span>
            {topicFilter !== 'all' && (
              <button type="button" onClick={() => setSearchParams({})} className="font-semibold text-accent-text hover:underline">
                Clear topic filter
              </button>
            )}
          </div>
        </section>

        {notice && <SuccessBanner message={notice} />}
        {error && <ErrorState message={error} onRetry={() => void loadPractice()} />}

        {loading ? (
          <LoadingState label="Loading secure practice questions..." />
        ) : filtered.length === 0 ? (
          <EmptyState
            title={typeFilter === 'pyq' ? 'Verified PYQs not added yet' : 'No published questions for this selection'}
            description={
              typeFilter === 'pyq'
                ? 'Only previous-year questions whose exact question stem, exam name, and year are verified from official papers are published here.'
                : 'Questions are displayed only after they are published and assigned to a syllabus topic. Select another topic or question type.'
            }
          />
        ) : (
          <div className="space-y-4">
            {visibleQuestions.map((question, index) => {
              const answer = feedback[question.id];
              const subject = subjects.find((item) => item.id === question.subjectId);
              const topic = topics.find((item) => item.id === question.topicId);
              const isSaved = bookmarks.some((item) => item.targetType === 'question' && item.targetId === question.id);

              const opts = Array.isArray(question.options) ? question.options : [];
              const isDescriptive =
                question.questionFormat === 'descriptive' ||
                question.questionFormat === 'other' ||
                opts.length < 2;
              const isOutlineOpen = Boolean(revealedModelAnswers[question.id]);
              const isDeleted = question.isDeletedQuestion === true;
              const verificationBadge =
                question.verificationStatus === 'verified_final_key'
                  ? 'Final Key Verified'
                  : question.verificationStatus === 'verified_provisional_key'
                    ? 'Provisional Key Verified'
                    : null;

              return (
                <article key={question.id} className="rounded-xl border border-edge bg-panel p-5 sm:p-6 shadow-sm space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-1">
                      <div className="text-xs leading-relaxed text-ink-faint">
                        Q{index + 1}
                        {question.questionNumber ? ` (${question.questionNumber})` : ''} · {subject?.title || 'Subject'} ·{' '}
                        {topic?.title || 'Topic'} · {question.questionType.toUpperCase()}
                        {isDescriptive ? ' (Descriptive)' : ''} · {question.difficulty}
                        {question.examCommission ? ` · ${question.examCommission.replace('_', ' ')}` : ''}
                        {question.stage ? ` · ${question.stage}` : ''}
                        {question.examYear ? ` · ${question.examYear}` : ''}
                        {question.paperName ? ` · ${question.paperName}` : ''}
                        {question.marks !== undefined ? ` · ${question.marks} Marks` : ''}
                        {question.wordLimit !== undefined ? ` · ${question.wordLimit} Words` : ''}
                      </div>
                      {verificationBadge && (
                        <div className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>{verificationBadge}</span>
                          {question.sourceReference ? ` · ${question.sourceReference}` : ''}
                        </div>
                      )}
                    </div>
                    <button type="button" onClick={() => void handleBookmark(question)} aria-label="Bookmark question" className={`rounded-md border p-2 ${isSaved ? 'border-accent bg-accent/10 text-accent-text' : 'border-edge-strong text-ink-muted hover:text-ink'}`}>
                      <BookmarkIcon className="h-4 w-4" />
                    </button>
                  </div>

                  <p className="text-sm sm:text-base font-semibold leading-relaxed text-ink whitespace-pre-line">{question.stem}</p>

                  {isDeleted ? (
                    <div className="space-y-3">
                      <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-semibold">Officially Deleted Question</div>
                          <div className="mt-0.5">
                            {question.disputeOrDeletionNote || 'This question was deleted by the commission in the final answer key and is retained for archive completeness.'}
                          </div>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 opacity-80">
                        {opts.map((option, optionIndex) => (
                          <div key={optionIndex} className="rounded-lg border border-edge bg-subtle/50 px-4 py-3 text-sm text-ink-muted">
                            <span className="mr-2 font-mono text-xs opacity-70">{String.fromCharCode(65 + optionIndex)}.</span>
                            {option}
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : isDescriptive ? (
                    <div className="space-y-3">
                      <div className="rounded-lg border border-edge bg-subtle/60 px-3.5 py-2.5 text-xs text-ink-muted">
                        Descriptive / Mains question — prepare structured answer points within the marks and word limit.
                      </div>
                      {question.modelAnswer && (
                        <div>
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedModelAnswers((prev) => ({
                                ...prev,
                                [question.id]: !prev[question.id],
                              }))
                            }
                            className="rounded-lg border border-edge-strong bg-field px-3 py-1.5 text-xs font-semibold text-accent-text hover:border-accent"
                          >
                            {isOutlineOpen ? 'Hide Reference Answer Outline' : 'Show Reference Answer Outline'}
                          </button>
                          {isOutlineOpen && (
                            <div className="mt-2.5 rounded-lg bg-subtle p-4 text-sm leading-relaxed text-ink-muted whitespace-pre-wrap">
                              {question.modelAnswer}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {opts.map((option, optionIndex) => {
                          const isCorrect = answer?.correctOptionIndex === optionIndex;
                          const isChosen = answer?.selectedIndex === optionIndex;
                          const style = answer
                            ? isCorrect
                              ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                              : isChosen
                                ? 'border-red-500 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200'
                                : 'border-edge bg-field text-ink-muted'
                            : 'border-edge-strong bg-field hover:bg-subtle text-ink';
                          return (
                            <button key={optionIndex} type="button" disabled={Boolean(answer) || checkingId === question.id} onClick={() => void handleAnswer(question, optionIndex)} className={`flex items-center justify-between gap-2 rounded-lg border px-4 py-3 text-left text-sm transition-colors disabled:cursor-default ${style}`}>
                              <span><span className="mr-2 font-mono text-xs opacity-70">{String.fromCharCode(65 + optionIndex)}.</span>{option}</span>
                              {answer && isCorrect && <CheckCircle2 className="h-4 w-4 shrink-0" />}
                              {answer && isChosen && !isCorrect && <XCircle className="h-4 w-4 shrink-0" />}
                              {checkingId === question.id && !answer && <span className="text-xs">Checking…</span>}
                            </button>
                          );
                        })}
                      </div>
                      {answer && (
                        <div className={`rounded-lg border p-4 text-sm ${answer.correct ? 'border-emerald-500/40 bg-emerald-500/5' : 'border-red-500/40 bg-red-500/5'}`}>
                          <div className="font-bold text-ink">{answer.correct ? 'Correct answer' : 'Not quite — review the correct option'}</div>
                          {answer.explanation && <p className="mt-1 leading-relaxed text-ink-muted">{answer.explanation}</p>}
                        </div>
                      )}
                    </>
                  )}
                </article>
              );
            })}

            {visibleQuestions.length < filtered.length && (
              <div className="flex justify-center pt-2">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
                  className="rounded-lg border border-edge-strong bg-panel px-5 py-2.5 text-xs font-semibold text-ink hover:border-accent transition-colors"
                >
                  Load more ({filtered.length - visibleQuestions.length} remaining)
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}


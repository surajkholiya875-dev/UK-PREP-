import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, Pin, Search } from 'lucide-react';
import { AppShell } from '../../components/ui/AppShell';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/StateBlocks';
import { STUDENT_NAV_ITEMS } from '../../config/navigation';
import {
  fetchPublishedCollection,
  subscribePublishedCollection,
} from '../../services/firestoreService';
import { Announcement, AnnouncementCategory, Course, Examination } from '../../types/academic';

export function AnnouncementsPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [exams, setExams] = useState<Examination[]>([]);
  const [filter, setFilter] = useState<'all' | AnnouncementCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const loadAnnouncements = async () => {
    setLoading(true);
    setError(null);
    try {
      const [items, crs, exms] = await Promise.all([
        fetchPublishedCollection<Announcement>('announcements'),
        fetchPublishedCollection<Course>('courses'),
        fetchPublishedCollection<Examination>('examinations'),
      ]);
      const sorted = [...items].sort((a, b) => Number(b.isPinned) - Number(a.isPinned));
      setAnnouncements(sorted);
      setCourses(crs);
      setExams(exms);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load announcements.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAnnouncements();
    const unsubAnns = subscribePublishedCollection<Announcement>('announcements', (items) => {
      setAnnouncements([...items].sort((a, b) => Number(b.isPinned) - Number(a.isPinned)));
    });
    const unsubCourses = subscribePublishedCollection<Course>('courses', setCourses);
    const unsubExams = subscribePublishedCollection<Examination>('examinations', setExams);
    return () => {
      unsubAnns();
      unsubCourses();
      unsubExams();
    };
  }, []);

  const courseMap = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);
  const examMap = useMemo(() => new Map(exams.map((e) => [e.id, e])), [exams]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return announcements.filter((a) => {
      if (filter !== 'all' && a.category !== filter) return false;
      if (!q) return true;
      return [a.title, a.body, a.advertisementNumber, a.vacancyCount]
        .filter(Boolean)
        .some((v) => v!.toLowerCase().includes(q));
    });
  }, [announcements, filter, searchQuery]);

  return (
    <AppShell
      workspaceTitle="Student LMS"
      navItems={STUDENT_NAV_ITEMS}
      pageTitle="Recruitment Advertisements & Notices"
      breadcrumb="UK Prep / Student / Announcements"
    >
      <div className="space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-field border border-edge rounded-lg w-fit">
            {(
              [
                { id: 'all', label: 'All Notices' },
                { id: 'advertisement', label: 'Recruitment Advertisements' },
                { id: 'exam_notice', label: 'Exam Notices' },
                { id: 'syllabus', label: 'Syllabus Updates' },
                { id: 'current_affairs', label: 'Current Affairs' },
                { id: 'platform', label: 'Platform' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilter(t.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  filter === t.id
                    ? 'bg-accent text-accent-ink font-semibold shadow-sm'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="relative lg:w-72">
            <Search className="w-4 h-4 text-ink-faint absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search advertisements, advt no..."
              className="w-full rounded-lg border border-edge-strong bg-field py-2 pl-9 pr-3 text-xs text-ink focus:outline-none focus:border-amber-400"
            />
          </div>
        </div>

        {loading ? (
          <LoadingState label="Loading announcements & recruitment advertisements..." />
        ) : error ? (
          <ErrorState message={error} onRetry={() => void loadAnnouncements()} />
        ) : filtered.length === 0 ? (
          <EmptyState
            title="No announcements published"
            description="Official UKPSC, UKSSSC, Police, UBSE, UKMSSB, and Judicial recruitment advertisements and exam notices will appear here."
          />
        ) : (
          <div className="space-y-4">
            {filtered.map((item) => {
              const linkedCourse = item.courseId ? courseMap.get(item.courseId) : undefined;
              const linkedExam = item.examinationId ? examMap.get(item.examinationId) : undefined;

              return (
                <article
                  key={item.id}
                  className="bg-panel border border-edge rounded-xl p-6 shadow-sm space-y-3"
                >
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-accent-text font-medium">
                    {item.isPinned && <Pin className="w-3.5 h-3.5 shrink-0" />}
                    <span className="uppercase">{item.category.replace('_', ' ')}</span>
                    {item.isPinned && <span>· Pinned</span>}
                    {linkedExam && (
                      <span className="text-ink-faint">· {linkedExam.authorityName || linkedExam.code}</span>
                    )}
                    {item.advertisementNumber && (
                      <span className="font-mono text-ink-muted">· {item.advertisementNumber}</span>
                    )}
                    {item.vacancyCount && (
                      <span className="text-emerald-400 font-semibold">
                        · Vacancies: {item.vacancyCount}
                      </span>
                    )}
                  </div>

                  <h2 className="text-lg font-semibold text-ink">{item.title}</h2>

                  <p className="text-sm text-ink-muted whitespace-pre-wrap leading-relaxed">
                    {item.body}
                  </p>

                  {(item.notificationDate ||
                    item.applicationStartDate ||
                    item.applicationEndDate ||
                    item.examDate) && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-faint tabular-nums pt-1">
                      {item.notificationDate && <span>Notified: {item.notificationDate}</span>}
                      {item.applicationStartDate && (
                        <span>Apply From: {item.applicationStartDate}</span>
                      )}
                      {item.applicationEndDate && (
                        <span className="text-amber-300">Last Date: {item.applicationEndDate}</span>
                      )}
                      {item.examDate && <span>Exam Date: {item.examDate}</span>}
                    </div>
                  )}

                  {(linkedCourse || item.sourceUrl) && (
                    <div className="pt-2 border-t border-edge flex flex-wrap items-center gap-4 text-xs">
                      {linkedCourse && (
                        <Link
                          to={`/student/courses/${encodeURIComponent(linkedCourse.id)}`}
                          className="font-semibold text-amber-400 hover:underline"
                        >
                          Open Course: {linkedCourse.title} →
                        </Link>
                      )}
                      {item.sourceUrl && (
                        <a
                          href={item.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-ink hover:text-amber-400 hover:underline"
                        >
                          <span>Official Notification / Portal</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}

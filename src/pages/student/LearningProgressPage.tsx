import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppShell } from '../../components/ui/AppShell';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/StateBlocks';
import { STUDENT_NAV_ITEMS } from '../../config/navigation';
import { useAuth } from '../../context/AuthContext';
import { isSubjectInCourse, isTopicInCourse } from '../../lib/syllabusHierarchy';
import {
  fetchPublishedCollection,
  fetchStudentOwned,
  subscribePublishedCollection,
} from '../../services/firestoreService';
import { Course, Enrollment, LearningProgress, Subject, Topic } from '../../types/academic';

export function LearningProgressPage() {
  const { firebaseUser } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<LearningProgress[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);

  const loadProgress = async () => {
    if (!firebaseUser) return;
    setLoading(true);
    setError(null);
    try {
      const [prog, enr, crs, tpcs, subjs] = await Promise.all([
        fetchStudentOwned<LearningProgress>('learningProgress', firebaseUser.uid),
        fetchStudentOwned<Enrollment>('enrollments', firebaseUser.uid),
        fetchPublishedCollection<Course>('courses'),
        fetchPublishedCollection<Topic>('topics'),
        fetchPublishedCollection<Subject>('subjects'),
      ]);
      setProgress(prog);
      setEnrollments(enr);
      setCourses(crs);
      setTopics(tpcs);
      setSubjects(subjs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load learning progress.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadProgress();
    if (!firebaseUser) return undefined;
    const unsubCourses = subscribePublishedCollection<Course>('courses', setCourses);
    const unsubTopics = subscribePublishedCollection<Topic>('topics', setTopics);
    const unsubSubjects = subscribePublishedCollection<Subject>('subjects', setSubjects);
    return () => {
      unsubCourses();
      unsubTopics();
      unsubSubjects();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firebaseUser?.uid]);

  const completedTopicIds = useMemo(
    () =>
      new Set(
        progress
          .filter((p) => p.completionStatus === 'completed')
          .map((p) => p.topicId)
      ),
    [progress]
  );

  const courseBreakdown = useMemo(() => {
    const enrolledIds = new Set(
      enrollments.filter((e) => e.status === 'active').map((e) => e.courseId)
    );
    return courses
      .filter((c) => enrolledIds.has(c.id))
      .map((course) => {
        const courseSubjects = subjects.filter((s) => isSubjectInCourse(s, course.id));
        const courseSubjectIds = new Set(courseSubjects.map((s) => s.id));
        const courseTopics = topics.filter((t) => isTopicInCourse(t, course.id, courseSubjectIds));
        const done = courseTopics.filter((t) => completedTopicIds.has(t.id)).length;
        const pct = courseTopics.length > 0 ? Math.round((done / courseTopics.length) * 100) : 0;
        return {
          course,
          total: courseTopics.length,
          done,
          pct,
        };
      });
  }, [enrollments, courses, subjects, topics, completedTopicIds]);

  const completedCount = progress.filter((p) => p.completionStatus === 'completed').length;
  const inProgressCount = progress.filter((p) => p.completionStatus === 'in_progress').length;

  return (
    <AppShell
      workspaceTitle="Student LMS"
      navItems={STUDENT_NAV_ITEMS}
      pageTitle="Learning Progress"
      breadcrumb="UK Prep / Student / Progress"
    >
      {loading ? (
        <LoadingState label="Calculating syllabus completion..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadProgress()} />
      ) : progress.length === 0 && courseBreakdown.length === 0 ? (
        <EmptyState
          title="No progress recorded yet"
          description="Open the Syllabus Navigator or Study Materials and update topic statuses as you study to track your preparation milestones."
        />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-panel border border-edge rounded-xl p-5 shadow-sm">
              <div className="text-xs text-ink-muted">Completed Topics</div>
              <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                {completedCount}
              </div>
            </div>
            <div className="bg-panel border border-edge rounded-xl p-5 shadow-sm">
              <div className="text-xs text-ink-muted">In Progress</div>
              <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-accent-text">
                {inProgressCount}
              </div>
            </div>
            <div className="bg-panel border border-edge rounded-xl p-5 shadow-sm">
              <div className="text-xs text-ink-muted">Published Topics Total</div>
              <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-ink">
                {topics.length}
              </div>
            </div>
          </div>

          {courseBreakdown.length > 0 && (
            <div className="bg-panel border border-edge rounded-xl p-5 space-y-4">
              <h2 className="text-sm font-semibold text-ink">Enrolled Course Completion</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {courseBreakdown.map(({ course, total, done, pct }) => (
                  <Link
                    key={course.id}
                    to={`/student/courses/${encodeURIComponent(course.id)}`}
                    className="rounded-lg border border-edge bg-surface p-4 space-y-2 hover:border-amber-400/60 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-ink truncate">{course.title}</span>
                      <span className="font-mono text-amber-400 tabular-nums shrink-0">
                        {pct}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-subtle overflow-hidden">
                      <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
                    </div>
                    <div className="text-[11px] text-ink-faint tabular-nums">
                      {done} / {total} topics completed
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {progress.length > 0 && (
            <div className="bg-panel border border-edge rounded-xl overflow-x-auto shadow-sm">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-edge text-xs text-ink-faint">
                    <th className="py-3 px-4 font-medium">Topic</th>
                    <th className="py-3 px-4 font-medium">Subject</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-edge">
                  {progress.map((row) => {
                    const topic = topics.find((t) => t.id === row.topicId);
                    const subject = subjects.find((s) => s.id === row.subjectId);
                    return (
                      <tr key={row.id} className="hover:bg-subtle/60 transition-colors">
                        <td className="py-3 px-4 font-medium text-ink">
                          {topic?.title || row.topicId}
                        </td>
                        <td className="py-3 px-4 text-ink-muted">
                          {subject?.title || row.subjectId}
                        </td>
                        <td className="py-3 px-4 text-xs font-medium capitalize text-ink-muted">
                          {row.completionStatus.replace('_', ' ')}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </AppShell>
  );
}

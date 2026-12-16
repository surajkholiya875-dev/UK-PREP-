import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { SubjectCardsSection } from '../../components/student/SubjectCardsSection';
import { AppShell } from '../../components/ui/AppShell';
import { ErrorState, LoadingState } from '../../components/ui/StateBlocks';
import { STUDENT_NAV_ITEMS } from '../../config/navigation';
import { useAuth } from '../../context/AuthContext';
import {
  buildBatchContentAccessSummary,
  getAccessibleCourseIds,
} from '../../lib/batchAccess';
import { isSubjectAccessibleToCourses } from '../../lib/coursePricing';
import { buildCanonicalSubjectGroups, safeSortOrder } from '../../lib/syllabusHierarchy';
import {
  fetchPublishedCollection,
  fetchStudentBatchAccessData,
  fetchStudentOwned,
  subscribePublishedCollection,
} from '../../services/firestoreService';
import { Batch, BatchEnrollment, Chapter, Enrollment, Subject, Topic, Unit } from '../../types/academic';

export function SyllabusNavigatorPage() {
  const { firebaseUser } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [batchEnrollments, setBatchEnrollments] = useState<BatchEnrollment[]>([]);

  const loadSyllabus = async () => {
    if (!firebaseUser) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [
        publishedSubjects,
        publishedUnits,
        publishedChapters,
        publishedTopics,
        userEnrollments,
        batchData,
      ] = await Promise.all([
        fetchPublishedCollection<Subject>('subjects'),
        fetchPublishedCollection<Unit>('units'),
        fetchPublishedCollection<Chapter>('chapters'),
        fetchPublishedCollection<Topic>('topics'),
        fetchStudentOwned<Enrollment>('enrollments', firebaseUser.uid),
        fetchStudentBatchAccessData(firebaseUser.uid),
      ]);
      setSubjects(
        [...publishedSubjects].sort((a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder))
      );
      setUnits(
        [...publishedUnits].sort((a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder))
      );
      setChapters(
        [...publishedChapters].sort((a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder))
      );
      setTopics(
        [...publishedTopics].sort((a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder))
      );
      setEnrollments(userEnrollments);
      setBatches(batchData.batches);
      setBatchEnrollments(batchData.batchEnrollments);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load syllabus.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSyllabus();
    if (!firebaseUser) return undefined;
    const sortByOrder = <T extends { sortOrder?: number }>(items: T[]) =>
      [...items].sort((a, b) => safeSortOrder(a.sortOrder) - safeSortOrder(b.sortOrder));

    const unsubSubjects = subscribePublishedCollection<Subject>('subjects', (items) => {
      setSubjects(sortByOrder(items));
    });
    const unsubUnits = subscribePublishedCollection<Unit>('units', (items) => {
      setUnits(sortByOrder(items));
    });
    const unsubChapters = subscribePublishedCollection<Chapter>('chapters', (items) => {
      setChapters(sortByOrder(items));
    });
    const unsubTopics = subscribePublishedCollection<Topic>('topics', (items) => {
      setTopics(sortByOrder(items));
    });
    return () => {
      unsubSubjects();
      unsubUnits();
      unsubChapters();
      unsubTopics();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firebaseUser?.uid]);

  const batchAccess = useMemo(
    () =>
      buildBatchContentAccessSummary(batches, batchEnrollments, {
        subjects,
        units,
        chapters,
        topics,
      }),
    [batches, batchEnrollments, subjects, units, chapters, topics]
  );

  const activeCourseIds = useMemo(
    () => getAccessibleCourseIds(enrollments, batchAccess),
    [enrollments, batchAccess]
  );

  const lockedSubjectKeys = useMemo(() => {
    const groups = buildCanonicalSubjectGroups(subjects);
    const locked = new Set<string>();
    for (const group of groups) {
      const unlocked = group.memberSubjects.some(
        (subj) =>
          isSubjectAccessibleToCourses(subj, activeCourseIds) ||
          batchAccess.subjectIds.has(subj.id) ||
          topics.some((t) => t.subjectId === subj.id && batchAccess.topicIds.has(t.id))
      );
      if (!unlocked) {
        locked.add(group.routeKey);
      }
    }
    return locked;
  }, [subjects, activeCourseIds, batchAccess, topics]);

  return (
    <AppShell
      workspaceTitle="Student LMS"
      navItems={STUDENT_NAV_ITEMS}
      pageTitle="Subjects"
      breadcrumb="UK Prep / Student / Subjects"
    >
      {loading ? (
        <LoadingState label="Loading all published syllabus subjects..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadSyllabus()} />
      ) : (
        <SubjectCardsSection
          subjects={subjects}
          units={units}
          chapters={chapters}
          topics={topics}
          heading="Subjects"
          emptyTitle="No published subjects available"
          emptyDescription="Published subjects from all courses will appear here once they are published in Admin."
          lockedSubjectKeys={lockedSubjectKeys}
          onLockedClick={(group) => {
            const targetCourseId = group.primarySubject.courseId;
            if (targetCourseId) {
              navigate(`/student/courses/${encodeURIComponent(targetCourseId)}`);
            } else {
              navigate('/student/courses');
            }
          }}
        />
      )}
    </AppShell>
  );
}

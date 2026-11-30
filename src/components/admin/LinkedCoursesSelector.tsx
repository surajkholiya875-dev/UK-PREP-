import { useMemo, useState } from 'react';
import { Link2, Search } from 'lucide-react';
import type { Course, Examination } from '../../types/academic';
import { BLUEPRINT_LIMITS } from '../../types/academic';

interface LinkedCoursesSelectorProps {
  courses: Course[];
  examinations?: Examination[];
  primaryCourseId?: string;
  selectedIds: string[];
  onChange: (nextIds: string[]) => void;
  label?: string;
  helperText?: string;
}

export function LinkedCoursesSelector({
  courses,
  examinations = [],
  primaryCourseId,
  selectedIds,
  onChange,
  label = 'Also Link to Additional Courses (Shared Access)',
  helperText = 'Share this record with other Uttarakhand courses without duplicating data or modifying the primary UKPCS hierarchy.',
}: LinkedCoursesSelectorProps) {
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState(selectedIds.length > 0);

  const examMap = useMemo(
    () => new Map(examinations.map((e) => [e.id, e])),
    [examinations]
  );

  const candidateCourses = useMemo(
    () =>
      courses
        .filter((c) => c.id !== primaryCourseId && c.status !== 'archived')
        .sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || a.title.localeCompare(b.title)),
    [courses, primaryCourseId]
  );

  const filteredCourses = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return candidateCourses;
    return candidateCourses.filter((c) => {
      const ex = examMap.get(c.examinationId);
      return (
        c.title.toLowerCase().includes(q) ||
        c.slug.toLowerCase().includes(q) ||
        (c.authorityName ?? '').toLowerCase().includes(q) ||
        (ex?.code ?? '').toLowerCase().includes(q)
      );
    });
  }, [candidateCourses, search, examMap]);

  if (candidateCourses.length === 0) return null;

  const selectedSet = new Set(selectedIds);

  const toggleCourse = (courseId: string) => {
    if (selectedSet.has(courseId)) {
      onChange(selectedIds.filter((id) => id !== courseId));
    } else if (selectedIds.length < BLUEPRINT_LIMITS.MAX_LINKED_COURSES) {
      onChange([...selectedIds, courseId]);
    }
  };

  const selectByCategory = (category: 'ukpsc' | 'uksssc') => {
    const matching = candidateCourses
      .filter((c) => {
        if (c.catalogueCategory) return c.catalogueCategory === category;
        const ex = examMap.get(c.examinationId);
        return (ex?.category || '').toLowerCase() === category;
      })
      .map((c) => c.id);
    const merged = Array.from(new Set([...selectedIds, ...matching])).slice(
      0,
      BLUEPRINT_LIMITS.MAX_LINKED_COURSES
    );
    onChange(merged);
  };

  return (
    <div className="rounded-lg border border-edge bg-subtle p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-ink">
          <Link2 className="w-3.5 h-3.5 text-accent-text shrink-0" />
          <span>{label}</span>
          <span className="font-mono text-[11px] text-accent-text tabular-nums">
            ({selectedIds.length})
          </span>
        </div>
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="text-[11px] font-semibold text-accent-text hover:underline whitespace-nowrap"
        >
          {expanded ? 'Hide courses' : selectedIds.length > 0 ? 'Manage links' : 'Link courses'}
        </button>
      </div>

      <p className="text-[11px] text-ink-muted">{helperText}</p>

      {expanded && (
        <div className="space-y-2 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="relative flex-1 min-w-[160px]">
              <Search className="w-3 h-3 text-ink-faint absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter courses..."
                className="w-full pl-7 pr-2.5 py-1 text-xs rounded border border-edge-strong bg-field text-ink focus:outline-none focus:ring-1 focus:ring-accent"
              />
            </div>
            <button
              type="button"
              onClick={() => selectByCategory('uksssc')}
              className="px-2 py-1 text-[11px] font-medium rounded border border-edge-strong bg-panel text-ink hover:border-accent whitespace-nowrap"
            >
              + UKSSSC
            </button>
            <button
              type="button"
              onClick={() => selectByCategory('ukpsc')}
              className="px-2 py-1 text-[11px] font-medium rounded border border-edge-strong bg-panel text-ink hover:border-accent whitespace-nowrap"
            >
              + UKPSC
            </button>
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => onChange([])}
                className="px-2 py-1 text-[11px] font-medium rounded border border-edge-strong bg-panel text-ink-muted hover:text-ink whitespace-nowrap"
              >
                Clear
              </button>
            )}
          </div>

          <div className="max-h-40 overflow-y-auto divide-y divide-edge rounded border border-edge bg-panel">
            {filteredCourses.length === 0 ? (
              <div className="px-3 py-2 text-[11px] text-ink-faint">
                No matching courses found.
              </div>
            ) : (
              filteredCourses.map((course) => {
                const checked = selectedSet.has(course.id);
                const exam = examMap.get(course.examinationId);
                return (
                  <label
                    key={course.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs cursor-pointer hover:bg-subtle/60"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCourse(course.id)}
                        className="accent-accent shrink-0"
                      />
                      <span className="truncate text-ink">{course.title}</span>
                    </span>
                    <span className="text-[10px] font-mono text-ink-faint shrink-0">
                      {course.authorityName || exam?.code || course.catalogueCategory || ''}
                    </span>
                  </label>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

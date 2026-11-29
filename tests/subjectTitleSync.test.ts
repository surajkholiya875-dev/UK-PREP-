import assert from 'node:assert/strict';
import type { Timestamp } from 'firebase/firestore';
import {
  buildCanonicalSubjectGroups,
  buildSubjectConsolidationPlan,
  findSubjectGroupByParam,
  formatSubjectDisplayTitle,
  resolveOrderedTopicsForSubjectIds,
} from '../src/lib/syllabusHierarchy';
import type { Chapter, Subject, Topic, Unit } from '../src/types/academic';

const mockTimestamp = null as unknown as Timestamp;

function withMeta<T extends object>(record: T): T & { createdAt: Timestamp; updatedAt: Timestamp } {
  return {
    ...record,
    createdAt: mockTimestamp,
    updatedAt: mockTimestamp,
  };
}

function makePolityTopics(count: number, courseId: string): Topic[] {
  return Array.from({ length: count }, (_, index) =>
    withMeta({
      id: `polity-topic-${index + 1}`,
      courseId,
      subjectId: 'uk-polity',
      unitId: 'unit-polity-1',
      chapterId: 'chapter-polity-1',
      title: `Polity Topic ${index + 1}`,
      sortOrder: index + 1,
      isPublished: true,
      createdBy: 'admin-1',
    })
  );
}

function runTests() {
  let passed = 0;
  const courseId = 'course-ukpcs-main';
  const units: Unit[] = [
    withMeta({
      id: 'unit-polity-1',
      courseId,
      subjectId: 'uk-polity',
      title: 'Constitutional Framework',
      sortOrder: 1,
      isPublished: true,
      createdBy: 'admin-1',
    }),
  ];
  const chapters: Chapter[] = [
    withMeta({
      id: 'chapter-polity-1',
      courseId,
      subjectId: 'uk-polity',
      unitId: 'unit-polity-1',
      title: 'Indian Constitution & Governance',
      sortOrder: 1,
      isPublished: true,
      createdBy: 'admin-1',
    }),
  ];
  const topics = makePolityTopics(28, courseId);

  // 1. Initial DB title 'Indian Polity' resolves cleanly with stable routeKey 'uk-polity' and 28 topics
  {
    const subjects: Subject[] = [
      withMeta({
        id: 'uk-polity',
        courseId,
        examinationId: 'exam-ukpsc',
        title: 'Indian Polity',
        description: 'Constitutional framework and governance.',
        scope: 'general' as const,
        sortOrder: 5,
        isPublished: true,
        createdBy: 'admin-1',
      }),
    ];

    const groups = buildCanonicalSubjectGroups(subjects);
    assert.equal(groups.length, 1);
    assert.equal(groups[0].title, 'Indian Polity');
    assert.equal(groups[0].routeKey, 'uk-polity');
    assert.equal(groups[0].primarySubject.id, 'uk-polity');

    const resolved = resolveOrderedTopicsForSubjectIds({
      subjectIds: new Set(groups[0].memberSubjects.map((s) => s.id)),
      allUnits: units,
      allChapters: chapters,
      allTopics: topics,
    });
    assert.equal(resolved.length, 28);
    passed += 1;
  }

  // 2. Updating DB title from 'Indian Polity' -> 'Polity' reflects immediately without hardcoded override
  {
    const subjects: Subject[] = [
      withMeta({
        id: 'uk-polity',
        courseId,
        examinationId: 'exam-ukpsc',
        title: 'Polity',
        description: 'Updated description for Polity.',
        scope: 'general' as const,
        sortOrder: 5,
        isPublished: true,
        createdBy: 'admin-1',
      }),
    ];

    const groups = buildCanonicalSubjectGroups(subjects);
    assert.equal(groups.length, 1);
    assert.equal(groups[0].title, 'Polity');
    assert.equal(groups[0].primarySubject.description, 'Updated description for Polity.');
    assert.equal(groups[0].routeKey, 'uk-polity');

    const byId = findSubjectGroupByParam(subjects, 'uk-polity', courseId);
    assert.ok(byId);
    assert.equal(byId.title, 'Polity');

    const byLegacySlug = findSubjectGroupByParam(subjects, 'polity', courseId);
    assert.ok(byLegacySlug);
    assert.equal(byLegacySlug.title, 'Polity');
    assert.equal(byLegacySlug.routeKey, 'uk-polity');

    const resolved = resolveOrderedTopicsForSubjectIds({
      subjectIds: new Set(byId.memberSubjects.map((s) => s.id)),
      allUnits: units,
      allChapters: chapters,
      allTopics: topics,
    });
    assert.equal(resolved.length, 28);

    const consolidationPlan = buildSubjectConsolidationPlan({
      subjects,
      units,
      chapters,
      topics,
      studyMaterials: [],
      questions: [],
      tests: [],
    });
    assert.equal(
      consolidationPlan.length,
      0,
      'Must not suggest renaming saved standalone "Polity" back to "Indian Polity"'
    );
    passed += 1;
  }

  // 3. Subsequent admin renames ('Polity & Governance', 'Constitution of India') also reflect verbatim
  {
    for (const nextTitle of ['Polity & Governance', 'Constitution of India']) {
      const subjects: Subject[] = [
        withMeta({
          id: 'uk-polity',
          courseId,
          examinationId: 'exam-ukpsc',
          title: nextTitle,
          description: `Description for ${nextTitle}`,
          scope: 'general' as const,
          sortOrder: 5,
          isPublished: true,
          createdBy: 'admin-1',
        }),
      ];

      const groups = buildCanonicalSubjectGroups(subjects);
      assert.equal(groups.length, 1);
      assert.equal(groups[0].title, nextTitle);
      assert.equal(groups[0].routeKey, 'uk-polity');

      const matched = findSubjectGroupByParam(subjects, 'uk-polity', courseId);
      assert.ok(matched);
      assert.equal(matched.title, nextTitle);
      assert.equal(matched.primarySubject.description, `Description for ${nextTitle}`);
      assert.equal(
        resolveOrderedTopicsForSubjectIds({
          subjectIds: new Set(matched.memberSubjects.map((s) => s.id)),
          allUnits: units,
          allChapters: chapters,
          allTopics: topics,
        }).length,
        28
      );
    }
    passed += 1;
  }

  // 4. Multi-member group preserves saved top-level title over sub-branch title and respects courseId scoping
  {
    const subjects: Subject[] = [
      withMeta({
        id: 'uk-polity-uttarakhand',
        courseId,
        examinationId: 'exam-ukpsc',
        title: 'Uttarakhand Polity',
        scope: 'uttarakhand' as const,
        sortOrder: 10,
        isPublished: true,
        createdBy: 'admin-1',
      }),
      withMeta({
        id: 'uk-polity',
        courseId,
        examinationId: 'exam-ukpsc',
        title: 'Polity',
        scope: 'general' as const,
        sortOrder: 5,
        isPublished: true,
        createdBy: 'admin-1',
      }),
      withMeta({
        id: 'other-polity',
        courseId: 'other-course',
        examinationId: 'exam-other',
        title: 'Indian Polity',
        scope: 'general' as const,
        sortOrder: 5,
        isPublished: true,
        createdBy: 'admin-1',
      }),
    ];

    const groups = buildCanonicalSubjectGroups(subjects.filter((s) => s.courseId === courseId));
    assert.equal(groups.length, 1);
    assert.equal(groups[0].title, 'Polity');
    assert.equal(groups[0].primarySubject.id, 'uk-polity');

    const scopedMatch = findSubjectGroupByParam(subjects, 'other-polity', 'other-course');
    assert.ok(scopedMatch);
    assert.ok(scopedMatch.memberSubjects.some((m) => m.id === 'other-polity'));

    assert.equal(formatSubjectDisplayTitle('polity and governance'), 'Polity and Governance');
    assert.equal(formatSubjectDisplayTitle('Polity'), 'Polity');
    assert.equal(formatSubjectDisplayTitle('UKPSC Polity (GS-II)'), 'UKPSC Polity (GS-II)');
    passed += 1;
  }

  console.log(`All ${passed} subject title sync checks passed.`);
}

runTests();

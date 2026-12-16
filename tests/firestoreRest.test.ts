import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  decodeFirestoreDocument,
  decodeFirestoreValue,
  encodeFirestoreFields,
  encodeFirestoreValue,
  FirestoreRestError,
} from '../server/firestoreRest';

function runTests() {
  let passed = 0;

  // 1. Primitive encoding & decoding
  assert.deepEqual(encodeFirestoreValue('hello'), { stringValue: 'hello' });
  assert.deepEqual(encodeFirestoreValue(true), { booleanValue: true });
  assert.deepEqual(encodeFirestoreValue(42), { integerValue: '42' });
  assert.deepEqual(encodeFirestoreValue(3.5), { doubleValue: 3.5 });
  assert.deepEqual(encodeFirestoreValue(null), { nullValue: null });
  assert.deepEqual(encodeFirestoreValue([]), { arrayValue: {} });
  assert.deepEqual(encodeFirestoreValue(['a', 'b']), {
    arrayValue: { values: [{ stringValue: 'a' }, { stringValue: 'b' }] },
  });
  passed += 1;

  // 2. Document roundtrip encoding & decoding
  const input = {
    id: 'uid1_batch1',
    userId: 'uid1',
    batchId: 'batch1',
    examinationId: 'exam-ukpsc',
    courseId: 'ukpcs',
    status: 'active',
    accessSource: 'student_enroll',
    assignedSubjectIds: ['uk-polity', 'uk-history'],
    assignedQuestionIds: [],
    isPublished: true,
    sortOrder: 3,
    score: 98.5,
  };
  const encoded = encodeFirestoreFields(input);
  const decoded = decodeFirestoreDocument<typeof input>({
    name: 'projects/silent-primacy-9q7xb/databases/db1/documents/batchEnrollments/uid1_batch1',
    fields: encoded,
  });
  assert.deepEqual(decoded, input);
  passed += 1;

  // 3. Timestamp & nested map decoding
  assert.equal(
    decodeFirestoreValue({ timestampValue: '2026-12-16T00:00:00Z' }),
    '2026-12-16T00:00:00Z'
  );
  assert.deepEqual(
    decodeFirestoreValue({
      mapValue: {
        fields: {
          nested: { stringValue: 'ok' },
          count: { integerValue: '7' },
        },
      },
    }),
    { nested: 'ok', count: 7 }
  );
  passed += 1;

  // 4. Error classification
  const permErr = new FirestoreRestError('Denied', 403, 'permission-denied');
  assert.equal(permErr.status, 403);
  assert.equal(permErr.code, 'permission-denied');
  passed += 1;

  // 5. Security rules invariants for batchEnrollments & batches
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  const batchEnrollSection = rulesText.slice(rulesText.indexOf('match /batchEnrollments/{enrollmentId}'));
  assert.ok(batchEnrollSection.includes("incoming().status == 'active'"));
  assert.ok(batchEnrollSection.includes("incoming().accessSource == 'student_enroll'"));
  assert.ok(batchEnrollSection.includes("data.status == 'published'"));
  assert.ok(batchEnrollSection.includes('allow update: if isValidId(enrollmentId)\n        && isAdmin()'));
  assert.ok(batchEnrollSection.includes('allow delete: if isValidId(enrollmentId) && isAdmin()'));
  passed += 1;

  console.log(`firestoreRest.test.ts: ${passed}/${passed} assertions passed.`);
}

runTests();

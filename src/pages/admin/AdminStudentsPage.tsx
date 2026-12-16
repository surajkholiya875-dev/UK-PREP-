import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CreditCard, Layers, RotateCcw, Search, ShieldBan, UserPlus } from 'lucide-react';
import { AppShell } from '../../components/ui/AppShell';
import { EmptyState, ErrorState, LoadingState, SuccessBanner } from '../../components/ui/StateBlocks';
import { ADMIN_NAV_ITEMS } from '../../config/navigation';
import { useAuth } from '../../context/AuthContext';
import { getBatchStatusDisplay } from '../../lib/batchAccess';
import {
  formatInr,
  getEnrollmentStatusDisplay,
  getPaymentOrderStatusLabel,
  resolveEffectiveCoursePricing,
} from '../../lib/coursePricing';
import {
  adminManualEnrollStudent,
  adminRestoreStudentEnrollment,
  adminRevokeStudentEnrollment,
  fetchAdminEnrollmentsSummary,
  fetchAllAdminCollection,
  fetchUserPrivateInfo,
  grantBatchAccessByAdmin,
  restoreBatchAccessByAdmin,
  revokeBatchAccessByAdmin,
  updateStudentStatusByAdmin,
} from '../../services/firestoreService';
import {
  Batch,
  BatchEnrollment,
  Course,
  Enrollment,
  Examination,
  PaymentOrder,
  UserPrivateInfo,
  UserProfile,
} from '../../types/academic';

type StudentAdminTab = 'students' | 'batch-enrollments' | 'enrollments' | 'payments';

function formatEnrollmentDate(value: unknown): string {
  if (!value) return '—';
  if (typeof value === 'string') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? '—' : parsed.toLocaleDateString('en-IN');
  }
  if (typeof value === 'object' && value !== null) {
    const record = value as { toDate?: () => Date; seconds?: number };
    if (typeof record.toDate === 'function') {
      return record.toDate().toLocaleDateString('en-IN');
    }
    if (typeof record.seconds === 'number') {
      return new Date(record.seconds * 1000).toLocaleDateString('en-IN');
    }
  }
  return '—';
}

function toneClass(tone: 'emerald' | 'amber' | 'red' | 'slate'): string {
  switch (tone) {
    case 'emerald':
      return 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300';
    case 'amber':
      return 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300';
    case 'red':
      return 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300';
    default:
      return 'bg-subtle border-edge text-ink-muted';
  }
}

export function AdminStudentsPage() {
  const { firebaseUser } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTabParam = searchParams.get('tab');
  const initialTab: StudentAdminTab =
    initialTabParam === 'batch-enrollments' ||
    initialTabParam === 'enrollments' ||
    initialTabParam === 'payments'
      ? initialTabParam
      : 'students';

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<StudentAdminTab>(initialTab);

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [exams, setExams] = useState<Examination[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [batchEnrollments, setBatchEnrollments] = useState<BatchEnrollment[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [paymentOrders, setPaymentOrders] = useState<PaymentOrder[]>([]);
  const [privateMap, setPrivateMap] = useState<Record<string, UserPrivateInfo | null>>({});
  const [searchTerm, setSearchTerm] = useState('');
  const [batchFilterId, setBatchFilterId] = useState<string>(searchParams.get('batchId') || 'ALL');
  const [batchStatusFilter, setBatchStatusFilter] = useState<'ALL' | 'active' | 'revoked'>('ALL');

  // Manual batch grant state (zero pricing fields)
  const [grantBatchUserId, setGrantBatchUserId] = useState('');
  const [grantBatchId, setGrantBatchId] = useState(searchParams.get('batchId') || '');
  const [grantBatchNotes, setGrantBatchNotes] = useState('');
  const [grantingBatch, setGrantingBatch] = useState(false);
  const [mutatingBatchEnrollmentId, setMutatingBatchEnrollmentId] = useState<string | null>(null);

  // Manual course enrollment state (existing)
  const [manualUserId, setManualUserId] = useState('');
  const [manualCourseId, setManualCourseId] = useState('');
  const [manualPaymentStatus, setManualPaymentStatus] = useState<'manual_admin' | 'paid' | 'free'>(
    'manual_admin'
  );
  const [manualAmountInr, setManualAmountInr] = useState<string>('0');
  const [manualNotes, setManualNotes] = useState('');
  const [submittingManual, setSubmittingManual] = useState(false);
  const [mutatingEnrollmentId, setMutatingEnrollmentId] = useState<string | null>(null);

  const loadStudents = async () => {
    setLoading(true);
    setError(null);
    try {
      const [userList, examList, courseList, batchList, batchEnrList] = await Promise.all([
        fetchAllAdminCollection<UserProfile>('users'),
        fetchAllAdminCollection<Examination>('examinations'),
        fetchAllAdminCollection<Course>('courses'),
        fetchAllAdminCollection<Batch>('batches'),
        fetchAllAdminCollection<BatchEnrollment>('batchEnrollments'),
      ]);

      const enrollSummary = await fetchAdminEnrollmentsSummary().catch(async () => {
        const [fallbackEnrs, fallbackOrders] = await Promise.all([
          fetchAllAdminCollection<Enrollment>('enrollments').catch(() => []),
          fetchAllAdminCollection<PaymentOrder>('paymentOrders').catch(() => []),
        ]);
        return {
          enrollments: fallbackEnrs,
          paymentOrders: fallbackOrders,
          enrollmentCountsByCourse: {} as Record<string, number>,
        };
      });

      const sortedCourses = [...courseList].sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999));
      const sortedBatches = [...batchList].sort((a, b) => b.sessionYear.localeCompare(a.sessionYear) || a.name.localeCompare(b.name));

      setUsers(userList);
      setExams(examList);
      setCourses(sortedCourses);
      setBatches(sortedBatches);
      setBatchEnrollments(batchEnrList);
      setEnrollments(enrollSummary.enrollments);
      setPaymentOrders(enrollSummary.paymentOrders);

      const firstStudent = userList.find((u) => u.role !== 'admin') || userList[0];
      if (!manualUserId && firstStudent) setManualUserId(firstStudent.uid);
      if (!manualCourseId && sortedCourses[0]) setManualCourseId(sortedCourses[0].id);
      if (!grantBatchUserId && firstStudent) setGrantBatchUserId(firstStudent.uid);
      if (!grantBatchId && sortedBatches[0]) setGrantBatchId(sortedBatches[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load students and enrollments.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStudents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const userMap = useMemo(() => new Map(users.map((u) => [u.uid, u])), [users]);
  const examMap = useMemo(() => new Map(exams.map((e) => [e.id, e])), [exams]);
  const courseMap = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);
  const batchMap = useMemo(() => new Map(batches.map((b) => [b.id, b])), [batches]);

  const enrollmentsByUser = useMemo(() => {
    const map = new Map<string, Enrollment[]>();
    for (const enrollment of enrollments) {
      const list = map.get(enrollment.userId) ?? [];
      list.push(enrollment);
      map.set(enrollment.userId, list);
    }
    return map;
  }, [enrollments]);

  const batchEnrollmentsByUser = useMemo(() => {
    const map = new Map<string, BatchEnrollment[]>();
    for (const enrollment of batchEnrollments) {
      const list = map.get(enrollment.userId) ?? [];
      list.push(enrollment);
      map.set(enrollment.userId, list);
    }
    return map;
  }, [batchEnrollments]);

  const handleLoadPrivate = async (uid: string) => {
    try {
      const info = await fetchUserPrivateInfo(uid);
      setPrivateMap((prev) => ({ ...prev, [uid]: info }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load private student contact info.');
    }
  };

  const handleToggleStatus = async (user: UserProfile) => {
    const currentStatus = user.accountStatus || user.status || 'active';
    const next = currentStatus === 'active' ? 'disabled' : 'active';
    const name = user.fullName || user.displayName;
    setNotice(null);
    setError(null);
    try {
      await updateStudentStatusByAdmin(user.uid, next);
      setUsers((prev) =>
        prev.map((u) => (u.uid === user.uid ? { ...u, accountStatus: next, status: next } : u))
      );
      setNotice(`Updated account status for "${name}" to ${next}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update student status.');
    }
  };

  const handleManualEnroll = async (e: FormEvent) => {
    e.preventDefault();
    if (!manualUserId || !manualCourseId || submittingManual) return;
    setSubmittingManual(true);
    setError(null);
    setNotice(null);
    try {
      const amount = manualPaymentStatus === 'free' ? 0 : Math.max(0, Number(manualAmountInr) || 0);
      await adminManualEnrollStudent({
        userId: manualUserId,
        courseId: manualCourseId,
        paymentStatus: manualPaymentStatus,
        amountPaidInr: amount,
        notes: manualNotes.trim() || undefined,
      });
      const studentName = userMap.get(manualUserId)?.fullName || userMap.get(manualUserId)?.displayName || manualUserId;
      const courseName = courseMap.get(manualCourseId)?.title || manualCourseId;
      setManualNotes('');
      await loadStudents();
      setNotice(`Granted batch access for "${studentName}" in "${courseName}" (${manualPaymentStatus}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to enroll student.');
    } finally {
      setSubmittingManual(false);
    }
  };

  const handleRevokeEnrollment = async (enrollment: Enrollment) => {
    if (mutatingEnrollmentId) return;
    setMutatingEnrollmentId(enrollment.id);
    setError(null);
    setNotice(null);
    try {
      await adminRevokeStudentEnrollment({
        enrollmentId: enrollment.id,
        notes: 'Access revoked by admin.',
      });
      await loadStudents();
      const studentName = userMap.get(enrollment.userId)?.fullName || enrollment.userId;
      const courseName = courseMap.get(enrollment.courseId)?.title || enrollment.courseId;
      setNotice(`Revoked "${studentName}" access to "${courseName}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke enrollment.');
    } finally {
      setMutatingEnrollmentId(null);
    }
  };

  const handleRestoreEnrollment = async (enrollment: Enrollment) => {
    if (mutatingEnrollmentId) return;
    setMutatingEnrollmentId(enrollment.id);
    setError(null);
    setNotice(null);
    try {
      await adminRestoreStudentEnrollment(enrollment.id);
      await loadStudents();
      const studentName = userMap.get(enrollment.userId)?.fullName || enrollment.userId;
      const courseName = courseMap.get(enrollment.courseId)?.title || enrollment.courseId;
      setNotice(`Restored "${studentName}" access to "${courseName}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to restore enrollment.');
    } finally {
      setMutatingEnrollmentId(null);
    }
  };

  const handleGrantBatchAccess = async (e: FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !grantBatchUserId || !grantBatchId || grantingBatch) return;
    const targetBatch = batchMap.get(grantBatchId);
    if (!targetBatch) return;
    setGrantingBatch(true);
    setError(null);
    setNotice(null);
    try {
      await grantBatchAccessByAdmin({
        userId: grantBatchUserId,
        batch: targetBatch,
        adminUid: firebaseUser.uid,
        notes: grantBatchNotes.trim(),
      });
      const studentName =
        userMap.get(grantBatchUserId)?.fullName ||
        userMap.get(grantBatchUserId)?.displayName ||
        grantBatchUserId;
      setGrantBatchNotes('');
      await loadStudents();
      setNotice(`Granted access to "${studentName}" for batch "${targetBatch.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to grant batch access.');
    } finally {
      setGrantingBatch(false);
    }
  };

  const handleRevokeBatchAccess = async (enrollment: BatchEnrollment) => {
    if (!firebaseUser || mutatingBatchEnrollmentId) return;
    setMutatingBatchEnrollmentId(enrollment.id);
    setError(null);
    setNotice(null);
    try {
      await revokeBatchAccessByAdmin({
        enrollmentId: enrollment.id,
        adminUid: firebaseUser.uid,
        notes: 'Batch access revoked by admin.',
      });
      await loadStudents();
      const studentName = userMap.get(enrollment.userId)?.fullName || enrollment.userId;
      const batchName = batchMap.get(enrollment.batchId)?.name || enrollment.batchId;
      setNotice(`Revoked "${studentName}" access to batch "${batchName}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke batch access.');
    } finally {
      setMutatingBatchEnrollmentId(null);
    }
  };

  const handleRestoreBatchAccess = async (enrollment: BatchEnrollment) => {
    if (!firebaseUser || mutatingBatchEnrollmentId) return;
    setMutatingBatchEnrollmentId(enrollment.id);
    setError(null);
    setNotice(null);
    try {
      await restoreBatchAccessByAdmin({
        enrollmentId: enrollment.id,
        adminUid: firebaseUser.uid,
        notes: 'Batch access restored by admin.',
      });
      await loadStudents();
      const studentName = userMap.get(enrollment.userId)?.fullName || enrollment.userId;
      const batchName = batchMap.get(enrollment.batchId)?.name || enrollment.batchId;
      setNotice(`Restored "${studentName}" access to batch "${batchName}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to restore batch access.');
    } finally {
      setMutatingBatchEnrollmentId(null);
    }
  };

  const filteredUsers = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    if (!q) return users;
    return users.filter(
      (u) =>
        (u.fullName || u.displayName).toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.primaryTargetExam || u.targetExam || '').toLowerCase().includes(q)
    );
  }, [users, searchTerm]);

  const filteredBatchEnrollments = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    return batchEnrollments.filter((enr) => {
      if (batchFilterId !== 'ALL' && enr.batchId !== batchFilterId) return false;
      if (batchStatusFilter !== 'ALL' && enr.status !== batchStatusFilter) return false;
      if (!q) return true;
      const student = userMap.get(enr.userId);
      const batch = batchMap.get(enr.batchId);
      const course = courseMap.get(enr.courseId);
      return (
        enr.userId.toLowerCase().includes(q) ||
        enr.batchId.toLowerCase().includes(q) ||
        (student?.fullName || student?.displayName || '').toLowerCase().includes(q) ||
        (student?.email || '').toLowerCase().includes(q) ||
        (batch?.name || '').toLowerCase().includes(q) ||
        (course?.title || '').toLowerCase().includes(q) ||
        enr.status.toLowerCase().includes(q)
      );
    });
  }, [batchEnrollments, batchFilterId, batchStatusFilter, searchTerm, userMap, batchMap, courseMap]);

  const filteredEnrollments = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    if (!q) return enrollments;
    return enrollments.filter((enr) => {
      const student = userMap.get(enr.userId);
      const course = courseMap.get(enr.courseId);
      return (
        enr.userId.toLowerCase().includes(q) ||
        enr.courseId.toLowerCase().includes(q) ||
        (student?.fullName || student?.displayName || '').toLowerCase().includes(q) ||
        (course?.title || '').toLowerCase().includes(q) ||
        (enr.paymentStatus || '').toLowerCase().includes(q)
      );
    });
  }, [enrollments, searchTerm, userMap, courseMap]);

  const filteredOrders = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    if (!q) return paymentOrders;
    return paymentOrders.filter((ord) => {
      return (
        ord.id.toLowerCase().includes(q) ||
        (ord.userName || '').toLowerCase().includes(q) ||
        (ord.userEmail || '').toLowerCase().includes(q) ||
        (ord.courseTitle || '').toLowerCase().includes(q) ||
        (ord.payerReference || '').toLowerCase().includes(q) ||
        ord.status.toLowerCase().includes(q)
      );
    });
  }, [paymentOrders, searchTerm]);

  const studentAccounts = useMemo(() => users.filter((u) => u.role !== 'admin'), [users]);

  const selectTab = (tab: StudentAdminTab) => {
    setActiveTab(tab);
    const next = new URLSearchParams(searchParams);
    next.set('tab', tab);
    setSearchParams(next, { replace: true });
  };

  return (
    <AppShell
      workspaceTitle="Admin Workspace"
      navItems={ADMIN_NAV_ITEMS}
      pageTitle="Students, Batches & Enrollments"
      breadcrumb="UK Prep / Admin / Students"
      isAdminWorkspace
    >
      <div className="space-y-6">
        <div className="bg-panel border border-edge rounded-xl p-4 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'students', label: `Students (${users.length})` },
                { id: 'batch-enrollments', label: `Batch Enrollments (${batchEnrollments.length})` },
                { id: 'enrollments', label: `Course Enrollments (${enrollments.length})` },
                { id: 'payments', label: `Payment Orders (${paymentOrders.length})` },
              ] as Array<{ id: StudentAdminTab; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => selectTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                  activeTab === tab.id
                    ? 'bg-accent text-accent-ink border-accent'
                    : 'bg-subtle text-ink-muted border-edge hover:text-ink'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div className="relative w-full lg:w-80 shrink-0">
            <Search className="w-4 h-4 text-ink-faint absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search student, batch, course, or status..."
              className="w-full pl-9 pr-3.5 py-2 text-sm rounded-lg border border-edge-strong bg-field text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
            />
          </div>
        </div>

        {/* Manual Cohort Batch Grant Form (shown on Batch Enrollments & Students tabs) */}
        {(activeTab === 'batch-enrollments' || activeTab === 'students') && (
          <form
            onSubmit={handleGrantBatchAccess}
            className="bg-panel border border-edge rounded-xl p-5 shadow-sm space-y-4"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-ink">
              <Layers className="w-4 h-4 text-accent-text" />
              <span>Manual Cohort Batch Access Grant</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <div>
                <label htmlFor="batch-grant-student" className="block text-xs font-medium text-ink-muted mb-1">
                  Student Account
                </label>
                <select
                  id="batch-grant-student"
                  required
                  value={grantBatchUserId}
                  onChange={(e) => setGrantBatchUserId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                >
                  {studentAccounts.map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.fullName || u.displayName} ({u.email || u.uid})
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-2">
                <label htmlFor="batch-grant-target" className="block text-xs font-medium text-ink-muted mb-1">
                  Target Cohort Batch
                </label>
                <select
                  id="batch-grant-target"
                  required
                  value={grantBatchId}
                  onChange={(e) => setGrantBatchId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                >
                  {batches.length === 0 ? (
                    <option value="">No batches created yet</option>
                  ) : (
                    batches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.sessionYear} · {b.status})
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div>
                <label htmlFor="batch-grant-note" className="block text-xs font-medium text-ink-muted mb-1">
                  Admin Note
                </label>
                <input
                  id="batch-grant-note"
                  type="text"
                  value={grantBatchNotes}
                  onChange={(e) => setGrantBatchNotes(e.target.value)}
                  maxLength={300}
                  placeholder="Optional note..."
                  className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={grantingBatch || !grantBatchUserId || !grantBatchId}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-accent text-accent-ink text-xs font-semibold hover:bg-accent-hover disabled:opacity-60 transition-colors"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{grantingBatch ? 'Granting Batch Access...' : 'Grant Cohort Batch Access'}</span>
              </button>
            </div>
          </form>
        )}

        {/* Manual Student Course Enrollment / Access Grant Form (existing, shown on Course Enrollments tab) */}
        {activeTab === 'enrollments' && (
        <form
          onSubmit={handleManualEnroll}
          className="bg-panel border border-edge rounded-xl p-5 shadow-sm space-y-4"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-ink">
            <UserPlus className="w-4 h-4 text-accent-text" />
            <span>Manual Student Enrollment &amp; Access Override</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
            <div>
              <label htmlFor="man-student" className="block text-xs font-medium text-ink-muted mb-1">
                Student Account
              </label>
              <select
                id="man-student"
                required
                value={manualUserId}
                onChange={(e) => setManualUserId(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
              >
                {studentAccounts.map((u) => (
                  <option key={u.uid} value={u.uid}>
                    {u.fullName || u.displayName} ({u.email || u.uid})
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <label htmlFor="man-course" className="block text-xs font-medium text-ink-muted mb-1">
                Target Batch / Course
              </label>
              <select
                id="man-course"
                required
                value={manualCourseId}
                onChange={(e) => {
                  const nextCourseId = e.target.value;
                  setManualCourseId(nextCourseId);
                  const crs = courseMap.get(nextCourseId);
                  if (crs) {
                    const p = resolveEffectiveCoursePricing(crs);
                    setManualAmountInr(String(p.payableInr));
                  }
                }}
                className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
              >
                {courses.map((c) => {
                  const p = resolveEffectiveCoursePricing(c);
                  return (
                    <option key={c.id} value={c.id}>
                      {c.title} ({p.isFree ? 'FREE' : formatInr(p.payableInr)})
                    </option>
                  );
                })}
              </select>
            </div>
            <div>
              <label htmlFor="man-status" className="block text-xs font-medium text-ink-muted mb-1">
                Access / Payment Type
              </label>
              <select
                id="man-status"
                value={manualPaymentStatus}
                onChange={(e) =>
                  setManualPaymentStatus(e.target.value as 'manual_admin' | 'paid' | 'free')
                }
                className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
              >
                <option value="manual_admin">Admin Granted</option>
                <option value="paid">Offline / Verified Paid</option>
                <option value="free">Scholarship / Free</option>
              </select>
            </div>
            <div>
              <label htmlFor="man-amount" className="block text-xs font-medium text-ink-muted mb-1">
                Amount Paid (₹)
              </label>
              <input
                id="man-amount"
                type="number"
                min={0}
                max={100000}
                disabled={manualPaymentStatus === 'free'}
                value={manualPaymentStatus === 'free' ? '0' : manualAmountInr}
                onChange={(e) => setManualAmountInr(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink font-mono"
              />
            </div>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <input
              type="text"
              value={manualNotes}
              onChange={(e) => setManualNotes(e.target.value)}
              maxLength={300}
              placeholder="Optional admin note (e.g., UTR ref, scholarship grant, support ticket)"
              className="flex-1 px-3 py-2 text-xs rounded-lg border border-edge-strong bg-field text-ink"
            />
            <button
              type="submit"
              disabled={submittingManual || !manualUserId || !manualCourseId}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-accent text-accent-ink text-xs font-semibold hover:bg-accent-hover disabled:opacity-60 transition-colors shrink-0"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>{submittingManual ? 'Granting Access...' : 'Grant Course Access'}</span>
            </button>
          </div>
        </form>
        )}

        {notice && <SuccessBanner message={notice} />}

        {loading ? (
          <LoadingState label="Loading students, batch enrollments, and payment orders..." />
        ) : error ? (
          <ErrorState message={error} onRetry={() => void loadStudents()} />
        ) : activeTab === 'students' ? (
          filteredUsers.length === 0 ? (
            <EmptyState
              title="No student accounts found"
              description="Registered students will appear here once aspirants sign up."
            />
          ) : (
            <div className="bg-panel border border-edge rounded-xl shadow-sm overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-edge text-xs text-ink-muted">
                    <th className="py-3 px-4 font-medium">Full Name</th>
                    <th className="py-3 px-4 font-medium">Role</th>
                    <th className="py-3 px-4 font-medium">Target Exam</th>
                    <th className="py-3 px-4 font-medium">Enrolled Batches</th>
                    <th className="py-3 px-4 font-medium">Contact (PII)</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-edge">
                  {filteredUsers.map((u) => {
                    const pii = privateMap[u.uid];
                    const effectiveStatus = u.accountStatus || u.status || 'active';
                    const userEnrollments = enrollmentsByUser.get(u.uid) ?? [];
                    const userBatchEnrollments = batchEnrollmentsByUser.get(u.uid) ?? [];
                    const activeBatchCount = userBatchEnrollments.filter((e) => e.status === 'active').length;
                    const activeUserEnrollments = userEnrollments.filter((e) => e.status === 'active');
                    return (
                      <tr key={u.uid}>
                        <td className="py-3 px-4 font-medium text-ink">
                          {u.fullName || u.displayName}
                          <div className="text-[11px] font-mono text-ink-faint">{u.uid}</div>
                        </td>
                        <td className="py-3 px-4 font-mono text-xs capitalize text-ink-muted">
                          {u.role}
                        </td>
                        <td className="py-3 px-4 text-xs text-ink-muted">
                          {u.primaryTargetExam || u.targetExam || '—'}
                        </td>
                        <td className="py-3 px-4 text-xs">
                          {userBatchEnrollments.length === 0 && userEnrollments.length === 0 ? (
                            <span className="text-ink-faint">None</span>
                          ) : (
                            <div className="space-y-1.5">
                              {userBatchEnrollments.length > 0 && (
                                <div className="space-y-1">
                                  <div className="font-mono text-ink tabular-nums">
                                    {activeBatchCount} active batch / {userBatchEnrollments.length} total
                                  </div>
                                  <div className="flex flex-wrap gap-1">
                                    {userBatchEnrollments.slice(0, 3).map((be) => (
                                      <span
                                        key={be.id}
                                        className={`px-1.5 py-0.5 rounded border text-[10px] font-medium ${toneClass(
                                          be.status === 'active' ? 'emerald' : 'red'
                                        )}`}
                                      >
                                        {batchMap.get(be.batchId)?.name || be.batchId}: {be.status}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}
                              {userEnrollments.length > 0 && (
                                <div className="text-[11px] text-ink-muted font-mono tabular-nums">
                                  Courses: {activeUserEnrollments.length} active / {userEnrollments.length}
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs">
                          {pii ? (
                            <div className="text-ink-muted">
                              <div className="text-ink">{pii.email}</div>
                              <div className="font-mono text-ink-faint">
                                {pii.phone || u.phoneNumber || 'No phone'}
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleLoadPrivate(u.uid)}
                              className="text-accent-text font-medium hover:underline"
                            >
                              Load Contact Info
                            </button>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs font-medium capitalize text-ink">
                          {effectiveStatus}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {u.role !== 'admin' && (
                            <button
                              type="button"
                              onClick={() => void handleToggleStatus(u)}
                              className="px-3 py-1.5 text-xs font-medium rounded-md border border-edge-strong bg-subtle text-ink hover:bg-canvas transition-colors"
                            >
                              {effectiveStatus === 'active' ? 'Disable' : 'Activate'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : activeTab === 'batch-enrollments' ? (
          <div className="space-y-4">
            <div className="bg-panel border border-edge rounded-xl p-4 shadow-sm flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <label htmlFor="filter-batch" className="text-xs font-medium text-ink-muted">
                  Filter by Batch:
                </label>
                <select
                  id="filter-batch"
                  value={batchFilterId}
                  onChange={(e) => setBatchFilterId(e.target.value)}
                  className="px-3 py-1.5 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                >
                  <option value="ALL">All Batches ({batchEnrollments.length})</option>
                  {batches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.sessionYear})
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="filter-batch-status" className="text-xs font-medium text-ink-muted">
                  Access Status:
                </label>
                <select
                  id="filter-batch-status"
                  value={batchStatusFilter}
                  onChange={(e) => setBatchStatusFilter(e.target.value as 'ALL' | 'active' | 'revoked')}
                  className="px-3 py-1.5 text-xs rounded-lg border border-edge-strong bg-field text-ink"
                >
                  <option value="ALL">All</option>
                  <option value="active">Active</option>
                  <option value="revoked">Revoked</option>
                </select>
              </div>
            </div>

            {filteredBatchEnrollments.length === 0 ? (
              <EmptyState
                title="No batch enrollments found"
                description="Students who enroll in a published batch or receive manual batch access appear here."
              />
            ) : (
              <div className="bg-panel border border-edge rounded-xl shadow-sm overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-edge text-xs text-ink-muted">
                      <th className="py-3 px-4 font-medium">Student</th>
                      <th className="py-3 px-4 font-medium">Batch &amp; Course</th>
                      <th className="py-3 px-4 font-medium">Batch Status</th>
                      <th className="py-3 px-4 font-medium">Access Status</th>
                      <th className="py-3 px-4 font-medium">Enrolled Date</th>
                      <th className="py-3 px-4 font-medium">Source / Notes</th>
                      <th className="py-3 px-4 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-edge">
                    {filteredBatchEnrollments.map((enr) => {
                      const student = userMap.get(enr.userId);
                      const batch = batchMap.get(enr.batchId);
                      const course = courseMap.get(enr.courseId);
                      const exam = examMap.get(enr.examinationId);
                      const batchBadge = batch ? getBatchStatusDisplay(batch.status) : null;
                      const isRevoked = enr.status === 'revoked';

                      return (
                        <tr key={enr.id}>
                          <td className="py-3 px-4 text-xs">
                            <div className="font-medium text-ink">
                              {student?.fullName || student?.displayName || enr.userId}
                            </div>
                            <div className="text-[11px] text-ink-muted">{student?.email || ''}</div>
                            <div className="font-mono text-[11px] text-ink-faint">{enr.userId}</div>
                          </td>
                          <td className="py-3 px-4 text-xs">
                            <div className="font-medium text-ink">
                              {batch?.name || enr.batchId}
                            </div>
                            <div className="text-ink-muted mt-0.5">
                              {course?.title || enr.courseId} · {exam?.code || enr.examinationId}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs">
                            {batchBadge ? (
                              <span
                                className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-semibold ${toneClass(
                                  batchBadge.tone
                                )}`}
                              >
                                {batchBadge.label}
                              </span>
                            ) : (
                              <span className="text-ink-faint">Missing</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-xs">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-semibold ${toneClass(
                                isRevoked ? 'red' : 'emerald'
                              )}`}
                            >
                              {isRevoked ? 'Revoked' : 'Active'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-xs font-mono tabular-nums text-ink-muted">
                            {formatEnrollmentDate(enr.enrolledAt)}
                          </td>
                          <td className="py-3 px-4 text-xs text-ink-muted max-w-xs">
                            <div className="font-mono text-[11px]">{enr.accessSource}</div>
                            {enr.notes && <div className="text-[11px] truncate">{enr.notes}</div>}
                          </td>
                          <td className="py-3 px-4 text-right">
                            {isRevoked ? (
                              <button
                                type="button"
                                disabled={mutatingBatchEnrollmentId === enr.id}
                                onClick={() => void handleRestoreBatchAccess(enr)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-60"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>Restore Access</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={mutatingBatchEnrollmentId === enr.id}
                                onClick={() => void handleRevokeBatchAccess(enr)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300 hover:bg-red-500/20 disabled:opacity-60"
                              >
                                <ShieldBan className="w-3.5 h-3.5" />
                                <span>Revoke Access</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : activeTab === 'enrollments' ? (
          filteredEnrollments.length === 0 ? (
            <EmptyState
              title="No course enrollments found"
              description="Student course enrollments (free, paid, or admin-granted) will appear here."
            />
          ) : (
            <div className="bg-panel border border-edge rounded-xl shadow-sm overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-edge text-xs text-ink-muted">
                    <th className="py-3 px-4 font-medium">Student</th>
                    <th className="py-3 px-4 font-medium">Batch / Course</th>
                    <th className="py-3 px-4 font-medium">Payment Status</th>
                    <th className="py-3 px-4 font-medium">Amount</th>
                    <th className="py-3 px-4 font-medium">Source / Notes</th>
                    <th className="py-3 px-4 font-medium text-right">Access Control</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-edge">
                  {filteredEnrollments.map((enr) => {
                    const student = userMap.get(enr.userId);
                    const course = courseMap.get(enr.courseId);
                    const badge = getEnrollmentStatusDisplay(enr);
                    const isRevokedOrArchived = enr.status !== 'active';

                    return (
                      <tr key={enr.id}>
                        <td className="py-3 px-4 text-xs">
                          <div className="font-medium text-ink">
                            {student?.fullName || student?.displayName || enr.userId}
                          </div>
                          <div className="font-mono text-[11px] text-ink-faint">{enr.userId}</div>
                        </td>
                        <td className="py-3 px-4 text-xs font-medium text-ink">
                          {course?.title || enr.courseId}
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-semibold ${toneClass(badge.tone)}`}
                          >
                            {badge.label}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-xs font-mono text-ink">
                          {enr.amountPaidInr && enr.amountPaidInr > 0
                            ? formatInr(enr.amountPaidInr)
                            : '₹0'}
                        </td>
                        <td className="py-3 px-4 text-xs text-ink-muted max-w-xs">
                          <div className="font-mono text-[11px]">
                            {enr.accessSource || 'legacy'}
                            {enr.paymentOrderId ? ` · ${enr.paymentOrderId}` : ''}
                          </div>
                          {enr.notes && <div className="text-[11px] truncate">{enr.notes}</div>}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {isRevokedOrArchived ? (
                            <button
                              type="button"
                              disabled={mutatingEnrollmentId === enr.id}
                              onClick={() => void handleRestoreEnrollment(enr)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-60"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Restore Access</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={mutatingEnrollmentId === enr.id}
                              onClick={() => void handleRevokeEnrollment(enr)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300 hover:bg-red-500/20 disabled:opacity-60"
                            >
                              <ShieldBan className="w-3.5 h-3.5" />
                              <span>Revoke Access</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : filteredOrders.length === 0 ? (
          <EmptyState
            title="No payment orders recorded"
            description="Verified payment orders and checkout attempts will appear here."
          />
        ) : (
          <div className="bg-panel border border-edge rounded-xl shadow-sm overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-edge text-xs text-ink-muted">
                  <th className="py-3 px-4 font-medium">Order ID</th>
                  <th className="py-3 px-4 font-medium">Student</th>
                  <th className="py-3 px-4 font-medium">Batch / Course</th>
                  <th className="py-3 px-4 font-medium">Amount</th>
                  <th className="py-3 px-4 font-medium">Provider / Ref</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-edge">
                {filteredOrders.map((ord) => {
                  const statusBadge = getPaymentOrderStatusLabel(ord.status);
                  return (
                    <tr key={ord.id}>
                      <td className="py-3 px-4 font-mono text-xs text-ink">
                        <div className="inline-flex items-center gap-1.5">
                          <CreditCard className="w-3.5 h-3.5 text-ink-faint" />
                          <span>{ord.id}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <div className="font-medium text-ink">
                          {ord.userName || userMap.get(ord.userId)?.fullName || ord.userId}
                        </div>
                        <div className="text-[11px] text-ink-faint">{ord.userEmail || ''}</div>
                      </td>
                      <td className="py-3 px-4 text-xs font-medium text-ink">{ord.courseTitle}</td>
                      <td className="py-3 px-4 text-xs font-mono font-semibold text-ink">
                        {formatInr(ord.amountInr)}
                      </td>
                      <td className="py-3 px-4 text-xs font-mono text-ink-muted">
                        <div>
                          {ord.provider}
                          {ord.paymentMethod ? ` · ${ord.paymentMethod}` : ''}
                        </div>
                        {ord.payerReference && (
                          <div className="text-[11px] text-ink-faint">Ref: {ord.payerReference}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-semibold ${toneClass(statusBadge.tone)}`}
                        >
                          {statusBadge.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AppShell>
  );
}


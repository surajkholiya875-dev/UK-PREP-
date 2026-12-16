import type {
  Course,
  Enrollment,
  Examination,
  PaymentOrder,
  Subject,
  TestPaper,
  Topic,
} from '../types/academic';

export interface CoursePricingResolution {
  isFree: boolean;
  priceInr: number;
  discountedPriceInr?: number;
  payableInr: number;
  currency: 'INR';
  hasDiscount: boolean;
  discountPercent: number;
  tierLabel: string;
}

export function isPrimaryUkpcsCourse(
  course: Pick<Course, 'id' | 'slug' | 'title'>,
  exam?: Pick<Examination, 'category'>
): boolean {
  const title = (course.title || '').toLowerCase();
  const slug = (course.slug || '').toLowerCase();
  const id = (course.id || '').toLowerCase();
  if (slug === 'ukpcs' || id === 'ukpcs' || id.includes('ukpcs')) return true;
  if (title.includes('ukpcs') || title.includes('upper subordinate')) return true;
  if (exam?.category === 'UKPSC' && title.includes('pcs') && !title.includes('lower')) {
    return true;
  }
  return false;
}

const SPECIFIC_DEFAULT_PRICES_INR: Record<string, { priceInr: number; tierLabel: string }> = {
  // UKPSC advanced batches: ₹499
  'ukpsc-lower-pcs': { priceInr: 499, tierLabel: 'UKPSC Advanced Batch' },
  'ukpsc-ro-aro': { priceInr: 499, tierLabel: 'UKPSC Advanced Batch' },
  'ukpsc-fro': { priceInr: 499, tierLabel: 'UKPSC Advanced Batch' },
  'ukpsc-aro-specialist': { priceInr: 499, tierLabel: 'UKPSC Advanced Batch' },
  'ukpsc-lecturer': { priceInr: 499, tierLabel: 'UKPSC Advanced Batch' },
  'ukpsc-specialist-departmental': { priceInr: 499, tierLabel: 'UKPSC Advanced Batch' },

  // UKSSSC batches: ₹299
  'uksssc-graduate-level': { priceInr: 299, tierLabel: 'UKSSSC Exam Batch' },
  'uksssc-intermediate-level': { priceInr: 299, tierLabel: 'UKSSSC Exam Batch' },
  'uksssc-high-school-level': { priceInr: 299, tierLabel: 'UKSSSC Exam Batch' },
  'uksssc-patwari-lekhpal': { priceInr: 299, tierLabel: 'UKSSSC Exam Batch' },
  'uksssc-vdo-vpdo': { priceInr: 299, tierLabel: 'UKSSSC Exam Batch' },
  'uksssc-junior-assistant': { priceInr: 299, tierLabel: 'UKSSSC Exam Batch' },
  'uksssc-forest-guard': { priceInr: 299, tierLabel: 'UKSSSC Exam Batch' },
  'uksssc-other': { priceInr: 299, tierLabel: 'UKSSSC Exam Batch' },

  // Police: ₹249–₹299
  'uk-police-constable': { priceInr: 249, tierLabel: 'Police Recruitment Batch' },
  'uk-police-si': { priceInr: 299, tierLabel: 'Police Officer Batch' },
  'uk-police-pac-irb': { priceInr: 249, tierLabel: 'Police Recruitment Batch' },
  'uk-police-other': { priceInr: 249, tierLabel: 'Police Recruitment Batch' },

  // Teaching: ₹249–₹349
  'utet-paper-1': { priceInr: 249, tierLabel: 'Teacher Eligibility Batch' },
  'utet-paper-2': { priceInr: 249, tierLabel: 'Teacher Eligibility Batch' },
  'uk-lt-grade-teacher': { priceInr: 299, tierLabel: 'Teaching Cadre Batch' },
  'uk-teaching-lecturer': { priceInr: 349, tierLabel: 'Senior Teaching Batch' },
  'uk-teaching-other': { priceInr: 249, tierLabel: 'Teaching Exam Batch' },

  // Forest: ₹249–₹349
  'uk-forest-guard': { priceInr: 249, tierLabel: 'Forest Field Batch' },
  'uk-forest-scaler': { priceInr: 299, tierLabel: 'Forest Supervisory Batch' },
  'uk-forest-ranger': { priceInr: 349, tierLabel: 'Forest Officer Batch' },
  'uk-forest-other': { priceInr: 249, tierLabel: 'Forest Dept Batch' },

  // Medical: ₹299–₹399
  'uk-medical-nursing-officer': { priceInr: 349, tierLabel: 'Medical Officer Batch' },
  'uk-medical-officer': { priceInr: 399, tierLabel: 'Specialist Medical Batch' },
  'uk-medical-pharmacist': { priceInr: 299, tierLabel: 'Medical Dept Batch' },
  'uk-medical-lab-technician': { priceInr: 299, tierLabel: 'Medical Dept Batch' },
  'uk-medical-other': { priceInr: 249, tierLabel: 'Health Dept Batch' },

  // Judicial: ₹249–₹399
  'uk-judicial-civil-judge': { priceInr: 399, tierLabel: 'Judicial Services Batch' },
  'uk-court-assistant': { priceInr: 349, tierLabel: 'High Court Cadre Batch' },
  'uk-court-junior-assistant': { priceInr: 249, tierLabel: 'Court Clerical Batch' },
  'uk-court-stenographer': { priceInr: 249, tierLabel: 'Court Stenography Batch' },
  'uk-judicial-other': { priceInr: 299, tierLabel: 'Legal Services Batch' },

  // Other State Departments: ₹199–₹349
  'uk-other-cooperative': { priceInr: 199, tierLabel: 'State Departmental Batch' },
  'uk-other-agriculture': { priceInr: 199, tierLabel: 'State Departmental Batch' },
  'uk-other-technical': { priceInr: 349, tierLabel: 'Technical & Engineering Batch' },
  'uk-other-revenue-secretariat': { priceInr: 299, tierLabel: 'Revenue & Accounts Batch' },
  'uk-other-municipal': { priceInr: 199, tierLabel: 'Municipal Services Batch' },
  'uk-other-state-general': { priceInr: 199, tierLabel: 'State Exam Batch' },
};

export function getDefaultCoursePricing(
  course: Pick<Course, 'id' | 'slug' | 'title' | 'catalogueCategory'>,
  exam?: Pick<Examination, 'category'>
): { isFree: boolean; priceInr: number; tierLabel: string } {
  if (isPrimaryUkpcsCourse(course, exam)) {
    return {
      isFree: true,
      priceInr: 0,
      tierLabel: 'Free Foundation Batch',
    };
  }

  const byId = SPECIFIC_DEFAULT_PRICES_INR[course.id.toLowerCase()];
  if (byId) return { isFree: false, ...byId };

  const bySlug = SPECIFIC_DEFAULT_PRICES_INR[(course.slug || '').toLowerCase()];
  if (bySlug) return { isFree: false, ...bySlug };

  if (course.catalogueCategory === 'ukpsc' || exam?.category === 'UKPSC') {
    return { isFree: false, priceInr: 499, tierLabel: 'UKPSC Advanced Batch' };
  }
  if (course.catalogueCategory === 'uksssc' || exam?.category === 'UKSSSC') {
    return { isFree: false, priceInr: 299, tierLabel: 'UKSSSC Exam Batch' };
  }
  if (course.catalogueCategory === 'police') {
    return { isFree: false, priceInr: 249, tierLabel: 'Police Recruitment Batch' };
  }
  if (course.catalogueCategory === 'teaching') {
    return { isFree: false, priceInr: 299, tierLabel: 'Teaching Exam Batch' };
  }
  if (course.catalogueCategory === 'forest') {
    return { isFree: false, priceInr: 249, tierLabel: 'Forest Dept Batch' };
  }
  if (course.catalogueCategory === 'medical') {
    return { isFree: false, priceInr: 299, tierLabel: 'Medical Dept Batch' };
  }
  if (course.catalogueCategory === 'judicial') {
    return { isFree: false, priceInr: 349, tierLabel: 'Judicial & Court Batch' };
  }

  return { isFree: false, priceInr: 199, tierLabel: 'Uttarakhand Exam Batch' };
}

export function resolveEffectiveCoursePricing(
  course: Pick<
    Course,
    'id' | 'slug' | 'title' | 'catalogueCategory' | 'isFree' | 'priceInr' | 'discountedPriceInr'
  >,
  exam?: Pick<Examination, 'category'>
): CoursePricingResolution {
  const defaults = getDefaultCoursePricing(course, exam);

  // Only UKPCS Batch 1 defaults to free when isFree is unset; all other batches require payment unless explicitly set isFree: true by admin.
  const isFree =
    typeof course.isFree === 'boolean'
      ? course.isFree
      : defaults.isFree;

  if (isFree) {
    return {
      isFree: true,
      priceInr: 0,
      payableInr: 0,
      currency: 'INR',
      hasDiscount: false,
      discountPercent: 0,
      tierLabel: defaults.isFree ? defaults.tierLabel : 'Free Access Batch',
    };
  }

  const rawPrice =
    typeof course.priceInr === 'number' && Number.isFinite(course.priceInr) && course.priceInr > 0
      ? Math.round(course.priceInr)
      : defaults.priceInr;

  const rawDiscounted =
    typeof course.discountedPriceInr === 'number' &&
    Number.isFinite(course.discountedPriceInr) &&
    course.discountedPriceInr > 0 &&
    course.discountedPriceInr < rawPrice
      ? Math.round(course.discountedPriceInr)
      : undefined;

  const payableInr = rawDiscounted ?? rawPrice;
  const discountPercent =
    rawDiscounted !== undefined && rawPrice > 0
      ? Math.round(((rawPrice - rawDiscounted) / rawPrice) * 100)
      : 0;

  return {
    isFree: false,
    priceInr: rawPrice,
    discountedPriceInr: rawDiscounted,
    payableInr,
    currency: 'INR',
    hasDiscount: rawDiscounted !== undefined,
    discountPercent,
    tierLabel: defaults.tierLabel,
  };
}

export function formatInr(amountInr: number): string {
  if (!Number.isFinite(amountInr) || amountInr <= 0) return 'FREE';
  return `₹${Math.round(amountInr).toLocaleString('en-IN')}`;
}

export function getActiveEnrolledCourseIds(enrollments: Enrollment[]): Set<string> {
  const ids = new Set<string>();
  for (const enrollment of enrollments) {
    if (enrollment.status === 'active' && enrollment.courseId) {
      ids.add(enrollment.courseId);
    }
  }
  return ids;
}

export function hasActiveCourseAccess(
  enrollments: Enrollment[],
  courseId?: string | null
): boolean {
  if (!courseId) return false;
  return enrollments.some((e) => e.courseId === courseId && e.status === 'active');
}

export function getCourseIdsForSubject(subject: Pick<Subject, 'courseId' | 'linkedCourseIds'>): string[] {
  const ids = new Set<string>();
  if (subject.courseId) ids.add(subject.courseId);
  if (Array.isArray(subject.linkedCourseIds)) {
    for (const cid of subject.linkedCourseIds) {
      if (cid) ids.add(cid);
    }
  }
  return Array.from(ids);
}

export function isSubjectAccessibleToCourses(
  subject: Pick<Subject, 'courseId' | 'linkedCourseIds'>,
  activeCourseIds: Set<string>
): boolean {
  return getCourseIdsForSubject(subject).some((cid) => activeCourseIds.has(cid));
}

export function getCourseIdsForTopic(
  topic: Pick<Topic, 'courseId' | 'linkedCourseIds' | 'subjectId'>,
  subjectById?: Map<string, Pick<Subject, 'courseId' | 'linkedCourseIds'>>
): string[] {
  const ids = new Set<string>();
  if (topic.courseId) ids.add(topic.courseId);
  if (Array.isArray(topic.linkedCourseIds)) {
    for (const cid of topic.linkedCourseIds) {
      if (cid) ids.add(cid);
    }
  }
  if (topic.subjectId && subjectById) {
    const subj = subjectById.get(topic.subjectId);
    if (subj) {
      for (const cid of getCourseIdsForSubject(subj)) {
        ids.add(cid);
      }
    }
  }
  return Array.from(ids);
}

export function isTopicAccessibleToCourses(
  topic: Pick<Topic, 'courseId' | 'linkedCourseIds' | 'subjectId'>,
  activeCourseIds: Set<string>,
  subjectById?: Map<string, Pick<Subject, 'courseId' | 'linkedCourseIds'>>
): boolean {
  return getCourseIdsForTopic(topic, subjectById).some((cid) => activeCourseIds.has(cid));
}

export function getCourseIdsForTest(
  test: Pick<TestPaper, 'courseId' | 'linkedCourseIds' | 'subjectId' | 'topicId'>,
  subjectById?: Map<string, Pick<Subject, 'courseId' | 'linkedCourseIds'>>,
  topicById?: Map<string, Pick<Topic, 'courseId' | 'linkedCourseIds' | 'subjectId'>>
): string[] {
  const ids = new Set<string>();
  if (test.courseId) ids.add(test.courseId);
  if (Array.isArray(test.linkedCourseIds)) {
    for (const cid of test.linkedCourseIds) {
      if (cid) ids.add(cid);
    }
  }
  if (test.subjectId && subjectById) {
    const subj = subjectById.get(test.subjectId);
    if (subj) {
      for (const cid of getCourseIdsForSubject(subj)) {
        ids.add(cid);
      }
    }
  }
  if (test.topicId && topicById) {
    const topic = topicById.get(test.topicId);
    if (topic) {
      for (const cid of getCourseIdsForTopic(topic, subjectById)) {
        ids.add(cid);
      }
    }
  }
  return Array.from(ids);
}

export function isTestAccessibleToCourses(
  test: Pick<TestPaper, 'courseId' | 'linkedCourseIds' | 'subjectId' | 'topicId'>,
  activeCourseIds: Set<string>,
  subjectById?: Map<string, Pick<Subject, 'courseId' | 'linkedCourseIds'>>,
  topicById?: Map<string, Pick<Topic, 'courseId' | 'linkedCourseIds' | 'subjectId'>>
): boolean {
  return getCourseIdsForTest(test, subjectById, topicById).some((cid) => activeCourseIds.has(cid));
}

export function getEnrollmentStatusDisplay(
  enrollment: Pick<Enrollment, 'status' | 'paymentStatus' | 'accessSource'>
): { label: string; tone: 'emerald' | 'amber' | 'red' | 'slate' } {
  if (enrollment.status === 'revoked' || enrollment.paymentStatus === 'revoked') {
    return { label: 'Revoked', tone: 'red' };
  }
  if (enrollment.status === 'archived') {
    return { label: 'Archived', tone: 'slate' };
  }
  switch (enrollment.paymentStatus) {
    case 'paid':
      return { label: 'Paid', tone: 'emerald' };
    case 'manual_admin':
      return { label: 'Admin Granted', tone: 'emerald' };
    case 'free':
      return { label: 'Free Batch', tone: 'emerald' };
    case 'pending':
      return { label: 'Pending Payment', tone: 'amber' };
    case 'failed':
      return { label: 'Payment Failed', tone: 'red' };
    case 'refunded':
      return { label: 'Refunded', tone: 'slate' };
    default:
      return enrollment.accessSource === 'admin_manual'
        ? { label: 'Admin Granted', tone: 'emerald' }
        : enrollment.accessSource === 'payment'
          ? { label: 'Paid', tone: 'emerald' }
          : { label: 'Active (Legacy)', tone: 'emerald' };
  }
}

export function getPaymentOrderStatusLabel(status: PaymentOrder['status']): {
  label: string;
  tone: 'emerald' | 'amber' | 'red' | 'slate';
} {
  switch (status) {
    case 'paid':
      return { label: 'Verified Paid', tone: 'emerald' };
    case 'created':
      return { label: 'Pending', tone: 'amber' };
    case 'failed':
      return { label: 'Failed', tone: 'red' };
    case 'refunded':
      return { label: 'Refunded', tone: 'slate' };
    default:
      return { label: 'Unknown', tone: 'slate' };
  }
}

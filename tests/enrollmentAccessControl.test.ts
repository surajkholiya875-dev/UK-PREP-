import assert from 'node:assert/strict';
import {
  formatInr,
  getActiveEnrolledCourseIds,
  getDefaultCoursePricing,
  getEnrollmentStatusDisplay,
  getPaymentOrderStatusLabel,
  hasActiveCourseAccess,
  isPrimaryUkpcsCourse,
  isSubjectAccessibleToCourses,
  isTestAccessibleToCourses,
  isTopicAccessibleToCourses,
  resolveEffectiveCoursePricing,
} from '../src/lib/coursePricing';
import type { Course, Enrollment, Subject, TestPaper, Topic } from '../src/types/academic';

function runTests() {
  let passed = 0;

  // 1. ONLY UKPCS Batch 1 defaults to FREE; every other batch defaults to paid INR pricing
  {
    const ukpcs: Pick<Course, 'id' | 'slug' | 'title' | 'catalogueCategory'> = {
      id: 'ukpcs',
      slug: 'ukpcs',
      title: 'UKPSC Combined State Civil / Upper Subordinate Services (PCS)',
      catalogueCategory: 'ukpsc',
    };
    assert.equal(isPrimaryUkpcsCourse(ukpcs, { category: 'UKPSC' }), true);
    const ukpcsDefault = getDefaultCoursePricing(ukpcs, { category: 'UKPSC' });
    assert.equal(ukpcsDefault.isFree, true);
    assert.equal(ukpcsDefault.priceInr, 0);

    const lowerPcs: Pick<Course, 'id' | 'slug' | 'title' | 'catalogueCategory'> = {
      id: 'ukpsc-lower-pcs',
      slug: 'ukpsc-lower-pcs',
      title: 'UKPSC Lower Subordinate Services (Lower PCS)',
      catalogueCategory: 'ukpsc',
    };
    assert.equal(isPrimaryUkpcsCourse(lowerPcs, { category: 'UKPSC' }), false);
    const lowerDefault = getDefaultCoursePricing(lowerPcs, { category: 'UKPSC' });
    assert.equal(lowerDefault.isFree, false);
    assert.equal(lowerDefault.priceInr, 499);

    const roAroDefault = getDefaultCoursePricing({
      id: 'ukpsc-ro-aro',
      slug: 'ukpsc-ro-aro',
      title: 'UKPSC RO / ARO',
      catalogueCategory: 'ukpsc',
    });
    assert.equal(roAroDefault.isFree, false);
    assert.equal(roAroDefault.priceInr, 499);

    const ukssscDefault = getDefaultCoursePricing({
      id: 'uksssc-vdo-vpdo',
      slug: 'uksssc-vdo-vpdo',
      title: 'UKSSSC VDO / VPDO',
      catalogueCategory: 'uksssc',
    });
    assert.equal(ukssscDefault.isFree, false);
    assert.equal(ukssscDefault.priceInr, 299);

    const policeConstable = getDefaultCoursePricing({
      id: 'uk-police-constable',
      slug: 'uk-police-constable',
      title: 'Uttarakhand Police Constable',
      catalogueCategory: 'police',
    });
    assert.equal(policeConstable.isFree, false);
    assert.equal(policeConstable.priceInr, 249);

    const cooperative = getDefaultCoursePricing({
      id: 'uk-other-cooperative',
      slug: 'uk-other-cooperative',
      title: 'Uttarakhand Cooperative Dept',
      catalogueCategory: 'other',
    });
    assert.equal(cooperative.isFree, false);
    assert.equal(cooperative.priceInr, 199);

    const medicalOfficer = getDefaultCoursePricing({
      id: 'uk-medical-officer',
      slug: 'uk-medical-officer',
      title: 'Uttarakhand Medical Officer',
      catalogueCategory: 'medical',
    });
    assert.equal(medicalOfficer.isFree, false);
    assert.equal(medicalOfficer.priceInr, 399);
    passed += 1;
  }

  // 2. Effective pricing resolution with unset fields, valid discounts, invalid discounts, and INR formatting
  {
    const unsetPaid = resolveEffectiveCoursePricing({
      id: 'ukpsc-ro-aro',
      slug: 'ukpsc-ro-aro',
      title: 'UKPSC RO / ARO',
      catalogueCategory: 'ukpsc',
    });
    assert.equal(unsetPaid.isFree, false);
    assert.equal(unsetPaid.priceInr, 499);
    assert.equal(unsetPaid.payableInr, 499);
    assert.equal(unsetPaid.hasDiscount, false);

    const discounted = resolveEffectiveCoursePricing({
      id: 'ukpsc-ro-aro',
      slug: 'ukpsc-ro-aro',
      title: 'UKPSC RO / ARO',
      catalogueCategory: 'ukpsc',
      isFree: false,
      priceInr: 499,
      discountedPriceInr: 349,
    });
    assert.equal(discounted.hasDiscount, true);
    assert.equal(discounted.payableInr, 349);
    assert.equal(discounted.discountPercent, 30);

    // Invalid discount >= regular price or 0 should be ignored
    const invalidDiscount = resolveEffectiveCoursePricing({
      id: 'ukpsc-ro-aro',
      slug: 'ukpsc-ro-aro',
      title: 'UKPSC RO / ARO',
      catalogueCategory: 'ukpsc',
      isFree: false,
      priceInr: 499,
      discountedPriceInr: 599,
    });
    assert.equal(invalidDiscount.hasDiscount, false);
    assert.equal(invalidDiscount.payableInr, 499);

    const clearedDiscount = resolveEffectiveCoursePricing({
      id: 'ukpsc-ro-aro',
      slug: 'ukpsc-ro-aro',
      title: 'UKPSC RO / ARO',
      catalogueCategory: 'ukpsc',
      isFree: false,
      priceInr: 499,
      discountedPriceInr: 0,
    });
    assert.equal(clearedDiscount.hasDiscount, false);
    assert.equal(clearedDiscount.payableInr, 499);

    assert.equal(formatInr(0), 'FREE');
    assert.equal(formatInr(499), '₹499');
    passed += 1;
  }

  // 3. Access control across active, legacy, revoked, and archived enrollments + subject/topic/test linking
  {
    const enrollments: Enrollment[] = [
      // Legacy active enrollment without paymentStatus
      {
        id: 'stu1_ukpcs',
        userId: 'stu1',
        courseId: 'ukpcs',
        examinationId: 'exam-ukpsc',
        status: 'active',
        enrolledAt: null,
        updatedAt: null,
      },
      // Verified paid enrollment
      {
        id: 'stu1_ukpsc-ro-aro',
        userId: 'stu1',
        courseId: 'ukpsc-ro-aro',
        examinationId: 'exam-ukpsc',
        status: 'active',
        paymentStatus: 'paid',
        accessSource: 'payment',
        amountPaidInr: 499,
        enrolledAt: null,
        updatedAt: null,
      },
      // Revoked paid enrollment must NOT grant access
      {
        id: 'stu1_uksssc-vdo-vpdo',
        userId: 'stu1',
        courseId: 'uksssc-vdo-vpdo',
        examinationId: 'exam-uksssc',
        status: 'revoked',
        paymentStatus: 'revoked',
        enrolledAt: null,
        updatedAt: null,
      },
      // Archived enrollment must NOT grant access
      {
        id: 'stu1_uk-police-si',
        userId: 'stu1',
        courseId: 'uk-police-si',
        examinationId: 'exam-police',
        status: 'archived',
        enrolledAt: null,
        updatedAt: null,
      },
    ];

    const activeIds = getActiveEnrolledCourseIds(enrollments);
    assert.equal(hasActiveCourseAccess(enrollments, 'ukpcs'), true);
    assert.equal(hasActiveCourseAccess(enrollments, 'ukpsc-ro-aro'), true);
    assert.equal(hasActiveCourseAccess(enrollments, 'uksssc-vdo-vpdo'), false);
    assert.equal(hasActiveCourseAccess(enrollments, 'uk-police-si'), false);
    assert.equal(hasActiveCourseAccess([], 'ukpcs'), false);

    const paidOnlySubject: Pick<Subject, 'courseId' | 'linkedCourseIds'> = {
      courseId: 'uksssc-vdo-vpdo',
      linkedCourseIds: ['uk-police-si'],
    };
    assert.equal(isSubjectAccessibleToCourses(paidOnlySubject, activeIds), false);

    const sharedSubject: Pick<Subject, 'courseId' | 'linkedCourseIds'> = {
      courseId: 'uksssc-vdo-vpdo',
      linkedCourseIds: ['ukpsc-ro-aro'],
    };
    assert.equal(isSubjectAccessibleToCourses(sharedSubject, activeIds), true);

    const subjectById = new Map<string, Pick<Subject, 'courseId' | 'linkedCourseIds'>>([
      ['subj-paid', paidOnlySubject],
      ['subj-shared', sharedSubject],
    ]);

    const lockedTopic: Pick<Topic, 'courseId' | 'linkedCourseIds' | 'subjectId'> = {
      courseId: 'uksssc-vdo-vpdo',
      subjectId: 'subj-paid',
    };
    assert.equal(isTopicAccessibleToCourses(lockedTopic, activeIds, subjectById), false);

    const inheritedTopic: Pick<Topic, 'courseId' | 'linkedCourseIds' | 'subjectId'> = {
      courseId: 'uksssc-vdo-vpdo',
      subjectId: 'subj-shared',
    };
    assert.equal(isTopicAccessibleToCourses(inheritedTopic, activeIds, subjectById), true);

    const topicById = new Map<string, Pick<Topic, 'courseId' | 'linkedCourseIds' | 'subjectId'>>([
      ['topic-locked', lockedTopic],
      ['topic-shared', inheritedTopic],
    ]);

    const topicLinkedLockedTest: Pick<TestPaper, 'courseId' | 'linkedCourseIds' | 'subjectId' | 'topicId'> = {
      courseId: '',
      topicId: 'topic-locked',
    };
    assert.equal(
      isTestAccessibleToCourses(topicLinkedLockedTest, activeIds, subjectById, topicById),
      false
    );

    const topicLinkedUnlockedTest: Pick<TestPaper, 'courseId' | 'linkedCourseIds' | 'subjectId' | 'topicId'> = {
      courseId: '',
      topicId: 'topic-shared',
    };
    assert.equal(
      isTestAccessibleToCourses(topicLinkedUnlockedTest, activeIds, subjectById, topicById),
      true
    );
    passed += 1;
  }

  // 4. Enrollment and payment status labels for Student & Admin UI
  {
    assert.equal(
      getEnrollmentStatusDisplay({ status: 'active', paymentStatus: 'paid', accessSource: 'payment' }).label,
      'Paid'
    );
    assert.equal(
      getEnrollmentStatusDisplay({ status: 'active', paymentStatus: 'free', accessSource: 'free_batch' }).label,
      'Free Batch'
    );
    assert.equal(
      getEnrollmentStatusDisplay({ status: 'active', paymentStatus: 'manual_admin', accessSource: 'admin_manual' }).label,
      'Admin Granted'
    );
    assert.equal(
      getEnrollmentStatusDisplay({ status: 'revoked', paymentStatus: 'revoked' }).label,
      'Revoked'
    );
    assert.equal(getEnrollmentStatusDisplay({ status: 'active' }).label, 'Active (Legacy)');

    assert.equal(getPaymentOrderStatusLabel('paid').label, 'Verified Paid');
    assert.equal(getPaymentOrderStatusLabel('created').label, 'Pending');
    assert.equal(getPaymentOrderStatusLabel('failed').label, 'Failed');
    assert.equal(getPaymentOrderStatusLabel('refunded').label, 'Refunded');
    passed += 1;
  }

  console.log(`All ${passed} enrollment & pricing access-control checks passed.`);
}

runTests();

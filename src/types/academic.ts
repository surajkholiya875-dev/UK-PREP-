export type UserRole = 'student' | 'admin';
export type ThemeMode = 'light' | 'dark';
export type ExamCategory = 'UKPSC' | 'UKSSSC' | 'UPSC' | 'Other';
export type CourseLevel = 'Prelims' | 'Mains' | 'Integrated' | 'Foundation';
export type CourseLanguage = 'English' | 'Hindi' | 'Bilingual';
export type SubjectScope = 'uttarakhand' | 'general';
export type MaterialType = 'notes' | 'summary' | 'pyq_analysis' | 'current_affairs' | 'reference';
export type QuestionType = 'mcq' | 'pyq' | 'current_affairs';
export type QuestionFormat = 'objective' | 'descriptive' | 'other';
export type ExamCommission = 'UKPSC_PCS' | 'UKSSSC' | 'UPSC' | 'Other';
export type ExamStage = 'Prelims' | 'Mains' | 'Screening' | 'Other';
export type QuestionLanguage = 'English' | 'Hindi' | 'Bilingual';
export type PyqVerificationStatus =
  | 'verified_final_key'
  | 'verified_provisional_key'
  | 'paper_only_no_key'
  | 'key_only_no_paper'
  | 'unverified';
export type QuestionDifficulty = 'foundation' | 'standard' | 'advanced';
export type TestType = 'mock' | 'sectional' | 'topic' | 'pyq' | 'current_affairs';
export type CompletionStatus = 'not_started' | 'in_progress' | 'completed';
export type BookmarkTargetType = 'material' | 'question' | 'topic' | 'course';
export type AnnouncementCategory = 'exam_notice' | 'syllabus' | 'platform' | 'current_affairs' | 'advertisement';
export type CurrentAffairsScope = 'uttarakhand' | 'national' | 'international';
export type CatalogueCategory =
  | 'ukpsc'
  | 'uksssc'
  | 'police'
  | 'teaching'
  | 'forest'
  | 'medical'
  | 'judicial'
  | 'other';
export type QualificationLevel =
  | '10th'
  | '12th'
  | 'Graduation'
  | 'Postgraduate'
  | 'Diploma / Technical';
export type ExamMode = 'Objective' | 'Descriptive' | 'Both';
export type CourseStatus = 'active' | 'draft' | 'archived';
export type VerificationStatus = 'verified' | 'pending_verification';
export type AuthorityType = 'constitutional' | 'commission' | 'department' | 'board' | 'court' | 'other';

export const BLUEPRINT_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  PHONE_PATTERN: /^[0-9+\-\s]{0,20}$/,
  MAX_ID_LENGTH: 128,
  MAX_TITLE_LENGTH: 180,
  MAX_SUMMARY_LENGTH: 2500,
  MAX_MARKDOWN_LENGTH: 30000,
  MAX_QUESTION_STEM: 5000,
  MAX_OPTIONS: 5,
  MAX_TEST_QUESTIONS: 200,
  MAX_LINKED_COURSES: 50,
  MAX_BATCH_ASSIGNED_ITEMS: 500,
  MAX_SYLLABUS_STAGES_JSON: 45000,
  MAX_PRICE_INR: 100000,
} as const;

export const UTTARAKHAND_SUBJECT_TAXONOMY = [
  'History of Uttarakhand',
  'Geography of Uttarakhand',
  'Polity and Administration of Uttarakhand',
  'Economy of Uttarakhand',
  'Art and Culture of Uttarakhand',
  'Environment and Ecology of Uttarakhand',
  'Uttarakhand Current Affairs',
  'Uttarakhand General Knowledge',
  'District-wise General Knowledge (13 Districts)',
] as const;

export const GENERAL_SUBJECT_TAXONOMY = [
  'Ancient Indian History',
  'Medieval Indian History',
  'Modern Indian History',
  'Indian Constitution and Polity',
  'Indian Geography',
  'Indian Economy',
  'General Science',
  'Environment',
  'Current Affairs',
  'CSAT',
  'Art and Culture of India',
  'Science and Technology',
  'Indian Society',
  'Social Justice',
  'Governance and Public Policy',
  'International Relations',
  'Disaster Management',
  'Ethics, Integrity and Aptitude',
  'Essay and Mains Answer Writing',
  'General Hindi',
  'General English',
] as const;

export const UTTARAKHAND_DISTRICTS = [
  'Almora',
  'Bageshwar',
  'Chamoli',
  'Champawat',
  'Dehradun',
  'Haridwar',
  'Nainital',
  'Pauri Garhwal',
  'Pithoragarh',
  'Rudraprayag',
  'Tehri Garhwal',
  'Udham Singh Nagar',
  'Uttarkashi',
] as const;

export type AccountStatus = 'active' | 'disabled' | 'suspended';

export interface UserProfile {
  uid: string;
  fullName: string;
  displayName: string;
  email: string;
  phoneNumber: string;
  district: string;
  primaryTargetExam: string;
  targetExam?: string;
  role: UserRole;
  emailVerified: boolean;
  accountStatus: AccountStatus;
  preferredTheme: ThemeMode;
  status?: AccountStatus;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface UserPrivateInfo {
  uid: string;
  fullName: string;
  email: string;
  phone: string;
  district?: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface AdminGrant {
  uid: string;
  email: string;
  grantedBy: string;
  grantedAt: unknown;
}

export interface Examination {
  id: string;
  title: string;
  code: string;
  category: ExamCategory;
  authorityName?: string;
  authorityCode?: string;
  officialPortalUrl?: string;
  authorityType?: AuthorityType;
  department?: string;
  description?: string;
  eligibilitySummary?: string;
  isPublished: boolean;
  sortOrder: number;
  createdBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface Course {
  id: string;
  examinationId: string;
  title: string;
  slug: string;
  summary?: string;
  level: CourseLevel;
  language: CourseLanguage;
  catalogueCategory?: CatalogueCategory;
  authorityName?: string;
  department?: string;
  qualificationLevel?: QualificationLevel;
  examMode?: ExamMode;
  physicalTestRequired?: boolean;
  typingTestRequired?: boolean;
  technicalQualificationRequired?: boolean;
  status?: CourseStatus;
  verificationStatus?: VerificationStatus;
  eligibilityDetails?: string;
  ageLimitSummary?: string;
  selectionProcessSummary?: string;
  examPatternSummary?: string;
  physicalMedicalStandards?: string;
  teachingQualificationNote?: string;
  syllabusNotificationNo?: string;
  syllabusYear?: string;
  syllabusSourceUrl?: string;
  syllabusVerifiedAt?: string;
  activeSyllabusVersionId?: string;
  externalSyllabusPdfUrl?: string;
  isFree?: boolean;
  priceInr?: number;
  discountedPriceInr?: number;
  currency?: 'INR';
  isPublished: boolean;
  sortOrder: number;
  createdBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface CourseSyllabusVersion {
  id: string;
  courseId: string;
  examinationId: string;
  versionLabel: string;
  notificationNumber?: string;
  notificationYear?: string;
  publishedDate?: string;
  sourceUrl?: string;
  verificationStatus: VerificationStatus;
  examPatternSummary?: string;
  selectionProcessSummary?: string;
  physicalMedicalStandards?: string;
  eligibilityDetails?: string;
  ageLimitSummary?: string;
  stagesJson?: string;
  notes?: string;
  isActiveVersion: boolean;
  isArchived: boolean;
  isPublished: boolean;
  createdBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface Subject {
  id: string;
  courseId: string;
  linkedCourseIds?: string[];
  examinationId: string;
  title: string;
  scope: SubjectScope;
  description?: string;
  sortOrder: number;
  isPublished: boolean;
  createdBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface Unit {
  id: string;
  subjectId: string;
  courseId: string;
  title: string;
  description?: string;
  sortOrder: number;
  isPublished: boolean;
  createdBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface Chapter {
  id: string;
  unitId: string;
  subjectId: string;
  courseId: string;
  title: string;
  summary?: string;
  sortOrder: number;
  isPublished: boolean;
  createdBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface Topic {
  id: string;
  chapterId: string;
  unitId: string;
  subjectId: string;
  courseId: string;
  linkedCourseIds?: string[];
  title: string;
  syllabusNotes?: string;
  sortOrder: number;
  isPublished: boolean;
  createdBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface StudyMaterial {
  id: string;
  topicId: string;
  chapterId: string;
  subjectId: string;
  courseId: string;
  linkedCourseIds?: string[];
  title: string;
  materialType: MaterialType;
  contentMarkdown?: string;
  resourceUrl?: string;
  estimatedMinutes: number;
  isPublished: boolean;
  createdBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface Question {
  id: string;
  topicId: string;
  chapterId: string;
  subjectId: string;
  examinationId: string;
  courseId?: string;
  questionType: QuestionType;
  questionFormat?: QuestionFormat;
  examCommission?: ExamCommission;
  stage?: ExamStage;
  stem: string;
  options: string[];
  correctOptionIndex: number;
  explanation?: string;
  difficulty: QuestionDifficulty;
  examName?: string;
  examYear?: number;
  paperName?: string;
  paperNumber?: string;
  language?: QuestionLanguage;
  recruitingAuthority?: string;
  recruitmentName?: string;
  marks?: number;
  wordLimit?: number;
  questionNumber?: string;
  modelAnswer?: string;
  sourceReference?: string;
  officialPaperUrl?: string;
  answerKeySource?: string;
  verificationStatus?: PyqVerificationStatus;
  disputeOrDeletionNote?: string;
  isDeletedQuestion?: boolean;
  isVerified?: boolean;
  isPublished: boolean;
  createdBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface PyqAnswerKeyDocument {
  id: string;
  examinationId: string;
  courseId?: string;
  recruitingAuthority: string;
  recruitmentName: string;
  examName: string;
  examYear: number;
  paperName?: string;
  stage?: ExamStage;
  officialPaperUrl?: string;
  answerKeySource: string;
  verificationStatus: 'key_only_no_paper';
  notes: string;
  isPublished: boolean;
  createdBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface TestPaper {
  id: string;
  examinationId: string;
  courseId?: string;
  linkedCourseIds?: string[];
  subjectId?: string;
  topicId?: string;
  title: string;
  testType: TestType;
  durationMinutes: number;
  totalMarks: number;
  negativeMarking: number;
  questionCount: number;
  questionIds: string[];
  isPublished: boolean;
  createdBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export type EnrollmentPaymentStatus =
  | 'free'
  | 'paid'
  | 'pending'
  | 'failed'
  | 'revoked'
  | 'refunded'
  | 'manual_admin';

export type EnrollmentAccessSource = 'free_batch' | 'payment' | 'admin_manual';

export interface Enrollment {
  id: string;
  userId: string;
  courseId: string;
  examinationId: string;
  status: 'active' | 'archived' | 'revoked';
  paymentStatus?: EnrollmentPaymentStatus;
  accessSource?: EnrollmentAccessSource;
  paymentOrderId?: string;
  amountPaidInr?: number;
  paidAt?: unknown;
  grantedByAdminUid?: string;
  revokedAt?: unknown;
  revokedByAdminUid?: string;
  notes?: string;
  enrolledAt: unknown;
  updatedAt: unknown;
}

export interface PaymentOrder {
  id: string;
  userId: string;
  userEmail?: string;
  userName?: string;
  courseId: string;
  courseTitle: string;
  examinationId: string;
  amountInr: number;
  amountPaise: number;
  currency: 'INR';
  provider: 'razorpay' | 'ukprep_checkout';
  razorpayOrderId?: string;
  providerPaymentId?: string;
  paymentMethod?: 'upi' | 'card' | 'netbanking' | 'razorpay';
  payerReference?: string;
  status: 'created' | 'paid' | 'failed' | 'refunded';
  failureReason?: string;
  verifiedOnServer: boolean;
  createdAt: unknown;
  paidAt?: unknown;
  updatedAt: unknown;
  expiresAt?: unknown;
}

export interface TestAttemptReviewItem {
  questionId: string;
  stem: string;
  options: string[];
  selectedIndex: number | null;
  correctOptionIndex: number;
  isCorrect: boolean;
  explanation?: string;
}

export interface TestAttempt {
  id: string;
  userId: string;
  testId: string;
  topicId?: string;
  testTitle: string;
  status: 'in_progress' | 'submitted';
  score: number;
  totalMarks: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  durationSeconds: number;
  durationLimitSeconds?: number;
  expired?: boolean;
  review?: TestAttemptReviewItem[];
  startedAt: unknown;
  submittedAt?: unknown;
  updatedAt: unknown;
}

export interface LearningProgress {
  id: string;
  userId: string;
  courseId: string;
  subjectId: string;
  chapterId: string;
  topicId: string;
  materialId?: string;
  completionStatus: CompletionStatus;
  lastAccessedAt: unknown;
  updatedAt: unknown;
}

export interface Bookmark {
  id: string;
  userId: string;
  targetType: BookmarkTargetType;
  targetId: string;
  title: string;
  subjectTitle?: string;
  note?: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  category: AnnouncementCategory;
  examinationId?: string;
  courseId?: string;
  advertisementNumber?: string;
  notificationDate?: string;
  applicationStartDate?: string;
  applicationEndDate?: string;
  examDate?: string;
  sourceUrl?: string;
  vacancyCount?: string;
  isPinned: boolean;
  isPublished: boolean;
  publishedAt: unknown;
  createdBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface CurrentAffairsEntry {
  id: string;
  title: string;
  summary: string;
  scope: CurrentAffairsScope;
  eventDate: string;
  subjectTag?: string;
  isPublished: boolean;
  createdBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface PlatformSettings {
  id: string;
  platformName: string;
  supportEmail: string;
  maintenanceNotice?: string;
  allowNewRegistrations: boolean;
  updatedBy: string;
  updatedAt: unknown;
}

export type BatchStatus = 'draft' | 'published' | 'unpublished' | 'archived';

export interface Batch {
  id: string;
  name: string;
  examinationId: string;
  courseId: string;
  sessionYear: string;
  description?: string;
  startDate?: string;
  endDate?: string;
  status: BatchStatus;
  isPublished: boolean;
  assignedCourseIds: string[];
  assignedSubjectIds: string[];
  assignedUnitIds: string[];
  assignedChapterIds: string[];
  assignedTopicIds: string[];
  assignedMaterialIds: string[];
  assignedQuestionIds: string[];
  assignedTestIds: string[];
  createdBy: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export type BatchEnrollmentStatus = 'active' | 'revoked';

export interface BatchEnrollment {
  id: string;
  userId: string;
  batchId: string;
  examinationId: string;
  courseId: string;
  status: BatchEnrollmentStatus;
  accessSource: 'student_enroll' | 'admin_manual';
  enrolledAt: unknown;
  grantedByAdminUid?: string;
  revokedAt?: unknown;
  revokedByAdminUid?: string;
  notes?: string;
  updatedAt: unknown;
}

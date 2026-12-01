import {
  ExamCommission,
  ExamStage,
  PyqVerificationStatus,
  QuestionDifficulty,
  QuestionFormat,
  QuestionLanguage,
} from '../../types/academic';

export interface CuratedPyqRecord {
  id: string;
  targetSubjectTitle: string;
  targetTopicTitles: string[];
  questionType: 'pyq';
  questionFormat: QuestionFormat;
  examCommission: ExamCommission;
  stage: ExamStage;
  stem: string;
  options: string[];
  correctOptionIndex: number;
  explanation: string;
  difficulty: QuestionDifficulty;
  examName: string;
  examYear: number;
  paperName: string;
  paperNumber: string;
  language: QuestionLanguage;
  recruitingAuthority: string;
  recruitmentName: string;
  marks?: number;
  wordLimit?: number;
  questionNumber: string;
  modelAnswer?: string;
  sourceReference: string;
  officialPaperUrl: string;
  answerKeySource: string;
  verificationStatus: PyqVerificationStatus;
  disputeOrDeletionNote?: string;
  isDeletedQuestion?: boolean;
  isVerified: boolean;
  isPublished: boolean;
}

export interface CuratedPyqPaperSummary {
  paperId: string;
  phase: 1 | 2 | 3 | 4 | 5;
  examName: string;
  examYear: number;
  stage: ExamStage;
  paperName: string;
  paperNumber: string;
  recruitingAuthority: string;
  recruitmentName: string;
  totalQuestionsInOfficialPaper: number;
  extractedCount: number;
  verifiedPublishedCount: number;
  deletedInFinalKeyCount: number;
  pendingVerificationCount: number;
  omittedDiagramOrUnreadableCount: number;
  omissionNote?: string;
  officialPaperUrl: string;
  answerKeySource: string;
  verificationStatus: PyqVerificationStatus;
}

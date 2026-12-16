import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AdminRoute, StudentRoute } from './components/ui/ProtectedRoute';
import { AuthProvider } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';

// Public Pages
import { LandingPage } from './pages/public/LandingPage';
import { LoginPage } from './pages/public/LoginPage';
import { PublicCoursePreviewPage } from './pages/public/PublicCoursePreviewPage';
import { RegisterPage } from './pages/public/RegisterPage';
import { VerifyEmailPage } from './pages/public/VerifyEmailPage';

// Student Pages
import { AnnouncementsPage } from './pages/student/AnnouncementsPage';
import { AttemptHistoryPage } from './pages/student/AttemptHistoryPage';
import { BatchDetailsPage } from './pages/student/BatchDetailsPage';
import { BookmarksPage } from './pages/student/BookmarksPage';
import { CourseDetailPage } from './pages/student/CourseDetailPage';
import { LearningProgressPage } from './pages/student/LearningProgressPage';
import { MyCoursesPage } from './pages/student/MyCoursesPage';
import { StudentBatchesPage } from './pages/student/StudentBatchesPage';
import { StudentDashboardPage } from './pages/student/StudentDashboardPage';
import { StudentProfilePage } from './pages/student/StudentProfilePage';
import { SyllabusNavigatorPage } from './pages/student/SyllabusNavigatorPage';
import { StudentSubjectTopicsPage } from './pages/student/StudentSubjectTopicsPage';
import { StudentTopicDetailPage } from './pages/student/StudentTopicDetailPage';
import { StudentTopicsPage } from './pages/student/StudentTopicsPage';
import { TestRunnerPage } from './pages/student/TestRunnerPage';
import { TestsListPage } from './pages/student/TestsListPage';
import { UkpscSyllabusPage } from './pages/student/UkpscSyllabusPage';

// Admin Pages
import { AdminAnnouncementsPage } from './pages/admin/AdminAnnouncementsPage';
import { AdminBatchManagementPage } from './pages/admin/AdminBatchManagementPage';
import { AdminCoursesPage } from './pages/admin/AdminCoursesPage';
import { AdminCurrentAffairsPage } from './pages/admin/AdminCurrentAffairsPage';
import { AdminExaminationsPage } from './pages/admin/AdminExaminationsPage';
import { AdminImportExportPage } from './pages/admin/AdminImportExportPage';
import { AdminOverviewPage } from './pages/admin/AdminOverviewPage';
import { AdminQuestionBankPage } from './pages/admin/AdminQuestionBankPage';
import { AdminSettingsPage } from './pages/admin/AdminSettingsPage';
import { AdminStudentsPage } from './pages/admin/AdminStudentsPage';
import { AdminStudyMaterialsPage } from './pages/admin/AdminStudyMaterialsPage';
import { AdminSubjectsPage } from './pages/admin/AdminSubjectsPage';
import { AdminSyllabiPage } from './pages/admin/AdminSyllabiPage';
import { AdminTestsPage } from './pages/admin/AdminTestsPage';
import { AdminTopicsPage } from './pages/admin/AdminTopicsPage';
import { AdminUnitsChaptersPage } from './pages/admin/AdminUnitsChaptersPage';

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              {/* Public Routes */}
              <Route path="/" element={<LandingPage />} />
              <Route path="/courses/:courseId" element={<PublicCoursePreviewPage />} />
              <Route path="/batches/:batchId" element={<BatchDetailsPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/verify-email" element={<VerifyEmailPage />} />

              {/* Student Application Routes */}
              <Route path="/student" element={<Navigate to="/student/dashboard" replace />} />
              <Route path="/student/dashboard" element={<StudentRoute><StudentDashboardPage /></StudentRoute>} />
              <Route path="/student/batches" element={<StudentRoute><StudentBatchesPage /></StudentRoute>} />
              <Route path="/student/batches/:batchId" element={<StudentRoute><BatchDetailsPage /></StudentRoute>} />
              <Route path="/student/courses" element={<StudentRoute><MyCoursesPage /></StudentRoute>} />
              <Route path="/student/govt-jobs" element={<StudentRoute><MyCoursesPage /></StudentRoute>} />
              <Route path="/student/catalogue" element={<Navigate to="/student/courses" replace />} />
              <Route path="/courses/:courseId/syllabus" element={<StudentRoute><UkpscSyllabusPage /></StudentRoute>} />
              <Route path="/student/courses/:courseId" element={<StudentRoute><CourseDetailPage /></StudentRoute>} />
              <Route path="/student/courses/:courseId/syllabus" element={<StudentRoute><UkpscSyllabusPage /></StudentRoute>} />
              <Route path="/student/courses/:courseId/subjects/:subjectId" element={<StudentRoute><StudentSubjectTopicsPage /></StudentRoute>} />
              <Route path="/student/courses/:courseId/subjects/:subjectId/topics/:topicId" element={<StudentRoute><StudentTopicDetailPage /></StudentRoute>} />
              <Route path="/student/ukpsc-syllabus" element={<StudentRoute><UkpscSyllabusPage /></StudentRoute>} />
              <Route path="/student/syllabus" element={<StudentRoute><SyllabusNavigatorPage /></StudentRoute>} />
              <Route path="/student/syllabus/:subjectId" element={<StudentRoute><StudentSubjectTopicsPage /></StudentRoute>} />
              <Route path="/student/syllabus/:subjectId/topics/:topicId" element={<StudentRoute><StudentTopicDetailPage /></StudentRoute>} />
              <Route path="/student/topics" element={<StudentRoute><StudentTopicsPage /></StudentRoute>} />
              <Route path="/student/topics/:topicId" element={<StudentRoute><StudentTopicDetailPage /></StudentRoute>} />
              <Route path="/student/materials" element={<Navigate to="/student/syllabus" replace />} />
              <Route path="/student/practice" element={<Navigate to="/student/materials" replace />} />
              <Route path="/student/tests" element={<StudentRoute><TestsListPage /></StudentRoute>} />
              <Route path="/student/tests/:testId" element={<StudentRoute><TestRunnerPage /></StudentRoute>} />
              <Route path="/student/bookmarks" element={<StudentRoute><BookmarksPage /></StudentRoute>} />
              <Route path="/student/progress" element={<StudentRoute><LearningProgressPage /></StudentRoute>} />
              <Route path="/student/attempts" element={<StudentRoute><AttemptHistoryPage /></StudentRoute>} />
              <Route path="/student/announcements" element={<StudentRoute><AnnouncementsPage /></StudentRoute>} />
              <Route path="/student/profile" element={<StudentRoute><StudentProfilePage /></StudentRoute>} />

              {/* Protected Admin Workspace Routes */}
              <Route path="/admin" element={<Navigate to="/admin/overview" replace />} />
              <Route path="/admin/overview" element={<AdminRoute><AdminOverviewPage /></AdminRoute>} />
              <Route path="/admin/batches" element={<AdminRoute><AdminBatchManagementPage /></AdminRoute>} />
              <Route path="/admin/students" element={<AdminRoute><AdminStudentsPage /></AdminRoute>} />
              <Route path="/admin/examinations" element={<AdminRoute><AdminExaminationsPage /></AdminRoute>} />
              <Route path="/admin/courses" element={<AdminRoute><AdminCoursesPage /></AdminRoute>} />
              <Route path="/admin/syllabi" element={<AdminRoute><AdminSyllabiPage /></AdminRoute>} />
              <Route path="/admin/subjects" element={<AdminRoute><AdminSubjectsPage /></AdminRoute>} />
              <Route path="/admin/units-chapters" element={<AdminRoute><AdminUnitsChaptersPage /></AdminRoute>} />
              <Route path="/admin/topics" element={<AdminRoute><AdminTopicsPage /></AdminRoute>} />
              <Route path="/admin/materials" element={<AdminRoute><AdminStudyMaterialsPage /></AdminRoute>} />
              <Route path="/admin/questions" element={<AdminRoute><AdminQuestionBankPage defaultType="mcq" /></AdminRoute>} />
              <Route path="/admin/tests" element={<AdminRoute><AdminTestsPage /></AdminRoute>} />
              <Route path="/admin/pyq" element={<AdminRoute><AdminQuestionBankPage defaultType="pyq" /></AdminRoute>} />
              <Route path="/admin/bulk-import" element={<AdminRoute><AdminQuestionBankPage defaultType="pyq" initialTab="bulk" /></AdminRoute>} />
              <Route path="/admin/current-affairs" element={<AdminRoute><AdminCurrentAffairsPage /></AdminRoute>} />
              <Route path="/admin/announcements" element={<AdminRoute><AdminAnnouncementsPage /></AdminRoute>} />
              <Route path="/admin/import-export" element={<AdminRoute><AdminImportExportPage /></AdminRoute>} />
              <Route path="/admin/settings" element={<AdminRoute><AdminSettingsPage /></AdminRoute>} />

              {/* Fallback */}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

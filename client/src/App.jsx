import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ProtectedRoute } from './routes/ProtectedRoute';
import { RoleBasedRoute } from './routes/RoleBasedRoute';
import { Layout } from './components/layout/Layout';

// Pages
import { LoginPage } from './pages/auth/LoginPage';
import { SuperAdminDashboard } from './pages/superAdmin/SuperAdminDashboard';
import { InstitutionsList } from './pages/superAdmin/InstitutionsList';
import { AdminDashboard } from './pages/admin/AdminDashboard';
import { InstitutionProfile } from './pages/admin/InstitutionProfile';
import { DepartmentsList } from './pages/admin/DepartmentsList';
import { FacultyList } from './pages/admin/FacultyList';
import { StudentsList } from './pages/admin/StudentsList';
import { AuditLogs } from './pages/admin/AuditLogs';
import { FacultyDashboard } from './pages/faculty/FacultyDashboard';
import { StudentDashboard } from './pages/student/StudentDashboard';
import { ProfilePage } from './pages/ProfilePage';
import { AcademicManagement, AcademicStructureOverview } from './pages/academic/AcademicManagement';
import { SemesterManagement } from './pages/academic/SemesterManagement';
import { SemesterDetails } from './pages/academic/SemesterDetails';
import SubjectManagement from './pages/academic/SubjectManagement';
import { AcademicActivityPage } from './pages/academic/AcademicActivityPage';
import { StudentAcademicActivityPage } from './pages/academic/StudentAcademicActivityPage';
import { FacultyAcademicActivityPage } from './pages/academic/FacultyAcademicActivityPage';
import { AttendancePage } from './pages/academic/AttendancePage';
import { AssessmentPage } from './pages/academic/AssessmentPage';
import { ParticipationPage } from './pages/academic/ParticipationPage';
import { PublicAcademicRecordVerification } from './pages/public/PublicAcademicRecordVerification';
import { PublicStudentVerification } from './pages/public/PublicStudentVerification';
import { PublicStudentAttendance } from './pages/public/PublicStudentAttendance';
import { PublicStudentAssessments } from './pages/public/PublicStudentAssessments';
import { AllocationManagement } from './pages/admin/AllocationManagement';
import { RoomManagement } from './pages/admin/RoomManagement';
import { TimetableManagement } from './pages/admin/TimetableManagement';
import { FacultyTimetable } from './pages/faculty/FacultyTimetable';
import { StudentTimetable } from './pages/student/StudentTimetable';
import { MLComparisonPage } from './pages/admin/MLComparisonPage';

const RootRedirect = () => {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;

  const routes = {
    SUPER_ADMIN: '/super-admin/dashboard',
    INSTITUTION_ADMIN: '/admin/dashboard',
    FACULTY: '/faculty/dashboard',
    STUDENT: '/student/dashboard'
  };

  return <Navigate to={routes[user.role] || '/login'} replace />;
};

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Public Login Route */}
          <Route path="/login" element={<LoginPage />} />

          {/* Root Redirector */}
          <Route path="/" element={<RootRedirect />} />

          <Route path="/verify/academic-record/:token" element={<PublicAcademicRecordVerification />} />
          <Route path="/verify/student/:studentPublicId" element={<PublicStudentVerification />} />
          <Route path="/verify/student/:studentPublicId/attendance" element={<PublicStudentAttendance />} />
          <Route path="/verify/student/:studentPublicId/assessments" element={<PublicStudentAssessments />} />
          <Route path="/verify/passport/:token" element={<PublicStudentVerification />} />
          <Route path="/verify/passport/:token/attendance" element={<PublicStudentAttendance />} />
          <Route path="/verify/passport/:token/assessments" element={<PublicStudentAssessments />} />
          {/* Protected Application Routes */}
          <Route
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            {/* SUPER ADMIN ROUTES */}
            <Route
              path="/super-admin/dashboard"
              element={
                <RoleBasedRoute allowedRoles={['SUPER_ADMIN']}>
                  <SuperAdminDashboard />
                </RoleBasedRoute>
              }
            />
            <Route
              path="/super-admin/institutions"
              element={
                <RoleBasedRoute allowedRoles={['SUPER_ADMIN']}>
                  <InstitutionsList />
                </RoleBasedRoute>
              }
            />
            <Route
              path="/super-admin/users"
              element={
                <RoleBasedRoute allowedRoles={['SUPER_ADMIN']}>
                  <FacultyList />
                </RoleBasedRoute>
              }
            />
            <Route
              path="/super-admin/activity"
              element={
                <RoleBasedRoute allowedRoles={['SUPER_ADMIN']}>
                  <AuditLogs />
                </RoleBasedRoute>
              }
            />
            <Route
              path="/super-admin/settings"
              element={
                <RoleBasedRoute allowedRoles={['SUPER_ADMIN']}>
                  <ProfilePage />
                </RoleBasedRoute>
              }
            />
            <Route
              path="/super-admin/profile"
              element={
                <RoleBasedRoute allowedRoles={['SUPER_ADMIN']}>
                  <ProfilePage />
                </RoleBasedRoute>
              }
            />
            <Route path="/super-admin/academic-structure" element={<RoleBasedRoute allowedRoles={['SUPER_ADMIN']}><AcademicStructureOverview /></RoleBasedRoute>} />
            <Route path="/super-admin/academic-activity" element={<RoleBasedRoute allowedRoles={['SUPER_ADMIN']}><AcademicActivityPage /></RoleBasedRoute>} />
            <Route path="/super-admin/ml-comparison" element={<RoleBasedRoute allowedRoles={['SUPER_ADMIN']}><MLComparisonPage /></RoleBasedRoute>} />

            {/* INSTITUTION ADMIN ROUTES */}
            <Route
              path="/admin/dashboard"
              element={
                <RoleBasedRoute allowedRoles={['INSTITUTION_ADMIN']}>
                  <AdminDashboard />
                </RoleBasedRoute>
              }
            />
            <Route
              path="/admin/institution"
              element={
                <RoleBasedRoute allowedRoles={['INSTITUTION_ADMIN']}>
                  <InstitutionProfile />
                </RoleBasedRoute>
              }
            />
            <Route
              path="/admin/departments"
              element={
                <RoleBasedRoute allowedRoles={['INSTITUTION_ADMIN']}>
                  <DepartmentsList />
                </RoleBasedRoute>
              }
            />
            <Route
              path="/admin/faculty"
              element={
                <RoleBasedRoute allowedRoles={['INSTITUTION_ADMIN']}>
                  <FacultyList />
                </RoleBasedRoute>
              }
            />
            <Route
              path="/admin/students"
              element={
                <RoleBasedRoute allowedRoles={['INSTITUTION_ADMIN']}>
                  <StudentsList />
                </RoleBasedRoute>
              }
            />
            <Route
              path="/admin/activity"
              element={
                <RoleBasedRoute allowedRoles={['INSTITUTION_ADMIN']}>
                  <AuditLogs />
                </RoleBasedRoute>
              }
            />
            <Route
              path="/admin/profile"
              element={
                <RoleBasedRoute allowedRoles={['INSTITUTION_ADMIN']}>
                  <ProfilePage />
                </RoleBasedRoute>
              }
            />
            <Route path="/admin/academic-structure" element={<RoleBasedRoute allowedRoles={['INSTITUTION_ADMIN', 'SUPER_ADMIN']}><AcademicStructureOverview /></RoleBasedRoute>} />
            <Route path="/admin/allocation" element={<RoleBasedRoute allowedRoles={['INSTITUTION_ADMIN', 'SUPER_ADMIN']}><AllocationManagement /></RoleBasedRoute>} />
            <Route path="/admin/rooms" element={<RoleBasedRoute allowedRoles={['INSTITUTION_ADMIN', 'SUPER_ADMIN']}><RoomManagement /></RoleBasedRoute>} />
            <Route path="/admin/timetable" element={<RoleBasedRoute allowedRoles={['INSTITUTION_ADMIN', 'SUPER_ADMIN']}><TimetableManagement /></RoleBasedRoute>} />
            <Route path="/admin/semesters" element={<RoleBasedRoute allowedRoles={['INSTITUTION_ADMIN', 'SUPER_ADMIN']}><SemesterManagement /></RoleBasedRoute>} />
            <Route path="/admin/semesters/:semesterId" element={<RoleBasedRoute allowedRoles={['INSTITUTION_ADMIN', 'SUPER_ADMIN']}><SemesterDetails /></RoleBasedRoute>} />
            {Object.entries({ departments: 'departments', programs: 'programs', academicYears: 'academic-years', sections: 'sections', facultyAssignments: 'faculty-assignments', studentEnrollments: 'student-enrollments' }).map(([resource, path]) => <Route key={path} path={`/admin/${path}`} element={<RoleBasedRoute allowedRoles={['INSTITUTION_ADMIN', 'SUPER_ADMIN']}><AcademicManagement resource={resource} /></RoleBasedRoute>} />)}
            <Route path="/admin/subjects" element={<RoleBasedRoute allowedRoles={['INSTITUTION_ADMIN', 'SUPER_ADMIN']}><SubjectManagement /></RoleBasedRoute>} />
            {['academic-activity', 'academic-records'].map((path) => <Route key={path} path={`/admin/${path}`} element={<RoleBasedRoute allowedRoles={['INSTITUTION_ADMIN']}><AcademicActivityPage /></RoleBasedRoute>} />)}
            <Route path="/admin/participation" element={<RoleBasedRoute allowedRoles={['INSTITUTION_ADMIN']}><ParticipationPage /></RoleBasedRoute>} />
            <Route path="/admin/assessments" element={<RoleBasedRoute allowedRoles={['INSTITUTION_ADMIN']}><AssessmentPage /></RoleBasedRoute>} />
            <Route path="/admin/assessment-results" element={<RoleBasedRoute allowedRoles={['INSTITUTION_ADMIN']}><AssessmentPage resultsMode /></RoleBasedRoute>} />
            <Route path="/admin/attendance" element={<RoleBasedRoute allowedRoles={['INSTITUTION_ADMIN']}><AttendancePage /></RoleBasedRoute>} />
            <Route path="/admin/ml-comparison" element={<RoleBasedRoute allowedRoles={['INSTITUTION_ADMIN', 'SUPER_ADMIN']}><MLComparisonPage /></RoleBasedRoute>} />

            {/* FACULTY ROUTES */}
            <Route
              path="/faculty/dashboard"
              element={
                <RoleBasedRoute allowedRoles={['FACULTY']}>
                  <FacultyDashboard />
                </RoleBasedRoute>
              }
            />
            <Route
              path="/faculty/profile"
              element={
                <RoleBasedRoute allowedRoles={['FACULTY']}>
                  <ProfilePage />
                </RoleBasedRoute>
              }
            />
            <Route path="/faculty/academic-structure" element={<RoleBasedRoute allowedRoles={['FACULTY']}><AcademicStructureOverview /></RoleBasedRoute>} />
            <Route path="/faculty/my-assignments" element={<RoleBasedRoute allowedRoles={['FACULTY']}><AcademicManagement resource="facultyAssignments" /></RoleBasedRoute>} />
            <Route path="/faculty/my-sections" element={<RoleBasedRoute allowedRoles={['FACULTY']}><AcademicManagement resource="sections" /></RoleBasedRoute>} />
            <Route path="/faculty/academic-activity" element={<RoleBasedRoute allowedRoles={['FACULTY']}><FacultyAcademicActivityPage /></RoleBasedRoute>} />
            <Route path="/faculty/academic-records" element={<RoleBasedRoute allowedRoles={['FACULTY']}><AcademicActivityPage /></RoleBasedRoute>} />
            <Route path="/faculty/participation" element={<RoleBasedRoute allowedRoles={['FACULTY']}><ParticipationPage /></RoleBasedRoute>} />
            <Route path="/faculty/assessments" element={<RoleBasedRoute allowedRoles={['FACULTY']}><AssessmentPage /></RoleBasedRoute>} />
            <Route path="/faculty/assessment-results" element={<RoleBasedRoute allowedRoles={['FACULTY']}><AssessmentPage resultsMode /></RoleBasedRoute>} />
            <Route path="/faculty/attendance" element={<RoleBasedRoute allowedRoles={['FACULTY']}><AttendancePage /></RoleBasedRoute>} />
            <Route path="/faculty/timetable" element={<RoleBasedRoute allowedRoles={['FACULTY']}><FacultyTimetable /></RoleBasedRoute>} />
            <Route path="/faculty/ml-comparison" element={<RoleBasedRoute allowedRoles={['FACULTY']}><MLComparisonPage /></RoleBasedRoute>} />

            {/* STUDENT ROUTES */}
            <Route
              path="/student/dashboard"
              element={
                <RoleBasedRoute allowedRoles={['STUDENT']}>
                  <StudentDashboard />
                </RoleBasedRoute>
              }
            />
            <Route
              path="/student/profile"
              element={
                <RoleBasedRoute allowedRoles={['STUDENT']}>
                  <ProfilePage />
                </RoleBasedRoute>
              }
            />
            <Route path="/student/academic-structure" element={<RoleBasedRoute allowedRoles={['STUDENT']}><AcademicStructureOverview /></RoleBasedRoute>} />
            <Route path="/student/my-enrollment" element={<RoleBasedRoute allowedRoles={['STUDENT']}><AcademicManagement resource="studentEnrollments" /></RoleBasedRoute>} />
            {['academic-activity', 'academic-records'].map((path) => <Route key={path} path={`/student/${path}`} element={<RoleBasedRoute allowedRoles={['STUDENT']}><StudentAcademicActivityPage /></RoleBasedRoute>} />)}
            <Route path="/student/participation" element={<RoleBasedRoute allowedRoles={['STUDENT']}><ParticipationPage /></RoleBasedRoute>} />
            <Route path="/student/assessments" element={<RoleBasedRoute allowedRoles={['STUDENT']}><AssessmentPage /></RoleBasedRoute>} />
            <Route path="/student/results" element={<RoleBasedRoute allowedRoles={['STUDENT']}><AssessmentPage resultsMode /></RoleBasedRoute>} />
            <Route path="/student/attendance" element={<RoleBasedRoute allowedRoles={['STUDENT']}><AttendancePage /></RoleBasedRoute>} />
            <Route path="/student/timetable" element={<RoleBasedRoute allowedRoles={['STUDENT']}><StudentTimetable /></RoleBasedRoute>} />
          </Route>

          {/* Fallback redirect */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

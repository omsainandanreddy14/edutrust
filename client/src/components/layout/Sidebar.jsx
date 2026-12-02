import React from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import {
  LayoutDashboard,
  Building2,
  Users,
  GraduationCap,
  BookOpen,
  ClipboardList,
  Activity,
  Settings,
  User,
  LogOut,
  ShieldAlert,
  FileCheck,
  GitCompare,
  TrendingUp,
  Award,
  Layers,
  Sparkles,
  ChevronDown,
  ChevronRight,
  Calendar,
  LayoutGrid,
  UserCheck
} from 'lucide-react';

export const Sidebar = () => {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  if (!user) return null;

  const role = user.role;
  const academicPaths = [
    '/admin/academic-structure',
    '/admin/departments',
    '/admin/programs',
    '/admin/academic-years',
    '/admin/semesters',
    '/admin/sections',
    '/admin/subjects',
    '/admin/faculty-assignments',
    '/admin/student-enrollments'
    ,'/admin/allocation'
  ];
  const isAcademicPage = academicPaths.includes(location.pathname);
  const [academicOpen, setAcademicOpen] = useState(isAcademicPage);

  useEffect(() => {
    if (isAcademicPage) setAcademicOpen(true);
  }, [isAcademicPage]);

  const superAdminNav = [
    { label: 'Dashboard', path: '/super-admin/dashboard', icon: LayoutDashboard },
    { label: 'Institutions', path: '/super-admin/institutions', icon: Building2 },
    { label: 'Academic Structure', path: '/super-admin/academic-structure', icon: Layers },
    { label: 'ML Comparison', path: '/super-admin/ml-comparison', icon: GitCompare },
    { label: 'Users', path: '/super-admin/users', icon: Users },
    { label: 'System Activity', path: '/super-admin/activity', icon: Activity },
    { label: 'Settings', path: '/super-admin/settings', icon: Settings },
    { label: 'Profile', path: '/super-admin/profile', icon: User }
  ];

  const adminNav = [
    { label: 'Dashboard', path: '/admin/dashboard', icon: LayoutDashboard },
    { label: 'Institution Profile', path: '/admin/institution', icon: Building2 },
    { label: 'Faculty', path: '/admin/faculty', icon: GraduationCap },
    { label: 'Students', path: '/admin/students', icon: BookOpen },
    { label: 'Academic Activity', path: '/admin/academic-activity', icon: Activity },
    { label: 'Attendance', path: '/admin/attendance', icon: Calendar },
    { label: 'Assessments', path: '/admin/assessments', icon: FileCheck },
    { label: 'Assessment Results', path: '/admin/assessment-results', icon: ClipboardList },
    { label: 'Participation', path: '/admin/participation', icon: UserCheck },
    { label: 'Academic Records', path: '/admin/academic-records', icon: FileCheck },
    { label: 'ML Comparison', path: '/admin/ml-comparison', icon: GitCompare },
    { label: 'Activity Audit', path: '/admin/activity', icon: Activity },
    { label: 'Profile', path: '/admin/profile', icon: User }
  ];

  const academicNav = [
    { label: 'Academic Structure', path: '/admin/academic-structure', icon: BookOpen },
    { label: 'Departments', path: '/admin/departments', icon: Building2 },
    { label: 'Programs', path: '/admin/programs', icon: Layers },
    { label: 'Academic Years', path: '/admin/academic-years', icon: Calendar },
    { label: 'Semesters', path: '/admin/semesters', icon: ClipboardList },
    { label: 'Sections', path: '/admin/sections', icon: LayoutGrid },
    { label: 'Subjects', path: '/admin/subjects', icon: BookOpen },
    { label: 'Faculty Assignments', path: '/admin/faculty-assignments', icon: UserCheck },
    { label: 'Student Enrollments', path: '/admin/student-enrollments', icon: Users }
    ,{ label: 'Academic Allocation', path: '/admin/allocation', icon: ClipboardList }
    ,{ label: 'Rooms', path: '/admin/rooms', icon: Building2 }
    ,{ label: 'Timetable', path: '/admin/timetable', icon: Calendar }
  ];

  const adminFutureNav = [
    { label: 'Cryptographic Verification', icon: ShieldAlert },
    { label: 'Schedule Conflicts AI', icon: GitCompare },
    { label: 'Predictive Analytics', icon: TrendingUp }
  ];

  const facultyNav = [
    { label: 'Dashboard', path: '/faculty/dashboard', icon: LayoutDashboard },
    { label: 'Academic Structure', path: '/faculty/academic-structure', icon: BookOpen },
    { label: 'My Assignments', path: '/faculty/my-assignments', icon: ClipboardList },
    { label: 'My Sections', path: '/faculty/my-sections', icon: LayoutGrid },
    { label: 'Academic Activity', path: '/faculty/academic-activity', icon: Activity },
    { label: 'Attendance', path: '/faculty/attendance', icon: Calendar },
    { label: 'Timetable', path: '/faculty/timetable', icon: Calendar },
    { label: 'Assessments', path: '/faculty/assessments', icon: FileCheck },
    { label: 'Assessment Results', path: '/faculty/assessment-results', icon: ClipboardList },
    { label: 'Participation', path: '/faculty/participation', icon: UserCheck },
    { label: 'ML Comparison', path: '/faculty/ml-comparison', icon: GitCompare },
    { label: 'Profile', path: '/faculty/profile', icon: User }
  ];

  const facultyFutureNav = [
    { label: 'Offline Sync Capture', icon: Layers },
    { label: 'Timetable Conflicts', icon: GitCompare }
  ];

  const studentNav = [
    { label: 'Dashboard', path: '/student/dashboard', icon: LayoutDashboard },
    { label: 'Academic Structure', path: '/student/academic-structure', icon: BookOpen },
    { label: 'My Enrollment', path: '/student/my-enrollment', icon: ClipboardList },
    { label: 'Academic Activity', path: '/student/academic-activity', icon: Activity },
    { label: 'Attendance', path: '/student/attendance', icon: Calendar },
    { label: 'Timetable', path: '/student/timetable', icon: Calendar },
    { label: 'Assessments', path: '/student/assessments', icon: FileCheck },
    { label: 'Assessment Results', path: '/student/results', icon: ClipboardList },
    { label: 'Participation', path: '/student/participation', icon: UserCheck },
    { label: 'Academic Records', path: '/student/academic-records', icon: FileCheck },
    { label: 'Profile', path: '/student/profile', icon: User }
  ];

  const studentFutureNav = [
    { label: 'Blockchain Certificates', icon: Award },
    { label: 'Credential Provenance', icon: Sparkles }
  ];

  let currentNav = [];
  let currentFutureNav = [];

  if (role === 'SUPER_ADMIN') currentNav = superAdminNav;
  if (role === 'INSTITUTION_ADMIN') {
    currentNav = adminNav;
    currentFutureNav = adminFutureNav;
  }
  if (role === 'FACULTY') {
    currentNav = facultyNav;
    currentFutureNav = facultyFutureNav;
  }
  if (role === 'STUDENT') {
    currentNav = studentNav;
    currentFutureNav = studentFutureNav;
  }

  return (
    <aside className="w-64 bg-slate-900 border-r border-slate-800/80 flex flex-col justify-between shrink-0 min-h-screen">
      <div>
        {/* Brand Logo Header */}
        <div className="p-5 border-b border-slate-800/80 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-brand-600 to-indigo-500 flex items-center justify-center font-extrabold text-white text-lg shadow-lg shadow-brand-500/20">
            ET
          </div>
          <div>
            <h1 className="font-extrabold text-base tracking-tight bg-gradient-to-r from-white to-slate-400 bg-clip-text text-transparent">
              EduTrust
            </h1>
            <p className="text-[10px] font-semibold text-brand-400 uppercase tracking-wider">
              {role === 'SUPER_ADMIN' ? 'Global Platform' : 'HEI Portal'}
            </p>
          </div>
        </div>

        {/* Navigation Items */}
        <div className="p-3 space-y-1">
          <div className="px-3 py-2 text-[10px] font-bold text-slate-500 uppercase tracking-widest">
            Main Menu
          </div>
          {currentNav.map((item, index) => {
            const Icon = item.icon;
            return (
              <React.Fragment key={item.path}>
                <NavLink
                  to={item.path}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
                      isActive
                        ? 'bg-brand-600/20 text-brand-300 border border-brand-500/30 shadow-sm'
                        : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60'
                    }`
                  }
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </NavLink>

                {role === 'INSTITUTION_ADMIN' && index === 1 && (
                  <div className="space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        if (!isAcademicPage) setAcademicOpen((open) => !open);
                      }}
                      aria-expanded={academicOpen}
                      aria-controls="academic-management-links"
                      className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-slate-300 hover:text-slate-100 hover:bg-slate-800/60 transition-all"
                    >
                      <span className="flex items-center gap-3">
                        <Layers className="w-4 h-4" />
                        <span>Academic Management</span>
                      </span>
                      {academicOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                    </button>
                    {academicOpen && (
                      <div id="academic-management-links" className="ml-3 space-y-1 border-l border-slate-800 pl-2">
                        {academicNav.map((academicItem) => {
                          const AcademicIcon = academicItem.icon;
                          return (
                            <NavLink
                              key={academicItem.path}
                              to={academicItem.path}
                              className={({ isActive }) =>
                                `flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-all ${
                                  isActive
                                    ? 'bg-brand-600/20 text-brand-300 border border-brand-500/30 shadow-sm'
                                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60'
                                }`
                              }
                            >
                              <AcademicIcon className="w-3.5 h-3.5" />
                              <span>{academicItem.label}</span>
                            </NavLink>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </React.Fragment>
            );
          })}

          {/* Future Module Placeholders */}
          {currentFutureNav.length > 0 && (
            <div className="mt-6 pt-4 border-t border-slate-800/60 space-y-1">
              <div className="px-3 py-1.5 flex items-center justify-between text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                <span>Future Modules</span>
                <span className="text-[9px] bg-slate-800 text-slate-400 px-1.5 py-0.5 rounded">Upcoming</span>
              </div>
              {currentFutureNav.map((item, idx) => {
                const Icon = item.icon;
                return (
                  <div
                    key={idx}
                    className="flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium text-slate-600 opacity-60 cursor-not-allowed group"
                    title="Module 2+ Academic & Blockchain Feature"
                  >
                    <div className="flex items-center gap-3">
                      <Icon className="w-4 h-4 text-slate-600" />
                      <span>{item.label}</span>
                    </div>
                    <span className="text-[9px] font-mono text-slate-600 bg-slate-800/40 px-1 rounded">Module 2+</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* User Info & Logout Button */}
      <div className="p-3 border-t border-slate-800/80 bg-slate-950/40">
        <div className="flex items-center gap-3 p-2 rounded-lg bg-slate-800/40 mb-2">
          <div className="w-8 h-8 rounded-full bg-brand-600/30 text-brand-300 flex items-center justify-center font-bold text-xs border border-brand-500/20">
            {user.fullName ? user.fullName.charAt(0).toUpperCase() : 'U'}
          </div>
          <div className="overflow-hidden">
            <p className="text-xs font-semibold text-slate-200 truncate">{user.fullName}</p>
            <p className="text-[10px] text-slate-400 truncate">{user.email}</p>
          </div>
        </div>
        <button
          onClick={handleLogout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-rose-400 hover:bg-rose-500/10 hover:text-rose-300 border border-transparent hover:border-rose-500/20 transition"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out</span>
        </button>
      </div>
    </aside>
  );
};

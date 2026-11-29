import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Card } from '../../components/common/Card';
import { StatusBadge, RoleBadge } from '../../components/common/Badge';
import { BookOpen, Building2, User, Award, ShieldCheck, Sparkles, FileText } from 'lucide-react';
import api from '../../services/api';
import { StudentAcademicHistory } from '../../components/academic/StudentAcademicHistory';
import { EarlyWarnings } from '../../components/earlyWarning/EarlyWarnings';
import { SubjectShortages } from '../../components/earlyWarning/SubjectShortages';
import { AttendanceRecovery } from '../../components/earlyWarning/AttendanceRecovery';
import { AttendanceTrend } from '../../components/earlyWarning/AttendanceTrend';
import { AcademicPerformanceAlerts } from '../../components/earlyWarning/AcademicPerformanceAlerts';
import { Recommendations } from '../../components/earlyWarning/Recommendations';
import { WarningHistory } from '../../components/earlyWarning/WarningHistory';

export const StudentDashboard = () => {
  const { user, updateUser } = useAuth();
  const [allocation, setAllocation] = useState({ enrollments: [], assignments: [] });
  const [warnings, setWarnings] = useState([]);
  const [recommendations, setRecommendations] = useState([]);
  const [riskAssessment, setRiskAssessment] = useState(null);
  const [warningsLoading, setWarningsLoading] = useState(true);

  useEffect(() => {
    // Populate full user metadata if not already present
    if (user && (!user.institutionId?.name || !user.departmentId?.name)) {
      api.get('/auth/me').then((res) => {
        if (res.data?.success && res.data?.data) {
          updateUser(res.data.data);
        }
      }).catch(() => {});
    }

    api.get('/allocation/mine')
      .then((response) => setAllocation(response.data.data || { enrollments: [], assignments: [] }))
      .catch(() => {});

    api.get('/warnings/me')
      .then((res) => {
        if (res.data.success) {
          setWarnings(res.data.data || []);
          setRecommendations(res.data.recommendations || []);
          setRiskAssessment(res.data.riskAssessment || null);
        }
      })
      .catch((err) => console.error('Failed to load student warnings:', err))
      .finally(() => setWarningsLoading(false));
  }, []);

  const handleWarningAcknowledge = (warningId, updatedWarning) => {
    setWarnings((prev) =>
      prev.map((w) => (w._id === warningId ? updatedWarning : w))
    );
  };

  if (!user) return null;

  const futureFeatures = [
    { name: 'Cryptographic Certificates', desc: 'Module 5: Tamper-evident verifiable graduation certificates', icon: Award },
    { name: 'Blockchain Provenance', desc: 'Module 5: Decentralized academic record verification', icon: ShieldCheck },
    { name: 'Internship & Career Portal', desc: 'Integrated institutional placement & career tracking', icon: Sparkles }
  ];

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <h1 className="text-2xl font-black text-slate-100 tracking-tight">Student Portal</h1>
          <p className="text-xs text-slate-400 mt-1">Welcome, {user.fullName}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {riskAssessment?.riskLevel && riskAssessment.riskLevel !== 'NOT_EVALUATED' && riskAssessment.riskLevel !== 'INSUFFICIENT_DATA' && (
            <span
              className={`text-xs font-mono font-bold px-3 py-1 rounded-lg border ${
                riskAssessment.riskLevel === 'HIGH'
                  ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                  : riskAssessment.riskLevel === 'MEDIUM'
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
              }`}
            >
              Predicted Risk: {riskAssessment.riskLevel}
              {riskAssessment.riskScore !== null && riskAssessment.riskScore !== undefined ? ` (${riskAssessment.riskScore}/100)` : ''}
            </span>
          )}
          <RoleBadge role={user.role} />
        </div>
      </div>

      {/* 1. Academic Early Warning Section (Top Priority) */}
      <EarlyWarnings
        warnings={warnings}
        riskAssessment={riskAssessment}
        onAcknowledge={handleWarningAcknowledge}
        loading={warningsLoading}
      />

      {/* Student Affiliation Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <Card title="Enrolled Institution" subtitle="Tenant Isolation Scope">
          <div className="flex items-center gap-3">
            <div className="p-3 rounded-2xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
              <Building2 className="w-6 h-6" />
            </div>
            <div>
              <h4 className="text-base font-bold text-slate-100">{user.institutionId?.name || 'Academic Institution'}</h4>
              <p className="text-xs text-slate-400">Code: <span className="font-mono text-brand-300 font-bold">{user.institutionId?.code || 'INST'}</span></p>
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-300">
            <span>Department: <span className="font-semibold text-slate-100">{user.departmentId?.name || 'General Academic'}</span></span>
            <StatusBadge status={user.status} />
          </div>
        </Card>

        <Card title="My Profile Credentials" subtitle="Personal details">
          <div className="space-y-2 text-xs text-slate-300">
            <div className="flex justify-between py-1 border-b border-slate-800/60">
              <span className="text-slate-400">Student Name</span>
              <span className="font-semibold">{user.fullName}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-slate-800/60">
              <span className="text-slate-400">Registered Email</span>
              <span className="font-semibold">{user.email}</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-slate-400">Contact Phone</span>
              <span className="font-semibold">{user.phone || 'Not provided'}</span>
            </div>
          </div>
        </Card>
      </div>

      {/* 2. Attendance Recovery and Trends Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <AttendanceRecovery
          recovery={riskAssessment?.attendance?.recoveryCalculation}
          overallAttendance={riskAssessment?.attendance?.overallPercentage}
        />
        <AttendanceTrend
          trend={riskAssessment?.attendance?.trend}
          weeklyHistory={riskAssessment?.attendance?.weeklyHistory}
          consecutiveAbsences={riskAssessment?.attendance?.consecutiveAbsences}
          declinePercentagePoints={riskAssessment?.attendance?.declinePercentagePoints}
        />
      </div>

      {/* 3. Subject Shortages Breakdown */}
      <SubjectShortages subjects={riskAssessment?.attendance?.subjectBreakdown} />

      {/* 4. Academic Performance Alerts */}
      <AcademicPerformanceAlerts academic={riskAssessment?.academic} />

      {/* 5. Personalized Recommendations */}
      <Recommendations recommendations={recommendations} />

      {/* 6. Resolved Warning History */}
      <WarningHistory warnings={warnings} />

      {/* Current Academic Allocation */}
      <Card title="Current academic allocation" subtitle="Subjects and faculty for your active enrollment">
        {allocation.enrollments.length === 0 ? (
          <p className="text-sm text-slate-400">No active enrollment is available.</p>
        ) : (
          <div className="space-y-2 text-sm">
            <p className="text-slate-300">Section: <strong>{allocation.enrollments[0].sectionId?.code}</strong></p>
            {allocation.assignments.map((assignment) => (
              <div key={assignment._id} className="flex justify-between border-b border-slate-800 py-2">
                <span>{assignment.subjectId?.code} — {assignment.subjectId?.name}</span>
                <span className="text-slate-400">{assignment.facultyId?.fullName}</span>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Multi-Semester Academic History & Transcript */}
      <StudentAcademicHistory studentId={user._id || user.id} />

      <div>
        <h3 className="text-sm font-bold text-slate-300 uppercase tracking-wider mb-3">Future Academic Modules</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {futureFeatures.map((feat, idx) => {
            const Icon = feat.icon;
            return (
              <div key={idx} className="rounded-xl bg-slate-900/60 border border-slate-800/80 p-4 space-y-2 opacity-75">
                <div className="flex items-center justify-between">
                  <div className="p-2 rounded-lg bg-slate-800 text-slate-400">
                    <Icon className="w-4 h-4" />
                  </div>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">
                    Module 2+
                  </span>
                </div>
                <h4 className="text-sm font-bold text-slate-200">{feat.name}</h4>
                <p className="text-xs text-slate-400">{feat.desc}</p>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

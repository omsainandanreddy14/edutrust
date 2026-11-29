import React from 'react';
import { useAuth } from '../../context/AuthContext';
import { Card } from '../../components/common/Card';
import { StatusBadge, RoleBadge } from '../../components/common/Badge';
import { GraduationCap, Building2, BookOpen, Layers, Sparkles, FileCheck, Activity, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import api from '../../services/api';
import { AtRiskStudents } from '../../components/earlyWarning/AtRiskStudents';

export const FacultyDashboard = () => {
  const { user, updateUser } = useAuth();
  const [allocation, setAllocation] = useState({ assignments: [], enrollments: [] });

  useEffect(() => {
    api.get('/allocation/mine')
      .then((response) => setAllocation(response.data.data || { assignments: [], enrollments: [] }))
      .catch(() => {});

    // Ensure full institution and department details are loaded if not populated
    if (user && (!user.institutionId?.name || !user.departmentId?.name)) {
      api.get('/auth/me').then((res) => {
        if (res.data?.success && res.data?.data) {
          updateUser(res.data.data);
        }
      }).catch(() => {});
    }
  }, []);

  if (!user) return null;

  const futureModules = [
    { name: 'Offline Sync Mode', desc: 'Module 6: Offline-first attendance sync when disconnected', icon: Activity },
    { name: 'Automated Timetable Optimizer', desc: 'AI-assisted schedule conflict resolution', icon: Sparkles },
    { name: 'Cryptographic Provenance', desc: 'Cryptographic tamper-evidence for historical grades', icon: ShieldCheck }
  ];

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <h1 className="text-2xl font-black text-slate-100 tracking-tight">Faculty Dashboard</h1>
          <p className="text-xs text-slate-400 mt-1">Welcome back, {user.fullName}</p>
        </div>
        <RoleBadge role={user.role} />
      </div>

      {/* Institution & Account Scope Summary */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <Card title="Institutional Affiliation" subtitle="Authorized Multi-Tenant Scope">
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-teal-500/10 text-teal-400 border border-teal-500/20">
                <Building2 className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-100">{user.institutionId?.name || 'Institution Portal'}</h4>
                <p className="text-xs text-slate-400">Code: <span className="font-mono text-brand-300 font-bold">{user.institutionId?.code || 'INST'}</span></p>
              </div>
            </div>
            <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-400">
              <span>Department: <span className="font-semibold text-slate-200">{user.departmentId?.name || 'Academic Dept'}</span></span>
              <StatusBadge status={user.status} />
            </div>
          </div>
        </Card>

        <Card title="Faculty Profile Overview" subtitle="User account metadata">
          <div className="space-y-2 text-xs text-slate-300">
            <div className="flex justify-between py-1 border-b border-slate-800/60">
              <span className="text-slate-400">Full Name</span>
              <span className="font-semibold">{user.fullName}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-slate-800/60">
              <span className="text-slate-400">Email Address</span>
              <span className="font-semibold">{user.email}</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-slate-400">Phone Contact</span>
              <span className="font-semibold">{user.phone || 'Not provided'}</span>
            </div>
          </div>
        </Card>
      </div>

      {/* At-Risk Students Requiring Attention */}
      <AtRiskStudents />

      {/* Current Teaching Allocation */}
      <Card title="Current teaching allocation" subtitle="Students are limited to your assigned sections">
        {allocation.assignments.length === 0 ? (
          <p className="text-sm text-slate-400">No subject allocations are active yet.</p>
        ) : (
          <div className="grid gap-2">
            {allocation.assignments.map((assignment) => {
              const targetSecId = (assignment.sectionId?._id || assignment.sectionId)?.toString();
              const uniqueStudents = new Set(
                allocation.enrollments
                  .filter((e) => (e.sectionId?._id || e.sectionId)?.toString() === targetSecId)
                  .map((e) => (e.studentId?._id || e.studentId)?.toString())
                  .filter(Boolean)
              );
              return (
                <div key={assignment._id} className="flex items-center justify-between border-b border-slate-800 py-2 text-sm">
                  <span>{assignment.subjectId?.code} — {assignment.subjectId?.name}</span>
                  <span className="text-slate-400 font-mono text-xs">
                    {assignment.sectionId?.name || assignment.sectionId?.code || 'Section'} · {uniqueStudents.size} students
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <div>
        <h3 className="text-sm font-bold text-slate-300 uppercase tracking-wider mb-3">Upcoming EduTrust Academic Modules</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {futureModules.map((mod, idx) => {
            const Icon = mod.icon;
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
                <h4 className="text-sm font-bold text-slate-200">{mod.name}</h4>
                <p className="text-xs text-slate-400">{mod.desc}</p>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

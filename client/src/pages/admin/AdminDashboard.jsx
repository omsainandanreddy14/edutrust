import React, { useState, useEffect } from 'react';
import api from '../../services/api';
import { MetricCard, Card } from '../../components/common/Card';
import { StatusBadge } from '../../components/common/Badge';
import { Button } from '../../components/common/Button';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import { Building2, GraduationCap, BookOpen, Layers, Users, Activity, Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { RiskSummary } from '../../components/earlyWarning/RiskSummary';

export const AdminDashboard = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchInstitutionData = async () => {
      try {
        setLoading(true);
        const res = await api.get('/institution');
        if (res.data.success) {
          setData(res.data.data);
        }
      } catch (err) {
        console.error('Failed to load institution dashboard:', err);
      } finally {
        setLoading(false);
      }
    };
    fetchInstitutionData();
  }, []);

  if (loading) return <LoadingSpinner label="Loading institution overview..." />;
  if (!data) return <div className="p-8 text-center text-slate-400">Failed to load institution details.</div>;

  const { institution, stats } = data;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-5">
        <div className="flex items-center gap-3">
          <div className="p-3 rounded-2xl bg-gradient-to-tr from-brand-600 to-indigo-500 text-white font-black text-xl shadow-lg shadow-brand-500/20">
            {institution.code}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-black text-slate-100 tracking-tight">{institution.name}</h1>
              <StatusBadge status={institution.status} />
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Institution Tenant Dashboard — Isolated Data Scope
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Link to="/admin/faculty">
            <Button variant="outline" size="sm">
              <Plus className="w-3.5 h-3.5" />
              <span>Add Faculty</span>
            </Button>
          </Link>
          <Link to="/admin/students">
            <Button variant="primary" size="sm">
              <Plus className="w-3.5 h-3.5" />
              <span>Add Student</span>
            </Button>
          </Link>
        </div>
      </div>

      {/* Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <MetricCard title="Total Faculty" value={stats.totalFaculty} icon={GraduationCap} color="teal" trend="Teaching Staff" />
        <MetricCard title="Total Students" value={stats.totalStudents} icon={BookOpen} color="indigo" trend="Enrolled" />
        <MetricCard title="Departments" value={stats.totalDepartments} icon={Layers} color="purple" trend="Academic Depts" />
        <MetricCard title="Active Users" value={stats.activeUsers} icon={Users} color="emerald" trend="Current Users" />
        <MetricCard title="Inactive Users" value={stats.inactiveUsers} icon={Activity} color="rose" trend="Disabled Accounts" />
      </div>

      {/* Academic Early Warning Overview */}
      <RiskSummary />

      {/* Quick Navigation Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <Card title="Department Structure" subtitle="Manage academic departments">
          <p className="text-xs text-slate-400 mb-4">
            Configure department codes, names, and academic descriptions for your institution.
          </p>
          <Link to="/admin/departments">
            <Button variant="outline" size="sm" className="w-full">View Departments</Button>
          </Link>
        </Card>

        <Card title="Faculty Directory" subtitle="Manage academic staff">
          <p className="text-xs text-slate-400 mb-4">
            Register new professors, instructors, and assign them to respective departments.
          </p>
          <Link to="/admin/faculty">
            <Button variant="outline" size="sm" className="w-full">Manage Faculty</Button>
          </Link>
        </Card>

        <Card title="Student Directory" subtitle="Manage student accounts">
          <p className="text-xs text-slate-400 mb-4">
            Create student records, manage account status, and assign departmental affiliations.
          </p>
          <Link to="/admin/students">
            <Button variant="outline" size="sm" className="w-full">Manage Students</Button>
          </Link>
        </Card>
      </div>
    </div>
  );
};

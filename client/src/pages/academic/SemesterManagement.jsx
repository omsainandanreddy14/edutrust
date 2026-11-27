import React, { useEffect, useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  GraduationCap,
  Layers,
  Plus,
  Search,
  Users,
  Building2,
  Filter,
  Eye,
  Settings
} from 'lucide-react';
import api from '../../services/api';
import { Card, MetricCard } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Input } from '../../components/common/Input';
import { Modal } from '../../components/common/Modal';
import { Toast } from '../../components/common/Toast';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import { EmptyState } from '../../components/common/EmptyState';
import { StatusBadge } from '../../components/common/Badge';

export const SemesterManagement = () => {
  const navigate = useNavigate();
  const [semesters, setSemesters] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterYear, setFilterYear] = useState('');
  const [filterProgram, setFilterProgram] = useState('');
  const [filterStatus, setFilterStatus] = useState('');

  // Dropdown options
  const [departments, setDepartments] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [academicYears, setAcademicYears] = useState([]);

  // Modal & Form State
  const [modalOpen, setModalOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingSemester, setEditingSemester] = useState(null);
  const [editForm, setEditForm] = useState({ startDate: '', endDate: '' });
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState(null);
  const [form, setForm] = useState({
    departmentId: '',
    programId: '',
    academicYearId: '',
    name: '',
    semesterNumber: '',
    startDate: '',
    endDate: '',
    status: 'ACTIVE'
  });

  const fetchSemesters = async () => {
    try {
      setLoading(true);
      const res = await api.get('/semesters', {
        params: {
          search,
          academicYearId: filterYear || undefined,
          programId: filterProgram || undefined,
          status: filterStatus || undefined,
          limit: 100
        }
      });
      setSemesters(res.data.data || []);
    } catch (err) {
      setToast({ type: 'error', message: err.response?.data?.message || 'Failed to load semesters' });
    } finally {
      setLoading(false);
    }
  };

  const loadReferenceData = async () => {
    try {
      const [deptRes, progRes, yearRes] = await Promise.all([
        api.get('/departments', { params: { limit: 100, status: 'ACTIVE' } }),
        api.get('/programs', { params: { limit: 100, status: 'ACTIVE' } }),
        api.get('/academic-years', { params: { limit: 100, status: 'ACTIVE' } })
      ]);
      setDepartments(deptRes.data.data || []);
      setPrograms(progRes.data.data || []);
      setAcademicYears(yearRes.data.data || []);
    } catch (err) {
      console.error('Failed to load academic options', err);
    }
  };

  useEffect(() => {
    loadReferenceData();
  }, []);

  useEffect(() => {
    fetchSemesters();
  }, [search, filterYear, filterProgram, filterStatus]);

  // Dependent programs in Add Semester modal
  const modalAvailablePrograms = useMemo(() => {
    if (!form.departmentId) return programs;
    return programs.filter(p => {
      const dId = p.departmentId?._id || p.departmentId;
      return dId?.toString() === form.departmentId;
    });
  }, [programs, form.departmentId]);

  const selectedProgramDoc = useMemo(() => {
    return programs.find(p => p._id === form.programId);
  }, [programs, form.programId]);

  const handleCreateSemester = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (form.startDate && form.endDate && new Date(form.startDate) >= new Date(form.endDate)) {
        setToast({ type: 'error', message: 'Semester start date must be before end date' });
        setSubmitting(false);
        return;
      }
      if (selectedProgramDoc && Number(form.semesterNumber) > selectedProgramDoc.totalSemesters) {
        setToast({
          type: 'error',
          message: `Semester number cannot exceed program total semesters (${selectedProgramDoc.totalSemesters})`
        });
        setSubmitting(false);
        return;
      }

      await api.post('/semesters', {
        name: form.name.trim(),
        semesterNumber: Number(form.semesterNumber),
        programId: form.programId,
        academicYearId: form.academicYearId,
        departmentId: form.departmentId || undefined,
        startDate: form.startDate || undefined,
        endDate: form.endDate || undefined,
        status: form.status
      });

      setToast({ type: 'success', message: 'Semester created successfully' });
      setModalOpen(false);
      setForm({
        departmentId: '',
        programId: '',
        academicYearId: '',
        name: '',
        semesterNumber: '',
        startDate: '',
        endDate: '',
        status: 'ACTIVE'
      });
      await fetchSemesters();
    } catch (err) {
      setToast({ type: 'error', message: err.response?.data?.message || 'Failed to create semester' });
    } finally {
      setSubmitting(false);
    }
  };

  const toggleSemesterStatus = async (semester) => {
    try {
      const nextStatus = semester.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
      await api.patch(`/semesters/${semester._id}/status`, { status: nextStatus });
      setToast({ type: 'success', message: `Semester marked as ${nextStatus}` });
      await fetchSemesters();
    } catch (err) {
      setToast({ type: 'error', message: err.response?.data?.message || 'Failed to update status' });
    }
  };

  // High-level summary figures
  const totalStudentsEnrolled = useMemo(() => {
    return semesters.reduce((acc, s) => acc + (s.studentsEnrolled || 0), 0);
  }, [semesters]);

  const totalSectionsCount = useMemo(() => {
    return semesters.reduce((acc, s) => acc + (s.sectionsCount || 0), 0);
  }, [semesters]);

  const activeSemestersCount = useMemo(() => {
    return semesters.filter(s => s.status === 'ACTIVE').length;
  }, [semesters]);

  const formatDate = (val) => {
    if (!val) return null;
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString();
  };

  const openEditDates = (sem) => {
    setEditingSemester(sem);
    setEditForm({
      startDate: sem.startDate ? new Date(sem.startDate).toISOString().slice(0, 10) : '',
      endDate: sem.endDate ? new Date(sem.endDate).toISOString().slice(0, 10) : ''
    });
    setEditModalOpen(true);
  };

  const handleUpdateDates = async (e) => {
    e.preventDefault();
    if (editForm.startDate && editForm.endDate && editForm.startDate >= editForm.endDate) {
      setToast({ type: 'error', message: 'End date must be strictly after start date' });
      return;
    }
    setSubmitting(true);
    try {
      await api.put(`/semesters/${editingSemester._id}`, {
        startDate: editForm.startDate || null,
        endDate: editForm.endDate || null
      });
      setToast({ type: 'success', message: 'Semester dates configured successfully' });
      setEditModalOpen(false);
      await fetchSemesters();
    } catch (err) {
      setToast({ type: 'error', message: err.response?.data?.message || 'Failed to update semester dates' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {toast && <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <h1 className="text-2xl font-black text-slate-100 flex items-center gap-2">
            <ClipboardList className="w-6 h-6 text-brand-400" />
            Semester Management
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Curriculum progression, section capacities and semester-wise student management
          </p>
        </div>
        <Button variant="primary" onClick={() => setModalOpen(true)}>
          <Plus className="w-4 h-4 mr-1.5" />
          Add Semester
        </Button>
      </div>

      {/* Summary Metrics Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          title="Total Semesters"
          value={semesters.length}
          icon={ClipboardList}
          color="blue"
        />
        <MetricCard
          title="Active Semesters"
          value={activeSemestersCount}
          icon={CheckCircle2}
          color="emerald"
        />
        <MetricCard
          title="Students Enrolled"
          value={totalStudentsEnrolled}
          icon={GraduationCap}
          color="purple"
        />
        <MetricCard
          title="Active Sections"
          value={totalSectionsCount}
          icon={Building2}
          color="amber"
        />
      </div>

      {/* Search and Filters Bar */}
      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Input
            placeholder="Search semester by name..."
            icon={Search}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            className="block w-full rounded-lg bg-slate-900/90 border border-slate-800 px-3.5 py-2 text-sm text-slate-100 focus:outline-none focus:border-brand-500"
            value={filterYear}
            onChange={(e) => setFilterYear(e.target.value)}
          >
            <option value="">All Academic Years</option>
            {academicYears.map((yr) => (
              <option key={yr._id} value={yr._id}>
                {yr.name} {yr.isCurrent ? '(Current)' : ''}
              </option>
            ))}
          </select>
          <select
            className="block w-full rounded-lg bg-slate-900/90 border border-slate-800 px-3.5 py-2 text-sm text-slate-100 focus:outline-none focus:border-brand-500"
            value={filterProgram}
            onChange={(e) => setFilterProgram(e.target.value)}
          >
            <option value="">All Programs</option>
            {programs.map((p) => (
              <option key={p._id} value={p._id}>
                {p.name} ({p.code})
              </option>
            ))}
          </select>
          <select
            className="block w-full rounded-lg bg-slate-900/90 border border-slate-800 px-3.5 py-2 text-sm text-slate-100 focus:outline-none focus:border-brand-500"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
          >
            <option value="">All Statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
            <option value="UPCOMING">Upcoming</option>
            <option value="COMPLETED">Completed</option>
          </select>
        </div>
      </Card>

      {/* Main Semesters Table */}
      {loading ? (
        <LoadingSpinner label="Loading semesters..." />
      ) : semesters.length === 0 ? (
        <EmptyState
          title="No semesters found"
          description="Create a semester or adjust your search filters to view curriculum terms."
        />
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-800 text-xs uppercase text-slate-400 bg-slate-900/60">
              <tr>
                <th className="px-5 py-4">Semester</th>
                <th className="px-5 py-4">Term #</th>
                <th className="px-5 py-4">Program</th>
                <th className="px-5 py-4">Academic Year</th>
                <th className="px-5 py-4">Start / End Dates</th>
                <th className="px-5 py-4">Students Enrolled</th>
                <th className="px-5 py-4">Sections</th>
                <th className="px-5 py-4">Status</th>
                <th className="px-5 py-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {semesters.map((sem) => {
                const programName = sem.programId?.name || 'Program';
                const programCode = sem.programId?.code || '';
                const yearName = sem.academicYearId?.name || 'Academic Year';

                return (
                  <tr
                    key={sem._id}
                    className="hover:bg-slate-800/30 transition-colors text-slate-300"
                  >
                    <td className="px-5 py-4 font-semibold text-slate-100 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-brand-400 shrink-0" />
                        <span className="truncate max-w-[180px]">{sem.name}</span>
                      </div>
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded bg-slate-800 text-xs font-mono text-slate-300">
                        Sem {sem.semesterNumber}
                      </span>
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap">
                      <div>
                        <span className="text-slate-200 font-medium">{programName}</span>
                        {programCode && (
                          <span className="ml-2 text-xs text-brand-300 font-mono">
                            ({programCode})
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap">
                      <span className="text-slate-300">{yearName}</span>
                    </td>
                    <td className="px-5 py-4 text-xs text-slate-400 whitespace-nowrap">
                      {formatDate(sem.startDate) && formatDate(sem.endDate) ? (
                        <span>{formatDate(sem.startDate)} &rarr; {formatDate(sem.endDate)}</span>
                      ) : (
                        <span className="text-slate-500 italic">Not configured</span>
                      )}
                    </td>
                    <td className="px-5 py-4">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-950/60 border border-blue-800/40 text-blue-300 font-medium text-xs">
                        <GraduationCap className="w-3.5 h-3.5" />
                        {sem.studentsEnrolled || 0} students
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-purple-950/60 border border-purple-800/40 text-purple-300 font-medium text-xs">
                        <Building2 className="w-3.5 h-3.5" />
                        {sem.sectionsCount || 0} sections
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <StatusBadge status={sem.status} />
                    </td>
                    <td className="px-5 py-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => openEditDates(sem)}
                          className="text-xs text-brand-400 hover:text-brand-300 px-2 py-1 rounded hover:bg-slate-800 flex items-center gap-1"
                          title="Configure start and end dates"
                        >
                          <CalendarDays className="w-3.5 h-3.5" />
                          Dates
                        </button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => navigate(`/admin/semesters/${sem._id}`)}
                          className="text-xs flex items-center gap-1"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          View Details
                        </Button>
                        <button
                          onClick={() => toggleSemesterStatus(sem)}
                          className="text-xs text-slate-400 hover:text-slate-200 px-2 py-1 rounded hover:bg-slate-800"
                        >
                          {sem.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}

      {/* Edit Dates Modal */}
      <Modal
        isOpen={editModalOpen}
        onClose={() => !submitting && setEditModalOpen(false)}
        title={`Configure Dates: ${editingSemester?.name || 'Semester'}`}
      >
        <form onSubmit={handleUpdateDates} className="space-y-4">
          <p className="text-xs text-slate-400">
            Set the official academic calendar start and end dates for this semester.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Start Date"
              type="date"
              value={editForm.startDate}
              onChange={(e) => setEditForm({ ...editForm, startDate: e.target.value })}
            />
            <Input
              label="End Date"
              type="date"
              value={editForm.endDate}
              onChange={(e) => setEditForm({ ...editForm, endDate: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-3 border-t border-slate-800 pt-4">
            <Button
              variant="secondary"
              type="button"
              disabled={submitting}
              onClick={() => setEditModalOpen(false)}
            >
              Cancel
            </Button>
            <Button variant="primary" type="submit" disabled={submitting}>
              {submitting ? 'Saving...' : 'Save Dates'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Add Semester Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => !submitting && setModalOpen(false)}
        title="Add Academic Semester"
      >
        <form onSubmit={handleCreateSemester} className="space-y-4">
          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-slate-300 uppercase tracking-wider">
              Department
            </span>
            <select
              className="block w-full rounded-lg bg-slate-900/90 border border-slate-800 px-3.5 py-2 text-sm text-slate-100 focus:outline-none focus:border-brand-500"
              value={form.departmentId}
              onChange={(e) => {
                const nextDeptId = e.target.value;
                setForm({
                  ...form,
                  departmentId: nextDeptId,
                  programId: '' // reset program when department changes
                });
              }}
            >
              <option value="">Select department (optional filter)</option>
              {departments.map((dept) => (
                <option key={dept._id} value={dept._id}>
                  {dept.name} ({dept.code})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-slate-300 uppercase tracking-wider">
              Academic Program *
            </span>
            <select
              className="block w-full rounded-lg bg-slate-900/90 border border-slate-800 px-3.5 py-2 text-sm text-slate-100 focus:outline-none focus:border-brand-500"
              value={form.programId}
              required
              onChange={(e) => {
                const progId = e.target.value;
                const prog = programs.find((p) => p._id === progId);
                setForm({
                  ...form,
                  programId: progId,
                  departmentId: prog?.departmentId?._id || prog?.departmentId || form.departmentId
                });
              }}
            >
              <option value="">Select program</option>
              {modalAvailablePrograms.map((prog) => (
                <option key={prog._id} value={prog._id}>
                  {prog.name} ({prog.code}) - {prog.totalSemesters} Semesters Max
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-slate-300 uppercase tracking-wider">
              Academic Year *
            </span>
            <select
              className="block w-full rounded-lg bg-slate-900/90 border border-slate-800 px-3.5 py-2 text-sm text-slate-100 focus:outline-none focus:border-brand-500"
              value={form.academicYearId}
              required
              onChange={(e) => setForm({ ...form, academicYearId: e.target.value })}
            >
              <option value="">Select academic year</option>
              {academicYears.map((yr) => (
                <option key={yr._id} value={yr._id}>
                  {yr.name} {yr.isCurrent ? '(Current)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Semester Name *"
              placeholder="e.g. Semester 1"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <Input
              label="Semester Number *"
              type="number"
              min={1}
              max={selectedProgramDoc?.totalSemesters || 12}
              required
              placeholder="e.g. 1"
              value={form.semesterNumber}
              onChange={(e) => setForm({ ...form, semesterNumber: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Start Date"
              type="date"
              value={form.startDate}
              onChange={(e) => setForm({ ...form, startDate: e.target.value })}
            />
            <Input
              label="End Date"
              type="date"
              value={form.endDate}
              onChange={(e) => setForm({ ...form, endDate: e.target.value })}
            />
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-slate-300 uppercase tracking-wider">
              Initial Status
            </span>
            <select
              className="block w-full rounded-lg bg-slate-900/90 border border-slate-800 px-3.5 py-2 text-sm text-slate-100 focus:outline-none focus:border-brand-500"
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value })}
            >
              <option value="ACTIVE">ACTIVE</option>
              <option value="UPCOMING">UPCOMING</option>
              <option value="INACTIVE">INACTIVE</option>
            </select>
          </div>

          <div className="flex justify-end gap-3 border-t border-slate-800 pt-4">
            <Button
              variant="secondary"
              type="button"
              disabled={submitting}
              onClick={() => setModalOpen(false)}
            >
              Cancel
            </Button>
            <Button variant="primary" type="submit" disabled={submitting}>
              {submitting ? 'Creating...' : 'Create Semester'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

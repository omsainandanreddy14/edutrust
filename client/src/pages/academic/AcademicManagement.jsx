import React, { useEffect, useState } from 'react';
import { BookOpen, Building2, CalendarDays, ClipboardList, GraduationCap, Layers, Plus, Search, Users } from 'lucide-react';
import api from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { Card, MetricCard } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Input } from '../../components/common/Input';
import { Modal } from '../../components/common/Modal';
import { Toast } from '../../components/common/Toast';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import { EmptyState } from '../../components/common/EmptyState';
import { StatusBadge } from '../../components/common/Badge';

const configs = {
  departments: { title: 'Departments', endpoint: 'departments', fields: [['name', 'Name'], ['code', 'Code'], ['description', 'Description']], columns: ['name', 'code', 'description', 'status'] },
  programs: { title: 'Programs', endpoint: 'programs', fields: [['name', 'Name'], ['code', 'Code'], ['degreeType', 'Degree Type'], ['durationYears', 'Duration (years)'], ['totalSemesters', 'Total Semesters'], ['departmentId', 'Department ID']], columns: ['name', 'code', 'degreeType', 'durationYears', 'totalSemesters', 'status'] },
  academicYears: { title: 'Academic Years', endpoint: 'academic-years', fields: [['name', 'Name'], ['startDate', 'Start Date'], ['endDate', 'End Date']], columns: ['name', 'startDate', 'endDate', 'isCurrent', 'status'] },
  semesters: { title: 'Semesters', endpoint: 'semesters', fields: [['name', 'Name'], ['semesterNumber', 'Number'], ['programId', 'Program'], ['academicYearId', 'Academic Year']], columns: ['name', 'semesterNumber', 'programId', 'academicYearId', 'status'] },
  sections: { title: 'Sections', endpoint: 'sections', fields: [['name', 'Name'], ['code', 'Code'], ['capacity', 'Capacity'], ['programId', 'Program ID'], ['academicYearId', 'Academic Year ID'], ['semesterId', 'Semester ID']], columns: ['name', 'code', 'capacity', 'semesterId', 'status'] },
  facultyAssignments: { title: 'Faculty Assignments', endpoint: 'faculty-assignments', fields: [['facultyId', 'Faculty'], ['departmentId', 'Department'], ['programId', 'Program'], ['academicYearId', 'Academic Year'], ['semesterId', 'Semester'], ['sectionId', 'Section'], ['subjectId', 'Subject'], ['subjectName', 'Subject Name'], ['subjectCode', 'Subject Code']], columns: ['facultyId', 'subjectName', 'subjectCode', 'semesterId', 'sectionId', 'status'] },
  studentEnrollments: { title: 'Student Enrollments', endpoint: 'student-enrollments', fields: [['studentId', 'Student'], ['departmentId', 'Department'], ['programId', 'Program'], ['academicYearId', 'Academic Year'], ['semesterId', 'Semester'], ['sectionId', 'Section'], ['rollNumber', 'Roll Number'], ['enrollmentNumber', 'Enrollment Number']], columns: ['studentId', 'rollNumber', 'enrollmentNumber', 'programId', 'semesterId', 'sectionId', 'status'] }
};

const label = (key) => key.replace(/([A-Z])/g, ' $1').replace(/^./, (value) => value.toUpperCase());

const formatCellValue = (value, column) => {
  if (value === null || value === undefined) return '-';
  if (typeof value === 'object') {
    if (value.fullName) return value.fullName;
    if (value.name && value.code) return `${value.name} (${value.code})`;
    if (value.name) return value.name;
    if (value.title) return value.title;
    if (value.email) return value.email;
    if (value._id) return String(value._id);
    return '-';
  }
  if (column && column.toLowerCase().includes('date')) {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) return d.toLocaleDateString();
  }
  return String(value);
};
const SearchableSelect = ({ title, value, options, onChange, required = true, disabled = false, emptyMessage = 'No options available' }) => {
  const [search, setSearch] = useState('');
  const filtered = options.filter((option) => option.label.toLowerCase().includes(search.toLowerCase()));
  return <label className="block space-y-1.5"><span className="block text-xs font-semibold text-slate-300 uppercase tracking-wider">{title}</span><input className="block w-full rounded-lg bg-slate-900/90 border border-slate-800 px-3.5 py-2 text-sm text-slate-100" placeholder={`Search ${title.toLowerCase()}...`} value={search} onChange={(event) => setSearch(event.target.value)} disabled={disabled} /><select className="block w-full rounded-lg bg-slate-900/90 border border-slate-800 px-3.5 py-2 text-sm text-slate-100" value={value || ''} required={required} disabled={disabled} onChange={(event) => onChange(event.target.value)}><option value="">{emptyMessage}</option>{filtered.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>;
};

export const AcademicManagement = ({ resource }) => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'SUPER_ADMIN' || user?.role === 'INSTITUTION_ADMIN';
  const config = configs[resource];
  const [rows, setRows] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [options, setOptions] = useState({ programs: [], academicYears: [], semesters: [], sections: [], faculty: [], students: [], subjects: [] });
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({});
  const [toast, setToast] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const fetchRows = async () => {
    try { setLoading(true); const response = await api.get(`/${config.endpoint}`, { params: { search, limit: 50 } }); setRows(response.data.data || []); }
    catch (error) { setToast({ type: 'error', message: error.response?.data?.message || 'Unable to load academic data' }); }
    finally { setLoading(false); }
  };
  useEffect(() => { fetchRows(); }, [search, resource]);
  const loadOptions = async () => {
    // Only administrators can create or edit academic structures; faculty and students are read-only
    if (!isAdmin) return;

    try {
        setOptionsLoading(true);
        const requests = [
          api.get('/departments', { params: { limit: 100, status: 'ACTIVE' } }),
          api.get('/programs', { params: { limit: 100, status: 'ACTIVE' } }),
          api.get('/academic-years', { params: { limit: 100, status: 'ACTIVE' } }),
          api.get('/semesters', { params: { limit: 100, status: 'ACTIVE' } }),
          api.get('/sections', { params: { limit: 100, status: 'ACTIVE' } })
        ];
        if (resource === 'facultyAssignments' || resource === 'studentEnrollments') requests.push(api.get('/users', { params: { role: resource === 'facultyAssignments' ? 'FACULTY' : 'STUDENT', status: 'ACTIVE', limit: 100 } }));
        if (resource === 'facultyAssignments') requests.push(api.get('/allocation/subjects', { params: { limit: 100, status: 'ACTIVE', departmentId: form.departmentId, programId: form.programId, academicYearId: form.academicYearId, semesterId: form.semesterId } }));
        const responses = await Promise.all(requests);
        const [departmentResponse, programResponse, yearResponse, semesterResponse, sectionResponse, userResponse, subjectResponse] = responses;
        setDepartments(departmentResponse.data.data || []);
        setOptions({
          programs: programResponse.data.data || [],
          academicYears: yearResponse.data.data || [],
          semesters: semesterResponse.data.data || [],
          sections: sectionResponse.data.data || [],
          faculty: resource === 'facultyAssignments' ? (userResponse?.data.data?.users || []) : [],
          students: resource === 'studentEnrollments' ? (userResponse?.data.data?.users || []) : [],
          subjects: subjectResponse?.data.data || []
        });
    } catch (error) { setToast({ type: 'error', message: error.response?.data?.message || 'Unable to load academic options' }); }
    finally { setOptionsLoading(false); }
  };
  useEffect(() => {
    if (isAdmin) {
      loadOptions();
      window.addEventListener('focus', loadOptions);
      return () => window.removeEventListener('focus', loadOptions);
    }
  }, [isAdmin, resource, form.departmentId, form.programId, form.academicYearId, form.semesterId]);

  const submit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    try { await api.post(`/${config.endpoint}`, form); setModalOpen(false); setForm({}); setToast({ type: 'success', message: `${config.title.slice(0, -1)} created` }); await fetchRows(); }
    catch (error) { setToast({ type: 'error', message: error.response?.data?.message || 'Unable to create record' }); }
    finally { setSubmitting(false); }
  };
  const toggleStatus = async (row) => {
    try { await api.patch(`/${config.endpoint}/${row._id}/status`, { status: row.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' }); fetchRows(); }
    catch (error) { setToast({ type: 'error', message: error.response?.data?.message || 'Unable to update status' }); }
  };

  const renderField = ([field, title]) => {
    const optionSources = {
      programId: options.programs.map((item) => ({ value: item._id, label: `${item.name} (${item.code})` })),
      departmentId: departments.map((item) => ({ value: item._id, label: `${item.name} (${item.code})` })),
      academicYearId: options.academicYears.map((item) => ({ value: item._id, label: item.name })),
      semesterId: options.semesters.map((item) => ({ value: item._id, label: item.name || `Semester ${item.semesterNumber}` })),
      sectionId: options.sections.map((item) => ({ value: item._id, label: `${item.name} (${item.code})` })),
      facultyId: options.faculty.map((item) => ({ value: item._id, label: `${item.fullName} - ${item.email}` })),
      studentId: options.students.map((item) => ({ value: item._id, label: `${item.fullName} - ${item.registrationNumber || item.email}` })),
      subjectId: options.subjects.map((item) => ({ value: item._id, label: `${item.name} (${item.code})` }))
    };
    if (optionSources[field]) return <SearchableSelect key={field} title={title} value={form[field]} options={optionSources[field]} disabled={optionsLoading} onChange={(value) => {
      const selected = field === 'subjectId' ? options.subjects.find((item) => item._id === value) : null;
      setForm({ ...form, [field]: value, ...(selected ? { subjectName: selected.name, subjectCode: selected.code } : {}) });
    }} emptyMessage={optionSources[field].length ? `Select ${title.toLowerCase()}` : `No active ${title.toLowerCase()} found`} />;
    if (resource === 'programs' && field === 'degreeType') {
      return <label className="block space-y-1.5" key={field}><span className="block text-xs font-semibold text-slate-300 uppercase tracking-wider">{title}</span><select className="block w-full rounded-lg bg-slate-900/90 border border-slate-800 px-3.5 py-2 text-sm text-slate-100 focus:outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500" value={form[field] || ''} required onChange={(event) => setForm({ ...form, [field]: event.target.value })}><option value="">Select degree type</option><option value="BTECH">B.Tech</option><option value="BE">B.E.</option><option value="BCA">BCA</option><option value="MCA">MCA</option><option value="MBA">MBA</option><option value="MTECH">M.Tech</option><option value="MSC">M.Sc.</option><option value="OTHER">Other</option></select></label>;
    }
    if (resource === 'programs' && field === 'departmentId') {
      return <label className="block space-y-1.5" key={field}><span className="block text-xs font-semibold text-slate-300 uppercase tracking-wider">Department</span><select className="block w-full rounded-lg bg-slate-900/90 border border-slate-800 px-3.5 py-2 text-sm text-slate-100 focus:outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500" value={form[field] || ''} required onChange={(event) => setForm({ ...form, [field]: event.target.value })}><option value="">Select department</option>{departments.map((department) => <option key={department._id} value={department._id}>{department.name} ({department.code})</option>)}</select></label>;
    }
    const numeric = ['durationYears', 'totalSemesters', 'semesterNumber', 'capacity'].includes(field);
    return <Input key={field} label={title} type={numeric ? 'number' : field.toLowerCase().includes('date') ? 'date' : 'text'} min={numeric ? 1 : undefined} value={form[field] || ''} required={field !== 'description'} onChange={(event) => setForm({ ...form, [field]: event.target.value })} />;
  };

  return <div className="space-y-6">
    {toast && <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />}
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-5">
      <div>
        <h1 className="text-2xl font-black text-slate-100">{config.title}</h1>
        <p className="text-xs text-slate-400 mt-1">Institution-scoped academic structure management</p>
      </div>
      {isAdmin && (
        <Button variant="primary" onClick={() => setModalOpen(true)}>
          <Plus className="w-4 h-4" />Add {config.title.slice(0, -1)}
        </Button>
      )}
    </div>
    <Card className="p-4"><Input placeholder={`Search ${config.title.toLowerCase()}...`} icon={Search} value={search} onChange={(event) => setSearch(event.target.value)} /></Card>
    {loading ? <LoadingSpinner label="Loading academic structure..." /> : rows.length === 0 ? <EmptyState title={`No ${config.title.toLowerCase()} found`} description="No records available for this academic resource." /> : <Card className="overflow-x-auto p-0"><table className="w-full text-left text-sm"><thead className="border-b border-slate-800 text-xs uppercase text-slate-500"><tr>{config.columns.map((column) => <th className="px-5 py-4" key={column}>{label(column)}</th>)}{isAdmin && <th className="px-5 py-4">Actions</th>}</tr></thead><tbody>{rows.map((row) => <tr className="border-b border-slate-800/60 text-slate-300" key={row._id}>{config.columns.map((column) => <td className="px-5 py-4" key={column}>{column === 'status' ? <StatusBadge status={row[column]} /> : formatCellValue(row[column], column)}</td>)}{isAdmin && <td className="px-5 py-4"><button className="text-xs text-brand-300 hover:text-brand-200" onClick={() => toggleStatus(row)}>{row.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}</button></td>}</tr>)}</tbody></table></Card>}
    {isAdmin && (
      <Modal isOpen={modalOpen} onClose={() => !submitting && setModalOpen(false)} title={`Create ${config.title.slice(0, -1)}`}><form className="space-y-4" onSubmit={submit}>{config.fields.map(renderField)}<div className="flex justify-end gap-3 border-t border-slate-800 pt-4"><Button variant="secondary" type="button" disabled={submitting} onClick={() => setModalOpen(false)}>Cancel</Button><Button variant="primary" type="submit" disabled={submitting}>{submitting ? 'Saving...' : 'Create'}</Button></div></form></Modal>
    )}
  </div>;
};

export const AcademicStructureOverview = () => {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api.get('/academic-structure').then((response) => setData(response.data.data)).catch((reason) => setError(reason.response?.data?.message || 'Unable to load structure')); }, []);
  if (error) return <EmptyState title="Academic structure unavailable" description={error} />;
  if (!data) return <LoadingSpinner label="Loading academic structure..." />;
  const metrics = [['Departments', data.departments?.length || 0, Layers, 'blue'], ['Programs', data.programs?.length || 0, BookOpen, 'purple'], ['Academic Years', data.academicYears?.length || 0, CalendarDays, 'amber'], ['Semesters', data.semesters?.length || 0, ClipboardList, 'emerald'], ['Sections', data.sections?.length || 0, Building2, 'rose'], ['Enrollments', data.enrollments?.length || 0, GraduationCap, 'blue']];
  return <div className="space-y-6"><div><h1 className="text-2xl font-black text-slate-100">Academic Structure</h1><p className="text-xs text-slate-400 mt-1">{data.institution?.name || 'Global institution view'}</p></div><div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">{metrics.map(([title, value, icon, color]) => <MetricCard key={title} title={title} value={value} icon={icon} color={color} />)}</div></div>;
};
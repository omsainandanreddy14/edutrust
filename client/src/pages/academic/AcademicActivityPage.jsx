import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, BookOpen, CalendarCheck, ClipboardCheck, FileText, Plus, RefreshCw, Users } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Card, MetricCard } from '../../components/common/Card';
import { EmptyState, LoadingSpinner } from '../../components/common/LoadingSpinner';
import { Toast } from '../../components/common/Toast';
import { Button } from '../../components/common/Button';
import { Input } from '../../components/common/Input';
import { Modal } from '../../components/common/Modal';
import {
  getAcademicActivityDashboard,
  getAcademicRecords,
  getAttendanceAssignments,
  getStudentAttendance,
  createAttendanceSession,
  saveAttendanceRecords,
  getAssessments,
  getAttendanceSessions,
  getParticipation
} from '../../services/academicActivityService';

const pathConfig = {
  activity: { title: 'Academic Activity', icon: Activity, endpoint: getAcademicActivityDashboard },
  attendance: { title: 'Attendance Management', icon: CalendarCheck, endpoint: getAttendanceSessions },
  assessments: { title: 'Assessments', icon: BookOpen, endpoint: getAssessments },
  results: { title: 'Assessment Results', icon: ClipboardCheck, endpoint: getAssessments },
  participation: { title: 'Participation Tracking', icon: Users, endpoint: getParticipation },
  records: { title: 'Academic Records', icon: FileText, endpoint: getAcademicRecords }
};

const attendanceStatuses = ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'];

export const StudentAttendanceWorkspace = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await getStudentAttendance();
      if (!response.data?.success || !response.data.data?.summary || !Array.isArray(response.data.data.records)) {
        throw new Error('Student attendance response has an unexpected format.');
      }
      setData(response.data.data);
    } catch (requestError) {
      setError(requestError.response?.data?.message || requestError.message || 'Unable to load attendance.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (loading) return <LoadingSpinner label="Loading your attendance..." />;
  if (error) return <EmptyState title="Could not load attendance" description={error} action={<Button variant="outline" onClick={load}>Try again</Button>} />;

  const { summary, records } = data;
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between border-b border-slate-800 pb-5">
        <div><h1 className="text-2xl font-black tracking-tight text-slate-100">My Attendance</h1><p className="mt-1 text-xs text-slate-400">Only attendance linked to your active enrollments is shown.</p></div>
        <Button variant="outline" onClick={load}><RefreshCw className="h-4 w-4" /> Refresh</Button>
      </div>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
        <MetricCard title="Eligible sessions" value={summary.totalEligibleSessions} icon={CalendarCheck} color="blue" />
        <MetricCard title="Present" value={summary.present} icon={CalendarCheck} color="emerald" />
        <MetricCard title="Absent" value={summary.absent} icon={CalendarCheck} color="rose" />
        <MetricCard title="Late" value={summary.late} icon={CalendarCheck} color="amber" />
        <MetricCard title="Attendance" value={`${summary.percentage}%`} icon={Activity} color="purple" />
      </div>
      <Card title="Attendance history" subtitle={`Excused: ${summary.excused}`}>
        {records.length === 0 ? <EmptyState title="No attendance records have been recorded yet" description="Your attendance will appear here after an authorized faculty member records a session." /> : (
          <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-xs">
            <thead><tr className="border-b border-slate-800 text-slate-500"><th className="px-3 py-3">Date</th><th className="px-3 py-3">Subject</th><th className="px-3 py-3">Section</th><th className="px-3 py-3">Session</th><th className="px-3 py-3">Status</th></tr></thead>
            <tbody>{records.map((record) => <tr key={record._id} className="border-b border-slate-800/60 text-slate-300"><td className="px-3 py-3">{new Date(record.date).toLocaleDateString()}</td><td className="px-3 py-3">{record.subjectName || 'Academic session'}<div className="text-slate-500">{record.subjectCode}</div></td><td className="px-3 py-3">{record.sectionName || record.sectionId || '—'}</td><td className="px-3 py-3">{record.type}</td><td className="px-3 py-3"><span className="rounded-full border border-slate-700 px-2 py-1 font-semibold">{record.status}</span></td></tr>)}</tbody>
          </table></div>
        )}
      </Card>
    </div>
  );
};

export const AttendanceWorkspace = ({ user }) => {
  const location = useLocation();
  const [assignments, setAssignments] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [selectedAssignment, setSelectedAssignment] = useState(null);
  const [form, setForm] = useState({ date: new Date().toISOString().slice(0, 10), type: 'REGULAR', topic: '' });
  const [statuses, setStatuses] = useState({});
  const [modalOpen, setModalOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [assignmentResponse, sessionResponse] = await Promise.all([
        getAttendanceAssignments(),
        getAttendanceSessions({ page: 1, limit: 50 })
      ]);
      if (!assignmentResponse.data?.success || !Array.isArray(assignmentResponse.data.data)) {
        throw new Error('Attendance assignments response has an unexpected format.');
      }
      if (!sessionResponse.data?.success || !Array.isArray(sessionResponse.data.data)) {
        throw new Error('Attendance sessions response has an unexpected format.');
      }
      setAssignments(assignmentResponse.data.data);
      setSessions(sessionResponse.data.data);
      const requestedAssignmentId = new URLSearchParams(location.search).get('assignmentId');
      if (requestedAssignmentId) {
        const requested = assignmentResponse.data.data.find((item) => item.assignment._id === requestedAssignmentId);
        if (requested) {
          setSelectedAssignment(requested);
          setStatuses(Object.fromEntries((requested.enrollments || []).map((enrollment) => [enrollment._id, 'PRESENT'])));
          setModalOpen(true);
        }
      }
    } catch (requestError) {
      setError(requestError.response?.data?.message || requestError.message || 'Unable to load attendance data.');
    } finally {
      setLoading(false);
    }
  }, [location.search]);

  useEffect(() => { load(); }, [load]);

  const openCreate = () => {
    setSelectedAssignment(null);
    setStatuses({});
    setForm({ date: new Date().toISOString().slice(0, 10), type: 'REGULAR', topic: '' });
    setModalOpen(true);
  };

  const chooseAssignment = (assignmentId) => {
    const selected = assignments.find((item) => item.assignment._id === assignmentId) || null;
    setSelectedAssignment(selected);
    setStatuses(Object.fromEntries((selected?.enrollments || []).map((enrollment) => [enrollment._id, 'PRESENT'])));
  };

  const save = async (event) => {
    event.preventDefault();
    if (!selectedAssignment) {
      setToast({ type: 'error', message: 'Select an assigned section before creating a session.' });
      return;
    }
    setSaving(true);
    setToast(null);
    try {
      const sessionResponse = await createAttendanceSession({
        facultyAssignmentId: selectedAssignment.assignment._id,
        date: form.date,
        type: form.type,
        topic: form.topic
      });
      const sessionId = sessionResponse.data?.data?._id;
      if (!sessionId) throw new Error('Attendance session response has an unexpected format.');
      const records = selectedAssignment.enrollments.map((enrollment) => ({
        enrollmentId: enrollment._id,
        status: statuses[enrollment._id] || 'PRESENT'
      }));
      if (records.length > 0) await saveAttendanceRecords(sessionId, records);
      setModalOpen(false);
      setToast({ type: 'success', message: 'Attendance session saved successfully.' });
      await load();
    } catch (requestError) {
      setToast({ type: 'error', message: requestError.response?.data?.message || requestError.message || 'Unable to save attendance.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {toast && <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />}
      <div className="flex flex-col gap-4 border-b border-slate-800 pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-slate-100">Attendance Management</h1>
          <p className="mt-1 text-xs text-slate-400">Create sessions only for sections authorized for {user.fullName}.</p>
        </div>
        <Button onClick={openCreate} disabled={loading || assignments.length === 0}><Plus className="h-4 w-4" /> Create Session</Button>
      </div>
      {loading ? <LoadingSpinner label="Loading attendance assignments..." /> : error ? <EmptyState title="Could not load attendance" description={error} action={<Button variant="outline" onClick={load}>Try again</Button>} /> : assignments.length === 0 ? <EmptyState title="No authorized sections" description="No active faculty assignment with enrolled students is available for attendance." /> : (
        <Card title="Attendance sessions" subtitle={`${sessions.length} session${sessions.length === 1 ? '' : 's'} loaded in your authorized scope`}>
          {sessions.length === 0 ? <EmptyState title="No attendance sessions yet" description="Create a session to record attendance for an assigned section." action={<Button onClick={openCreate}><Plus className="h-4 w-4" /> Create Session</Button>} /> : (
            <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-left text-xs">
              <thead><tr className="border-b border-slate-800 text-slate-500"><th className="px-3 py-3">Date</th><th className="px-3 py-3">Subject / Section</th><th className="px-3 py-3">Type</th><th className="px-3 py-3">Status</th></tr></thead>
              <tbody>{sessions.map((session) => {
                const fa = session.facultyAssignmentId;
                const assignment = typeof fa === 'object' && fa !== null ? fa : assignments.find((item) => item.assignment._id === (fa || session.facultyAssignmentId))?.assignment;
                const subjectName = assignment?.subjectName || assignment?.name || 'Subject Session';
                const subjectCode = assignment?.subjectCode || assignment?.code || '';
                const sectionName = assignment?.sectionId?.name || assignment?.sectionId?.code || '';

                return (
                  <tr key={session._id} className="border-b border-slate-800/60 text-slate-300">
                    <td className="px-3 py-3 whitespace-nowrap">{new Date(session.date).toLocaleDateString()}</td>
                    <td className="px-3 py-3">
                      <div className="font-medium text-slate-100">{subjectName}</div>
                      <div className="text-slate-400 font-mono text-[11px]">
                        {subjectCode ? `${subjectCode} ` : ''}
                        {sectionName ? `· Section ${sectionName}` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <span className="px-2 py-0.5 rounded bg-slate-800 text-[10px] font-mono uppercase text-slate-300">
                        {session.type || 'REGULAR'}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${session.status === 'COMPLETED' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30' : 'bg-amber-500/10 text-amber-400 border border-amber-500/30'}`}>
                        {session.status || 'ACTIVE'}
                      </span>
                    </td>
                  </tr>
                );
              })}</tbody>
            </table></div>
          )}
        </Card>
      )}
      <Modal isOpen={modalOpen} onClose={() => !saving && setModalOpen(false)} title="Create Attendance Session" maxWidth="max-w-3xl">
        <form onSubmit={save} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-1.5"><span className="block text-xs font-semibold uppercase tracking-wider text-slate-300">Assigned section</span><select required value={selectedAssignment?.assignment._id || ''} onChange={(event) => chooseAssignment(event.target.value)} className="w-full rounded-lg border border-slate-800 bg-slate-900/90 px-3.5 py-2 text-sm text-slate-100"><option value="">Select assignment</option>{assignments.map((item) => <option key={item.assignment._id} value={item.assignment._id}>{item.assignment.subjectName} ({item.assignment.subjectCode}) — {item.enrollments.length} students</option>)}</select></label>
            <Input label="Date" type="date" required value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} />
            <label className="space-y-1.5"><span className="block text-xs font-semibold uppercase tracking-wider text-slate-300">Session type</span><select value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value })} className="w-full rounded-lg border border-slate-800 bg-slate-900/90 px-3.5 py-2 text-sm text-slate-100"><option>REGULAR</option><option>LECTURE</option><option>LAB</option><option>PRACTICAL</option><option>EXAM</option><option>OTHER</option></select></label>
            <Input label="Topic (optional)" value={form.topic} onChange={(event) => setForm({ ...form, topic: event.target.value })} />
          </div>
          {selectedAssignment && <div className="space-y-2"><h4 className="text-sm font-semibold text-slate-200">Mark attendance</h4><div className="max-h-64 space-y-2 overflow-y-auto rounded-lg border border-slate-800 p-3">{selectedAssignment.enrollments.map((enrollment) => <div key={enrollment._id} className="flex flex-col gap-2 rounded-lg bg-slate-950/40 p-3 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-sm font-semibold text-slate-200">{enrollment.studentId?.fullName || enrollment.enrollmentNumber}</p><p className="text-xs text-slate-500">Roll {enrollment.rollNumber} · {enrollment.enrollmentNumber}</p></div><select value={statuses[enrollment._id] || 'PRESENT'} onChange={(event) => setStatuses({ ...statuses, [enrollment._id]: event.target.value })} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200">{attendanceStatuses.map((status) => <option key={status}>{status}</option>)}</select></div>)}</div></div>}
          <div className="flex justify-end gap-3"><Button variant="outline" type="button" onClick={() => setModalOpen(false)} disabled={saving}>Cancel</Button><Button type="submit" loading={saving} disabled={!selectedAssignment}>Save Attendance</Button></div>
        </form>
      </Modal>
    </div>
  );
};

const getMode = (pathname) => {
  const segment = pathname.split('/').filter(Boolean).pop();
  if (segment === 'academic-activity') return 'activity';
  if (segment === 'academic-records') return 'records';
  return segment || 'activity';
};

const normalizeResponse = (response, mode) => {
  const body = response?.data;
  if (!body?.success) throw new Error('Academic activity response was not successful.');

  const data = body.data;
  if (mode === 'activity') {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error('Academic activity response has an unexpected format.');
    }
    return { payload: data, rows: Array.isArray(data.recentActivity) ? data.recentActivity : [] };
  }

  if (mode === 'records') {
    if (!data || typeof data !== 'object' || Array.isArray(data) || !Array.isArray(data.timeline)) {
      throw new Error('Academic records response has an unexpected format.');
    }
    return { payload: data, rows: data.timeline };
  }

  if (!Array.isArray(data)) {
    throw new Error(`${mode} response has an unexpected format.`);
  }
  return { payload: data, rows: data };
};

export const AcademicActivityPage = () => {
  const { user } = useAuth();
  const location = useLocation();
  const mode = getMode(location.pathname);
  const config = pathConfig[mode] || pathConfig.activity;
  const Icon = config.icon;
  const [payload, setPayload] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    setToast('');
    try {
      const response = await config.endpoint({ page: 1, limit: 25, search: search || undefined });
      const normalized = normalizeResponse(response, mode);
      setPayload(normalized.payload);
      setRows(normalized.rows);
      setPagination(response.data?.pagination || null);
    } catch (requestError) {
      setPayload([]);
      setRows([]);
      setPagination(null);
      setError(requestError.response?.data?.message || requestError.message || 'Unable to load academic activity.');
    } finally {
      setLoading(false);
    }
  }, [config.endpoint, mode, search]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (error) setToast(error);
  }, [error]);

  const metrics = useMemo(() => {
    const summary = !Array.isArray(payload) && payload?.summary ? payload.summary : {};
    return [
      { title: 'Total records', value: summary.total ?? pagination?.total ?? rows.length, icon: FileText, color: 'blue' },
      { title: 'Published', value: summary.published ?? rows.filter((row) => row.status === 'PUBLISHED').length, icon: ClipboardCheck, color: 'emerald' },
      { title: 'Recent activity', value: summary.recent ?? rows.length, icon: Activity, color: 'purple' }
    ];
  }, [pagination, payload, rows]);

  if (!user) return null;
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-800 pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="rounded-xl border border-brand-500/20 bg-brand-500/10 p-3 text-brand-400"><Icon className="h-6 w-6" /></div>
          <div>
            <h1 className="text-2xl font-black tracking-tight text-slate-100">{config.title}</h1>
            <p className="mt-1 text-xs text-slate-400">Tenant-scoped academic activity for {user.fullName}</p>
          </div>
        </div>
        <button type="button" onClick={load} disabled={loading} className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 disabled:opacity-50">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {mode === 'activity' && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {metrics.map((metric) => <MetricCard key={metric.title} {...metric} />)}
        </div>
      )}

      <Card title={`${config.title} records`} subtitle="Results are filtered and authorized by the server.">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row">
          <input value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && load()} placeholder="Search records..." className="w-full rounded-lg border border-slate-700 bg-slate-950/50 px-3 py-2 text-sm text-slate-200 outline-none focus:border-brand-500 sm:max-w-sm" />
          <button type="button" onClick={load} className="rounded-lg bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-500">Apply filter</button>
        </div>
        {loading ? <LoadingSpinner label="Loading academic records..." /> : error ? <EmptyState title="Could not load records" description={error} action={<button type="button" onClick={load} className="rounded-lg border border-brand-500/30 px-3 py-2 text-xs text-brand-300">Try again</button>} /> : rows.length === 0 ? <EmptyState title="No academic activity yet" description="Records will appear here after authorized academic activity is recorded." /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead><tr className="border-b border-slate-800 text-slate-500"><th className="px-3 py-3 font-semibold">Date</th><th className="px-3 py-3 font-semibold">Type / Subject</th><th className="px-3 py-3 font-semibold">Student or section</th><th className="px-3 py-3 font-semibold">Status</th></tr></thead>
              <tbody>{rows.map((row, index) => (
                <tr key={row._id || `${row.id}-${index}`} className="border-b border-slate-800/60 text-slate-300">
                  <td className="px-3 py-3">{new Date(row.occurredAt || row.assessmentDate || row.sessionDate || row.createdAt || Date.now()).toLocaleDateString()}</td>
                  <td className="px-3 py-3"><div className="font-semibold text-slate-200">{row.title || row.subjectName || row.activityType || row.eventType || 'Academic record'}</div><div className="text-slate-500">{row.subjectCode || row.assessmentType || ''}</div></td>
                  <td className="px-3 py-3">{row.student?.fullName || row.studentName || row.section?.name || row.sectionName || 'Authorized scope'}</td>
                  <td className="px-3 py-3"><span className="rounded-full border border-slate-700 px-2 py-1 text-[10px] font-semibold">{row.status || 'RECORDED'}</span></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Card>
      {toast && <Toast type="error" message={toast} onClose={() => setToast('')} />}
    </div>
  );
};

import React, { useState } from 'react';
import { Button } from '../common/Button';
import { X, Check, Calendar, FileText, User, AlertTriangle } from 'lucide-react';
import api from '../../services/api';

export const InterventionModal = ({
  student = null,
  warning = null,
  isOpen = false,
  onClose = () => {},
  onCreated = () => {}
}) => {
  const [interventionType, setInterventionType] = useState('ATTENDANCE_COUNSELING');
  const [notes, setNotes] = useState('');
  const [studentVisibleSummary, setStudentVisibleSummary] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [status, setStatus] = useState('PENDING');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen || !student) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!notes.trim() || !studentVisibleSummary.trim()) {
      setError('Both private faculty notes and student-visible guidance are required.');
      return;
    }

    try {
      setLoading(true);
      setError('');
      const payload = {
        studentId: student._id || student.id,
        warningId: warning?._id || null,
        semesterId: student.semesterId?._id || student.semesterId,
        interventionType,
        notes: notes.trim(),
        studentVisibleSummary: studentVisibleSummary.trim(),
        followUpDate: followUpDate || null,
        status
      };

      const res = await api.post('/interventions', payload);
      if (res.data.success) {
        onCreated(res.data.data);
        onClose();
      }
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Failed to record intervention');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div>
            <h3 className="text-base font-bold text-slate-100">Record Academic Support Intervention</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Student: <span className="text-slate-200 font-semibold">{student.fullName}</span> ({student.email})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1.5">
              Intervention Category
            </label>
            <select
              value={interventionType}
              onChange={(e) => setInterventionType(e.target.value)}
              className="w-full rounded-lg bg-slate-800/80 border border-slate-700 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-brand-500"
            >
              <option value="ATTENDANCE_COUNSELING">Attendance Counseling</option>
              <option value="ACADEMIC_GUIDANCE">Academic Guidance</option>
              <option value="FACULTY_MENTORING">Faculty Mentoring</option>
              <option value="STUDY_SUPPORT">Study Support & Tutorials</option>
              <option value="FOLLOW_UP_MEETING">Follow-Up Review Meeting</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1.5">
              Student-Visible Guidance
            </label>
            <textarea
              rows={3}
              value={studentVisibleSummary}
              onChange={(e) => setStudentVisibleSummary(e.target.value)}
              placeholder="Actionable advice visible on the student's dashboard..."
              className="w-full rounded-lg bg-slate-800/80 border border-slate-700 p-3 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-brand-500"
              required
            />
            <p className="text-[10px] text-slate-400 mt-1">This text is visible to the student.</p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1.5">
              Private Faculty Notes (Staff Only)
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Internal mentoring notes, diagnosis, observations..."
              className="w-full rounded-lg bg-slate-800/80 border border-slate-700 p-3 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-brand-500"
              required
            />
            <p className="text-[10px] text-amber-400/80 mt-1">Internal note: Hidden from student profile.</p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1.5">
                Follow-Up Target Date
              </label>
              <input
                type="date"
                value={followUpDate}
                onChange={(e) => setFollowUpDate(e.target.value)}
                className="w-full rounded-lg bg-slate-800/80 border border-slate-700 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1.5">
                Initial Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="w-full rounded-lg bg-slate-800/80 border border-slate-700 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-brand-500"
              >
                <option value="PENDING">Pending</option>
                <option value="IN_PROGRESS">In Progress</option>
                <option value="COMPLETED">Completed</option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
            <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={loading}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={loading}>
              {loading ? 'Saving...' : 'Record Intervention'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};

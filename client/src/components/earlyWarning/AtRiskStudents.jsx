import React, { useState, useEffect } from 'react';
import { Card } from '../common/Card';
import { Button } from '../common/Button';
import {
  AlertTriangle,
  AlertCircle,
  CheckCircle,
  Search,
  Filter,
  UserCheck,
  ChevronDown,
  ChevronUp,
  FileText,
  Clock
} from 'lucide-react';
import api from '../../services/api';
import { InterventionModal } from './InterventionPanel';

export const AtRiskStudents = () => {
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filterLevel, setFilterLevel] = useState('ALL');
  const [search, setSearch] = useState('');
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [expandedStudentId, setExpandedStudentId] = useState(null);
  const [notification, setNotification] = useState('');

  const fetchAssignedStudents = async () => {
    try {
      setLoading(true);
      const res = await api.get('/risk/students', {
        params: { limit: 100 }
      });
      if (res.data.success) {
        setStudents(res.data.data || []);
      }
    } catch (err) {
      console.error('Failed to load assigned students:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAssignedStudents();
  }, []);

  const filtered = students.filter((item) => {
    const studentName = item.studentName || item.studentId?.fullName || item.student?.fullName || '';
    const studentEmail = item.studentEmail || item.studentId?.email || item.student?.email || '';
    const regNo = item.registrationNumber || item.studentId?.registrationNumber || '';
    const riskLevel = item.finalRiskLevel || item.riskLevel || 'LOW';
    const matchesLevel = filterLevel === 'ALL' || riskLevel === filterLevel;
    const matchesSearch =
      !search ||
      studentName.toLowerCase().includes(search.toLowerCase()) ||
      studentEmail.toLowerCase().includes(search.toLowerCase()) ||
      regNo.toLowerCase().includes(search.toLowerCase());
    return matchesLevel && matchesSearch;
  });

  const getRiskBadge = (level) => {
    switch (level) {
      case 'HIGH':
        return 'bg-rose-500/20 text-rose-300 border-rose-500/30';
      case 'MEDIUM':
        return 'bg-amber-500/20 text-amber-300 border-amber-500/30';
      case 'INSUFFICIENT_DATA':
        return 'bg-blue-500/20 text-blue-300 border-blue-500/30';
      case 'LOW':
      default:
        return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30';
    }
  };

  return (
    <Card
      title="Students Requiring Attention"
      subtitle="Early-warning indicators for students in your assigned academic sections"
    >
      <div className="space-y-4">
        {notification && (
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-xs flex items-center justify-between">
            <span>{notification}</span>
            <button onClick={() => setNotification('')} className="text-slate-400 hover:text-slate-200">✕</button>
          </div>
        )}

        {/* Filter Controls */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search by student name or email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-slate-800/80 border border-slate-700 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            {['ALL', 'HIGH', 'MEDIUM', 'LOW', 'INSUFFICIENT_DATA'].map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setFilterLevel(lvl)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition ${
                  filterLevel === lvl
                    ? 'bg-brand-500/20 text-brand-300 border-brand-500/40'
                    : 'bg-slate-800/60 text-slate-400 border-slate-700/60 hover:text-slate-200'
                }`}
              >
                {lvl === 'INSUFFICIENT_DATA' ? 'PENDING' : lvl}
              </button>
            ))}
          </div>
        </div>

        {/* Students Table / List */}
        {loading ? (
          <div className="py-8 text-center text-xs text-slate-400 animate-pulse">
            Loading assigned students...
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400">
            No students found matching the selected filter criteria.
          </div>
        ) : (
          <div className="space-y-2">
            {filtered.map((item) => {
              const studentName = item.studentName || item.studentId?.fullName || item.student?.fullName || 'Student';
              const studentEmail = item.studentEmail || item.studentId?.email || item.student?.email || '';
              const regNo = item.registrationNumber || item.studentId?.registrationNumber || '';
              const sectionCode = item.section?.code || item.sectionId?.code || '';
              const riskLevel = item.finalRiskLevel || item.riskLevel || 'LOW';
              const att = item.attendance || {};
              const overallAtt = item.overallAttendance ?? att.overallPercentage ?? null;
              const avgMarks = item.averageMarks ?? item.academicPerformance?.averageMarks ?? null;
              const isExpanded = expandedStudentId === item._id;
              const modalStudentObj = {
                _id: item.studentId?._id || item.studentId || item._id,
                fullName: studentName,
                email: studentEmail,
                registrationNumber: regNo
              };

              return (
                <div
                  key={item._id}
                  className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 transition hover:border-slate-700/80 space-y-2"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-full bg-slate-800 text-slate-300 flex items-center justify-center font-bold text-xs shrink-0 border border-slate-700">
                        {studentName ? studentName.charAt(0) : 'S'}
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-xs font-bold text-slate-100">{studentName}</h4>
                          <span className={`text-[10px] font-mono px-2 py-0.5 rounded border font-semibold ${getRiskBadge(riskLevel)}`}>
                            {riskLevel}
                          </span>
                          {regNo && (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-brand-300 border border-slate-700">
                              {regNo}
                            </span>
                          )}
                          {sectionCode && (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                              Section {sectionCode}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5">{studentEmail}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 self-end sm:self-center">
                      <div className="text-right">
                        <span className="text-xs font-bold font-mono text-slate-200 block">
                          {overallAtt !== null ? `${overallAtt.toFixed(1)}%` : '—'}
                        </span>
                        <span className="text-[10px] text-slate-400">Attendance</span>
                      </div>

                      {avgMarks !== null && (
                        <div className="text-right hidden sm:block">
                          <span className="text-xs font-bold font-mono text-slate-200 block">
                            {avgMarks.toFixed(1)}%
                          </span>
                          <span className="text-[10px] text-slate-400">Academics</span>
                        </div>
                      )}

                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setSelectedStudent(modalStudentObj);
                          setModalOpen(true);
                        }}
                        className="text-xs py-1"
                      >
                        Intervene
                      </Button>

                      <button
                        type="button"
                        onClick={() => setExpandedStudentId(isExpanded ? null : item._id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition"
                      >
                        {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {/* Expandable Details */}
                  {isExpanded && (
                    <div className="mt-2 pt-3 border-t border-slate-800/80 text-xs space-y-2 bg-slate-950/40 p-3 rounded-lg">
                      {item.riskReasons && item.riskReasons.length > 0 && (
                        <div>
                          <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block mb-1">
                            Triggered Early Warning Indicators
                          </span>
                          <ul className="list-disc list-inside space-y-1 text-slate-300">
                            {item.riskReasons.map((r, i) => (
                              <li key={i}>{r}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {item.attendanceRecovery && (
                        <div className="pt-2 text-slate-300">
                          <strong className="text-slate-200">Recovery Requirement:</strong>{' '}
                          {item.attendanceRecovery.note || `${item.attendanceRecovery.classesRequired || 0} consecutive classes required.`}
                        </div>
                      )}

                      <div className="pt-1 text-[11px] text-slate-500">
                        Last evaluated: {item.evaluationTimestamp ? new Date(item.evaluationTimestamp).toLocaleDateString() : 'N/A'}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <InterventionModal
        student={selectedStudent}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onCreated={(newIntervention) => {
          setNotification(`Intervention successfully recorded for ${selectedStudent?.fullName}.`);
        }}
      />
    </Card>
  );
};

import React from 'react';
import { Card } from '../common/Card';
import { BookOpen, AlertTriangle, CheckCircle, Info } from 'lucide-react';

export const SubjectShortages = ({ subjects = [] }) => {
  if (!subjects || subjects.length === 0) {
    return (
      <Card title="Subject Attendance Breakdown" subtitle="Detailed class participation per subject">
        <p className="text-xs text-slate-400 py-3">No subject attendance records found for this semester.</p>
      </Card>
    );
  }

  return (
    <Card title="Subject Attendance Breakdown" subtitle="Real-time class participation against the 75% institutional threshold">
      <div className="space-y-4">
        {subjects.map((sub, idx) => {
          const hasSessions = (sub.totalClasses || 0) > 0 && typeof sub.percentage === 'number';
          const isShortage = hasSessions && sub.percentage < 75;
          const progressColor = !hasSessions
            ? 'bg-slate-700'
            : sub.percentage >= 75
            ? 'bg-emerald-500'
            : sub.percentage >= 65
            ? 'bg-amber-500'
            : 'bg-rose-500';

          return (
            <div key={idx} className="space-y-1.5 border-b border-slate-800/60 pb-3 last:border-b-0 last:pb-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono font-bold text-brand-300 px-1.5 py-0.5 rounded bg-brand-500/10 border border-brand-500/20">
                    {sub.subjectCode}
                  </span>
                  <span className="text-sm font-semibold text-slate-100">{sub.subjectName}</span>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-400">
                    {hasSessions
                      ? `${sub.attendedClasses || 0} / ${sub.totalClasses} attended`
                      : '0 sessions recorded'}
                  </span>
                  <span className={`text-xs font-bold font-mono px-2 py-0.5 rounded border ${
                    !hasSessions
                      ? 'bg-blue-500/10 text-blue-300 border-blue-500/20'
                      : isShortage
                      ? 'bg-rose-500/20 text-rose-300 border-rose-500/30'
                      : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                  }`}>
                    {hasSessions ? `${sub.percentage.toFixed(1)}%` : 'N/A'}
                  </span>
                </div>
              </div>

              {/* Progress bar container */}
              <div className="relative w-full h-2.5 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${progressColor}`}
                  style={{ width: `${hasSessions ? Math.min(100, Math.max(0, sub.percentage)) : 0}%` }}
                />
                {/* 75% threshold guide line */}
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-white/70 z-10"
                  style={{ left: '75%' }}
                  title="Mandatory 75% Threshold"
                />
              </div>

              {isShortage && (
                <div className="flex items-center gap-1.5 text-[11px] text-rose-400 font-medium pt-0.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>Below 75% mandatory threshold. Priority attendance required.</span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
};

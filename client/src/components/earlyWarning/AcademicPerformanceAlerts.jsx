import React from 'react';
import { Card } from '../common/Card';
import { Award, AlertTriangle, CheckCircle } from 'lucide-react';

export const AcademicPerformanceAlerts = ({ academic = {} }) => {
  const avgMarks = academic.normalizedAverage ?? null;
  const isPassing = avgMarks !== null && avgMarks >= 40;
  const subjectPerformance = academic.subjectPerformance || [];

  return (
    <Card
      title="Academic Performance Indicators"
      subtitle="Continuous assessment averages compared to the 40% institutional passing benchmark"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="p-3.5 rounded-xl bg-slate-800/60 border border-slate-700/60 flex items-center justify-between">
            <div>
              <span className="text-[11px] uppercase tracking-wider text-slate-400 font-medium">Cumulative Average</span>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="text-2xl font-black text-slate-100">
                  {avgMarks !== null ? `${avgMarks.toFixed(1)}%` : 'No marks logged'}
                </span>
              </div>
            </div>
            {avgMarks !== null && (
              <span className={`text-xs font-bold font-mono px-2.5 py-1 rounded-full border ${
                isPassing
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                  : 'bg-rose-500/20 text-rose-300 border-rose-500/30'
              }`}>
                {isPassing ? 'Passing' : 'Below Benchmark'}
              </span>
            )}
          </div>

          <div className="p-3.5 rounded-xl bg-slate-800/60 border border-slate-700/60">
            <span className="text-[11px] uppercase tracking-wider text-slate-400 font-medium">Passing Benchmark</span>
            <div className="mt-1">
              <span className="text-2xl font-black text-brand-300">40.0%</span>
              <p className="text-[11px] text-slate-400 mt-0.5">Minimum required normalized score</p>
            </div>
          </div>
        </div>

        {subjectPerformance.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-slate-800/80">
            <span className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold block">
              Subject Assessment Performance
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {subjectPerformance.map((sub, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between p-2.5 rounded-lg bg-slate-800/40 border border-slate-700/50 text-xs"
                >
                  <div>
                    <span className="font-semibold text-slate-200 block">{sub.subjectName}</span>
                    <span className="text-[10px] font-mono text-slate-400">{sub.subjectCode} · {sub.totalAssessments || 0} assessments</span>
                  </div>
                  <span className={`font-mono font-bold px-2 py-0.5 rounded border ${
                    sub.averageMarks === null
                      ? 'bg-slate-800 text-slate-400 border-slate-700'
                      : sub.averageMarks >= 40
                      ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20'
                      : 'bg-rose-500/10 text-rose-300 border-rose-500/20'
                  }`}>
                    {sub.averageMarks !== null ? `${sub.averageMarks.toFixed(1)}%` : '—'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Card>
  );
};

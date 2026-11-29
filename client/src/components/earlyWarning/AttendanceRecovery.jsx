import React from 'react';
import { Card } from '../common/Card';
import { ShieldCheck, CalendarCheck, AlertCircle, Info } from 'lucide-react';

export const AttendanceRecovery = ({ recovery = {}, overallAttendance = null }) => {
  const currentAttendance = overallAttendance ?? recovery.currentAttendance ?? null;
  const isDataAvailable = currentAttendance !== null && typeof currentAttendance === 'number';
  const isEligible = isDataAvailable && currentAttendance >= 75;
  const classesNeeded = isDataAvailable ? (recovery.classesRequired || 0) : null;

  return (
    <Card
      title="Attendance Recovery Calculator"
      subtitle="Dynamic recovery projections based on consecutive upcoming classes"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div className="p-3 rounded-xl bg-slate-800/60 border border-slate-700/60">
            <span className="text-[11px] uppercase tracking-wider text-slate-400 font-medium">Current Status</span>
            <div className="mt-1 flex items-baseline gap-1">
              <span className="text-xl font-bold text-slate-100">
                {isDataAvailable ? `${currentAttendance.toFixed(1)}%` : 'N/A'}
              </span>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-800/60 border border-slate-700/60">
            <span className="text-[11px] uppercase tracking-wider text-slate-400 font-medium">Target Threshold</span>
            <div className="mt-1 flex items-baseline gap-1">
              <span className="text-xl font-bold text-brand-300">75.0%</span>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-800/60 border border-slate-700/60 col-span-2 sm:col-span-1">
            <span className="text-[11px] uppercase tracking-wider text-slate-400 font-medium">Classes Required</span>
            <div className="mt-1 flex items-baseline gap-1">
              <span className={`text-xl font-bold ${!isDataAvailable ? 'text-slate-400' : classesNeeded > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
                {isDataAvailable ? classesNeeded : 'N/A'}
              </span>
              {isDataAvailable && <span className="text-xs text-slate-400">consecutive</span>}
            </div>
          </div>
        </div>

        <div className={`rounded-xl p-3.5 border text-xs flex items-start gap-3 ${
          !isDataAvailable
            ? 'bg-blue-500/10 border-blue-500/20 text-blue-200'
            : isEligible
            ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300'
            : 'bg-amber-500/10 border-amber-500/20 text-amber-200'
        }`}>
          {!isDataAvailable ? (
            <Info className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
          ) : isEligible ? (
            <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          )}
          <div className="space-y-0.5">
            <span className="font-semibold block text-slate-200">
              {!isDataAvailable
                ? 'Academic Data Collection in Progress'
                : isEligible
                ? 'Target Attendance Satisfied'
                : 'Attendance Improvement Path'}
            </span>
            <p className="leading-relaxed text-slate-300">
              {!isDataAvailable
                ? 'No class sessions have been recorded yet for your current term. Attendance recovery targets will activate as attendance is logged.'
                : (recovery.note || (isEligible
                  ? 'Your cumulative attendance meets the institutional threshold of 75%.'
                  : `You must attend the next ${classesNeeded} consecutive scheduled classes without absence to regain standard examination eligibility.`))}
            </p>
          </div>
        </div>
      </div>
    </Card>
  );
};

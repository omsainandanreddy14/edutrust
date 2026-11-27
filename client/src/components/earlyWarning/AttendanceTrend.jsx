import React from 'react';
import { Card } from '../common/Card';
import { TrendingUp, TrendingDown, Minus, Activity } from 'lucide-react';

export const AttendanceTrend = ({
  trend = 'STABLE',
  weeklyHistory = [],
  consecutiveAbsences = 0,
  declinePercentagePoints = 0
}) => {
  const getTrendBadge = (status) => {
    switch (status) {
      case 'IMPROVING':
        return {
          icon: TrendingUp,
          label: 'Improving Trajectory',
          className: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
        };
      case 'DECLINING':
        return {
          icon: TrendingDown,
          label: 'Declining Trajectory',
          className: 'bg-rose-500/20 text-rose-300 border-rose-500/30'
        };
      case 'STABLE':
      default:
        return {
          icon: Minus,
          label: 'Stable Participation',
          className: 'bg-blue-500/20 text-blue-300 border-blue-500/30'
        };
    }
  };

  const badgeConfig = getTrendBadge(trend);
  const Icon = badgeConfig.icon;

  return (
    <Card
      title="Attendance Velocity & Trends"
      subtitle="14-day rolling comparison and streak detection"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${badgeConfig.className}`}>
              <Icon className="w-3.5 h-3.5" />
              <span>{badgeConfig.label}</span>
            </span>
            {trend === 'DECLINING' && declinePercentagePoints > 0 && (
              <span className="text-xs text-rose-400 font-mono">
                (-{declinePercentagePoints.toFixed(1)}% pts)
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-400">Absence Streak:</span>
            <span className={`font-mono font-bold px-2 py-0.5 rounded border ${
              consecutiveAbsences >= 3
                ? 'bg-rose-500/20 text-rose-300 border-rose-500/30'
                : 'bg-slate-800 text-slate-300 border-slate-700'
            }`}>
              {consecutiveAbsences} consecutive
            </span>
          </div>
        </div>

        {/* Weekly breakdown cards/bars */}
        {weeklyHistory && weeklyHistory.length > 0 ? (
          <div className="space-y-2 pt-2 border-t border-slate-800/80">
            <div className="flex items-center justify-between text-[11px] text-slate-400 font-semibold">
              <span className="uppercase tracking-wider">Weekly Attendance Timeline</span>
              <span className="text-[10px] text-emerald-400 font-normal">75% Benchmark Threshold</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-8 gap-2">
              {weeklyHistory.map((w, idx) => {
                const isUnavailable = w.percentage === null || w.percentage === undefined || w.totalClasses === 0;
                return (
                  <div
                    key={idx}
                    className="rounded-lg bg-slate-800/60 border border-slate-700/60 p-2 text-center flex flex-col justify-between"
                  >
                    <span className="text-[10px] text-slate-300 font-semibold block">W{w.week || idx + 1}</span>
                    {w.dateRange && (
                      <span className="text-[9px] text-slate-400 block truncate my-0.5" title={w.dateRange}>
                        {w.dateRange}
                      </span>
                    )}
                    <span className={`text-xs font-bold font-mono mt-1 ${
                      isUnavailable
                        ? 'text-slate-400'
                        : w.percentage >= 75
                        ? 'text-emerald-400'
                        : 'text-rose-400'
                    }`}>
                      {isUnavailable ? 'Unavailable' : `${w.percentage.toFixed(1)}%`}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="text-xs text-slate-400 py-2">
            Multi-week breakdown will populate as semester progresses.
          </div>
        )}
      </div>
    </Card>
  );
};

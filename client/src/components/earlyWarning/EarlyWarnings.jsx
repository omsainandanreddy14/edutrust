import React, { useState } from 'react';
import { Card } from '../common/Card';
import { Button } from '../common/Button';
import { AlertTriangle, AlertCircle, Info, CheckCircle2, Check, Clock, ChevronDown, ChevronUp } from 'lucide-react';
import api from '../../services/api';

export const EarlyWarnings = ({
  warnings = [],
  riskAssessment = null,
  onAcknowledge = () => {},
  loading = false
}) => {
  const [acknowledgingId, setAcknowledgingId] = useState(null);
  const [showAll, setShowAll] = useState(false);

  // Sort active warnings with CRITICAL priority first, then WARNING, then INFO
  const severityRank = { CRITICAL: 1, WARNING: 2, INFO: 3 };
  const activeWarnings = warnings
    .filter(w => w.status === 'ACTIVE')
    .sort((a, b) => (severityRank[a.severity] || 99) - (severityRank[b.severity] || 99));

  const visibleActiveWarnings = showAll ? activeWarnings : activeWarnings.slice(0, 3);
  const acknowledgedWarnings = warnings.filter(w => w.status === 'ACKNOWLEDGED');

  const handleAcknowledge = async (warningId) => {
    try {
      setAcknowledgingId(warningId);
      const res = await api.patch(`/warnings/${warningId}/acknowledge`);
      if (res.data.success) {
        onAcknowledge(warningId, res.data.data);
      }
    } catch (err) {
      console.error('Failed to acknowledge warning:', err);
    } finally {
      setAcknowledgingId(null);
    }
  };

  const getSeverityConfig = (severity) => {
    switch (severity) {
      case 'CRITICAL':
        return {
          icon: AlertTriangle,
          badgeClass: 'bg-rose-500/20 text-rose-300 border-rose-500/30',
          borderClass: 'border-rose-500/30 bg-rose-950/15',
          label: 'Priority Advisory'
        };
      case 'WARNING':
        return {
          icon: AlertCircle,
          badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
          borderClass: 'border-amber-500/30 bg-amber-950/15',
          label: 'Attendance Advisory'
        };
      case 'INFO':
      default:
        return {
          icon: Info,
          badgeClass: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
          borderClass: 'border-blue-500/30 bg-blue-950/15',
          label: 'Information Notice'
        };
    }
  };

  if (loading) {
    return (
      <Card title="Academic Early Warnings">
        <div className="py-6 text-center text-xs text-slate-400 animate-pulse">
          Loading early warning indicators...
        </div>
      </Card>
    );
  }

  // Case 1: Insufficient data or Not Evaluated or No sessions recorded
  const totalClasses = riskAssessment?.attendance?.totalClasses ?? 0;
  const isDataInsufficient =
    !riskAssessment ||
    riskAssessment.riskLevel === 'INSUFFICIENT_DATA' ||
    riskAssessment.riskLevel === 'NOT_EVALUATED' ||
    riskAssessment.dataStatus === 'INSUFFICIENT' ||
    (totalClasses < 3 && activeWarnings.some(w => w.warningType === 'INSUFFICIENT_DATA'));

  if (isDataInsufficient) {
    return (
      <div className="rounded-xl border border-blue-500/30 bg-blue-950/20 p-5 space-y-3">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-lg bg-blue-500/10 text-blue-400 border border-blue-500/20">
            <Info className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-bold text-slate-100">Academic & Attendance Data Collection in Progress</h3>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded border border-blue-500/30 bg-blue-500/20 text-blue-300">
                Notice
              </span>
            </div>
            <p className="text-xs text-slate-300 mt-1">
              Fewer than 3 lecture sessions or graded assessments have been recorded for your current semester.
              Performance indicators and attendance tracking will activate as upcoming sessions are logged.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Case 2: Positive on-track state (0 active warnings and valid data with at least 3 sessions)
  if (
    activeWarnings.length === 0 &&
    acknowledgedWarnings.length === 0 &&
    (riskAssessment?.riskLevel === 'LOW' || !riskAssessment?.riskLevel) &&
    totalClasses >= 3
  ) {
    return (
      <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-5 space-y-2">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-bold text-slate-100">You're On Track</h3>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded border border-emerald-500/30 bg-emerald-500/20 text-emerald-300">
                Satisfactory · Low Risk
              </span>
            </div>
            <p className="text-xs text-slate-300 mt-1">
              Your overall attendance and academic performance meet all institutional requirements. Continue maintaining your consistent class participation!
            </p>
            {riskAssessment?.attendance?.overallPercentage !== undefined && (
              <p className="text-xs text-emerald-400/90 font-medium mt-1">
                Current Attendance: {riskAssessment.attendance.overallPercentage}% · Minimum Required: 75.0%
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Case 3: Display active and acknowledged warnings
  return (
    <div className="space-y-4" id="academic-early-warnings">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-lg font-bold text-slate-100">Academic Early Warnings</h2>
          <span className="text-xs font-mono px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/30 font-bold">
            {activeWarnings.length} Active
          </span>
          {riskAssessment?.riskLevel && (
            <span
              className={`text-xs font-mono font-bold px-2.5 py-0.5 rounded border ${
                riskAssessment.riskLevel === 'HIGH'
                  ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                  : riskAssessment.riskLevel === 'MEDIUM'
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  : riskAssessment.riskLevel === 'LOW'
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : 'bg-blue-500/20 text-blue-300 border-blue-500/40'
              }`}
            >
              Predicted Risk: {riskAssessment.riskLevel}
              {riskAssessment.riskScore !== null && riskAssessment.riskScore !== undefined ? ` (${riskAssessment.riskScore}/100)` : ''}
            </span>
          )}
        </div>
        <span className="text-xs text-slate-400">
          Last evaluated: {riskAssessment?.evaluatedAt ? new Date(riskAssessment.evaluatedAt).toLocaleDateString() : 'Recent'}
        </span>
      </div>

      {visibleActiveWarnings.length === 0 && acknowledgedWarnings.length === 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 text-xs text-slate-300">
          Current calculated risk level is <strong className="text-amber-200">{riskAssessment?.riskLevel}</strong>. Monitor class attendance and upcoming assignments to maintain good academic standing.
        </div>
      )}

      <div className="grid gap-2.5">
        {visibleActiveWarnings.map((warning) => {
          const config = getSeverityConfig(warning.severity);
          const Icon = config.icon;
          return (
            <div
              key={warning._id}
              className={`rounded-xl border ${config.borderClass} p-3.5 transition shadow-sm`}
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="p-2 rounded-lg bg-slate-900 border border-slate-800 shrink-0">
                    <Icon className="w-4 h-4 text-rose-400" />
                  </div>
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-sm font-bold text-slate-100">{warning.title}</h4>
                      <span className={`text-[10px] font-mono px-2 py-0.5 rounded border ${config.badgeClass}`}>
                        {config.label}
                      </span>
                      {warning.subjectId && (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                          {warning.subjectId.code}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">{warning.message}</p>
                    {warning.recommendation && (
                      <div className="mt-2 text-xs text-brand-300 bg-brand-500/10 border border-brand-500/20 rounded-lg p-2.5">
                        <strong className="text-brand-200">Recommended Action:</strong> {warning.recommendation}
                      </div>
                    )}
                    <div className="text-[11px] text-slate-400 flex items-center gap-1.5 pt-1">
                      <Clock className="w-3 h-3" />
                      <span>First identified: {new Date(warning.firstDetectedAt).toLocaleDateString()}</span>
                    </div>
                  </div>
                </div>

                <div className="sm:self-center shrink-0">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleAcknowledge(warning._id)}
                    disabled={acknowledgingId === warning._id}
                    className="w-full sm:w-auto text-xs"
                  >
                    <Check className="w-3.5 h-3.5 mr-1" />
                    <span>{acknowledgingId === warning._id ? 'Saving...' : 'Acknowledge'}</span>
                  </Button>
                </div>
              </div>
            </div>
          );
        })}

        {activeWarnings.length > 3 && (
          <button
            type="button"
            onClick={() => setShowAll(!showAll)}
            className="flex items-center justify-center gap-1.5 text-xs text-brand-400 hover:text-brand-300 font-medium py-1.5 px-4 rounded-lg border border-brand-500/30 bg-brand-500/10 hover:bg-brand-500/20 transition mx-auto mt-1"
          >
            <span>{showAll ? 'Show Fewer Warnings' : `View All Warnings (${activeWarnings.length})`}</span>
            {showAll ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        )}

        {acknowledgedWarnings.map((warning) => {
          const config = getSeverityConfig(warning.severity);
          return (
            <div
              key={warning._id}
              className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 opacity-80"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <h4 className="text-sm font-semibold text-slate-300">{warning.title}</h4>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">
                      Acknowledged
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">{warning.message}</p>
                </div>
                <span className="text-[10px] text-slate-400 flex items-center gap-1">
                  <Check className="w-3 h-3 text-emerald-400" />
                  <span>Acknowledged {new Date(warning.acknowledgedAt).toLocaleDateString()}</span>
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

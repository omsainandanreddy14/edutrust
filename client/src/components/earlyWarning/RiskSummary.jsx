import React, { useState, useEffect } from 'react';
import { Card, MetricCard } from '../common/Card';
import { AlertTriangle, AlertCircle, CheckCircle, ShieldAlert, Users, Layers, Activity } from 'lucide-react';
import api from '../../services/api';

export const RiskSummary = () => {
  const [summary, setSummary] = useState(null);
  const [riskStats, setRiskStats] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchOverview = async () => {
      try {
        setLoading(true);
        const [sumRes, riskRes] = await Promise.all([
          api.get('/warnings/summary').catch(() => ({ data: { data: null } })),
          api.get('/risk/dashboard').catch(() => ({ data: { data: null } }))
        ]);

        if (sumRes.data?.data) {
          setSummary(sumRes.data.data);
        }
        if (riskRes.data?.data) {
          setRiskStats(riskRes.data.data);
        }
      } catch (err) {
        console.error('Failed to load risk summary overview:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchOverview();
  }, []);

  if (loading) {
    return (
      <Card title="Academic Early Warning Overview">
        <div className="py-8 text-center text-xs text-slate-400 animate-pulse">
          Loading institutional early warning summary...
        </div>
      </Card>
    );
  }

  const riskDist = riskStats?.riskDistribution || riskStats?.riskLevelBreakdown || {
    HIGH: 0,
    MEDIUM: 0,
    LOW: 0,
    INSUFFICIENT_DATA: 0
  };

  const totalEvaluated = riskStats?.summary?.totalEvaluated ?? (
    (riskDist.HIGH || 0) + (riskDist.MEDIUM || 0) + (riskDist.LOW || 0) + (riskDist.INSUFFICIENT_DATA || 0)
  );

  const totalEnrolled = riskStats?.summary?.totalEnrolled ?? totalEvaluated;
  const totalEligible = riskStats?.summary?.totalEligible ?? totalEnrolled;
  const notEvaluatedCount = riskStats?.summary?.notEvaluatedCount ?? Math.max(0, totalEligible - totalEvaluated);
  const coveragePercentage = riskStats?.summary?.coveragePercentage ?? (
    totalEligible > 0 ? Math.round((totalEvaluated / totalEligible) * 100) : (totalEvaluated > 0 ? 100 : 0)
  );

  const denominator = Math.max(totalEligible, totalEvaluated, 1);

  return (
    <Card
      title="Academic Early Warning Overview"
      subtitle="Institutional performance risk indicators and active early warning monitoring"
    >
      <div className="space-y-6">
        {/* Metric Cards Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-4 rounded-xl bg-slate-800/60 border border-slate-700/60">
            <span className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold block">Total Evaluated</span>
            <span className="text-2xl font-black text-slate-100 mt-1 block">{totalEvaluated}</span>
            <span className="text-[11px] text-slate-400">{coveragePercentage}% of {totalEligible} eligible</span>
          </div>

          <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20">
            <span className="text-[11px] uppercase tracking-wider text-rose-300 font-semibold block">High Risk Students</span>
            <span className="text-2xl font-black text-rose-400 mt-1 block">{riskDist.HIGH || 0}</span>
            <span className="text-[11px] text-rose-400/80">Requires urgent action</span>
          </div>

          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/20">
            <span className="text-[11px] uppercase tracking-wider text-amber-300 font-semibold block">Medium Risk</span>
            <span className="text-2xl font-black text-amber-400 mt-1 block">{riskDist.MEDIUM || 0}</span>
            <span className="text-[11px] text-amber-400/80">Preventive monitoring</span>
          </div>

          <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
            <span className="text-[11px] uppercase tracking-wider text-emerald-300 font-semibold block">Low Risk</span>
            <span className="text-2xl font-black text-emerald-400 mt-1 block">{riskDist.LOW || 0}</span>
            <span className="text-[11px] text-emerald-400/80">Satisfactory parameters</span>
          </div>
        </div>

        {/* Warning Metrics Row */}
        {summary && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-800/80">
            <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800">
              <span className="text-[10px] text-slate-400 uppercase font-semibold">Active Warnings</span>
              <span className="text-lg font-bold text-slate-200 block mt-0.5">{summary.active || 0}</span>
            </div>

            <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800">
              <span className="text-[10px] text-rose-400 uppercase font-semibold">Critical Severity</span>
              <span className="text-lg font-bold text-rose-400 block mt-0.5">{summary.critical || 0}</span>
            </div>

            <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800">
              <span className="text-[10px] text-slate-400 uppercase font-semibold">Acknowledged</span>
              <span className="text-lg font-bold text-slate-200 block mt-0.5">{summary.acknowledged || 0}</span>
            </div>

            <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800">
              <span className="text-[10px] text-emerald-400 uppercase font-semibold">Resolved Issues</span>
              <span className="text-lg font-bold text-emerald-400 block mt-0.5">{summary.resolved || 0}</span>
            </div>
          </div>
        )}

        {/* Risk Distribution Visual Bar */}
        {(totalEligible > 0 || totalEvaluated > 0) && (
          <div className="space-y-2 pt-2 border-t border-slate-800/80">
            <div className="flex justify-between text-xs text-slate-400">
              <span>Risk Classification Breakdown</span>
              <span>
                {coveragePercentage}% coverage ({totalEvaluated}/{totalEligible} eligible students)
              </span>
            </div>
            <div className="w-full h-3 rounded-full bg-slate-800 overflow-hidden flex">
              <div
                style={{ width: `${((riskDist.HIGH || 0) / denominator) * 100}%` }}
                className="h-full bg-rose-500"
                title={`High Risk: ${riskDist.HIGH || 0}`}
              />
              <div
                style={{ width: `${((riskDist.MEDIUM || 0) / denominator) * 100}%` }}
                className="h-full bg-amber-500"
                title={`Medium Risk: ${riskDist.MEDIUM || 0}`}
              />
              <div
                style={{ width: `${((riskDist.LOW || 0) / denominator) * 100}%` }}
                className="h-full bg-emerald-500"
                title={`Low Risk: ${riskDist.LOW || 0}`}
              />
              <div
                style={{ width: `${((riskDist.INSUFFICIENT_DATA || 0) / denominator) * 100}%` }}
                className="h-full bg-blue-500"
                title={`Data Pending: ${riskDist.INSUFFICIENT_DATA || 0}`}
              />
              {notEvaluatedCount > 0 && (
                <div
                  style={{ width: `${(notEvaluatedCount / denominator) * 100}%` }}
                  className="h-full bg-slate-600"
                  title={`Not Evaluated: ${notEvaluatedCount}`}
                />
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 pt-1">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-rose-500" /> High ({riskDist.HIGH || 0})
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-500" /> Medium ({riskDist.MEDIUM || 0})
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500" /> Low ({riskDist.LOW || 0})
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-blue-500" /> Data Pending ({riskDist.INSUFFICIENT_DATA || 0})
              </span>
              {notEvaluatedCount > 0 && (
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-slate-500" /> Not Evaluated ({notEvaluatedCount})
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </Card>
  );
};

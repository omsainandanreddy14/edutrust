import React from 'react';
import { Card } from '../common/Card';
import { Sparkles, ArrowRight, CheckCircle2, ShieldAlert } from 'lucide-react';

export const Recommendations = ({ recommendations = [] }) => {
  if (!recommendations || recommendations.length === 0) return null;

  return (
    <Card
      title="Personalized Recommendations"
      subtitle="Tailored actionable guidance based on your current academic and attendance metrics"
    >
      <div className="space-y-2.5">
        {recommendations.map((rec, idx) => {
          const isCritical = rec.priority === 'CRITICAL' || rec.priority === 'HIGH';
          const isPositive = rec.category === 'POSITIVE';

          return (
            <div
              key={idx}
              className={`flex items-start gap-3 p-3 rounded-xl border text-xs transition ${
                isPositive
                  ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300'
                  : isCritical
                  ? 'bg-brand-500/10 border-brand-500/20 text-slate-200'
                  : 'bg-slate-800/40 border-slate-700/50 text-slate-300'
              }`}
            >
              <div className="mt-0.5 shrink-0">
                {isPositive ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                ) : isCritical ? (
                  <Sparkles className="w-4 h-4 text-brand-400" />
                ) : (
                  <ArrowRight className="w-4 h-4 text-slate-400" />
                )}
              </div>
              <p className="leading-relaxed">{rec.text || rec}</p>
            </div>
          );
        })}
      </div>
    </Card>
  );
};

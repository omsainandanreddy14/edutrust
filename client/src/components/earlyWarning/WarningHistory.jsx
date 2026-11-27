import React, { useState } from 'react';
import { Card } from '../common/Card';
import { History, ChevronDown, ChevronUp, CheckCircle, Clock } from 'lucide-react';

export const WarningHistory = ({ warnings = [] }) => {
  const [expanded, setExpanded] = useState(false);

  const resolved = warnings.filter(w => w.status === 'RESOLVED');

  if (resolved.length === 0) return null;

  return (
    <Card
      title="Resolved Early Warnings History"
      subtitle="Historical log of resolved performance issues"
      action={
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          className="flex items-center gap-1 text-xs text-brand-400 hover:text-brand-300 transition font-medium"
        >
          <span>{expanded ? 'Hide History' : `Show (${resolved.length})`}</span>
          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      }
    >
      {expanded && (
        <div className="space-y-2 mt-2 pt-2 border-t border-slate-800/80">
          {resolved.map((w) => (
            <div
              key={w._id}
              className="p-3 rounded-xl bg-slate-800/30 border border-slate-800 flex items-start justify-between gap-3 text-xs opacity-75"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-300">{w.title}</span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">
                    Resolved
                  </span>
                </div>
                <p className="text-slate-400">{w.message}</p>
              </div>

              <div className="text-right text-[11px] text-slate-400 shrink-0">
                <span className="flex items-center gap-1 text-emerald-400">
                  <CheckCircle className="w-3 h-3" />
                  <span>Resolved {w.resolvedAt ? new Date(w.resolvedAt).toLocaleDateString() : 'Yes'}</span>
                </span>
                <span className="text-[10px] block mt-0.5">
                  Detected {new Date(w.firstDetectedAt).toLocaleDateString()}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
};

import React, { useEffect, useState } from 'react';
import api from '../../services/api';
import { Card, MetricCard } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import {
  Brain,
  GitCompare,
  Award,
  Database,
  CheckCircle2,
  AlertTriangle,
  BarChart3,
  Sliders,
  Info,
  Clock,
  ShieldAlert,
  Play,
  Layers,
  Calendar
} from 'lucide-react';

const GraphImage = ({ filename, title, className = '' }) => {
  const [src, setSrc] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl = null;
    setSrc(null);
    setError(false);

    api
      .get(`/risk/ml/graphs/${encodeURIComponent(filename)}`, { responseType: 'blob' })
      .then((res) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(res.data);
        setSrc(objectUrl);
      })
      .catch(() => {
        if (active) setError(true);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [filename]);

  if (error) {
    return (
      <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-6 text-center text-xs text-slate-500">
        Graph unavailable: {filename}
      </div>
    );
  }

  if (!src) {
    return (
      <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-8 text-center text-xs text-slate-400 animate-pulse">
        Loading visualization...
      </div>
    );
  }

  return (
    <div className={`rounded-xl border border-slate-800 bg-white/95 p-3 overflow-hidden ${className}`}>
      {title && <p className="text-xs font-bold text-slate-800 mb-2">{title}</p>}
      <img src={src} alt={title || filename} className="w-full h-auto rounded object-contain" />
    </div>
  );
};

const fmtNum = (val, digits = 4) => {
  if (val === null || val === undefined || Number.isNaN(val)) return 'N/A';
  return Number(val).toFixed(digits);
};

const fmtPct = (val) => {
  if (val === null || val === undefined || Number.isNaN(val)) return 'N/A';
  return `${(Number(val) * 100).toFixed(2)}%`;
};

const PRESET_PROFILES = {
  at_risk: {
    label: 'High-Risk Declining Student',
    features: {
      overall_attendance_pct: 61.5,
      total_eligible_sessions: 40,
      attended_sessions: 25,
      absent_sessions: 15,
      recent_14d_attendance_pct: 45.0,
      prev_14d_attendance_pct: 75.0,
      attendance_decline_pct_points: 30.0,
      lowest_subject_attendance_pct: 42.0,
      subjects_below_threshold_count: 3,
      current_consecutive_absences: 4,
      max_consecutive_absences: 5,
      absence_frequency: 0.375,
      is_trend_declining: 1,
      avg_normalized_marks: 36.5,
      recent_assessment_avg: 32.0,
      prev_assessment_avg: 44.0,
      academic_decline_points: 12.0,
      completed_assessments_count: 4,
      assessment_participation_rate: 1.0,
      subjects_academic_difficulties_count: 2,
      attendance_records_count: 40,
      assessment_results_count: 4,
      missing_attendance_indicator: 0,
      missing_academic_indicator: 0,
      is_data_sufficient: 1
    }
  },
  moderate: {
    label: 'Borderline Moderate Risk Student',
    features: {
      overall_attendance_pct: 74.0,
      total_eligible_sessions: 50,
      attended_sessions: 37,
      absent_sessions: 13,
      recent_14d_attendance_pct: 70.0,
      prev_14d_attendance_pct: 78.0,
      attendance_decline_pct_points: 8.0,
      lowest_subject_attendance_pct: 64.0,
      subjects_below_threshold_count: 2,
      current_consecutive_absences: 1,
      max_consecutive_absences: 2,
      absence_frequency: 0.26,
      is_trend_declining: 0,
      avg_normalized_marks: 54.0,
      recent_assessment_avg: 52.0,
      prev_assessment_avg: 56.0,
      academic_decline_points: 4.0,
      completed_assessments_count: 5,
      assessment_participation_rate: 1.0,
      subjects_academic_difficulties_count: 1,
      attendance_records_count: 50,
      assessment_results_count: 5,
      missing_attendance_indicator: 0,
      missing_academic_indicator: 0,
      is_data_sufficient: 1
    }
  },
  low_risk: {
    label: 'On-Track Low Risk Student',
    features: {
      overall_attendance_pct: 92.5,
      total_eligible_sessions: 60,
      attended_sessions: 55,
      absent_sessions: 4,
      recent_14d_attendance_pct: 95.0,
      prev_14d_attendance_pct: 90.0,
      attendance_decline_pct_points: -5.0,
      lowest_subject_attendance_pct: 83.3,
      subjects_below_threshold_count: 0,
      current_consecutive_absences: 0,
      max_consecutive_absences: 1,
      absence_frequency: 0.067,
      is_trend_declining: 0,
      avg_normalized_marks: 79.0,
      recent_assessment_avg: 82.0,
      prev_assessment_avg: 76.0,
      academic_decline_points: -6.0,
      completed_assessments_count: 5,
      assessment_participation_rate: 1.0,
      subjects_academic_difficulties_count: 0,
      attendance_records_count: 60,
      assessment_results_count: 5,
      missing_attendance_indicator: 0,
      missing_academic_indicator: 0,
      is_data_sufficient: 1
    }
  },
  insufficient: {
    label: 'Insufficient Data Edge Case (<3 sessions, 0 marks)',
    features: {
      overall_attendance_pct: 100.0,
      total_eligible_sessions: 2,
      attended_sessions: 2,
      absent_sessions: 0,
      recent_14d_attendance_pct: 0.0,
      prev_14d_attendance_pct: 0.0,
      attendance_decline_pct_points: 0.0,
      lowest_subject_attendance_pct: 0.0,
      subjects_below_threshold_count: 0,
      current_consecutive_absences: 0,
      max_consecutive_absences: 0,
      absence_frequency: 0.0,
      is_trend_declining: 0,
      avg_normalized_marks: 0.0,
      recent_assessment_avg: 0.0,
      prev_assessment_avg: 0.0,
      academic_decline_points: 0.0,
      completed_assessments_count: 0,
      assessment_participation_rate: 0.0,
      subjects_academic_difficulties_count: 0,
      attendance_records_count: 2,
      assessment_results_count: 0,
      missing_attendance_indicator: 1,
      missing_academic_indicator: 1,
      is_data_sufficient: 0
    }
  }
};

export const MLComparisonPage = () => {
  const [activeTab, setActiveTab] = useState('overview');
  const [report, setReport] = useState(null);
  const [mlServiceLive, setMlServiceLive] = useState(false);
  const [dataSource, setDataSource] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Prediction Comparison state
  const [students, setStudents] = useState([]);
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [selectedPreset, setSelectedPreset] = useState('at_risk');
  const [customFeatures, setCustomFeatures] = useState(PRESET_PROFILES.at_risk.features);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareResult, setCompareResult] = useState(null);
  const [compareError, setCompareError] = useState(null);

  useEffect(() => {
    const fetchAll = async () => {
      try {
        setLoading(true);
        setError(null);
        const [compRes, stuRes] = await Promise.all([
          api.get('/risk/ml/comparison'),
          api.get('/risk/students', { params: { limit: 100 } }).catch(() => ({ data: { data: [] } }))
        ]);

        if (compRes.data?.success && compRes.data?.data) {
          setReport(compRes.data.data);
          setMlServiceLive(Boolean(compRes.data.mlServiceLive));
          setDataSource(compRes.data.source || 'unknown');
        } else {
          setError('Comparison metrics payload was empty.');
        }

        if (stuRes.data?.data) {
          setStudents(stuRes.data.data);
        }
      } catch (err) {
        setError(err.response?.data?.message || 'Failed to load ML comparison analytics.');
      } finally {
        setLoading(false);
      }
    };
    fetchAll();
  }, []);

  const handlePresetChange = (key) => {
    setSelectedPreset(key);
    setSelectedStudentId('');
    setCustomFeatures({ ...PRESET_PROFILES[key].features });
  };

  const handleFeatureFieldChange = (field, value) => {
    const numericVal = value === '' ? 0 : Number(value);
    setCustomFeatures((prev) => {
      const next = { ...prev, [field]: Number.isNaN(numericVal) ? 0 : numericVal };
      next.attendance_records_count = next.total_eligible_sessions;
      next.assessment_results_count = next.completed_assessments_count;
      next.missing_attendance_indicator = next.total_eligible_sessions < 3 ? 1 : 0;
      next.missing_academic_indicator = next.completed_assessments_count === 0 ? 1 : 0;
      next.is_data_sufficient = next.total_eligible_sessions >= 5 && next.completed_assessments_count >= 1 ? 1 : 0;
      return next;
    });
  };

  const runSideBySideComparison = async (mode = 'features') => {
    try {
      setCompareLoading(true);
      setCompareError(null);
      const body = mode === 'student' && selectedStudentId
        ? { studentId: selectedStudentId }
        : { features: customFeatures };

      const res = await api.post('/risk/ml/compare-predict', body);
      setCompareResult(res.data);
      if (mode === 'student' && res.data?.inputFeatures) {
        setCustomFeatures(res.data.inputFeatures);
      }
    } catch (err) {
      setCompareError(err.response?.data?.message || 'Failed to execute comparative inference');
    } finally {
      setCompareLoading(false);
    }
  };

  if (loading) {
    return <LoadingSpinner label="Loading multi-model ML comparison metrics & EDA..." />;
  }

  if (error || !report) {
    return (
      <Card title="ML Model Performance & Comparison">
        <div className="p-6 text-center space-y-2">
          <AlertTriangle className="w-8 h-8 text-amber-400 mx-auto" />
          <p className="text-sm text-slate-200 font-semibold">{error || 'No model comparison report available.'}</p>
          <p className="text-xs text-slate-400">Ensure `train_model.py` has been executed in `ml-service/` and try reloading.</p>
        </div>
      </Card>
    );
  }

  const { eda, objectives, algorithm_display_names: algoNames, algorithms } = report;
  const attObj = objectives.attendance;
  const acadObj = objectives.academic;

  const tabs = [
    { id: 'overview', label: 'Overview', icon: Brain },
    { id: 'attendance', label: 'Attendance Risk', icon: Calendar },
    { id: 'academic', label: 'Academic Risk', icon: Award },
    { id: 'comparison', label: 'Model Comparison', icon: GitCompare },
    { id: 'predict', label: 'Prediction Comparison', icon: Sliders }
  ];

  const renderObjectiveTab = (objKey, objData) => {
    const sel = objData.selection;
    const targetName = objData.target_column;
    const split = objData.split_summary;

    const metricRows = [
      { key: 'train_accuracy', label: 'Training Accuracy', sec: 'training_metrics', type: 'pct', better: 'max' },
      { key: 'accuracy', label: 'Testing Accuracy', sec: 'test_metrics', type: 'pct', better: 'max' },
      { key: 'train_test_accuracy_gap', label: 'Train-Test Accuracy Gap', sec: 'overfitting_diagnostics', type: 'num', better: 'min' },
      { key: 'precision', label: 'Precision (At-Risk)', sec: 'test_metrics', type: 'pct', better: 'max' },
      { key: 'recall', label: 'Recall / Sensitivity', sec: 'test_metrics', type: 'pct', better: 'max' },
      { key: 'f1_score', label: 'F1-Score', sec: 'test_metrics', type: 'num', better: 'max' },
      { key: 'specificity', label: 'Specificity', sec: 'test_metrics', type: 'pct', better: 'max' },
      { key: 'balanced_accuracy', label: 'Balanced Accuracy', sec: 'test_metrics', type: 'pct', better: 'max' },
      { key: 'roc_auc', label: 'ROC-AUC', sec: 'test_metrics', type: 'num', better: 'max' },
      { key: 'pr_auc', label: 'PR-AUC (Trapezoidal)', sec: 'test_metrics', type: 'num', better: 'max' },
      { key: 'average_precision', label: 'Average Precision (Stepwise AP)', sec: 'test_metrics', type: 'num', better: 'max' },
      { key: 'matthews_corrcoef', label: 'Matthews Corr Coeff (MCC)', sec: 'test_metrics', type: 'num', better: 'max' },
      { key: 'cohen_kappa', label: "Cohen's Kappa", sec: 'test_metrics', type: 'num', better: 'max' },
      { key: 'brier_score', label: 'Brier Score', sec: 'test_metrics', type: 'num', better: 'min' },
      { key: 'log_loss', label: 'Log Loss', sec: 'test_metrics', type: 'num', better: 'min' },
      { key: 'false_positive_rate', label: 'False Positive Rate (FPR)', sec: 'test_metrics', type: 'pct', better: 'min' },
      { key: 'false_negative_rate', label: 'False Negative Rate (FNR)', sec: 'test_metrics', type: 'pct', better: 'min' },
    ];

    return (
      <div className="space-y-6">
        {/* Selected Candidate Banner */}
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-400" />
              <h3 className="text-base font-bold text-slate-100">
                Selected Candidate ({objData.display_name}): {sel.selected_algorithm_display}
              </h3>
            </div>
            <span className="text-xs font-mono px-2.5 py-1 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-bold">
              CV Composite Score: {fmtNum(sel.selected_cv_composite_score)}
            </span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">{sel.justification}</p>
          <p className="text-[11px] text-slate-400">
            Target: <code className="text-brand-300">{targetName}</code> · Horizon: {objData.horizon_days} days ·
            Train: {split.train_samples} ({split.train_students} students) · Test: {split.test_samples} ({split.test_students} students) · Zero Student Overlap
          </p>
        </div>

        {/* Full Metrics Comparison Table */}
        <Card title={`${objData.display_name} — Complete Evaluation Metrics`} subtitle="Untouched 20% student-grouped test set + training-only 5-fold StratifiedGroupKFold CV">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 uppercase text-[11px]">
                  <th className="py-2.5 px-3">Metric</th>
                  {algorithms.map((a) => (
                    <th key={a} className="py-2.5 px-3">
                      <span className="flex items-center gap-1.5">
                        {algoNames[a]}
                        {sel.selected_algorithm === a && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                            SELECTED
                          </span>
                        )}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {metricRows.map((row) => {
                  const vals = algorithms.map((a) => objData.models[a][row.sec]?.[row.key]);
                  const numVals = vals.filter((v) => typeof v === 'number');
                  const bestVal = numVals.length
                    ? row.better === 'max'
                      ? Math.max(...numVals)
                      : Math.min(...numVals)
                    : null;

                  return (
                    <tr key={row.key} className="hover:bg-slate-800/30">
                      <td className="py-2 px-3 font-medium text-slate-300">{row.label}</td>
                      {algorithms.map((a, idx) => {
                        const v = vals[idx];
                        const isBest = bestVal !== null && typeof v === 'number' && Math.abs(v - bestVal) < 1e-9;
                        return (
                          <td
                            key={a}
                            className={`py-2 px-3 font-mono ${
                              isBest ? 'text-emerald-300 font-bold bg-emerald-500/5' : 'text-slate-200'
                            }`}
                          >
                            {row.type === 'pct' ? fmtPct(v) : fmtNum(v)}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
                <tr className="hover:bg-slate-800/30 bg-slate-900/50">
                  <td className="py-2 px-3 font-medium text-slate-300">5-Fold CV F1 (Mean ± Std)</td>
                  {algorithms.map((a) => {
                    const f1Sum = objData.models[a].cross_validation.summary.f1_score;
                    return (
                      <td key={a} className="py-2 px-3 font-mono text-slate-200">
                        {fmtNum(f1Sum.mean)} ± {fmtNum(f1Sum.std)}
                      </td>
                    );
                  })}
                </tr>
                <tr className="hover:bg-slate-800/30 bg-slate-900/50">
                  <td className="py-2 px-3 font-medium text-slate-300">95% Student-Bootstrap CI (F1)</td>
                  {algorithms.map((a) => {
                    const ci = objData.models[a].bootstrap_ci_95.metrics.f1_score;
                    return (
                      <td key={a} className="py-2 px-3 font-mono text-slate-300">
                        [{fmtNum(ci.ci_95_lower)}, {fmtNum(ci.ci_95_upper)}]
                      </td>
                    );
                  })}
                </tr>
                <tr className="hover:bg-slate-800/30 bg-slate-900/50">
                  <td className="py-2 px-3 font-medium text-slate-300">Prediction Latency / Student</td>
                  {algorithms.map((a) => (
                    <td key={a} className="py-2 px-3 font-mono text-slate-200">
                      {fmtNum(objData.models[a].timing_and_size.prediction_time_per_student_ms, 3)} ms
                    </td>
                  ))}
                </tr>
                <tr className="hover:bg-slate-800/30 bg-slate-900/50">
                  <td className="py-2 px-3 font-medium text-slate-300">Model File Size</td>
                  {algorithms.map((a) => (
                    <td key={a} className="py-2 px-3 font-mono text-slate-200">
                      {objData.models[a].timing_and_size.model_file_size_kb} KB
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </Card>

        {/* Confusion Matrices + Hyperparameters */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {algorithms.map((a) => {
            const tm = objData.models[a].test_metrics;
            const hp = objData.models[a].hyperparameters;
            return (
              <Card
                key={a}
                title={algoNames[a]}
                subtitle={`TP=${tm.tp} · TN=${tm.tn} · FP=${tm.fp} · FN=${tm.fn}`}
              >
                <div className="space-y-3">
                  <GraphImage filename={`cm_${a}_${objKey}.png`} />
                  <div className="rounded-lg bg-slate-950/70 border border-slate-800 p-3 text-[11px] space-y-1">
                    <p className="font-semibold text-brand-300">Best Tuned Hyperparameters ({hp.total_candidates_evaluated} grid candidates):</p>
                    <p className="font-mono text-slate-300 break-words">
                      {Object.entries(hp.best_params).map(([k, v]) => `${k}=${v}`).join(', ')}
                    </p>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>

        {/* ROC, PR, Calibration, Learning & Combined Metrics Graphs */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <GraphImage filename={`${objKey}_roc_curves.png`} title="Combined ROC Curves (Test Set)" />
          <GraphImage filename={`${objKey}_pr_curves.png`} title="Combined Precision-Recall Curves (Test Set)" />
          <GraphImage filename={`${objKey}_combined_metrics.png`} title="Combined Classification Metrics Comparison" />
          <GraphImage filename={`${objKey}_calibration_curves.png`} title="Probability Calibration Curves" />
          <GraphImage filename={`${objKey}_cv_scores.png`} title="5-Fold StratifiedGroupKFold CV Scores" />
          <GraphImage filename={`${objKey}_train_vs_test_accuracy.png`} title="Training vs Testing Accuracy (Overfitting Check)" />
        </div>

        {/* Learning Curve + Feature Importances / Decision Tree / Logistic Coefficients */}
        <GraphImage filename={`${objKey}_learning_curves.png`} title="5-Fold Grouped Cross-Validation Learning Curves" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <GraphImage filename={`rf_feature_importance_${objKey}.png`} title="Random Forest Feature Importance" />
          <GraphImage filename={`lr_coefficients_${objKey}.png`} title="Logistic Regression Coefficient Analysis" />
          <GraphImage filename={`dt_feature_importance_${objKey}.png`} title="Decision Tree Feature Importance" />
          <GraphImage filename={`dt_tree_${objKey}.png`} title="Decision Tree Structure Visualization" />
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-black text-slate-100 tracking-tight">ML Model Performance & Comparison</h1>
            <span className="text-[11px] font-mono font-bold px-2.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
              {report.model_status}
            </span>
            <span
              className={`text-[11px] font-mono px-2.5 py-0.5 rounded border ${
                mlServiceLive
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : 'bg-slate-800 text-slate-300 border-slate-700'
              }`}
            >
              {mlServiceLive ? 'FastAPI ML Service Online' : `Offline Report (${dataSource})`}
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Comparative evaluation of Random Forest, Logistic Regression, and Decision Tree across Attendance Shortage (14-day) & Academic Difficulty (30-day) objectives.
          </p>
        </div>
        <div className="text-right text-xs text-slate-400 font-mono">
          <div>Model v{report.model_version} · Schema v{report.feature_schema_version}</div>
          <div>Trained: {new Date(report.training_timestamp).toLocaleString()}</div>
        </div>
      </div>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
        <MetricCard title="Algorithms" value={algorithms.length} icon={Brain} color="blue" trend="RF · LR · DT" />
        <MetricCard title="Trained Models" value={algorithms.length * 2} icon={Layers} color="purple" trend="3 x 2 Objectives" />
        <MetricCard title="Dataset Size" value={eda.total_records} icon={Database} color="emerald" trend={`${eda.unique_students} Students`} />
        <MetricCard
          title="Train / Test"
          value={`${attObj.split_summary.train_samples} / ${attObj.split_summary.test_samples}`}
          icon={BarChart3}
          color="amber"
          trend={`${attObj.split_summary.train_students} / ${attObj.split_summary.test_students} Students`}
        />
        <MetricCard
          title="Att Candidate"
          value={attObj.selection.selected_algorithm_display}
          icon={Award}
          color="blue"
          trend={`CV: ${fmtNum(attObj.selection.selected_cv_composite_score)}`}
        />
        <MetricCard
          title="Acad Candidate"
          value={acadObj.selection.selected_algorithm_display}
          icon={Award}
          color="emerald"
          trend={`CV: ${fmtNum(acadObj.selection.selected_cv_composite_score)}`}
        />
      </div>

      {/* Governance Notice */}
      <div className="rounded-xl border border-blue-500/30 bg-blue-950/20 p-4 flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
        <div className="text-xs text-slate-300 space-y-1">
          <p className="font-semibold text-slate-100">
            Validation Governance & Operational Safety Policy ({report.model_status})
          </p>
          <p>
            Models are trained strictly on synthetic demonstration data ({eda.total_records} snapshots across {eda.unique_students} independent students; {eda.eligible_training_records.attendance_risk.eligible_records} eligible records after excluding {eda.eligible_training_records.attendance_risk.excluded_records} missing-outcome records). Student operational risk statuses continue to rely on deterministic validated rules.
          </p>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition border ${
                active
                  ? 'bg-brand-600/20 text-brand-300 border-brand-500/40 shadow-sm'
                  : 'bg-slate-900/60 text-slate-400 border-slate-800 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Card title="Selected Candidate Models & Pre-Test Policy" subtitle="Selected strictly via 5-Fold StratifiedGroupKFold CV">
              <div className="space-y-4 text-xs">
                <p className="text-slate-300 leading-relaxed">{report.selection_policy.principle}</p>
                <div className="p-3.5 rounded-lg bg-slate-950/60 border border-slate-800 space-y-1">
                  <div className="flex justify-between">
                    <span className="font-bold text-brand-300">Attendance Risk Winner:</span>
                    <span className="font-mono font-bold text-emerald-300">{attObj.selection.selected_algorithm_display}</span>
                  </div>
                  <p className="text-slate-400">{attObj.selection.justification}</p>
                </div>
                <div className="p-3.5 rounded-lg bg-slate-950/60 border border-slate-800 space-y-1">
                  <div className="flex justify-between">
                    <span className="font-bold text-purple-300">Academic Risk Winner:</span>
                    <span className="font-mono font-bold text-emerald-300">{acadObj.selection.selected_algorithm_display}</span>
                  </div>
                  <p className="text-slate-400">{acadObj.selection.justification}</p>
                </div>
              </div>
            </Card>

            <Card title="Dataset Exploratory Audit Summary" subtitle={`${eda.total_records} Snapshots · ${eda.total_columns} Columns · ${eda.feature_count} Historical Features`}>
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 rounded-lg bg-slate-950/60 border border-slate-800">
                    <div className="text-slate-400">Attendance Positive Rate</div>
                    <div className="text-base font-bold text-slate-100 mt-0.5">
                      {eda.class_distribution.attendance_risk.positive_count} / {eda.class_distribution.attendance_risk.eligible_records} ({eda.class_distribution.attendance_risk.positive_pct}%)
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-950/60 border border-slate-800">
                    <div className="text-slate-400">Academic Positive Rate</div>
                    <div className="text-base font-bold text-slate-100 mt-0.5">
                      {eda.class_distribution.academic_risk.positive_count} / {eda.class_distribution.academic_risk.eligible_records} ({eda.class_distribution.academic_risk.positive_pct}%)
                    </div>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <div className="font-semibold text-slate-200">Detected Data Quality Notes:</div>
                  {eda.data_inconsistencies.map((inc) => (
                    <div key={inc.id} className="p-2 rounded bg-slate-950/50 border border-slate-800/80 text-[11px] text-slate-300">
                      <span className="font-mono font-bold text-amber-300 mr-1.5">[{inc.severity}]</span>
                      {inc.description}
                    </div>
                  ))}
                </div>
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <GraphImage filename="dataset_target_distribution.png" title="Dataset Target Class Distribution" />
            <GraphImage filename="dataset_missing_values.png" title="Missing Values Analysis" />
            <GraphImage filename="dataset_attendance_distribution.png" title="Historical Attendance Distribution" />
            <GraphImage filename="dataset_academic_distribution.png" title="Normalized Academic Marks Distribution" />
            <GraphImage filename="dataset_consecutive_absences.png" title="Consecutive Absences Distribution" />
            <GraphImage filename="dataset_correlation_heatmap.png" title="Feature Correlation Heatmap" />
          </div>
        </div>
      )}

      {/* TAB 2: ATTENDANCE RISK */}
      {activeTab === 'attendance' && renderObjectiveTab('attendance', attObj)}

      {/* TAB 3: ACADEMIC RISK */}
      {activeTab === 'academic' && renderObjectiveTab('academic', acadObj)}

      {/* TAB 4: SIDE-BY-SIDE ALL 6 MODELS */}
      {activeTab === 'comparison' && (
        <div className="space-y-6">
          <Card title="All 6 Models Unified Comparison Matrix" subtitle="Cross-objective comparison across Accuracy, F1, PR-AUC, ROC-AUC, Calibration & Latency">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400 uppercase text-[11px]">
                    <th className="py-2.5 px-3">Objective</th>
                    <th className="py-2.5 px-3">Algorithm</th>
                    <th className="py-2.5 px-3">Train Acc</th>
                    <th className="py-2.5 px-3">Test Acc</th>
                    <th className="py-2.5 px-3">Precision</th>
                    <th className="py-2.5 px-3">Recall</th>
                    <th className="py-2.5 px-3">F1-Score</th>
                    <th className="py-2.5 px-3">ROC-AUC</th>
                    <th className="py-2.5 px-3">PR-AUC</th>
                    <th className="py-2.5 px-3">Brier</th>
                    <th className="py-2.5 px-3">CV F1</th>
                    <th className="py-2.5 px-3">Latency</th>
                    <th className="py-2.5 px-3">Size</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {['attendance', 'academic'].map((objKey) =>
                    algorithms.map((algo) => {
                      const obj = objectives[objKey];
                      const m = obj.models[algo];
                      const tm = m.test_metrics;
                      const isWinner = obj.selection.selected_algorithm === algo;
                      return (
                        <tr key={`${objKey}-${algo}`} className={isWinner ? 'bg-emerald-500/5' : 'hover:bg-slate-800/30'}>
                          <td className="py-2.5 px-3 font-medium text-slate-300">{obj.display_name}</td>
                          <td className="py-2.5 px-3 font-bold text-slate-100">
                            {algoNames[algo]}{' '}
                            {isWinner && (
                              <span className="ml-1 text-[9px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                SELECTED
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono">{fmtPct(m.training_metrics.train_accuracy)}</td>
                          <td className="py-2.5 px-3 font-mono">{fmtPct(tm.accuracy)}</td>
                          <td className="py-2.5 px-3 font-mono">{fmtPct(tm.precision)}</td>
                          <td className="py-2.5 px-3 font-mono">{fmtPct(tm.recall)}</td>
                          <td className="py-2.5 px-3 font-mono font-bold text-brand-300">{fmtNum(tm.f1_score)}</td>
                          <td className="py-2.5 px-3 font-mono">{fmtNum(tm.roc_auc)}</td>
                          <td className="py-2.5 px-3 font-mono">{fmtNum(tm.pr_auc)}</td>
                          <td className="py-2.5 px-3 font-mono">{fmtNum(tm.brier_score)}</td>
                          <td className="py-2.5 px-3 font-mono">{fmtNum(m.cross_validation.summary.f1_score.mean)}</td>
                          <td className="py-2.5 px-3 font-mono">{fmtNum(m.timing_and_size.prediction_time_per_student_ms, 2)} ms</td>
                          <td className="py-2.5 px-3 font-mono">{m.timing_and_size.model_file_size_kb} KB</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <GraphImage filename="cm_all_models.png" title="Confusion Matrix Grid Across All 6 Models" />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <GraphImage filename="attendance_fp_fn_comparison.png" title="Attendance Risk: False Positives vs False Negatives" />
            <GraphImage filename="academic_fp_fn_comparison.png" title="Academic Risk: False Positives vs False Negatives" />
            <GraphImage filename="attendance_prediction_time_comparison.png" title="Attendance Inference Latency" />
            <GraphImage filename="attendance_model_size_comparison.png" title="Attendance Artifact File Sizes" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {algorithms.map((algo) => (
              <Card key={algo} title={algoNames[algo]} subtitle="Algorithm Trade-offs & Generalization">
                <div className="space-y-3 text-xs">
                  <div>
                    <span className="font-bold text-emerald-400 block">Advantages:</span>
                    <p className="text-slate-300 mt-0.5">{report.algorithm_analysis[algo].advantages}</p>
                  </div>
                  <div>
                    <span className="font-bold text-amber-400 block">Disadvantages:</span>
                    <p className="text-slate-300 mt-0.5">{report.algorithm_analysis[algo].disadvantages}</p>
                  </div>
                  <div className="pt-2 border-t border-slate-800 space-y-1 text-[11px] font-mono text-slate-400">
                    <div>Att Gap: {fmtNum(attObj.models[algo].overfitting_diagnostics.train_test_accuracy_gap)} ({attObj.models[algo].overfitting_diagnostics.fit_assessment})</div>
                    <div>Acad Gap: {fmtNum(acadObj.models[algo].overfitting_diagnostics.train_test_accuracy_gap)} ({acadObj.models[algo].overfitting_diagnostics.fit_assessment})</div>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* TAB 5: SIDE-BY-SIDE LIVE PREDICTION COMPARISON */}
      {activeTab === 'predict' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Input Control Panel */}
            <Card title="Student Feature Telemetry Input" subtitle="Run identical features through RF, LR & DT" className="lg:col-span-1">
              <div className="space-y-4 text-xs">
                {students.length > 0 && (
                  <div className="space-y-1.5">
                    <label className="font-semibold text-slate-300 block">Option A: Load Real Institution Student</label>
                    <div className="flex gap-2">
                      <select
                        value={selectedStudentId}
                        onChange={(e) => setSelectedStudentId(e.target.value)}
                        className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-200"
                      >
                        <option value="">-- Select Student --</option>
                        {students.map((s) => (
                          <option key={s.studentId} value={s.studentId}>
                            {s.studentName} ({s.riskLevel})
                          </option>
                        ))}
                      </select>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!selectedStudentId || compareLoading}
                        onClick={() => runSideBySideComparison('student')}
                      >
                        Load & Run
                      </Button>
                    </div>
                  </div>
                )}

                <div className="space-y-1.5 pt-2 border-t border-slate-800">
                  <label className="font-semibold text-slate-300 block">Option B: Demo Risk Presets</label>
                  <div className="grid grid-cols-2 gap-2">
                    {Object.entries(PRESET_PROFILES).map(([key, prof]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => handlePresetChange(key)}
                        className={`px-2.5 py-2 rounded-lg text-[11px] font-medium border text-left transition ${
                          selectedPreset === key && !selectedStudentId
                            ? 'bg-brand-600/20 border-brand-500/40 text-brand-300'
                            : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {prof.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2.5 pt-2 border-t border-slate-800">
                  <label className="font-semibold text-slate-300 block">Adjust Core Features</label>
                  {[
                    ['overall_attendance_pct', 'Overall Attendance (%)', 0, 100],
                    ['total_eligible_sessions', 'Total Eligible Sessions', 0, 120],
                    ['recent_14d_attendance_pct', 'Recent 14-Day Attendance (%)', 0, 100],
                    ['attendance_decline_pct_points', 'Attendance Decline (pts)', -100, 100],
                    ['current_consecutive_absences', 'Current Consecutive Absences', 0, 20],
                    ['subjects_below_threshold_count', 'Subjects Below 75%', 0, 10],
                    ['avg_normalized_marks', 'Avg Normalized Marks (%)', 0, 100],
                    ['recent_assessment_avg', 'Recent Assessment Avg (%)', 0, 100],
                    ['completed_assessments_count', 'Completed Assessments', 0, 20],
                  ].map(([field, label, min, max]) => (
                    <div key={field} className="flex items-center justify-between gap-2">
                      <span className="text-slate-400">{label}</span>
                      <input
                        type="number"
                        min={min}
                        max={max}
                        step="0.5"
                        value={customFeatures[field]}
                        onChange={(e) => handleFeatureFieldChange(field, e.target.value)}
                        className="w-24 rounded bg-slate-950 border border-slate-700 px-2 py-1 text-right font-mono text-slate-100"
                      />
                    </div>
                  ))}
                </div>

                <Button
                  className="w-full"
                  onClick={() => runSideBySideComparison('features')}
                  disabled={compareLoading}
                >
                  <Play className="w-4 h-4 mr-1.5" />
                  <span>{compareLoading ? 'Running 6 Models...' : 'Compare All 3 Algorithms'}</span>
                </Button>
              </div>
            </Card>

            {/* Side-by-side Prediction Output */}
            <div className="lg:col-span-2 space-y-5">
              {compareError && (
                <div className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-4 text-xs text-rose-300">
                  {compareError}
                </div>
              )}

              {!compareResult ? (
                <Card title="Comparative Prediction Output" subtitle="Side-by-side multi-model inference results">
                  <div className="py-12 text-center text-xs text-slate-400 space-y-2">
                    <GitCompare className="w-8 h-8 text-slate-600 mx-auto" />
                    <p>Select a student or preset profile on the left and click <strong>Compare All 3 Algorithms</strong>.</p>
                  </div>
                </Card>
              ) : !compareResult.mlServiceAvailable ? (
                <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-5 space-y-2">
                  <div className="flex items-center gap-2 text-amber-300 font-bold text-sm">
                    <AlertTriangle className="w-5 h-5" />
                    <span>FastAPI ML Service Unavailable (Rule-Based Fallback Preserved)</span>
                  </div>
                  <p className="text-xs text-slate-300">
                    Live ML comparison could not execute ({compareResult.fallbackReason}). Operational dashboards continue using validated institutional rules safely without fabricated ML outputs.
                  </p>
                  {compareResult.ruleBasedReference && (
                    <div className="mt-2 p-3 rounded bg-slate-950/60 border border-slate-800 text-xs text-slate-300">
                      Rule-Based Assessment: <strong>{compareResult.ruleBasedReference.riskLevel}</strong>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-5">
                  {compareResult.student && (
                    <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        <span className="font-bold text-slate-100 text-sm">{compareResult.student.fullName}</span>
                        <span className="ml-2 text-slate-400">{compareResult.student.email}</span>
                      </div>
                      {compareResult.ruleBasedReference && (
                        <span className="font-mono px-2.5 py-1 rounded bg-slate-800 text-brand-300 border border-slate-700">
                          Operational Rule-Based: {compareResult.ruleBasedReference.riskLevel} (Score: {compareResult.ruleBasedReference.riskScore ?? 'N/A'})
                        </span>
                      )}
                    </div>
                  )}

                  {['attendance_predictions', 'academic_predictions'].map((sectionKey) => {
                    const isAtt = sectionKey === 'attendance_predictions';
                    const predsMap = compareResult.comparison[sectionKey];
                    const sufficient = isAtt
                      ? compareResult.comparison.attendance_sufficient
                      : compareResult.comparison.academic_sufficient;

                    return (
                      <Card
                        key={sectionKey}
                        title={isAtt ? 'Attendance Shortage Prediction (14-Day Horizon)' : 'Academic Difficulty Prediction (30-Day Lookahead)'}
                        subtitle={
                          sufficient
                            ? 'Sufficient historical evidence verified — all 3 algorithms evaluated cleanly (DEMO_ONLY)'
                            : 'Insufficient data detected — predictions withheld safely per governance policy'
                        }
                      >
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                          {algorithms.map((algo) => {
                            const item = predsMap[algo];
                            const isRisk = item.prediction === 1;
                            const isInsuff = item.status === 'INSUFFICIENT_DATA';
                            return (
                              <div
                                key={algo}
                                className={`rounded-xl border p-4 space-y-2 ${
                                  isInsuff
                                    ? 'border-blue-500/30 bg-blue-950/15'
                                    : isRisk
                                    ? 'border-rose-500/30 bg-rose-950/15'
                                    : 'border-emerald-500/30 bg-emerald-950/15'
                                }`}
                              >
                                <div className="flex items-center justify-between">
                                  <span className="text-xs font-bold text-slate-100">{item.algorithm_display}</span>
                                  {item.is_selected_candidate && (
                                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-brand-500/20 text-brand-300 border border-brand-500/30">
                                      SELECTED
                                    </span>
                                  )}
                                </div>
                                <div className="text-2xl font-black font-mono text-slate-100">
                                  {item.probability !== null ? `${(item.probability * 100).toFixed(1)}%` : 'N/A'}
                                </div>
                                <div className="flex items-center justify-between text-[11px]">
                                  <span
                                    className={`font-mono font-bold px-2 py-0.5 rounded border ${
                                      isInsuff
                                        ? 'bg-blue-500/20 text-blue-300 border-blue-500/30'
                                        : isRisk
                                        ? 'bg-rose-500/20 text-rose-300 border-rose-500/30'
                                        : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                                    }`}
                                  >
                                    {item.risk_label}
                                  </span>
                                  <span className="text-slate-400">{item.status}</span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </Card>
                    );
                  })}

                  {compareResult.comparison.explanations?.length > 0 && (
                    <Card title="Feature Observations & Unavailable Notes">
                      <ul className="space-y-1.5 text-xs text-slate-300 list-disc pl-5">
                        {compareResult.comparison.explanations.map((exp, i) => (
                          <li key={i}>{exp}</li>
                        ))}
                      </ul>
                    </Card>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

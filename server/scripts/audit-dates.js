import mongoose from 'mongoose';
import { AttendanceSession } from '../models/AttendanceSession.js';
import { Assessment } from '../models/Assessment.js';

await mongoose.connect('mongodb://127.0.0.1:27017/edutrust_risk_dev');

const candidateCutoffs = [
  { name: 'End of Week 3', date: '2026-10-25T23:59:59.999Z' },
  { name: 'End of Week 4', date: '2026-11-01T23:59:59.999Z' },
  { name: 'End of Week 5', date: '2026-11-08T23:59:59.999Z' },
  { name: 'End of Week 6', date: '2026-11-15T23:59:59.999Z' }
];

for (const c of candidateCutoffs) {
  const cTime = new Date(c.date).getTime();
  const histSessions = await AttendanceSession.countDocuments({ date: { $lte: new Date(c.date) } });
  const future14Sessions = await AttendanceSession.countDocuments({
    date: { $gt: new Date(c.date), $lte: new Date(cTime + 14 * 24 * 3600 * 1000) }
  });
  const futureAllSessions = await AttendanceSession.countDocuments({
    date: { $gt: new Date(c.date) }
  });
  const histAssessments = await Assessment.countDocuments({ assessmentDate: { $lte: new Date(c.date) } });
  const futureAssessments14d = await Assessment.countDocuments({
    assessmentDate: { $gt: new Date(c.date), $lte: new Date(cTime + 14 * 24 * 3600 * 1000) }
  });
  const futureAssessments30d = await Assessment.countDocuments({
    assessmentDate: { $gt: new Date(c.date), $lte: new Date(cTime + 30 * 24 * 3600 * 1000) }
  });

  console.log(`--- ${c.name} (${c.date.split('T')[0]}) ---`);
  console.log(`  Historical sessions: ${histSessions} | Future 14d sessions: ${future14Sessions} | Future remaining sessions: ${futureAllSessions}`);
  console.log(`  Historical assessments: ${histAssessments}`);
  console.log(`  Future 14d assessments: ${futureAssessments14d} | Future 30d assessments: ${futureAssessments30d}`);
}

await mongoose.disconnect();

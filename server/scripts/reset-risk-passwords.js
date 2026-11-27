import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const run = async () => {
  const salt = await bcrypt.genSalt(10);
  const cleanHash = await bcrypt.hash('MyEduTrust@123', salt);

  for (const dbName of ['edutrust_risk_dev', 'edutrust_module1']) {
    const conn = await mongoose.createConnection(`mongodb://127.0.0.1:27017/${dbName}`).asPromise();
    const res = await conn.collection('users').updateMany(
      { email: /risk/ },
      { $set: { passwordHash: cleanHash, status: 'ACTIVE' } }
    );
    console.log(`Reset passwords in ${dbName}: ${res.modifiedCount} users updated.`);
    await conn.close();
  }
};

run().catch(console.error);

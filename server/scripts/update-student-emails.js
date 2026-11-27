import mongoose from 'mongoose';

const updateStudentEmails = async () => {
  for (const dbName of ['edutrust_risk_dev', 'edutrust_module1']) {
    const conn = await mongoose.createConnection(`mongodb://127.0.0.1:27017/${dbName}`).asPromise();
    const students = await conn.collection('users').find({ email: /@risk_(alpha|beta)\.risk\.edutrust\.local/ }).toArray();
    console.log(`Found ${students.length} students with underscore in ${dbName}`);
    
    for (const student of students) {
      const cleanEmail = student.email
        .replace('@risk_alpha.risk.edutrust.local', '@alpha.risk.edutrust.local')
        .replace('@risk_beta.risk.edutrust.local', '@beta.risk.edutrust.local');
      await conn.collection('users').updateOne(
        { _id: student._id },
        { $set: { email: cleanEmail } }
      );
    }
    console.log(`Updated student emails in ${dbName}`);
    await conn.close();
  }
};

updateStudentEmails().catch(console.error);

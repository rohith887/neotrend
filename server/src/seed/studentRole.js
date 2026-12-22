const mongoose = require('mongoose');
const config = require('../config');
const Role = require('../models/Role');

async function main() {
  try {
    await mongoose.connect(config.mongoUri);
    await Role.findOneAndUpdate({ code: 'student' }, { $setOnInsert: {
      name: 'STUDENT', code: 'student', description: 'Assessment invitations only',
      permissions: ['assessment:take-own'], isActive: true,
    } }, { upsert: true, setDefaultsOnInsert: true });
    console.log('Student role is configured. Existing role settings were preserved.');
  } finally { await mongoose.disconnect(); }
}
main().catch(() => { console.error('Student role setup failed. Check the database configuration.'); process.exitCode = 1; });

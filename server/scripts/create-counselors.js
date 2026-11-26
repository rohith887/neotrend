'use strict';
/* Create counselor accounts through the same code path as Users > Create User (services/user.service.js):
   counselor role, Counselor profile, and the PBX SIP extension. Run it ON THE SERVER from the server folder,
   so it uses that server's .env database connection.

     node scripts/create-counselors.js            # dry run: reports what it would do, changes nothing
     node scripts/create-counselors.js --apply    # creates the accounts
     node scripts/create-counselors.js --apply --without-sip
        # where FreePBX provisioning is not configured: creates the user + counselor profile only;
        # then use "Provision SIP" on the Users page to give each one an extension.

   Safe to run twice: an email that already exists is reported and skipped. Prints no secrets. */

// The app config (loaded by the requires below) reads server/.env by its own path.
const mongoose = require('mongoose');
const { connectDB } = require('../src/config/database');
const User = require('../src/models/User');
const Role = require('../src/models/Role');
const Counselor = require('../src/models/Counselor');
const userService = require('../src/services/user.service');

const COUNSELORS = [
  { firstName: 'Diya', email: 'diya@grstudyabroad.com' },
  { firstName: 'Princy', email: 'princy@grstudyabroad.com' },
];

const apply = process.argv.includes('--apply');
const withoutSip = process.argv.includes('--without-sip');

// Same records as createUser, minus the SIP extension (sipProvisionStatus stays 'unknown' -> "Provision SIP").
const createWithoutSip = async ({ firstName, email }) => {
  const role = await Role.findOne({ code: 'counselor', isActive: true });
  if (!role) throw new Error('Active counselor role is not configured');
  const user = await User.create({ firstName, lastName: '', email, role: role._id, mobile: '', status: 'active' });
  try {
    await Counselor.create({ user: user._id, status: 'active' });
  } catch (err) {
    await User.deleteOne({ _id: user._id }); // never leave a half-created counselor behind
    throw err;
  }
  return user;
};

(async () => {
  await connectDB();
  console.log(`Database: ${mongoose.connection.name} | mode: ${apply ? `APPLY (creating accounts${withoutSip ? ', without SIP' : ''})` : 'DRY RUN (no changes)'}`);
  const role = await Role.findOne({ code: 'counselor', isActive: true }).select('_id').lean();
  console.log(`Counselor role: ${role ? 'found' : 'MISSING (accounts cannot be created)'}`);
  let failed = 0;
  for (const person of COUNSELORS) {
    const email = person.email.toLowerCase();
    if (await User.exists({ email })) {
      console.log(`SKIP    ${email}: a user with this email already exists`);
      continue;
    }
    if (!apply) {
      console.log(`WOULD CREATE  ${email} (${person.firstName}, role: counselor)`);
      continue;
    }
    try {
      if (withoutSip) {
        await createWithoutSip({ ...person, email });
        console.log(`CREATED ${email} (role: counselor, no SIP extension yet: use "Provision SIP" on the Users page)`);
        continue;
      }
      const user = await userService.createUser({ ...person, email, role: 'counselor' });
      console.log(`CREATED ${email} (role: ${user.role?.code || 'counselor'}, SIP extension: ${user.sipExtension || 'not assigned'})`);
    } catch (err) {
      failed += 1;
      console.log(`FAILED  ${email}: ${err.message}`);
    }
  }
  if (!apply) console.log('Nothing was changed. Re-run with --apply to create the accounts.');
  await mongoose.disconnect();
  process.exit(failed ? 1 : 0);
})().catch(async (err) => {
  console.error('Stopped:', err.message);
  try { await mongoose.disconnect(); } catch { /* ignore */ }
  process.exit(1);
});

// Reports the topology of the database this process is configured for. Read-only:
// no collection/index creation, no writes. Run it ON THE LIVE SERVER, using the
// same environment as the backend, because the result describes MONGODB_URI as
// seen by this process. Deferral and ownership promotion are correct on either
// topology; this tells you whether they additionally run inside a transaction.
const mongoose = require('mongoose');
const config = require('../src/config');

async function main() {
  const match = String(config.mongoUri || '').match(/^(mongodb(?:\+srv)?):\/\/(?:[^@/]*@)?([^/?]+)/);
  console.log('Connection scheme:', match?.[1] || 'unknown');
  console.log('Host(s):', (match?.[2] || 'unknown').replace(/:\d+/g, ''));
  console.log('NODE_ENV (as seen by this process):', config.nodeEnv);
  console.log('Study cycles flag (as seen by this process):', config.studyCycles.enabled ? 'ENABLED' : 'disabled');
  await mongoose.connect(config.mongoUri, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 8000 });
  try {
    const admin = mongoose.connection.db.admin();
    const hello = await admin.command({ hello: 1 });
    const { version } = await admin.command({ buildInfo: 1 });
    console.log('Database name:', mongoose.connection.name);
    const replicaSet = Boolean(hello.setName);
    const sharded = hello.msg === 'isdbgrid';
    console.log('MongoDB version:', version);
    console.log('Topology:', sharded ? 'sharded cluster (mongos)' : replicaSet ? `replica set "${hello.setName}"` : 'STANDALONE');
    console.log('Multi-document transactions available:', replicaSet || sharded ? 'yes' : 'no');
    if (!replicaSet && !sharded) console.log('Note: promotion rollback and deferral delivery use journaled compensation/retry instead of transactions.');
  } finally { await mongoose.disconnect(); }
}
main().catch(error => { console.error('Topology inspection failed:', error.message); process.exitCode = 1; });

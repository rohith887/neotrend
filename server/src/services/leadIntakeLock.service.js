const crypto = require('crypto');
const mongoose = require('mongoose');
const ApiError = require('../utils/ApiError');

const COLLECTION = 'leadintakelocks';
const LOCK_TTL_MS = 30000;
const WAIT_MS = 15000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const acquire = async (key, deadline) => {
  const locks = mongoose.connection.collection(COLLECTION);
  const token = crypto.randomUUID();
  for (;;) {
    const now = Date.now();
    const lease = { token, expiresAt: new Date(now + LOCK_TTL_MS) };
    try {
      await locks.insertOne({ _id: key, ...lease });
      return token;
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
    // Held by someone else: take it over only if that holder's lease has run out.
    const taken = await locks.updateOne({ _id: key, expiresAt: { $lt: new Date(now) } }, { $set: lease });
    if (taken.modifiedCount === 1) return token;
    if (now >= deadline) throw new ApiError(503, 'The system is busy processing another enquiry for this student. Please try again in a moment.');
    await sleep(20 + Math.floor(Math.random() * 30));
  }
};

const release = (key, token) => mongoose.connection.collection(COLLECTION).deleteOne({ _id: key, token }).catch(() => {});

/** Runs fn while holding a lock for every key (no keys: runs fn directly). */
const withIntakeLock = async (keys, fn, { waitMs = WAIT_MS } = {}) => {
  const ordered = [...new Set(keys)].sort();
  const held = [];
  try {
    const deadline = Date.now() + waitMs;
    for (const key of ordered) held.push([key, await acquire(key, deadline)]);
    return await fn();
  } finally {
    await Promise.all(held.map(([key, token]) => release(key, token)));
  }
};

module.exports = { withIntakeLock, LOCK_TTL_MS };

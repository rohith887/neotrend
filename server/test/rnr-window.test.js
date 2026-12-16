// RNR rules: a 24-hour attempt window starting at the FIRST RNR, 3 attempts per window,
// Bucket 1 = first window still running, Bucket 2 = after it, RNR 6+ = 7 or more in total.
const test = require('node:test');
const assert = require('node:assert/strict');
const { rnrWindowState, isEscalated, isClosedForToday } = require('../src/services/rnr.service');

const H = 3600e3;
const T0 = new Date('2026-12-10T09:00:00Z').getTime();
const at = (...hoursAfterFirst) => hoursAfterFirst.map((h) => new Date(T0 + h * H));
const now = (hoursAfterFirst) => new Date(T0 + hoursAfterFirst * H);

test('no RNR yet', () => {
  assert.deepEqual(rnrWindowState([], now(1)), { used: 0, total: 0, bucket: 0, reopensAt: null });
});

test('1 to 3 RNRs inside the first 24 hours: Bucket 1; the 3rd closes the lead until the window ends', () => {
  assert.equal(rnrWindowState(at(0), now(1)).bucket, 1);
  assert.equal(rnrWindowState(at(0, 2), now(3)).used, 2);
  const full = rnrWindowState(at(0, 2, 5), now(6));
  assert.equal(full.used, 3);
  assert.equal(full.bucket, 1);
  assert.equal(isClosedForToday(full.used), true);
  assert.equal(full.reopensAt.getTime(), T0 + 24 * H, 'a new attempt is allowed 24 hours after the FIRST RNR, not at midnight');
});

test('after the first 24 hours the lead is in Bucket 2 and gets a fresh window', () => {
  const s = rnrWindowState(at(0, 2, 5), now(25));
  assert.equal(s.bucket, 2);
  assert.equal(s.used, 0);
  assert.equal(isClosedForToday(s.used), false);
  const second = rnrWindowState(at(0, 2, 5, 26), now(27));
  assert.equal(second.used, 1, 'the first RNR after the window starts a new window');
  assert.equal(second.bucket, 2);
  assert.equal(second.total, 4);
});

test('the window starts at the first RNR, not at midnight: 23h59m later still counts, 24h exactly starts a new window', () => {
  assert.equal(rnrWindowState(at(0, 23.98), now(23.99)).used, 2);
  assert.equal(rnrWindowState(at(0, 23.98), now(24)).used, 0, 'at exactly 24 hours the window has ended');
  assert.equal(rnrWindowState(at(0, 24), now(24.5)).used, 1);
});

test('RNR 6+ means 7 or more in total', () => {
  assert.equal(isEscalated(6), false);
  assert.equal(isEscalated(7), true);
  const seven = rnrWindowState(at(0, 1, 2, 30, 31, 32, 60), now(61));
  assert.equal(seven.total, 7);
  assert.equal(isEscalated(seven.total), true);
  assert.equal(isEscalated(rnrWindowState(at(0, 1, 2, 30, 31, 32), now(61)).total), false);
});

test('unordered, invalid and missing times never throw', () => {
  const s = rnrWindowState([new Date(T0 + 5 * H), 'nonsense', null, new Date(T0)], now(6));
  assert.equal(s.total, 2);
  assert.equal(rnrWindowState(undefined, now(1)).total, 0);
});

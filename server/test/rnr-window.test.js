// RNR rules: 3 attempts per business day (IST), Bucket 1 = the lead's first RNR day,
// Bucket 2 = from the next day, RNR 6+ = 7 or more in total.
const test = require('node:test');
const assert = require('node:assert/strict');
const { rnrWindowState, isEscalated, isClosedForToday } = require('../src/services/rnr.service');

// IST helper: ist(day, 'HH:MM') in December 2026.
const ist = (day, hhmm) => new Date(`2026-12-${String(day).padStart(2, '0')}T${hhmm}:00+05:30`);

test('no RNR yet', () => {
  assert.deepEqual(rnrWindowState([], ist(10, '10:00')), { used: 0, total: 0, bucket: 0, reopensAt: null });
});

test('1 to 3 RNRs on the first day: Bucket 1; the 3rd closes the lead until the next day', () => {
  assert.equal(rnrWindowState([ist(10, '09:10')], ist(10, '10:00')).bucket, 1);
  assert.equal(rnrWindowState([ist(10, '09:10'), ist(10, '11:00')], ist(10, '12:00')).used, 2);
  const full = rnrWindowState([ist(10, '09:10'), ist(10, '11:00'), ist(10, '19:55')], ist(10, '19:59'));
  assert.equal(full.used, 3);
  assert.equal(full.bucket, 1);
  assert.equal(isClosedForToday(full.used), true);
  assert.equal(full.reopensAt.getTime(), ist(11, '00:00').getTime(), 'a new attempt is allowed from the start of the next day');
});

test('the next day the lead moves to Bucket 2 and has a fresh allowance of 3', () => {
  const day1 = [ist(10, '09:10'), ist(10, '11:00'), ist(10, '19:55')];
  const s = rnrWindowState(day1, ist(11, '09:00'));
  assert.equal(s.bucket, 2);
  assert.equal(s.used, 0);
  assert.equal(isClosedForToday(s.used), false);
  const second = rnrWindowState([...day1, ist(11, '09:30')], ist(11, '10:00'));
  assert.equal(second.used, 1);
  assert.equal(second.bucket, 2);
  assert.equal(second.total, 4);
});

test('the day is the IST calendar day, not 24 hours: 23:50 and 00:10 are different days', () => {
  assert.equal(rnrWindowState([ist(10, '23:50')], ist(11, '00:10')).used, 0);
  assert.equal(rnrWindowState([ist(10, '23:50')], ist(11, '00:10')).bucket, 2);
  assert.equal(rnrWindowState([ist(10, '09:00'), ist(10, '23:50')], ist(10, '23:55')).used, 2);
});

test('a lead called once yesterday is Bucket 2 today even with one RNR in total', () => {
  assert.equal(rnrWindowState([ist(10, '10:00')], ist(11, '10:00')).bucket, 2);
});

test('RNR 6+ means 7 or more in total', () => {
  assert.equal(isEscalated(6), false);
  assert.equal(isEscalated(7), true);
  const six = [10, 10, 10, 11, 11, 11].map((d, i) => ist(d, `1${i}:00`));
  assert.equal(isEscalated(rnrWindowState(six, ist(12, '10:00')).total), false);
  const seven = rnrWindowState([...six, ist(12, '10:00')], ist(12, '10:30'));
  assert.equal(seven.total, 7);
  assert.equal(isEscalated(seven.total), true);
});

test('unordered, invalid and missing times never throw', () => {
  const s = rnrWindowState([ist(10, '15:00'), 'nonsense', null, ist(10, '09:00')], ist(10, '16:00'));
  assert.equal(s.total, 2);
  assert.equal(rnrWindowState(undefined, ist(10, '10:00')).total, 0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { formatRemarkAsBullets } from '../src/utils/formatRemark.js';

// All names, places and numbers below are made up.

const LONG = [
  'Academic Background: Student completed B.Com from Sample College with 62% in 2024. He scored 2.5 GPA equivalent in the last semester. Dr. Rao from the college confirmed the transcripts.',
  'Course Guidance: Wants MS in Data Analytics. Open to MBA as a second option. Explained the difference between the two.',
  'Preferred Destination and Intake: Prefers Germany or the U.S. for the September intake. Parents are fine with the U.K. as a backup.',
  'Budget and Financial Background: Family budget is approx. ₹30–40 lakhs in total. Father runs a small business and can show 3 years of returns.',
  'Next Steps: Call back at 10:30 a.m. tomorrow. Share the university list on WhatsApp. Check https://example.com/fees before the call.',
].join(' ');

// "Joins back to the original": heading + ":" + bullets, in order, ignoring whitespace (and list markers).
const stripWs = (s) => s.replace(/\s+/g, '');
const rebuild = (parts) => parts.map((p) => `${p.heading !== undefined ? `${p.heading}:` : ''} ${p.bullets.join(' ')}`).join(' ');
const withoutMarkers = (s) => s.replace(/^\s*(?:[-•*–—]|\d{1,3}[.)])\s+/gm, '');
const assertJoinsBack = (original, parts, { markers = false } = {}) => {
  const expected = markers ? withoutMarkers(original) : original;
  assert.equal(stripWs(rebuild(parts)), stripWs(expected));
};

test('long remark with 5 labelled sections: headings and sentences', () => {
  const parts = formatRemarkAsBullets(LONG);
  assert.ok(parts);
  assert.deepEqual(parts.map((p) => p.heading), [
    'Academic Background', 'Course Guidance', 'Preferred Destination and Intake', 'Budget and Financial Background', 'Next Steps',
  ]);
  assert.deepEqual(parts[0].bullets, [
    'Student completed B.Com from Sample College with 62% in 2024.',
    'He scored 2.5 GPA equivalent in the last semester.',
    'Dr. Rao from the college confirmed the transcripts.',
  ]);
  assert.deepEqual(parts[2].bullets, [
    'Prefers Germany or the U.S. for the September intake.',
    'Parents are fine with the U.K. as a backup.',
  ]);
  assert.deepEqual(parts[3].bullets, [
    'Family budget is approx. ₹30–40 lakhs in total.',
    'Father runs a small business and can show 3 years of returns.',
  ]);
  // "10:30" and the URL are not labels, "a.m." does not end a sentence, and "Next Steps" stays one section.
  assert.deepEqual(parts[4].bullets, [
    'Call back at 10:30 a.m. tomorrow.',
    'Share the university list on WhatsApp.',
    'Check https://example.com/fees before the call.',
  ]);
  assertJoinsBack(LONG, parts);
});

test('long remark without labels: one section, no heading, sentences as bullets', () => {
  const text = 'Spoke to the student about the MS options. He holds a B.Tech from a sample institute and scored 7.8 CGPA. '
    + 'Mr. Kumar, his father, joined the call and asked about scholarships. The family can arrange approx. ₹25–30 lakhs. '
    + 'Student is unsure about the intake and wants to compare Germany, Ireland and Canada. He asked us to call again on Friday. '
    + 'We agreed to send the comparison sheet today.';
  const parts = formatRemarkAsBullets(text);
  assert.ok(parts);
  assert.equal(parts.length, 1);
  assert.equal(parts[0].heading, undefined);
  assert.equal(parts[0].bullets.length, 7);
  assert.ok(parts[0].bullets.includes('He holds a B.Tech from a sample institute and scored 7.8 CGPA.'));
  assert.ok(parts[0].bullets.includes('Mr. Kumar, his father, joined the call and asked about scholarships.'));
  assertJoinsBack(text, parts);
});

test('text before the first label is kept as its own section', () => {
  const text = `Called twice today and the student picked up on the second attempt. He was driving. ${LONG}`;
  const parts = formatRemarkAsBullets(text);
  assert.equal(parts[0].heading, undefined);
  assert.equal(parts[0].bullets.length, 2);
  assert.equal(parts[1].heading, 'Academic Background');
  assertJoinsBack(text, parts);
});

test('short remarks and remarks with fewer than 3 bullets are left alone', () => {
  assert.equal(formatRemarkAsBullets('Student asked for a callback. Will call tomorrow. Budget 20 lakhs.'), null);
  const twoLong = `${'Long sentence about the student and his plans. '.repeat(1).trim()} ${'x'.repeat(320)}`;
  assert.equal(formatRemarkAsBullets(twoLong), null);
});

test('already structured remarks keep their lines: one bullet per line, markers removed', () => {
  const text = [
    'Academic Background:',
    '- Completed B.Com from Sample College with 62% in 2024, backlog cleared in the second attempt',
    '• Wants MS in Data Analytics; open to MBA as a second option if the budget allows it',
    '1. Preferred intake is September; the family can also manage January if the visa is delayed',
    '2) Budget is approx. ₹30–40 lakhs and the father can show three years of income tax returns',
    '',
    'Call back at 10:30 tomorrow after the family has discussed the options with the uncle',
  ].join('\n');
  assert.ok(text.length >= 300);
  const parts = formatRemarkAsBullets(text);
  assert.ok(parts);
  assert.equal(parts[0].heading, 'Academic Background');
  assert.equal(parts[0].bullets.length, 5);
  assert.ok(parts[0].bullets[0].startsWith('Completed B.Com'));
  assert.ok(parts[0].bullets[3].startsWith('Budget is approx.'));
  assertJoinsBack(text, parts, { markers: true });
});

test('inline "•" bullets are split', () => {
  const text = `• Wants MS in Data Analytics at a university in Germany ${'and has already shortlisted three options '.repeat(2)}• Budget is approx. ₹30–40 lakhs for the full programme including living costs and insurance • Intake is September, with January as the backup option if the visa is delayed and the family agrees`;
  const parts = formatRemarkAsBullets(text);
  assert.ok(parts);
  assert.equal(parts[0].bullets.length, 3);
  assert.equal(stripWs(rebuild(parts)), stripWs(text.replace(/•/g, ''))); // only the "•" marker characters are gone
});

test('things that look like labels but are not: time, URL, single word, lower-case word', () => {
  const text = [
    'Call at 10:30 tomorrow. Link: https://example.com/a. Note: student is travelling. The student said: he wants Germany.',
    'Status: pending. Mother tongue: Telugu. Called him on Monday at 9:15 and again at 6:45 in the evening.',
    'He mentioned that the budget is flexible. Documents will be shared by the weekend. Parents are supportive of the plan.',
    'Another call is planned for the coming week once the university list has been compared by the family.',
  ].join(' ');
  const parts = formatRemarkAsBullets(text);
  assert.ok(parts);
  assert.ok(parts.every((p) => p.heading === undefined), `unexpected headings: ${parts.map((p) => p.heading)}`);
  assertJoinsBack(text, parts);
});

test('abbreviations, initials and numbers never end a sentence', () => {
  const text = 'He did his B.Com. Then he joined a firm. Dr. Rao advised him on the U.S. options. Mrs. Rao agreed with approx. 5 lakhs. '
    + 'Meeting vs. last week went better. R. Kumar signed as the guarantor. Reached at 8 a.m. Later he rang again. '
    + 'Score was 2.5 out of 4. Fees are ₹25–30 lakhs, 62% covered by a loan. Is that fine? Yes. All good! Next call soon. Fillers to pad the length of this remark.';
  const parts = formatRemarkAsBullets(text);
  assert.ok(parts);
  const bullets = parts.flatMap((p) => p.bullets);
  assert.ok(bullets.some((b) => b.startsWith('He did his B.Com. Then')), 'B.Com. is treated as an abbreviation (when unsure, do not split)');
  assert.ok(bullets.some((b) => b.startsWith('Dr. Rao advised him on the U.S. options.')));
  assert.ok(bullets.some((b) => b.startsWith('Mrs. Rao agreed with approx. 5 lakhs.')));
  assert.ok(bullets.some((b) => b.startsWith('Meeting vs. last week went better.')));
  assert.ok(bullets.some((b) => b.startsWith('R. Kumar signed as the guarantor.')));
  assert.ok(bullets.some((b) => b.startsWith('Reached at 8 a.m. Later he rang again.')));
  assert.ok(bullets.includes('Score was 2.5 out of 4.'));
  assert.ok(bullets.includes('Fees are ₹25–30 lakhs, 62% covered by a loan.'));
  assert.ok(bullets.includes('Is that fine?'));
  assert.ok(bullets.includes('All good!'));
  assertJoinsBack(text, parts);
});

test('weird input never throws and returns null', () => {
  for (const v of ['', '   ', '\n\n\n', null, undefined, 123, {}, [], true, () => {}]) {
    assert.equal(formatRemarkAsBullets(v), null);
  }
  assert.equal(formatRemarkAsBullets('word '.repeat(2000)), null, 'long, no punctuation: one bullet');
  assert.equal(formatRemarkAsBullets('a'.repeat(500000)), null, 'huge input is left alone');
  assert.equal(formatRemarkAsBullets(':'.repeat(400)), null);
  assert.equal(formatRemarkAsBullets('. '.repeat(300)), null);
});

test('long input is fast (no regex blow-up)', () => {
  const started = Date.now();
  formatRemarkAsBullets('Alpha Beta Gamma Delta Epsilon '.repeat(600)); // capitalised words, never a colon
  formatRemarkAsBullets('Alpha: '.repeat(2000));
  formatRemarkAsBullets('Sentence number one is here. '.repeat(600));
  assert.ok(Date.now() - started < 1500, `took ${Date.now() - started} ms`);
});

test('every successful result joins back to the original (spot check over many shapes)', () => {
  const samples = [
    LONG,
    `${LONG} ${LONG}`,
    LONG.replace(/: /g, ' - '),
    LONG.toUpperCase(),
    LONG.split('. ').join('.  '),
    `   ${LONG}   `,
    LONG.replace(/\. /g, '.\n'),
  ];
  for (const s of samples) {
    const parts = formatRemarkAsBullets(s);
    if (parts) assertJoinsBack(s, parts, { markers: /\n/.test(s) });
  }
});

// Shape of a real long counselling summary (names and places made up).
const COUNSELLING = 'Counselling Summary Academic Background: Completed BCOM in 2026 with 62% from Sample College, affiliated with Sample University. No work experience. '
  + "Currently considering pursuing a Master's degree in the USA. Study Abroad Motivation: Interested in studying in the USA to gain international exposure. Has friends and family members in the USA and UK. "
  + 'Course Guidance: Discussed the potential challenges of pursuing Data Science due to the student’s B.Com background. Recommended exploring Finance-related Master’s programmes. '
  + 'Preferred Destination and Intake: Primary destination: USA. Also enquired about Switzerland. Upcoming Summer intake was discussed; recommended Fall 2027 intake (August) for better university options. '
  + 'Budget and Financial Background: Target tuition fee budget: ₹25–30 lakhs. Estimated overall study expenses, including living costs, at approximately ₹50-60 lakhs. Student is planning to apply for an education loan.';

test('a real-shaped counselling summary: five headings, "Primary destination:" stays inside its sentence', () => {
  const parts = formatRemarkAsBullets(COUNSELLING);
  assert.ok(parts);
  assert.deepEqual(parts.map((p) => p.heading), [
    'Counselling Summary Academic Background', 'Study Abroad Motivation', 'Course Guidance',
    'Preferred Destination and Intake', 'Budget and Financial Background',
  ]);
  const destination = parts[3].bullets;
  assert.ok(destination.includes('Primary destination: USA.'), `got ${JSON.stringify(destination)}`);
  assert.ok(parts[4].bullets.includes('Target tuition fee budget: ₹25–30 lakhs.'));
  assert.ok(parts[0].bullets.includes('No work experience.'));
  assertJoinsBack(COUNSELLING, parts);
});

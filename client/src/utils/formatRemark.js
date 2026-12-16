// formatRemarkAsBullets(text) — turns a long free-text remark into [{ heading?, bullets: string[] }] so it can be
// shown as a short list. It ONLY splits: no wording is changed, nothing is dropped or reordered. Joining the parts
// back (heading + ":" + bullets) reproduces the original text, ignoring whitespace and list markers.
//
// Returns null when the remark should be shown unchanged: shorter than 300 characters, fewer than 3 bullets,
// not a string, absurdly long, or anything throws.

export const REMARK_BULLETS_MIN_LENGTH = 300;
const MIN_BULLETS = 3;
const MAX_LENGTH = 20000;

/* ── Section labels ───────────────────────────────────────────────────────
   "Academic Background: ..."  A phrase of 2–6 words, every word capitalised except the small connector words
   (and, of, for ...), followed by a colon and a space. Not a label: a time (10:30), a URL (https://), a single
   word ("Note:") or a lower-case word before the colon ("said: ..."). */
const CONNECTORS = new Set(['and', 'of', 'for', 'to', 'in', 'on', 'at', 'the', 'or', 'with', '&']);
const WORD = "[A-Z][A-Za-z0-9'’&/-]*";
const LABEL_SOURCE = `(${WORD}(?:\\s+(?:and|of|for|to|in|on|at|the|or|with|&|${WORD})){1,5}):(?=\\s|$)`;

const isValidLabel = (label) => {
  const words = label.split(/\s+/);
  return words.length >= 2 && words.length <= 6 && !CONNECTORS.has(words[words.length - 1].toLowerCase());
};

// A label starts a clause: at the very start of the text, or right after the end of a sentence.
const SENTENCE_END_CHARS = '.!?;•)]"”';
const startsClause = (text, index) => {
  if (index === 0) return true;
  let i = index - 1;
  while (i >= 0 && /\s/.test(text[i])) i -= 1;
  if (i < 0) return true;
  if (i === index - 1) return false; // glued to the previous word, so it is not the start of a clause
  return SENTENCE_END_CHARS.includes(text[i]);
};

/* ── Sentences ────────────────────────────────────────────────────────────
   Split after ". " "? " "! " when the next word starts with a capital letter, except after an abbreviation or an
   initial (B.Com. Dr. approx. U.S. a.m. R.). A "." inside a number (2.5) is never followed by a space, so it is
   never a split point. When unsure it does NOT split. */
const ABBREVIATIONS = new Set([
  'dr', 'mr', 'mrs', 'ms', 'prof', 'sr', 'jr', 'st', 'approx', 'vs', 'etc', 'no', 'nos', 'rs', 'e.g', 'i.e',
]);

const isAbbreviationEnd = (text, endIndex) => {
  // The token that ends at this period, e.g. "B.Com." or "(approx."
  let start = endIndex;
  while (start > 0 && !/\s/.test(text[start - 1])) start -= 1;
  const token = text.slice(start, endIndex + 1).replace(/^[("'“[]+/, '');
  const bare = token.replace(/\.+$/, '');
  if (ABBREVIATIONS.has(bare.toLowerCase())) return true;
  if (/[A-Za-z]\.[A-Za-z]/.test(token)) return true; // B.Com. U.S. a.m. e.g.
  if (/^[A-Za-z]$/.test(bare)) return true; // a single initial: R.
  return false;
};

const splitSentences = (text) => {
  const out = [];
  const re = /[.?!]+(?=\s+[A-Z])/g;
  let start = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    const end = m.index + m[0].length;
    if (m[0] === '.' && isAbbreviationEnd(text, end - 1)) continue; // "?", "!" and "..." always end a sentence
    const piece = text.slice(start, end).trim();
    if (piece) out.push(piece);
    start = end;
  }
  const rest = text.slice(start).trim();
  if (rest) out.push(rest);
  return out;
};

const normaliseHeading = (label) => label.replace(/\s+/g, ' ').trim();

/* ── Prose: "Label: sentences. Label: sentences." ─────────────────────── */
const splitProse = (text) => {
  const re = new RegExp(LABEL_SOURCE, 'g');
  const marks = [];
  let m;
  while ((m = re.exec(text)) !== null) {
    if (!isValidLabel(m[1]) || !startsClause(text, m.index)) {
      re.lastIndex = m.index + 1; // try a shorter label that starts later inside this match
      continue;
    }
    marks.push({ start: m.index, textStart: m.index + m[0].length, heading: normaliseHeading(m[1]) });
  }
  if (marks.length === 0) return [{ bullets: splitSentences(text) }];

  const sections = [];
  const preamble = text.slice(0, marks[0].start).trim();
  if (preamble) sections.push({ bullets: splitSentences(preamble) });
  marks.forEach((mark, i) => {
    const stop = i + 1 < marks.length ? marks[i + 1].start : text.length;
    sections.push({ heading: mark.heading, bullets: splitSentences(text.slice(mark.textStart, stop)) });
  });
  return sections;
};

/* ── Already structured: line breaks, "-", "•", "1." — one bullet per line ── */
const MARKER_RE = /^\s*(?:[-•*–—]|\d{1,3}[.)])\s+/;

const splitLines = (text) => {
  const sections = [];
  let current = null;
  const add = (bullet) => {
    if (!current) { current = { bullets: [] }; sections.push(current); }
    current.bullets.push(bullet);
  };
  text.split(/\r?\n/).forEach((raw) => {
    const line = raw.replace(MARKER_RE, '').trim();
    if (!line) return;
    const re = new RegExp(LABEL_SOURCE, 'g');
    const m = re.exec(line);
    if (m && m.index === 0 && isValidLabel(m[1])) {
      current = { heading: normaliseHeading(m[1]), bullets: [] };
      sections.push(current);
      const rest = line.slice(m[0].length).trim();
      if (rest) current.bullets.push(rest);
      return;
    }
    add(line);
  });
  return sections;
};

const splitInlineBullets = (text) => {
  const parts = text.split('•').map((p) => p.trim()).filter(Boolean);
  return [{ bullets: parts }];
};

export function formatRemarkAsBullets(text) {
  try {
    if (typeof text !== 'string') return null;
    const trimmed = text.trim();
    if (trimmed.length < REMARK_BULLETS_MIN_LENGTH || trimmed.length > MAX_LENGTH) return null;

    let sections;
    if (/\r?\n/.test(trimmed)) sections = splitLines(trimmed);
    else if ((trimmed.match(/•/g) || []).length >= 2) sections = splitInlineBullets(trimmed);
    else sections = splitProse(trimmed);

    const total = sections.reduce((n, s) => n + s.bullets.length, 0);
    if (total < MIN_BULLETS) return null;
    return sections;
  } catch {
    return null;
  }
}

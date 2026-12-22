import { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Button, FormControlLabel, Switch, Typography } from '@mui/material';
import { formatRemarkAsBullets } from '../utils/formatRemark.js';

/* Shared by every remarks list that offers the "Bullets" view (Remark History in the call workspace,
   Remarks History on the supervisor student page).

   - useBulletsPref()  the panel switch's value, remembered per browser (localStorage, guarded: storage can be
                       blocked, and then the default, on, applies).
   - BulletsSwitch     the small "Bullets" switch for a panel header.
   - RemarkText        one remark's text: the original, or a short list when it is long enough. The list only
                       splits the original text; nothing is reworded. Plain text only (no HTML). A remark that
                       can't be formatted (short, too few parts, odd input) always shows as it was written. */

const BULLETS_PREF_KEY = 'tasa:remarkBullets';
const readBulletsPref = () => {
  try { return window.localStorage.getItem(BULLETS_PREF_KEY) !== 'off'; } catch { return true; }
};
const writeBulletsPref = (on) => {
  try { window.localStorage.setItem(BULLETS_PREF_KEY, on ? 'on' : 'off'); } catch { /* not remembered */ }
};

export function useBulletsPref() {
  const [on, setOn] = useState(readBulletsPref);
  const change = (value) => { setOn(value); writeBulletsPref(value); };
  return [on, change];
}

export function BulletsSwitch({ checked, onChange }) {
  return (
    <FormControlLabel
      control={(
        <Switch
          size="small"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          inputProps={{ 'aria-label': 'Show long remarks as bullets' }}
        />
      )}
      label="Bullets"
      sx={{ m: 0, flexShrink: 0, '& .MuiFormControlLabel-label': { fontSize: 11, fontWeight: 600, color: 'text.secondary' } }}
    />
  );
}

const DEFAULT_TEXT_SX = { fontSize: 12, color: 'text.primary', lineHeight: 1.45, wordBreak: 'break-word' };
const plain = (t) => t;

// A section's sentences read as one paragraph, or two when it is long. Only joins the original sentences.
const PARAGRAPH_SPLIT_AT = 5;
const paragraphs = (sentences) => {
  if (!sentences.length) return [];
  if (sentences.length < PARAGRAPH_SPLIT_AT) return [sentences.join(' ')];
  const mid = Math.ceil(sentences.length / 2);
  return [sentences.slice(0, mid).join(' '), sentences.slice(mid).join(' ')];
};

/**
 * @param {string}   text          the remark, exactly as stored
 * @param {boolean}  bulletsOn     the panel switch
 * @param {function} renderInline  (text) => node, how a piece of text is drawn (e.g. with @mention highlights)
 * @param {object}   textSx        typography overrides so the text keeps the panel's own size and colour
 */
export default function RemarkText({ text, bulletsOn, renderInline = plain, textSx }) {
  const parts = useMemo(() => formatRemarkAsBullets(text), [text]);
  const [flipped, setFlipped] = useState(false);
  const listRef = useRef(null);
  useEffect(() => { setFlipped(false); }, [bulletsOn]); // the panel switch resets any per-remark choice
  const sx = { ...DEFAULT_TEXT_SX, ...textSx };

  if (!parts) return <Typography sx={sx}>{renderInline(text)}</Typography>;

  const showBullets = bulletsOn !== flipped;

  // Copying the whole remark gives the original text, not the list. A partial selection copies as usual.
  const handleCopy = (e) => {
    try {
      const el = listRef.current;
      const sel = window.getSelection();
      const squash = (s) => String(s).replace(/\s+/g, '');
      if (el && sel && el.contains(sel.anchorNode) && el.contains(sel.focusNode) && squash(sel.toString()) === squash(el.textContent)) {
        e.clipboardData.setData('text/plain', text);
        e.preventDefault();
      }
    } catch { /* fall back to the browser's own copy */ }
  };

  return (
    <>
      {showBullets ? (
        <Box ref={listRef} onCopy={handleCopy} data-remark-bullets sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
          {parts.map((part, i) => (
            <Box key={`${i}-${part.heading || ''}`}>
              {part.heading && (
                <Typography sx={{ fontSize: 11.5, fontWeight: 700, color: 'text.primary', lineHeight: 1.4 }}>
                  {part.heading}
                </Typography>
              )}
              {paragraphs(part.bullets).map((p, j) => (
                <Typography key={j} data-remark-paragraph sx={{ ...sx, mt: 0.5, lineHeight: 1.6 }}>
                  {renderInline(p)}
                </Typography>
              ))}
            </Box>
          ))}
        </Box>
      ) : (
        <Typography sx={sx} data-remark-original>{renderInline(text)}</Typography>
      )}
      <Button
        size="small"
        onClick={() => setFlipped((v) => !v)}
        sx={{ alignSelf: 'flex-start', minHeight: 0, py: 0.0625, px: 0.5, fontSize: 11, fontWeight: 600 }}
      >
        {showBullets ? 'Show original' : 'Show bullets'}
      </Button>
    </>
  );
}

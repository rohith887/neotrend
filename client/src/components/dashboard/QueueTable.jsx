import { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Button, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import AutorenewIcon from '@mui/icons-material/Autorenew';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { AppIconButton, FilterSelect, SearchField } from '../../ui/mui/index.js';
import { withSectionBoundary } from '../ErrorBoundary.jsx';

/* ==========================================================================
   QueueTable: the one table behind the dashboard's Callbacks / RNRs / Not
   Reachable tabs.

   - Fixed column widths (table-layout: fixed + colgroup) so every header sits
     exactly over its cells and shares their padding.
   - Sticky header. The page size is computed from the available height, so
     the last row is never half cut; a footer pages through the rest.
   - Small search box and a Sort dropdown, both client-side over the rows that
     are already loaded (no extra API calls).
   - The whole row is clickable (and Enter on a focused row); the row's action
     button is a light tonal button that fills with the queue colour on row hover.

   columns: [{ key, label, width, align?, render(row) }]
   sortOptions: [{ value, label, compare(a, b) }]
   ========================================================================== */

const ROW_H = 52;
const HEAD_H = 40;
const CELL_PX = 1.5;

export function QueueResumeButton({ color, onClick, disabled, title = 'Open this lead in the Call Workspace' }) {
  return (
    <Button
      size="small"
      variant="outlined"
      startIcon={<AutorenewIcon sx={{ fontSize: 13 }} />}
      onClick={(e) => { e.stopPropagation(); onClick?.(); }}
      disabled={disabled}
      title={title}
      sx={{
        minHeight: 30,
        fontSize: 12,
        px: 1.25,
        color,
        borderColor: alpha(color, 0.45),
        bgcolor: alpha(color, 0.07),
        boxShadow: 'none',
        '&:hover': { bgcolor: color, color: '#ffffff', borderColor: color },
        'tr:hover &:not(.Mui-disabled)': { bgcolor: color, color: '#ffffff', borderColor: color },
        '&:focus-visible': { outlineColor: color },
      }}
    >
      Resume
    </Button>
  );
}

/* Button-style tab for the queue switchers (Callbacks / RNRs / Not Reachable, Alerts filters).
   Active: the queue colour as border + light tint. Inactive: a plain outlined button. */
export function QueueTabButton({ label, icon = null, color, count, active, onClick }) {
  return (
    <Box
      component="button"
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.75,
        height: 32,
        px: 1.25,
        borderRadius: '8px',
        border: '1px solid',
        borderColor: active ? color : 'divider',
        bgcolor: active ? alpha(color, 0.1) : 'background.paper',
        color: active ? 'text.primary' : 'text.secondary',
        fontFamily: 'inherit',
        fontSize: 13,
        fontWeight: active ? 700 : 600,
        whiteSpace: 'nowrap',
        cursor: 'pointer',
        transition: 'border-color 120ms ease, background-color 120ms ease, color 120ms ease',
        '&:hover': { borderColor: color, bgcolor: alpha(color, active ? 0.12 : 0.05), color: 'text.primary' },
        '&:focus-visible': { outline: '2px solid', outlineColor: color, outlineOffset: 2 },
      }}
    >
      {icon && (
        <Box component="span" aria-hidden="true" sx={{ display: 'inline-flex', color, '& svg': { fontSize: 15 } }}>{icon}</Box>
      )}
      {label}
      <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: 22, height: 18, px: 0.75, borderRadius: '8px', fontSize: 10.5, fontWeight: 700, bgcolor: alpha(color, 0.14), color }}>
        {count}
      </Box>
    </Box>
  );
}

function QueueTable({
  ariaLabel,
  columns,
  rows,
  getKey = (r) => r.id,
  onRowClick,
  rowDisabled = false,
  searchText = (r) => `${r.studentName || ''} ${r.referenceId || ''}`,
  sortOptions,
  defaultSort,
  emptyText = 'Nothing here right now.',
  note = null,
  rowTitle = 'Open this lead in the Call Workspace',
}) {
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState(defaultSort || sortOptions[0]?.value);
  const [page, setPage] = useState(0);

  // Fit the page size to the space the table actually has.
  const areaRef = useRef(null);
  const [areaH, setAreaH] = useState(0);
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return undefined;
    const measure = () => setAreaH(el.clientHeight);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const pageSize = areaH > 0 ? Math.max(3, Math.floor((areaH - HEAD_H) / ROW_H)) : 8;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q ? rows.filter((r) => searchText(r).toLowerCase().includes(q)) : rows;
    const sort = sortOptions.find((s) => s.value === sortKey);
    return sort ? [...filtered].sort(sort.compare) : filtered;
  }, [rows, query, sortKey, sortOptions, searchText]);

  const pages = Math.max(1, Math.ceil(visible.length / pageSize));
  const cur = Math.min(page, pages - 1);
  useEffect(() => { setPage(0); }, [query, sortKey]);
  const from = visible.length === 0 ? 0 : cur * pageSize + 1;
  const to = Math.min((cur + 1) * pageSize, visible.length);
  const pageRows = visible.slice(cur * pageSize, cur * pageSize + pageSize);

  return (
    <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      {/* ── Search + sort ── */}
      <Box sx={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 1, px: 1.25, py: '12px', borderBottom: 1, borderColor: 'divider' }}>
        <SearchField
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name or lead ID"
          aria-label={`Search ${ariaLabel}`}
          fullWidth={false}
          sx={{ width: 240, maxWidth: '55%', '& .MuiOutlinedInput-root': { height: 40 } }}
        />
        <Box sx={{ flex: 1 }} />
        <Box sx={{ width: 170 }}>
          <FilterSelect
            label="Sort"
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value)}
            options={sortOptions.map((s) => ({ label: s.label, value: s.value }))}
            aria-label={`Sort ${ariaLabel}`}
            fullWidth
            sx={{ '& .MuiOutlinedInput-root': { height: 40 } }}
          />
        </Box>
      </Box>

      {/* ── Table ── */}
      <Box ref={areaRef} sx={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
        {visible.length === 0 ? (
          <Box sx={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', px: 2 }}>
            <Typography sx={{ color: 'text.secondary', fontSize: 13, textAlign: 'center' }}>
              {rows.length === 0 ? emptyText : 'No leads match your search.'}
            </Typography>
          </Box>
        ) : (
          <TableContainer sx={{ height: '100%', overflow: 'auto', scrollbarWidth: 'thin' }}>
            <Table stickyHeader aria-label={ariaLabel} sx={{ tableLayout: 'fixed' }}>
              <colgroup>
                {columns.map((c) => <col key={c.key} style={{ width: c.width }} />)}
              </colgroup>
              <TableHead>
                <TableRow sx={{ height: HEAD_H }}>
                  {columns.map((c) => (
                    <TableCell key={c.key} align={c.align || 'left'} sx={{ whiteSpace: 'nowrap', py: 0, px: CELL_PX }}>{c.label}</TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {pageRows.map((r) => (
                  <TableRow
                    key={getKey(r)}
                    hover
                    tabIndex={rowDisabled ? -1 : 0}
                    onClick={() => { if (!rowDisabled) onRowClick?.(r); }}
                    onKeyDown={(e) => { if (!rowDisabled && (e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); onRowClick?.(r); } }}
                    title={rowTitle}
                    sx={{
                      height: ROW_H,
                      cursor: rowDisabled ? 'default' : 'pointer',
                      '&:last-child td': { border: 0 },
                      '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 },
                    }}
                  >
                    {columns.map((c) => (
                      <TableCell key={c.key} align={c.align || 'left'} sx={{ py: 0, px: CELL_PX, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {c.render(r)}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Box>

      {/* ── Footer: count + paging (hidden when there is nothing to page through) ── */}
      {visible.length > 0 && (
      <Box sx={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 1, px: 1.25, height: 44, borderTop: 1, borderColor: 'divider' }}>
        <Typography sx={{ fontSize: 12, fontWeight: 600, color: 'text.secondary' }}>
          {visible.length === 0 ? '0 leads' : `${from}–${to} of ${visible.length}`}
          {note && <Box component="span" sx={{ fontWeight: 400, color: 'text.disabled' }}>{`  ·  ${note}`}</Box>}
        </Typography>
        <Box sx={{ flex: 1 }} />
        <AppIconButton ariaLabel="Previous page" size="small" onClick={() => setPage(Math.max(0, cur - 1))} disabled={cur <= 0}>
          <ChevronLeftIcon sx={{ fontSize: 18 }} />
        </AppIconButton>
        <Typography sx={{ fontSize: 12, color: 'text.secondary', fontVariantNumeric: 'tabular-nums', minWidth: 36, textAlign: 'center' }}>{cur + 1} / {pages}</Typography>
        <AppIconButton ariaLabel="Next page" size="small" onClick={() => setPage(Math.min(pages - 1, cur + 1))} disabled={cur >= pages - 1}>
          <ChevronRightIcon sx={{ fontSize: 18 }} />
        </AppIconButton>
      </Box>
      )}
    </Box>
  );
}

export default withSectionBoundary(QueueTable);

import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Avatar, Badge, Box, Button, ButtonBase, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Divider, IconButton, Menu, MenuItem, Tooltip, Typography } from '@mui/material';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import LogoutIcon from '@mui/icons-material/Logout';
import MenuIcon from '@mui/icons-material/Menu';
import NotificationsIcon from '@mui/icons-material/Notifications';
import RefreshIcon from '@mui/icons-material/Refresh';
import PhoneInTalkIcon from '@mui/icons-material/PhoneInTalk';
import PauseCircleIcon from '@mui/icons-material/PauseCircle';
import PlayCircleIcon from '@mui/icons-material/PlayCircle';
import { useAuth, getRoleCode } from '../context/AuthContext.jsx';
import { formatDuration } from '../context/AgentContext.jsx';
import { fetchUnreadNotificationCount } from '../api/notifications.js';
import { AGENT_ALERT_TYPES, ALERTS_CHANGED_EVENT } from '../utils/alertTypes.js';

const ALERT_POLL_MS = 5000; // how often the bell checks for new alerts (the chime plays on the same check)
import { checkLogout } from '../api/logoutGate.js';
import { isAlertSoundOn, playAlertSound, setAlertSoundOn } from '../utils/alertSound.js';
import VolumeUpIcon from '@mui/icons-material/VolumeUp';
import VolumeOffIcon from '@mui/icons-material/VolumeOff';
import StatusChip from '../ui/mui/StatusChip.jsx';
import logo from '../assets/tasa-logo.png';
import { withSectionBoundary } from './ErrorBoundary.jsx';

// Compact header button, same look as Refresh. `amber` is used only for the on-break state.
function HeaderButton({ icon, children, onClick, disabled, amber = false, active = false, ariaLabel, title }) {
  return (
    <Box
      component="button"
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-current={active ? 'page' : undefined}
      title={title}
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.5,
        minWidth: 0,
        height: 30,
        boxSizing: 'border-box',
        px: '10px',
        borderRadius: '999px',
        border: 1,
        borderColor: amber ? 'warning.border' : active ? 'primary.main' : 'divider',
        fontFamily: 'inherit',
        fontSize: 12,
        fontWeight: 600,
        whiteSpace: 'nowrap',
        cursor: disabled ? 'default' : 'pointer',
        color: amber ? 'warning.dark' : active ? 'primary.main' : disabled ? 'text.disabled' : 'text.secondary',
        bgcolor: amber ? 'warning.soft' : active ? 'primary.soft' : 'background.paper',
        transition: 'color 150ms ease, border-color 150ms ease',
        '&:hover:not(:disabled)': amber ? { borderColor: 'warning.main' } : { color: 'primary.main', borderColor: 'primary.main' },
        '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
      }}
    >
      {icon}
      {children}
    </Box>
  );
}

function Header({ onToggleCollapse, sidebarExpanded, sidebarPinned, agentView, agentNavigate, agentWorkspaceLoading, onAgentRefresh, agentBreak = null, agentLead = null }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const name      = user ? [user.firstName, user.lastName].filter(Boolean).join(' ') || 'Supervisor' : 'Supervisor';
  const roleCode  = getRoleCode(user) || 'supervisor';
  const roleLabel = roleCode.charAt(0).toUpperCase() + roleCode.slice(1);
  const initials  = name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();

  const [anchorEl, setAnchorEl] = useState(null);
  const menuOpen = Boolean(anchorEl);
  const [checkingLogout, setCheckingLogout] = useState(false);
  const [logoutBlocked, setLogoutBlocked] = useState(null);

  /* Supervisor alert bell + Agent nav Alerts badge — unread count from the
     same shared per-user Notification store, polled so the badge reflects
     live state. Clicking either goes straight to the Alerts page. */
  const isSupervisor = roleCode === 'supervisor';
  const isAgent = roleCode === 'agent';
  const isCounselor = roleCode === 'counselor';
  const [unreadAlerts, setUnreadAlerts] = useState(0);
  const [soundOn, setSoundOn] = useState(isAlertSoundOn);
  useEffect(() => {
    if (!isSupervisor && !isAgent && !isCounselor) return undefined;
    let cancelled = false;
    // The Agent Alerts page only shows some notification types, so the Agent
    // badge counts unread rows of those types rather than every unread row
    // (see utils/alertTypes.js). Supervisor and Counselor keep the count endpoint.
    // A cheap server-side count (not the whole list), so it can be checked every few seconds.
    const countUnread = isAgent
      ? () => fetchUnreadNotificationCount(AGENT_ALERT_TYPES)
      : () => fetchUnreadNotificationCount();
    // One request at a time: a tick is skipped while the previous one (and its automatic retries) is
    // still running, and polling pauses while the tab is hidden (it refreshes when the tab returns).
    let inFlight = false;
    let lastCount = null; // null until the first answer, so opening the page never chimes for old alerts
    const reload = () => {
      if (inFlight) return;
      inFlight = true;
      countUnread()
        .then((n) => {
          if (cancelled) return;
          // Chime first, then update the badge, so the sound is not behind the number.
          if (lastCount !== null && n > lastCount) playAlertSound();
          lastCount = n;
          setUnreadAlerts(n);
        })
        .catch(() => { /* the Alerts page is still reachable */ })
        .finally(() => { inFlight = false; });
    };
    const tick = () => { if (!document.hidden) reload(); };
    const onVisible = () => { if (!document.hidden) reload(); };
    reload();
    const id = window.setInterval(tick, ALERT_POLL_MS);
    window.addEventListener(ALERTS_CHANGED_EVENT, reload);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(id);
      window.removeEventListener(ALERTS_CHANGED_EVENT, reload);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [isSupervisor, isAgent, isCounselor]);

  const handleLogout = async () => {
    // Logout-control gate applies to Agents/Counselors only — they may not
    // sign out with unfinished callbacks/RNRs (unless a supervisor granted a
    // one-shot override, which the server consumes on this call).
    const gated = roleCode === 'agent' || roleCode === 'counselor';
    if (gated) {
      setCheckingLogout(true);
      try {
        const result = await checkLogout();
        if (result && result.allowed === false) {
          setLogoutBlocked(result);
          return;
        }
      } catch (_) {
        // Server unreachable — fall back to the current sign-out behavior.
      } finally {
        setCheckingLogout(false);
      }
    }
    logout();
    navigate('/signin', { replace: true });
  };

  return (
    <Box
      component="header"
      sx={{
        flexShrink: 0,
        height: 42,
        bgcolor: 'background.paper',
        borderBottom: 1,
        borderColor: 'divider',
        display: 'flex',
        alignItems: 'center',
        px: isAgent ? '24px' : '18px', // agent pages use 24px page padding; the header matches it
        gap: 2,
      }}
    >
      <Box sx={{ width: '100%', display: 'flex', alignItems: 'center', gap: 2 }}>

        {/* ── Left: hamburger + logo ── */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexShrink: 0 }}>
          {onToggleCollapse && (
            <IconButton onClick={onToggleCollapse}
              aria-label={sidebarPinned === undefined ? 'Toggle sidebar' : sidebarPinned ? 'Unpin sidebar' : 'Pin sidebar open'}
              aria-expanded={sidebarExpanded} aria-controls="primary-sidebar"
              sx={{ '@media (pointer: coarse)': { width: 44, height: 42 } }}>
              <MenuIcon sx={{ fontSize: 18 }} />
            </IconButton>
          )}

            <Box component={Link} to={isAgent ? '/agent/dashboard' : '/'} aria-label={isAgent ? 'TASA CRM, go to dashboard' : 'TASA CRM home'} sx={{ display: 'flex', alignItems: 'center', gap: 1.25, textDecoration: 'none' }}>
              <Box
                component="img"
                src={logo}
                alt=""
                aria-hidden="true"
                sx={{
                  height: 38,
                  width: { xs: 104, sm: 116, md: 128, lg: 138 },
                  objectFit: 'cover',
                  objectPosition: 'center',
                  // Agent header: pull the image left by its own transparent margin (54/512 of its width)
                  // so the visible logo starts at the page padding.
                  ...(isAgent ? { ml: { xs: '-11px', sm: '-12.2px', md: '-13.5px', lg: '-14.6px' } } : {}),
                }}
              />
            </Box>
        </Box>

        {/* ── Agent: "Current lead" shortcut to the Call Workspace. Shown only while a lead
             is loaded or a call is active (name, plus the call timer once connected). ── */}
        {isAgent && agentLead && agentNavigate && (
          <HeaderButton
            icon={<PhoneInTalkIcon sx={{ fontSize: 15, color: agentLead.live ? 'success.main' : 'inherit' }} />}
            onClick={() => agentNavigate('workspace')}
            disabled={agentWorkspaceLoading}
            active={agentView === 'workspace'}
            ariaLabel={`Current lead: ${agentLead.name}${agentLead.timer ? `, call time ${agentLead.timer}` : ''}. Open the Call Workspace`}
            title="Open the Call Workspace for the current lead"
          >
            <Box component="span" sx={{ minWidth: 0, maxWidth: { xs: 200, xl: 260 }, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              Current lead: {agentLead.name}
            </Box>
            {agentLead.timer && (
              <Box component="span" sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 700, color: 'text.primary', flexShrink: 0 }}>
                {agentLead.timer}
              </Box>
            )}
          </HeaderButton>
        )}

        {/* ── Right: Live/Refresh (agent) + alerts bell (supervisor) + user profile menu.
             Refresh only refreshes the dashboard, so it only shows there (Alerts has its own). ── */}
        <Box sx={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 1.25, flexShrink: 0 }}>
          {/* Break controls: every agent view. Same rules as before (Break In when not on
              break, Break Out when on break); the BreakModal is rendered once in Layout. */}
          {isAgent && agentBreak && (
            <Box role="group" aria-label="Break" sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
              <HeaderButton
                icon={<PauseCircleIcon sx={{ fontSize: 15 }} />}
                onClick={agentBreak.onBreakIn}
                disabled={agentBreak.onBreak || agentBreak.breaking}
                ariaLabel="Break In: go on break"
                title="Go on break"
              >
                Break In
              </HeaderButton>
              <HeaderButton
                icon={<PlayCircleIcon sx={{ fontSize: 15 }} />}
                onClick={agentBreak.onBreakOut}
                disabled={!agentBreak.onBreak || agentBreak.breaking}
                amber={agentBreak.onBreak}
                ariaLabel={agentBreak.onBreak ? `Break Out: end ${agentBreak.type || 'break'}, ${formatDuration(agentBreak.elapsed)} so far` : 'Break Out: end break and resume work'}
                title="End break and resume work"
              >
                {agentBreak.breaking && agentBreak.onBreak
                  ? 'Ending…'
                  : agentBreak.onBreak
                    ? `Break Out · ${[agentBreak.type, formatDuration(agentBreak.elapsed)].filter(Boolean).join(' · ')}`
                    : 'Break Out'}
              </HeaderButton>
            </Box>
          )}
          {isAgent && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
              <StatusChip status="Live" tone="success" dot pulse />
              {agentView === 'dashboard' && <Box
                component="button"
                type="button"
                aria-label="Refresh dashboard"
                onClick={() => onAgentRefresh?.()}
                sx={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 0.5,
                  py: '5px',
                  px: '10px',
                  borderRadius: '999px',
                  border: 1,
                  borderColor: 'divider',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  color: 'text.secondary',
                  bgcolor: 'background.paper',
                  transition: 'color 150ms ease, border-color 150ms ease',
                  '&:hover': { color: 'primary.main', borderColor: 'primary.main' },
                }}
              >
                <RefreshIcon sx={{ fontSize: 13 }} />
                Refresh
              </Box>}
            </Box>
          )}
          {(isSupervisor || isCounselor || isAgent) && (
            <Tooltip title={soundOn ? 'Alert sound on (click to mute)' : 'Alert sound off (click to turn on)'}>
              <IconButton
                aria-label={soundOn ? 'Mute alert sound' : 'Turn on alert sound'}
                aria-pressed={soundOn}
                onClick={() => { const next = !soundOn; setSoundOn(next); setAlertSoundOn(next); if (next) playAlertSound(); }}
                sx={{ color: soundOn ? 'text.secondary' : 'text.disabled', ...(isAgent ? { width: 34, height: 34 } : {}) }}
              >
                {soundOn ? <VolumeUpIcon sx={{ fontSize: 18 }} /> : <VolumeOffIcon sx={{ fontSize: 18 }} />}
              </IconButton>
            </Tooltip>
          )}
          {(isSupervisor || isCounselor || isAgent) && (
            <Tooltip title={unreadAlerts > 0 ? `${unreadAlerts} unread alert${unreadAlerts === 1 ? '' : 's'}` : 'Alerts'}>
              <IconButton
                aria-label="Alerts"
                aria-current={isAgent && agentView === 'alerts' ? 'page' : undefined}
                onClick={() => (isAgent ? (agentNavigate ? agentNavigate('alerts') : navigate('/agent/alerts')) : navigate(isCounselor ? '/counselor/alerts' : '/alerts'))}
                sx={{
                  border: 1,
                  borderColor: isAgent && agentView === 'alerts' ? 'primary.main' : 'divider',
                  bgcolor: isAgent && agentView === 'alerts' ? 'primary.soft' : 'background.paper',
                  color: isAgent && agentView === 'alerts' ? 'primary.main' : undefined,
                  ...(isAgent ? { width: 34, height: 34 } : {}),
                  '&:hover': { borderColor: 'primary.main', color: 'primary.main' },
                }}
              >
                <Badge badgeContent={unreadAlerts} max={isAgent ? 9 : 99} color="error" overlap="circular" showZero={false} sx={{ '& .MuiBadge-badge': { fontSize: 9, height: 15, minWidth: 15 } }}>
                  <NotificationsIcon sx={{ fontSize: 18 }} />
                </Badge>
              </IconButton>
            </Tooltip>
          )}
          <ButtonBase
            aria-label="Account menu"
            aria-haspopup="true"
            aria-expanded={menuOpen}
            onClick={(e) => setAnchorEl(e.currentTarget)}
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 1,
              height: 36,
              minWidth: 0,
              px: '9px',
              borderRadius: '8px',
              bgcolor: 'transparent',
              cursor: 'pointer',
              transition: 'background-color 150ms ease',
              '&:hover': { bgcolor: 'action.hover' },
            }}
          >
            <Avatar
              aria-hidden="true"
              sx={{
                width: 34,
                height: 34,
                fontSize: 13,
                fontWeight: 700,
                letterSpacing: '0.04em',
                color: '#fff',
                bgcolor: 'grey.900',
                flexShrink: 0,
              }}
            >
              {initials}
            </Avatar>
            <Box
              sx={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                alignItems: 'flex-start',
                minWidth: 0,
                width: 112,
                textAlign: 'left',
                ml: '2px',
              }}
            >
              <Typography
                sx={{
                  fontSize: 14,
                  fontWeight: 600,
                  color: 'text.primary',
                  lineHeight: 1.15,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  width: '100%',
                }}
              >
                {name}
              </Typography>
              <Typography
                sx={{
                  fontSize: 12,
                  fontWeight: 400,
                  color: 'text.secondary',
                  lineHeight: 1.15,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  width: '100%',
                  mt: '1px',
                }}
              >
                {roleLabel}
              </Typography>
            </Box>
            <KeyboardArrowDownIcon sx={{ fontSize: 17, color: 'text.disabled', flexShrink: 0, ml: '6px' }} />
          </ButtonBase>

          <Menu
            anchorEl={anchorEl}
            open={menuOpen}
            onClose={() => setAnchorEl(null)}
            anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
            transformOrigin={{ vertical: 'top', horizontal: 'right' }}
            slotProps={{ paper: { sx: { mt: 1, minWidth: 224, borderRadius: 2, boxShadow: '0 8px 28px rgba(0,0,0,0.14), 0 2px 10px rgba(0,0,0,0.06)' } } }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, px: 2, py: 1.5 }}>
              <Avatar aria-hidden="true" sx={{ width: 40, height: 40, fontSize: 15, fontWeight: 700, color: '#fff', bgcolor: 'grey.900', flexShrink: 0 }}>
                {initials}
              </Avatar>
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontSize: 14, fontWeight: 600, color: 'text.primary', lineHeight: 1.3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {name}
                </Typography>
                <Typography sx={{ fontSize: 12, color: 'text.disabled', lineHeight: 1.3 }}>{roleLabel}</Typography>
              </Box>
            </Box>
            <Divider />
            <MenuItem onClick={handleLogout} disabled={checkingLogout} sx={{ gap: 1.25, py: 1 }}>
              <LogoutIcon sx={{ fontSize: 15, color: 'error.main' }} />
              <Typography sx={{ fontSize: 13, color: 'error.main' }}>
                {checkingLogout ? 'Checking…' : 'Sign out'}
              </Typography>
            </MenuItem>
          </Menu>
        </Box>

      </Box>

      {/* Logout-control dialog — shown when a sign-out attempt is blocked by
          unfinished callbacks/RNRs or the server is still checking. */}
      <Dialog
        open={Boolean(logoutBlocked) || checkingLogout}
        onClose={() => setLogoutBlocked(null)}
      >
        <DialogTitle>
          {checkingLogout ? 'Checking for pending work…' : 'Sign out blocked'}
        </DialogTitle>
        <DialogContent>
          {checkingLogout ? (
            <DialogContentText>
              Verifying that there is no unfinished work before signing out.
            </DialogContentText>
          ) : (
            <DialogContentText>
              You still have{' '}
              <b>{logoutBlocked?.pendingCallbacks ?? 0} pending callback{(logoutBlocked?.pendingCallbacks ?? 0) === 1 ? '' : 's'}</b>{' '}
              and{' '}
              <b>{logoutBlocked?.unfinishedRnr ?? 0} unfinished RNR lead{(logoutBlocked?.unfinishedRnr ?? 0) === 1 ? '' : 's'}</b>.
              Complete or reschedule them, then try signing out again. A supervisor can grant a
              one-time override from their Alerts page if approval is needed.
            </DialogContentText>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setLogoutBlocked(null)} color="primary">
            Stay signed in
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

export default withSectionBoundary(Header);

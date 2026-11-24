const TOKEN_KEY = 'tasa_token';
const USER_KEY = 'tasa_user';
export const COUNSELOR_WORKSPACE_STUDENT_KEY = 'tasa:counselorWorkspaceStudent';
// The lead the agent has open in the Call Workspace (id only), so a browser refresh brings it back.
export const AGENT_CURRENT_LEAD_KEY = 'tasa:agentCurrentLead';

export const getStoredAgentLeadId = () => {
  try { return sessionStorage.getItem(AGENT_CURRENT_LEAD_KEY) || null; } catch { return null; }
};

export const setStoredAgentLeadId = (id) => {
  try {
    if (id) sessionStorage.setItem(AGENT_CURRENT_LEAD_KEY, String(id));
    else sessionStorage.removeItem(AGENT_CURRENT_LEAD_KEY);
  } catch { /* storage unavailable */ }
};

export const setToken = (token, remember) => {
  localStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
  const store = remember ? localStorage : sessionStorage;
  store.setItem(TOKEN_KEY, token);
};

export const getToken = () => localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY);

// True when the current token was saved with "remember me" (localStorage), so a re-login keeps the same choice.
export const isRememberedSession = () => Boolean(localStorage.getItem(TOKEN_KEY));

export const setUser = (user) => localStorage.setItem(USER_KEY, JSON.stringify(user));

export const getUser = () => {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY));
  } catch {
    return null;
  }
};

export const clearAuth = () => {
  localStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  sessionStorage.removeItem(COUNSELOR_WORKSPACE_STUDENT_KEY);
  sessionStorage.removeItem(AGENT_CURRENT_LEAD_KEY);
};

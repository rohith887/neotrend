import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import client, { setUnauthorizedHandler, setSessionExpiredHandler } from '../api/client.js';
import { setToken, getToken, setUser, getUser, clearAuth, isRememberedSession } from '../api/storage.js';

const AuthContext = createContext(null);

export const getRoleCode = (user) => {
  if (!user) return null;
  const role = user.role;
  if (!role) return null;
  return typeof role === 'string' ? role : role.code || null;
};

export function AuthProvider({ children }) {
  const [user, setUserState] = useState(getUser());
  const [initializing, setInitializing] = useState(true);
  const [loggingIn, setLoggingIn] = useState(false);
  // A request got 401 mid-session: SessionExpiredDialog asks for a re-login; the page stays as it is.
  const [sessionExpired, setSessionExpired] = useState(false);

  // Give the axios 401 interceptor a real teardown so an expired session ends
  // in the same state an explicit sign-out does — React state included.
  // (Used for the startup check; 401s during a session open the re-login dialog instead.)
  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearAuth();
      setUserState(null);
    });
    setSessionExpiredHandler(() => setSessionExpired(true));
    return () => { setUnauthorizedHandler(null); setSessionExpiredHandler(null); };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const token = getToken();
    if (!token) {
      setUserState(null);
      clearAuth();
      setInitializing(false);
      return;
    }
    client
      .get('/auth/profile', { authCheck: true }) // startup check: an invalid token still signs out here
      .then(({ data }) => {
        if (cancelled) return;
        setUserState(data.data);
        setUser(data.data);
      })
      .catch((error) => {
        if (cancelled) return;
        // Only a real auth answer ends the session: 401 (token invalid/expired) or 403 (account or role
        // deactivated; /auth/profile only passes the auth middleware). Offline, timeouts and 5xx keep the
        // stored session so a backend blip does not throw everyone back to sign-in; the request has
        // already been retried and the connection banner offers Retry.
        const status = error?.response?.status;
        if (status === 401 || status === 403) {
          clearAuth();
          setUserState(null);
        }
      })
      .finally(() => {
        if (!cancelled) setInitializing(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const applySession = ({ token, user: profile }, remember) => {
    setToken(token, remember);
    setUser(profile);
    setUserState(profile);
    return profile;
  };

  const login = async ({ email, password, remember }) => {
    setLoggingIn(true);
    try {
      const { data } = await client.post('/auth/login', { email, password });
      return applySession(data.data, remember);
    } finally {
      setLoggingIn(false);
    }
  };

  const requestOtp = async (email) => {
    setLoggingIn(true);
    try {
      const { data } = await client.post('/auth/otp/request', { email });
      return data.data;
    } finally {
      setLoggingIn(false);
    }
  };

  const verifyOtp = async ({ email, otp, remember = true }) => {
    setLoggingIn(true);
    try {
      const { data } = await client.post('/auth/otp/verify', { email, otp });
      return applySession(data.data, remember);
    } finally {
      setLoggingIn(false);
    }
  };

  /* Signing out ends the session completely: stored credentials AND the React
     user. App.jsx swaps the whole route tree on `user === null`, which is what
     tears down AgentProvider and every agent-scoped useState. Cache and toast
     providers sit above App and react to this same user change themselves. */
  const logout = () => {
    clearAuth();
    setSessionExpired(false);
    setUserState(null);
  };

  /* Re-login from the session-expired dialog (same email + OTP steps as SignIn). Same user: the new token
     replaces the old one and nothing on the page is reset (the user id is unchanged, so no provider remounts).
     Different user: sign out normally — their work must not continue under someone else's session. */
  const reauthenticate = async ({ email, otp }) => {
    setLoggingIn(true);
    try {
      const { data } = await client.post('/auth/otp/verify', { email, otp });
      const { token, user: profile } = data.data || {};
      if (!profile || String(profile._id) !== String(user?._id)) {
        logout();
        return { sameUser: false };
      }
      setToken(token, isRememberedSession());
      setUser(profile);
      setUserState(profile);
      setSessionExpired(false);
      return { sameUser: true };
    } finally {
      setLoggingIn(false);
    }
  };

  const value = useMemo(
    () => ({ user, role: getRoleCode(user), initializing, loggingIn, login, requestOtp, verifyOtp, logout, sessionExpired, reauthenticate }),
    [user, initializing, loggingIn, sessionExpired]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};

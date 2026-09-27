import API_CONFIG from '../config/api.config';

const STORAGE_KEYS = {
  accessToken: 'leafy_google_access_token',
  refreshToken: 'leafy_google_refresh_token',
  user: 'leafy_google_user',
  authToken: 'leafy_auth_token',
  username: 'leafy_username',
  avatar: 'leafy_avatar',
  expiresAt: 'leafy_google_expires_at',
  trialStartedAt: 'leafy_trial_started_at',
  trialExpiresAt: 'leafy_trial_expires_at'
};

const EXPLORATION_TRIAL_DURATION_MS = 3 * 24 * 60 * 60 * 1000;

export const readGoogleAuthState = () => {
  try {
    const accessToken = localStorage.getItem(STORAGE_KEYS.accessToken) || '';
    const refreshToken = localStorage.getItem(STORAGE_KEYS.refreshToken) || '';
    const userJson = localStorage.getItem(STORAGE_KEYS.user);
    const user = userJson ? JSON.parse(userJson) : null;
    const expiresAt = Number(localStorage.getItem(STORAGE_KEYS.expiresAt) || '0');
    return {
      accessToken,
      refreshToken,
      user,
      username: localStorage.getItem(STORAGE_KEYS.username) || user?.name || 'Leafy Explorer',
      avatar: localStorage.getItem(STORAGE_KEYS.avatar) || 'felix',
      expiresAt
    };
  } catch (error) {
    console.warn('Could not read Google auth state:', error);
    return {
      accessToken: '',
      refreshToken: '',
      user: null,
      username: 'Leafy Explorer',
      avatar: 'felix',
      expiresAt: 0
    };
  }
};

export const hasValidGoogleSession = () => {
  const { accessToken, refreshToken, expiresAt } = readGoogleAuthState();
  if (accessToken && expiresAt > Date.now()) return true;
  return Boolean(refreshToken);
};

export const persistGoogleAuth = ({ accessToken, refreshToken, user, username, avatarSeed, expiresIn }) => {
  const finalUser = user || {};
  const finalUsername = username || finalUser.name || 'Leafy Explorer';
  const finalAvatar = avatarSeed || 'felix';
  const tokenLifetimeMs = Number(expiresIn || 3600) * 1000;
  const expiryTimestamp = Date.now() + tokenLifetimeMs;

  localStorage.setItem(STORAGE_KEYS.accessToken, accessToken || '');
  localStorage.setItem(STORAGE_KEYS.refreshToken, refreshToken || '');
  localStorage.setItem(STORAGE_KEYS.user, JSON.stringify(finalUser));
  localStorage.setItem(STORAGE_KEYS.authToken, accessToken || '');
  localStorage.setItem(STORAGE_KEYS.username, finalUsername);
  localStorage.setItem(STORAGE_KEYS.avatar, finalAvatar);
  localStorage.setItem(STORAGE_KEYS.expiresAt, String(expiryTimestamp));

  return {
    accessToken: accessToken || '',
    refreshToken: refreshToken || '',
    user: finalUser,
    username: finalUsername,
    avatar: finalAvatar,
    expiresAt: expiryTimestamp
  };
};

export const clearGoogleAuth = () => {
  Object.values(STORAGE_KEYS).forEach((key) => localStorage.removeItem(key));
};

export const startExplorationTrial = () => {
  const startedAt = Date.now();
  const expiresAt = startedAt + EXPLORATION_TRIAL_DURATION_MS;
  localStorage.setItem(STORAGE_KEYS.trialStartedAt, String(startedAt));
  localStorage.setItem(STORAGE_KEYS.trialExpiresAt, String(expiresAt));
  localStorage.setItem(STORAGE_KEYS.username, 'Leafy Explorer');
  localStorage.setItem(STORAGE_KEYS.avatar, 'felix');
  return { startedAt, expiresAt };
};

export const readExplorationTrial = () => ({
  startedAt: Number(localStorage.getItem(STORAGE_KEYS.trialStartedAt) || '0'),
  expiresAt: Number(localStorage.getItem(STORAGE_KEYS.trialExpiresAt) || '0')
});

export const hasActiveExplorationTrial = () => readExplorationTrial().expiresAt > Date.now();

export const isGoogleSignedIn = () => Boolean(readGoogleAuthState().accessToken);

export const refreshGoogleAccessToken = async () => {
  const { refreshToken } = readGoogleAuthState();
  if (!refreshToken) {
    throw new Error('No refresh token available. Please sign in again.');
  }

  const response = await fetch(`${API_CONFIG.baseURL}/api/auth/google/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken })
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.detail || 'Unable to refresh your Google access token.');
  }

  const newAccessToken = payload.accessToken || payload.access_token || '';
  if (!newAccessToken) {
    throw new Error('Google refresh completed but no new access token was returned.');
  }

  const current = readGoogleAuthState();
  persistGoogleAuth({
    accessToken: newAccessToken,
    refreshToken: payload.refreshToken || refreshToken,
    user: current.user,
    username: current.username,
    avatarSeed: current.avatar
  });

  return newAccessToken;
};

export const logoutGoogleAuth = () => {
  clearGoogleAuth();
};

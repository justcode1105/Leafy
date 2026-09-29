import API_CONFIG from '../config/api.config';

const ADMIN_SESSION_KEY = 'leafy_admin_session_token';
let volatileSessionToken = '';

export const getAdminSessionToken = () => {
  try {
    return sessionStorage.getItem(ADMIN_SESSION_KEY) || volatileSessionToken;
  } catch (error) {
    return volatileSessionToken;
  }
};

export const setAdminSessionToken = (token) => {
  volatileSessionToken = token;
  try {
    sessionStorage.setItem(ADMIN_SESSION_KEY, token);
  } catch (error) {
    // Keep the session in memory if browser storage is unavailable.
  }
};

export const clearAdminSessionToken = () => {
  volatileSessionToken = '';
  try {
    sessionStorage.removeItem(ADMIN_SESSION_KEY);
  } catch (error) {
    // Ignore unavailable browser storage.
  }
};

export const authenticateAdminPassword = async (password) => {
  const response = await fetch(`${API_CONFIG.baseURL}/api/admin/auth`, {
    method: 'POST',
    headers: API_CONFIG.headers,
    body: JSON.stringify({ password })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(result.detail || `Admin login failed (${response.status}).`);
  }
  if (typeof result.token !== 'string' || !result.token) {
    throw new Error('The server did not return an admin session.');
  }

  setAdminSessionToken(result.token);
}

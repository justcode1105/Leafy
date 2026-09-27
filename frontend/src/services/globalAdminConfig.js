import API_CONFIG from '../config/api.config';
import { normalizeAdminConfig } from './adminConfig';

const getConfigUrl = () => `${API_CONFIG.baseURL}/api/admin/config`;
const getConfigStreamUrl = () => `${API_CONFIG.baseURL}/api/admin/config/stream`;

export const fetchGlobalAdminConfig = async () => {
  const response = await fetch(getConfigUrl(), {
    headers: API_CONFIG.headers
  });
  if (!response.ok) {
    throw new Error(`Global admin config request failed (${response.status})`);
  }
  return normalizeAdminConfig(await response.json());
};

export const saveGlobalAdminConfig = async (config, adminPassword) => {
  const response = await fetch(getConfigUrl(), {
    method: 'PUT',
    headers: {
      ...API_CONFIG.headers,
      'x-admin-password': adminPassword
    },
    body: JSON.stringify(config)
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw new Error(detail.detail || `Global admin config save failed (${response.status})`);
  }
  return normalizeAdminConfig(await response.json());
};

export const subscribeToGlobalAdminConfig = (onConfig) => {
  const stream = new EventSource(getConfigStreamUrl());
  stream.onmessage = (event) => {
    try {
      onConfig(normalizeAdminConfig(JSON.parse(event.data)));
    } catch (error) {
      console.warn('Could not process global admin update:', error);
    }
  };
  return () => stream.close();
};

// src/services/api.service.js
// USING FETCH API - NO EXTERNAL DEPENDENCIES

const hostname = window.location.hostname;
const isLocalhost = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';

// ---- Determine base URLs ----
let NODE_API_URL, FASTAPI_API_URL;

if (import.meta.env.PROD) {
  // In production, use environment variables (set in your hosting)
  NODE_API_URL = import.meta.env.VITE_NODE_API_URL || '/api';
  FASTAPI_API_URL = import.meta.env.VITE_FASTAPI_API_URL || '/fastapi';
} else if (isLocalhost) {
  // Development: localhost with different ports
  NODE_API_URL = import.meta.env.VITE_NODE_API_URL || 'http://localhost:5000';
  FASTAPI_API_URL = import.meta.env.VITE_FASTAPI_API_URL || 'http://localhost:8000';
} else {
  // Network (e.g., same network, different device)
  NODE_API_URL = import.meta.env.VITE_NODE_API_URL_NETWORK || `http://${hostname}:5000`;
  FASTAPI_API_URL = import.meta.env.VITE_FASTAPI_API_URL_NETWORK || `http://${hostname}:8000`;
}

console.log(`Node API URL: ${NODE_API_URL}`);
console.log(`FastAPI URL: ${FASTAPI_API_URL}`);

// ---- Shared helper functions ----
const handleResponse = async (response) => {
  if (!response.ok) {
    let errorMessage = `HTTP ${response.status}`;
    try {
      const error = await response.json();
      errorMessage = error.message || error.detail || errorMessage;
    } catch (e) {
      const text = await response.text();
      if (text) errorMessage = text;
    }
    throw new Error(errorMessage);
  }
  const contentType = response.headers.get('content-type');
  if (contentType && contentType.includes('application/json')) {
    return response.json();
  }
  return response.text();
};

const getAuthToken = () => localStorage.getItem('leafy_google_access_token') || localStorage.getItem('leafy_auth_token');

// ---- Create two API clients ----
function createApiClient(baseURL) {
  return {
    get: (url, options = {}) => {
      const token = getAuthToken();
      return fetch(`${baseURL}${url}`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          ...(token && { Authorization: `Bearer ${token}` }),
          ...options.headers,
        },
        ...options,
      }).then(handleResponse);
    },
    post: (url, data, options = {}) => {
      const token = getAuthToken();
      return fetch(`${baseURL}${url}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token && { Authorization: `Bearer ${token}` }),
          ...options.headers,
        },
        body: JSON.stringify(data),
        ...options,
      }).then(handleResponse);
    },
    put: (url, data, options = {}) => {
      const token = getAuthToken();
      return fetch(`${baseURL}${url}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token && { Authorization: `Bearer ${token}` }),
          ...options.headers,
        },
        body: JSON.stringify(data),
        ...options,
      }).then(handleResponse);
    },
    patch: (url, data, options = {}) => {
      const token = getAuthToken();
      return fetch(`${baseURL}${url}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token && { Authorization: `Bearer ${token}` }),
          ...options.headers,
        },
        body: JSON.stringify(data),
        ...options,
      }).then(handleResponse);
    },
    delete: (url, options = {}) => {
      const token = getAuthToken();
      return fetch(`${baseURL}${url}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          ...(token && { Authorization: `Bearer ${token}` }),
          ...options.headers,
        },
        ...options,
      }).then(handleResponse);
    },
    postFormData: (url, formData, options = {}) => {
      const token = getAuthToken();
      return fetch(`${baseURL}${url}`, {
        method: 'POST',
        headers: {
          ...(token && { Authorization: `Bearer ${token}` }),
          ...options.headers,
        },
        body: formData,
        ...options,
      }).then(handleResponse);
    }
  };
}

const nodeClient = createApiClient(NODE_API_URL);
const fastClient = createApiClient(FASTAPI_API_URL);

// ==================== HERB API ====================
// Uses FastAPI for all herb endpoints EXCEPT identify (which uses Node)
export const HerbAPI = {
  getAll: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return fastClient.get(`/herbs${queryString ? `?${queryString}` : ''}`);
  },
  getById: (id) => fastClient.get(`/herbs/${id}`),
  search: (query) => fastClient.get(`/herbs/search?q=${encodeURIComponent(query)}`),
  getDetails: (id) => fastClient.get(`/herbs/${id}/details`),
  getPrices: (query) => fastClient.get(`/herb-prices?query=${encodeURIComponent(query)}`),

  // Identify uses the Node server
  identify: async (imageFile, language = 'en') => {
    const formData = new FormData();
    formData.append('file', imageFile);
    formData.append('language', language || 'en');
    const accessToken = localStorage.getItem('leafy_google_access_token') || localStorage.getItem('leafy_auth_token');
    console.log('Sending image to Node API:', imageFile.name, imageFile.size, 'bytes', 'language:', language || 'en');
    try {
      const response = await fetch(`${NODE_API_URL}/api/identify`, {
        method: 'POST',
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
        body: formData,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data?.success === false) {
        const errorText = data?.detail || data?.error || `HTTP ${response.status}`;
        console.error('Identification failed:', response.status, errorText);
        throw new Error(errorText);
      }
      console.log('Identification response:', data);
      return data;
    } catch (error) {
      console.error('Identification error:', error);
      throw error;
    }
  }
};

// ==================== GROWING CONDITIONS API ====================
// Uses FastAPI
export const GrowingAPI = {
  getByHerbId: (herbId) => fastClient.get(`/growing-conditions/herb/${herbId}`),
  getAll: () => fastClient.get('/growing-conditions'),
  getPlantingCalendar: (herbId) => fastClient.get(`/growing-conditions/${herbId}/calendar`),
  getDiseases: (herbId) => fastClient.get(`/growing-conditions/${herbId}/diseases`)
};

// ==================== GARDEN API ====================
// Uses FastAPI
export const GardenAPI = {
  saveGarden: (gardenData) => fastClient.post('/garden', gardenData),
  getGardens: () => fastClient.get('/garden'),
  getGardenById: (id) => fastClient.get(`/garden/${id}`),
  updateGarden: (id, gardenData) => fastClient.put(`/garden/${id}`, gardenData),
  addPlant: (gardenId, plantData) => {
    const plantWithId = {
      ...plantData,
      id: plantData.id || `plant-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
    };
    return fastClient.post(`/garden/${gardenId}/plants`, plantWithId);
  },
  updatePlant: (gardenId, plantId, plantData) => {
    let id = plantId;
    if (typeof plantId === 'object') {
      id = plantId.id || plantId._id;
    }
    if (!id) {
      console.error('Invalid plantId:', plantId);
      return Promise.reject(new Error('Invalid plant ID'));
    }
    return fastClient.put(`/garden/${gardenId}/plants/${id}`, plantData);
  },
  removePlant: (gardenId, plantId) => {
    let id = plantId;
    if (typeof plantId === 'object') {
      id = plantId.id || plantId._id;
    }
    if (!id) {
      console.error('Invalid plantId:', plantId);
      return Promise.reject(new Error('Invalid plant ID'));
    }
    return fastClient.delete(`/garden/${gardenId}/plants/${id}`);
  },
  getHarvestTimeline: (gardenId) => fastClient.get(`/garden/${gardenId}/harvest`)
};

// ==================== USER API ====================
// Uses FastAPI
export const UserAPI = {
  register: (userData) => fastClient.post('/auth/register', userData),
  login: (credentials) => fastClient.post('/auth/login', credentials),
  getProfile: () => fastClient.get('/user/profile'),
  updateProfile: (profileData) => fastClient.put('/user/profile', profileData),
  getHistory: () => fastClient.get('/user/history')
};

// ==================== TRIVIA API ====================
// Uses FastAPI
export const TriviaAPI = {
  getTrivia: () => fastClient.get('/trivia'),
  getDailyTrivia: () => fastClient.get('/trivia/daily')
};

// ==================== DEFAULT EXPORT ====================
export default fastClient; // or nodeClient, but we can keep fastClient as default
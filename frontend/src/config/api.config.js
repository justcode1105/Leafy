// src/config/api.config.js

// Get the current hostname
const hostname = window.location.hostname;

// Determine if we're on localhost or a network IP
const isLocalhost = hostname === 'localhost' || 
                    hostname === '127.0.0.1' ||
                    hostname === '::1';

// For development
const DEV_API_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000';

// For production
const PROD_API_URL = import.meta.env.VITE_API_URL_PROD || 'https://leafy-4.onrender.com';

// For network access (phone testing)
const NETWORK_API_URL = import.meta.env.VITE_API_URL_NETWORK || `http://${hostname}:8000`;

// Determine which URL to use
let API_URL;
if (import.meta.env.PROD) {
  // Production: use relative path (will be served from same domain)
  API_URL = PROD_API_URL;
} else if (isLocalhost) {
  // Local development: use localhost
  API_URL = DEV_API_URL;
} else {
  // Phone/network access: use the current hostname
  API_URL = NETWORK_API_URL;
}
API_URL = API_URL.replace(/\/+$/, '');

console.log(`Leafy API URL: ${API_URL}`);
console.log(`Running on: ${hostname}`);

export const API_CONFIG = {
  baseURL: API_URL,
  timeout: 10000,
  headers: {
    'Content-Type': 'application/json',
  }
};

export default API_CONFIG;
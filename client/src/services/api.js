import axios from 'axios';

const api = axios.create({
  baseURL: '/api',
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json'
  }
});

// Request interceptor to attach JWT token if present in sessionStorage or localStorage
api.interceptors.request.use(
  (config) => {
    const token = sessionStorage.getItem('edutrust_token') || localStorage.getItem('edutrust_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor to handle session expiration
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response && error.response.status === 401) {
      if (!window.location.pathname.includes('/login')) {
        sessionStorage.removeItem('edutrust_token');
        sessionStorage.removeItem('edutrust_user');
        localStorage.removeItem('edutrust_token');
        localStorage.removeItem('edutrust_user');
        window.location.href = '/login?expired=true';
      }
    }
    return Promise.reject(error);
  }
);

export default api;

import axios from 'axios';
import { io } from 'socket.io-client';

// Vacío = mismo origen (en producción Caddy enruta /api y /socket.io al backend)
const API_URL = import.meta.env.VITE_API_URL || '';
// La organización sale del dominio (<cliente>.<dominio>); el servidor la resuelve. admin.<dominio> es el panel.
const PLATFORM_TOKEN = 'bsched_platform_token';
const isPlatformUrl = url => String(url||'').startsWith('/api/platform');

const api = axios.create({ baseURL: API_URL, timeout: 30000 });

// URL de un recurso que sirve la API ("/api/logos/..."): en desarrollo la API está en otro puerto
export const apiAsset = path => (typeof path === 'string' && path.startsWith('/') ? API_URL + path : path);

api.interceptors.request.use(cfg => {
  const token = localStorage.getItem(isPlatformUrl(cfg.url) ? PLATFORM_TOKEN : 'bsched_token');
  if (token) cfg.headers.Authorization = `Bearer ${token}`;
  return cfg;
});

// 401 con sesión vencida → limpiar y recargar. En el login mismo NO (se muestra el error).
api.interceptors.response.use(
  r => r,
  err => {
    const url = err.config?.url || '';
    if (err.response?.status === 401 && !url.endsWith('/login')) {
      if (isPlatformUrl(url)) localStorage.removeItem(PLATFORM_TOKEN);
      else { localStorage.removeItem('bsched_token'); sessionStorage.removeItem('bsched_auth'); }
      window.location.reload();
    }
    return Promise.reject(err?.response?.data || err);
  }
);

// ── Socket.io (autenticado con el JWT) ──
let _socket = null;
export const connectSocket = () => {
  if (_socket) return _socket;
  _socket = io(API_URL || undefined, {
    auth: cb => cb({ token: localStorage.getItem('bsched_token') }),
    reconnectionAttempts: Infinity,
    reconnectionDelayMax: 10000,
  });
  return _socket;
};
export const getSocket = () => _socket;
export const disconnectSocket = () => { _socket?.disconnect(); _socket = null; };

export const authAPI = {
  login: async (dni, password) => {
    const { data } = await api.post('/api/auth/login', { dni, password });
    localStorage.setItem('bsched_token', data.token);
    return data; // { token, user, todaySchedule }
  },
  me: async () => (await api.get('/api/auth/me')).data,
  // Cambio de contraseña propio: el servidor devuelve un token nuevo, sin la marca de cambio pendiente
  changePassword: async (currentPassword, newPassword) => {
    const { data } = await api.post('/api/auth/change-password', { currentPassword, newPassword });
    localStorage.setItem('bsched_token', data.token);
    return data; // { token, user }
  },
  logout: () => {
    localStorage.removeItem('bsched_token');
    sessionStorage.removeItem('bsched_auth');
    disconnectSocket();
  },
};

// Organización del dominio actual: { kind: 'tenant', slug, name } | { kind: 'platform' }; 404 si no existe
export const tenantAPI = {
  current: async () => (await api.get('/api/tenant')).data,
};

// Panel de la plataforma (admin.<dominio>): alta y activación de clientes
export const platformAPI = {
  hasToken: () => !!localStorage.getItem(PLATFORM_TOKEN),
  login: async (username, password) => {
    const { data } = await api.post('/api/platform/login', { username, password });
    localStorage.setItem(PLATFORM_TOKEN, data.token);
    return data.admin;
  },
  me: async () => (await api.get('/api/platform/me')).data,
  logout: () => localStorage.removeItem(PLATFORM_TOKEN),
  // Devuelve un token nuevo: los anteriores dejan de servir
  changePassword: async (currentPassword, newPassword) => {
    const { data } = await api.post('/api/platform/change-password', { currentPassword, newPassword });
    localStorage.setItem(PLATFORM_TOKEN, data.token);
    return data; // { token, admin }
  },
  admins: async () => (await api.get('/api/platform/admins')).data,
  createAdmin: async a => (await api.post('/api/platform/admins', a)).data,
  updateAdmin: async (id, changes) => (await api.patch(`/api/platform/admins/${id}`, changes)).data,
  tenants: async () => (await api.get('/api/platform/tenants')).data,
  createTenant: async t => (await api.post('/api/platform/tenants', t)).data,
  updateTenant: async (id, changes) => (await api.patch(`/api/platform/tenants/${id}`, changes)).data,
  // dataUrl: imagen PNG, JPEG o WebP de hasta 500 KB, como data URL
  setLogo: async (id, dataUrl) => (await api.put(`/api/platform/tenants/${id}/logo`, { dataUrl })).data,
  removeLogo: async id => (await api.delete(`/api/platform/tenants/${id}/logo`)).data,
  // Borrado definitivo (el cliente tiene que estar inactivo; confirmSlug = su identificador)
  deleteTenant: async (id, confirmSlug) => (await api.delete(`/api/platform/tenants/${id}`, { data: { confirmSlug } })).data,
};

export const usersAPI = {
  list: async () => (await api.get('/api/users')).data,
  create: async user => (await api.post('/api/users', user)).data,
  update: async (id, updates) => (await api.put(`/api/users/${id}`, updates)).data,
  remove: async id => (await api.delete(`/api/users/${id}`)).data,
  bulk: async advisors => (await api.post('/api/users/bulk', { advisors })).data,
};

export const sessionsAPI = {
  create: async (actualStart, actualEnd, plannedStart, plannedEnd) =>
    (await api.post('/api/sessions', { actualStart, actualEnd, plannedStart, plannedEnd })).data,
  me: async () => (await api.get('/api/sessions/me')).data,
  list: async () => (await api.get('/api/sessions')).data,
  end: async sessionId => (await api.delete(`/api/sessions/${sessionId}`)).data,
};

export const breaksAPI = {
  assign: async sessionId => (await api.post(`/api/breaks/assign/${sessionId}`)).data,
};

export const schedulesAPI = {
  weeklyAll: async () => (await api.get('/api/schedules/weekly')).data,
  weeklyBulkByDni: async schedules => (await api.post('/api/schedules/weekly/bulk-by-dni', { schedules })).data,
  required: async (dayName, campaignId) =>
    (await api.get('/api/schedules/required', { params: { dayName, campaignId } })).data,
  requiredBulk: async (required, campaignId) =>
    (await api.post('/api/schedules/required/bulk', { required, campaignId })).data,
};

export const plannedAPI = {
  list: async date => (await api.get('/api/planned', { params: { date } })).data,
  generate: async date => (await api.post('/api/planned/generate', { date })).data,
  adjust: async (id, breakStart, lunchMins) => (await api.put(`/api/planned/${id}`, { breakStart, lunchMins })).data,
};

export const coverageAPI = {
  upcoming: async () => (await api.get('/api/coverage/upcoming')).data,
};

export const alertsAPI = {
  list: async () => (await api.get('/api/alerts')).data,
  markSeen: async () => (await api.post('/api/alerts/seen')).data,
};

export default api;

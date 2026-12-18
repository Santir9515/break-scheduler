// API simulada para las pruebas. Uso: vi.mock("<ruta>/api", () => import("<ruta>/test/apiMock"))
// Cada prueba define lo que devuelve cada llamada (mockResolvedValue, etc.).
import { vi } from "vitest";

const socketHandlers = {};
export const fakeSocket = {
  on: vi.fn((ev,fn)=>{ socketHandlers[ev]=fn; }),
  off: vi.fn(ev=>{ delete socketHandlers[ev]; }),
  emit: (ev,data)=>socketHandlers[ev]?.(data), // dispara un evento como si viniera del servidor
};

export const connectSocket = vi.fn(()=>fakeSocket);
export const getSocket = vi.fn(()=>fakeSocket);
export const disconnectSocket = vi.fn();

export const authAPI = { login:vi.fn(), me:vi.fn(), changePassword:vi.fn(), logout:vi.fn() };
export const tenantAPI = { current:vi.fn(()=>Promise.resolve({kind:"tenant",slug:"demo",name:"Demo"})) };
export const platformAPI = { hasToken:vi.fn(()=>false), login:vi.fn(), me:vi.fn(), logout:vi.fn(), changePassword:vi.fn(), tenants:vi.fn(), createTenant:vi.fn(), updateTenant:vi.fn(), setLogo:vi.fn(), removeLogo:vi.fn(), deleteTenant:vi.fn(),
  admins:vi.fn(), createAdmin:vi.fn(), updateAdmin:vi.fn() };
export const usersAPI = { list:vi.fn(), create:vi.fn(), update:vi.fn(), remove:vi.fn(), bulk:vi.fn() };
export const sessionsAPI = { create:vi.fn(), me:vi.fn(), list:vi.fn(), end:vi.fn() };
export const breaksAPI = { assign:vi.fn() };
export const schedulesAPI = { weeklyAll:vi.fn(), weeklyBulkByDni:vi.fn(), required:vi.fn(), requiredBulk:vi.fn() };
export const plannedAPI = { list:vi.fn(), generate:vi.fn(), adjust:vi.fn() };
export const alertsAPI = { list:vi.fn(), markSeen:vi.fn() };
export const coverageAPI = { upcoming:vi.fn(()=>Promise.resolve({campaigns:[]})) };
// Igual que el real con la API en el mismo origen: deja la ruta como está
export const apiAsset = p => p;
export default {};

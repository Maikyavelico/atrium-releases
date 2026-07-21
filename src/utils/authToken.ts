// Fonte única do nome da chave de token no localStorage, usada pelo
// apiClient (fetch/REST) e por App.tsx (grava/limpa no login/logout). O lado
// Electron (electron/preload.cjs) replica o MESMO literal — não há módulo
// compartilhado possível entre o preload CJS e o bundle Vite/TS do renderer.
export const AUTH_TOKEN_KEY = 'clinica_auth_token';

export function setAuthToken(token: string | null | undefined): void {
  try {
    if (token) localStorage.setItem(AUTH_TOKEN_KEY, token);
    else localStorage.removeItem(AUTH_TOKEN_KEY);
  } catch (e) { /* localStorage indisponível (modo privado etc.) — ignora */ }
}

export function clearAuthToken(): void {
  setAuthToken(null);
}

export function getAuthToken(): string | null {
  try { return localStorage.getItem(AUTH_TOKEN_KEY); } catch (e) { return null; }
}

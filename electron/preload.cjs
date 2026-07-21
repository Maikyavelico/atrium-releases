// Preload script - expõe APIs seguras para o renderer
// Usado com contextIsolation: true e nodeIntegration: false
const { contextBridge, ipcRenderer } = require('electron');
// Whitelist de canais IPC permitidos (defense in depth) — fonte única,
// compartilhada com a ponte REST/LAN em main.cjs (electron/validChannels.cjs).
const { VALID_INVOKE_CHANNELS, VALID_UPDATER_EVENTS } = require('./validChannels.cjs');

// Chave do token no localStorage — precisa ser IDÊNTICA à usada em
// src/utils/ipc.ts / apiClient.ts (não há módulo compartilhado entre preload
// CJS e o bundle Vite/TS do renderer, então o nome literal é replicado).
const AUTH_TOKEN_KEY = 'clinica_auth_token';
function readToken() {
  try { return window.localStorage.getItem(AUTH_TOKEN_KEY); } catch (e) { return null; }
}

contextBridge.exposeInMainWorld('api', {
  invoke: (channel, ...args) => {
    if (!VALID_INVOKE_CHANNELS.has(channel)) {
      return Promise.reject(new Error(`Canal IPC bloqueado: ${channel}`));
    }
    // Multi-sessão: envelopa { token, payload } em vez de mudar a forma do
    // payload que cada handler já espera — main.cjs desembrulha isso antes de
    // chamar o handler de verdade (ver interceptor de ipcMain.handle).
    const payload = args.length <= 1 ? args[0] : args;
    return ipcRenderer.invoke(channel, { __authEnvelope: true, token: readToken(), payload });
  },
  // Helper para sessão atual (vinda do main, não do localStorage) — também
  // precisa do token pra saber QUAL sessão checar.
  getSession: () => ipcRenderer.invoke('get-current-session', { __authEnvelope: true, token: readToken(), payload: undefined }),
  // Eventos push (main -> renderer) do OTA updater — só os canais da whitelist
  // são repassados; devolve um unsubscribe para o componente limpar no unmount.
  onUpdaterEvent: (channel, callback) => {
    if (!VALID_UPDATER_EVENTS.has(channel)) return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
});

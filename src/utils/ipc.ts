import { isTauri } from '@tauri-apps/api/core';
import { apiClient } from './apiClient';
import { tauriClient } from './tauriClient';

// Helper IPC centralizado. Três runtimes possíveis, checados nesta ordem:
// 1. Tauri (webview nativa da build em migração) — ver src/utils/tauriClient.ts;
// 2. Electron — usa window.api (exposto pelo preload.cjs);
// 3. Navegador comum em outro computador da rede local — window.api não existe,
//    cai no apiClient (Ponte de Rede via HTTP na porta 3333, ver apiClient.ts).
// Toda página que já chama getIpc()!.invoke(...) ganha o runtime certo de
// graça, sem precisar saber qual dos três está por trás.
export const getIpc = (): {
  // Retorno tipado como `any`: os handlers IPC devolvem formatos variados (arrays,
  // objetos, {success,data}) e o código consome diretamente em setState<any[]>.
  // Manter `unknown` aqui quebraria centenas de chamadas sob strict mode.
  invoke: (channel: string, ...args: unknown[]) => Promise<any>;
  getSession: () => Promise<any>;
  onUpdaterEvent: (channel: string, callback: (payload: unknown) => void) => () => void;
} | null => {
  if (typeof window === 'undefined') return null;
  if (isTauri()) return tauriClient;
  const api = (window as unknown as { api?: unknown }).api;
  if (api) return api as never;
  return apiClient;
};

// Mapa de permissões (papel → páginas permitidas)
export type Role =
  | 'Diretor' | 'Médico' | 'Enfermeiro' | 'Técnico de Enfermagem'
  | 'Psicólogo' | 'Farmacêutico' | 'Assistente Social' | 'Nutricionista'
  | 'Monitor' | 'RH' | 'Financeiro' | 'Administrativo' | 'Recepcionista';

const PAGE_PERMISSIONS: Record<string, Role[]> = {
  '/': ['Diretor', 'Médico', 'Enfermeiro', 'Técnico de Enfermagem', 'Psicólogo', 'Farmacêutico', 'Assistente Social', 'Nutricionista', 'Monitor', 'RH', 'Financeiro', 'Administrativo', 'Recepcionista'],
  '/financeiro': ['Diretor', 'Financeiro'],
  '/recursos-humanos': ['Diretor', 'RH'],
  '/administrativo': ['Diretor', 'Administrativo', 'Recepcionista'],
  '/chat': ['Diretor', 'Médico', 'Enfermeiro', 'Técnico de Enfermagem', 'Psicólogo', 'Farmacêutico', 'Assistente Social', 'Nutricionista', 'Monitor', 'RH', 'Financeiro', 'Administrativo', 'Recepcionista'],
  '/medico': ['Diretor', 'Médico'],
  '/enfermagem': ['Diretor', 'Enfermeiro', 'Técnico de Enfermagem'],
  '/psicologia': ['Diretor', 'Psicólogo'],
  '/servico-social': ['Diretor', 'Assistente Social'],
  '/farmacia': ['Diretor', 'Farmacêutico'],
  '/nutricao': ['Diretor', 'Nutricionista'],
  '/monitoria': ['Diretor', 'Monitor', 'Enfermeiro', 'Técnico de Enfermagem'],
  '/pts': ['Diretor', 'Médico', 'Enfermeiro', 'Técnico de Enfermagem', 'Psicólogo', 'Farmacêutico', 'Assistente Social', 'Nutricionista', 'Monitor'],
  '/matriciamento': ['Diretor', 'Médico', 'Psicólogo', 'Assistente Social', 'Enfermeiro', 'Nutricionista', 'Farmacêutico'],
  '/arquivo-morto': ['Diretor', 'Administrativo', 'Médico'],
  '/auditoria': ['Diretor'],
};

export const canAccess = (path: string, role?: string | null): boolean => {
  if (!role) return false;
  // Visibilidade de CEO: o Diretor enxerga e clica em todos os menus do
  // sistema, mesmo módulos que exigiriam assinatura clínica de outro setor —
  // a restrição de fato (ex.: quem pode assinar uma evolução) continua sendo
  // aplicada no backend via checkModuleAccess/getActiveSession, não aqui.
  if (role === 'Diretor') return true;
  const allowed = PAGE_PERMISSIONS[path];
  if (!allowed) return false;
  return allowed.includes(role as Role);
};

export const pageIsRestricted = (path: string): boolean => path in PAGE_PERMISSIONS;

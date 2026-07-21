// Cliente híbrido: usado como fallback de getIpc() (src/utils/ipc.ts) quando
// window.api não existe — ou seja, quando a página está sendo acessada de um
// navegador comum na rede local (não pelo app Electron). Nesse caso, espelha
// a mesma chamada via HTTP para a Ponte de Rede embutida no processo
// principal (electron/main.cjs → POST /api/invoke/:channel na porta 3333).
//
// Mesma assinatura de getIpc() de propósito — assim nenhuma página precisa
// saber se está rodando dentro do Electron ou num navegador remoto.
import { AUTH_TOKEN_KEY } from './authToken';

const LAN_PORT = 3333;

async function invoke(channel: string, ...args: unknown[]): Promise<any> {
  const payload = args.length <= 1 ? args[0] : args;
  const url = `http://${window.location.hostname}:${LAN_PORT}/api/invoke/${encodeURIComponent(channel)}`;
  const token = localStorage.getItem(AUTH_TOKEN_KEY);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers,
      // Sem payload → sem corpo (evita "null" como body, que alguns parsers
      // JSON estritos rejeitam como literal top-level inválido).
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
  } catch (err) {
    throw new Error(`Não foi possível falar com o servidor em ${window.location.hostname}:${LAN_PORT}. Verifique se o computador principal está ligado e na mesma rede.`);
  }
  let json: any;
  try {
    json = await res.json();
  } catch (err) {
    throw new Error(`Resposta inválida do servidor para o canal "${channel}".`);
  }
  if (!res.ok || json?.success === false) {
    throw new Error(json?.error || `Falha ao chamar "${channel}" via rede (HTTP ${res.status}).`);
  }
  return json.data;
}

export const apiClient = {
  invoke,
  getSession: () => invoke('get-current-session'),
  // Acesso via navegador na rede local não tem OTA updater (isso é uma
  // característica do app Electron instalado) — no-op com unsubscribe vazio.
  onUpdaterEvent: (_channel: string, _callback: (payload: unknown) => void) => () => {},
};

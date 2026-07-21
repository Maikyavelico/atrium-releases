// Sincronização em tempo real (push): conecta uma vez ao WebSocket embutido
// no servidor da Ponte de Rede (electron/main.cjs, mesma porta 3333 do REST)
// e, a cada evento recebido, redispara como CustomEvent no window — qualquer
// tela pode simplesmente ouvir window.addEventListener('db_changed', ...) e
// decidir por conta própria se precisa refazer o fetch. O hook é
// deduplicado entre múltiplas telas montadas ao mesmo tempo (refCount): só
// existe UM WebSocket real por processo de renderer, não um por componente.
import { useEffect } from 'react';

let socket: WebSocket | null = null;
let refCount = 0;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

function connect() {
  if (socket) return;
  const host = window.location.hostname || 'localhost';
  try {
    socket = new WebSocket(`ws://${host}:3333`);
    socket.onmessage = (ev) => {
      try {
        const { event, payload } = JSON.parse(ev.data);
        if (event) window.dispatchEvent(new CustomEvent(event, { detail: payload }));
      } catch (e) { /* mensagem malformada — ignora, não derruba a conexão */ }
    };
    socket.onclose = () => {
      socket = null;
      if (refCount > 0 && !reconnectTimer) {
        reconnectTimer = setTimeout(() => { reconnectTimer = null; connect(); }, 3000);
      }
    };
    socket.onerror = () => { /* onclose dispara em seguida, reconexão já tratada lá */ };
  } catch (e) {
    socket = null;
  }
}

export function useRealtimeSync() {
  useEffect(() => {
    refCount += 1;
    connect();
    return () => {
      refCount -= 1;
      if (refCount <= 0) {
        if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
        if (socket) { socket.close(); socket = null; }
      }
    };
  }, []);
}

// Atalho para telas que só querem "refaça o fetch quando algo desse módulo
// mudar" — evita repetir o boilerplate de addEventListener/removeEventListener
// e o filtro por módulo em cada página.
export function useRealtimeRefetch(module: string, onChange: () => void) {
  useEffect(() => {
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent).detail;
      if (!detail || detail.module === module) onChange();
    };
    window.addEventListener('db_changed', handler);
    return () => window.removeEventListener('db_changed', handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [module]);
}

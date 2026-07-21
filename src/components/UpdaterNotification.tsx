import React, { useEffect, useState } from 'react';
import { RefreshCw, DownloadCloud } from 'lucide-react';
import { getIpc } from '../utils/ipc';

type UpdaterState =
  | { phase: 'idle' }
  | { phase: 'available' }
  | { phase: 'progress'; percent: number }
  | { phase: 'downloaded' };

export const UpdaterNotification: React.FC = () => {
  const [state, setState] = useState<UpdaterState>({ phase: 'idle' });

  useEffect(() => {
    const ipc = getIpc();
    if (!ipc) return;
    const unsubs = [
      ipc.onUpdaterEvent('updater:available', () => setState({ phase: 'available' })),
      ipc.onUpdaterEvent('updater:progress', (payload: any) => setState({ phase: 'progress', percent: payload?.percent ?? 0 })),
      ipc.onUpdaterEvent('updater:downloaded', () => setState({ phase: 'downloaded' })),
    ];
    return () => unsubs.forEach((unsub) => unsub());
  }, []);

  if (state.phase === 'idle') return null;

  return (
    <div style={{
      position: 'fixed', top: 0, left: 0, right: 0, zIndex: 999998,
      background: '#1A2F4B', color: 'white', padding: '12px 20px',
      display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '16px',
      boxShadow: '0 2px 10px rgba(0,0,0,0.25)',
    }}>
      {state.phase === 'available' && (
        <span style={{ fontSize: '0.9rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 10 }}>
          <DownloadCloud size={18} /> Atualização encontrada. Iniciando download...
        </span>
      )}

      {state.phase === 'progress' && (
        <span style={{ fontSize: '0.9rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 10 }}>
          <DownloadCloud size={18} /> Baixando atualização... {Math.round(state.percent)}%
        </span>
      )}

      {state.phase === 'downloaded' && (
        <>
          <span style={{ fontSize: '0.9rem', fontWeight: 600 }}>
            Uma nova atualização do ATRIUM foi baixada. Reinicie o sistema para aplicar.
          </span>
          <button
            onClick={() => getIpc()?.invoke('restart-app')}
            style={{
              display: 'flex', alignItems: 'center', gap: '6px', background: '#EAB308',
              color: '#1A2F4B', border: 'none', borderRadius: '8px', padding: '8px 16px',
              fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer',
            }}
          >
            <RefreshCw size={16} /> Reiniciar Agora
          </button>
        </>
      )}
    </div>
  );
};

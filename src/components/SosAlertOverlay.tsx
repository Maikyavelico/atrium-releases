// Recepção do Botão S.O.S — exclusivo para o perfil Monitor. Ouve o evento
// 'sos-alert' (rebroadcast via WS pelo useRealtimeSync a partir de qualquer
// máquina da LAN que disparou o alerta) e exibe overlay vermelho pulsante + sirene
// até ser reconhecido pela Monitoria.
import React, { useEffect, useRef, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { startSiren } from '../utils/siren';

interface SosPayload {
  professional_name: string;
  sector: string;
  room: string | null;
  created_at: string;
}

export const SosAlertOverlay: React.FC<{ user: any }> = ({ user }) => {
  const [alert, setAlert] = useState<SosPayload | null>(null);
  const stopSirenRef = useRef<(() => void) | null>(null);
  const isMonitor = user?.role === 'Monitor';

  useEffect(() => {
    if (!isMonitor) return;
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent).detail as SosPayload;
      setAlert(detail);
    };
    window.addEventListener('sos-alert', handler);
    return () => window.removeEventListener('sos-alert', handler);
  }, [isMonitor]);

  useEffect(() => {
    if (alert) {
      stopSirenRef.current = startSiren();
    }
    return () => {
      if (stopSirenRef.current) { stopSirenRef.current(); stopSirenRef.current = null; }
    };
  }, [alert]);

  // Cleanup de segurança: garante que a sirene pare mesmo se o componente for
  // desmontado abruptamente (ex.: logout, troca de rota) enquanto tocava.
  useEffect(() => {
    return () => {
      if (stopSirenRef.current) { stopSirenRef.current(); stopSirenRef.current = null; }
    };
  }, []);

  if (!isMonitor || !alert) return null;

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 999999,
        background: 'rgba(153, 27, 27, 0.92)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        animation: 'sos-pulse 1s infinite',
      }}
    >
      <style>{`
        @keyframes sos-pulse {
          0%, 100% { background: rgba(153, 27, 27, 0.92); }
          50% { background: rgba(220, 38, 38, 0.96); }
        }
      `}</style>
      <div style={{
        background: 'white', borderRadius: '16px', padding: '40px 50px',
        maxWidth: '520px', width: '90%', textAlign: 'center',
        boxShadow: '0 25px 60px rgba(0,0,0,0.5)', border: '6px solid #7F1D1D',
      }}>
        <ShieldAlert size={64} color="#DC2626" style={{ marginBottom: '10px' }} />
        <h1 style={{ margin: '0 0 20px 0', color: '#7F1D1D', fontSize: '1.7rem', fontWeight: 800, letterSpacing: '0.5px' }}>
          S.O.S ACIONADO
        </h1>

        <div style={{ background: '#FEF2F2', border: '1px solid #FCA5A5', borderRadius: '10px', padding: '18px', marginBottom: '20px', textAlign: 'left' }}>
          <p style={{ margin: '0 0 8px 0', fontSize: '0.85rem', color: '#991B1B', textTransform: 'uppercase', fontWeight: 700 }}>Profissional</p>
          <p style={{ margin: '0 0 16px 0', fontSize: '1.15rem', color: '#1E293B', fontWeight: 700 }}>
            {alert.professional_name}
          </p>
          <p style={{ margin: '0 0 8px 0', fontSize: '0.85rem', color: '#991B1B', textTransform: 'uppercase', fontWeight: 700 }}>Setor</p>
          <p style={{ margin: alert.room ? '0 0 16px 0' : 0, fontSize: '1.1rem', color: '#1E293B', fontWeight: 700 }}>
            {alert.sector}
          </p>
          {alert.room && (
            <>
              <p style={{ margin: '0 0 8px 0', fontSize: '0.85rem', color: '#991B1B', textTransform: 'uppercase', fontWeight: 700 }}>Sala</p>
              <p style={{ margin: 0, fontSize: '1.1rem', color: '#1E293B', fontWeight: 700 }}>{alert.room}</p>
            </>
          )}
        </div>

        <button
          onClick={() => {
            // Encerra o áudio explicitamente aqui em vez de confiar apenas no
            // cleanup do useEffect — evita o loop "fantasma" que sobrevivia ao
            // clique quando o setState e o efeito corriam fora de ordem.
            if (stopSirenRef.current) { stopSirenRef.current(); stopSirenRef.current = null; }
            setAlert(null);
          }}
          style={{
            width: '100%', padding: '16px', fontSize: '1.05rem', fontWeight: 800,
            background: '#7F1D1D', color: 'white', border: 'none', borderRadius: '10px',
            cursor: 'pointer', letterSpacing: '0.3px',
          }}
        >
          RECONHECER / SILENCIAR
        </button>
      </div>
    </div>
  );
};

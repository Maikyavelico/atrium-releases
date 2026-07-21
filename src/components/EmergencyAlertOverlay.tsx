import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ShieldAlert } from 'lucide-react';
import { startSiren } from '../utils/siren';

interface EmergenciaPayload {
  patient_name: string;
  patient_code: string | null;
  origem: string;
  created_at: string;
}

export const EmergencyAlertOverlay: React.FC = () => {
  const [alert, setAlert] = useState<EmergenciaPayload | null>(null);
  const stopSirenRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent).detail as EmergenciaPayload;
      setAlert(detail);
    };
    window.addEventListener('alerta-emergencia-social', handler);
    return () => window.removeEventListener('alerta-emergencia-social', handler);
  }, []);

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

  if (!alert) return null;

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 999999,
        background: 'rgba(153, 27, 27, 0.92)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        animation: 'emergencia-pulse 1s infinite',
      }}
    >
      <style>{`
        @keyframes emergencia-pulse {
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
          ALERTA DE MAU COMPORTAMENTO
        </h1>

        <div style={{ background: '#FEF2F2', border: '1px solid #FCA5A5', borderRadius: '10px', padding: '18px', marginBottom: '20px', textAlign: 'left' }}>
          <p style={{ margin: '0 0 8px 0', fontSize: '0.85rem', color: '#991B1B', textTransform: 'uppercase', fontWeight: 700 }}>Paciente</p>
          <p style={{ margin: '0 0 16px 0', fontSize: '1.15rem', color: '#1E293B', fontWeight: 700 }}>
            {alert.patient_name} {alert.patient_code ? `(Prontuário ${alert.patient_code})` : ''}
          </p>
          <p style={{ margin: '0 0 8px 0', fontSize: '0.85rem', color: '#991B1B', textTransform: 'uppercase', fontWeight: 700 }}>Origem</p>
          <p style={{ margin: 0, fontSize: '1rem', color: '#1E293B', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <AlertTriangle size={18} color="#DC2626" /> {alert.origem}
          </p>
        </div>

        <button
          onClick={() => {
            if (stopSirenRef.current) { stopSirenRef.current(); stopSirenRef.current = null; }
            setAlert(null);
          }}
          style={{
            width: '100%', padding: '16px', fontSize: '1.05rem', fontWeight: 800,
            background: '#7F1D1D', color: 'white', border: 'none', borderRadius: '10px',
            cursor: 'pointer', letterSpacing: '0.3px',
          }}
        >
          CIENTE / INTERVENÇÃO INICIADA
        </button>
      </div>
    </div>
  );
};

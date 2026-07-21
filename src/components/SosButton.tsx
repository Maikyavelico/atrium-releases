// Botão S.O.S — disparo exclusivo dos setores de atendimento isolado (Médico,
// Enfermagem, Nutrição, Psicologia), para risco de surto. Emite 'emit-sos-alert'
// via IPC; main.cjs faz broadcast WS para todas as sessões, e SosAlertOverlay
// filtra e exibe apenas para o perfil Monitor.
import { useState } from 'react';
import { AlertOctagon } from 'lucide-react';
import { getIpc } from '../utils/ipc';

const SOS_SECTORS = ['Médico', 'Enfermeiro', 'Técnico de Enfermagem', 'Psicólogo', 'Nutricionista'];

export function SosButton({ user }: { user: any }) {
  const [confirming, setConfirming] = useState(false);
  const [room, setRoom] = useState('');
  const [sent, setSent] = useState(false);

  if (!user || !SOS_SECTORS.includes(user.role)) return null;

  const handleTrigger = async () => {
    const ipc = getIpc();
    if (!ipc) return;
    await ipc.invoke('emit-sos-alert', {
      professional_name: user.name,
      sector: user.role,
      room: room.trim() || null,
    });
    setConfirming(false);
    setRoom('');
    setSent(true);
    setTimeout(() => setSent(false), 4000);
  };

  return (
    <>
      <button
        onClick={() => setConfirming(true)}
        title="Disparar S.O.S para Monitoria"
        style={{
          marginLeft: 16, background: sent ? '#16A34A' : '#DC2626', color: 'white', border: 'none',
          borderRadius: 8, padding: '8px 16px', display: 'flex', alignItems: 'center', gap: 8,
          cursor: 'pointer', fontSize: '0.85rem', fontWeight: 800, letterSpacing: '0.3px',
          boxShadow: sent ? 'none' : '0 0 0 3px rgba(220,38,38,0.2)',
        }}
      >
        <AlertOctagon size={18} />
        {sent ? 'S.O.S ENVIADO' : 'S.O.S'}
      </button>

      {confirming && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 999998, background: 'rgba(0,0,0,0.5)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <div style={{
            background: 'white', borderRadius: '14px', padding: '30px', maxWidth: '420px', width: '90%',
            boxShadow: '0 25px 60px rgba(0,0,0,0.5)', border: '4px solid #DC2626',
          }}>
            <h2 style={{ margin: '0 0 8px 0', color: '#7F1D1D', fontSize: '1.3rem', fontWeight: 800 }}>
              Confirmar disparo de S.O.S
            </h2>
            <p style={{ margin: '0 0 16px 0', color: '#475569', fontSize: '0.9rem' }}>
              Alerta imediato para a Monitoria: <strong>{user.name}</strong> — <strong>{user.role}</strong>.
            </p>
            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: 6 }}>
              Sala / Local (opcional)
            </label>
            <input
              value={room}
              onChange={(e) => setRoom(e.target.value)}
              placeholder="Ex: Ala B, Sala 3"
              style={{
                width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 8,
                border: '1px solid #CBD5E1', marginBottom: 20, fontSize: '0.9rem',
              }}
            />
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                onClick={() => { setConfirming(false); setRoom(''); }}
                style={{
                  flex: 1, padding: '12px', borderRadius: 8, border: '1px solid #CBD5E1',
                  background: 'white', color: '#334155', fontWeight: 700, cursor: 'pointer',
                }}
              >
                Cancelar
              </button>
              <button
                onClick={handleTrigger}
                style={{
                  flex: 1, padding: '12px', borderRadius: 8, border: 'none',
                  background: '#DC2626', color: 'white', fontWeight: 800, cursor: 'pointer',
                }}
              >
                DISPARAR S.O.S
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

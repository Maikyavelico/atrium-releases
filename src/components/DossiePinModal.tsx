import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { getIpc } from '../utils/ipc';

interface Props {
  onConfirmed: () => void;
  onCancel: () => void;
}

// Assinatura eletrônica: exige o PIN de 4 dígitos do colaborador logado antes
// de liberar a geração do Dossiê Regulatório. Se o colaborador ainda não tem
// PIN definido, oferece o cadastro na hora (auth-set-pin-auditoria).
const DossiePinModal: React.FC<Props> = ({ onConfirmed, onCancel }) => {
  const [pin, setPin] = useState('');
  const [needsSetup, setNeedsSetup] = useState<boolean | null>(null);
  const [pinConfirm, setPinConfirm] = useState('');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);

  const handleVerify = async () => {
    if (pin.length !== 4) { setError('Digite os 4 dígitos do PIN.'); return; }
    setChecking(true); setError('');
    try {
      const ipc = getIpc();
      const res = await ipc!.invoke('auth-verify-pin', pin);
      if (res?.needsSetup) { setNeedsSetup(true); return; }
      if (res?.success) onConfirmed();
      else { setError('PIN incorreto.'); setPin(''); }
    } catch (e: any) {
      setError(e?.message || 'Erro ao validar PIN.');
    } finally {
      setChecking(false);
    }
  };

  const handleSetup = async () => {
    if (pin.length !== 4) { setError('O PIN deve ter 4 dígitos.'); return; }
    if (pin !== pinConfirm) { setError('Os PINs não conferem.'); return; }
    setChecking(true); setError('');
    try {
      const ipc = getIpc();
      await ipc!.invoke('auth-set-pin-auditoria', pin);
      onConfirmed();
    } catch (e: any) {
      setError(e?.message || 'Erro ao definir PIN.');
    } finally {
      setChecking(false);
    }
  };

  const digitsOnly = (v: string) => v.replace(/\D/g, '').slice(0, 4);

  return (
    <div className="fade-in-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2000 }}>
      <div className="scale-in-modal" style={{ background: 'white', padding: 30, borderRadius: 12, width: 380, textAlign: 'center' }}>
        <ShieldCheck size={40} color="#8B5CF6" style={{ marginBottom: 10 }} />
        {needsSetup ? (
          <>
            <h2 style={{ marginTop: 0 }}>Defina seu PIN de Auditoria</h2>
            <p style={{ color: '#64748B', fontSize: '0.9rem' }}>Este PIN de 4 dígitos será sua assinatura eletrônica ao gerar Dossiês Regulatórios.</p>
            <input
              type="password" inputMode="numeric" maxLength={4} autoFocus
              value={pin} onChange={e => setPin(digitsOnly(e.target.value))}
              placeholder="Novo PIN" style={{ textAlign: 'center', fontSize: '1.5rem', letterSpacing: 8, width: '100%', padding: 10, marginBottom: 10 }}
              className="form-input"
            />
            <input
              type="password" inputMode="numeric" maxLength={4}
              value={pinConfirm} onChange={e => setPinConfirm(digitsOnly(e.target.value))}
              placeholder="Confirme o PIN" style={{ textAlign: 'center', fontSize: '1.5rem', letterSpacing: 8, width: '100%', padding: 10, marginBottom: 10 }}
              className="form-input" onKeyDown={e => e.key === 'Enter' && handleSetup()}
            />
          </>
        ) : (
          <>
            <h2 style={{ marginTop: 0 }}>Assinatura Eletrônica</h2>
            <p style={{ color: '#64748B', fontSize: '0.9rem' }}>Digite seu PIN de 4 dígitos para gerar o Dossiê Regulatório.</p>
            <input
              type="password" inputMode="numeric" maxLength={4} autoFocus
              value={pin} onChange={e => setPin(digitsOnly(e.target.value))}
              placeholder="PIN" style={{ textAlign: 'center', fontSize: '1.5rem', letterSpacing: 8, width: '100%', padding: 10, marginBottom: 10 }}
              className="form-input" onKeyDown={e => e.key === 'Enter' && handleVerify()}
            />
          </>
        )}

        {error && <div style={{ color: '#EF4444', fontSize: '0.85rem', marginBottom: 10 }}>{error}</div>}

        <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginTop: 10 }}>
          <button className="btn btn-outline" onClick={onCancel}>Cancelar</button>
          <button className="btn btn-primary" disabled={checking} onClick={needsSetup ? handleSetup : handleVerify} style={{ background: '#8B5CF6', color: 'white' }}>
            {checking ? 'Verificando...' : needsSetup ? 'Definir e Continuar' : 'Confirmar'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default DossiePinModal;

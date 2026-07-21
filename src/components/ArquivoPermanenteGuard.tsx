import React, { useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import { getIpc } from '../utils/ipc';
import { useToast } from './ToastContext';
import { isArchiveUnlocked, setArchiveUnlocked } from '../utils/archivePermanenteLock';

export const ArquivoPermanenteGuard = ({ children }: { children: React.ReactNode }) => {
  const { addToast } = useToast();
  const [unlocked, setUnlocked] = useState(isArchiveUnlocked());
  const [pin, setPin] = useState('');
  const [checking, setChecking] = useState(false);

  const handleUnlock = async () => {
    if (pin.length !== 4) { addToast('Digite os 4 dígitos do PIN.', 'error'); return; }
    setChecking(true);
    try {
      const res = await getIpc()!.invoke('validate-arquivo-pin', pin);
      if (res?.success) {
        setArchiveUnlocked(true);
        setUnlocked(true);
      } else {
        addToast('PIN incorreto.', 'error');
        setPin('');
      }
    } catch (err: any) {
      addToast(err?.message || 'Erro ao validar PIN.', 'error');
    } finally {
      setChecking(false);
    }
  };

  if (unlocked) return <>{children}</>;

  return (
    <div style={{ minHeight: 'calc(100vh - 40px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '30px' }}>
      <div style={{ background: 'white', borderRadius: '12px', padding: '40px', width: '380px', textAlign: 'center', boxShadow: '0 4px 6px rgba(0,0,0,0.05)', border: '1px solid #E2E8F0' }}>
        <Lock size={40} color="#0D6EFD" style={{ marginBottom: '15px' }} />
        <h3 style={{ margin: '0 0 8px 0', color: '#1E293B' }}>Acesso Restrito</h3>
        <p style={{ margin: '0 0 25px 0', color: '#64748B', fontSize: '0.9rem' }}>
          Este é o Arquivo Permanente. Digite seu PIN de 4 dígitos para continuar.
        </p>
        <input
          type="password"
          inputMode="numeric"
          maxLength={4}
          value={pin}
          onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
          onKeyDown={e => { if (e.key === 'Enter') handleUnlock(); }}
          className="form-input"
          placeholder="••••"
          style={{ textAlign: 'center', fontSize: '1.8rem', letterSpacing: '12px', marginBottom: '20px', width: '100%', boxSizing: 'border-box' }}
          autoFocus
        />
        <button className="btn btn-primary" onClick={handleUnlock} disabled={checking} style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
          <ShieldCheck size={18} /> {checking ? 'Verificando…' : 'Desbloquear'}
        </button>
      </div>
    </div>
  );
};

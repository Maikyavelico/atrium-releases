import React, { useState, useEffect } from 'react';
import { ChevronLeft, AlertCircle, Plus, CheckCircle, Clock, Send, ShieldAlert, Check } from 'lucide-react';
import { useToast } from '../../components/ToastContext';
import { getIpc } from '../../utils/ipc';

export const AlertasEnfermagem = ({ onBack }: { onBack: () => void }) => {
  const { addToast } = useToast();
  const [alerts, setAlerts] = useState<any[]>([]);
  const [currentSectorMock, setCurrentSectorMock] = useState('diretoria'); // Mock para testes
  
  // Form state
  const [message, setMessage] = useState('');
  const [targetSector, setTargetSector] = useState('Geral');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [currentUser, setCurrentUser] = useState<any>(null);

  const sectors = ['Geral', 'Médico', 'Enfermagem', 'Monitoria', 'Farmácia', 'Psicologia', 'Serviço Social', 'Nutrição'];

  useEffect(() => {
    fetchAlerts();
    const ipc = getIpc();
    if (ipc) ipc.getSession().then((s: any) => setCurrentUser(s)).catch(() => {});
  }, []);

  const fetchAlerts = async () => {
    const ipc = getIpc();
    if (ipc) {
      try {
        const data = await ipc.invoke('get-nursing-alerts');
        setAlerts(data);
      } catch (err) {
        console.error(err);
      }
    }
  };

  const handleAddAlert = async () => {
    if (!message.trim()) {
      addToast('Digite uma mensagem para o alerta.', 'error');
      return;
    }
    
    setIsSubmitting(true);
    const ipc = getIpc();
    if (ipc) {
      try {
        await ipc.invoke('add-nursing-alert', {
          message,
          target_sector: targetSector,
          author: currentUser?.name || 'Enfermagem'
        });
        setMessage('');
        addToast('Alerta emitido com sucesso!', 'success');
        fetchAlerts();
      } catch (err) {
        console.error(err);
        addToast('Erro ao emitir alerta.', 'error');
      }
    }
    setIsSubmitting(false);
  };

  const handleResolve = async (id: number) => {
    const ipc = getIpc();
    if (ipc) {
      try {
        await ipc.invoke('resolve-nursing-alert', {
          id,
          resolver_name: 'Usuário de ' + currentSectorMock
        });
        addToast('Alerta marcado como lido/resolvido!', 'success');
        fetchAlerts();
      } catch (err) {
        console.error(err);
        addToast('Erro ao resolver alerta.', 'error');
      }
    }
  };

  // Filtra alertas: se resolvido, tem que ter sido resolvido há menos de 48h
  const visibleAlerts = alerts.filter(al => {
    if (al.status === 'active') return true;
    if (al.resolved_at) {
      const resolvedDate = new Date(al.resolved_at).getTime();
      const now = new Date().getTime();
      const diffHours = (now - resolvedDate) / (1000 * 60 * 60);
      return diffHours <= 48;
    }
    return false; // Fallback
  });

  return (
    <div style={{ padding: '30px', minHeight: 'calc(100vh - 40px)', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', position: 'relative', justifyContent: 'center', alignItems: 'center', marginBottom: '30px' }}>
        <button className="btn btn-outline" onClick={onBack} style={{ position: 'absolute', left: 0, padding: '8px 16px', display: 'flex', alignItems: 'center', gap: '5px' }}>
          <ChevronLeft size={18} /> Voltar
        </button>
        <div style={{ textAlign: 'center' }}>
          <h2 className="page-title" style={{ margin: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}>
            <AlertCircle size={24} color="var(--brand-primary)" /> Central de Alertas
          </h2>
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>Comunicação intersetorial e avisos importantes.</p>
        </div>
        
        {/* Mock Role Selector for testing */}
        <div style={{ position: 'absolute', right: 0, display: 'flex', alignItems: 'center', gap: '10px', background: '#F8FAFC', padding: '10px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
          <span style={{ fontSize: '0.85rem', color: '#64748B', fontWeight: 'bold' }}>Testar como Setor:</span>
          <select 
            className="form-input" 
            style={{ padding: '4px 8px', fontSize: '0.9rem', minWidth: '120px' }}
            value={currentSectorMock}
            onChange={(e) => setCurrentSectorMock(e.target.value)}
          >
            <option value="diretoria">Diretoria (Tudo)</option>
            {sectors.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      </div>

      <div style={{ display: 'flex', gap: '30px', flex: 1, alignItems: 'stretch' }}>
        
        {/* Left Side: Emit New Alert */}
        <div style={{ width: '400px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div style={{ background: 'white', padding: '35px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)', flex: 1 }}>
            <h3 style={{ margin: '0 0 20px 0', fontSize: '1.2rem', color: '#1E293B', display: 'flex', alignItems: 'center', gap: '10px' }}>
              <Plus size={20} color="var(--brand-primary)" /> Emitir Novo Alerta
            </h3>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div>
                <label className="form-label">Setor de Destino</label>
                <select 
                  className="form-input" 
                  value={targetSector} 
                  onChange={e => setTargetSector(e.target.value)}
                >
                  {sectors.map(s => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
                <p style={{ fontSize: '0.8rem', color: '#94A3B8', marginTop: '5px' }}>Apenas profissionais deste setor (ou Diretoria) poderão marcar o alerta como lido.</p>
              </div>

              <div>
                <label className="form-label">Mensagem do Alerta</label>
                <textarea 
                  className="form-input" 
                  rows={5} 
                  placeholder="Escreva os detalhes da ocorrência ou aviso..."
                  value={message}
                  onChange={e => setMessage(e.target.value)}
                />
              </div>

              <button 
                className="btn btn-primary" 
                onClick={handleAddAlert}
                disabled={isSubmitting || !message.trim()}
                style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px', padding: '12px' }}
              >
                <Send size={18} /> {isSubmitting ? 'Enviando...' : 'Emitir Alerta Geral'}
              </button>
            </div>
          </div>
        </div>

        {/* Right Side: Alert Feed */}
        <div style={{ flex: 1, background: 'white', padding: '35px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)', display: 'flex', flexDirection: 'column' }}>
          <h3 style={{ margin: '0 0 20px 0', fontSize: '1.2rem', color: '#1E293B', display: 'flex', alignItems: 'center', gap: '10px' }}>
            <ShieldAlert size={20} color="var(--brand-primary)" /> Alertas Ativos e Recentes
          </h3>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '15px', overflowY: 'auto', flex: 1, paddingRight: '10px' }}>
            {visibleAlerts.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px', color: '#94A3B8', fontStyle: 'italic', background: '#F8FAFC', borderRadius: '8px' }}>
                Nenhum alerta pendente no momento.
              </div>
            ) : (
              visibleAlerts.map(al => {
                const isActive = al.status === 'active';
                const canResolve = currentSectorMock === 'diretoria' || currentSectorMock === al.target_sector;
                
                return (
                  <div 
                    key={al.id} 
                    style={{ 
                      padding: '30px', 
                      borderRadius: '8px', 
                      border: `1px solid ${isActive ? '#FCA5A5' : '#E2E8F0'}`, 
                      background: isActive ? '#FEF2F2' : '#F8FAFC',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '15px',
                      opacity: isActive ? 1 : 0.7
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                          <span style={{ 
                            background: isActive ? '#EF4444' : '#64748B', 
                            color: 'white', 
                            padding: '4px 10px', 
                            borderRadius: '12px', 
                            fontSize: '0.75rem', 
                            fontWeight: 'bold' 
                          }}>
                            Para: {al.target_sector}
                          </span>
                          <span style={{ color: '#64748B', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <Clock size={14} /> {new Date(al.created_at).toLocaleString('pt-BR')}
                          </span>
                        </div>
                        <h4 style={{ margin: 0, color: '#1E293B', fontSize: '1.1rem', fontWeight: 500 }}>
                          {al.message}
                        </h4>
                        <div style={{ fontSize: '0.85rem', color: '#64748B', marginTop: '5px' }}>
                          Emitido por: <strong>{al.author}</strong>
                        </div>
                      </div>

                      {isActive ? (
                        <button 
                          className="btn"
                          onClick={() => handleResolve(al.id)}
                          disabled={!canResolve}
                          style={{ 
                            background: canResolve ? '#10B981' : '#E2E8F0',
                            color: canResolve ? 'white' : '#94A3B8',
                            border: 'none',
                            padding: '8px 16px',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            cursor: canResolve ? 'pointer' : 'not-allowed'
                          }}
                          title={!canResolve ? `Apenas ${al.target_sector} pode resolver` : 'Marcar como Resolvido'}
                        >
                          <Check size={18} /> Lido / Resolvido
                        </button>
                      ) : (
                        <div style={{ 
                          color: '#10B981', 
                          fontWeight: 'bold', 
                          display: 'flex', 
                          alignItems: 'center', 
                          gap: '6px',
                          background: '#D1FAE5',
                          padding: '8px 16px',
                          borderRadius: '8px',
                          fontSize: '0.9rem'
                        }}>
                          <CheckCircle size={18} /> Resolvido por {al.resolved_by}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

      </div>
    </div>
  );
};

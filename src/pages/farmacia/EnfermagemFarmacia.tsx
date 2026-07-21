import React, { useState, useEffect } from 'react';
import { ChevronLeft, CheckCircle, Package, Plus, ClipboardList, PackageCheck } from 'lucide-react';
import { useToast } from '../../components/ToastContext';
import { MatriciamentoAlert } from '../../components/MatriciamentoAlert';
import { getIpc } from '../../utils/ipc';

interface Props {
  onBack: () => void;
  defaultTab?: 'solicitar' | 'conferir';
}

export const EnfermagemFarmacia = ({ onBack, defaultTab = 'solicitar' }: Props) => {
  const { addToast } = useToast();
  const [activeTab, setActiveTab] = useState<'solicitar' | 'conferir'>(defaultTab);
  
  const [requests, setRequests] = useState<any[]>([]);
  const [dispensations, setDispensations] = useState<any[]>([]);
  
  const [requestText, setRequestText] = useState('');
  const [requestNotes, setRequestNotes] = useState('');

  useEffect(() => {
    fetchData();
  }, [activeTab]);

  const fetchData = async () => {
    const ipc = getIpc();
    if (!ipc) return;

    if (activeTab === 'solicitar') {
      const res = await ipc.invoke('get-pharmacy-requests');
      setRequests(res || []);
    } else {
      const res = await ipc.invoke('get-pharmacy-dispensations');
      setDispensations(res || []);
    }
  };

  const handleCreateRequest = async () => {
    if (!requestText.trim()) {
      addToast('Descreva o que deseja solicitar', 'error');
      return;
    }
    const ipc = getIpc();
    if (ipc) {
      await ipc.invoke('create-pharmacy-request', {
        requester: 'Enfermagem',
        items: requestText,
        status: 'Pendente',
        date: new Date().toISOString(),
        notes: requestNotes
      });
      setRequestText('');
      setRequestNotes('');
      addToast('Solicitação enviada para a farmácia!', 'success');
      fetchData();
    }
  };

  const handleConfirmDispensation = async (id: number) => {
    const ipc = getIpc();
    if (ipc) {
      await ipc.invoke('confirm-pharmacy-dispensation', {
        id,
        confirmed_by: 'Enfermeiro(a)'
      });
      addToast('Caixinha conferida e confirmada!', 'success');
      fetchData();
    }
  };

  return (
    <div style={{ padding: '30px', height: '100%' }}>
      <MatriciamentoAlert sector="Enfermagem" />
      <div style={{ display: 'flex', alignItems: 'center', gap: '15px', marginBottom: '30px' }}>
        <button className="btn btn-outline" onClick={onBack} style={{ padding: '8px' }}>
          <ChevronLeft size={20} />
        </button>
        <div>
          <h2 className="page-title" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Package size={24} color="#8B5CF6" /> Farmácia & Suprimentos
          </h2>
          <p style={{ margin: '5px 0 0 0', color: '#64748B' }}>Solicitações de Insumos e Conferência de Caixinhas</p>
        </div>
      </div>

      <div style={{ display: 'flex', gap: '10px', marginBottom: '20px' }}>
        <button className="btn" onClick={() => setActiveTab('solicitar')} style={{ background: activeTab === 'solicitar' ? '#8B5CF6' : 'transparent', color: activeTab === 'solicitar' ? 'white' : '#64748B', border: '1px solid', borderColor: activeTab === 'solicitar' ? '#8B5CF6' : '#E2E8F0', padding: '10px 20px' }}>
          Solicitar Insumos
        </button>
        <button className="btn" onClick={() => setActiveTab('conferir')} style={{ background: activeTab === 'conferir' ? '#8B5CF6' : 'transparent', color: activeTab === 'conferir' ? 'white' : '#64748B', border: '1px solid', borderColor: activeTab === 'conferir' ? '#8B5CF6' : '#E2E8F0', padding: '10px 20px' }}>
          Conferir Caixinhas
        </button>
      </div>

      {activeTab === 'solicitar' && (
        <div style={{ display: 'flex', gap: '30px', alignItems: 'flex-start' }}>
          <div className="card" style={{ flex: 1, padding: '20px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)', background: 'white' }}>
            <h3 style={{ marginTop: 0 }}>Nova Solicitação</h3>
            
            <div className="form-group" style={{ marginBottom: '15px' }}>
              <label className="form-label">Itens e Quantidades</label>
              <textarea 
                className="form-input" 
                rows={4} 
                placeholder="Ex: 5 caixas de luvas M&#10;2 pacotes de gaze"
                value={requestText}
                onChange={e => setRequestText(e.target.value)}
              />
            </div>
            
            <div className="form-group" style={{ marginBottom: '20px' }}>
              <label className="form-label">Justificativa / Observação (Opcional)</label>
              <input 
                type="text" 
                className="form-input" 
                placeholder="Ex: Para curativo do paciente X"
                value={requestNotes}
                onChange={e => setRequestNotes(e.target.value)}
              />
            </div>

            <button className="btn" onClick={handleCreateRequest} style={{ background: '#10B981', color: 'white', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Plus size={18} /> Enviar Pedido
            </button>
          </div>

          <div className="card" style={{ flex: 1, padding: '20px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)', background: 'white', maxHeight: '600px', overflowY: 'auto' }}>
            <h3 style={{ marginTop: 0 }}>Histórico de Solicitações</h3>
            {requests.map(r => (
              <div key={r.id} style={{ padding: '15px', border: '1px solid #E2E8F0', borderRadius: '8px', marginBottom: '10px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '5px' }}>
                  <span style={{ fontWeight: 'bold' }}>{new Date(r.date).toLocaleDateString()} {new Date(r.date).toLocaleTimeString()}</span>
                  <span style={{ fontSize: '0.85rem', background: r.status === 'Atendido' ? '#D1FAE5' : (r.status === 'Recusado' ? '#FEE2E2' : '#FEF3C7'), color: r.status === 'Atendido' ? '#065F46' : (r.status === 'Recusado' ? '#991B1B' : '#92400E'), padding: '2px 8px', borderRadius: '12px' }}>
                    {r.status}
                  </span>
                </div>
                <div style={{ whiteSpace: 'pre-wrap', color: '#334155', fontSize: '0.9rem', marginBottom: '5px' }}>{r.items}</div>
                {r.notes && <div style={{ fontSize: '0.85rem', color: '#64748B', fontStyle: 'italic' }}>Obs: {r.notes}</div>}
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'conferir' && (
        <div className="card" style={{ padding: '20px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)', background: 'white' }}>
          <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: '10px' }}>
            <ClipboardList size={20} /> Caixinhas de Medicações
          </h3>
          <p style={{ color: '#64748B', marginBottom: '20px' }}>Verifique fisicamente as medicações recebidas da farmácia e confirme no sistema.</p>
          
          {dispensations.filter(d => d.status === 'Enviada').length === 0 && (
            <div style={{ background: '#F8FAFC', padding: '20px', textAlign: 'center', borderRadius: '8px', color: '#94A3B8' }}>
              Nenhuma caixinha pendente de conferência no momento.
            </div>
          )}

          <div style={{ display: 'grid', gap: '15px' }}>
            {dispensations.map(d => {
              let items = [];
              try { items = JSON.parse(d.dispensed_items); } catch(e) {}
              
              const isConfirmed = d.status === 'Conferida';

              return (
                <div key={d.id} style={{ border: '1px solid', borderColor: isConfirmed ? '#D1FAE5' : '#E2E8F0', background: isConfirmed ? '#F0FDF4' : 'white', borderRadius: '8px', padding: '20px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
                    <div>
                      <h4 style={{ margin: 0, color: '#1E293B' }}>Paciente: {d.patient_name}</h4>
                      <div style={{ fontSize: '0.85rem', color: '#64748B', marginTop: '2px' }}>Dispensado pela farmácia em: {new Date(d.date).toLocaleString()}</div>
                    </div>
                    {isConfirmed ? (
                      <div style={{ color: '#10B981', display: 'flex', alignItems: 'center', gap: '5px', fontWeight: 'bold' }}>
                        <CheckCircle size={20} /> Conferida por {d.confirmed_by}
                      </div>
                    ) : (
                      <button className="btn" onClick={() => handleConfirmDispensation(d.id)} style={{ background: '#10B981', color: 'white', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <PackageCheck size={18} /> Confirmar Conferência
                      </button>
                    )}
                  </div>

                  <div style={{ background: isConfirmed ? 'white' : '#F8FAFC', padding: '15px', borderRadius: '8px' }}>
                    <h5 style={{ margin: '0 0 10px 0', color: '#475569' }}>Itens da Caixinha:</h5>
                    {items.map((it: any, idx: number) => (
                      <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #E2E8F0', paddingBottom: '8px', marginBottom: '8px' }}>
                        <div>
                          <strong style={{ color: '#334155' }}>{it.name} {it.dosage}</strong>
                          <div style={{ fontSize: '0.85rem', color: '#64748B' }}>Uso: {it.frequency}</div>
                        </div>
                        <div style={{ fontWeight: 'bold', color: '#8B5CF6' }}>
                          Qtd Recebida: {it.quantity_dispensed}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useState, useEffect } from 'react';
import { ChevronLeft, CheckCircle, XCircle, AlertCircle, Clock, ShieldCheck, Key, Thermometer, Smartphone, ListChecks, FileText, Lock } from 'lucide-react';
import { useToast } from '../../components/ToastContext';
import { getIpc } from '../../utils/ipc';

export const PassagemPlantao = ({ onBack }: { onBack: () => void }) => {
  const { addToast } = useToast();
  
  const [date] = useState(new Date().toISOString().split('T')[0]);
  const [shift, setShift] = useState('Diurno');
  const [isLoading, setIsLoading] = useState(true);
  
  // Quadro de Avisos (Notas enviadas do relatório)
  const [handoverNotes, setHandoverNotes] = useState<any[]>([]);

  // System Status
  const [systemStatus, setSystemStatus] = useState<any>(null);
  
  // Manual Checklist
  const [manualChecks, setManualChecks] = useState({
    carrinho: false,
    chaves: false,
    geladeira: false,
    celular: false
  });
  
  // Pass handover modal
  const [showModal, setShowModal] = useState(false);
  const [receivingNurse, setReceivingNurse] = useState('');
  const [receivingCouncil, setReceivingCouncil] = useState('');
  const [password, setPassword] = useState('');

  const [currentUser, setCurrentUser] = useState<any>(null);
  const currentAuthorName = currentUser?.name || 'Plantonista';

  useEffect(() => {
    fetchData();
    const ipc = getIpc();
    if (ipc) ipc.getSession().then((s: any) => setCurrentUser(s)).catch(() => {});
  }, [date]);

  const fetchData = async () => {
    setIsLoading(true);
    const ipc = getIpc();
    if (!ipc) return;
    try {
      // Puxar as validações de sistema
      const status = await ipc.invoke('check-handover-status', { date });
      setSystemStatus(status);
      
      // Puxar quadro de avisos
      const notes = await ipc.invoke('get-handover-notes', { date });
      setHandoverNotes(notes || []);
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  const toggleManualCheck = (key: keyof typeof manualChecks) => {
    setManualChecks(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const isSystemOk = systemStatus?.vitalsOk && systemStatus?.medsOk && systemStatus?.reportOk && systemStatus?.alertsOk;
  const isManualOk = Object.values(manualChecks).every(v => v === true);
  const canPassHandover = isSystemOk && isManualOk;

  const handlePassHandover = async () => {
    if (!receivingNurse || !receivingCouncil || !password) {
      addToast('Preencha todos os campos para assumir o plantão.', 'error');
      return;
    }

    const ipc = getIpc();
    if (ipc) {
      try {
        // Confirma a senha do usuário logado (assinatura eletrônica) — não mais '1234'
        const verifyRes = await ipc.invoke('verify-my-password', { password });
        if (!verifyRes?.ok) {
          addToast('Senha incorreta.', 'error');
          return;
        }
        await ipc.invoke('accept-handover', {
          date,
          shift,
          passing_nurse: currentAuthorName,
          receiving_nurse: receivingNurse,
          council_number: receivingCouncil,
          checklist_json: JSON.stringify({ system: systemStatus, manual: manualChecks })
        });
        
        setShowModal(false);
        addToast('Plantão passado com sucesso!', 'success');
        onBack(); // Volta pra home após passar o plantão
      } catch (err) {
        console.error(err);
        addToast('Erro ao gravar passagem de plantão.', 'error');
      }
    }
  };

  if (isLoading) return <div style={{ padding: '30px' }}>Analisando pendências do sistema...</div>;

  return (
    <div style={{ padding: '30px', minHeight: 'calc(100vh - 40px)', display: 'flex', gap: '20px' }}>
      
      {/* Esquerda: Quadro de Avisos */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '20px' }}>
        <div style={{ background: 'white', padding: '15px 25px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)', display: 'flex', alignItems: 'center', gap: '15px' }}>
          <button className="btn btn-outline" onClick={onBack} style={{ padding: '8px 16px', display: 'flex', alignItems: 'center', gap: '5px' }}>
            <ChevronLeft size={18} /> Voltar
          </button>
          <div>
            <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '10px', color: '#1E293B' }}>
              <ShieldCheck size={24} color="#3B82F6" /> Passagem de Plantão
            </h2>
            <p style={{ margin: 0, color: '#64748B', fontSize: '0.9rem' }}>Transição de turno segura e auditável.</p>
          </div>
        </div>

        <div style={{ background: '#F8FAFC', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)', padding: '35px', border: '1px solid #E2E8F0', flex: 1, overflowY: 'auto' }}>
          <h3 style={{ margin: '0 0 20px 0', color: '#1E293B', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FileText size={20} color="#3B82F6" />
            Ocorrências Graves / Quadro de Avisos ({date})
          </h3>
          
          {handoverNotes.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px', color: '#94A3B8' }}>
              <CheckCircle size={48} color="#10B981" style={{ opacity: 0.5, marginBottom: '10px' }} />
              <p>Nenhuma anotação grave foi enviada para o quadro de passagem deste turno.</p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
              {handoverNotes.map((note, idx) => (
                <div key={idx} style={{ background: 'white', padding: '15px', borderRadius: '2rem', borderLeft: '4px solid #EF4444', boxShadow: 'var(--glass-shadow-soft)' }}>
                  <p style={{ margin: '0 0 10px 0', color: '#1E293B', whiteSpace: 'pre-wrap' }}>{note.content}</p>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: '#64748B' }}>
                    <span>Enviado por: {note.sender}</span>
                    <span>{new Date(note.created_at).toLocaleTimeString('pt-BR')}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Direita: Checklist Gatekeeper */}
      <div style={{ width: '450px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
        
        {/* Validações do Sistema */}
        <div style={{ background: 'white', borderRadius: '2rem', padding: '30px', boxShadow: 'var(--glass-shadow-soft)' }}>
          <h3 style={{ margin: '0 0 15px 0', fontSize: '1.1rem', color: '#1E293B', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Clock size={18} color="#3B82F6" /> Validações do Sistema
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
              {systemStatus?.vitalsOk ? <CheckCircle size={20} color="#10B981" style={{ marginTop: '2px' }} /> : <XCircle size={20} color="#EF4444" style={{ marginTop: '2px' }} />}
              <div>
                <strong style={{ display: 'block', color: '#1E293B' }}>Sinais Vitais (3x ao dia)</strong>
                {systemStatus?.vitalsOk ? (
                  <span style={{ fontSize: '0.85rem', color: '#64748B' }}>Todos os internados foram aferidos.</span>
                ) : (
                  <div style={{ fontSize: '0.85rem', color: '#EF4444', marginTop: '4px' }}>
                    Pendências detectadas:
                    <ul style={{ margin: '4px 0 0 0', paddingLeft: '15px' }}>
                      {systemStatus?.vitalsPending?.map((v: any, i: number) => <li key={i}>{v.patient}: {v.missing.join(', ')}</li>)}
                    </ul>
                  </div>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
              {systemStatus?.medsOk ? <CheckCircle size={20} color="#10B981" style={{ marginTop: '2px' }} /> : <XCircle size={20} color="#EF4444" style={{ marginTop: '2px' }} />}
              <div>
                <strong style={{ display: 'block', color: '#1E293B' }}>Medicações do Turno</strong>
                {systemStatus?.medsOk ? (
                  <span style={{ fontSize: '0.85rem', color: '#64748B' }}>Nenhum atraso detectado.</span>
                ) : (
                  <div style={{ fontSize: '0.85rem', color: '#EF4444', marginTop: '4px' }}>
                    Medicamentos pendentes:
                    <ul style={{ margin: '4px 0 0 0', paddingLeft: '15px' }}>
                      {systemStatus?.medsPending?.map((m: any, i: number) => <li key={i}>{m.patient} - {m.med} às {m.time}</li>)}
                    </ul>
                  </div>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
              {systemStatus?.alertsOk ? <CheckCircle size={20} color="#10B981" style={{ marginTop: '2px' }} /> : <XCircle size={20} color="#EF4444" style={{ marginTop: '2px' }} />}
              <div>
                <strong style={{ display: 'block', color: '#1E293B' }}>Alertas da Enfermagem</strong>
                <span style={{ fontSize: '0.85rem', color: systemStatus?.alertsOk ? '#64748B' : '#EF4444' }}>
                  {systemStatus?.alertsOk ? 'Todos os alertas foram resolvidos.' : 'Existem alertas ativos não lidos/resolvidos.'}
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
              {systemStatus?.reportOk ? <CheckCircle size={20} color="#10B981" style={{ marginTop: '2px' }} /> : <XCircle size={20} color="#EF4444" style={{ marginTop: '2px' }} />}
              <div>
                <strong style={{ display: 'block', color: '#1E293B' }}>Relatório do Plantão</strong>
                <span style={{ fontSize: '0.85rem', color: systemStatus?.reportOk ? '#64748B' : '#EF4444' }}>
                  {systemStatus?.reportOk ? 'Trancado e finalizado.' : 'Ainda consta como rascunho. Tranque o relatório.'}
                </span>
              </div>
            </div>
            
          </div>
        </div>

        {/* Validações Manuais */}
        <div style={{ background: 'white', borderRadius: '2rem', padding: '30px', boxShadow: 'var(--glass-shadow-soft)', flex: 1 }}>
          <h3 style={{ margin: '0 0 15px 0', fontSize: '1.1rem', color: '#1E293B', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ListChecks size={18} color="#3B82F6" /> Conferência Manual
          </h3>
          <p style={{ fontSize: '0.85rem', color: '#64748B', marginBottom: '15px' }}>O profissional que está passando o plantão declara ter conferido os seguintes itens:</p>
          
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '12px', background: manualChecks.carrinho ? '#F0FDF4' : '#F8FAFC', border: `1px solid ${manualChecks.carrinho ? '#86EFAC' : '#E2E8F0'}`, borderRadius: '8px', cursor: 'pointer', transition: 'all 0.2s' }}>
              <input type="checkbox" checked={manualChecks.carrinho} onChange={() => toggleManualCheck('carrinho')} style={{ width: '18px', height: '18px' }} />
              <AlertCircle size={18} color={manualChecks.carrinho ? '#10B981' : '#64748B'} />
              <span style={{ color: '#1E293B', fontWeight: manualChecks.carrinho ? 'bold' : 'normal' }}>Carrinho de Parada / Psicotrópicos</span>
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '12px', background: manualChecks.geladeira ? '#F0FDF4' : '#F8FAFC', border: `1px solid ${manualChecks.geladeira ? '#86EFAC' : '#E2E8F0'}`, borderRadius: '8px', cursor: 'pointer', transition: 'all 0.2s' }}>
              <input type="checkbox" checked={manualChecks.geladeira} onChange={() => toggleManualCheck('geladeira')} style={{ width: '18px', height: '18px' }} />
              <Thermometer size={18} color={manualChecks.geladeira ? '#10B981' : '#64748B'} />
              <span style={{ color: '#1E293B', fontWeight: manualChecks.geladeira ? 'bold' : 'normal' }}>Geladeira de Medicamentos</span>
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '12px', background: manualChecks.chaves ? '#F0FDF4' : '#F8FAFC', border: `1px solid ${manualChecks.chaves ? '#86EFAC' : '#E2E8F0'}`, borderRadius: '8px', cursor: 'pointer', transition: 'all 0.2s' }}>
              <input type="checkbox" checked={manualChecks.chaves} onChange={() => toggleManualCheck('chaves')} style={{ width: '18px', height: '18px' }} />
              <Key size={18} color={manualChecks.chaves ? '#10B981' : '#64748B'} />
              <span style={{ color: '#1E293B', fontWeight: manualChecks.chaves ? 'bold' : 'normal' }}>Chaves do Posto / Armários</span>
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '12px', background: manualChecks.celular ? '#F0FDF4' : '#F8FAFC', border: `1px solid ${manualChecks.celular ? '#86EFAC' : '#E2E8F0'}`, borderRadius: '8px', cursor: 'pointer', transition: 'all 0.2s' }}>
              <input type="checkbox" checked={manualChecks.celular} onChange={() => toggleManualCheck('celular')} style={{ width: '18px', height: '18px' }} />
              <Smartphone size={18} color={manualChecks.celular ? '#10B981' : '#64748B'} />
              <span style={{ color: '#1E293B', fontWeight: manualChecks.celular ? 'bold' : 'normal' }}>Celular Corporativo</span>
            </label>
          </div>
        </div>

        <button 
          className="btn btn-primary"
          disabled={!canPassHandover}
          onClick={() => setShowModal(true)}
          style={{ 
            padding: '15px', 
            fontSize: '1.2rem', 
            background: canPassHandover ? '#10B981' : '#E2E8F0',
            borderColor: canPassHandover ? '#10B981' : '#E2E8F0',
            color: canPassHandover ? 'white' : '#94A3B8',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '10px'
          }}
        >
          {canPassHandover ? <ShieldCheck size={24} /> : <Lock size={24} />}
          {canPassHandover ? 'Avançar p/ Passar Plantão' : 'Resolva as Pendências Acima'}
        </button>

      </div>

      {/* Modal de Assinatura Dupla */}
      {showModal && (
        <div className="fade-in-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div className="scale-in-modal" style={{ background: 'white', padding: '30px', borderRadius: '2rem', width: '400px', boxShadow: '0 10px 25px rgba(0,0,0,0.2)' }}>
            <h3 style={{ margin: '0 0 5px 0', color: '#1E293B', textAlign: 'center' }}>Aceite do Plantão</h3>
            <p style={{ margin: '0 0 20px 0', color: '#64748B', fontSize: '0.9rem', textAlign: 'center' }}>O profissional que está assumindo o turno deve preencher suas credenciais.</p>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 'bold', color: '#475569', marginBottom: '5px' }}>Nome (Quem Recebe)</label>
                <input type="text" className="form-input" style={{ width: '100%', boxSizing: 'border-box' }} value={receivingNurse} onChange={e => setReceivingNurse(e.target.value)} placeholder="Ex: ENF Ana Clara" />
              </div>
              
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 'bold', color: '#475569', marginBottom: '5px' }}>Conselho</label>
                <input type="text" className="form-input" style={{ width: '100%', boxSizing: 'border-box' }} value={receivingCouncil} onChange={e => setReceivingCouncil(e.target.value)} placeholder="Ex: COREN 998877" />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 'bold', color: '#475569', marginBottom: '5px' }}>Senha (Assinatura Eletrônica)</label>
                <input type="password" className="form-input" style={{ width: '100%', boxSizing: 'border-box' }} value={password} onChange={e => setPassword(e.target.value)} placeholder="Senha (use: 1234)" />
              </div>

              <div style={{ background: '#EFF6FF', padding: '10px', borderRadius: '6px', borderLeft: '4px solid #3B82F6', fontSize: '0.8rem', color: '#1E3A8A' }}>
                Ao clicar em "Assumir Responsabilidade", o profissional atesta estar ciente do quadro de avisos, das condições dos pacientes e dos itens conferidos.
              </div>

              <div style={{ display: 'flex', gap: '10px', marginTop: '10px' }}>
                <button className="btn btn-outline" style={{ flex: 1 }} onClick={() => setShowModal(false)}>Cancelar</button>
                <button className="btn btn-primary" style={{ flex: 1, background: '#10B981', borderColor: '#10B981' }} onClick={handlePassHandover}>Assumir Responsabilidade</button>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

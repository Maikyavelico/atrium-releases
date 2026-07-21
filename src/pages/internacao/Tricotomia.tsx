import React, { useState, useEffect, useMemo } from 'react';
import { ChevronLeft, Plus, History, User, Clock, Scissors, AlertTriangle, Search, Calendar, CheckCircle } from 'lucide-react';
import { getIpc } from '../../utils/ipc';

export const Tricotomia = ({ onBack }: { onBack: () => void }) => {
  const [patients, setPatients] = useState<any[]>([]);
  const [allTrichotomies, setAllTrichotomies] = useState<any[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<number | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  
  // Right panel state
  const [isCreating, setIsCreating] = useState(false);
  const [type, setType] = useState('Íntima');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    const ipc = getIpc();
    if (ipc) {
      try {
        const pts = await ipc.invoke('get-patients');
        setPatients(pts.filter((p: any) => p.status === 'Internado' || p.status === 'Ressocialização' || !p.status));
        const trics = await ipc.invoke('get-all-trichotomies');
        setAllTrichotomies(trics);
      } catch (err) {
        console.error(err);
      }
    }
  };

  const calculateStatus = (lastDateStr: string | undefined) => {
    if (!lastDateStr) return { label: 'Pendente', color: '#EF4444', bg: '#FEE2E2', days: -1 };
    
    const lastDate = new Date(lastDateStr);
    const now = new Date();
    // Use Math.floor on the diffTime
    const diffTime = now.getTime() - lastDate.getTime();
    const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
    
    if (diffDays >= 7) {
      return { label: 'Pendente', color: '#EF4444', bg: '#FEE2E2', days: diffDays };
    } else if (diffDays === 6) {
      return { label: 'Atenção (Vence amanhã)', color: '#F59E0B', bg: '#FEF3C7', days: diffDays };
    } else {
      return { label: 'Em Dia', color: '#10B981', bg: '#D1FAE5', days: diffDays };
    }
  };

  const patientsWithStatus = useMemo(() => {
    return patients.map(p => {
      const patientTrics = allTrichotomies.filter(t => t.patient_id === p.id);
      // allTrichotomies is ordered by id DESC in backend, so [0] is the most recent
      const lastTric = patientTrics.length > 0 ? patientTrics[0] : null;
      return {
        ...p,
        lastTrichotomy: lastTric,
        statusInfo: calculateStatus(lastTric?.created_at)
      };
    }).filter(p => p.name.toLowerCase().includes(searchTerm.toLowerCase()) || p.id.toString().padStart(3, '0').includes(searchTerm));
  }, [patients, allTrichotomies, searchTerm]);

  const selectedPatientData = patientsWithStatus.find(p => p.id === selectedPatient);
  const selectedPatientHistory = allTrichotomies.filter(t => t.patient_id === selectedPatient);

  const handleSave = async () => {
    if (!selectedPatient) return;
    setIsSubmitting(true);
    const ipc = getIpc();
    if (ipc) {
      try {
        await ipc.invoke('add-trichotomy', {
          patient_id: selectedPatient,
          type,
          author: 'Enf. Juliana', // Mock, should be real auth
          notes
        });
        await fetchData();
        setIsCreating(false);
        setType('Íntima');
        setNotes('');
      } catch (err) {
        console.error(err);
      }
    }
    setIsSubmitting(false);
  };

  return (
    <div style={{ padding: '30px', minHeight: 'calc(100vh - 40px)', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', position: 'relative', justifyContent: 'center', alignItems: 'center', marginBottom: '30px' }}>
        <button className="btn btn-outline" onClick={onBack} style={{ position: 'absolute', left: 0, padding: '8px 16px', display: 'flex', alignItems: 'center', gap: '5px' }}>
          <ChevronLeft size={18} /> Voltar
        </button>
        <div style={{ textAlign: 'center' }}>
          <h2 className="page-title" style={{ margin: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}>
            <Scissors size={24} color="var(--brand-primary)" /> Controle de Tricotomia
          </h2>
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>Gerenciamento da janela de 7 dias para procedimentos.</p>
        </div>
      </div>

      <div style={{ display: 'flex', gap: '30px', flex: 1, alignItems: 'stretch' }}>
        
        {/* Left Side: Patient List */}
        <div style={{ width: '450px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div style={{ background: 'white', padding: '30px', borderRadius: '12px', boxShadow: '0 4px 6px rgba(0,0,0,0.05)', flex: 1 }}>
            <h3 style={{ margin: '0 0 20px 0', fontSize: '1.2rem', color: '#1E293B', display: 'flex', alignItems: 'center', gap: '10px' }}>
              <User size={20} color="var(--brand-primary)" /> Pacientes
            </h3>
            <div style={{ position: 'relative', marginBottom: '15px' }}>
              <Search size={18} color="var(--text-muted)" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
              <input 
                type="text" 
                className="form-input" 
                placeholder="Buscar paciente ou prontuário..." 
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                style={{ paddingLeft: '40px', width: '100%', boxSizing: 'border-box' }}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {patientsWithStatus.length === 0 && <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>Nenhum paciente encontrado.</p>}
              {patientsWithStatus.map(p => (
                <div 
                  key={p.id} 
                  onClick={() => { setSelectedPatient(p.id); setIsCreating(false); }}
                  style={{ 
                    padding: '15px', 
                    background: selectedPatient === p.id ? 'var(--brand-primary)' : '#F8FAFC', 
                    color: selectedPatient === p.id ? 'white' : '#334155',
                    borderRadius: '8px', 
                    cursor: 'pointer',
                    transition: 'all 0.2s',
                    fontWeight: selectedPatient === p.id ? 'bold' : 'normal',
                    boxShadow: selectedPatient === p.id ? '0 4px 6px rgba(59, 130, 246, 0.3)' : 'none',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div style={{ fontSize: '1.1rem' }}><strong>{String(p.id).padStart(3, '0')} - {p.name}</strong></div>
                    <div style={{ 
                      fontSize: '0.75rem', 
                      padding: '4px 8px', 
                      borderRadius: '12px', 
                      background: selectedPatient === p.id ? 'rgba(255,255,255,0.2)' : p.statusInfo.bg, 
                      color: selectedPatient === p.id ? 'white' : p.statusInfo.color,
                      fontWeight: 'bold',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      whiteSpace: 'nowrap'
                    }}>
                      {p.statusInfo.label === 'Em Dia' ? <CheckCircle size={12} /> : <AlertTriangle size={12} />}
                      {p.statusInfo.label}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Side: Details & History */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '20px' }}>
          
          {!selectedPatientData ? (
            <div style={{ flex: 1, background: 'white', borderRadius: '12px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: '#94A3B8', boxShadow: '0 4px 6px rgba(0,0,0,0.05)' }}>
              <Scissors size={48} style={{ marginBottom: '15px', opacity: 0.5 }} />
              <h3>Selecione um paciente</h3>
              <p>Escolha um paciente na lista ao lado para ver ou registrar a tricotomia.</p>
            </div>
          ) : (
            <>
              <div style={{ background: 'white', padding: '30px', borderRadius: '12px', boxShadow: '0 4px 6px rgba(0,0,0,0.05)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.4rem', color: '#1E293B' }}>{selectedPatientData.name}</h3>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginTop: '5px' }}>
                    Prontuário: <strong>{selectedPatientData.id.toString().padStart(3, '0')}</strong> • Status Atual: <span style={{ color: selectedPatientData.statusInfo.color, fontWeight: 'bold' }}>{selectedPatientData.statusInfo.label}</span>
                  </div>
                </div>
                {!isCreating && (
                  <button className="btn btn-primary" onClick={() => setIsCreating(true)} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Plus size={18} /> Registrar Procedimento
                  </button>
                )}
              </div>

              {isCreating ? (
                <div style={{ background: 'white', padding: '30px', borderRadius: '12px', boxShadow: '0 4px 6px rgba(0,0,0,0.05)', flex: 1 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '25px' }}>
                    <h3 style={{ margin: 0, fontSize: '1.2rem', color: '#1E293B', display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <Plus size={20} color="var(--brand-primary)" /> Novo Registro de Tricotomia
                    </h3>
                    <button className="btn btn-outline" onClick={() => setIsCreating(false)} style={{ padding: '6px 12px', fontSize: '0.9rem' }}>Cancelar</button>
                  </div>
                  
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '25px' }}>
                    <div>
                      <label className="form-label">Tipo de Procedimento</label>
                      <div style={{ display: 'flex', gap: '15px' }}>
                        {['Íntima', 'Facial', 'Íntima e Facial'].map(opt => (
                          <div 
                            key={opt}
                            onClick={() => setType(opt)}
                            style={{
                              flex: 1,
                              padding: '15px',
                              border: `2px solid ${type === opt ? 'var(--brand-primary)' : 'var(--border)'}`,
                              borderRadius: '8px',
                              textAlign: 'center',
                              cursor: 'pointer',
                              fontWeight: type === opt ? 'bold' : 'normal',
                              color: type === opt ? 'var(--brand-primary)' : 'var(--text-main)',
                              background: type === opt ? 'rgba(79, 70, 229, 0.05)' : 'transparent',
                              transition: 'all 0.2s'
                            }}
                          >
                            {opt}
                          </div>
                        ))}
                      </div>
                    </div>
                    
                    <div>
                      <label className="form-label">Observações Clínicas (Opcional)</label>
                      <textarea 
                        className="form-input" 
                        rows={4} 
                        value={notes} 
                        onChange={e => setNotes(e.target.value)} 
                        placeholder="Ex: Paciente apresentou leve vermelhidão na pele, procedimento feito sem intercorrências..." 
                      />
                    </div>
                    
                    <div style={{ background: '#F8FAFC', padding: '15px', borderRadius: '8px', border: '1px solid #E2E8F0', display: 'flex', gap: '15px', alignItems: 'flex-start' }}>
                      <AlertTriangle size={20} color="#F59E0B" style={{ flexShrink: 0, marginTop: '2px' }} />
                      <div>
                        <strong style={{ display: 'block', marginBottom: '5px', color: '#1E293B' }}>Assinatura Profissional</strong>
                        <div style={{ fontSize: '0.9rem', color: '#64748B' }}>O registro será assinado digitalmente por <strong>Enf. Juliana</strong> e a contagem de 7 dias será reiniciada a partir de agora.</div>
                      </div>
                    </div>
                    
                    <button 
                      className="btn btn-primary" 
                      onClick={handleSave} 
                      disabled={isSubmitting}
                      style={{ padding: '15px', fontSize: '1.1rem', marginTop: '10px' }}
                    >
                      {isSubmitting ? 'Salvando...' : 'Salvar e Reiniciar Contagem'}
                    </button>
                  </div>
                </div>
              ) : (
                <div style={{ background: 'white', padding: '30px', borderRadius: '12px', boxShadow: '0 4px 6px rgba(0,0,0,0.05)', flex: 1, overflowY: 'auto' }}>
                  <h3 style={{ margin: '0 0 25px 0', fontSize: '1.2rem', color: '#1E293B', display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <History size={20} color="var(--brand-primary)" /> Histórico de Procedimentos
                  </h3>
                  
                  {selectedPatientHistory.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '40px', color: '#94A3B8', fontStyle: 'italic' }}>
                      Nenhum registro de tricotomia encontrado para este paciente. O alerta de pendência permanecerá ativo.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                      {selectedPatientHistory.map((ev, idx) => (
                        <div key={ev.id} style={{ display: 'flex', gap: '20px' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '30px' }}>
                            <div style={{ width: '12px', height: '12px', borderRadius: '50%', background: 'var(--brand-primary)', marginTop: '5px' }}></div>
                            {idx !== selectedPatientHistory.length - 1 && <div style={{ width: '2px', flex: 1, background: '#E2E8F0', marginTop: '5px' }}></div>}
                          </div>
                          <div style={{ flex: 1, background: '#F8FAFC', padding: '30px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '15px', borderBottom: '1px solid #E2E8F0', paddingBottom: '10px' }}>
                              <div style={{ fontWeight: 'bold', color: '#0F172A', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <Calendar size={16} color="var(--text-muted)" />
                                {new Date(ev.created_at).toLocaleString('pt-BR')}
                              </div>
                              <div style={{ color: 'var(--brand-primary)', fontWeight: 'bold', fontSize: '0.9rem' }}>
                                {ev.author}
                              </div>
                            </div>
                            
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '0.95rem', color: '#334155' }}>
                              <div><strong style={{ color: '#475569' }}>Tipo:</strong> {ev.type}</div>
                              {ev.notes && <div><strong style={{ color: '#475569' }}>Observações:</strong> {ev.notes}</div>}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

import React, { useState, useEffect, useMemo } from 'react';
import { ChevronLeft, Plus, History, User, Activity, Clock, Edit3, Check, AlertCircle, Search, ChevronDown, ChevronRight, Calendar, PenLine } from 'lucide-react';
import { getIpc } from '../../utils/ipc';
import { useToast } from '../../components/ToastContext';

export const Evolucao = ({ onBack }: { onBack: () => void }) => {
  const { addToast } = useToast();
  const [patients, setPatients] = useState<any[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<number | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  
  const [evolutions, setEvolutions] = useState<any[]>([]);
  const [exams, setExams] = useState<any[]>([]);
  const [addendumsByEvolution, setAddendumsByEvolution] = useState<Record<number, any[]>>({});
  const [addendumDraftFor, setAddendumDraftFor] = useState<number | null>(null);
  const [addendumText, setAddendumText] = useState('');
  
  const [expandedDate, setExpandedDate] = useState<string | null>(null);

  const groupedEvolutions = useMemo(() => {
    const sorted = [...evolutions].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    const groups: { date: string, items: any[] }[] = [];
    sorted.forEach(ev => {
      const dateStr = new Date(ev.created_at).toLocaleDateString('pt-BR');
      const group = groups.find(g => g.date === dateStr);
      if (group) {
        group.items.push(ev);
      } else {
        groups.push({ date: dateStr, items: [ev] });
      }
    });
    return groups;
  }, [evolutions]);

  useEffect(() => {
    if (groupedEvolutions.length > 0 && !expandedDate) {
      setExpandedDate(groupedEvolutions[0].date);
    } else if (groupedEvolutions.length === 0) {
      setExpandedDate(null);
    }
  }, [groupedEvolutions]);
  
  // Nova Evolução state
  const [isCreating, setIsCreating] = useState(false);
  const [subjective, setSubjective] = useState('');
  const [objective, setObjective] = useState('');
  const [assessment, setAssessment] = useState('');
  const [plan, setPlan] = useState('');
  const [freeText, setFreeText] = useState('');
  const [useSoap, setUseSoap] = useState(true);

  // Author details - in a real app, from auth token
  const author = 'Enf. Plantonista';
  const role = 'Enfermagem';

  useEffect(() => {
    fetchPatients();
  }, []);

  useEffect(() => {
    if (selectedPatient) {
      fetchEvolutions(selectedPatient);
      fetchExams(selectedPatient);
    }
  }, [selectedPatient]);

  const fetchPatients = async () => {
    const ipc = getIpc();
    if (ipc) {
      try {
        const data = await ipc.invoke('get-patients');
        setPatients(data.filter((p: any) => p.status === 'Internado'));
      } catch (err) {
        console.error(err);
      }
    }
  };

  const fetchExams = async (patientId: number) => {
    const ipc = getIpc();
    if (ipc) {
      try {
        const data = await ipc.invoke('get-medical-exams', { patient_id: patientId });
        setExams((data || []).filter((e: any) => e.status === 'Marcado' || e.status === 'Realizado'));
      } catch (err) {
        console.error(err);
      }
    }
  };

  const fetchEvolutions = async (patientId: number) => {
    const ipc = getIpc();
    if (ipc) {
      try {
        const data = await ipc.invoke('get-evolutions', patientId);
        setEvolutions(data);
        const entries = await Promise.all(
          (data || []).map(async (ev: any) => {
            try {
              const addendums = await ipc.invoke('get-evolution-addendums', ev.id);
              return [ev.id, addendums] as const;
            } catch (err) {
              console.error(err);
              return [ev.id, []] as const;
            }
          })
        );
        setAddendumsByEvolution(Object.fromEntries(entries));
      } catch (err) {
        console.error(err);
      }
    }
  };

  const handleSaveAddendum = async (evolutionId: number) => {
    if (!addendumText.trim()) { addToast('Preencha o texto do adendo.', 'error'); return; }
    try {
      await getIpc()!.invoke('add-evolution-addendum', { evolution_id: evolutionId, texto: addendumText });
      setAddendumText('');
      setAddendumDraftFor(null);
      if (selectedPatient) await fetchEvolutions(selectedPatient);
      addToast('Adendo registrado com sucesso!', 'success');
    } catch (err: any) {
      console.error(err);
      addToast(`Erro ao salvar adendo: ${err?.message || err}`, 'error');
    }
  };

  const handleSaveEvolution = async () => {
    if (!selectedPatient) { addToast('Selecione um paciente antes de evoluir.', 'error'); return; }

    // Validação de campos obrigatórios
    if (useSoap) {
      if (!subjective && !objective && !assessment && !plan) {
        addToast('Preencha ao menos um campo do SOAP.', 'error');
        return;
      }
    } else if (!freeText.trim()) {
      addToast('Preencha o texto da evolução.', 'error');
      return;
    }
    if (!author) { addToast('Identificação do autor ausente. Refaça o login.', 'error'); return; }

    if (!window.confirm("Assinar evolução? Uma vez salva, ela não poderá ser alterada ou apagada.")) return;

    // Regra de ouro: nenhuma evolução médica pode falhar em silêncio
    try {
      await getIpc()!.invoke('add-evolution', {
        patient_id: selectedPatient,
        author,
        role,
        subjective: useSoap ? subjective : freeText,
        objective: useSoap ? objective : '',
        assessment: useSoap ? assessment : '',
        plan: useSoap ? plan : ''
      });

      setIsCreating(false);
      setSubjective('');
      setObjective('');
      setAssessment('');
      setPlan('');
      setFreeText('');
      await fetchEvolutions(selectedPatient);
      addToast('Evolução assinada e salva com sucesso!', 'success');
    } catch (err: any) {
      console.error(err);
      addToast(`Erro ao salvar evolução: ${err?.message || err}`, 'error');
    }
  };

  const selectedPatientData = patients.find(p => p.id === selectedPatient);

  return (
    <div style={{ padding: '30px', minHeight: 'calc(100vh - 40px)', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', position: 'relative', justifyContent: 'center', alignItems: 'center', marginBottom: '30px' }}>
        <button className="btn btn-outline" onClick={onBack} style={{ position: 'absolute', left: 0, padding: '8px 16px', display: 'flex', alignItems: 'center', gap: '5px' }}>
          <ChevronLeft size={18} /> Voltar
        </button>
        <div style={{ textAlign: 'center' }}>
          <h2 className="page-title" style={{ margin: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}>
            <Edit3 size={24} color="var(--brand-primary)" /> Evolução de Enfermagem
          </h2>
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>Registro e acompanhamento clínico diário.</p>
        </div>
      </div>

      <div style={{ display: 'flex', gap: '30px', flex: 1, alignItems: 'stretch' }}>
        
        {/* Left Side: Select Patient */}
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
              {patients.length === 0 && <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>Nenhum paciente internado no momento.</p>}
              {patients.filter(p => p.name.toLowerCase().includes(searchTerm.toLowerCase()) || p.id.toString().padStart(3, '0').includes(searchTerm)).map(p => (
                <div 
                  key={p.id} 
                  onClick={() => { setSelectedPatient(p.id); setIsCreating(false); }}
                  style={{ 
                    padding: '12px 15px', 
                    background: selectedPatient === p.id ? 'var(--brand-primary)' : '#F8FAFC', 
                    color: selectedPatient === p.id ? 'white' : '#334155',
                    borderRadius: '8px', 
                    cursor: 'pointer',
                    transition: 'all 0.2s',
                    fontWeight: selectedPatient === p.id ? 'bold' : 'normal',
                    boxShadow: selectedPatient === p.id ? '0 4px 6px rgba(59, 130, 246, 0.3)' : 'none'
                  }}
                >
                  <div style={{ fontSize: '1.1rem' }}><strong>{String(p.id).padStart(3, '0')} - {p.name}</strong></div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Side: Evolution Panel */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '20px' }}>
          
          {!selectedPatient ? (
            <div style={{ flex: 1, background: 'white', borderRadius: '12px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: '#94A3B8', boxShadow: '0 4px 6px rgba(0,0,0,0.05)' }}>
              <Activity size={48} style={{ marginBottom: '15px', opacity: 0.5 }} />
              <h3>Selecione um paciente</h3>
              <p>Escolha um paciente na lista ao lado para ver ou adicionar evoluções.</p>
            </div>
          ) : (
            <>
              {/* Info Paciente e Ações */}
              <div style={{ background: 'white', padding: '30px', borderRadius: '12px', boxShadow: '0 4px 6px rgba(0,0,0,0.05)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.4rem', color: '#1E293B' }}>{selectedPatientData?.name}</h3>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginTop: '5px' }}>Prontuário: <strong>{selectedPatientData?.id.toString().padStart(3, '0')}</strong> • Status: Internado</div>
                </div>
                {!isCreating && (
                  <button className="btn btn-primary" onClick={() => setIsCreating(true)} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Plus size={18} /> Nova Evolução
                  </button>
                )}
              </div>

              {isCreating ? (
                /* Formulário Nova Evolução */
                <div style={{ background: 'white', padding: '30px', borderRadius: '12px', boxShadow: '0 4px 6px rgba(0,0,0,0.05)', flex: 1, overflowY: 'auto' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '25px', borderBottom: '2px solid #F1F5F9', paddingBottom: '15px' }}>
                    <h3 style={{ margin: 0, fontSize: '1.2rem', color: '#1E293B' }}>Redigir Evolução Clínica</h3>
                    <div style={{ display: 'flex', gap: '15px' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '5px', cursor: 'pointer' }}>
                        <input type="radio" checked={useSoap} onChange={() => setUseSoap(true)} /> Padrão SOAP
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '5px', cursor: 'pointer' }}>
                        <input type="radio" checked={!useSoap} onChange={() => setUseSoap(false)} /> Texto Livre
                      </label>
                    </div>
                  </div>

                  <div style={{ background: '#FFFBEB', padding: '15px', borderRadius: '8px', marginBottom: '25px', display: 'flex', alignItems: 'flex-start', gap: '10px', color: '#B45309', border: '1px solid #FEF3C7' }}>
                    <AlertCircle size={20} style={{ flexShrink: 0 }} />
                    <div style={{ fontSize: '0.9rem' }}>
                      <strong>Aviso Legal:</strong> Evoluções salvas e assinadas farão parte definitiva do prontuário do paciente e não poderão ser alteradas ou excluídas.
                    </div>
                  </div>

                  {useSoap ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                      <div>
                        <label style={{ display: 'block', fontWeight: 'bold', color: '#475569', marginBottom: '8px' }}>S - Subjetivo (Relato do Paciente)</label>
                        <textarea className="form-input" rows={3} value={subjective} onChange={e => setSubjective(e.target.value)} placeholder="O paciente relata que..." />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontWeight: 'bold', color: '#475569', marginBottom: '8px' }}>O - Objetivo (Observação Clínica)</label>
                        <textarea className="form-input" rows={3} value={objective} onChange={e => setObjective(e.target.value)} placeholder="Paciente vigil, orientado, eupneico..." />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontWeight: 'bold', color: '#475569', marginBottom: '8px' }}>A - Avaliação</label>
                        <textarea className="form-input" rows={3} value={assessment} onChange={e => setAssessment(e.target.value)} placeholder="Quadro estável, melhora do padrão de sono..." />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontWeight: 'bold', color: '#475569', marginBottom: '8px' }}>P - Plano</label>
                        <textarea className="form-input" rows={3} value={plan} onChange={e => setPlan(e.target.value)} placeholder="Manter conduta atual, monitorar..." />
                      </div>
                    </div>
                  ) : (
                    <div>
                      <label style={{ display: 'block', fontWeight: 'bold', color: '#475569', marginBottom: '8px' }}>Evolução (Texto Livre)</label>
                      <textarea className="form-input" rows={12} value={freeText} onChange={e => setFreeText(e.target.value)} placeholder="Descreva a evolução do plantão..." />
                    </div>
                  )}

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '30px', paddingTop: '20px', borderTop: '2px solid #F1F5F9' }}>
                    <div style={{ color: 'var(--text-muted)' }}>
                      Assinatura: <strong>{author} ({role})</strong>
                    </div>
                    <div style={{ display: 'flex', gap: '15px' }}>
                      <button className="btn btn-outline" onClick={() => setIsCreating(false)}>Cancelar</button>
                      <button className="btn btn-primary" onClick={handleSaveEvolution} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Check size={18} /> Assinar e Salvar
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', flex: 1, overflowY: 'auto', gap: '20px' }}>
                {/* Timeline de Evoluções e Exames */}

                {exams.length > 0 && (
                  <div style={{ background: 'white', padding: '30px', borderRadius: '12px', boxShadow: '0 4px 6px rgba(0,0,0,0.05)' }}>
                    <h3 style={{ margin: '0 0 15px 0', fontSize: '1.2rem', color: '#1E293B', display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <Activity size={20} color="var(--brand-primary)" /> Exames Agendados / Realizados
                    </h3>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '10px' }}>
                      {exams.map(ex => (
                        <div key={ex.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#F8FAFC', padding: '12px 15px', borderRadius: '8px', borderLeft: `4px solid ${ex.status === 'Realizado' ? '#10B981' : '#3B82F6'}` }}>
                          <div>
                            <strong style={{ display: 'block', color: '#1E293B', fontSize: '1rem' }}>{ex.exam_name}</strong>
                            <span style={{ fontSize: '0.85rem', color: '#64748B' }}>Solicitado por: {ex.doctor_name} em {new Date(ex.request_date).toLocaleDateString('pt-BR')}</span>
                          </div>
                          <div style={{ textAlign: 'right' }}>
                            <span style={{ padding: '4px 8px', borderRadius: '12px', fontSize: '0.8rem', fontWeight: 'bold', background: ex.status === 'Realizado' ? '#D1FAE5' : '#DBEAFE', color: ex.status === 'Realizado' ? '#065F46' : '#1E40AF', display: 'inline-block', marginBottom: '4px' }}>
                              {ex.status}
                            </span>
                            {ex.scheduled_date && <div style={{ fontSize: '0.85rem', color: '#475569', fontWeight: 'bold' }}>Agendado: {new Date(ex.scheduled_date + 'T12:00:00').toLocaleDateString('pt-BR')}</div>}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Timeline de Evoluções */}
                <div style={{ background: 'white', padding: '30px', borderRadius: '12px', boxShadow: '0 4px 6px rgba(0,0,0,0.05)' }}>
                  <h3 style={{ margin: '0 0 25px 0', fontSize: '1.2rem', color: '#1E293B', display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <History size={20} color="var(--brand-primary)" /> Histórico Clínico
                  </h3>
                  
                  {evolutions.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '40px', color: '#94A3B8', fontStyle: 'italic' }}>
                      Nenhuma evolução registrada para este paciente.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
                      {groupedEvolutions.map((group) => (
                        <div key={group.date} style={{ background: 'white', borderRadius: '8px', border: '1px solid #E2E8F0', overflow: 'hidden' }}>
                          <div 
                            onClick={() => setExpandedDate(expandedDate === group.date ? null : group.date)}
                            style={{ padding: '15px 20px', background: expandedDate === group.date ? '#F8FAFC' : 'white', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: expandedDate === group.date ? '1px solid #E2E8F0' : 'none', transition: 'background 0.2s' }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontWeight: 'bold', color: '#1E293B' }}>
                              <Calendar size={18} color="var(--brand-primary)" />
                              {group.date}
                              <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginLeft: '10px', fontWeight: 'normal', background: '#E2E8F0', padding: '2px 8px', borderRadius: '12px' }}>{group.items.length} registro(s)</span>
                            </div>
                            {expandedDate === group.date ? <ChevronDown size={20} color="var(--text-muted)" /> : <ChevronRight size={20} color="var(--text-muted)" />}
                          </div>
                          
                          {expandedDate === group.date && (
                            <div style={{ padding: '30px', display: 'flex', flexDirection: 'column', gap: '25px', background: '#F8FAFC' }}>
                              {group.items.map((ev, idx) => (
                                <div key={ev.id} style={{ display: 'flex', gap: '15px' }}>
                                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '20px' }}>
                                    <div style={{ width: '10px', height: '10px', borderRadius: '50%', background: 'var(--brand-primary)', marginTop: '5px' }}></div>
                                    {idx !== group.items.length - 1 && <div style={{ width: '2px', flex: 1, background: '#CBD5E1', marginTop: '5px' }}></div>}
                                  </div>
                                  <div style={{ flex: 1, background: 'white', padding: '30px', borderRadius: '8px', border: '1px solid #E2E8F0', boxShadow: '0 2px 4px rgba(0,0,0,0.02)' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '15px', borderBottom: '1px solid #E2E8F0', paddingBottom: '10px' }}>
                                      <div style={{ fontWeight: 'bold', color: '#0F172A', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                        <Clock size={16} color="var(--text-muted)" />
                                        {new Date(ev.created_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                                      </div>
                                      <div style={{ color: 'var(--brand-primary)', fontWeight: 'bold', fontSize: '0.9rem' }}>
                                        {ev.author} <span style={{ opacity: 0.7, fontWeight: 'normal' }}>({ev.role})</span>
                                      </div>
                                    </div>
                                    
                                    {/* Render SOAP if subjective is filled, else free text */}
                                    {ev.subjective && (ev.objective || ev.assessment || ev.plan) ? (
                                      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '0.95rem', color: '#334155' }}>
                                        {ev.subjective && <div><strong style={{ color: '#475569' }}>S:</strong> {ev.subjective}</div>}
                                        {ev.objective && <div><strong style={{ color: '#475569' }}>O:</strong> {ev.objective}</div>}
                                        {ev.assessment && <div><strong style={{ color: '#475569' }}>A:</strong> {ev.assessment}</div>}
                                        {ev.plan && <div><strong style={{ color: '#475569' }}>P:</strong> {ev.plan}</div>}
                                      </div>
                                    ) : (
                                      <div style={{ fontSize: '0.95rem', color: '#334155', whiteSpace: 'pre-wrap' }}>
                                        {ev.subjective}
                                      </div>
                                    )}

                                    {/* Adendos/Retificações — evolução original permanece intacta acima */}
                                    {(addendumsByEvolution[ev.id] || []).map((ad: any) => (
                                      <div key={ad.id} style={{ marginTop: '15px', padding: '15px', background: '#FFFBEB', border: '1px solid #FDE68A', borderLeft: '4px solid #F59E0B', borderRadius: '6px' }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px', fontSize: '0.8rem', color: '#92400E', fontWeight: 'bold' }}>
                                          <span>Adendo/Retificação — {ad.autor_nome}</span>
                                          <span>{new Date(ad.data_hora).toLocaleString('pt-BR')}</span>
                                        </div>
                                        <div style={{ fontSize: '0.9rem', color: '#78350F', whiteSpace: 'pre-wrap' }}>{ad.texto}</div>
                                      </div>
                                    ))}

                                    {addendumDraftFor === ev.id ? (
                                      <div style={{ marginTop: '15px', padding: '15px', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '6px' }}>
                                        <textarea
                                          className="form-input"
                                          rows={3}
                                          value={addendumText}
                                          onChange={e => setAddendumText(e.target.value)}
                                          placeholder="Descreva a correção/retificação. O texto original acima não será alterado."
                                          style={{ width: '100%', boxSizing: 'border-box' }}
                                        />
                                        <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '10px' }}>
                                          <button className="btn btn-outline" onClick={() => { setAddendumDraftFor(null); setAddendumText(''); }}>Cancelar</button>
                                          <button className="btn btn-primary" onClick={() => handleSaveAddendum(ev.id)}>Salvar Adendo</button>
                                        </div>
                                      </div>
                                    ) : (
                                      <button
                                        className="btn btn-outline"
                                        onClick={() => { setAddendumDraftFor(ev.id); setAddendumText(''); }}
                                        style={{ marginTop: '15px', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem', padding: '6px 12px' }}
                                      >
                                        <PenLine size={14} /> Criar Adendo/Retificação
                                      </button>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

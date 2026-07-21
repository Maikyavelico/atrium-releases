import React, { useState, useEffect } from 'react';
import { ChevronLeft, Lock, Brain, FileText, AlertTriangle, CheckCircle, Clock, Save, Activity, Calendar, FileQuestion, PlusCircle } from 'lucide-react';
import { useToast } from '../../components/ToastContext';
import { MatriciamentoAlert } from '../../components/MatriciamentoAlert';
import { MatriciamentoArchive } from '../../components/MatriciamentoArchive';
import { EscalaForm } from './EscalasBeck';
import { getIpc } from '../../utils/ipc';
import { PatientProfileHeader } from '../../components/PatientProfileHeader';

const Psicologia = ({ onBack }: { onBack: () => void }) => {
  const { addToast } = useToast();
  const [patients, setPatients] = useState<any[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<any | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  
  // Tabs: 'evolucao', 'escalas', 'historico'
  const [activeTab, setActiveTab] = useState<'evolucao' | 'escalas' | 'historico'>('evolucao');
  const [activeScale, setActiveScale] = useState<'BDI' | 'BAI' | 'BHS' | null>(null);

  // Form State - Evolução
  const [narrative, setNarrative] = useState('');
  const [queixa, setQueixa] = useState('');
  const [analise, setAnalise] = useState('');
  const [plano, setPlano] = useState('');

  const [showNarrative, setShowNarrative] = useState(false);
  const [showQueixa, setShowQueixa] = useState(false);
  const [showAnalise, setShowAnalise] = useState(false);
  const [showPlano, setShowPlano] = useState(false);

  const [riskEscape, setRiskEscape] = useState<'Baixo' | 'Médio' | 'Alto'>('Baixo');
  const [riskSuicide, setRiskSuicide] = useState<'Baixo' | 'Médio' | 'Alto'>('Baixo');
  const [mood, setMood] = useState('Eutímico');

  // Historico
  const [history, setHistory] = useState<any[]>([]);

  const currentAuthorName = "PSICO Maria Silva"; // Mock

  useEffect(() => {
    fetchPatients();
  }, []);

  useEffect(() => {
    if (selectedPatient) {
      if (activeTab === 'historico') fetchHistory();
    }
  }, [selectedPatient, activeTab]);

  const fetchPatients = async () => {
    setIsLoading(true);
    const ipc = getIpc();
    if (ipc) {
      try {
        const data = await ipc.invoke('get-psychology-patients-status');
        setPatients(data || []);
      } catch (err) {
        console.error(err);
      }
    }
    setIsLoading(false);
  };

  const fetchHistory = async () => {
    const ipc = getIpc();
    if (ipc && selectedPatient) {
      try {
        const notes = await ipc.invoke('get-psychology-notes', { patient_id: selectedPatient.id });
        const scales = await ipc.invoke('get-psychology-scales', { patient_id: selectedPatient.id });
        
        // Merge e sort
        const merged = [...(notes || []), ...(scales || [])].sort((a, b) => new Date(b.created_at || b.date).getTime() - new Date(a.created_at || a.date).getTime());
        setHistory(merged);
      } catch (err) {
        console.error(err);
      }
    }
  };

  const clearForm = () => {
    setNarrative('');
    setQueixa('');
    setAnalise('');
    setPlano('');
    setRiskEscape('Baixo');
    setRiskSuicide('Baixo');
    setMood('Eutímico');
    setShowNarrative(false);
    setShowQueixa(false);
    setShowAnalise(false);
    setShowPlano(false);
  };

  const handleSaveEvolucao = async () => {
    if (!selectedPatient) return;
    if (!narrative && !queixa) {
      addToast('Preencha ao menos a narrativa ou queixa.', 'error');
      return;
    }

    const ipc = getIpc();
    if (ipc) {
      try {
        const data = {
          patient_id: selectedPatient.id,
          date: new Date().toISOString().split('T')[0],
          narrative, queixa, analise, plano,
          risk_escape: riskEscape,
          risk_suicide: riskSuicide,
          mood,
          author: currentAuthorName
        };
        await ipc.invoke('save-psychology-note', data);
        addToast('Evolução salva em Prontuário Sigiloso com sucesso.', 'success');
        if (riskEscape === 'Alto' || riskSuicide === 'Alto') {
          addToast('Alerta enviado automaticamente para Vigilância/Monitoria!', 'warning');
        }
        clearForm();
        fetchPatients(); // Atualiza os dias sem sessão
      } catch (err) {
        console.error(err);
        addToast('Erro ao salvar evolução.', 'error');
      }
    }
  };

  return (
    <div style={{ display: 'flex', height: '100vh', background: '#F8FAFC' }}>
      
      {/* Sidebar: Pacientes (Agenda) */}
      <div style={{ width: '320px', background: 'white', borderRight: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: '30px', borderBottom: '1px solid #E2E8F0', display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button className="btn btn-outline" onClick={onBack} style={{ padding: '6px' }}><ChevronLeft size={20} /></button>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.2rem', color: '#1E293B', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Brain size={20} color="#8B5CF6" /> Psicologia
            </h2>
            <p style={{ margin: 0, fontSize: '0.8rem', color: '#64748B' }}>Controle de Sessões Semanais</p>
          </div>
        </div>

        <div style={{ padding: '15px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {isLoading ? (
            <p style={{ textAlign: 'center', color: '#64748B' }}>Carregando...</p>
          ) : patients.map(p => (
            <button
              key={p.id}
              onClick={() => { setSelectedPatient(p); clearForm(); setActiveTab('evolucao'); }}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '5px',
                padding: '12px',
                borderRadius: '8px',
                border: `1px solid ${selectedPatient?.id === p.id ? '#8B5CF6' : '#E2E8F0'}`,
                background: selectedPatient?.id === p.id ? '#F5F3FF' : 'white',
                cursor: 'pointer',
                textAlign: 'left',
                transition: 'all 0.2s'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ color: '#1E293B' }}><strong>{String(p.id).padStart(3, '0')} - {p.name}</strong></div>
                <span style={{ fontSize: '0.75rem', fontWeight: 'bold', padding: '2px 6px', borderRadius: '4px', background: p.needs_session ? '#FEE2E2' : '#D1FAE5', color: p.needs_session ? '#EF4444' : '#10B981' }}>
                  {p.needs_session ? 'Pendente' : 'Em dia'}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '0.8rem', color: '#64748B' }}>
                <Calendar size={14} />
                {p.days_since_last === -1 ? 'Sem sessão registrada' : `Última: há ${p.days_since_last} dias`}
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Main Content */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflowY: 'auto', padding: '30px' }}>
        
        <MatriciamentoAlert sector="Psicologia" />

        {selectedPatient ? (
          <>
            <PatientProfileHeader
              name={selectedPatient?.name || ''}
              photoBase64={selectedPatient?.photo_base64}
              subtitle={`Leito: ${selectedPatient.bed_number} | Data de Nascimento: ${new Date(selectedPatient.birth_date).toLocaleDateString('pt-BR')}`}
              badges={[{ label: 'Prontuário Sigiloso', icon: <Lock size={14} />, background: '#F1F5F9', color: '#64748B' }]}
            />

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '30px' }}>
              <div style={{ display: 'flex', background: 'white', padding: '4px', borderRadius: '8px', boxShadow: '0 1px 3px rgba(0,0,0,0.1)' }}>
                <button onClick={() => setActiveTab('evolucao')} style={{ padding: '8px 16px', borderRadius: '6px', border: 'none', background: activeTab === 'evolucao' ? '#8B5CF6' : 'transparent', color: activeTab === 'evolucao' ? 'white' : '#64748B', cursor: 'pointer', fontWeight: activeTab === 'evolucao' ? 'bold' : 'normal' }}>Nova Evolução</button>
                <button onClick={() => setActiveTab('escalas')} style={{ padding: '8px 16px', borderRadius: '6px', border: 'none', background: activeTab === 'escalas' ? '#8B5CF6' : 'transparent', color: activeTab === 'escalas' ? 'white' : '#64748B', cursor: 'pointer', fontWeight: activeTab === 'escalas' ? 'bold' : 'normal' }}>Escalas</button>
                <button onClick={() => setActiveTab('historico')} style={{ padding: '8px 16px', borderRadius: '6px', border: 'none', background: activeTab === 'historico' ? '#8B5CF6' : 'transparent', color: activeTab === 'historico' ? 'white' : '#64748B', cursor: 'pointer', fontWeight: activeTab === 'historico' ? 'bold' : 'normal' }}>Histórico</button>
              </div>
            </div>

            {/* TAB: EVOLUÇÃO */}
            {activeTab === 'evolucao' && (
              <div style={{ background: 'white', padding: '30px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)' }}>
                
                {/* Narrativa Livre */}
                <div style={{ marginBottom: '30px' }}>
                  <label style={{ display: 'block', fontWeight: 'bold', color: '#1E293B', marginBottom: '8px' }}>Narrativa (Campo Livre)</label>
                  {!showNarrative ? (
                    <button onClick={() => setShowNarrative(true)} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '15px', width: '100%', background: '#F1F5F9', border: '1px dashed #CBD5E1', borderRadius: '8px', color: '#64748B', cursor: 'pointer', fontWeight: 'bold', transition: 'all 0.2s' }}>
                      <PlusCircle size={18} /> Adicionar Narrativa
                    </button>
                  ) : (
                    <textarea className="form-input" rows={4} value={narrative} onChange={e => setNarrative(e.target.value)} placeholder="Descreva como o paciente se apresentou na sessão..."></textarea>
                  )}
                </div>

                {/* Estrutura SOAP (Opcional) */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '20px', marginBottom: '30px' }}>
                  <div>
                    <label style={{ display: 'block', fontWeight: 'bold', color: '#1E293B', marginBottom: '8px', fontSize: '0.9rem' }}>Queixa Principal</label>
                    {!showQueixa ? (
                      <button onClick={() => setShowQueixa(true)} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '15px', width: '100%', background: '#F1F5F9', border: '1px dashed #CBD5E1', borderRadius: '8px', color: '#64748B', cursor: 'pointer', fontWeight: 'bold', transition: 'all 0.2s' }}>
                        <PlusCircle size={18} /> Adicionar
                      </button>
                    ) : (
                      <textarea className="form-input" rows={3} value={queixa} onChange={e => setQueixa(e.target.value)}></textarea>
                    )}
                  </div>
                  <div>
                    <label style={{ display: 'block', fontWeight: 'bold', color: '#1E293B', marginBottom: '8px', fontSize: '0.9rem' }}>Análise Clínica</label>
                    {!showAnalise ? (
                      <button onClick={() => setShowAnalise(true)} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '15px', width: '100%', background: '#F1F5F9', border: '1px dashed #CBD5E1', borderRadius: '8px', color: '#64748B', cursor: 'pointer', fontWeight: 'bold', transition: 'all 0.2s' }}>
                        <PlusCircle size={18} /> Adicionar
                      </button>
                    ) : (
                      <textarea className="form-input" rows={3} value={analise} onChange={e => setAnalise(e.target.value)}></textarea>
                    )}
                  </div>
                  <div>
                    <label style={{ display: 'block', fontWeight: 'bold', color: '#1E293B', marginBottom: '8px', fontSize: '0.9rem' }}>Plano de Ação</label>
                    {!showPlano ? (
                      <button onClick={() => setShowPlano(true)} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '15px', width: '100%', background: '#F1F5F9', border: '1px dashed #CBD5E1', borderRadius: '8px', color: '#64748B', cursor: 'pointer', fontWeight: 'bold', transition: 'all 0.2s' }}>
                        <PlusCircle size={18} /> Adicionar
                      </button>
                    ) : (
                      <textarea className="form-input" rows={3} value={plano} onChange={e => setPlano(e.target.value)}></textarea>
                    )}
                  </div>
                </div>

                {/* Riscos e Humor */}
                <div style={{ background: '#F8FAFC', padding: '30px', borderRadius: '12px', border: '1px solid #E2E8F0', marginBottom: '30px' }}>
                  <h3 style={{ margin: '0 0 15px 0', fontSize: '1rem', color: '#1E293B', display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <Activity size={18} color="#EF4444" /> Termômetro de Risco e Humor
                  </h3>
                  
                  <div style={{ display: 'flex', gap: '30px', flexWrap: 'wrap' }}>
                    {/* Fuga */}
                    <div style={{ flex: 1, minWidth: '200px' }}>
                      <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 'bold', color: '#64748B', marginBottom: '8px' }}>Risco de Fuga</label>
                      <div style={{ display: 'flex', gap: '5px' }}>
                        {['Baixo', 'Médio', 'Alto'].map(r => (
                          <button key={`fuga-${r}`} onClick={() => setRiskEscape(r as any)} style={{ flex: 1, padding: '8px', borderRadius: '6px', border: 'none', cursor: 'pointer', fontWeight: 'bold', background: riskEscape === r ? (r === 'Alto' ? '#EF4444' : r === 'Médio' ? '#F59E0B' : '#10B981') : '#E2E8F0', color: riskEscape === r ? 'white' : '#64748B' }}>
                            {r}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Suicídio */}
                    <div style={{ flex: 1, minWidth: '200px' }}>
                      <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 'bold', color: '#64748B', marginBottom: '8px' }}>Risco de Suicídio/Autoagressão</label>
                      <div style={{ display: 'flex', gap: '5px' }}>
                        {['Baixo', 'Médio', 'Alto'].map(r => (
                          <button key={`sui-${r}`} onClick={() => setRiskSuicide(r as any)} style={{ flex: 1, padding: '8px', borderRadius: '6px', border: 'none', cursor: 'pointer', fontWeight: 'bold', background: riskSuicide === r ? (r === 'Alto' ? '#EF4444' : r === 'Médio' ? '#F59E0B' : '#10B981') : '#E2E8F0', color: riskSuicide === r ? 'white' : '#64748B' }}>
                            {r}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Humor */}
                    <div style={{ flex: 1, minWidth: '200px' }}>
                      <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 'bold', color: '#64748B', marginBottom: '8px' }}>Humor Predominante</label>
                      <select className="form-input" value={mood} onChange={e => setMood(e.target.value)} style={{ padding: '8px', width: '100%' }}>
                        <option>Eutímico</option>
                        <option>Deprimido</option>
                        <option>Ansioso</option>
                        <option>Eufórico</option>
                        <option>Irritável</option>
                        <option>Apático</option>
                      </select>
                    </div>
                  </div>

                  {(riskEscape === 'Alto' || riskSuicide === 'Alto') && (
                    <div style={{ marginTop: '15px', background: '#FEE2E2', padding: '10px', borderRadius: '8px', borderLeft: '4px solid #EF4444', color: '#991B1B', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <AlertTriangle size={16} /> <strong>Atenção:</strong> Ao salvar, um alerta de Vigilância Intensiva será enviado automaticamente ao Posto de Enfermagem.
                    </div>
                  )}
                </div>

                <div style={{ textAlign: 'right' }}>
                  <button className="btn btn-primary" onClick={handleSaveEvolucao} style={{ background: '#8B5CF6', borderColor: '#8B5CF6', display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '10px 20px', fontSize: '1.1rem' }}>
                    <Save size={20} /> Salvar Evolução Sigilosa
                  </button>
                </div>
              </div>
            )}

            {/* TAB: ESCALAS */}
            {activeTab === 'escalas' && (
              <>
                {activeScale ? (
                  <EscalaForm 
                    patient={selectedPatient} 
                    scaleType={activeScale} 
                    onClose={() => setActiveScale(null)} 
                    onSaveComplete={() => { setActiveScale(null); fetchHistory(); }}
                  />
                ) : (
                  <div style={{ background: 'white', padding: '30px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)' }}>
                    <h3 style={{ margin: '0 0 20px 0', color: '#1E293B' }}>Aplicação de Escalas Psicométricas</h3>
                    <p style={{ color: '#64748B', marginBottom: '30px' }}>Selecione a escala que deseja aplicar com o paciente.</p>
                    
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '20px' }}>
                      <div style={{ border: '1px solid #E2E8F0', padding: '30px', borderRadius: '12px', textAlign: 'center' }}>
                        <h4 style={{ margin: '0 0 10px 0', color: '#1E293B' }}>BDI (Depressão)</h4>
                        <p style={{ fontSize: '0.85rem', color: '#64748B', marginBottom: '15px', minHeight: '40px' }}>Inventário de Beck para rastreio de sintomas depressivos.</p>
                        <button className="btn" onClick={() => setActiveScale('BDI')} style={{ width: '100%', background: '#8B5CF6', color: 'white', border: 'none', fontWeight: 'bold' }}>Aplicar Escala</button>
                      </div>
                      
                      <div style={{ border: '1px solid #E2E8F0', padding: '30px', borderRadius: '12px', textAlign: 'center' }}>
                        <h4 style={{ margin: '0 0 10px 0', color: '#1E293B' }}>BAI (Ansiedade)</h4>
                        <p style={{ fontSize: '0.85rem', color: '#64748B', marginBottom: '15px', minHeight: '40px' }}>Inventário de Beck para rastreio de sintomas ansiosos.</p>
                        <button className="btn" onClick={() => setActiveScale('BAI')} style={{ width: '100%', background: '#8B5CF6', color: 'white', border: 'none', fontWeight: 'bold' }}>Aplicar Escala</button>
                      </div>

                      <div style={{ border: '1px solid #E2E8F0', padding: '30px', borderRadius: '12px', textAlign: 'center' }}>
                        <h4 style={{ margin: '0 0 10px 0', color: '#1E293B' }}>BHS (Desesperança)</h4>
                        <p style={{ fontSize: '0.85rem', color: '#64748B', marginBottom: '15px', minHeight: '40px' }}>Escala de Desesperança de Beck para rastreio de pessimismo e risco.</p>
                        <button className="btn" onClick={() => setActiveScale('BHS')} style={{ width: '100%', background: '#8B5CF6', color: 'white', border: 'none', fontWeight: 'bold' }}>Aplicar Escala</button>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}

            {/* TAB: HISTÓRICO */}
            {activeTab === 'historico' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
                {history.length === 0 ? (
                  <div style={{ background: 'white', padding: '40px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)', textAlign: 'center', color: '#94A3B8' }}>
                    <FileText size={48} style={{ opacity: 0.5, marginBottom: '10px' }} />
                    <p>Nenhuma evolução psicológica registrada para este paciente.</p>
                  </div>
                ) : Object.entries(
                    history.reduce((acc, h) => {
                      const d = new Date(h.date).toLocaleDateString('pt-BR');
                      if (!acc[d]) acc[d] = [];
                      acc[d].push(h);
                      return acc;
                    }, {} as Record<string, typeof history>)
                  ).map(([dateStr, items]: any) => (
                  <div key={dateStr} style={{ background: 'white', padding: '30px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)', borderLeft: '4px solid #8B5CF6' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '20px', borderBottom: '2px solid #F1F5F9', paddingBottom: '10px' }}>
                      <span style={{ fontWeight: 'bold', fontSize: '1.1rem', color: '#1E293B' }}>Data: {dateStr}</span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '25px' }}>
                      {items.map((h: any, idx: number) => (
                        <div key={h.id} style={{ borderBottom: idx === items.length - 1 ? 'none' : '1px solid #E2E8F0', paddingBottom: idx === items.length - 1 ? '0' : '20px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px' }}>
                             <span style={{ fontWeight: 'bold', color: '#475569' }}>{h.scale_type ? `Aplicação de Escala - ${h.scale_type}` : 'Evolução Clínica'}</span>
                             <span style={{ fontSize: '0.85rem', color: '#64748B' }}>Por: {h.author}</span>
                          </div>
                          
                          {h.scale_type ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '15px', background: '#F8FAFC', padding: '15px', borderRadius: '8px' }}>
                              <FileQuestion size={32} color="#8B5CF6" style={{ opacity: 0.8 }} />
                              <div>
                                <strong style={{ display: 'block', fontSize: '0.85rem', color: '#64748B', marginBottom: '5px' }}>Resultado Obtido</strong>
                                <p style={{ margin: 0, fontSize: '1.2rem', color: '#1E293B', fontWeight: 'bold' }}>{h.score}</p>
                              </div>
                            </div>
                          ) : (
                            <>
                              {h.narrative && (
                                <div style={{ marginBottom: '15px' }}>
                                  <strong style={{ display: 'block', fontSize: '0.85rem', color: '#64748B', marginBottom: '5px' }}>Narrativa</strong>
                                  <p style={{ margin: 0, color: '#1E293B', whiteSpace: 'pre-wrap' }}>{h.narrative}</p>
                                </div>
                              )}
                              
                              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '15px', marginBottom: '15px' }}>
                                {h.queixa && <div><strong style={{ display: 'block', fontSize: '0.85rem', color: '#64748B', marginBottom: '5px' }}>Queixa Principal</strong><p style={{ margin: 0, fontSize: '0.9rem' }}>{h.queixa}</p></div>}
                                {h.analise && <div><strong style={{ display: 'block', fontSize: '0.85rem', color: '#64748B', marginBottom: '5px' }}>Análise Clínica</strong><p style={{ margin: 0, fontSize: '0.9rem' }}>{h.analise}</p></div>}
                                {h.plano && <div><strong style={{ display: 'block', fontSize: '0.85rem', color: '#64748B', marginBottom: '5px' }}>Plano de Ação</strong><p style={{ margin: 0, fontSize: '0.9rem' }}>{h.plano}</p></div>}
                              </div>

                              <div style={{ display: 'flex', gap: '15px', background: '#F8FAFC', padding: '10px', borderRadius: '8px' }}>
                                <span style={{ fontSize: '0.8rem', fontWeight: 'bold', color: h.risk_escape === 'Alto' ? '#EF4444' : '#64748B' }}>Fuga: {h.risk_escape}</span>
                                <span style={{ fontSize: '0.8rem', fontWeight: 'bold', color: h.risk_suicide === 'Alto' ? '#EF4444' : '#64748B' }}>Suicídio/Autoagressão: {h.risk_suicide}</span>
                                <span style={{ fontSize: '0.8rem', fontWeight: 'bold', color: '#3B82F6' }}>Humor: {h.mood}</span>
                              </div>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '100%', color: '#94A3B8' }}>
            <Brain size={64} style={{ opacity: 0.2, marginBottom: '30px' }} />
            <h2>Prontuário Psicológico</h2>
            <p>Selecione um paciente na agenda ao lado para iniciar a sessão.</p>

            <div style={{ width: '100%', maxWidth: '800px', marginTop: '40px' }}>
              <MatriciamentoArchive />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export { Psicologia };

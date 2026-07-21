import React, { useState, useEffect } from 'react';
import { ChevronLeft, ChevronRight, ChevronDown, Calendar, Save, FileText, Lock, Plus, History, Clock, Printer, Send, AlertTriangle, AlertCircle, Info } from 'lucide-react';
import { useToast } from '../../components/ToastContext';
import { getIpc } from '../../utils/ipc';

// Gera as horas do dia 00:00 às 23:00
const hours = Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, '0')}:00`);

export const RelatorioPlantao = ({ onBack }: { onBack: () => void }) => {
  const { addToast } = useToast();
  
  const [report, setReport] = useState<any>(null);
  const [entries, setEntries] = useState<any[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [patients, setPatients] = useState<any[]>([]);
  
  const [showHistory, setShowHistory] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  
  // Accordion state
  const [expandedYears, setExpandedYears] = useState<Record<string, boolean>>({});
  const [expandedMonths, setExpandedMonths] = useState<Record<string, boolean>>({});

  // States for adding entry
  const [editingHour, setEditingHour] = useState<string | null>(null);
  const [draftContent, setDraftContent] = useState('');
  const [selectedPatient, setSelectedPatient] = useState<string>('');
  const [selectedSeverity, setSelectedSeverity] = useState<'rotina' | 'atencao' | 'urgencia'>('rotina');

  // Autor/registro vêm do usuário logado (sessão), não mais mockados
  const [currentUser, setCurrentUser] = useState<any>(null);
  const currentAuthorName = currentUser?.name || 'Plantonista';
  const currentCouncil = currentUser?.council || currentUser?.role || '';

  useEffect(() => {
    fetchActiveReport();
    fetchHistory();
    fetchPatients();
    const ipc = getIpc();
    if (ipc) ipc.getSession().then((s: any) => setCurrentUser(s)).catch(() => {});
  }, []);

  const fetchPatients = async () => {
    const ipc = getIpc();
    if (ipc) {
      try {
        const data = await ipc.invoke('get-patients');
        setPatients(data || []);
      } catch (err) {
        console.error(err);
      }
    }
  };

  const fetchActiveReport = async () => {
    const ipc = getIpc();
    if (!ipc) return;
    
    try {
      const data = await ipc.invoke('get-active-shift-report');
      if (data) {
        setReport(data.report);
        setEntries(data.entries || []);
      } else {
        const newReport = await ipc.invoke('create-shift-report');
        setReport({ id: newReport.id, date: new Date().toISOString().split('T')[0], status: 'draft' });
        setEntries([]);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchHistory = async () => {
    const ipc = getIpc();
    if (!ipc) return;
    try {
      const data = await ipc.invoke('get-shift-history');
      setHistory(data || []);
    } catch (err) {
      console.error(err);
    }
  };

  const handleSaveEntry = async (hour: string) => {
    if (!draftContent.trim() || !report) return;
    const ipc = getIpc();
    if (ipc) {
      try {
        await ipc.invoke('add-shift-entry', {
          report_id: report.id,
          hour,
          content: draftContent,
          author: currentAuthorName,
          patient_id: selectedPatient ? parseInt(selectedPatient) : null,
          severity: selectedSeverity
        });
        
        setDraftContent('');
        setEditingHour(null);
        setSelectedPatient('');
        setSelectedSeverity('rotina');
        
        if (selectedPatient) {
          addToast('Anotação salva no plantão e copiada para a Evolução do paciente!', 'success');
        } else {
          addToast('Anotação adicionada com sucesso!', 'success');
        }
        
        fetchActiveReport();
      } catch (err) {
        console.error(err);
        addToast('Erro ao salvar anotação.', 'error');
      }
    }
  };

  const handleFinalize = async () => {
    if (!report) return;
    if (window.confirm('Tem certeza que deseja salvar o relatório? Após salvo, ele não poderá ser alterado.')) {
      const ipc = getIpc();
      if (ipc) {
        try {
          await ipc.invoke('finalize-shift-report', {
            id: report.id,
            finalized_by: currentAuthorName,
            council_number: currentCouncil
          });
          addToast('Relatório salvo e trancado com sucesso.', 'success');
          setReport({ 
            ...report, 
            status: 'finalized', 
            finalized_by: currentAuthorName, 
            council_number: currentCouncil,
            finalized_at: new Date().toISOString()
          });
          fetchHistory();
        } catch (err) {
          console.error(err);
          addToast('Erro ao finalizar relatório.', 'error');
        }
      }
    }
  };
  
  const handlePrint = () => {
    window.print();
  };
  
  const handleHandover = async () => {
    if (window.confirm('Enviar as anotações graves deste plantão para a próxima equipe?')) {
      const ipc = getIpc();
      if (ipc) {
        try {
          const severeEntries = entries.filter(e => e.severity === 'urgencia' || e.severity === 'atencao');
          const handoverContent = severeEntries.map(e => `[${e.hour}] ${e.content}`).join('\n');
          
          await ipc.invoke('send-to-handover', {
            date: report.date,
            content: handoverContent || 'Plantão tranquilo, sem intercorrências graves.',
            sender: report.finalized_by || currentAuthorName
          });
          addToast('Resumo enviado para o quadro de Passagem de Plantão!', 'success');
        } catch (err) {
          console.error(err);
          addToast('Erro ao enviar passagem de plantão.', 'error');
        }
      }
    }
  };

  const handleSelectHistory = (histReport: any) => {
    setReport(histReport);
    setEntries(histReport.entries || []);
    setShowHistory(false);
  };

  const toggleYear = (year: string) => setExpandedYears(prev => ({ ...prev, [year]: !prev[year] }));
  const toggleMonth = (monthKey: string) => setExpandedMonths(prev => ({ ...prev, [monthKey]: !prev[monthKey] }));

  const historyTree = history.reduce((acc: any, report: any) => {
    const [y, m, d] = report.date.split('-');
    const year = y;
    const dateObj = new Date(parseInt(y), parseInt(m)-1, parseInt(d));
    const month = dateObj.toLocaleString('pt-BR', { month: 'long' });
    
    if (!acc[year]) acc[year] = {};
    if (!acc[year][month]) acc[year][month] = [];
    acc[year][month].push(report);
    return acc;
  }, {});

  if (isLoading) {
    return <div style={{ padding: '30px' }}>Carregando relatório...</div>;
  }

  const isFinalized = report?.status === 'finalized';
  
  // Dashboard counts
  const totalEntries = entries.length;
  const totalUrgency = entries.filter(e => e.severity === 'urgencia').length;
  const totalAttention = entries.filter(e => e.severity === 'atencao').length;
  const totalRoutine = entries.filter(e => !e.severity || e.severity === 'rotina').length;

  const getSeverityStyle = (severity: string) => {
    if (severity === 'urgencia') return { color: '#EF4444', bg: '#FEE2E2', border: '#F87171', icon: <AlertTriangle size={14} /> };
    if (severity === 'atencao') return { color: '#F59E0B', bg: '#FEF3C7', border: '#FCD34D', icon: <AlertCircle size={14} /> };
    return { color: '#10B981', bg: '#D1FAE5', border: '#34D399', icon: <Info size={14} /> };
  };

  return (
    <div style={{ padding: '30px', minHeight: 'calc(100vh - 40px)', display: 'flex', gap: '20px' }}>
      
      {/* Sidebar Histórico */}
      {showHistory && (
        <div className="no-print" style={{ width: '300px', background: 'white', padding: '30px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)', overflowY: 'auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '30px' }}>
            <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}><History size={20} /> Histórico</h3>
            <button className="btn" onClick={() => setShowHistory(false)} style={{ padding: '4px 8px' }}>X</button>
          </div>
          
          {history.length === 0 ? (
            <p style={{ color: '#94A3B8', fontSize: '0.9rem' }}>Nenhum relatório salvo ainda.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
              {Object.keys(historyTree).sort((a,b) => Number(b) - Number(a)).map(year => (
                <div key={year}>
                  <button 
                    onClick={() => toggleYear(year)}
                    style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', padding: '10px', background: 'transparent', border: 'none', borderBottom: '1px solid #E2E8F0', cursor: 'pointer', fontWeight: 'bold', color: '#1E293B', fontSize: '1.1rem' }}
                  >
                    {year} {expandedYears[year] ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                  </button>
                  
                  {expandedYears[year] && (
                    <div style={{ paddingLeft: '15px', marginTop: '5px', display: 'flex', flexDirection: 'column', gap: '5px' }}>
                      {Object.keys(historyTree[year]).map(month => {
                        const monthKey = `${year}-${month}`;
                        return (
                          <div key={monthKey}>
                            <button 
                              onClick={() => toggleMonth(monthKey)}
                              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', padding: '8px', background: 'transparent', border: 'none', cursor: 'pointer', color: '#475569', textTransform: 'capitalize' }}
                            >
                              {month} {expandedMonths[monthKey] ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                            </button>
                            
                            {expandedMonths[monthKey] && (
                              <div style={{ paddingLeft: '15px', display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '5px' }}>
                                {historyTree[year][month].map((h: any) => (
                                  <button 
                                    key={h.id}
                                    onClick={() => handleSelectHistory(h)}
                                    style={{
                                      padding: '10px',
                                      textAlign: 'left',
                                      background: report?.id === h.id ? '#EFF6FF' : '#F8FAFC',
                                      border: `1px solid ${report?.id === h.id ? '#3B82F6' : '#E2E8F0'}`,
                                      borderRadius: '8px',
                                      cursor: 'pointer',
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: '3px'
                                    }}
                                  >
                                    <strong style={{ color: '#1E293B', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                      <Calendar size={14} /> {new Date(parseInt(h.date.split('-')[0]), parseInt(h.date.split('-')[1])-1, parseInt(h.date.split('-')[2])).toLocaleDateString('pt-BR')}
                                    </strong>
                                    <span style={{ fontSize: '0.75rem', color: '#64748B' }}>Fechado por: {h.finalized_by}</span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Main Content */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
        {/* Header */}
        <div className="no-print" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '30px', background: 'white', padding: '15px 25px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)' }}>
          <div style={{ display: 'flex', gap: '15px' }}>
            <button className="btn btn-outline" onClick={onBack} style={{ padding: '8px 16px', display: 'flex', alignItems: 'center', gap: '5px' }}>
              <ChevronLeft size={18} /> Voltar
            </button>
            <button className="btn btn-outline" onClick={() => setShowHistory(!showHistory)} style={{ padding: '8px 16px', display: 'flex', alignItems: 'center', gap: '5px' }}>
              <History size={18} /> Histórico
            </button>
            {isFinalized && (
              <button className="btn" onClick={() => { fetchActiveReport(); setShowHistory(false); }} style={{ padding: '8px 16px', display: 'flex', alignItems: 'center', gap: '5px', background: '#F8FAFC', color: '#3B82F6' }}>
                Novo / Atual
              </button>
            )}
          </div>

          <div style={{ textAlign: 'center' }}>
            <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', color: '#1E293B' }}>
              <FileText size={24} color="var(--brand-primary)" /> 
              Relatório do Plantão
            </h2>
            <p style={{ margin: 0, color: 'var(--text-muted)' }}>
              {isFinalized ? (
                <span style={{ color: '#10B981', display: 'flex', alignItems: 'center', gap: '4px', justifyContent: 'center' }}>
                  <Lock size={14} /> Finalizado em {new Date(report.date).toLocaleDateString('pt-BR')}
                </span>
              ) : (
                'Rascunho em andamento'
              )}
            </p>
          </div>
          
          <div style={{ display: 'flex', gap: '10px' }}>
            {!isFinalized ? (
              <button 
                className="btn btn-primary" 
                onClick={handleFinalize}
                style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 20px', background: '#10B981', borderColor: '#10B981' }}
              >
                <Save size={18} /> Salvar Relatório
              </button>
            ) : (
              <>
                <button 
                  className="btn btn-outline" 
                  onClick={handlePrint}
                  style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 16px' }}
                >
                  <Printer size={18} /> Imprimir
                </button>
                <button 
                  className="btn btn-primary" 
                  onClick={handleHandover}
                  style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 16px', background: '#3B82F6', borderColor: '#3B82F6' }}
                >
                  <Send size={18} /> Passar Plantão
                </button>
              </>
            )}
          </div>
        </div>

        {/* Timeline */}
        <div style={{ background: 'white', borderRadius: '2rem', padding: '30px', boxShadow: 'var(--glass-shadow-soft)', flex: 1, overflowY: 'auto' }}>
          
          {/* Print Only Header */}
          <div style={{ display: 'none' }} className="print-header">
            <h1 style={{ textAlign: 'center', color: '#1E293B', marginBottom: '5px' }}>Relatório do Plantão</h1>
            <p style={{ textAlign: 'center', color: '#64748B', marginBottom: '30px' }}>
              Data: {new Date(report?.date).toLocaleDateString('pt-BR')}
            </p>
          </div>
          
          {/* Mini Dashboard */}
          {isFinalized && totalEntries > 0 && (
            <div style={{ display: 'flex', gap: '15px', marginBottom: '30px', background: '#F8FAFC', padding: '15px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
              <div style={{ flex: 1, textAlign: 'center' }}>
                <span style={{ display: 'block', fontSize: '0.8rem', color: '#64748B', textTransform: 'uppercase', fontWeight: 'bold' }}>Total Anotações</span>
                <strong style={{ fontSize: '1.5rem', color: '#1E293B' }}>{totalEntries}</strong>
              </div>
              <div style={{ width: '1px', background: '#E2E8F0' }}></div>
              <div style={{ flex: 1, textAlign: 'center' }}>
                <span style={{ display: 'block', fontSize: '0.8rem', color: '#EF4444', textTransform: 'uppercase', fontWeight: 'bold' }}>Urgências</span>
                <strong style={{ fontSize: '1.5rem', color: '#EF4444' }}>{totalUrgency}</strong>
              </div>
              <div style={{ width: '1px', background: '#E2E8F0' }}></div>
              <div style={{ flex: 1, textAlign: 'center' }}>
                <span style={{ display: 'block', fontSize: '0.8rem', color: '#F59E0B', textTransform: 'uppercase', fontWeight: 'bold' }}>Atenção</span>
                <strong style={{ fontSize: '1.5rem', color: '#F59E0B' }}>{totalAttention}</strong>
              </div>
              <div style={{ width: '1px', background: '#E2E8F0' }}></div>
              <div style={{ flex: 1, textAlign: 'center' }}>
                <span style={{ display: 'block', fontSize: '0.8rem', color: '#10B981', textTransform: 'uppercase', fontWeight: 'bold' }}>Rotina</span>
                <strong style={{ fontSize: '1.5rem', color: '#10B981' }}>{totalRoutine}</strong>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0' }}>
            {hours.map(hour => {
              const hourEntries = entries.filter(e => e.hour === hour);
              
              if (isFinalized && hourEntries.length === 0) return null;

              return (
                <div key={hour} style={{ display: 'flex', borderBottom: '1px solid #F1F5F9', minHeight: '80px' }}>
                  <div style={{ width: '100px', borderRight: '2px solid #E2E8F0', padding: '20px 15px 20px 0', textAlign: 'right', position: 'relative' }}>
                    <span style={{ fontSize: '1.2rem', color: isFinalized ? '#1E293B' : '#64748B', fontWeight: isFinalized ? 'bold' : 'normal' }}>
                      {hour}
                    </span>
                    <div style={{ position: 'absolute', right: '-7px', top: '25px', width: '12px', height: '12px', borderRadius: '50%', background: hourEntries.length > 0 ? '#3B82F6' : '#E2E8F0', border: '2px solid white' }}></div>
                  </div>

                  <div style={{ flex: 1, padding: '30px', display: 'flex', flexDirection: 'column', gap: '15px' }}>
                    
                    {hourEntries.map((e, idx) => {
                      const sev = getSeverityStyle(e.severity || 'rotina');
                      const pFound = e.patient_id ? patients.find(p => p.id === e.patient_id) : null;
                      const patientName = pFound ? `${String(pFound.id).padStart(3, '0')} - ${pFound.name}` : null;
                      
                      return (
                        <div key={idx} style={{ background: sev.bg, padding: '15px', borderRadius: '8px', borderLeft: `4px solid ${sev.border}` }}>
                          {patientName && (
                            <div style={{ marginBottom: '8px', display: 'inline-block', background: 'rgba(255,255,255,0.7)', padding: '2px 8px', borderRadius: '4px', fontSize: '0.8rem', fontWeight: 'bold', color: sev.color }}>
                              Paciente: {patientName}
                            </div>
                          )}
                          <p style={{ margin: '0 0 8px 0', color: '#1E293B', lineHeight: '1.5' }}>{e.content}</p>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ fontSize: '0.8rem', color: '#64748B' }}>— {e.author}</span>
                            <span style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.75rem', fontWeight: 'bold', color: sev.color, textTransform: 'uppercase' }}>
                              {sev.icon} {e.severity || 'rotina'}
                            </span>
                          </div>
                        </div>
                      );
                    })}

                    {!isFinalized && (
                      <div className="no-print" style={{ marginTop: hourEntries.length > 0 ? '10px' : '0' }}>
                        {editingHour === hour ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '15px', background: '#F8FAFC', padding: '15px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                            <textarea 
                              className="form-input" 
                              rows={3}
                              placeholder={`Acontecimentos das ${hour}...`}
                              value={draftContent}
                              onChange={e => setDraftContent(e.target.value)}
                              autoFocus
                            />
                            
                            <div style={{ display: 'flex', gap: '15px', alignItems: 'center', flexWrap: 'wrap' }}>
                              <select 
                                className="form-input" 
                                style={{ flex: 1, minWidth: '200px' }}
                                value={selectedPatient}
                                onChange={e => setSelectedPatient(e.target.value)}
                              >
                                <option value="">Sem vínculo com paciente (Geral)</option>
                                {patients.map(p => (
                                  <option key={p.id} value={p.id}>{String(p.id).padStart(3, '0')} - {p.name} (Leito: {p.bed_number})</option>
                                ))}
                              </select>
                              
                              <div style={{ display: 'flex', gap: '10px' }}>
                                <button 
                                  onClick={() => setSelectedSeverity('rotina')}
                                  style={{ padding: '8px 12px', borderRadius: '6px', border: 'none', cursor: 'pointer', fontWeight: 'bold', background: selectedSeverity === 'rotina' ? '#10B981' : '#E2E8F0', color: selectedSeverity === 'rotina' ? 'white' : '#64748B', display: 'flex', alignItems: 'center', gap: '5px' }}
                                >
                                  <Info size={16} /> Rotina
                                </button>
                                <button 
                                  onClick={() => setSelectedSeverity('atencao')}
                                  style={{ padding: '8px 12px', borderRadius: '6px', border: 'none', cursor: 'pointer', fontWeight: 'bold', background: selectedSeverity === 'atencao' ? '#F59E0B' : '#E2E8F0', color: selectedSeverity === 'atencao' ? 'white' : '#64748B', display: 'flex', alignItems: 'center', gap: '5px' }}
                                >
                                  <AlertCircle size={16} /> Atenção
                                </button>
                                <button 
                                  onClick={() => setSelectedSeverity('urgencia')}
                                  style={{ padding: '8px 12px', borderRadius: '6px', border: 'none', cursor: 'pointer', fontWeight: 'bold', background: selectedSeverity === 'urgencia' ? '#EF4444' : '#E2E8F0', color: selectedSeverity === 'urgencia' ? 'white' : '#64748B', display: 'flex', alignItems: 'center', gap: '5px' }}
                                >
                                  <AlertTriangle size={16} /> Urgência
                                </button>
                              </div>
                            </div>

                            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '10px' }}>
                              <button className="btn btn-outline" onClick={() => { setEditingHour(null); setDraftContent(''); }}>Cancelar</button>
                              <button className="btn btn-primary" onClick={() => handleSaveEntry(hour)}>Salvar Anotação</button>
                            </div>
                          </div>
                        ) : (
                          <button 
                            className="btn" 
                            onClick={() => { setEditingHour(hour); setDraftContent(''); setSelectedPatient(''); setSelectedSeverity('rotina'); }}
                            style={{ padding: '6px 12px', fontSize: '0.9rem', color: 'white', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                          >
                            <Plus size={16} /> Adicionar Anotação
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {isFinalized && (
            <div style={{ marginTop: '50px', paddingTop: '30px', borderTop: '2px dashed #E2E8F0', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
              <div style={{ width: '300px', borderBottom: '1px solid #1E293B', marginBottom: '10px' }}></div>
              <strong style={{ fontSize: '1.2rem', color: '#1E293B', textAlign: 'center' }}>
                {report.finalized_by}
              </strong>
              <strong style={{ fontSize: '1.1rem', color: '#3B82F6', textAlign: 'center', margin: '5px 0' }}>
                {report.council_number}
              </strong>
              <small style={{ color: '#64748B', textAlign: 'center', display: 'flex', alignItems: 'center', gap: '5px' }}>
                <Clock size={14} /> Fechado em: {new Date(report.finalized_at).toLocaleString('pt-BR')}
              </small>
            </div>
          )}

        </div>
      </div>
    </div>
  );
};

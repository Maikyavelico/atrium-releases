import React, { useState, useEffect } from 'react';
import { Users, FileText, Brain, HeartPulse, Shield, Apple, Plus, ArrowLeft, ArrowRight, Save, Play, X, Printer, ChevronRight, ChevronLeft, Activity, Smile, TrendingUp, CheckCircle, Stethoscope, Folder, FolderOpen, AlertTriangle } from 'lucide-react';
import { useToast } from '../../components/ToastContext';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer, BarChart, Bar } from 'recharts';
import { getIpc } from '../../utils/ipc';

const MONTH_NAMES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

export const Matriciamento = () => {
  const { addToast } = useToast();
  const [meetings, setMeetings] = useState<any[]>([]);
  const [patients, setPatients] = useState<any[]>([]);
  
  // State for Navigation
  const [activeMeeting, setActiveMeeting] = useState<any>(null);
  const [presentationStep, setPresentationStep] = useState<'cover' | 'patient'>('cover');
  const [currentPatientIndex, setCurrentPatientIndex] = useState(0);
  
  // State for New Meeting Modal
  const [showNewModal, setShowNewModal] = useState(false);
  const [newDate, setNewDate] = useState(new Date().toISOString().split('T')[0]);
  const [newProfs, setNewProfs] = useState('');

  // State for Patient Data inside Meeting
  const [decisions, setDecisions] = useState<any[]>([]);
  const [currentDecision, setCurrentDecision] = useState('');
  const [submissions, setSubmissions] = useState<any[]>([]);
  
  // Active Card Modal for Patient
  const [activeSectorData, setActiveSectorData] = useState<{sector: string, data: any[]} | null>(null);
  const [expandedYear, setExpandedYear] = useState<string | null>(new Date().getFullYear().toString());
  const [expandedMonth, setExpandedMonth] = useState<string | null>(null);
  const [expandedRecord, setExpandedRecord] = useState<number | null>(null);

  // Cascade (Ano > Mês > Dia) para a lista de reuniões de matriciamento na tela inicial
  const [listExpandedYear, setListExpandedYear] = useState<string | null>(new Date().getFullYear().toString());
  const [listExpandedMonth, setListExpandedMonth] = useState<string | null>(null);
  const [listExpandedDay, setListExpandedDay] = useState<string | null>(null);

  // Print States
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [signatures, setSignatures] = useState<any>({
    direcao: { nome: '', reg: '' },
    psicologia: { nome: '', reg: '' },
    servicoSocial: { nome: '', reg: '' },
    nutricao: { nome: '', reg: '' },
    enfermagem: { nome: '', reg: '' },
    monitoria: { nome: '', reg: '' }
  });

  useEffect(() => {
    fetchMeetings();
    fetchPatients();
  }, []);

  const fetchMeetings = async () => {
    const ipc = getIpc();
    if (ipc) {
      const data = await ipc.invoke('get-matriciamento-meetings');
      setMeetings(data || []);
    }
  };

  const fetchPatients = async () => {
    const ipc = getIpc();
    if (ipc) {
      const data = await ipc.invoke('get-patients');
      // Apenas pacientes internados ou em ressocialização
      const activePatients = data.filter((p: any) => p.status === 'Internado' || p.status === 'Ressocialização');
      setPatients(activePatients || []);
    }
  };

  const handleCreateMeeting = async () => {
    const today = new Date().toISOString().split('T')[0];
    if (!newDate) {
      addToast('Selecione a data da reunião.', 'error');
      return;
    }
    // Regra: nunca permitir data anterior à data do sistema (comparação ISO YYYY-MM-DD é lexicográfica)
    if (newDate < today) {
      addToast('A data da reunião não pode ser anterior a hoje.', 'error');
      return;
    }
    // Mês e ano são derivados da data escolhida — evita inconsistência (data em Julho com mês "Janeiro")
    const d = new Date(newDate + 'T00:00:00');
    const month = MONTH_NAMES[d.getMonth()];
    const year = d.getFullYear().toString();
    const ipc = getIpc();
    if (ipc) {
      await ipc.invoke('create-matriciamento-meeting', {
        month,
        year,
        date: newDate,
        professionals: newProfs
      });
      fetchMeetings();
      setShowNewModal(false);
      setNewDate(today);
      setNewProfs('');
      addToast('Matriciamento criado com sucesso!', 'success');
    }
  };

  const startMeeting = async (meeting: any) => {
    setActiveMeeting(meeting);
    setPresentationStep('cover');
    setCurrentPatientIndex(0);
    const ipc = getIpc();
    if (ipc) {
      const decs = await ipc.invoke('get-matriciamento-decisions', { meeting_id: meeting.id });
      setDecisions(decs || []);
      const subs = await ipc.invoke('get-matriciamento-submissions', { meeting_id: meeting.id });
      setSubmissions(subs || []);
    }
  };

  const navigatePatient = (direction: 'next' | 'prev') => {
    if (direction === 'next' && currentPatientIndex < patients.length - 1) {
      setCurrentPatientIndex(currentPatientIndex + 1);
    } else if (direction === 'prev' && currentPatientIndex > 0) {
      setCurrentPatientIndex(currentPatientIndex - 1);
    }
  };

  useEffect(() => {
    if (presentationStep === 'patient' && patients.length > 0) {
      const patientId = patients[currentPatientIndex].id;
      const dec = decisions.find(d => d.patient_id === patientId);
      setCurrentDecision(dec ? dec.decision_text : '');
    }
  }, [currentPatientIndex, presentationStep, decisions, patients]);

  const handleFinalize = async () => {
    if (!activeMeeting) return;
    if (!window.confirm('Tem certeza que deseja finalizar e arquivar este matriciamento? Ele ficará disponível apenas para visualização.')) return;
    const ipc = getIpc();
    if (ipc) {
      await ipc.invoke('finalize-matriciamento-meeting', { id: activeMeeting.id });
      setActiveMeeting({ ...activeMeeting, status: 'Finalizado' });
      addToast('Matriciamento finalizado e arquivado!', 'success');
      fetchMeetings();
    }
  };

  const saveDecision = async () => {
    if (!activeMeeting || patients.length === 0) return;
    const patientId = patients[currentPatientIndex].id;
    const ipc = getIpc();
    if (ipc) {
      await ipc.invoke('save-matriciamento-decision', {
        meeting_id: activeMeeting.id,
        patient_id: patientId,
        decision_text: currentDecision
      });
      
      const decs = await ipc.invoke('get-matriciamento-decisions', { meeting_id: activeMeeting.id });
      setDecisions(decs || []);
      addToast('Decisão salva com sucesso!', 'success');
    }
  };

  const openSectorData = async (sector: string, patientId: number) => {
    const ipc = getIpc();
    if (!ipc) return;
    let data: any[] = [];
    try {
      if (sector === 'Psicologia') {
        const evols = await ipc.invoke('get-evolutions', patientId);
        data = evols || [];
      } else if (sector === 'Serviço Social') {
        const calls = await ipc.invoke('get-social-calls', patientId);
        data = calls || [];
      } else if (sector === 'Nutrição') {
        const records = await ipc.invoke('get-nutrition-history', { patient_id: patientId });
        data = records || [];
      } else if (sector === 'Enfermagem') {
        const meds = await ipc.invoke('get-prescriptions', patientId);
        data = meds || [];
      } else if (sector === 'Monitoria') {
        const measures = await ipc.invoke('get-disciplinary-measures', patientId);
        data = measures || [];
      } else if (sector === 'Médico') {
        const records = await ipc.invoke('get-medical-records', patientId);
        // Filtra apenas o mês vigente (baseado na data do matriciamento ou mês atual)
        const matriciamentoDate = activeMeeting ? new Date(activeMeeting.date) : new Date();
        const m = (matriciamentoDate.getMonth() + 1).toString().padStart(2, '0');
        const y = matriciamentoDate.getFullYear().toString();
        
        const filtered = (records || []).filter((rec: any) => {
          if(!rec.date) return false;
          const [datePart] = rec.date.split(', ');
          const parts = datePart.split('/');
          if(parts.length !== 3) return false;
          return parts[1] === m && parts[2] === y;
        });
        
        // Group by Date for display logic inside modal
        const grouped = filtered.reduce((acc: any, rec: any) => {
          const [datePart, timePart] = (rec.date || '').split(', ');
          if (!datePart) return acc;
          const parts = datePart.split('/');
          if (parts.length !== 3) return acc;
          
          const yNum = parts[2];
          const mNum = parseInt(parts[1], 10);
          
          const monthNames = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
          const monthName = monthNames[mNum - 1] || 'Desconhecido';
          
          if (!acc[yNum]) acc[yNum] = {};
          if (!acc[yNum][monthName]) acc[yNum][monthName] = [];
          
          acc[yNum][monthName].push({ ...rec, dateOnly: datePart, timeOnly: timePart });
          return acc;
        }, {});
        
        data = [grouped]; // pass as single object inside array to modal
      }
      setActiveSectorData({ sector, data });
    } catch (e) {
      console.error(e);
      addToast(`Erro ao buscar dados de ${sector}`, 'error');
    }
  };

  const printAta = () => {
    setShowPrintModal(false);
    setTimeout(() => {
      window.print();
    }, 500);
  };

  // --- RENDERS ---

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: '#F8FAFC' }}>
      <style>{`
        @media print {
          .hide-on-print { display: none !important; }
          .print-only { display: block !important; }
          body { background: white; margin: 0; padding: 0; }
          .page-break { page-break-before: always; }
        }
        .print-only { display: none; }
      `}</style>

      {activeMeeting ? (
        <div className="hide-on-print" style={{ flex: 1, display: 'flex', flexDirection: 'column', background: '#0F172A', color: 'white' }}>
          {presentationStep === 'cover' ? (
            <div style={{ background: '#1E293B', color: 'white', minHeight: '85vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', borderRadius: '2rem', padding: '40px', position: 'relative' }}>
              <button onClick={() => setActiveMeeting(null)} style={{ position: 'absolute', top: '20px', left: '20px', background: 'transparent', border: 'none', color: '#94A3B8', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <ArrowLeft size={20} /> Voltar à lista
              </button>
              
              <h1 style={{ fontSize: '4rem', marginBottom: '10px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '4px', color: '#38BDF8' }}>Matriciamento</h1>
              <h2 style={{ fontSize: '2.5rem', marginTop: 0, fontWeight: 300, color: '#E2E8F0' }}>{activeMeeting.month} / {activeMeeting.year}</h2>
              
              <div style={{ marginTop: '50px', background: 'rgba(255,255,255,0.05)', padding: '20px 40px', borderRadius: '2rem', border: '1px solid rgba(255,255,255,0.1)' }}>
                <p style={{ margin: 0, fontSize: '1.2rem', color: '#94A3B8' }}><strong>Data:</strong> {new Date(activeMeeting.date).toLocaleDateString('pt-BR')}</p>
                {activeMeeting.professionals && <p style={{ margin: '10px 0 0 0', fontSize: '1.2rem', color: '#94A3B8' }}><strong>Profissionais:</strong> {activeMeeting.professionals}</p>}
              </div>

              <div style={{ marginTop: '30px', display: 'flex', gap: '15px' }}>
                {['Psicologia', 'Serviço Social', 'Nutrição', 'Enfermagem', 'Monitoria'].map(sector => {
                  const didSubmit = submissions.some(s => s.sector === sector);
                  return (
                    <div key={sector} style={{ background: didSubmit ? 'rgba(22, 163, 74, 0.2)' : 'rgba(220, 38, 38, 0.2)', padding: '8px 16px', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '8px', border: `1px solid ${didSubmit ? 'rgba(34, 197, 94, 0.5)' : 'rgba(239, 68, 68, 0.5)'}` }}>
                      {didSubmit ? <span style={{ color: '#4ADE80' }}>✓</span> : <span style={{ color: '#F87171' }}>✗</span>}
                      <span style={{ color: '#E2E8F0', fontSize: '0.9rem' }}>{sector}</span>
                    </div>
                  );
                })}
              </div>

              <button 
                onClick={() => setPresentationStep('patient')}
                style={{ marginTop: '60px', background: '#38BDF8', color: '#0F172A', border: 'none', padding: '15px 40px', fontSize: '1.5rem', borderRadius: '50px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '15px', fontWeight: 'bold', boxShadow: '0 10px 25px rgba(56, 189, 248, 0.3)' }}
              >
                Iniciar Casos Clínicos <Play fill="currentColor" size={24} />
              </button>
            </div>
          ) : (
            <div style={{ background: '#F8FAFC', minHeight: '85vh', borderRadius: '2rem', display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.1)' }}>
              <div style={{ background: '#1E293B', padding: '20px 30px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: 'white' }}>
                <div>
                  <span style={{ fontSize: '0.9rem', color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '1px' }}>Matriciamento • {activeMeeting.month}/{activeMeeting.year}</span>
                  <h2 style={{ margin: '5px 0 0 0', fontSize: '1.8rem', display: 'flex', alignItems: 'center', gap: '15px' }}>
                    <span style={{ background: '#38BDF8', color: '#0F172A', padding: '2px 10px', borderRadius: '6px', fontSize: '1.2rem' }}>{String(patients[currentPatientIndex].id).padStart(3, '0')}</span>
                    {' - '}{patients[currentPatientIndex].name}
                  </h2>
                </div>
                <button onClick={() => setPresentationStep('cover')} style={{ background: 'transparent', border: 'none', color: '#94A3B8', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <ArrowLeft size={20} /> Capa
                </button>
              </div>

              <div style={{ flex: 1, padding: '30px', display: 'flex', flexDirection: 'column', gap: '24px', overflowY: 'auto', color: '#0F172A', background: '#F5F6FA' }}>
                  
                  {/* Row 1: Sector KPIs */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '20px' }}>
                    {[
                      { name: 'Médico', icon: <Stethoscope size={24} />, val: '100%', desc: 'Atendimentos Regulares' },
                      { name: 'Psicologia', icon: <Brain size={24} />, val: '80%', desc: 'Estável' },
                      { name: 'Serviço Social', icon: <Users size={24} />, val: '70%', desc: 'Visitas Regulares' },
                      { name: 'Nutrição', icon: <Apple size={24} />, val: '85%', desc: 'Dieta Aceita' },
                      { name: 'Enfermagem', icon: <HeartPulse size={24} />, val: '90%', desc: 'Sinais Vitais OK' },
                      { name: 'Monitoria', icon: <Shield size={24} />, val: '76%', desc: 'Sem Ocorrências' }
                    ].map(sector => (
                      <div key={sector.name} onClick={() => openSectorData(sector.name, patients[currentPatientIndex].id)} style={{ background: 'white', padding: '20px', borderRadius: '2rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '15px', border: 'none', boxShadow: '0 4px 15px rgba(0,0,0,0.03)' }}>
                        <div style={{ width: '50px', height: '50px', borderRadius: '50%', border: '2px solid #E0E7FF', color: '#4F46E5', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          {sector.icon}
                        </div>
                        <div>
                          <div style={{ color: '#64748B', fontSize: '0.9rem', fontWeight: 500 }}>{sector.name}</div>
                          <div style={{ color: '#0F172A', fontSize: '1.4rem', fontWeight: 700 }}>{sector.val}</div>
                          <div style={{ color: '#94A3B8', fontSize: '0.75rem' }}>{sector.desc}</div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Row 2: Main Chart and Patient Profile */}
                  <div style={{ display: 'grid', gridTemplateColumns: '60% 40%', gap: '24px' }}>
                    
                    {/* Main Chart */}
                    <div style={{ background: 'white', padding: '24px', borderRadius: '2rem', boxShadow: '0 4px 15px rgba(0,0,0,0.03)' }}>
                      <h3 style={{ margin: '0 0 20px 0', color: '#334155', fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <Activity size={18} color="#4F46E5" /> Evolução de Sintomas (Geral)
                      </h3>
                      <div style={{ width: '100%', height: '250px' }}>
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={[
                            { name: 'Seg', val: 60 }, { name: 'Ter', val: 70 }, { name: 'Qua', val: 50 }, 
                            { name: 'Qui', val: 80 }, { name: 'Sex', val: 40 }, { name: 'Sáb', val: 70 }, { name: 'Dom', val: 60 }
                          ]}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                            <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#94A3B8', fontSize: 12 }} />
                            <YAxis axisLine={false} tickLine={false} tick={{ fill: '#94A3B8', fontSize: 12 }} />
                            <RechartsTooltip contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 15px rgba(0,0,0,0.1)' }} />
                            <Line type="monotone" dataKey="val" stroke="#10B981" strokeWidth={3} dot={{ r: 4, fill: '#10B981', strokeWidth: 2, stroke: 'white' }} activeDot={{ r: 6 }} />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    {/* Patient Profile */}
                    <div style={{ background: 'white', padding: '24px', borderRadius: '2rem', boxShadow: '0 4px 15px rgba(0,0,0,0.03)', display: 'flex', flexDirection: 'column' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                        <ChevronLeft size={20} color="#94A3B8" cursor="pointer" onClick={() => navigatePatient('prev')} />
                        <h3 style={{ margin: 0, color: '#334155', fontSize: '1.1rem' }}>Perfil do Paciente</h3>
                        <ChevronRight size={20} color="#94A3B8" cursor="pointer" onClick={() => navigatePatient('next')} />
                      </div>
                      
                      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                        <div style={{ width: '100%', height: '140px', marginBottom: '20px' }}>
                          <div style={{ fontSize: '0.85rem', color: '#64748B', marginBottom: '10px', textAlign: 'center', fontWeight: 'bold' }}>Evolução Nutricional (Peso kg)</div>
                          <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={[
                              { name: 'Sem 1', val: 72 }, { name: 'Sem 2', val: 71.5 }, { name: 'Sem 3', val: 71 },
                              { name: 'Sem 4', val: 70.8 }
                            ]}>
                              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                              <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#94A3B8', fontSize: 10 }} />
                              <YAxis axisLine={false} tickLine={false} tick={{ fill: '#94A3B8', fontSize: 10 }} domain={['dataMin - 2', 'dataMax + 2']} />
                              <RechartsTooltip contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 15px rgba(0,0,0,0.1)' }} />
                              <Line type="monotone" dataKey="val" stroke="#F59E0B" strokeWidth={3} dot={{ r: 4, fill: '#F59E0B', strokeWidth: 2, stroke: 'white' }} />
                            </LineChart>
                          </ResponsiveContainer>
                        </div>
                        <h2 style={{ margin: '0 0 5px 0', fontSize: '1.4rem', color: '#0F172A', textAlign: 'center' }}>{String(patients[currentPatientIndex].id).padStart(3, '0')} - {patients[currentPatientIndex].name}</h2>
                        
                        <div style={{ width: '100%', marginTop: '20px', background: '#F8FAFC', padding: '15px', borderRadius: '2rem' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                            <span style={{ color: '#64748B' }}>Idade</span>
                            <span style={{ fontWeight: 600, color: '#0F172A' }}>{patients[currentPatientIndex].birth_date ? Math.floor((new Date().getTime() - new Date(patients[currentPatientIndex].birth_date.split('-').reverse().join('-')).getTime()) / 31557600000) + ' anos' : 'N/I'}</span>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                            <span style={{ color: '#64748B' }}>Status</span>
                            <span style={{ fontWeight: 600, color: '#10B981' }}>{patients[currentPatientIndex].status}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Row 3: Small Charts and Form */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 2fr', gap: '24px' }}>
                    
                    {/* Nutrition Chart */}
                    <div style={{ background: 'white', padding: '24px', borderRadius: '2rem', boxShadow: '0 4px 15px rgba(0,0,0,0.03)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '15px' }}>
                        <div>
                          <div style={{ color: '#64748B', fontWeight: 500, fontSize: '1rem' }}>Nutrição (Peso)</div>
                          <div style={{ color: '#4F46E5', fontSize: '1.5rem', fontWeight: 700 }}>72.5 <span style={{ fontSize: '0.8rem', color: '#94A3B8' }}>kg</span></div>
                        </div>
                        <Apple size={20} color="#94A3B8" />
                      </div>
                      <div style={{ width: '100%', height: '120px' }}>
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={[{ name: '1', val: 70 }, { name: '2', val: 71 }, { name: '3', val: 71.5 }, { name: '4', val: 72 }, { name: '5', val: 72.5 }]}>
                            <Line type="monotone" dataKey="val" stroke="#4F46E5" strokeWidth={3} dot={{ r: 3, fill: '#4F46E5' }} />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    {/* Sugar Level / Monitoria Chart */}
                    <div style={{ background: 'white', padding: '24px', borderRadius: '2rem', boxShadow: '0 4px 15px rgba(0,0,0,0.03)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '15px' }}>
                        <div>
                          <div style={{ color: '#64748B', fontWeight: 500, fontSize: '1rem' }}>Sinais Vitais (Glicemia)</div>
                          <div style={{ color: '#0F172A', fontSize: '1.5rem', fontWeight: 700 }}>105.3 <span style={{ fontSize: '0.8rem', color: '#94A3B8' }}>mg/dl</span></div>
                        </div>
                        <TrendingUp size={20} color="#94A3B8" />
                      </div>
                      <div style={{ width: '100%', height: '120px' }}>
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={[{ name: 'A', val: 80 }, { name: 'B', val: 120 }, { name: 'C', val: 95 }, { name: 'D', val: 105 }, { name: 'E', val: 90 }, { name: 'F', val: 110 }]}>
                            <Bar dataKey="val" fill="#3B82F6" radius={[4, 4, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    {/* Decisão Multidisciplinar (Tasks style) */}
                    <div style={{ background: 'white', padding: '24px', borderRadius: '2rem', boxShadow: '0 4px 15px rgba(0,0,0,0.03)', display: 'flex', flexDirection: 'column' }}>
                      <h3 style={{ margin: '0 0 15px 0', color: '#334155', fontSize: '1.1rem' }}>Decisão Multidisciplinar (PTS)</h3>
                      <textarea 
                        className="form-input" 
                        style={{ width: '100%', flex: 1, minHeight: '80px', borderRadius: '8px', border: '1px solid #E2E8F0', padding: '12px', resize: 'none', background: '#F8FAFC' }} 
                        placeholder="Registre as definições conjuntas da equipe..."
                        value={currentDecision} 
                        onChange={e => setCurrentDecision(e.target.value)} 
                        disabled={activeMeeting?.status === 'Finalizado'}
                      />
                      <button 
                        className="saas-btn saas-btn-primary" 
                        onClick={saveDecision} 
                        disabled={activeMeeting?.status === 'Finalizado'}
                        style={{ marginTop: '15px', width: '100%', justifyContent: 'center' }}
                      >
                        Salvar Decisão
                      </button>
                    </div>

                  </div>
                </div>

              <div style={{ background: 'white', borderTop: '1px solid #E2E8F0', padding: '20px 30px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <button className="btn btn-outline" onClick={() => navigatePatient('prev')} disabled={currentPatientIndex === 0}>Anterior</button>
                <div style={{ color: '#64748B' }}>Paciente {currentPatientIndex + 1} de {patients.length}</div>
                <div style={{ display: 'flex', gap: '10px' }}>
                  {currentPatientIndex < patients.length - 1 ? (
                    <button className="btn btn-primary" onClick={() => navigatePatient('next')}>Próximo <ChevronRight size={20} /></button>
                  ) : (
                    <>
                      <button className="btn btn-primary" onClick={() => setShowPrintModal(true)} style={{ background: '#10B981' }}><Printer size={20} /> Gerar Ata</button>
                      {activeMeeting?.status !== 'Finalizado' && (
                        <button className="btn btn-primary" onClick={handleFinalize} style={{ background: '#EF4444' }}><CheckCircle size={20} /> Finalizar</button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="hide-on-print" style={{ padding: '30px' }}>
          <button className="btn btn-primary" onClick={() => setShowNewModal(true)}>Nova Reunião</button>
          <div style={{ marginTop: '20px' }}>
            {(() => {
              // Deriva Ano > Mês > Dia a partir de m.date (ISO yyyy-mm-dd), com fallback pros campos
              // m.year/m.month quando a data não vier presente, pra não sumir com reuniões antigas.
              type GroupedDay = { day: string; items: any[] };
              type GroupedMonth = { monthLabel: string; days: Record<string, GroupedDay> };
              type GroupedYear = { months: Record<string, GroupedMonth> };
              const grouped: Record<string, GroupedYear> = {};

              meetings.forEach(m => {
                let year = m.year || '—';
                let monthIdx = -1;
                let monthLabel = m.month || '—';
                let day = '—';
                if (m.date) {
                  const d = new Date(m.date + (m.date.length === 10 ? 'T00:00:00' : ''));
                  if (!isNaN(d.getTime())) {
                    year = d.getFullYear().toString();
                    monthIdx = d.getMonth();
                    monthLabel = MONTH_NAMES[monthIdx];
                    day = d.getDate().toString().padStart(2, '0');
                  }
                }
                const monthKey = monthIdx >= 0 ? monthIdx.toString().padStart(2, '0') : monthLabel;

                if (!grouped[year]) grouped[year] = { months: {} };
                if (!grouped[year].months[monthKey]) grouped[year].months[monthKey] = { monthLabel, days: {} };
                if (!grouped[year].months[monthKey].days[day]) grouped[year].months[monthKey].days[day] = { day, items: [] };
                grouped[year].months[monthKey].days[day].items.push(m);
              });

              const sortedYears = Object.keys(grouped).sort((a, b) => parseInt(b) - parseInt(a) || 0);

              if (sortedYears.length === 0) {
                return <div style={{ color: 'var(--text-muted)', marginTop: '20px' }}>Nenhuma reunião de matriciamento cadastrada.</div>;
              }

              return sortedYears.map(year => {
                const yearData = grouped[year];
                const sortedMonthKeys = Object.keys(yearData.months).sort((a, b) => b.localeCompare(a));
                const yearOpen = listExpandedYear === year;
                return (
                  <div key={year} style={{ marginBottom: '16px' }}>
                    <div
                      onClick={() => setListExpandedYear(yearOpen ? null : year)}
                      style={{ background: 'white', padding: '18px 24px', borderRadius: '2rem', boxShadow: '0 4px 15px rgba(0,0,0,0.05)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '12px' }}
                    >
                      {yearOpen ? <FolderOpen size={22} color="var(--brand-primary)" /> : <Folder size={22} color="var(--brand-primary)" />}
                      <h2 style={{ margin: 0, fontSize: '1.4rem', fontWeight: 800, color: '#253a4b' }}>{year}</h2>
                    </div>

                    {yearOpen && (
                      <div style={{ marginTop: '12px', marginLeft: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        {sortedMonthKeys.map(monthKey => {
                          const monthData = yearData.months[monthKey];
                          const monthId = `${year}-${monthKey}`;
                          const monthOpen = listExpandedMonth === monthId;
                          const sortedDays = Object.keys(monthData.days).sort((a, b) => b.localeCompare(a));
                          return (
                            <div key={monthId}>
                              <div
                                onClick={() => setListExpandedMonth(monthOpen ? null : monthId)}
                                style={{ background: 'white', padding: '14px 20px', borderRadius: '2rem', boxShadow: '0 2px 10px rgba(0,0,0,0.04)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '10px' }}
                              >
                                {monthOpen ? <FolderOpen size={18} color="#475569" /> : <Folder size={18} color="#475569" />}
                                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: '#253a4b' }}>{monthData.monthLabel}</h3>
                              </div>

                              {monthOpen && (
                                <div style={{ marginTop: '10px', marginLeft: '20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                  {sortedDays.map(day => {
                                    const dayData = monthData.days[day];
                                    const dayId = `${monthId}-${day}`;
                                    const dayOpen = listExpandedDay === dayId;
                                    return (
                                      <div key={dayId}>
                                        <div
                                          onClick={() => setListExpandedDay(dayOpen ? null : dayId)}
                                          style={{ background: '#F8FAFC', padding: '10px 16px', borderRadius: '2rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}
                                        >
                                          <span style={{ fontSize: '0.9rem', fontWeight: 600, color: '#253a4b' }}>
                                            {day !== '—' ? `Dia ${day}` : 'Sem data'}
                                          </span>
                                          <span style={{ fontSize: '0.8rem', color: '#64748B' }}>({dayData.items.length} reunião{dayData.items.length > 1 ? 'ões' : ''})</span>
                                        </div>

                                        {dayOpen && (
                                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '16px', marginTop: '10px' }}>
                                            {dayData.items.map(m => (
                                              <div key={m.id} onClick={() => startMeeting(m)} style={{ background: 'white', padding: '20px', borderRadius: '2rem', boxShadow: '0 4px 15px rgba(0,0,0,0.05)', cursor: 'pointer' }}>
                                                <h3 style={{ margin: 0, color: '#253a4b', fontWeight: 700 }}>{m.month} / {m.year}</h3>
                                                {m.date && <div style={{ color: '#64748B', fontSize: '0.85rem', marginTop: '4px' }}>{new Date(m.date).toLocaleDateString('pt-BR')}</div>}
                                                {m.professionals && <div style={{ color: '#64748B', fontSize: '0.8rem', marginTop: '6px' }}>{m.professionals}</div>}
                                                {m.status === 'Finalizado' && <div style={{ color: '#10B981', fontSize: '0.75rem', fontWeight: 700, marginTop: '6px' }}>Finalizado</div>}
                                              </div>
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              });
            })()}
          </div>
        </div>
      )}

      {showNewModal && (() => {
        const today = new Date().toISOString().split('T')[0];
        const derived = newDate ? (() => {
          const d = new Date(newDate + 'T00:00:00');
          return `${MONTH_NAMES[d.getMonth()]} / ${d.getFullYear()}`;
        })() : '—';
        const isPast = !!newDate && newDate < today;
        return (
          <div className="hide-on-print fade-in-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
            <div className="scale-in-modal" style={{ background: 'white', padding: '30px', borderRadius: '2rem', width: '500px' }}>
              <h3 style={{ marginTop: 0 }}>Agendar Novo Matriciamento</h3>

              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', marginBottom: '6px', fontWeight: 600, color: '#334155', fontSize: '0.9rem' }}>Data da Reunião</label>
                <input
                  type="date"
                  className="form-input"
                  value={newDate}
                  min={today}
                  onChange={e => setNewDate(e.target.value)}
                  style={{ width: '100%' }}
                />
                {isPast && (
                  <div style={{ color: '#DC2626', fontSize: '0.8rem', marginTop: '6px' }}>
                    A data não pode ser anterior a hoje ({new Date(today + 'T00:00:00').toLocaleDateString('pt-BR')}).
                  </div>
                )}
              </div>

              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', marginBottom: '6px', fontWeight: 600, color: '#334155', fontSize: '0.9rem' }}>Referência (Mês / Ano)</label>
                <div style={{ padding: '10px 12px', background: '#F1F5F9', borderRadius: '8px', color: '#0F172A', fontWeight: 600 }}>{derived}</div>
              </div>

              <div style={{ marginBottom: '24px' }}>
                <label style={{ display: 'block', marginBottom: '6px', fontWeight: 600, color: '#334155', fontSize: '0.9rem' }}>Profissionais Presentes</label>
                <textarea
                  className="form-input"
                  value={newProfs}
                  onChange={e => setNewProfs(e.target.value)}
                  placeholder="Ex: Dra. Ana (Psiquiatria), Psic. João, Enf. Maria..."
                  style={{ width: '100%', minHeight: '80px', resize: 'vertical' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button className="btn btn-outline" onClick={() => setShowNewModal(false)}>Cancelar</button>
                <button className="btn btn-primary" onClick={handleCreateMeeting} disabled={!newDate || isPast}>Criar Reunião</button>
              </div>
            </div>
          </div>
        );
      })()}

      {activeSectorData && (
        <div className="hide-on-print fade-in-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div className="scale-in-modal" style={{ background: 'white', padding: '30px', borderRadius: '2rem', width: '700px', maxHeight: '80vh', display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '10px' }}>
                 Dados do Setor: {activeSectorData.sector}
              </h3>
              <button onClick={() => setActiveSectorData(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer' }}><X size={24} color="#64748B" /></button>
            </div>
            <div style={{ overflowY: 'auto', flex: 1, paddingRight: '10px' }}>
               {activeSectorData.sector === 'Médico' ? (
                 (() => {
                   const groupedRecords = activeSectorData.data[0] || {};
                   const sortedYears = Object.keys(groupedRecords).sort((a, b) => parseInt(b) - parseInt(a));
                   if (sortedYears.length === 0) return <div style={{ color: 'var(--text-muted)' }}>Nenhum registro encontrado para o mês deste matriciamento.</div>;
                   
                   return sortedYears.map(year => (
                     <div key={year} style={{ marginBottom: '15px' }}>
                       <div 
                         style={{ padding: '10px', background: '#F1F5F9', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', borderRadius: '8px' }}
                         onClick={() => setExpandedYear(expandedYear === year ? null : year)}
                       >
                         {expandedYear === year ? <FolderOpen size={20} color="var(--brand-primary)" /> : <Folder size={20} color="var(--brand-primary)" />}
                         <strong style={{ fontSize: '1.1rem' }}>{year}</strong>
                       </div>
                       {expandedYear === year && (
                         <div style={{ padding: '10px 0', borderTop: '1px solid var(--border)' }}>
                           {Object.keys(groupedRecords[year]).map(month => (
                             <div key={month} style={{ marginLeft: '15px', borderLeft: '2px solid #E2E8F0', paddingLeft: '15px', marginBottom: '10px' }}>
                               <div 
                                 style={{ padding: '10px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', borderRadius: '6px', background: expandedMonth === `${year}-${month}` ? '#F8FAFC' : 'transparent' }}
                                 onClick={() => setExpandedMonth(expandedMonth === `${year}-${month}` ? null : `${year}-${month}`)}
                               >
                                 {expandedMonth === `${year}-${month}` ? <FolderOpen size={18} color="var(--text-muted)" /> : <Folder size={18} color="var(--text-muted)" />}
                                 <strong>{month}</strong>
                               </div>
                               {expandedMonth === `${year}-${month}` && (
                                 <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '10px', marginLeft: '15px' }}>
                                   {groupedRecords[year][month].map((rec: any) => {
                                      const isEmergency = rec.type === 'Urgência';
                                      const borderColor = isEmergency ? '#FCA5A5' : 'var(--border)';
                                      const bgColor = isEmergency ? '#FEF2F2' : '#FFFFFF';
                                      const textColor = isEmergency ? '#DC2626' : 'inherit';
                                      
                                      const parsedPrescription = (() => {
                                        try { return typeof rec.prescription === 'string' ? JSON.parse(rec.prescription) : (rec.prescription || []); } 
                                        catch(e) { return []; }
                                      })();

                                      return (
                                        <div key={rec.id} style={{ border: `1px solid ${borderColor}`, borderRadius: '8px', overflow: 'hidden', background: bgColor }}>
                                          <div 
                                            style={{ padding: '12px 15px', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                                            onClick={() => setExpandedRecord(expandedRecord === rec.id ? null : rec.id)}
                                          >
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                              {isEmergency ? <AlertTriangle size={16} color="#DC2626" /> : <FileText size={16} color="var(--text-muted)" />}
                                              <strong style={{ color: textColor }}>{rec.dateOnly}</strong>
                                              {isEmergency && <span style={{ fontSize: '0.8rem', color: '#DC2626', fontWeight: 'bold' }}>(Urgência)</span>}
                                            </div>
                                            <span style={{ color: isEmergency ? '#DC2626' : 'var(--brand-primary)', fontSize: '0.9rem' }}>
                                              {expandedRecord === rec.id ? 'Ocultar' : 'Ver Detalhes'}
                                            </span>
                                          </div>
                                          {expandedRecord === rec.id && (
                                            <div style={{ padding: '20px', borderTop: `1px solid ${borderColor}`, background: '#FFF' }}>
                                              {rec.complaint && (
                                                <div style={{ marginBottom: '15px' }}>
                                                  <strong style={{ color: 'var(--text-muted)' }}>Ouvida do Paciente:</strong>
                                                  <p style={{ marginTop: '5px' }}>{rec.complaint}</p>
                                                </div>
                                              )}
                                              {rec.cid && (
                                                <div style={{ marginBottom: '15px' }}>
                                                  <strong style={{ color: 'var(--text-muted)' }}>Alteração de CID:</strong>
                                                  <p style={{ marginTop: '5px' }}>{rec.cid}</p>
                                                </div>
                                              )}
                                              {parsedPrescription.length > 0 && (
                                                <div>
                                                  <strong style={{ color: 'var(--text-muted)' }}>Receituário/Medicações:</strong>
                                                  <ul style={{ marginTop: '10px', paddingLeft: '20px' }}>
                                                    {parsedPrescription.filter((p: any) => p.medicine).map((p: any, idx: number) => (
                                                      <li key={idx} style={{ marginBottom: '5px' }}>
                                                        <strong>{p.medicine}</strong> - Posologia: {p.m || '0'} - {p.t || '0'} - {p.n || '0'}
                                                        {p.obs && <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: '2px' }}>Anotações: {p.obs}</div>}
                                                      </li>
                                                    ))}
                                                  </ul>
                                                </div>
                                              )}
                                              {rec.exams && (
                                                <div style={{ marginTop: '15px' }}>
                                                  <strong style={{ color: 'var(--text-muted)' }}>Solicitação de Exames:</strong>
                                                  <p style={{ marginTop: '5px', whiteSpace: 'pre-wrap' }}>{rec.exams}</p>
                                                </div>
                                              )}
                                              {rec.notes && (
                                                <div style={{ marginTop: '15px' }}>
                                                  <strong style={{ color: 'var(--text-muted)' }}>Anotações Antigas/Gerais:</strong>
                                                  <p style={{ marginTop: '5px', whiteSpace: 'pre-wrap' }}>{rec.notes}</p>
                                                </div>
                                              )}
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
                   ));
                 })()
               ) : (
                 <div style={{ color: 'var(--text-muted)' }}>
                   {activeSectorData.data.length > 0 ? (
                     <pre style={{ whiteSpace: 'pre-wrap', wordWrap: 'break-word', fontFamily: 'inherit', margin: 0, fontSize: '0.9rem' }}>
                       {JSON.stringify(activeSectorData.data, null, 2)}
                     </pre>
                   ) : (
                     'Nenhum dado encontrado para este setor.'
                   )}
                 </div>
               )}
            </div>
          </div>
        </div>
      )}

      {showPrintModal && (
        <div className="hide-on-print fade-in-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2000 }}>
          <div className="scale-in-modal" style={{ background: 'white', padding: '30px', borderRadius: '2rem', width: '600px' }}>
            <h3>Dados para Assinatura (Ata)</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {[
                { key: 'direcao', label: 'Direção / Coordenação', regLabel: 'CRM/Outro' },
                { key: 'psicologia', label: 'Psicologia', regLabel: 'CRP' },
                { key: 'servicoSocial', label: 'Serviço Social', regLabel: 'CRESS' },
                { key: 'nutricao', label: 'Nutrição', regLabel: 'CRN' },
                { key: 'enfermagem', label: 'Enfermagem', regLabel: 'COREN' },
                { key: 'monitoria', label: 'Monitoria', regLabel: 'Matrícula' },
              ].map(field => (
                <div key={field.key} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px' }}>
                  <div>
                    <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold' }}>{field.label} (Nome)</label>
                    <input type="text" className="form-input" value={signatures[field.key].nome} onChange={e => setSignatures({...signatures, [field.key]: {...signatures[field.key], nome: e.target.value}})} />
                  </div>
                  <div>
                    <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold' }}>{field.regLabel}</label>
                    <input type="text" className="form-input" value={signatures[field.key].reg} onChange={e => setSignatures({...signatures, [field.key]: {...signatures[field.key], reg: e.target.value}})} />
                  </div>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '30px' }}>
              <button className="btn btn-outline" onClick={() => setShowPrintModal(false)}>Cancelar</button>
              <button className="btn btn-primary" onClick={printAta} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Printer size={18} /> Imprimir Ata
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DOCUMENTO PARA IMPRESSÃO (Ata) */}
      <div className="print-only" style={{ padding: '40px', fontFamily: 'serif', color: 'black' }}>
        <div style={{ textAlign: 'center', marginBottom: '40px', borderBottom: '2px solid black', paddingBottom: '20px' }}>
          <h1 style={{ margin: 0, textTransform: 'uppercase', fontSize: '24px' }}>Ata de Reunião de Matriciamento</h1>
          <h2 style={{ margin: '10px 0 0 0', fontWeight: 'normal', fontSize: '18px' }}>
            {activeMeeting?.month} / {activeMeeting?.year}
          </h2>
          <p style={{ margin: '5px 0 0 0' }}>Data da Reunião: {activeMeeting ? new Date(activeMeeting.date).toLocaleDateString('pt-BR') : ''}</p>
        </div>

        <div style={{ marginBottom: '40px' }}>
          <h3>1. Profissionais Presentes (Registro Inicial)</h3>
          <p>{activeMeeting?.professionals}</p>
        </div>

        <div style={{ marginBottom: '40px' }}>
          <h3>2. Discussão de Casos e Decisões (PTS)</h3>
          {patients.map((p: any, i: number) => {
            const dec = decisions.find(d => d.patient_id === p.id);
            return (
              <div key={p.id} style={{ marginBottom: '30px', padding: '15px', border: '1px solid #ccc', borderRadius: '8px' }}>
                <h4 style={{ margin: '0 0 10px 0', fontSize: '18px' }}>
                  {i + 1}. Paciente: {p.name} (Prontuário: {String(p.id).padStart(3, '0')})
                </h4>
                <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>
                  <strong>Decisão Multidisciplinar: </strong>
                  {dec ? dec.decision_text : 'Nenhuma decisão registrada nesta reunião.'}
                </p>
              </div>
            );
          })}
        </div>

        {/* Quebra de Página para Assinaturas */}
        <div className="page-break" style={{ paddingTop: '40px' }}>
          <h3 style={{ textAlign: 'center', marginBottom: '60px' }}>Folha de Assinaturas</h3>
          <p style={{ textAlign: 'center', marginBottom: '80px' }}>Atestamos a veracidade das decisões tomadas nesta reunião de Matriciamento.</p>
          
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '60px', rowGap: '80px', padding: '0 40px' }}>
            {[
              { key: 'direcao', label: 'Direção / Coordenação' },
              { key: 'psicologia', label: 'Psicologia' },
              { key: 'servicoSocial', label: 'Serviço Social' },
              { key: 'nutricao', label: 'Nutrição' },
              { key: 'enfermagem', label: 'Enfermagem' },
              { key: 'monitoria', label: 'Monitoria' },
            ].map(field => (
              <div key={field.key} style={{ textAlign: 'center' }}>
                <div style={{ borderBottom: '1px solid black', width: '100%', marginBottom: '10px' }}></div>
                <div style={{ fontWeight: 'bold' }}>{signatures[field.key as keyof typeof signatures].nome || '________________________________'}</div>
                <div style={{ fontSize: '14px' }}>{field.label}</div>
                <div style={{ fontSize: '14px' }}>
                  {signatures[field.key as keyof typeof signatures].reg ? `Registro: ${signatures[field.key as keyof typeof signatures].reg}` : 'Registro: ____________'}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

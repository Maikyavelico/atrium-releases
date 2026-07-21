import React, { useState, useEffect } from 'react';
import { formatPhone, formatCPF, formatCEP, formatCNPJ, formatRG } from '../../utils/formatters';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronLeft, FolderOpen, PhoneCall, FileText, CheckCircle, AlertTriangle, Printer, PhoneOff, Calendar, Save, Plus, Shield } from 'lucide-react';
import { useToast } from '../../components/ToastContext';
import { MatriciamentoAlert } from '../../components/MatriciamentoAlert';
import { getIpc } from '../../utils/ipc';
import { PatientProfileHeader } from '../../components/PatientProfileHeader';

const formatId = (id: number) => String(id).padStart(3, '0');

interface ServicoSocialProps {
  onBack: () => void;
}

export const ServicoSocial = ({ onBack }: ServicoSocialProps) => {
  const { addToast } = useToast();
  const [patients, setPatients] = useState<any[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<any>(null);
  
  // Tabs: documentacao, ligacoes, exames
  const [activeTab, setActiveTab] = useState<'documentacao' | 'ligacoes' | 'exames' | 'saidas'>('documentacao');
  const [patientRessoc, setPatientRessoc] = useState<any[]>([]);
  const [demandasFamilia, setDemandasFamilia] = useState<any[]>([]);

  const fetchDemandasFamilia = async () => {
    const ipc = getIpc(); if (!ipc) return;
    try {
      const d = await ipc.invoke('get-farm-demandas', { tipo_demanda: 'SOLICITACAO_FAMILIA', status: 'PENDENTE' });
      setDemandasFamilia(d || []);
    } catch (e) { console.error(e); }
  };
  useEffect(() => { fetchDemandasFamilia(); }, []);

  const resolverDemandaFamilia = async (id: number) => {
    const ipc = getIpc(); if (!ipc) return;
    try { await ipc.invoke('resolve-farm-demanda', { id }); addToast('Solicitação marcada como resolvida.', 'success'); fetchDemandasFamilia(); }
    catch (e: any) { addToast(e?.message || 'Erro ao resolver.', 'error'); }
  };
  
  const fetchRessoc = async () => {
    const ipc = getIpc();
    if (ipc && selectedPatient) {
      try {
        const res = await ipc.invoke('get-ressocializacoes', selectedPatient.id);
        setPatientRessoc(res);
      } catch (e) {
        console.error(e);
      }
    }
  };

  useEffect(() => {
    if (selectedPatient && activeTab === 'saidas') {
      fetchRessoc();
    }
  }, [selectedPatient, activeTab]);

  const groupRessocByYearMonthDay = () => {
    const grouped: any = {};
    patientRessoc.forEach(r => {
      const d = new Date(r.data_saida);
      const year = d.getFullYear();
      const month = d.toLocaleString('pt-BR', { month: 'long' });
      const day = d.getDate().toString().padStart(2, '0');
      
      if (!grouped[year]) grouped[year] = {};
      if (!grouped[year][month]) grouped[year][month] = {};
      if (!grouped[year][month][day]) grouped[year][month][day] = [];
      
      grouped[year][month][day].push(r);
    });
    return grouped;
  };

  const handleReprintRessoc = (record: any) => {
    if (record.form_data) {
      try {
        const parsed = JSON.parse(record.form_data);
        setRessocFormData(parsed);
        setShowRessocModal(true);
      } catch (e) {
        addToast('Erro ao ler dados da saída', 'error');
      }
    } else {
      addToast('Dados do formulário não encontrados para este registro', 'error');
    }
  };

  const [showRessocModal, setShowRessocModal] = useState(false);
  const [clinicaData, setClinicaData] = useState<any>(null);
  const [ressocFormData, setRessocFormData] = useState({
    solicitanteNome: '', solicitanteCpf: '', solicitanteCep: '', solicitanteLogradouro: '',
    solicitanteNumero: '', solicitanteBairro: '', solicitanteCidade: '', solicitanteEstado: '',
    vinculo: '', dataSaida: '', dataRetorno: '', motivoSaida: '', tipoSaida: 'Saída Terapêutica',
    assistenteSocialNome: ''
  });
  const [showAddContactForm, setShowAddContactForm] = useState(false);

  const formatPhone = (value: string) => {
    if (!value) return '';
    let v = value.replace(/\D/g, '');
    if (v.length > 11) v = v.slice(0, 11);
    
    if (v.length === 11) {
      return v.replace(/(\d{2})(\d{1})(\d{4})(\d{4})/, '($1) $2 $3-$4');
    } else if (v.length === 10) {
      return v.replace(/(\d{2})(\d{4})(\d{4})/, '($1) $2-$3');
    } else if (v.length > 6) {
      if (v.length > 2 && v[2] === '9') {
        return v.replace(/(\d{2})(\d{1})(\d{4})(\d{0,4})/, '($1) $2 $3-$4').replace(/-$/, '');
      } else {
        return v.replace(/(\d{2})(\d{4})(\d{0,4})/, '($1) $2-$3').replace(/-$/, '');
      }
    } else if (v.length > 2) {
      if (v[2] === '9') {
         return v.replace(/(\d{2})(\d{1})(\d{0,4})/, '($1) $2 $3').trim();
      } else {
         return v.replace(/(\d{2})(\d{0,4})/, '($1) $2');
      }
    } else if (v.length > 0) {
      return v.replace(/(\d*)/, '($1');
    }
    return v;
  };

  // Estado: Documentação
  const [docRg, setDocRg] = useState('Pendente');
  const [docCpf, setDocCpf] = useState('Pendente');
  const [docSus, setDocSus] = useState('Pendente');
  const [docPlan, setDocPlan] = useState('Pendente');
  const [pendingIssues, setPendingIssues] = useState('');

  // Estado: Ligações
  const [contacts, setContacts] = useState<any[]>([]);
  const [newContact, setNewContact] = useState({ name: '', relationship: '', phone: '' });
  const [calls, setCalls] = useState<any[]>([]);
  const [newCall, setNewCall] = useState({ contact_id: '', summary: '' });
  
  // Timer de Ligação
  const [callActive, setCallActive] = useState(false);
  const [callTimeProgress, setCallTimeProgress] = useState(0);

  useEffect(() => {
    let timer: any;
    if (callActive) {
      timer = setInterval(() => {
        setCallTimeProgress(prev => prev + 1);
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [callActive]);

  const formatProgressTime = (secs: number) => {
    const m = Math.floor(secs / 60).toString().padStart(2, '0');
    const s = (secs % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  const handleStartCallTimer = () => {
    setCallActive(true);
    setCallTimeProgress(0);
  };

  // Estado: Exames
  const [exams, setExams] = useState<any[]>([]);

  useEffect(() => {
    fetchPatients();
    fetchClinicaData();
  }, []);

  useEffect(() => {
    if (selectedPatient) {
      fetchDocuments();
      fetchContacts();
      fetchCalls();
      fetchExams();
    }
  }, [selectedPatient, activeTab]);

  const fetchClinicaData = async () => {
    const ipc = getIpc();
    if (ipc) {
      const data = await ipc.invoke('get-clinica-dados');
      if (data) setClinicaData(data);
    }
  };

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

  const fetchDocuments = async () => {
    const ipc = getIpc();
    if (ipc && selectedPatient) {
      try {
        const data = await ipc.invoke('get-social-documents', { patient_id: selectedPatient.id });
        if (data) {
          setDocRg(data.rg_status);
          setDocCpf(data.cpf_status);
          setDocSus(data.sus_status);
          setDocPlan(data.health_plan_status);
          setPendingIssues(data.pending_issues || '');
        } else {
          setDocRg('Pendente');
          setDocCpf('Pendente');
          setDocSus('Pendente');
          setDocPlan('Pendente');
          setPendingIssues('');
        }
      } catch (err) { console.error(err); }
    }
  };

  const fetchContacts = async () => {
    const ipc = getIpc();
    if (ipc && selectedPatient) {
      try {
        const data = await ipc.invoke('get-social-contacts', { patient_id: selectedPatient.id });
        setContacts(data || []);
      } catch (err) { console.error(err); }
    }
  };

  const fetchCalls = async () => {
    const ipc = getIpc();
    if (ipc && selectedPatient) {
      try {
        const data = await ipc.invoke('get-social-calls', { patient_id: selectedPatient.id });
        setCalls(data || []);
      } catch (err) { console.error(err); }
    }
  };

  const fetchExams = async () => {
    const ipc = getIpc();
    if (ipc && selectedPatient) {
      try {
        const data = await ipc.invoke('get-medical-exams', { patient_id: selectedPatient.id });
        setExams(data || []);
      } catch (err) { console.error(err); }
    }
  };

  const handleSaveDocuments = async () => {
    const ipc = getIpc();
    if (ipc && selectedPatient) {
      try {
        await ipc.invoke('save-social-documents', {
          patient_id: selectedPatient.id,
          rg_status: docRg,
          cpf_status: docCpf,
          sus_status: docSus,
          health_plan_status: docPlan,
          pending_issues: pendingIssues
        });
        addToast('Documentação atualizada!', 'success');
      } catch (err) { addToast('Erro ao salvar documentos.', 'error'); }
    }
  };

  const handleAddContact = async () => {
    if (!newContact.name || !newContact.phone || !newContact.relationship) {
      addToast('Preencha nome, grau de parentesco e telefone.', 'error');
      return;
    }
    const ipc = getIpc();
    if (ipc && selectedPatient) {
      try {
        await ipc.invoke('save-social-contact', {
          patient_id: selectedPatient.id,
          name: newContact.name,
          relationship: newContact.relationship,
          phone: newContact.phone
        });
        setNewContact({ name: '', relationship: '', phone: '' });
        setShowAddContactForm(false);
        fetchContacts();
        addToast('Contato autorizado salvo!', 'success');
      } catch (err) { addToast('Erro ao salvar contato.', 'error'); }
    }
  };

  const handleSaveCall = async (isBadBehavior = false) => {
    if (!newCall.contact_id && !isBadBehavior) {
      addToast('Selecione o contato da ligação.', 'error');
      return;
    }
    const ipc = getIpc();
    if (ipc && selectedPatient) {
      try {
        const status = isBadBehavior ? 'Encerrada - Mau Comportamento' : 'Realizada';
        const summary = isBadBehavior ? 'Ligação encerrada devido a mau comportamento/ameaças. Alerta para monitoria gerado.' : newCall.summary;
        
        await ipc.invoke('save-social-call', {
          patient_id: selectedPatient.id,
          date: new Date().toISOString(),
          contact_id: newCall.contact_id || null,
          status: status,
          summary: summary,
          author: 'SS Assistente'
        });

        if (isBadBehavior) {
          await ipc.invoke('add-nursing-alert', {
            message: `Ligação com o paciente ${selectedPatient.name} foi encerrada pelo Serviço Social por mau comportamento/ameaças do contato.`,
            target_sector: 'Monitoria',
            author: 'Serviço Social'
          });
          await ipc.invoke('emit-emergencia-social', {
            patient_name: selectedPatient.name,
            patient_code: formatId(selectedPatient.id),
            origem: 'Interrompido no Serviço Social durante ligação familiar.'
          });
        }

        setNewCall({ contact_id: '', summary: '' });
        setCallActive(false);
        setCallTimeProgress(0);
        fetchCalls();
        addToast(`Registro salvo: ${status}`, isBadBehavior ? 'warning' : 'success');
      } catch (err) { addToast('Erro ao registrar ligação.', 'error'); }
    }
  };

  const handlePrintDossie = () => {
    const style = document.createElement('style');
    style.id = 'dossie-print-style';
    style.innerHTML = `@media print { body * { visibility: hidden !important; } #dossie-doc, #dossie-doc * { visibility: visible !important; } #dossie-doc { position: absolute !important; left: 0 !important; top: 0 !important; } }`;
    document.head.appendChild(style);
    window.print();
    setTimeout(() => { const el = document.getElementById('dossie-print-style'); if (el) el.remove(); }, 800);
  };

  const handleUpdateExam = async (id: number, status: string, scheduled_date: string) => {
    const ipc = getIpc();
    if (ipc) {
      try {
        await ipc.invoke('update-medical-exam', { id, status, scheduled_date });
        fetchExams();
        addToast('Status do exame atualizado.', 'success');
      } catch (err) { addToast('Erro ao atualizar exame.', 'error'); }
    }
  };

  const outDate = ressocFormData.dataSaida ? new Date(ressocFormData.dataSaida) : new Date();
  const retDate = ressocFormData.dataRetorno ? new Date(ressocFormData.dataRetorno) : new Date();
  const diffTime = Math.abs(retDate.getTime() - outDate.getTime());
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) || 1;
  const daysArray = Array.from({length: diffDays}, (_, i) => { const d = new Date(outDate); d.setDate(d.getDate() + i); return d; });
  const formatDateOnly = (d: Date) => d.toLocaleDateString('pt-BR');
  const formatTimeOnly = (d: Date) => d.toLocaleTimeString('pt-BR', {hour: '2-digit', minute:'2-digit'});
  const meses = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const dataHojeTexto = `${outDate.getDate()} de ${meses[outDate.getMonth()]} de ${outDate.getFullYear()}`;
  const clinicaNome = clinicaData?.nome || '________________________';
  const responsavelAdmin = clinicaData?.responsavel_admin || '________________________';
  const clinicaCidade = clinicaData?.endereco?.split(',')[3]?.trim() || 'Cidade';

  const setRessocField = (field: string, value: string) => setRessocFormData(prev => ({ ...prev, [field]: value }));

  const printRessoc = () => {
    // Imprime apenas o documento off-screen (#ressoc-doc), sem conflitar com outros fluxos de impressão
    const style = document.createElement('style');
    style.id = 'ressoc-print-style';
    style.innerHTML = `@media print { body * { visibility: hidden !important; } #ressoc-doc, #ressoc-doc * { visibility: visible !important; } #ressoc-doc { position: absolute !important; left: 0 !important; top: 0 !important; } }`;
    document.head.appendChild(style);
    window.print();
    setTimeout(() => { const el = document.getElementById('ressoc-print-style'); if (el) el.remove(); }, 800);
  };

  const handleSaveRessoc = async (thenPrint: boolean) => {
    if (!selectedPatient) return;
    if (!ressocFormData.dataSaida || !ressocFormData.dataRetorno) {
      addToast('Informe as datas de saída e retorno.', 'error');
      return;
    }
    const ipc = getIpc();
    if (ipc) {
      try {
        await ipc.invoke('add-ressocializacao', {
          patient_id: selectedPatient.id,
          tipo: ressocFormData.tipoSaida,
          data_saida: ressocFormData.dataSaida,
          data_retorno: ressocFormData.dataRetorno,
          responsavel_nome: ressocFormData.solicitanteNome,
          motivo: ressocFormData.motivoSaida,
          form_data: JSON.stringify(ressocFormData),
        });
        addToast('Saída / ressocialização registrada com sucesso!', 'success');
        fetchRessoc();
        if (thenPrint) {
          printRessoc();
        } else {
          setShowRessocModal(false);
        }
      } catch (e) {
        console.error(e);
        addToast('Erro ao registrar saída.', 'error');
      }
    }
  };

  return (
    <div style={{ display: 'flex', height: '100%', background: '#F8FAFC' }}>
      
      {/* SIDEBAR: Lista de Pacientes */}
      {!selectedPatient && (
        <div style={{ width: '300px', background: 'white', borderRight: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column' }} className="hide-on-print">
          <div style={{ padding: '30px', borderBottom: '1px solid #E2E8F0', display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button className="btn btn-outline" onClick={onBack} style={{ padding: '6px' }}><ChevronLeft size={20} /></button>
          <h2 style={{ margin: 0, fontSize: '1.2rem', color: '#1E293B', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FolderOpen size={20} color="#8B5CF6" /> Serviço Social
          </h2>
        </div>
        
        <div style={{ flex: 1, overflowY: 'auto', padding: '10px' }}>
          {patients.length === 0 ? (
            <p style={{ textAlign: 'center', color: '#94A3B8', marginTop: '20px' }}>Nenhum paciente internado.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {patients.map(p => (
                <div 
                  key={p.id} 
                  onClick={() => setSelectedPatient(p)}
                  style={{ 
                    padding: '12px 15px', 
                    background: selectedPatient?.id === p.id ? '#8B5CF6' : 'white', 
                    color: selectedPatient?.id === p.id ? 'white' : '#1E293B',
                    border: '1px solid',
                    borderColor: selectedPatient?.id === p.id ? '#8B5CF6' : '#E2E8F0',
                    borderRadius: '8px', 
                    cursor: 'pointer',
                    transition: 'all 0.2s',
                    fontWeight: selectedPatient?.id === p.id ? 'bold' : 'normal',
                    boxShadow: selectedPatient?.id === p.id ? '0 4px 6px rgba(139, 92, 246, 0.3)' : 'none'
                  }}
                >
                  <div style={{ fontSize: '1.1rem' }}><strong>{String(p.id).padStart(3, '0')} - {p.name}</strong></div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      )}

      {/* ÁREA PRINCIPAL */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '30px' }} className="hide-on-print">
        
        <MatriciamentoAlert sector="Serviço Social" />

        {/* Painel inicial: Solicitações à Família (demandas de medicamento roteadas pelo Médico) */}
        {!selectedPatient && (
          <div style={{ background: 'white', border: '1px solid #E2E8F0', borderRadius: '2rem', padding: '20px', marginBottom: '20px', boxShadow: 'var(--glass-shadow-soft)' }}>
            <h3 style={{ marginTop: 0, color: '#1E293B', display: 'flex', alignItems: 'center', gap: 8 }}>
              <PhoneCall color="#8B5CF6" size={20} /> Solicitações à Família
              {demandasFamilia.length > 0 && <span style={{ background: '#8B5CF6', color: 'white', borderRadius: 12, padding: '1px 10px', fontSize: '0.8rem' }}>{demandasFamilia.length}</span>}
            </h3>
            <p style={{ color: '#64748B', marginTop: 0, fontSize: '0.85rem' }}>Medicamentos que a família deve fornecer (não-psiquiátricos / doença pré-existente). Contate os responsáveis.</p>
            {demandasFamilia.length === 0 ? (
              <p style={{ color: '#94A3B8', textAlign: 'center', padding: '16px' }}>Nenhuma solicitação pendente.</p>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ background: '#F8FAFC', textAlign: 'left' }}>
                    {['Data', 'Paciente', 'Medicamento', 'Ação'].map(h => <th key={h} style={{ padding: '10px 12px', fontSize: '0.8rem', color: '#64748B', borderBottom: '1px solid #E2E8F0' }}>{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {demandasFamilia.map(d => {
                    const p = patients.find(x => x.id === d.patient_id);
                    return (
                      <tr key={d.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                        <td style={{ padding: '10px 12px', fontSize: '0.85rem', color: '#475569' }}>{d.created_at}</td>
                        <td style={{ padding: '10px 12px' }}>
                          <strong>{d.patient_name || `#${d.patient_id}`}</strong>
                          {p?.resp_name && <div style={{ fontSize: '0.78rem', color: '#64748B' }}>Resp.: {p.resp_name} · {formatPhone(p.resp_phone || '')}</div>}
                        </td>
                        <td style={{ padding: '10px 12px' }}>{d.medicamento_solicitado}</td>
                        <td style={{ padding: '10px 12px' }}>
                          <button onClick={() => resolverDemandaFamilia(d.id)} style={{ background: '#10B981', color: 'white', border: 'none', padding: '5px 12px', borderRadius: 6, cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600 }}>Resolvido</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {selectedPatient ? (
          <>
            <PatientProfileHeader
              name={selectedPatient?.name || ''}
              photoBase64={selectedPatient?.photo_base64}
              subtitle={`Leito: ${selectedPatient.bed_number || 'N/I'} | Data de Nascimento: ${selectedPatient.birth_date ? new Date(selectedPatient.birth_date).toLocaleDateString('pt-BR') : 'Não informada'}`}
              badges={[{ label: 'Serviço Social', icon: <FolderOpen size={14} />, background: '#EDE9FE', color: '#6D28D9' }]}
            />

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '30px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
                <button
                  className="btn btn-outline"
                  onClick={() => setSelectedPatient(null)}
                  style={{ padding: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'white' }}
                  title="Voltar à lista"
                >
                  <ChevronLeft size={24} color="#64748B" />
                </button>
                <div>
                  <h1 style={{ margin: 0, color: '#1E293B', fontSize: '1.8rem', display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span><strong>{selectedPatient?.name}</strong></span>
                  </h1>
                  <p style={{ color: '#64748B', margin: '5px 0 0 0' }}>Gestão de Pendências Sociais, Ligações e Logística</p>
                </div>
              </div>

              <div style={{ display: 'flex', background: '#F1F5F9', padding: '4px', borderRadius: '8px', overflowX: 'auto', marginBottom: '20px' }}>
                <button onClick={() => setActiveTab('documentacao')} style={{ padding: '8px 16px', borderRadius: '6px', border: 'none', background: activeTab === 'documentacao' ? '#8B5CF6' : 'transparent', color: activeTab === 'documentacao' ? 'white' : '#64748B', cursor: 'pointer', fontWeight: activeTab === 'documentacao' ? 'bold' : 'normal', whiteSpace: 'nowrap' }}>Documentação</button>
                <button onClick={() => setActiveTab('ligacoes')} style={{ padding: '8px 16px', borderRadius: '6px', border: 'none', background: activeTab === 'ligacoes' ? '#8B5CF6' : 'transparent', color: activeTab === 'ligacoes' ? 'white' : '#64748B', cursor: 'pointer', fontWeight: activeTab === 'ligacoes' ? 'bold' : 'normal', whiteSpace: 'nowrap' }}>Ligações</button>
                <button onClick={() => setActiveTab('exames')} style={{ padding: '8px 16px', borderRadius: '6px', border: 'none', background: activeTab === 'exames' ? '#8B5CF6' : 'transparent', color: activeTab === 'exames' ? 'white' : '#64748B', cursor: 'pointer', fontWeight: activeTab === 'exames' ? 'bold' : 'normal', whiteSpace: 'nowrap' }}>Logística de Exames</button>
                <button onClick={() => setActiveTab('saidas')} style={{ padding: '8px 16px', borderRadius: '6px', border: 'none', background: activeTab === 'saidas' ? '#8B5CF6' : 'transparent', color: activeTab === 'saidas' ? 'white' : '#64748B', cursor: 'pointer', fontWeight: activeTab === 'saidas' ? 'bold' : 'normal', whiteSpace: 'nowrap' }}>Última Saída</button>
                
              </div>
            </div>

            {/* TAB: DOCUMENTAÇÃO */}
            {activeTab === 'documentacao' && (
              <div style={{ background: 'white', padding: '30px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '25px', borderBottom: '1px solid #E2E8F0', paddingBottom: '15px' }}>
                  <h3 style={{ margin: 0, color: '#1E293B' }}>Checklist Documental</h3>
                  <div style={{ display: 'flex', gap: '10px' }}>
                    <button className="btn" onClick={() => {
                      if (selectedPatient) {
                        setRessocFormData(prev => ({
                          ...prev,
                          solicitanteNome: selectedPatient.resp_name || '',
                          solicitanteCpf: selectedPatient.resp_cpf || '',
                          solicitanteCep: selectedPatient.resp_cep || '',
                          solicitanteLogradouro: selectedPatient.resp_street || '',
                          solicitanteNumero: selectedPatient.resp_number || '',
                          solicitanteBairro: selectedPatient.resp_neighborhood || '',
                          solicitanteCidade: selectedPatient.resp_city || '',
                          solicitanteEstado: selectedPatient.resp_state || '',
                        }));
                      }
                      setShowRessocModal(true);
                    }} style={{ background: '#F97316', color: 'white', display: 'flex', alignItems: 'center', gap: '8px', border: 'none' }}>
                      <FileText size={18} /> Ressocialização
                    </button>
                    <button className="btn" onClick={handlePrintDossie} style={{ background: '#1E293B', color: 'white', display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <Printer size={18} /> Documentação para Translado
                    </button>
                  </div>
                </div>
                
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px', marginBottom: '30px' }}>
                  <div className="form-group">
                    <label className="form-label">RG / Identidade</label>
                    <select className="form-control" value={docRg} onChange={e => setDocRg(e.target.value)} style={{ background: docRg === 'Arquivado' ? '#D1FAE5' : '#FEE2E2', color: docRg === 'Arquivado' ? '#065F46' : '#991B1B' }}>
                      <option value="Pendente">Pendente / Não Entregue</option>
                      <option value="Arquivado">Arquivado na Clínica</option>
                      <option value="Com Paciente">Com o Paciente</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">CPF</label>
                    <select className="form-control" value={docCpf} onChange={e => setDocCpf(e.target.value)} style={{ background: docCpf === 'Arquivado' ? '#D1FAE5' : '#FEE2E2', color: docCpf === 'Arquivado' ? '#065F46' : '#991B1B' }}>
                      <option value="Pendente">Pendente / Não Entregue</option>
                      <option value="Arquivado">Arquivado na Clínica</option>
                      <option value="Com Paciente">Com o Paciente</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Cartão do SUS</label>
                    <select className="form-control" value={docSus} onChange={e => setDocSus(e.target.value)} style={{ background: docSus === 'Arquivado' ? '#D1FAE5' : '#FEE2E2', color: docSus === 'Arquivado' ? '#065F46' : '#991B1B' }}>
                      <option value="Pendente">Pendente / Não Entregue</option>
                      <option value="Arquivado">Arquivado na Clínica</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Carteirinha Plano de Saúde</label>
                    {selectedPatient.modality === 'Plano de Saúde' || selectedPatient.health_plan ? (
                      <div style={{ background: '#D1FAE5', color: '#065F46', padding: '10px', borderRadius: '6px', fontSize: '0.9rem', border: '1px solid #10B981' }}>
                        <strong>{selectedPatient.health_plan}</strong><br/>
                        Nº: {selectedPatient.health_plan_card || 'Não informado'}
                      </div>
                    ) : (
                      <select className="form-control" value={docPlan} onChange={e => setDocPlan(e.target.value)} style={{ background: docPlan === 'Arquivado' ? '#D1FAE5' : '#F1F5F9', color: docPlan === 'Arquivado' ? '#065F46' : '#1E293B' }}>
                        <option value="Pendente">Pendente / Não Possui</option>
                        <option value="Arquivado">Arquivado na Clínica</option>
                      </select>
                    )}
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">Quadro de Pendências (INSS, Alvarás, Boletins de Ocorrência)</label>
                  <textarea 
                    className="form-control" 
                    rows={4} 
                    value={pendingIssues}
                    onChange={e => setPendingIssues(e.target.value)}
                    placeholder="Anote aqui necessidades de emissão de 2ª via, trâmites judiciais ou pendências em órgãos estaduais."
                  />
                </div>
                
                <button className="btn btn-primary" onClick={handleSaveDocuments} style={{ background: '#8B5CF6', borderColor: '#8B5CF6', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Save size={18} /> Salvar Documentação
                </button>
              </div>
            )}

            {/* TAB: LIGAÇÕES */}
            {activeTab === 'ligacoes' && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
                
                {/* Contatos Autorizados */}
                <div style={{ background: 'white', padding: '35px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)' }}>
                  <h3 style={{ margin: '0 0 20px 0', color: '#1E293B', display: 'flex', alignItems: 'center', gap: '8px' }}><PhoneCall size={20} color="#10B981" /> Contatos Autorizados</h3>
                  
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '30px' }}>
                    {contacts.length === 0 ? <p style={{ color: '#94A3B8', fontSize: '0.9rem' }}>Nenhum contato cadastrado.</p> : contacts.map(c => (
                      <div key={c.id} style={{ padding: '15px', background: '#F8FAFC', borderRadius: '8px', borderLeft: '4px solid #10B981', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <div style={{ color: '#1E293B', fontSize: '1rem', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                          <strong>{c.name}</strong>
                          <span style={{ color: '#3B82F6', fontWeight: 'bold' }}>{formatPhone(c.phone)}</span>
                        </div>
                        <span style={{ fontSize: '0.85rem', color: '#64748B', background: '#E2E8F0', padding: '4px 8px', borderRadius: '4px' }}>{c.relationship}</span>
                      </div>
                    ))}
                  </div>

                  <div style={{ padding: '15px', background: '#F1F5F9', borderRadius: '8px', border: '1px dashed #CBD5E1' }}>
                    {!showAddContactForm ? (
                      <button className="btn btn-outline" onClick={() => setShowAddContactForm(true)} style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', border: 'none', background: 'transparent', color: '#3B82F6' }}>
                        <Plus size={18} /> Adicionar Contato
                      </button>
                    ) : (
                      <>
                        <h4 style={{ margin: '0 0 15px 0', fontSize: '0.95rem', display: 'flex', justifyContent: 'space-between' }}>
                          Adicionar Autorizado
                          <button className="btn btn-outline" style={{ padding: '2px 8px', fontSize: '0.8rem', border: 'none' }} onClick={() => setShowAddContactForm(false)}>Cancelar</button>
                        </h4>
                        <input type="text" placeholder="Nome Completo" className="form-control" style={{ marginBottom: '10px' }} value={newContact.name} onChange={e => setNewContact({...newContact, name: e.target.value})} />
                        <div style={{ display: 'flex', gap: '10px', marginBottom: '10px' }}>
                          <input type="text" placeholder="Parentesco (ex: Mãe)" className="form-control" value={newContact.relationship} onChange={e => setNewContact({...newContact, relationship: e.target.value})} />
                          <input type="text" placeholder="Telefone" className="form-control" value={newContact.phone} onChange={e => setNewContact({...newContact, phone: formatPhone(e.target.value)})} />
                        </div>
                        <button className="btn" onClick={handleAddContact} style={{ background: '#1E293B', color: 'white', width: '100%' }}>Adicionar Contato</button>
                      </>
                    )}
                  </div>
                </div>

                {/* Log de Ligações */}
                <div style={{ background: 'white', padding: '25px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)' }}>
                  
                  {/* Cronômetro */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '15px', marginBottom: '25px', padding: '20px', background: callActive ? '#ECFDF5' : '#F8FAFC', borderRadius: '8px', border: callActive ? '1px solid #10B981' : '1px solid #E2E8F0' }}>
                    <div style={{ flex: 1 }}>
                      <strong style={{ fontSize: '1.1rem', color: callActive ? '#065F46' : '#1E293B', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <PhoneCall size={18} /> Monitoramento de Ligação
                      </strong>
                      <p style={{ margin: 0, fontSize: '0.9rem', color: '#64748B', marginTop: '5px' }}>Duração máxima recomendada: 20 min (1200s).</p>
                    </div>
                    
                    <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
                      <div style={{ height: '54px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '2rem', fontWeight: 'bold', color: callTimeProgress > 1200 ? '#EF4444' : (callActive ? '#10B981' : '#94A3B8'), fontFamily: 'monospace', minWidth: '120px', background: 'white', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                        {formatProgressTime(callTimeProgress)}
                      </div>
                      {callActive ? (
                        <button className="btn" onClick={() => setCallActive(false)} style={{ height: '54px', background: '#EF4444', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', whiteSpace: 'nowrap', margin: 0 }}>
                          <PhoneOff size={18} /> Pausar
                        </button>
                      ) : (
                        <button className="btn" onClick={handleStartCallTimer} style={{ height: '54px', background: '#10B981', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', whiteSpace: 'nowrap', margin: 0 }}>
                          <PhoneCall size={18} /> Iniciar Ligação
                        </button>
                      )}
                      {!callActive && callTimeProgress > 0 && (
                        <button className="btn" onClick={() => setCallTimeProgress(0)} style={{ height: '54px', background: '#6366F1', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', whiteSpace: 'nowrap', margin: 0, border: 'none' }}>
                          Zerar
                        </button>
                      )}
                    </div>
                  </div>

                  <h3 style={{ margin: '0 0 20px 0', color: '#1E293B', borderTop: '1px solid #E2E8F0', paddingTop: '20px' }}>Registro de Ligação Semanal</h3>
                  
                  <div style={{ marginBottom: '30px' }}>
                    <label className="form-label">Com quem você falou?</label>
                    <select className="form-control" value={newCall.contact_id} onChange={e => setNewCall({...newCall, contact_id: e.target.value})}>
                      <option value="">Selecione um contato autorizado...</option>
                      {contacts.map(c => <option key={c.id} value={c.id}>{c.name} ({c.relationship})</option>)}
                    </select>
                  </div>
                  
                  <div className="form-group">
                    <label className="form-label">Resumo do repasse à família</label>
                    <textarea 
                      className="form-control" 
                      rows={3} 
                      value={newCall.summary}
                      onChange={e => setNewCall({...newCall, summary: e.target.value})}
                      placeholder="Relato de evolução, comportamento, recados..."
                    />
                  </div>

                  <div style={{ display: 'flex', gap: '10px' }}>
                    <button className="btn btn-primary" onClick={() => handleSaveCall(false)} style={{ flex: 1, background: '#10B981', borderColor: '#10B981' }}>Salvar Chamada (OK)</button>
                    <button className="btn" onClick={() => handleSaveCall(true)} style={{ flex: 1, background: '#EF4444', color: 'white', border: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px', fontWeight: 'bold' }}>
                      <PhoneOff size={16} /> Encerrar Ligação
                    </button>
                  </div>

                  <h4 style={{ margin: '30px 0 15px 0', borderBottom: '1px solid #E2E8F0', paddingBottom: '10px' }}>Últimas Ligações</h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {calls.length === 0 ? <p style={{ color: '#94A3B8', fontSize: '0.85rem' }}>Nenhum registro.</p> : calls.map(c => (
                      <div key={c.id} style={{ padding: '12px', background: c.status.includes('Encerrada') ? '#FEF2F2' : '#F8FAFC', borderRadius: '8px', borderLeft: `4px solid ${c.status.includes('Encerrada') ? '#EF4444' : '#10B981'}` }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '5px' }}>
                          <strong style={{ fontSize: '0.9rem', color: c.status.includes('Encerrada') ? '#991B1B' : '#1E293B' }}>{c.status}</strong>
                          <span style={{ fontSize: '0.8rem', color: '#64748B' }}>{new Date(c.date).toLocaleDateString('pt-BR')}</span>
                        </div>
                        <span style={{ fontSize: '0.85rem', color: '#475569', display: 'block', marginBottom: '5px' }}>Quem você falou: <strong>{contacts.find(cont => cont.id.toString() === c.contact_id?.toString())?.name || c.contact_name || 'N/I'}</strong></span>
                        <p style={{ margin: 0, fontSize: '0.85rem', color: '#64748B' }}>{c.summary}</p>
                      </div>
                    ))}
                  </div>

                </div>

              </div>

            )}

            {/* TAB: LOGÍSTICA DE EXAMES */}
            {activeTab === 'exames' && (
              <div style={{ background: 'white', padding: '30px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)' }}>
                <h3 style={{ margin: '0 0 20px 0', color: '#1E293B' }}>Logística de Exames Solicitados</h3>
                {exams.length === 0 ? (
                  <p style={{ color: '#94A3B8', textAlign: 'center', padding: '30px' }}>Nenhum exame solicitado pelo corpo médico para este paciente.</p>
                ) : (
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr style={{ background: '#F8FAFC', textAlign: 'left' }}>
                        {['Solicitado em', 'Exame', 'Médico', 'Status', 'Data Agendada', 'Ação'].map(h => <th key={h} style={{ padding: '10px 12px', fontSize: '0.8rem', color: '#64748B', borderBottom: '1px solid #E2E8F0' }}>{h}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {exams.map(ex => (
                        <tr key={ex.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                          <td style={{ padding: '10px 12px', fontSize: '0.85rem', color: '#475569' }}>{ex.request_date ? new Date(ex.request_date).toLocaleDateString('pt-BR') : '-'}</td>
                          <td style={{ padding: '10px 12px' }}>{ex.exam_name}</td>
                          <td style={{ padding: '10px 12px', fontSize: '0.85rem', color: '#475569' }}>{ex.doctor_name}</td>
                          <td style={{ padding: '10px 12px' }}>
                            <select
                              className="form-control"
                              value={ex.status}
                              onChange={e => handleUpdateExam(ex.id, e.target.value, ex.scheduled_date || '')}
                              style={{
                                padding: '4px 8px', fontSize: '0.85rem',
                                background: ex.status === 'Realizado' ? '#D1FAE5' : ex.status === 'Agendado' ? '#DBEAFE' : '#FEF3C7',
                                color: ex.status === 'Realizado' ? '#065F46' : ex.status === 'Agendado' ? '#1E40AF' : '#92400E'
                              }}
                            >
                              <option value="Pendente de Marcação">Pendente de Marcação</option>
                              <option value="Agendado">Agendado</option>
                              <option value="Realizado">Realizado</option>
                              <option value="Cancelado">Cancelado</option>
                            </select>
                          </td>
                          <td style={{ padding: '10px 12px' }}>
                            <input
                              type="date"
                              className="form-control"
                              value={ex.scheduled_date ? ex.scheduled_date.slice(0, 10) : ''}
                              onChange={e => handleUpdateExam(ex.id, ex.status, e.target.value)}
                              style={{ padding: '4px 8px', fontSize: '0.85rem' }}
                            />
                          </td>
                          <td style={{ padding: '10px 12px' }}>
                            <button onClick={() => fetchExams()} title="Atualizar" style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#8B5CF6' }}>
                              <Calendar size={16} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {/* TAB: ÚLTIMA SAÍDA (timeline de ressocializações) */}
            {activeTab === 'saidas' && (
              <div style={{ background: 'white', padding: '30px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)' }}>
                <h3 style={{ margin: '0 0 20px 0', color: '#1E293B' }}>Histórico de Saídas / Ressocialização</h3>
                {patientRessoc.length === 0 ? (
                  <p style={{ color: '#94A3B8', textAlign: 'center', padding: '30px' }}>Nenhuma saída registrada para este paciente.</p>
                ) : (
                  Object.entries(groupRessocByYearMonthDay()).sort((a, b) => Number(b[0]) - Number(a[0])).map(([year, months]: any) => (
                    <div key={year} style={{ marginBottom: '20px' }}>
                      <h4 style={{ color: '#8B5CF6', borderBottom: '2px solid #8B5CF6', paddingBottom: '6px' }}>{year}</h4>
                      {Object.entries(months).map(([month, days]: any) => (
                        <div key={month} style={{ marginLeft: '10px', marginBottom: '10px' }}>
                          <strong style={{ textTransform: 'capitalize', color: '#1E293B' }}>{month}</strong>
                          {Object.entries(days).map(([day, records]: any) => (
                            <div key={day} style={{ marginLeft: '15px', marginTop: '8px' }}>
                              <span style={{ fontSize: '0.85rem', color: '#64748B' }}>Dia {day}</span>
                              {records.map((r: any) => (
                                <div key={r.id} style={{ padding: '12px', background: '#F8FAFC', borderRadius: '8px', borderLeft: '4px solid #F97316', marginTop: '6px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                  <div>
                                    <strong style={{ color: '#1E293B' }}>{r.tipo}</strong>
                                    <div style={{ fontSize: '0.85rem', color: '#64748B' }}>
                                      Saída: {new Date(r.data_saida).toLocaleString('pt-BR')} → Retorno: {new Date(r.data_retorno).toLocaleString('pt-BR')}
                                    </div>
                                    <div style={{ fontSize: '0.85rem', color: '#64748B' }}>Responsável: {r.responsavel_nome || 'N/I'}</div>
                                    {r.motivo && <div style={{ fontSize: '0.85rem', color: '#94A3B8', marginTop: '4px' }}>Motivo: {r.motivo}</div>}
                                  </div>
                                  <button className="btn btn-outline" onClick={() => handleReprintRessoc(r)} style={{ display: 'flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap' }}>
                                    <Printer size={16} /> Reimprimir Termo
                                  </button>
                                </div>
                              ))}
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  ))
                )}
              </div>
            )}
          </>
        ) : (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <p style={{ color: '#94A3B8' }}>Selecione um paciente para gerenciar o serviço social</p>
          </div>
        )}
      </div>
      {/* DOCUMENTO IMPRIMÍVEL: DOSSIÊ DE DOCUMENTAÇÃO PARA TRANSLADO */}
      {selectedPatient && (
        <div id="dossie-doc" style={{ position: 'absolute', left: '-9999px', top: 0, width: '21cm', fontFamily: 'Arial, sans-serif', fontSize: '12pt', lineHeight: '1.5', color: '#000', padding: '2cm' }}>
          <div style={{ textAlign: 'center', borderBottom: '2px solid #000', paddingBottom: '10px', marginBottom: '20px' }}>
            <h2 style={{ margin: 0, fontSize: '15pt' }}>{clinicaData?.nome || clinicaData?.razao_social || 'CLÍNICA'}</h2>
            {clinicaData?.cnpj && <p style={{ margin: '4px 0 0 0', fontSize: '10pt' }}>CNPJ: {clinicaData.cnpj}</p>}
            {clinicaData?.endereco && <p style={{ margin: '2px 0 0 0', fontSize: '10pt' }}>{clinicaData.endereco}</p>}
          </div>

          <h3 style={{ textAlign: 'center', textDecoration: 'underline', marginBottom: '20px' }}>DOCUMENTAÇÃO PARA TRANSLADO</h3>

          <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '20px' }}>
            <tbody>
              <tr><td style={{ padding: '6px', fontWeight: 'bold', width: '35%' }}>Paciente:</td><td style={{ padding: '6px' }}>{selectedPatient.name}</td></tr>
              <tr><td style={{ padding: '6px', fontWeight: 'bold' }}>Prontuário:</td><td style={{ padding: '6px' }}>{formatId(selectedPatient.id)}</td></tr>
              <tr><td style={{ padding: '6px', fontWeight: 'bold' }}>Data de Nascimento:</td><td style={{ padding: '6px' }}>{selectedPatient.birth_date || 'Não informada'}</td></tr>
              <tr><td style={{ padding: '6px', fontWeight: 'bold' }}>CPF:</td><td style={{ padding: '6px' }}>{formatCPF(selectedPatient.cpf || '') || 'Não informado'}</td></tr>
              <tr><td style={{ padding: '6px', fontWeight: 'bold' }}>RG:</td><td style={{ padding: '6px' }}>{formatRG(selectedPatient.rg || '') || 'Não informado'}</td></tr>
              <tr><td style={{ padding: '6px', fontWeight: 'bold' }}>Leito:</td><td style={{ padding: '6px' }}>{selectedPatient.bed_number || 'N/I'}</td></tr>
            </tbody>
          </table>

          <p style={{ fontWeight: 'bold', marginBottom: '10px' }}>Indicação de Documentos:</p>
          <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #000' }}>
            <thead>
              <tr>
                <th style={{ border: '1px solid #000', padding: '8px', textAlign: 'left' }}>Documento</th>
                <th style={{ border: '1px solid #000', padding: '8px', textAlign: 'left' }}>Situação</th>
              </tr>
            </thead>
            <tbody>
              <tr><td style={{ border: '1px solid #000', padding: '8px' }}>RG / Identidade</td><td style={{ border: '1px solid #000', padding: '8px' }}>{docRg}</td></tr>
              <tr><td style={{ border: '1px solid #000', padding: '8px' }}>CPF</td><td style={{ border: '1px solid #000', padding: '8px' }}>{docCpf}</td></tr>
              <tr><td style={{ border: '1px solid #000', padding: '8px' }}>Cartão do SUS</td><td style={{ border: '1px solid #000', padding: '8px' }}>{docSus}</td></tr>
              <tr><td style={{ border: '1px solid #000', padding: '8px' }}>Carteirinha Plano de Saúde</td><td style={{ border: '1px solid #000', padding: '8px' }}>{selectedPatient.health_plan ? `${selectedPatient.health_plan} — Nº ${selectedPatient.health_plan_card || 'não informado'}` : docPlan}</td></tr>
            </tbody>
          </table>

          {pendingIssues && (
            <div style={{ marginTop: '20px' }}>
              <p style={{ fontWeight: 'bold', marginBottom: '5px' }}>Pendências:</p>
              <p style={{ margin: 0 }}>{pendingIssues}</p>
            </div>
          )}

          <p style={{ marginTop: '40px' }}>{clinicaCidade}, {dataHojeTexto}.</p>
        </div>
      )}

      {/* ÁREA DE IMPRESSÃO (RESSOCIALIZAÇÃO) */}
      <div id="print-ressoc-content" style={{ display: 'none' }}>
        {/* Modal editável de Saída / Ressocialização */}
        {showRessocModal && selectedPatient && (
          <div className="hide-on-print" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 3000, padding: '20px' }}>
            <div style={{ background: 'white', borderRadius: '12px', width: '640px', maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
              <div style={{ padding: '20px 24px', borderBottom: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}><FileText size={20} color="#F97316" /> Saída Terapêutica / Ressocialização</h3>
                <button onClick={() => setShowRessocModal(false)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', fontSize: '1.2rem', color: '#64748B' }}>✕</button>
              </div>
              <div style={{ padding: '24px', overflowY: 'auto' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                  <div className="form-group">
                    <label className="form-label">Tipo de Saída</label>
                    <select className="form-control" value={ressocFormData.tipoSaida} onChange={e => setRessocField('tipoSaida', e.target.value)}>
                      <option value="Saída Terapêutica">Saída Terapêutica</option>
                      <option value="Ressocialização">Ressocialização</option>
                      <option value="Outros">Outros</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Vínculo com o Paciente</label>
                    <input type="text" className="form-control" value={ressocFormData.vinculo} onChange={e => setRessocField('vinculo', e.target.value)} placeholder="Ex: Mãe, Pai, Irmão(ã)" />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Solicitante (Nome)</label>
                    <input type="text" className="form-control" value={ressocFormData.solicitanteNome} onChange={e => setRessocField('solicitanteNome', e.target.value)} placeholder="Nome do responsável" />
                  </div>
                  <div className="form-group">
                    <label className="form-label">CPF do Solicitante</label>
                    <input type="text" className="form-control" value={ressocFormData.solicitanteCpf} onChange={e => setRessocField('solicitanteCpf', formatCPF(e.target.value))} placeholder="000.000.000-00" />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Data de Saída</label>
                    <input type="date" className="form-control" value={ressocFormData.dataSaida} onChange={e => setRessocField('dataSaida', e.target.value)} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Data de Retorno</label>
                    <input type="date" className="form-control" value={ressocFormData.dataRetorno} onChange={e => setRessocField('dataRetorno', e.target.value)} />
                  </div>
                  <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                    <label className="form-label">Assistente Social (Nome e Conselho)</label>
                    <input type="text" className="form-control" value={ressocFormData.assistenteSocialNome} onChange={e => setRessocField('assistenteSocialNome', e.target.value)} placeholder="Nome — CRESS 00000" />
                  </div>
                  <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                    <label className="form-label">Motivo / Assunto da Saída</label>
                    <textarea className="form-control" rows={3} value={ressocFormData.motivoSaida} onChange={e => setRessocField('motivoSaida', e.target.value)} placeholder="Descreva o motivo da saída terapêutica..." />
                  </div>
                </div>
              </div>
              <div style={{ padding: '16px 24px', borderTop: '1px solid #E2E8F0', display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button className="btn btn-outline" onClick={() => setShowRessocModal(false)}>Cancelar</button>
                <button className="btn btn-primary" onClick={() => handleSaveRessoc(false)}>Salvar</button>
                <button className="btn btn-primary" onClick={() => handleSaveRessoc(true)} style={{ background: '#F97316', borderColor: '#F97316', display: 'flex', alignItems: 'center', gap: '6px' }}><Printer size={16} /> Salvar e Imprimir</button>
              </div>
            </div>
          </div>
        )}

        {/* Documento imprimível (off-screen; visível apenas na impressão via printRessoc) */}
        {showRessocModal && selectedPatient && (
            <div id="ressoc-doc" style={{ position: 'absolute', left: '-9999px', top: 0, width: '21cm', fontFamily: 'Arial, sans-serif', fontSize: '12pt', lineHeight: '1.5', color: '#000', padding: '3cm 2cm 2cm 3cm', textAlign: 'justify' }}>

              {/* PÁGINA 1 */}
              <div style={{ pageBreakAfter: 'always' }}>
                <h2 style={{ textAlign: 'center', fontWeight: 'bold', fontSize: '14pt', marginBottom: '40px' }}>TERMO DE RESPONSABILIDADE PARA SAÍDA TERAPÊUTICA</h2>
                
                <p style={{ textAlign: 'justify', textIndent: '1.25cm', marginBottom: '20px' }}>
                  Eu, <strong>{ressocFormData.solicitanteNome || '_________________________________'}</strong>, 
                  portador (a) do CPF: <strong>{formatCPF(ressocFormData.solicitanteCpf) || '__________________'}</strong> residente e domiciliado (a) na: 
                  <strong> {ressocFormData.solicitanteLogradouro || '________________'}, {ressocFormData.solicitanteNumero || '____'}, {ressocFormData.solicitanteBairro || '________'}, {ressocFormData.solicitanteCidade || '________'} - {ressocFormData.solicitanteEstado || '____'}</strong>.
                </p>
                <p style={{ textAlign: 'justify', textIndent: '1.25cm', marginBottom: '20px' }}>
                  Enquanto <strong>{ressocFormData.vinculo || '__________________'}</strong> do paciente <strong>{selectedPatient.name}</strong>, responsabilizo-me pela saída em virtude de sua ressocialização.
                </p>
                <p style={{ textAlign: 'justify', textIndent: '1.25cm', marginBottom: '40px' }}>
                  Ademais, informo que o referido paciente estará sob meus cuidados no período 
                  compreendido entre os dias <strong>{formatDateOnly(outDate)}</strong> à <strong>{formatDateOnly(retDate)}</strong>. 
                  comprometendo-me a zelar pelos cuidados pessoais, ministrar medicamentos e o que for necessário para assegurar o seu bem-estar.
                </p>

                <p style={{ textAlign: 'left', marginBottom: '80px' }}>
                  {clinicaCidade}, {dataHojeTexto}.
                </p>

                <div style={{ textAlign: 'center', marginTop: '60px' }}>
                  <p>______________________________________</p>
                  <p>{ressocFormData.solicitanteNome || 'Assinatura do Solicitante'}</p>
                </div>
                <div style={{ textAlign: 'center', marginTop: '60px' }}>
                  <p>______________________________________</p>
                  <p>{ressocFormData.assistenteSocialNome || 'Assistente Social (Nome e Conselho)'}</p>
                </div>
              </div>

              {/* PÁGINA 2 */}
              <div style={{ pageBreakAfter: 'always' }}>
                <h2 style={{ textAlign: 'center', fontWeight: 'bold', fontSize: '14pt', marginBottom: '40px' }}>SOLICITAÇÃO PARA SAÍDA TERAPÊUTICA</h2>
                
                <p style={{ textAlign: 'justify', textIndent: '1.25cm', marginBottom: '30px' }}>
                  Eu, <strong>{ressocFormData.assistenteSocialNome || '______________________'}</strong> solicito saída do paciente, 
                  <strong> {selectedPatient.name}</strong> no dia <strong>{formatDateOnly(outDate)}</strong> 
                  às <strong>{formatTimeOnly(outDate)}</strong>, com retorno previsto para o dia <strong>{formatDateOnly(retDate)}</strong>.
                </p>

                <p style={{ fontWeight: 'bold', marginBottom: '15px' }}>Assunto:</p>
                <p style={{ marginBottom: '5px' }}>({ressocFormData.tipoSaida === 'Saída Terapêutica' ? 'X' : ' '}) Saída Terapêutica</p>
                <p style={{ marginBottom: '5px' }}>({ressocFormData.tipoSaida === 'Ressocialização' ? 'X' : ' '}) Ressocialização</p>
                <p style={{ marginBottom: '20px' }}>({ressocFormData.tipoSaida === 'Outros' ? 'X' : ' '}) Outros assuntos</p>

                <p style={{ marginBottom: '40px', textDecoration: 'underline' }}>
                  {ressocFormData.motivoSaida || '                                                                                          '}
                </p>

                <p style={{ fontWeight: 'bold', marginBottom: '80px' }}>
                  Obs.: Esta decisão deverá ser tomada junto a equipe multiprofissional em um prazo não superior a 48 horas.
                </p>

                <div style={{ textAlign: 'center', marginTop: '60px' }}>
                  <p>______________________________________</p>
                  <p>{ressocFormData.assistenteSocialNome || 'Assistente Social (Nome e Conselho)'}</p>
                </div>
              </div>

              {/* PÁGINA 3 */}
              <div>
                <h2 style={{ textAlign: 'center', fontWeight: 'bold', fontSize: '14pt', textDecoration: 'underline', marginBottom: '30px' }}>DEVOLUTIVA FAMILIAR</h2>
                
                <p style={{ marginBottom: '5px' }}><strong>PACIENTE:</strong> {selectedPatient.name}</p>
                <p style={{ marginBottom: '30px' }}><strong>FAMILIAR RESPONSÁVEL:</strong> {ressocFormData.solicitanteNome}</p>

                {daysArray.map((dia, idx) => (
                  <div key={idx} style={{ marginBottom: '30px', pageBreakAfter: (idx + 1) % 3 === 0 ? 'always' : 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid black' }}>
                      <thead>
                        <tr>
                          <th colSpan={2} style={{ border: '1px solid black', padding: '5px', backgroundColor: '#93c5fd', textAlign: 'left' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                              <span>DIA {idx + 1}</span>
                              <span>DATA: {formatDateOnly(dia)}</span>
                            </div>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td style={{ border: '1px solid black', padding: '15px', fontWeight: 'bold', width: '30%' }}>ALIMENTAÇÃO</td>
                          <td style={{ border: '1px solid black', padding: '15px' }}></td>
                        </tr>
                        <tr>
                          <td style={{ border: '1px solid black', padding: '15px', fontWeight: 'bold' }}>COMPORTAMENTO</td>
                          <td style={{ border: '1px solid black', padding: '15px' }}></td>
                        </tr>
                        <tr>
                          <td style={{ border: '1px solid black', padding: '15px', fontWeight: 'bold' }}>MEDICAÇÕES</td>
                          <td style={{ border: '1px solid black', padding: '15px' }}></td>
                        </tr>
                        <tr>
                          <td style={{ border: '1px solid black', padding: '15px', fontWeight: 'bold' }}>SONO</td>
                          <td style={{ border: '1px solid black', padding: '15px' }}></td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
            </div>
        )}
      </div>


    </div>
  );
};

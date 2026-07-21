import { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { Calendar, FileText, Search, Activity, Folder, FolderOpen, ChevronRight, ChevronDown, AlertTriangle, Pill } from 'lucide-react';
import { useToast } from '../../components/ToastContext';
import { Receituario } from '../medico/Receituario';
import GerarDossieButton from '../../components/GerarDossieButton';
import { useRealtimeSync, useRealtimeRefetch } from '../../hooks/useRealtimeSync';
import { PatientProfileHeader } from '../../components/PatientProfileHeader';

const formatId = (id: number) => String(id).padStart(3, '0');

const safeParsePrescription = (presc: any) => {
  if (!presc) return [];
  try {
    const parsed = JSON.parse(presc);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
};

export const Medico = ({ getIpc }: { getIpc: any }) => {
  const location = useLocation();
  const { addToast } = useToast();
  const [patients, setPatients] = useState<any[]>([]);
  const [activeAction, setActiveAction] = useState<'prontuario' | 'atendimento' | null>(null);

  useEffect(() => {
    if (location.state && (location.state as any).reset) {
      setActiveAction(null);
    }
  }, [location.state]);
  const [selectedPatient, setSelectedPatient] = useState<any>(null);
  const [receituarioPatient, setReceituarioPatient] = useState<any>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [treatmentFilter, setTreatmentFilter] = useState<'Todos' | 'Adicção' | 'Transtorno Mental' | 'Ambos'>('Todos');
  
  // States for Prontuario
  const [records, setRecords] = useState<any[]>([]);
  const [expandedRecord, setExpandedRecord] = useState<number | null>(null);
  const [expandedYear, setExpandedYear] = useState<string | null>(null);
  const [expandedMonth, setExpandedMonth] = useState<string | null>(null);
  const [profilePhoto, setProfilePhoto] = useState<string | null>(null);

  // States for Atendimento
  const [complaint, setComplaint] = useState('');
  const [cid, setCid] = useState('');
  const [recordType, setRecordType] = useState('Rotina');
  const [prescription, setPrescription] = useState(
    Array(5).fill({ medicine: '', m: '', t: '', n: '', obs: '' })
  );
  
  const [medicines, setMedicines] = useState<any[]>([]);
  const [focusedSlot, setFocusedSlot] = useState<number | null>(null);
  const [exams, setExams] = useState('');
  const [medNotes, setMedNotes] = useState('');
  const [isFirstAttendance, setIsFirstAttendance] = useState(false);

  const [medicalProfile, setMedicalProfile] = useState<any>(null);
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [editProfileData, setEditProfileData] = useState<any>({});
  const [showReport, setShowReport] = useState(false);
  const [cidData, setCidData] = useState<Record<string, string>>({});
  const [cidModal, setCidModal] = useState<{code: string, desc: string} | null>(null);

  // Prescrições estruturadas (Aprazamento) — aba dentro do Prontuário
  const [prontuarioTab, setProntuarioTab] = useState<'historico' | 'prescricoes'>('historico');
  const [prescricoes, setPrescricoes] = useState<any[]>([]);
  const [novaPrescricaoItens, setNovaPrescricaoItens] = useState<{ medicamento: string; posologia: string; frequencia_horas: string }[]>([
    { medicamento: '', posologia: '', frequencia_horas: '' },
  ]);
  const [savingPrescricao, setSavingPrescricao] = useState(false);

  useRealtimeSync();
  useRealtimeRefetch('ENFERMAGEM', () => {
    if (activeAction === 'prontuario' && selectedPatient) fetchPrescricoes(selectedPatient.id);
  });

  useEffect(() => {
    fetchPatients();
    fetchMedicines();
    Promise.all([
      fetch('./cid-11.json').then(res => res.json()),
      fetch('./cid-10.json').then(res => res.json())
    ]).then(([cid11, cid10]) => {
      const upperData: Record<string, string> = {};
      for (const key in cid11) upperData[key.toUpperCase()] = cid11[key];
      for (const key in cid10) upperData[key.toUpperCase()] = cid10[key];
      setCidData(upperData);
    }).catch(err => console.error("Error loading CIDs:", err));
  }, []);

  const fetchPatients = async () => {
    const ipc = getIpc();
    if (ipc) {
      const data = await ipc.invoke('get-patients');
      // Sort by ID ascending
      data.sort((a: any, b: any) => a.id - b.id);
      setPatients(data);
    }
  };

  const fetchMedicines = async () => {
    const ipc = getIpc();
    if (ipc) {
      const data = await ipc.invoke('get-medicines');
      setMedicines(data);
    }
  };

  const fetchRecordsAndPhoto = async (patientId: number) => {
    const ipc = getIpc();
    if (ipc) {
      const recs = await ipc.invoke('get-medical-records', patientId);
      setRecords(recs);
      const photos = await ipc.invoke('get-photos', patientId);
      const prof = photos.find((p: any) => p.type === 'profile');
      setProfilePhoto(prof ? prof.base64 : null);
      
      const profData = await ipc.invoke('get-medical-profile', patientId);
      setMedicalProfile(profData);
    }
  };

  const fetchPrescricoes = async (patientId: number) => {
    const ipc = getIpc();
    if (!ipc) return;
    try {
      const data = await ipc.invoke('clin-get-prescricoes', patientId);
      setPrescricoes(data || []);
    } catch (err) {
      console.error(err);
    }
  };

  const handleProntuarioClick = (patient: any) => {
    setSelectedPatient(patient);
    setMedicalProfile(null);
    setProntuarioTab('historico');
    fetchRecordsAndPhoto(patient.id);
    fetchPrescricoes(patient.id);
    setActiveAction('prontuario');
  };

  const addItemPrescricao = () => {
    setNovaPrescricaoItens(prev => [...prev, { medicamento: '', posologia: '', frequencia_horas: '' }]);
  };

  const removeItemPrescricao = (idx: number) => {
    setNovaPrescricaoItens(prev => prev.filter((_, i) => i !== idx));
  };

  const updateItemPrescricao = (idx: number, field: 'medicamento' | 'posologia' | 'frequencia_horas', value: string) => {
    setNovaPrescricaoItens(prev => prev.map((it, i) => i === idx ? { ...it, [field]: value } : it));
  };

  const handleSavePrescricao = async () => {
    if (!selectedPatient) return;
    const itensValidos = novaPrescricaoItens.filter(it => it.medicamento.trim() && it.posologia.trim() && Number(it.frequencia_horas) > 0);
    if (itensValidos.length === 0) {
      addToast('Preencha ao menos um item completo (medicamento, posologia e frequência).', 'error');
      return;
    }
    setSavingPrescricao(true);
    try {
      const ipc = getIpc();
      await ipc!.invoke('med-create-prescricao', {
        paciente_id: selectedPatient.id,
        itens: itensValidos.map(it => ({ medicamento: it.medicamento.trim(), posologia: it.posologia.trim(), frequencia_horas: Number(it.frequencia_horas) })),
      });
      setNovaPrescricaoItens([{ medicamento: '', posologia: '', frequencia_horas: '' }]);
      await fetchPrescricoes(selectedPatient.id);
      addToast('Prescrição registrada com sucesso!', 'success');
    } catch (err: any) {
      console.error(err);
      addToast(`Erro ao salvar prescrição: ${err?.message || err}`, 'error');
    } finally {
      setSavingPrescricao(false);
    }
  };

  const handleAtendimentoClick = async (patient: any) => {
    setSelectedPatient(patient);
    setActiveAction('atendimento');
    setRecordType('Rotina');
    setComplaint('');
    setCid('');
    setExams('');
    setMedNotes('');
    setPrescription(Array(5).fill({ medicine: '', m: '', t: '', n: '', obs: '' }));
    setIsFirstAttendance(false);

    const ipc = getIpc();
    if (ipc) {
      const recs = await ipc.invoke('get-medical-records', patient.id);
      if (recs.length === 0) {
        setIsFirstAttendance(true);
        setRecordType('Anamnese');
        setExams('Recomendação: Eletrocardiograma e Ecocardiograma.\nObrigatórios: Hemograma completo (HbA1c, Ureia e Creatinina, TGO, TGP, Gama-GT e Eletrólitos), Exame Toxicológico na urina ou sangue, Alcoolemia, Sorologias (HIV, Sífilis, Hepatite B e C), Urina EAS e Litemia regular.');
        if (addToast) addToast('Paciente recém admitido. Exames admissionais preenchidos.', 'info');
      }
    }
  };

  const saveMedicalProfile = async () => {
    const ipc = getIpc();
    if (ipc && selectedPatient) {
      await ipc.invoke('update-medical-profile', { ...editProfileData, patient_id: selectedPatient.id });
      setShowEditProfile(false);
      fetchRecordsAndPhoto(selectedPatient.id);
      addToast('Perfil salvo com sucesso!', 'success');
    }
  };

  const saveAtendimento = async () => {
    const ipc = getIpc();
    if (ipc && selectedPatient) {
      const payload = {
        patient_id: selectedPatient.id,
        date: new Date().toLocaleString('pt-BR'),
        type: recordType,
        notes: medNotes,
        complaint,
        cid,
        exams,
        prescription: JSON.stringify(prescription)
      };
      await ipc.invoke('add-medical-record', payload);
      
      // Salvar como documento para Arquivo Morto
      await ipc.invoke('save-document', {
        patient_id: selectedPatient.id,
        type: recordType === 'Evolução' ? 'Evolução Médica' : recordType,
        data: {
          ...payload,
          doctorName: 'Dr. Médico', // Assume user might be in scope, if not, hardcode or fetch
          patientName: selectedPatient.name,
          patientCPF: selectedPatient.cpf
        }
      });
      
      // Se houver alteração de CID, atualiza o perfil do paciente
      if (cid && cid.trim() !== '') {
        const updatedProfile = medicalProfile 
          ? { ...medicalProfile, cid_hd: cid.trim() } 
          : { patient_id: selectedPatient.id, cid_hd: cid.trim(), internment_history: '', internment_type: '', treatment_type: '', allergies: '', comorbidities: '', risk_alerts: '' };
        await ipc.invoke('update-medical-profile', updatedProfile);
      }

      // Salva novos remédios na farmácia
      for (const p of prescription) {
        if (p.medicine && !medicines.find(m => m.name.toLowerCase() === p.medicine.toLowerCase())) {
          await ipc.invoke('add-medicine', p.medicine);
        }
      }
      
      // Se houver pedido de exame, envia para o Serviço Social
      if (exams && exams.trim() !== '') {
        await ipc.invoke('save-medical-exam', {
          patient_id: selectedPatient.id,
          doctor_name: 'Dr(a).',
          exam_name: exams.trim(),
          request_date: new Date().toISOString(),
          status: 'Pendente de Marcação'
        });
        addToast('Atendimento salvo e Exames enviados ao Serviço Social.', 'success');
      } else {
        addToast('Atendimento salvo com sucesso!', 'success');
      }
      
      setActiveAction(null);
      setSelectedPatient(null);
      fetchMedicines();
      fetchRecordsAndPhoto(selectedPatient.id);
    }
  };

  const updatePrescription = (index: number, field: string, value: string) => {
    const newP = [...prescription];
    newP[index] = { ...newP[index], [field]: value };
    setPrescription(newP);
  };

  const handlePrint = () => {
    const originalTitle = document.title;
    document.title = `${formatId(selectedPatient.id)} - ${selectedPatient.name}`;
    window.print();
    setTimeout(() => {
      document.title = originalTitle;
    }, 1000);
  };

  const filteredPatients = patients.filter(p => {
    const isInternado = p.status === 'Internado' || p.status === 'Ressocialização';
    const matchesSearch = p.name.toLowerCase().includes(searchTerm.toLowerCase()) || p.cpf?.includes(searchTerm) || formatId(p.id).includes(searchTerm);
    const matchesTreatment = treatmentFilter === 'Todos' || p.treatment_type === treatmentFilter;
    return isInternado && matchesSearch && matchesTreatment;
  });

  const renderProntuarioDrawer = () => {
    if (!(activeAction === 'prontuario' && selectedPatient)) return null;
    const age = selectedPatient.birth_date && selectedPatient.birth_date.length === 10 ? 
      Math.floor((new Date().getTime() - new Date(selectedPatient.birth_date.split('-').reverse().join('-')).getTime()) / 31557600000) : '?';

    const groupedRecords = records.reduce((acc, rec) => {
      // rec.date format: DD/MM/YYYY, HH:MM:SS
      const [datePart, timePart] = (rec.date || '').split(', ');
      if (!datePart) return acc;
      
      const parts = datePart.split('/');
      if (parts.length !== 3) return acc;
      
      const d = parts[0];
      const m = parseInt(parts[1], 10);
      const y = parts[2];
      
      const monthNames = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
      const monthName = monthNames[m - 1] || 'Desconhecido';
      
      if (!acc[y]) acc[y] = {};
      if (!acc[y][monthName]) acc[y][monthName] = [];
      
      // Save original record but add stripped date
      acc[y][monthName].push({ ...rec, dateOnly: datePart, timeOnly: timePart });
      return acc;
    }, {} as Record<string, Record<string, any[]>>);

    const sortedYears = Object.keys(groupedRecords).sort((a, b) => parseInt(b) - parseInt(a));

    const getBorderColor = () => {
      if (!medicalProfile || !medicalProfile.treatment_type) return 'transparent';
      if (medicalProfile.treatment_type === 'Adicção') return '#EF4444';
      if (medicalProfile.treatment_type === 'Transtorno Mental') return '#3B82F6';
      if (medicalProfile.treatment_type === 'Ambos') return '#8B5CF6';
      return 'transparent';
    };

    return (
      <div className="saas-drawer-overlay">
        <div className="saas-drawer large">
          <div className="saas-drawer-header">
            <h2 className="saas-drawer-title">Prontuário Médico</h2>
            <div style={{ display: 'flex', gap: '10px' }}>
              <button className="saas-btn saas-btn-primary" onClick={() => {
                setEditProfileData(medicalProfile || {});
                setShowEditProfile(true);
              }}>Editar Perfil Clínico</button>
              <button className="saas-btn saas-btn-outline" onClick={() => setActiveAction(null)}>Fechar</button>
            </div>
          </div>
          <div className="saas-drawer-body">
        
        <PatientProfileHeader
          name={selectedPatient?.name || ''}
          photoBase64={profilePhoto}
          subtitle={`Prontuário: ${formatId(selectedPatient.id)} | Nasc: ${selectedPatient.birth_date || 'N/I'} (${age} anos)`}
          badges={medicalProfile?.allergies ? [{ label: `Alergia: ${medicalProfile.allergies}`, background: '#FEE2E2', color: '#B91C1C' }] : []}
        />

        <div style={{ background: 'white', borderRadius: '1.5rem', padding: '20px 24px', marginBottom: '30px', boxShadow: '0 4px 14px -4px rgba(71,85,105,0.15)' }}>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', margin: 0 }}>{selectedPatient.patient_street}, {selectedPatient.patient_number} - {selectedPatient.patient_neighborhood}, {selectedPatient.patient_city}</p>

          {medicalProfile && medicalProfile.cid_hd && (
            <div style={{ marginTop: '10px' }}>
              {medicalProfile.cid_hd.split(',').map((cidCode: string) => {
                let code = cidCode.trim().toUpperCase();
                if (!code) return null;

                // In psychiatric contexts, doctors often type "19.2" instead of "F19.2".
                // If it starts with a number, try prefixing with F (Mental disorders chapter in CID-10).
                let desc = cidData[code];
                if (!desc && /^\d/.test(code)) {
                  const fallbackCode = 'F' + code;
                  if (cidData[fallbackCode]) {
                    code = fallbackCode;
                    desc = cidData[fallbackCode];
                  }
                }

                return (
                  <span
                    key={code}
                    onClick={() => setCidModal({ code, desc: desc || 'Descrição não encontrada na base de dados do CID-10 ou CID-11.' })}
                    style={{
                      background: '#EFF6FF',
                      color: '#1D4ED8',
                      padding: '4px 8px',
                      borderRadius: '999px',
                      fontSize: '0.8rem',
                      marginRight: '8px',
                      cursor: 'pointer',
                      border: '1px solid #BFDBFE'
                    }}
                    title="Clique para ver detalhes do CID"
                  >
                    CID: {code} 🔍
                  </span>
                );
              })}
            </div>
          )}
        </div>

        {showEditProfile && (
          <div className="fade-in-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div className="scale-in-modal" style={{ background: 'white', padding: '30px', borderRadius: '2rem', width: '600px', maxHeight: '90vh', overflowY: 'auto' }}>
              <h3 style={{ marginBottom: '30px', color: 'var(--brand-primary)' }}>Perfil Clínico</h3>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '15px' }}>
                <div className="form-group">
                  <label className="form-label">CID ou HD (Hipótese Diagnóstica)</label>
                  <input type="text" className="form-input" value={editProfileData.cid_hd || ''} onChange={e => setEditProfileData({...editProfileData, cid_hd: e.target.value})} placeholder="Ex: F32.2" />
                </div>
                <div className="form-group">
                  <label className="form-label">Tipo de Internação</label>
                  <select className="form-input" value={editProfileData.internment_type || ''} onChange={e => setEditProfileData({...editProfileData, internment_type: e.target.value})}>
                    <option value="">Selecione...</option>
                    <option value="Voluntária">Voluntária</option>
                    <option value="Involuntária">Involuntária</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Tratamento Primário</label>
                  <select className="form-input" value={editProfileData.treatment_type || ''} onChange={e => setEditProfileData({...editProfileData, treatment_type: e.target.value})}>
                    <option value="">Selecione...</option>
                    <option value="Adicção">Adicção</option>
                    <option value="Transtorno Mental">Transtorno Mental</option>
                    <option value="Ambos">Ambos</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Histórico de Internações</label>
                  <textarea className="form-input" rows={2} value={editProfileData.internment_history || ''} onChange={e => setEditProfileData({...editProfileData, internment_history: e.target.value})} placeholder="Breve relato..."></textarea>
                </div>
                <div className="form-group">
                  <label className="form-label">Alergias</label>
                  <input type="text" className="form-input" value={editProfileData.allergies || ''} onChange={e => setEditProfileData({...editProfileData, allergies: e.target.value})} placeholder="Nenhuma conhecida" />
                </div>
                <div className="form-group">
                  <label className="form-label">Comorbidades (Diabetes, Hipertensão, etc)</label>
                  <input type="text" className="form-input" value={editProfileData.comorbidities || ''} onChange={e => setEditProfileData({...editProfileData, comorbidities: e.target.value})} placeholder="Nenhuma" />
                </div>
                <div className="form-group">
                  <label className="form-label">Alertas de Risco (Fuga, Agressividade, Suicídio)</label>
                  <input type="text" className="form-input" value={editProfileData.risk_alerts || ''} onChange={e => setEditProfileData({...editProfileData, risk_alerts: e.target.value})} placeholder="Descreva riscos se houver" style={{ borderColor: editProfileData.risk_alerts ? '#EF4444' : '' }} />
                </div>
              </div>
              <div style={{ display: 'flex', gap: '15px', marginTop: '25px', justifyContent: 'flex-end' }}>
                <button className="btn" style={{ background: 'transparent', color: 'var(--text-muted)', border: '1px solid var(--border)', width: 'auto' }} onClick={() => setShowEditProfile(false)}>Cancelar</button>
                <button className="btn" style={{ width: 'auto' }} onClick={saveMedicalProfile}>Salvar Perfil</button>
              </div>
            </div>
          </div>
        )}

        <div style={{ display: 'flex', gap: '10px', marginBottom: '20px', borderBottom: '2px solid #F1F5F9' }}>
          <button
            onClick={() => setProntuarioTab('historico')}
            style={{ padding: '10px 18px', border: 'none', background: 'none', cursor: 'pointer', fontWeight: prontuarioTab === 'historico' ? 'bold' : 'normal', color: prontuarioTab === 'historico' ? 'var(--brand-primary)' : '#64748B', borderBottom: prontuarioTab === 'historico' ? '2px solid var(--brand-primary)' : '2px solid transparent', marginBottom: '-2px' }}
          >
            Últimos Atendimentos
          </button>
          <button
            onClick={() => setProntuarioTab('prescricoes')}
            style={{ padding: '10px 18px', border: 'none', background: 'none', cursor: 'pointer', fontWeight: prontuarioTab === 'prescricoes' ? 'bold' : 'normal', color: prontuarioTab === 'prescricoes' ? 'var(--brand-primary)' : '#64748B', borderBottom: prontuarioTab === 'prescricoes' ? '2px solid var(--brand-primary)' : '2px solid transparent', marginBottom: '-2px' }}
          >
            Prescrições
          </button>
        </div>

        {prontuarioTab === 'prescricoes' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '25px' }}>
            <div style={{ border: '1px solid var(--border)', borderRadius: '8px', padding: '20px' }}>
              <h4 style={{ margin: '0 0 15px 0' }}>Nova Prescrição</h4>
              {novaPrescricaoItens.map((it, idx) => (
                <div key={idx} style={{ display: 'grid', gridTemplateColumns: '2fr 2fr 1fr auto', gap: '10px', marginBottom: '10px', alignItems: 'center' }}>
                  <input className="form-input" placeholder="Medicamento" value={it.medicamento} onChange={e => updateItemPrescricao(idx, 'medicamento', e.target.value)} />
                  <input className="form-input" placeholder="Posologia (ex: 50mg VO)" value={it.posologia} onChange={e => updateItemPrescricao(idx, 'posologia', e.target.value)} />
                  <input className="form-input" type="number" min={1} placeholder="Freq. (h)" value={it.frequencia_horas} onChange={e => updateItemPrescricao(idx, 'frequencia_horas', e.target.value)} />
                  <button
                    onClick={() => removeItemPrescricao(idx)}
                    disabled={novaPrescricaoItens.length === 1}
                    style={{ border: 'none', background: 'none', cursor: novaPrescricaoItens.length === 1 ? 'not-allowed' : 'pointer', color: '#EF4444', opacity: novaPrescricaoItens.length === 1 ? 0.4 : 1 }}
                    title="Remover item"
                  >
                    ✕
                  </button>
                </div>
              ))}
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '15px' }}>
                <button className="btn btn-outline" onClick={addItemPrescricao} style={{ width: 'auto' }}>+ Adicionar Item</button>
                <button className="btn" style={{ width: 'auto' }} onClick={handleSavePrescricao} disabled={savingPrescricao}>
                  {savingPrescricao ? 'Salvando...' : 'Salvar Prescrição'}
                </button>
              </div>
            </div>

            <div>
              <h4 style={{ margin: '0 0 15px 0' }}>Prescrições Emitidas</h4>
              {prescricoes.length === 0 ? (
                <p style={{ color: 'var(--text-muted)' }}>Nenhuma prescrição registrada.</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
                  {prescricoes.map((p: any) => (
                    <div key={p.id} style={{ border: '1px solid var(--border)', borderRadius: '8px', padding: '15px 20px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px' }}>
                        <strong>{p.medico_nome}</strong>
                        <span style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>{new Date(p.data_emissao).toLocaleString('pt-BR')}</span>
                      </div>
                      <ul style={{ margin: 0, paddingLeft: '20px' }}>
                        {(p.itens || []).map((it: any) => {
                          const ultima = it.checagens && it.checagens[0];
                          return (
                            <li key={it.id} style={{ marginBottom: '6px' }}>
                              <strong>{it.medicamento}</strong> — {it.posologia} (a cada {it.frequencia_horas}h)
                              {ultima && (
                                <span style={{ marginLeft: '10px', fontSize: '0.8rem', fontWeight: 'bold', color: ultima.status_checagem === 'Administrado' ? '#059669' : '#DC2626' }}>
                                  Última checagem: {ultima.status_checagem} por {ultima.enfermeiro_nome} em {new Date(ultima.data_hora_checagem).toLocaleString('pt-BR')}
                                </span>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {prontuarioTab === 'historico' && (
        <>
        <h3 style={{ marginBottom: '15px' }}>Últimos Atendimentos</h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
          {records.length === 0 && <p>Nenhum atendimento registrado.</p>}
          
          {sortedYears.map(year => (
            <div key={year} style={{ border: '1px solid var(--border)', borderRadius: '8px', overflow: 'hidden' }}>
              <div 
                style={{ background: '#F1F5F9', padding: '15px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '10px' }}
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
                                    {rec.prescription && (
                                      <div>
                                        <strong style={{ color: 'var(--text-muted)' }}>Receituário/Medicações:</strong>
                                        <ul style={{ marginTop: '10px', paddingLeft: '20px' }}>
                                          {safeParsePrescription(rec.prescription).filter((p: any) => p.medicine).map((p: any, idx: number) => (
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
          ))}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '30px' }}>
          <button className="btn" style={{ width: 'auto', background: 'var(--secondary)' }} onClick={() => setShowReport(true)}>
            <FileText size={16} style={{ display: 'inline', marginRight: '8px', verticalAlign: 'text-bottom' }} />
            Gerar Relatório Completo
          </button>
        </div>
        </>
        )}

        {/* CID Details Modal */}
        {cidModal && (
          <div
            className="fade-in-overlay"
            style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', zIndex: 105, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            onClick={() => setCidModal(null)}
          >
            <div
              className="scale-in-modal"
              style={{ background: 'white', padding: '30px', borderRadius: '2rem', width: '400px', boxShadow: '0 4px 20px rgba(0,0,0,0.15)' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
                <h3 style={{ margin: 0, color: 'var(--brand-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Search size={20} /> Detalhes do CID
                </h3>
              </div>
              <div style={{ background: '#F9FAFB', padding: '15px', borderRadius: '8px', border: '1px solid #E5E7EB' }}>
                <h4 style={{ margin: '0 0 10px 0', fontSize: '1.2rem', color: '#111827' }}>{cidModal.code}</h4>
                <p style={{ margin: 0, color: '#374151', lineHeight: '1.5' }}>{cidModal.desc}</p>
              </div>
              <div style={{ marginTop: '20px', textAlign: 'right' }}>
                <button type="button" className="btn" style={{ background: 'var(--brand-primary)' }} onClick={() => setCidModal(null)}>Fechar</button>
              </div>
            </div>
          </div>
        )}

        {showReport && (
          <div className="fade-in-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.6)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div className="scale-in-modal" style={{ background: 'white', padding: '40px', borderRadius: '2rem', width: '800px', maxHeight: '90vh', overflowY: 'auto' }} id="printable-report">
              <div style={{ textAlign: 'center', borderBottom: '2px solid #333', paddingBottom: '20px', marginBottom: '30px', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <div style={{ width: '150px', height: '60px', border: '2px dashed #ccc', borderRadius: '4px', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '15px', color: '#888', fontSize: '0.9rem' }}>
                  [ Logo da Clínica ]
                </div>
                <h2 style={{ margin: 0, color: '#000', textTransform: 'uppercase' }}>Relatório Clínico de Evolução</h2>
                <p style={{ margin: '5px 0 0 0', color: '#555' }}>Clínica Psiquiátrica</p>
              </div>

              <div style={{ display: 'flex', gap: '20px', marginBottom: '30px', alignItems: 'flex-start' }}>
                <div style={{ width: '120px', height: '120px', background: 'transparent', borderRadius: '4px', overflow: 'hidden', border: '1px solid #333', flexShrink: 0 }}>
                  {profilePhoto ? <img src={profilePhoto} style={{ width: '100%', height: '100%', objectFit: 'cover', filter: 'grayscale(100%)' }} /> : <div style={{ display: 'flex', height: '100%', alignItems: 'center', justifyContent: 'center', color: '#333', fontSize: '0.8rem', textAlign: 'center' }}>Sem Foto</div>}
                </div>
                <div style={{ flex: 1 }}>
                  <h3 style={{ borderBottom: '1px solid #ccc', paddingBottom: '5px', margin: '0 0 10px 0', color: '#000' }}>IDENTIFICAÇÃO DO PACIENTE</h3>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', color: '#000' }}>
                    <p style={{ margin: 0 }}><strong>Nome:</strong> <strong>{selectedPatient?.name}</strong></p>
                    <p style={{ margin: 0 }}><strong>Prontuário:</strong> {formatId(selectedPatient.id)}</p>
                    <p style={{ margin: 0 }}><strong>Nascimento:</strong> {selectedPatient.birth_date || 'N/I'} ({age} anos)</p>
                    <p style={{ margin: 0 }}><strong>Admissão:</strong> {selectedPatient.date}</p>
                  </div>
                  
                  {medicalProfile && (
                    <div style={{ marginTop: '15px', padding: '15px', border: '1px solid #ccc', borderRadius: '2rem', color: '#000' }}>
                      <p style={{ margin: '0 0 5px 0' }}><strong>CID/HD:</strong> {medicalProfile.cid_hd || 'Não informado'} | <strong>Tratamento:</strong> {medicalProfile.treatment_type || 'Não informado'}</p>
                      <p style={{ margin: '0 0 5px 0' }}><strong>Comorbidades:</strong> {medicalProfile.comorbidities || 'Nenhuma'}</p>
                      <p style={{ margin: 0 }}><strong>Alergias:</strong> {medicalProfile.allergies || 'Nenhuma'}</p>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <h3 style={{ borderBottom: '1px solid #ccc', paddingBottom: '5px', marginBottom: '30px', color: '#000' }}>HISTÓRICO CLÍNICO</h3>
                {records.length === 0 ? <p>Nenhum atendimento registrado.</p> : (
                  records.map((rec, index) => (
                    <div key={rec.id} style={{ 
                      marginBottom: '30px', 
                      paddingBottom: '20px', 
                      borderBottom: '1px solid #333',
                      color: '#000',
                      breakBefore: index > 0 ? 'page' : 'auto',
                      pageBreakBefore: index > 0 ? 'always' : 'auto'
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #ccc', paddingBottom: '10px', marginBottom: '15px' }}>
                        <span style={{ fontSize: '1.1rem', fontWeight: 'bold', color: '#000' }}><Calendar size={18} style={{ display: 'inline', marginRight: '6px', verticalAlign: 'text-bottom' }} /> {rec.date}</span>
                        <span style={{ fontWeight: '500', color: '#333', textTransform: 'uppercase' }}>{rec.type}</span>
                      </div>
                      
                      <div style={{ padding: '0 5px' }}>
                        {rec.cid && <p style={{ margin: '0 0 10px 0' }}><strong>CID:</strong> {rec.cid}</p>}
                        
                        {rec.complaint && (
                          <div style={{ marginBottom: '15px' }}>
                            <strong style={{ color: '#000', textDecoration: 'underline' }}>Ouvida/Evolução:</strong>
                            <p style={{ margin: '5px 0 0 0', padding: '5px 0', textAlign: 'justify' }}>{rec.complaint}</p>
                          </div>
                        )}
                        
                        {rec.exams && (
                          <div style={{ marginBottom: '15px' }}>
                            <strong style={{ color: '#000', textDecoration: 'underline' }}>Exames Solicitados:</strong>
                            <p style={{ margin: '5px 0 0 0', padding: '5px 0', textAlign: 'justify' }}>{rec.exams}</p>
                          </div>
                        )}
                        
                        {safeParsePrescription(rec.prescription).some((p:any) => p.medicine) && (
                          <div style={{ marginBottom: '15px' }}>
                            <strong style={{ color: '#000', textDecoration: 'underline' }}>Prescrição Médica:</strong>
                            <div style={{ margin: '5px 0 0 0', padding: '5px 0' }}>
                              <ul style={{ margin: 0, paddingLeft: '20px' }}>
                                {safeParsePrescription(rec.prescription).filter((p:any) => p.medicine).map((p:any, i:number) => (
                                  <li key={i} style={{ padding: '3px 0' }}><strong>{p.medicine}</strong> - Posologia: {p.m || '0'} - {p.t || '0'} - {p.n || '0'}</li>
                                ))}
                              </ul>
                            </div>
                          </div>
                        )}
                        
                        {rec.notes && (
                          <div style={{ marginBottom: '10px' }}>
                            <strong style={{ color: '#000', textDecoration: 'underline' }}>Anotações Adicionais:</strong>
                            <p style={{ margin: '5px 0 0 0', padding: '5px 0', textAlign: 'justify' }}>{rec.notes}</p>
                          </div>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
              
              <div style={{ display: 'flex', gap: '15px', marginTop: '30px', justifyContent: 'center' }}>
                <button className="saas-btn saas-btn-outline" onClick={() => setShowReport(false)}>Fechar</button>
                <button className="saas-btn saas-btn-primary" onClick={handlePrint}>Imprimir Relatório</button>
              </div>
            </div>
          </div>
        )}
          </div>
        </div>
      </div>
    );
  };

  const renderAtendimentoDrawer = () => {
    if (!(activeAction === 'atendimento' && selectedPatient)) return null;
    return (
      <div className="saas-drawer-overlay">
        <div className="saas-drawer large">
          <div className="saas-drawer-header">
            <h2 className="saas-drawer-title">Novo Atendimento: {selectedPatient?.name}</h2>
            <button className="saas-btn saas-btn-outline" onClick={() => setActiveAction(null)}>X</button>
          </div>
          <div className="saas-drawer-body">
            {isFirstAttendance && (
              <div style={{ background: '#FEF3C7', border: '1px solid #F59E0B', color: '#B45309', padding: '12px', borderRadius: '8px', marginBottom: '20px', display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 500 }}>
                <AlertTriangle size={20} color="#F59E0B" />
                Paciente Recém Admitido - Primeiro Atendimento (Solicitação de exames admissionais pré-preenchida)
              </div>
            )}

        <div className="form-group" style={{ marginBottom: '20px' }}>
          <label className="form-label" style={{ color: 'var(--brand-primary)' }}>Tipo de Atendimento</label>
          <select 
            className="form-input" 
            value={recordType}
            onChange={e => setRecordType(e.target.value)}
          >
            <option value="Rotina">Rotina</option>
            <option value="Urgência">Urgência</option>
            <option value="Anamnese">Anamnese</option>
          </select>
        </div>
        
        <div className="form-group" style={{ marginBottom: '30px' }}>
          <label className="form-label" style={{ color: 'var(--brand-primary)' }}>Ouvida do Paciente / Anamnese</label>
          <textarea 
            className="form-input" 
            style={{ height: '120px', resize: 'vertical' }}
            value={complaint}
            onChange={e => setComplaint(e.target.value)}
            placeholder="Relato do paciente, sintomas, queixas..."
          />
        </div>

        <div className="form-group" style={{ marginBottom: '30px' }}>
          <label className="form-label" style={{ color: 'var(--brand-primary)' }}>Alterações de CID (Opcional)</label>
          <input 
            type="text" 
            className="form-input" 
            value={cid}
            onChange={e => setCid(e.target.value)}
            placeholder="Ex: F32.2 - Episódio depressivo grave..."
          />
        </div>

        <div style={{ marginBottom: '30px' }}>
          <label className="form-label" style={{ color: 'var(--brand-primary)', marginBottom: '15px', display: 'block' }}>Receituário (Medicações)</label>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
            {prescription.map((slot, idx) => (
              <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: '10px', background: '#F9FAFB', padding: '15px', borderRadius: '8px', border: '1px solid var(--border)' }}>
                <div style={{ display: 'flex', gap: '15px', alignItems: 'center', position: 'relative' }}>
                  <div style={{ flex: 1 }}>
                    <label style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Nome da Medicação</label>
                    <input 
                      type="text" 
                      className="form-input" 
                      value={slot.medicine}
                      onChange={e => updatePrescription(idx, 'medicine', e.target.value)}
                      onFocus={() => setFocusedSlot(idx)}
                      onBlur={() => setTimeout(() => setFocusedSlot(null), 200)}
                      placeholder="Buscar ou digitar medicação..."
                    />
                    {focusedSlot === idx && slot.medicine && (
                      <div style={{ position: 'absolute', zIndex: 10, background: 'white', border: '1px solid var(--border)', borderRadius: '12px', marginTop: '5px', width: '300px', maxHeight: '150px', overflowY: 'auto', boxShadow: '0 4px 6px rgba(0,0,0,0.1)' }}>
                        {medicines.filter(m => m.name.toLowerCase().includes(slot.medicine.toLowerCase())).map(m => (
                          <div 
                            key={m.id} 
                            style={{ padding: '8px 12px', cursor: 'pointer', borderBottom: '1px solid #f0f0f0' }}
                            onClick={() => updatePrescription(idx, 'medicine', m.name)}
                            onMouseDown={(e) => e.preventDefault()}
                          >
                            {m.name}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <div>
                    <label style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'block', textAlign: 'center' }}>Manhã</label>
                    <input type="text" className="form-input" style={{ width: '60px', textAlign: 'center' }} value={slot.m} onChange={e => updatePrescription(idx, 'm', e.target.value)} placeholder="0" />
                  </div>
                  <div>
                    <label style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'block', textAlign: 'center' }}>Tarde</label>
                    <input type="text" className="form-input" style={{ width: '60px', textAlign: 'center' }} value={slot.t} onChange={e => updatePrescription(idx, 't', e.target.value)} placeholder="0" />
                  </div>
                  <div>
                    <label style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'block', textAlign: 'center' }}>Noite</label>
                    <input type="text" className="form-input" style={{ width: '60px', textAlign: 'center' }} value={slot.n} onChange={e => updatePrescription(idx, 'n', e.target.value)} placeholder="0" />
                  </div>
                </div>
                <div>
                  <input 
                    type="text" 
                    className="form-input" 
                    value={slot.obs || ''} 
                    onChange={e => updatePrescription(idx, 'obs', e.target.value)} 
                    placeholder="Anotações adicionais (ex: xarope para gripe, de 8 em 8 horas...)" 
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="form-group" style={{ marginBottom: '30px' }}>
          <label className="form-label" style={{ color: 'var(--brand-primary)' }}>Solicitação de Exames (Opcional)</label>
          <textarea
            className="form-input"
            style={{ height: '80px', resize: 'vertical' }}
            value={exams}
            onChange={e => setExams(e.target.value)}
            placeholder="Descreva os exames laboratoriais, de imagem ou avaliações solicitadas..."
          />
        </div>

        <div className="form-group" style={{ marginBottom: '30px' }}>
          <label className="form-label" style={{ color: 'var(--brand-primary)' }}>Anotações / Observações (Opcional)</label>
          <textarea
            className="form-input"
            style={{ height: '80px', resize: 'vertical' }}
            value={medNotes}
            onChange={e => setMedNotes(e.target.value)}
            placeholder="Anotações gerais do atendimento, conduta, evolução clínica..."
          />
        </div>
      </div>
      <div className="saas-drawer-footer">
        <button className="saas-btn saas-btn-outline" onClick={() => setActiveAction(null)}>Cancelar</button>
        <button className="saas-btn saas-btn-primary" onClick={saveAtendimento}>Salvar Atendimento</button>
      </div>
    </div>
  </div>
);
  };

  return (
    <div>
      <div className="saas-grid">
        <div className="saas-kpi-card">
          <div className="saas-kpi-title">Total Internados</div>
          <div className="saas-kpi-value">{patients.filter(p => p.status === 'Internado').length}</div>
        </div>
        <div className="saas-kpi-card">
          <div className="saas-kpi-title">Adicção</div>
          <div className="saas-kpi-value">{patients.filter(p => p.status === 'Internado' && p.treatment_type === 'Adicção').length}</div>
        </div>
        <div className="saas-kpi-card">
          <div className="saas-kpi-title">Transtorno Mental</div>
          <div className="saas-kpi-value">{patients.filter(p => p.status === 'Internado' && p.treatment_type === 'Transtorno Mental').length}</div>
        </div>
      </div>

      <div className="saas-panel">
        <div className="saas-panel-header">
          <h2 className="saas-panel-title">Pacientes Internados</h2>

          <div style={{ display: 'flex', gap: '15px', alignItems: 'center' }}>
            <GerarDossieButton setor="MEDICO" style={{ padding: '8px 14px', fontSize: '0.85rem' }} />
            <div style={{ display: 'flex', background: 'var(--bg-root)', padding: '4px', borderRadius: '8px', gap: '4px', border: '1px solid var(--border-color)' }}>
              {['Todos', 'Adicção', 'Transtorno Mental'].map(f => (
                <button 
                  key={f}
                  className="saas-btn"
                  style={{ 
                    background: treatmentFilter === f ? 'white' : 'transparent', 
                    color: treatmentFilter === f ? 'var(--text-primary)' : 'var(--text-secondary)',
                    boxShadow: treatmentFilter === f ? '0 1px 2px rgba(0,0,0,0.05)' : 'none',
                    padding: '4px 12px',
                    fontSize: '0.8rem'
                  }}
                  onClick={() => setTreatmentFilter(f as any)}
                >
                  {f}
                </button>
              ))}
            </div>
            
            <div style={{ position: 'relative', width: '250px' }}>
              <input 
                type="text" 
                className="saas-input" 
                placeholder="Buscar paciente..." 
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                style={{ paddingLeft: '32px' }}
              />
              <Search size={16} style={{ position: 'absolute', left: '10px', top: '10px', color: 'var(--text-secondary)' }} />
            </div>
          </div>
        </div>

        <div className="saas-panel-body no-padding">
          <div className="saas-table-container">
            <table className="saas-table">
            <thead>
              <tr>
                <th>Prontuário</th>
                <th>Paciente</th>
                <th>Status</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {filteredPatients.map(p => (
                <tr key={p.id}>
                <td>{formatId(p.id)}</td>
                <td><strong>{p.name}</strong></td>
                <td>
                  <span style={{ 
                    padding: '4px 8px',
                    borderRadius: '999px',
                    fontSize: '0.85rem',
                    background: '#DCFCE7',
                    color: '#166534'
                  }}>
                    {p.status}
                  </span>
                </td>
                <td>
                  <div style={{ display: 'flex', gap: '10px' }}>
                    <button className="saas-btn saas-btn-outline" onClick={() => handleProntuarioClick(p)}>
                      <FileText size={14} /> Prontuário
                    </button>
                    <button className="saas-btn saas-btn-outline" onClick={() => handleAtendimentoClick(p)}>
                      <Activity size={14} /> Atendimento
                    </button>
                    <button className="saas-btn saas-btn-outline" onClick={() => setReceituarioPatient(p)}>
                      <Pill size={14} /> Receituário
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {filteredPatients.length === 0 && (
              <tr>
                <td colSpan={4} style={{ textAlign: 'center', padding: '30px', color: 'var(--text-secondary)' }}>Nenhum paciente internado encontrado.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      </div>
      </div>
      
      {renderProntuarioDrawer()}
      {renderAtendimentoDrawer()}
      {receituarioPatient && (
        <Receituario patient={receituarioPatient} onClose={() => setReceituarioPatient(null)} onSaved={() => fetchPatients()} />
      )}
    </div>
  );
};

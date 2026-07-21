import React, { useState, useEffect } from 'react';
import { Search, ChevronDown, ChevronRight, Archive, User, FileText, Printer, FileBadge, Activity, Stethoscope, HeartPulse, Brain, Users, Apple, Package, Briefcase, Clock, Upload, Download, CheckCircle, Eye, ClipboardList } from 'lucide-react';
import { formatCPF } from '../utils/formatters';
import { printMonthlyPontoSheet } from '../utils/pontoSheet';
import { getIpc } from '../utils/ipc';

const MONTH_LABELS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

const formatId = (id: number) => String(id).padStart(3, '0');

const ArquivoMorto = () => {
  const [patients, setPatients] = useState<any[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  
  // States for cascading Year > Month > Day for Altas
  const [expandedYears, setExpandedYears] = useState<Record<string, boolean>>({});
  const [expandedMonths, setExpandedMonths] = useState<Record<string, boolean>>({});
  const [expandedDays, setExpandedDays] = useState<Record<string, boolean>>({});
  
  // State for active patients accordion
  const [expandedAtivos, setExpandedAtivos] = useState(false);
  
  const [selectedPatient, setSelectedPatient] = useState<any | null>(null);
  const [documents, setDocuments] = useState<any[]>([]);
  const [patientHistory, setPatientHistory] = useState<any[]>([]);
  const [patientRessoc, setPatientRessoc] = useState<any[]>([]);
  const [dossier, setDossier] = useState<any | null>(null);
  const [expandedSector, setExpandedSector] = useState<string | null>(null);

  // --- Aba Colaboradores (RH) ---
  const [mode, setMode] = useState<'pacientes' | 'colaboradores'>('pacientes');
  const [collaborators, setCollaborators] = useState<any[]>([]);
  const [selectedCollaborator, setSelectedCollaborator] = useState<any | null>(null);
  const [collabCerts, setCollabCerts] = useState<any[]>([]);
  const [collabRecords, setCollabRecords] = useState<any[]>([]);
  const [clinicaData, setClinicaData] = useState<any>({});
  const [uploadingMonth, setUploadingMonth] = useState<string | null>(null);

  useEffect(() => {
    fetchPatients();
    fetchCollaborators();
    fetchClinica();
  }, []);

  const fetchCollaborators = async () => {
    const ipc = getIpc();
    if (!ipc) return;
    try {
      const res = await ipc.invoke('get-collaborators');
      setCollaborators(Array.isArray(res) ? res : (res?.data || []));
    } catch (e) { console.error('Erro ao buscar colaboradores:', e); }
  };

  const fetchClinica = async () => {
    const ipc = getIpc();
    if (!ipc) return;
    try { setClinicaData(await ipc.invoke('get-clinica-dados') || {}); } catch (e) { /* opcional */ }
  };

  const fetchCollaboratorArchive = async (collaboratorId: number) => {
    const ipc = getIpc();
    if (!ipc) return;
    try {
      const [certs, recs] = await Promise.all([
        ipc.invoke('get-medical-certificates', { collaboratorId }),
        ipc.invoke('get-time-records', { collaboratorId }),
      ]);
      setCollabCerts(certs || []);
      setCollabRecords(recs || []);
    } catch (e) { console.error('Erro ao buscar arquivo do colaborador:', e); }
  };

  useEffect(() => {
    if (selectedCollaborator) fetchCollaboratorArchive(selectedCollaborator.id);
    else { setCollabCerts([]); setCollabRecords([]); }
  }, [selectedCollaborator]);

  // Agrupa os registros de ponto por competência (ano-mês)
  const pontoMonths = (() => {
    const groups: Record<string, any> = {};
    collabRecords.forEach(r => {
      if (!r.date) return;
      const [y, m] = r.date.split('-');
      const key = `${y}-${m}`;
      if (!groups[key]) groups[key] = { key, year: Number(y), month: Number(m), records: [], totalHours: 0, allValidated: true, signed: null };
      groups[key].records.push(r);
      groups[key].totalHours += r.total_hours != null ? Number(r.total_hours) : 0;
      if (r.status !== 'Validado') groups[key].allValidated = false;
      if (r.signed_file_data) groups[key].signed = r;
    });
    return Object.values(groups).sort((a: any, b: any) => b.key.localeCompare(a.key));
  })();

  const printCollabSheet = (grp: any) => {
    printMonthlyPontoSheet({
      clinica: { nome: clinicaData?.nome, cnpj: clinicaData?.cnpj, endereco: clinicaData?.endereco },
      collaboratorName: selectedCollaborator?.name || 'Colaborador',
      collaboratorRole: selectedCollaborator?.role,
      month: grp.month, year: grp.year,
      records: grp.records,
    });
  };

  const handleUploadSigned = async (grp: any, file: File) => {
    const ipc = getIpc();
    if (!ipc) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const base64 = (reader.result as string).split(',')[1];
      try {
        await ipc.invoke('upload-signed-ponto', {
          collaborator_id: selectedCollaborator.id, month: grp.month, year: grp.year,
          file_name: file.name, file_data: base64, file_type: file.type,
        });
        await fetchCollaboratorArchive(selectedCollaborator.id);
      } catch (e: any) {
        alert(e?.message || 'Falha ao registrar o arquivo assinado.');
      } finally {
        setUploadingMonth(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const printCertificate = (c: any) => {
    if (c.file_data) { window.open(c.file_data, '_blank'); return; }
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(`<html><head><title>Atestado</title><style>body{font-family:Arial;padding:30px;line-height:1.6}h2{border-bottom:2px solid #ccc;padding-bottom:8px}.f{margin:8px 0}.l{font-weight:bold}</style></head><body>
      <h2>Atestado Médico</h2>
      <div class="f"><span class="l">Colaborador:</span> ${selectedCollaborator?.name || ''}</div>
      <div class="f"><span class="l">Data de emissão:</span> ${c.date ? new Date(c.date + 'T00:00:00').toLocaleDateString('pt-BR') : '-'}</div>
      <div class="f"><span class="l">Afastamento:</span> ${c.start_date ? new Date(c.start_date + 'T00:00:00').toLocaleDateString('pt-BR') : '-'} ${c.end_date ? 'a ' + new Date(c.end_date + 'T00:00:00').toLocaleDateString('pt-BR') : ''}</div>
      <div class="f"><span class="l">Médico:</span> ${c.doctor_name || '-'} ${c.crm ? '(' + c.crm + ')' : ''}</div>
      <div class="f"><span class="l">Diagnóstico/CID:</span> ${c.diagnosis || '-'}</div>
      <div class="f"><span class="l">Observações:</span> ${c.notes || '-'}</div>
      <script>window.onload=function(){window.print();setTimeout(function(){window.close()},300)}</script></body></html>`);
    w.document.close();
  };

  const fetchPatients = async () => {
    const ipc = getIpc();
    if (ipc) {
      try {
        const res = await ipc.invoke('get-all-patients');
        if (Array.isArray(res)) {
          // get-all-patients returns the array directly
          setPatients(res);
        } else if (res && res.success) {
          setPatients(res.data);
        }
      } catch (error) {
        console.error("Erro ao buscar pacientes:", error);
      }
    }
  };
  
  // Dossiê completo agregado por setor (único handler, sem passar pelo guard de arquivamento)
  const fetchDossier = async (patientId: number) => {
    const ipc = getIpc();
    if (ipc) {
      try {
        const d = await ipc.invoke('get-archive-dossier', patientId);
        setDossier(d);
        setDocuments(d?.sectors?.documentos?.documents || []);
        setPatientHistory(d?.admissions || []);
        setPatientRessoc(d?.ressocializacoes || []);
      } catch (error) {
        console.error("Erro ao buscar dossiê do paciente:", error);
      }
    }
  };

  useEffect(() => {
    if (selectedPatient) {
       setExpandedSector(null);
       fetchDossier(selectedPatient.id);
    } else {
       setDossier(null);
       setDocuments([]);
       setPatientHistory([]);
       setPatientRessoc([]);
    }
  }, [selectedPatient]);

  const toggleYear = (year: string) => setExpandedYears(prev => ({ ...prev, [year]: !prev[year] }));
  const toggleMonth = (key: string) => setExpandedMonths(prev => ({ ...prev, [key]: !prev[key] }));
  const toggleDay = (key: string) => setExpandedDays(prev => ({ ...prev, [key]: !prev[key] }));

  // Filter patients
  const filteredPatients = patients.filter(p => {
    if (!searchTerm) return true;
    const term = searchTerm.toLowerCase();
    return p.name.toLowerCase().includes(term) || p.cpf?.includes(term) || formatId(p.id).includes(term);
  });

  // Separate Active from Altas
  const ativos = filteredPatients.filter(p => p.status !== 'Alta');
  const altas = filteredPatients.filter(p => p.status === 'Alta');

  // Agrupar em Cascata: Ano > Mês > Dia para Altas
  const groupedData: Record<string, Record<string, Record<string, any[]>>> = {};

  altas.forEach(p => {
    const dateStr = p.date || new Date().toISOString().split('T')[0];
    const dateObj = new Date(dateStr);
    const year = dateObj.getUTCFullYear().toString();
    const month = (dateObj.getUTCMonth() + 1).toString().padStart(2, '0');
    const day = dateObj.getUTCDate().toString().padStart(2, '0');

    if (!groupedData[year]) groupedData[year] = {};
    if (!groupedData[year][month]) groupedData[year][month] = {};
    if (!groupedData[year][month][day]) groupedData[year][month][day] = [];

    groupedData[year][month][day].push(p);
  });

  const monthsMap: Record<string, string> = {
    '01': 'Janeiro', '02': 'Fevereiro', '03': 'Março', '04': 'Abril',
    '05': 'Maio', '06': 'Junho', '07': 'Julho', '08': 'Agosto',
    '09': 'Setembro', '10': 'Outubro', '11': 'Novembro', '12': 'Dezembro'
  };
  
  const handlePrintDoc = (doc: any) => {
    // A quick hack to print JSON for now, a proper rendering per doc type could be added later
    const printWindow = window.open('', '_blank');
    if (printWindow) {
      printWindow.document.write(`
        <html>
          <head>
            <title>Impressão de Documento - ${doc.type}</title>
            <style>
              body { font-family: Arial, sans-serif; padding: 20px; line-height: 1.6; }
              .header { text-align: center; margin-bottom: 30px; border-bottom: 2px solid #ccc; padding-bottom: 10px; }
              .title { font-size: 24px; font-weight: bold; }
              .date { color: #666; }
              .content { margin-top: 20px; }
              .field { margin-bottom: 10px; }
              .label { font-weight: bold; }
            </style>
          </head>
          <body>
            <div class="header">
              <div class="title">${doc.type}</div>
              <div class="date">Gerado em: ${new Date(doc.created_at).toLocaleString('pt-BR')}</div>
            </div>
            <div class="content">
      `);
      
      // Dump keys
      const obj = doc.data || {};
      for (const key in obj) {
         if (typeof obj[key] === 'string' || typeof obj[key] === 'number') {
           printWindow.document.write(`<div class="field"><span class="label">${key}:</span> ${obj[key]}</div>`);
         } else {
           printWindow.document.write(`<div class="field"><span class="label">${key}:</span> <pre>${JSON.stringify(obj[key], null, 2)}</pre></div>`);
         }
      }
      
      printWindow.document.write(`
            </div>
            <script>
              window.onload = function() { window.print(); window.close(); }
            </script>
          </body>
        </html>
      `);
      printWindow.document.close();
    }
  };

  // Sub-módulos por setor, montados a partir do dossiê agregado
  const dossierSectors = dossier ? [
    { key: 'medico', title: 'Médico', icon: <Stethoscope size={16} color="#4F46E5" />, groups: [
      { label: 'Atendimentos', items: dossier.sectors?.medico?.records || [] },
      { label: 'Exames', items: dossier.sectors?.medico?.exams || [] },
    ] },
    { key: 'enfermagem', title: 'Enfermagem', icon: <HeartPulse size={16} color="#DC2626" />, groups: [
      { label: 'Evoluções', items: dossier.sectors?.enfermagem?.evolutions || [] },
      { label: 'Sinais Vitais (dias)', items: dossier.sectors?.enfermagem?.vitals || [] },
      { label: 'Prescrições', items: dossier.sectors?.enfermagem?.prescriptions || [] },
      { label: 'Administrações', items: dossier.sectors?.enfermagem?.administrations || [] },
      { label: 'Tricotomias', items: dossier.sectors?.enfermagem?.trichotomies || [] },
    ] },
    { key: 'psicologia', title: 'Psicologia', icon: <Brain size={16} color="#7C3AED" />, groups: [
      { label: 'Evoluções / Notas', items: dossier.sectors?.psicologia?.notes || [] },
      { label: 'Escalas (Beck)', items: dossier.sectors?.psicologia?.scales || [] },
    ] },
    { key: 'social', title: 'Serviço Social', icon: <Users size={16} color="#0891B2" />, groups: [
      { label: 'Contatos', items: dossier.sectors?.servicoSocial?.contacts || [] },
      { label: 'Ligações', items: dossier.sectors?.servicoSocial?.calls || [] },
    ] },
    { key: 'nutricao', title: 'Nutrição', icon: <Apple size={16} color="#059669" />, groups: [
      { label: 'Avaliações', items: dossier.sectors?.nutricao?.records || [] },
    ] },
    { key: 'farmacia', title: 'Farmácia', icon: <Package size={16} color="#0EA5E9" />, groups: [
      { label: 'Dispensações', items: dossier.sectors?.farmacia?.dispensations || [] },
    ] },
    { key: 'pts', title: 'PTS — Projeto Terapêutico Singular', icon: <ClipboardList size={16} color="#1A2F4B" />, groups: [
      { label: 'Evoluções (todas as disciplinas)', items: dossier.sectors?.pts?.evolucoes || [] },
    ] },
  ] : [];

  const sectorTotal = (s: any) => s.groups.reduce((acc: number, g: any) => acc + (g.items?.length || 0), 0);

  const entrySummary = (item: any) => Object.entries(item)
    .filter(([k, v]) => (typeof v === 'string' || typeof v === 'number') && !['id', 'patient_id'].includes(k) && v !== '' && v !== null)
    .slice(0, 6)
    .map(([k, v]) => `${k}: ${v}`)
    .join(' · ');

  return (
    <div className="card">
      {/* Header com título e barra de pesquisa — mesmo padrão do Administrativo */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
        <h2 className="page-title" style={{ display: 'flex', alignItems: 'center', gap: '10px', margin: 0 }}>
          <Archive size={24} color="var(--brand-primary)" />
          Arquivo Geral e Prontuários
        </h2>
        <input 
          type="text" 
          className="form-input" 
          placeholder="Pesquisar por nome, CPF ou prontuário..." 
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          style={{ width: '320px', padding: '8px 12px' }}
        />
      </div>

      {/* Seletor de modo: Pacientes (prontuários) x Colaboradores (RH) */}
      <div style={{ display: 'flex', gap: '8px', marginBottom: '20px' }}>
        <button onClick={() => setMode('pacientes')} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 18px', borderRadius: '8px', border: `1px solid ${mode === 'pacientes' ? 'var(--brand-primary)' : 'var(--border-color)'}`, background: mode === 'pacientes' ? 'var(--brand-primary)' : 'var(--bg-surface)', color: mode === 'pacientes' ? 'white' : 'var(--text-secondary)', cursor: 'pointer', fontWeight: 600, fontSize: '0.9rem' }}>
          <User size={16} /> Pacientes
        </button>
        <button onClick={() => setMode('colaboradores')} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 18px', borderRadius: '8px', border: `1px solid ${mode === 'colaboradores' ? 'var(--brand-primary)' : 'var(--border-color)'}`, background: mode === 'colaboradores' ? 'var(--brand-primary)' : 'var(--bg-surface)', color: mode === 'colaboradores' ? 'white' : 'var(--text-secondary)', cursor: 'pointer', fontWeight: 600, fontSize: '0.9rem' }}>
          <Briefcase size={16} /> Colaboradores (RH)
        </button>
      </div>

      {mode === 'pacientes' && (<>
      {/* KPI Cards — mesma grid do Administrativo */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '20px', marginBottom: '24px' }}>
        <div style={{ background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: '8px', padding: '20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <p style={{ margin: 0, color: '#1D4ED8', fontWeight: 600, fontSize: '0.85rem' }}>Pacientes Ativos</p>
            <h2 style={{ margin: '5px 0 0 0', color: '#1E3A8A', fontSize: '1.8rem' }}>{ativos.length}</h2>
          </div>
          <Activity size={28} color="#3B82F6" />
        </div>
        <div style={{ background: '#FEF3C7', border: '1px solid #FDE68A', borderRadius: '8px', padding: '20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <p style={{ margin: 0, color: '#B45309', fontWeight: 600, fontSize: '0.85rem' }}>Altas (Arquivo Permanente)</p>
            <h2 style={{ margin: '5px 0 0 0', color: '#92400E', fontSize: '1.8rem' }}>{altas.length}</h2>
          </div>
          <FileBadge size={28} color="#F59E0B" />
        </div>
        <div style={{ background: '#F0FDF4', border: '1px solid #BBF7D0', borderRadius: '8px', padding: '20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <p style={{ margin: 0, color: '#15803D', fontWeight: 600, fontSize: '0.85rem' }}>Total de Prontuários</p>
            <h2 style={{ margin: '5px 0 0 0', color: '#166534', fontSize: '1.8rem' }}>{patients.length}</h2>
          </div>
          <Archive size={28} color="#22C55E" />
        </div>
      </div>
      
      {/* Conteúdo principal: lista lateral + dossiê */}
      <div style={{ display: 'flex', gap: '20px', minHeight: '500px' }}>
        
        {/* Painel esquerdo — Lista cascata */}
        <div style={{ flex: '1', background: 'var(--bg-root)', borderRadius: '8px', border: '1px solid var(--border-color)', padding: '16px', overflowY: 'auto', maxHeight: '65vh' }}>
          
          {/* Seção: Pacientes Ativos */}
          <div style={{ marginBottom: '16px' }}>
            <div 
              onClick={() => setExpandedAtivos(!expandedAtivos)}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', padding: '10px 12px', background: 'rgba(13, 110, 253, 0.08)', color: 'var(--brand-primary)', borderRadius: '6px', fontWeight: 600, fontSize: '0.9rem' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Activity size={16} />
                Pacientes Ativos (Internados)
              </div>
              {expandedAtivos ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </div>
            
            {expandedAtivos && (
              <div style={{ padding: '8px', marginTop: '4px' }}>
                {ativos.length === 0 ? (
                  <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', textAlign: 'center', padding: '12px' }}>Nenhum paciente ativo.</div>
                ) : (
                  ativos.map(p => (
                    <div 
                      key={p.id}
                      onClick={() => setSelectedPatient(p)}
                      style={{ 
                        padding: '8px 10px', 
                        background: selectedPatient?.id === p.id ? 'var(--bg-surface)' : 'transparent', 
                        border: `1px solid ${selectedPatient?.id === p.id ? 'var(--brand-primary)' : 'transparent'}`,
                        borderRadius: '6px', 
                        marginBottom: '4px',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        transition: 'all 0.15s ease',
                        boxShadow: selectedPatient?.id === p.id ? '0 2px 4px rgba(0,0,0,0.05)' : 'none'
                      }}
                    >
                      <div style={{ width: '30px', height: '30px', borderRadius: '50%', background: 'var(--bg-surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid var(--border-color)' }}>
                        <User size={14} color="var(--text-secondary)" />
                      </div>
                      <div>
                        <div style={{ fontWeight: 500, color: 'var(--text-primary)', fontSize: '0.9rem' }}>{formatId(p.id)} - {p.name}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{p.status}</div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
          
          <div style={{ height: '1px', background: 'var(--border-color)', margin: '12px 0' }}></div>
          
          {/* Seção: Arquivo Morto (Altas) */}
          <h4 style={{ color: 'var(--text-secondary)', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.9rem', fontWeight: 600 }}>
            <FileBadge size={16} /> Arquivo Permanente (Altas)
          </h4>

          {Object.keys(groupedData).length === 0 ? (
            <div style={{ textAlign: 'center', padding: '20px', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
              Nenhum paciente no arquivo morto.
            </div>
          ) : (
            Object.keys(groupedData).sort((a,b) => Number(b) - Number(a)).map(year => (
              <div key={year} style={{ marginBottom: '8px' }}>
                <div 
                  onClick={() => toggleYear(year)}
                  style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', padding: '8px 10px', background: 'var(--bg-surface)', borderRadius: '6px', fontWeight: 600, fontSize: '0.9rem', border: '1px solid var(--border-color)' }}
                >
                  {expandedYears[year] ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                  📅 Ano {year}
                </div>
                
                {expandedYears[year] && (
                  <div style={{ paddingLeft: '16px', marginTop: '8px' }}>
                    {Object.keys(groupedData[year]).sort((a,b) => Number(b) - Number(a)).map(month => {
                      const monthKey = `${year}-${month}`;
                      const count = Object.values(groupedData[year][month]).flat().length;
                      return (
                        <div key={month} style={{ marginBottom: '6px' }}>
                          <div 
                            onClick={() => toggleMonth(monthKey)}
                            style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', padding: '6px 10px', borderLeft: '3px solid var(--brand-primary)', color: 'var(--text-primary)', fontSize: '0.85rem', fontWeight: 500, borderRadius: '0 4px 4px 0', background: 'var(--bg-surface)' }}
                          >
                            {expandedMonths[monthKey] ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            {monthsMap[month]}
                            <span className="saas-badge info" style={{ marginLeft: 'auto' }}>{count}</span>
                          </div>

                          {expandedMonths[monthKey] && (
                            <div style={{ paddingLeft: '18px', marginTop: '6px' }}>
                              {Object.keys(groupedData[year][month]).sort((a,b) => Number(b) - Number(a)).map(day => {
                                const dayKey = `${year}-${month}-${day}`;
                                const dayPatients = groupedData[year][month][day];
                                return (
                                  <div key={day} style={{ marginBottom: '4px' }}>
                                    <div 
                                      onClick={() => toggleDay(dayKey)}
                                      style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', padding: '5px 8px', fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 500 }}
                                    >
                                      {expandedDays[dayKey] ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                      Dia {day}
                                      <span className="saas-badge neutral" style={{ marginLeft: '4px' }}>{dayPatients.length}</span>
                                    </div>
                                    
                                    {expandedDays[dayKey] && (
                                      <div style={{ paddingLeft: '20px', marginTop: '4px' }}>
                                        {dayPatients.map(p => (
                                          <div 
                                            key={p.id}
                                            onClick={() => setSelectedPatient(p)}
                                            style={{ 
                                              padding: '8px 10px', 
                                              background: selectedPatient?.id === p.id ? 'rgba(13, 110, 253, 0.05)' : 'var(--bg-surface)', 
                                              border: `1px solid ${selectedPatient?.id === p.id ? 'var(--brand-primary)' : 'var(--border-color)'}`,
                                              borderRadius: '6px', 
                                              marginBottom: '4px',
                                              cursor: 'pointer',
                                              display: 'flex',
                                              alignItems: 'center',
                                              gap: '10px',
                                              transition: 'all 0.15s ease'
                                            }}
                                          >
                                            <div style={{ width: '30px', height: '30px', borderRadius: '50%', background: 'var(--bg-root)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid var(--border-color)' }}>
                                              <User size={14} color="var(--text-secondary)" />
                                            </div>
                                            <div>
                                              <div style={{ fontWeight: 500, color: 'var(--text-primary)', fontSize: '0.9rem' }}>{formatId(p.id)} - {p.name}</div>
                                              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{formatCPF(p.cpf)}</div>
                                            </div>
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
            ))
          )}
        </div>

        {/* Painel direito — Dossiê do paciente selecionado */}
        {selectedPatient ? (
          <div style={{ flex: '1.5', background: 'var(--bg-surface)', borderRadius: '8px', border: '1px solid var(--border-color)', padding: '24px', overflowY: 'auto', maxHeight: '65vh' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', paddingBottom: '16px', borderBottom: '1px solid var(--border-color)' }}>
              <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <User size={20} color="var(--brand-primary)" />
                Dossiê do Paciente
              </h3>
              <span className={`saas-badge ${selectedPatient.status === 'Alta' ? 'danger' : 'info'}`}>
                {selectedPatient.status}
              </span>
            </div>
            
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '24px' }}>
              <div>
                <label style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.03em' }}>Nome Completo</label>
                <div style={{ fontWeight: 500, marginTop: '4px', fontSize: '0.9rem' }}>{selectedPatient.name}</div>
              </div>
              <div>
                <label style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.03em' }}>CPF / RG</label>
                <div style={{ fontWeight: 500, marginTop: '4px', fontSize: '0.9rem' }}>{formatCPF(selectedPatient.cpf)} / {selectedPatient.rg || 'Não informado'}</div>
              </div>
              <div>
                <label style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.03em' }}>Data de Nascimento</label>
                <div style={{ fontWeight: 500, marginTop: '4px', fontSize: '0.9rem' }}>{selectedPatient.birth_date ? new Date(selectedPatient.birth_date).toLocaleDateString('pt-BR', { timeZone: 'UTC' }) : 'Não informada'}</div>
              </div>
              <div>
                <label style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.03em' }}>Responsável</label>
                <div style={{ fontWeight: 500, marginTop: '4px', fontSize: '0.9rem' }}>{selectedPatient.resp_name || 'N/A'} ({selectedPatient.resp_phone || 'N/A'})</div>
              </div>
            </div>

            {selectedPatient.status === 'Alta' && (
              <>
                <h4 style={{ marginBottom: '12px', color: 'var(--brand-primary)', fontSize: '0.95rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <FileText size={16} /> Dados da Alta
                </h4>
                <div style={{ background: 'var(--bg-root)', padding: '16px', borderRadius: '8px', border: '1px solid var(--border-color)', marginBottom: '24px' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                    <div>
                      <label style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.03em' }}>Tipo de Alta</label>
                      <div style={{ fontWeight: 500, color: 'var(--brand-danger)', marginTop: '4px', fontSize: '0.9rem' }}>{selectedPatient.alta_type || 'Não especificado'}</div>
                    </div>
                    <div>
                      <label style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.03em' }}>Data de Saída</label>
                      <div style={{ fontWeight: 500, marginTop: '4px', fontSize: '0.9rem' }}>{selectedPatient.date ? new Date(selectedPatient.date).toLocaleDateString('pt-BR', { timeZone: 'UTC' }) : 'N/A'}</div>
                    </div>
                  </div>
                </div>
              </>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px', marginBottom: '32px' }}>
              {/* Histórico de Internações */}
              <div>
                <h4 style={{ marginBottom: '12px', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.95rem', fontWeight: 600 }}>
                  <FileText size={16} /> Histórico de Internações
                </h4>
                {patientHistory.length === 0 ? (
                  <div style={{ padding: '16px', textAlign: 'center', background: 'var(--bg-root)', borderRadius: '8px', color: 'var(--text-secondary)', fontSize: '0.85rem', border: '1px solid var(--border-color)' }}>Nenhum registro.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {patientHistory.map((h: any, i: number) => {
                      const start = new Date(h.admission_date);
                      const end = new Date(h.discharge_date);
                      const months = Math.max(1, Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24 * 30)));
                      return (
                        <div key={i} style={{ padding: '12px', background: 'var(--bg-root)', border: '1px solid var(--border-color)', borderRadius: '8px', fontSize: '0.85rem' }}>
                          <strong style={{ display: 'block', marginBottom: '4px', color: 'var(--text-primary)' }}>{start.toLocaleDateString('pt-BR', {timeZone: 'UTC'})} até {end.toLocaleDateString('pt-BR', {timeZone: 'UTC'})} ({months} mês{months > 1 ? 'es' : ''})</strong>
                          <span style={{ color: 'var(--text-secondary)' }}>Motivo: {h.reason || 'Alta médica'}</span>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* Registro de Saídas */}
              <div>
                <h4 style={{ marginBottom: '12px', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.95rem', fontWeight: 600 }}>
                  <FileText size={16} /> Registro de Saídas / Ressocialização
                </h4>
                {patientRessoc.length === 0 ? (
                  <div style={{ padding: '16px', textAlign: 'center', background: 'var(--bg-root)', borderRadius: '8px', color: 'var(--text-secondary)', fontSize: '0.85rem', border: '1px solid var(--border-color)' }}>Nenhum registro.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {patientRessoc.map((r: any, i: number) => (
                      <div key={i} style={{ padding: '12px', background: 'var(--bg-root)', border: '1px solid var(--border-color)', borderRadius: '8px', fontSize: '0.85rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                          <strong style={{ color: 'var(--text-primary)' }}>{new Date(r.data_saida).toLocaleDateString('pt-BR', {timeZone: 'UTC'})} até {new Date(r.data_retorno).toLocaleDateString('pt-BR', {timeZone: 'UTC'})}</strong>
                          <span style={{ background: '#DBEAFE', color: '#1E40AF', padding: '2px 8px', borderRadius: '12px', fontSize: '0.75rem' }}>{r.tipo}</span>
                        </div>
                        <span style={{ color: 'var(--text-secondary)' }}>Responsável: {r.responsavel_nome || 'N/A'} | Motivo: {r.motivo || 'Nenhum'}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Dossiê por Setor — sub-módulos colapsáveis alimentados pelo dossiê agregado */}
            <h4 style={{ marginBottom: '12px', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.95rem', fontWeight: 600 }}>
              <Archive size={16} /> Dossiê por Setor
            </h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '32px' }}>
              {dossierSectors.map(sector => {
                const total = sectorTotal(sector);
                const isOpen = expandedSector === sector.key;
                return (
                  <div key={sector.key} style={{ border: '1px solid var(--border-color)', borderRadius: '8px', overflow: 'hidden', background: 'var(--bg-root)' }}>
                    <div
                      onClick={() => setExpandedSector(isOpen ? null : sector.key)}
                      style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '12px 16px', cursor: 'pointer', background: 'var(--bg-surface)' }}
                    >
                      {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                      {sector.icon}
                      <span style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.9rem' }}>{sector.title}</span>
                      <span className="saas-badge neutral" style={{ marginLeft: 'auto' }}>{total} registro{total === 1 ? '' : 's'}</span>
                    </div>
                    {isOpen && (
                      <div style={{ padding: '12px 16px' }}>
                        {total === 0 ? (
                          <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', textAlign: 'center', padding: '8px' }}>Nenhum registro deste setor.</div>
                        ) : (
                          sector.groups.filter((g: any) => (g.items?.length || 0) > 0).map((g: any) => (
                            <div key={g.label} style={{ marginBottom: '12px' }}>
                              <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--brand-primary)', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.03em' }}>{g.label} ({g.items.length})</div>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                {g.items.map((item: any, idx: number) => (
                                  <div key={idx} style={{ padding: '8px 10px', background: 'var(--bg-surface)', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '0.8rem', color: 'var(--text-secondary)', wordBreak: 'break-word' }}>
                                    {entrySummary(item) || 'Registro sem detalhes textuais.'}
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <h4 style={{ marginBottom: '12px', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.95rem', fontWeight: 600 }}>
              <FileText size={16} /> Histórico de Arquivos e Documentos
            </h4>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {documents.length === 0 ? (
                <div style={{ padding: '24px', textAlign: 'center', background: 'var(--bg-root)', borderRadius: '8px', color: 'var(--text-secondary)', fontSize: '0.85rem', border: '1px solid var(--border-color)' }}>
                  Nenhum arquivo ou documento gerado para este paciente.
                </div>
              ) : (
                documents.map((doc, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', background: 'var(--bg-root)', border: '1px solid var(--border-color)', borderRadius: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <div style={{ background: '#DBEAFE', padding: '8px', borderRadius: '6px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <FileText size={18} color="#1D4ED8" />
                      </div>
                      <div>
                        <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.9rem' }}>{doc.type}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Gerado em: {new Date(doc.created_at).toLocaleString('pt-BR')}</div>
                      </div>
                    </div>
                    <button 
                      onClick={() => handlePrintDoc(doc)}
                      className="saas-btn saas-btn-outline"
                    >
                      <Printer size={14} /> Imprimir
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : (
          <div style={{ flex: '1.5', background: 'var(--bg-root)', borderRadius: '8px', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)', padding: '40px' }}>
            <Archive size={48} color="var(--border-color)" style={{ marginBottom: '16px' }} />
            <p style={{ fontSize: '0.95rem', fontWeight: 500 }}>Selecione um paciente</p>
            <p style={{ fontSize: '0.8rem', marginTop: '4px' }}>Clique em um nome na lista ao lado para visualizar o dossiê completo.</p>
          </div>
        )}
      </div>
      </>)}

      {mode === 'colaboradores' && (
        <div style={{ display: 'flex', gap: '20px', minHeight: '500px' }}>
          {/* Painel esquerdo — lista de colaboradores */}
          <div style={{ flex: '1', background: 'var(--bg-root)', borderRadius: '8px', border: '1px solid var(--border-color)', padding: '16px', overflowY: 'auto', maxHeight: '65vh' }}>
            <h4 style={{ color: 'var(--text-secondary)', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.9rem', fontWeight: 600 }}>
              <Briefcase size={16} /> Colaboradores
            </h4>
            {collaborators.filter(c => !searchTerm || c.name?.toLowerCase().includes(searchTerm.toLowerCase())).length === 0 ? (
              <div style={{ textAlign: 'center', padding: '20px', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Nenhum colaborador encontrado.</div>
            ) : (
              collaborators
                .filter(c => !searchTerm || c.name?.toLowerCase().includes(searchTerm.toLowerCase()))
                .map(c => (
                  <div key={c.id} onClick={() => setSelectedCollaborator(c)}
                    style={{ padding: '8px 10px', background: selectedCollaborator?.id === c.id ? 'var(--bg-surface)' : 'transparent', border: `1px solid ${selectedCollaborator?.id === c.id ? 'var(--brand-primary)' : 'transparent'}`, borderRadius: '6px', marginBottom: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div style={{ width: '30px', height: '30px', borderRadius: '50%', background: 'var(--bg-surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid var(--border-color)' }}>
                      <User size={14} color="var(--text-secondary)" />
                    </div>
                    <div>
                      <div style={{ fontWeight: 500, color: 'var(--text-primary)', fontSize: '0.9rem' }}>{c.name}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{c.role || 'Colaborador'}{c.status && c.status !== 'Ativo' ? ` · ${c.status}` : ''}</div>
                    </div>
                  </div>
                ))
            )}
          </div>

          {/* Painel direito — histórico do colaborador */}
          {selectedCollaborator ? (
            <div style={{ flex: '1.5', background: 'var(--bg-surface)', borderRadius: '8px', border: '1px solid var(--border-color)', padding: '24px', overflowY: 'auto', maxHeight: '65vh' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', paddingBottom: '16px', borderBottom: '1px solid var(--border-color)' }}>
                <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Briefcase size={20} color="var(--brand-primary)" /> {selectedCollaborator.name}
                </h3>
                <span className="saas-badge info">{selectedCollaborator.role || 'Colaborador'}</span>
              </div>

              {/* Atestados */}
              <h4 style={{ marginBottom: '12px', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.95rem', fontWeight: 600 }}>
                <Stethoscope size={16} color="#DC2626" /> Atestados Médicos ({collabCerts.length})
              </h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '28px' }}>
                {collabCerts.length === 0 ? (
                  <div style={{ padding: '16px', textAlign: 'center', background: 'var(--bg-root)', borderRadius: '8px', color: 'var(--text-secondary)', fontSize: '0.85rem', border: '1px solid var(--border-color)' }}>Nenhum atestado registrado.</div>
                ) : (
                  collabCerts.map(c => (
                    <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', padding: '12px 16px', background: 'var(--bg-root)', border: '1px solid var(--border-color)', borderRadius: '8px', gap: '12px' }}>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.9rem' }}>
                          Emitido em {c.date ? new Date(c.date + 'T00:00:00').toLocaleDateString('pt-BR') : '-'}
                          {c.approved ? <span style={{ marginLeft: '8px', fontSize: '0.75rem', color: '#10B981', fontWeight: 'bold' }}>✓ Aprovado</span> : null}
                        </div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                          Afastamento: {c.start_date ? new Date(c.start_date + 'T00:00:00').toLocaleDateString('pt-BR') : '-'} {c.end_date ? `a ${new Date(c.end_date + 'T00:00:00').toLocaleDateString('pt-BR')}` : ''}
                        </div>
                        {c.doctor_name && <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Dr(a). {c.doctor_name} {c.crm ? `(${c.crm})` : ''}</div>}
                        {c.diagnosis && <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Diagnóstico: {c.diagnosis}</div>}
                        {c.file_name && <div style={{ fontSize: '0.75rem', color: '#4338CA', marginTop: '2px' }}>📎 {c.file_name}</div>}
                      </div>
                      <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                        {c.file_data && (
                          <button onClick={() => window.open(c.file_data, '_blank')} title="Visualizar arquivo" className="saas-btn saas-btn-outline" style={{ padding: '6px 10px' }}><Eye size={14} /></button>
                        )}
                        <button onClick={() => printCertificate(c)} title="Imprimir atestado" className="saas-btn saas-btn-outline" style={{ padding: '6px 10px', display: 'flex', alignItems: 'center', gap: '4px' }}><Printer size={14} /> Imprimir</button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Folhas de Ponto por competência */}
              <h4 style={{ marginBottom: '12px', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.95rem', fontWeight: 600 }}>
                <Clock size={16} color="#0D6EFD" /> Folhas de Ponto ({pontoMonths.length})
              </h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {pontoMonths.length === 0 ? (
                  <div style={{ padding: '16px', textAlign: 'center', background: 'var(--bg-root)', borderRadius: '8px', color: 'var(--text-secondary)', fontSize: '0.85rem', border: '1px solid var(--border-color)' }}>Nenhuma folha de ponto registrada.</div>
                ) : (
                  pontoMonths.map((grp: any) => (
                    <div key={grp.key} style={{ padding: '14px 16px', background: 'var(--bg-root)', border: '1px solid var(--border-color)', borderRadius: '8px', borderLeft: `4px solid ${grp.signed ? '#10B981' : grp.allValidated ? '#0D6EFD' : '#F59E0B'}` }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
                        <div>
                          <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.9rem' }}>{MONTH_LABELS[grp.month - 1]} / {grp.year}</div>
                          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                            {grp.records.length} dia(s) · {grp.totalHours.toFixed(1).replace('.', ',')}h · {grp.allValidated ? 'Validado' : 'Em aberto'}
                          </div>
                          {grp.signed && (
                            <div style={{ fontSize: '0.75rem', color: '#10B981', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <CheckCircle size={12} /> Assinado ({grp.signed.signed_file_name}) — por {grp.signed.signed_by} em {grp.signed.signed_at ? new Date(grp.signed.signed_at).toLocaleDateString('pt-BR') : '-'}
                            </div>
                          )}
                        </div>
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          <button onClick={() => printCollabSheet(grp)} title="Reimprimir folha do mês" className="saas-btn saas-btn-outline" style={{ padding: '6px 10px', display: 'flex', alignItems: 'center', gap: '4px' }}><Printer size={14} /> Imprimir folha</button>
                          {grp.signed && (
                            <button onClick={() => {
                              const link = document.createElement('a');
                              link.href = `data:${grp.signed.signed_file_type};base64,${grp.signed.signed_file_data}`;
                              link.download = grp.signed.signed_file_name || 'folha-assinada';
                              link.click();
                            }} title="Baixar arquivo assinado" className="saas-btn saas-btn-outline" style={{ padding: '6px 10px', display: 'flex', alignItems: 'center', gap: '4px' }}><Download size={14} /> Assinado</button>
                          )}
                          <label style={{ display: 'flex', alignItems: 'center', gap: '4px', background: '#E0E7FF', color: '#4338CA', padding: '6px 10px', borderRadius: '6px', cursor: 'pointer', fontSize: '0.82rem', fontWeight: 500 }}>
                            <Upload size={14} /> {grp.signed ? 'Substituir assinado' : 'Subir assinado'}
                            <input type="file" accept=".pdf,image/*" style={{ display: 'none' }} onChange={e => {
                              const file = e.target.files?.[0];
                              if (file) { setUploadingMonth(grp.key); handleUploadSigned(grp, file); }
                              e.target.value = '';
                            }} />
                          </label>
                        </div>
                      </div>
                      {uploadingMonth === grp.key && <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '6px' }}>Enviando arquivo...</div>}
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : (
            <div style={{ flex: '1.5', background: 'var(--bg-root)', borderRadius: '8px', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)', padding: '40px' }}>
              <Briefcase size={48} color="var(--border-color)" style={{ marginBottom: '16px' }} />
              <p style={{ fontSize: '0.95rem', fontWeight: 500 }}>Selecione um colaborador</p>
              <p style={{ fontSize: '0.8rem', marginTop: '4px' }}>Veja atestados e folhas de ponto, reimprima e registre o documento assinado.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default ArquivoMorto;

import React, { useState, useEffect, useRef } from 'react';
import { formatPhone, formatCPF, formatCEP, formatCNPJ, formatRG, formatCurrency } from '../../utils/formatters';
import { BANKS, bankLabel } from '../../data/banks';
import { printMonthlyPontoSheet } from '../../utils/pontoSheet';
import { compressImageToDataUrl } from '../../utils/imageCompress';
import { Users, FileText, Briefcase, Calendar, Clock, Plus, Search, ChevronLeft, Save, Shield, CheckCircle, X, Upload, Eye, Trash2, Edit2, CheckCheck, Stethoscope, Printer, Lock, MapPin, CreditCard, Building } from 'lucide-react';
import { useToast } from '../../components/ToastContext';
import { getIpc } from '../../utils/ipc';
import { useRealtimeRefetch } from '../../hooks/useRealtimeSync';
import DossieUploadWidget from '../../components/DossieUploadWidget';

// Espelho apenas cosmético da Matriz de Acesso por Setor — quem decide de fato
// os módulos gravados é o backend (electron/main.cjs), este mapa só mostra
// ao gestor de RH uma prévia do que será liberado automaticamente.
const SETOR_MODULOS_PREVIEW: Record<string, string[]> = {
  'Diretor/Admin': ['ACESSO_TOTAL'],
  'Financeiro': ['INICIO', 'FINANCEIRO', 'RH', 'ARQUIVO_PERMANENTE'],
  'Administrativo': ['INICIO', 'ADMINISTRATIVO', 'MATRICIAMENTO', 'ARQUIVO_PERMANENTE'],
  'Médico': ['INICIO', 'MEDICO', 'ENFERMAGEM', 'MATRICIAMENTO', 'ARQUIVO_PERMANENTE'],
  'Enfermagem': ['INICIO', 'ENFERMAGEM', 'MATRICIAMENTO', 'ARQUIVO_PERMANENTE'],
  'Psicologia': ['INICIO', 'PSICOLOGIA', 'MATRICIAMENTO', 'ARQUIVO_PERMANENTE'],
  'Serviço Social': ['INICIO', 'SERVICO_SOCIAL', 'MATRICIAMENTO', 'ARQUIVO_PERMANENTE'],
  'Farmácia': ['INICIO', 'FARMACIA', 'MATRICIAMENTO', 'ARQUIVO_PERMANENTE'],
  'Nutrição': ['INICIO', 'NUTRICAO', 'MATRICIAMENTO', 'ARQUIVO_PERMANENTE'],
  'Monitoria': ['INICIO', 'MONITORIA', 'MATRICIAMENTO', 'ARQUIVO_PERMANENTE'],
};

export const RecursosHumanos = ({ currentUser, onUpdateOwnPhoto }: { currentUser?: any; onUpdateOwnPhoto?: (photo: string | null) => void } = {}) => {
  const { addToast } = useToast();
  const [activeTab, setActiveTab] = useState('funcionarios');
  const [collaborators, setCollaborators] = useState<any[]>([]);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [newSchedule, setNewSchedule] = useState({ name: '', type: 'Escala', description: '' });
  const [photoBase64, setPhotoBase64] = useState(''); // foto do colaborador (data URI)

  // --- Ponto states ---
  const [pontoMonth, setPontoMonth] = useState(() => {
    const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const [pontoCollaborator, setPontoCollaborator] = useState<string>('');
  const [timeRecords, setTimeRecords] = useState<any[]>([]);
  const [justifications, setJustifications] = useState<any[]>([]);
  const [certificates, setCertificates] = useState<any[]>([]);
  const [editingRecord, setEditingRecord] = useState<any>(null);
  const [pontoAddMenu, setPontoAddMenu] = useState(false);   // dropdown do "Novo Registro"
  const [mesGridOpen, setMesGridOpen] = useState(false);     // modal grid do mês
  const [mesGrid, setMesGrid] = useState<any[]>([]);
  const [mesSaving, setMesSaving] = useState(false);
  const [editingJustification, setEditingJustification] = useState<any>(null);
  const [editingCertificate, setEditingCertificate] = useState<any>(null);
  const [pontoSubTab, setPontoSubTab] = useState<'registros' | 'justificativas' | 'atestados'>('registros');

  const fetchPontoData = async () => {
    const ipc = getIpc();
    if (!ipc) return;
    const [y, m] = pontoMonth.split('-');
    const recs = await ipc.invoke('get-time-records', { month: m, year: y });
    const justs = await ipc.invoke('get-ponto-justifications', {});
    const certs = await ipc.invoke('get-medical-certificates', {});
    setTimeRecords(recs || []);
    setJustifications(justs || []);
    setCertificates(certs || []);
  };

  // Abre o grid editável de todos os dias do mês vigente (pré-preenchido com o que já existir)
  const openMesGrid = () => {
    if (!pontoCollaborator) { addToast('Selecione um colaborador no filtro acima.', 'error'); return; }
    const [y, m] = pontoMonth.split('-').map(Number);
    const dias = new Date(y, m, 0).getDate();
    const linhas = [];
    for (let d = 1; d <= dias; d++) {
      const date = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const ex = timeRecords.find(r => String(r.collaborator_id) === String(pontoCollaborator) && r.date === date);
      linhas.push({
        date,
        entry_morning: ex?.entry_morning || '', exit_morning: ex?.exit_morning || '',
        entry_afternoon: ex?.entry_afternoon || '', exit_afternoon: ex?.exit_afternoon || '',
        record_type: ex?.record_type || 'TRABALHO',
      });
    }
    setMesGrid(linhas);
    setMesGridOpen(true);
    setPontoAddMenu(false);
  };

  const setMesCell = (i: number, key: string, val: string) => {
    setMesGrid(prev => prev.map((row, idx) => idx === i ? { ...row, [key]: val } : row));
  };

  const saveMesGrid = async () => {
    const ipc = getIpc(); if (!ipc) return;
    setMesSaving(true);
    try {
      // Envia só as linhas com algum preenchimento
      const records = mesGrid.filter(r => r.entry_morning || r.exit_morning || r.entry_afternoon || r.exit_afternoon || r.record_type !== 'TRABALHO');
      await ipc.invoke('save-time-records-bulk', { collaborator_id: Number(pontoCollaborator), records });
      addToast(`${records.length} dia(s) salvos.`, 'success');
      setMesGridOpen(false);
      fetchPontoData();
    } catch (e: any) { addToast(e?.message || 'Erro ao salvar registros do mês.', 'error'); }
    finally { setMesSaving(false); }
  };

  // Fechar Ponto do Mês: sela o mês do colaborador (vai p/ Arquivo Morto, some do RH)
  const handleCloseMonth = async () => {
    if (!pontoCollaborator) { addToast('Selecione um colaborador no filtro acima.', 'error'); return; }
    const [y, m] = pontoMonth.split('-').map(Number);
    const collab = collaborators.find(c => String(c.id) === String(pontoCollaborator));
    if (!window.confirm(`Fechar (selar) o ponto de ${collab?.name || 'o colaborador'} em ${String(m).padStart(2, '0')}/${y}?\n\nApós fechar, o mês não poderá mais ser editado e passa a constar apenas no Arquivo Permanente.`)) return;
    try {
      const ipc = getIpc(); if (!ipc) return;
      const res = await ipc.invoke('close-month-ponto', { collaborator_id: Number(pontoCollaborator), month: m, year: y });
      addToast(`Ponto fechado (${res.afetados} registros selados).`, 'success');
      fetchPontoData();
    } catch (e: any) { addToast(e?.message || 'Erro ao fechar o ponto.', 'error'); }
  };

  // Imprime a folha de ponto do mês (A4) para o colaborador selecionado no filtro.
  const handlePrintPontoSheet = () => {
    if (!pontoCollaborator) { addToast('Selecione um colaborador no filtro acima.', 'error'); return; }
    const [year, month] = pontoMonth.split('-').map(Number);
    const collab = collaborators.find(c => String(c.id) === String(pontoCollaborator));
    const recs = timeRecords.filter(r => String(r.collaborator_id) === String(pontoCollaborator));
    if (recs.length === 0) { addToast('Nenhum registro de ponto neste mês para o colaborador.', 'error'); return; }
    printMonthlyPontoSheet({
      clinica: { nome: clinicaData.nome, cnpj: clinicaData.cnpj, endereco: clinicaData.endereco },
      collaboratorName: collab?.name || 'Colaborador',
      collaboratorRole: collab?.role,
      month, year,
      records: recs,
    });
  };

  // Finaliza (valida) o mês do colaborador e, em seguida, imprime a folha.
  const handleFinalizeMonth = async () => {
    if (!pontoCollaborator) { addToast('Selecione um colaborador no filtro acima.', 'error'); return; }
    const [year, month] = pontoMonth.split('-').map(Number);
    const collab = collaborators.find(c => String(c.id) === String(pontoCollaborator));
    const recs = timeRecords.filter(r => String(r.collaborator_id) === String(pontoCollaborator));
    if (recs.length === 0) { addToast('Nenhum registro de ponto neste mês para o colaborador.', 'error'); return; }
    if (!window.confirm(`Finalizar o ponto de ${collab?.name || 'colaborador'} em ${String(month).padStart(2, '0')}/${year}?\nTodos os registros serão marcados como Validados e a folha será impressa para assinatura.`)) return;
    const ipc = getIpc();
    if (!ipc) return;
    try {
      await ipc.invoke('finalize-month-ponto', { collaborator_id: pontoCollaborator, month, year, collaborator_name: collab?.name, records: recs });
      addToast('Mês finalizado. Gerando folha para impressão...', 'success');
      await fetchPontoData();
      printMonthlyPontoSheet({
        clinica: { nome: clinicaData.nome, cnpj: clinicaData.cnpj, endereco: clinicaData.endereco },
        collaboratorName: collab?.name || 'Colaborador',
        collaboratorRole: collab?.role,
        month, year,
        records: recs.map(r => ({ ...r, status: 'Validado' })),
      });
    } catch (e: any) {
      addToast(e?.message || 'Falha ao finalizar o mês.', 'error');
    }
  };

  useEffect(() => {
    fetchCollaborators();
    fetchClinicaData();
    fetchSchedules();
    fetchPontoData();
  }, [activeTab, pontoMonth]);

  useEffect(() => {
    if (pontoCollaborator) {
      fetchPontoData();
    }
  }, [pontoCollaborator]);

  const fetchCollaborators = async () => {
    const ipc = getIpc();
    if (ipc) {
      const data = await ipc.invoke('get-collaborators');
      setCollaborators(data || []);
    }
  };

  // Tempo real: outro usuário cadastrou/editou um colaborador (Electron local
  // ou navegador na LAN) → a lista de "Colaboradores"/"Quadro de Acessos"
  // recarrega sozinha, sem precisar trocar de aba ou dar F5.
  useRealtimeRefetch('RH', fetchCollaborators);

  const fetchSchedules = async () => {
    const ipc = getIpc();
    if (ipc) {
      const data = await ipc.invoke('get-work-schedules');
      setSchedules(data || []);
    }
  };

  const handleCreateSchedule = async () => {
    if (!newSchedule.name.trim()) {
      addToast('Informe o nome da escala/plantão.', 'error');
      return;
    }
    const ipc = getIpc();
    if (ipc) {
      try {
        await ipc.invoke('create-work-schedule', newSchedule);
        setNewSchedule({ name: '', type: 'Escala', description: '' });
        fetchSchedules();
        addToast('Escala/plantão criado com sucesso!', 'success');
      } catch (err: any) {
        addToast(err?.message || 'Erro ao criar escala.', 'error');
      }
    }
  };

  const handleDeleteSchedule = async (id: number) => {
    const ipc = getIpc();
    if (ipc) {
      await ipc.invoke('delete-work-schedule', id);
      fetchSchedules();
      addToast('Escala/plantão removido.', 'success');
    }
  };

  const fetchClinicaData = async () => {
    const ipc = getIpc();
    if (ipc) {
      const data = await ipc.invoke('get-clinica-dados');
      if (data) setClinicaData(data);
    }
  };

  const [isCreating, setIsCreating] = useState(false);
  const [viewingCollaborator, setViewingCollaborator] = useState<any>(null);
  const [pinRevealModal, setPinRevealModal] = useState<{ pin: string } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  
  const [clinicaData, setClinicaData] = useState({
    nome: '', cnpj: '', razao_social: '', endereco: '', telefone: '', responsavel_admin: '', crm_responsavel: ''
  });
  const [editingId, setEditingId] = useState<number | null>(null);
  const [isEditingPassword, setIsEditingPassword] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');

  const [formData, setFormData] = useState({
    nome: '', cpf: '', rg: '', dataNascimento: '', genero: '', estadoCivil: '', nomeMae: '',
    telefone: '', email: '', emailCorp: '',
    cep: '', logradouro: '', numero: '', complemento: '', bairro: '', cidade: '', uf: '',
    cargo: '', departamento: '', responsavelSetor: false, tipoContrato: '', cargaHoraria: '', salario: '', dataAdmissao: '', valeTransporte: '', insalubridade: '', adicionalNoturno: '', gratificacaoFixa: '',
    banco: '', agencia: '', conta: '', tipoConta: '', chavePix: '',
    registroConselho: '', ufConselho: '', especialidade: '',
    hasSystemAccess: false, systemLogin: '', systemPassword: '', confirmPassword: ''
  });

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    let { name, value, type, checked } = e.target as any;
    if (name === 'cpf' || name === 'systemLogin' || name === 'chavePix') {
        if (name === 'cpf' || value.match(/^\d{3}\.\d{3}\.\d{3}\-\d{2}$/)) {
            value = formatCPF(value);
        }
    }
    if (name === 'phone' || name === 'telefone' || name === 'celular' || name === 'contatoEmergencia' || name === 'systemPhone') value = formatPhone(value);
    if (name === 'rg') value = formatRG(value);
    if (['salario', 'valeTransporte', 'insalubridade', 'adicionalNoturno', 'gratificacaoFixa'].includes(name)) value = formatCurrency(value);
    setFormData(prev => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));
  };

  const handleCepChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    let val = e.target.value.replace(/\D/g, '');
    let formattedCep = val;
    if (val.length > 5) {
      formattedCep = val.replace(/^(\d{5})(\d{1,3})/, '$1-$2');
    }
    setFormData(prev => ({ ...prev, cep: formattedCep }));

    if (val.length === 8) {
      try {
        const response = await fetch(`https://viacep.com.br/ws/${val}/json/`);
        const data = await response.json();
        if (!data.erro) {
          setFormData(prev => ({
            ...prev,
            logradouro: data.logradouro,
            bairro: data.bairro,
            cidade: data.localidade,
            uf: data.uf,
            cep: formattedCep
          }));
          addToast('Endereço preenchido via CEP', 'success');
        } else {
          addToast('CEP não encontrado', 'error');
        }
      } catch (err) {
        console.error('Erro ao buscar CEP', err);
        addToast('Erro ao buscar CEP', 'error');
      }
    }
  };

  const handlePhoneChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData(prev => ({ ...prev, telefone: formatPhone(e.target.value) }));
  };

  const handleSave = async () => {
    // Trava contra duplo-submit (duplo clique/duplo disparo do evento): sem isso,
    // dois create-collaborator concorrentes podem gerar dois registros ou uma
    // resposta de "login já em uso" pisar em cima da resposta de sucesso.
    if (isSaving) return;
    setIsSaving(true);
    try {
      await doSave();
    } finally {
      setIsSaving(false);
    }
  };

  const doSave = async () => {
    if (formData.hasSystemAccess) {
      if (!formData.systemLogin || !formData.systemPassword) {
        addToast('Login e Senha são obrigatórios para liberar o acesso ao sistema.', 'error');
        return;
      }
      if (formData.systemPassword !== formData.confirmPassword) {
        addToast('As senhas não coincidem.', 'error');
        return;
      }
      const passRegex = /^(?=.*[A-Z])(?=.*\d)(?=.*[^a-zA-Z\d]).{8,}$/;
      if (!passRegex.test(formData.systemPassword)) {
        addToast('A senha deve ter no mínimo 8 caracteres, uma letra maiúscula, um número e um caractere especial.', 'error');
        return;
      }
      // Validação local de unicidade do login (também checada no main, mas falha rápido aqui)
      const duplicate = collaborators.find(c =>
        c.formData?.systemLogin === formData.systemLogin && c.id !== editingId
      );
      if (duplicate) {
        addToast(`Já existe um colaborador com o login "${formData.systemLogin}".`, 'error');
        return;
      }
    }

    if (!formData.nome || !formData.cargo) {
      addToast('Nome e Cargo são obrigatórios.', 'error');
      return;
    }

    // Importante: NUNCA persistir senha em texto puro. O main process faz hash
    // e armazena em password_hash. O frontend envia a senha crua uma única vez
    // e o main devolve só o hash. A form_data persistida não guarda systemPassword.
    const { systemPassword, confirmPassword, ...formDataSafe } = formData;

    const payload = {
      name: formData.nome,
      role: formData.cargo,
      department: formData.departamento || 'Não Informado',
      status: 'Ativo',
      phone: formData.telefone,
      email: formData.emailCorp || formData.email,
      formData: formDataSafe,
      // Remuneração como campos top-level → colunas dedicadas NUMERIC no banco.
      // O main faz o parse de moeda (parseMoney) e remove do form_data.
      contract_type: formData.tipoContrato,
      base_salary: formData.salario,
      admission_date: formData.dataAdmissao,
      transport_allowance: formData.valeTransporte,
      unhealthiness_bonus: formData.insalubridade,
      night_shift_bonus: formData.adicionalNoturno,
      fixed_bonus: formData.gratificacaoFixa,
      // Dados bancários → colunas dedicadas (alimentam remessa CNAB em lote)
      bank_code: formData.banco,
      agency: formData.agencia,
      account_number: formData.conta,
      account_type: formData.tipoConta,
      pix_key: formData.chavePix,
      photo_base64: photoBase64 || null,
      // senha plaintext vai SÓ por canal seguro, tratada pelo main
      plainPassword: formData.hasSystemAccess ? formData.systemPassword : null,
    };

    // Regra de ouro: capturar sucesso/erro. Nunca falhar em silêncio.
    try {
      let res: any;
      if (editingId) {
        res = await getIpc()!.invoke('update-collaborator', { ...payload, id: editingId });
      } else {
        res = await getIpc()!.invoke('create-collaborator', payload);
      }
      // O backend nunca rejeita a Promise nestes dois canais: falha vem como
      // { success:false, error } — precisa ser checado explicitamente aqui,
      // senão o erro passa batido e o formulário "fecha" como se tivesse salvo.
      if (res?.success === false) {
        addToast(`Erro ao salvar colaborador: ${res.error || 'falha desconhecida no backend'}`, 'error');
        return;
      }
      // Defensivo: aceita tanto { pin_arquivo } quanto { data: { pin_arquivo } },
      // caso o formato de retorno mude no backend.
      const pinRecebido = res?.pin_arquivo ?? res?.data?.pin_arquivo;
      if (pinRecebido) {
        setPinRevealModal({ pin: pinRecebido });
      }
      // Se o colaborador editado é o próprio usuário logado, sincroniza a foto
      // no estado global (App) na hora — Avatar do sidebar e Chat refletem sem
      // precisar de novo login.
      if (editingId && currentUser?.id === editingId) {
        onUpdateOwnPhoto?.(photoBase64 || null);
      }
      await fetchCollaborators();
    } catch (err: any) {
      // Erro do backend (ex.: SQL) → toast vermelho detalhado, mantém o formulário preenchido
      addToast(`Erro ao salvar colaborador: ${err?.message || err}`, 'error');
      return;
    }

    // Sucesso → limpa o formulário e confirma
    setIsCreating(false);
    setEditingId(null);
    setPhotoBase64('');
    if (!editingId && formData.hasSystemAccess) {
      addToast('Colaborador e credenciais de acesso criados com sucesso.', 'success');
    } else {
      addToast(editingId ? 'Colaborador atualizado com sucesso!' : 'Colaborador cadastrado com sucesso!', 'success');
    }

    setFormData({
      nome: '', cpf: '', rg: '', dataNascimento: '', genero: '', estadoCivil: '', nomeMae: '',
      telefone: '', email: '', emailCorp: '',
      cep: '', logradouro: '', numero: '', complemento: '', bairro: '', cidade: '', uf: '',
      cargo: '', departamento: '', responsavelSetor: false, tipoContrato: '', cargaHoraria: '', salario: '', dataAdmissao: '', valeTransporte: '', insalubridade: '', adicionalNoturno: '', gratificacaoFixa: '',
      banco: '', agencia: '', conta: '', tipoConta: '', chavePix: '',
      registroConselho: '', ufConselho: '', especialidade: '',
      hasSystemAccess: false, systemLogin: '', systemPassword: '', confirmPassword: ''
    });
  };

  
  const getPasswordColor = () => {
    if (!formData.systemPassword) return 'rgba(13, 110, 253, 0.3)';
    const passRegex = /^(?=.*[A-Z])(?=.*\d)(?=.*[^a-zA-Z\d]).{8,}$/;
    return passRegex.test(formData.systemPassword) ? '#10B981' : '#EF4444';
  };

  const getConfirmPasswordColor = () => {
    if (!formData.confirmPassword) return 'rgba(13, 110, 253, 0.3)';
    return formData.confirmPassword === formData.systemPassword ? '#10B981' : '#EF4444';
  };

  const filteredCollaborators = collaborators.filter(c => 
    c.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    c.role.toLowerCase().includes(searchTerm.toLowerCase())
  );

  // Ponto do colaborador+mês selecionados. Registros selados (archived) somem da
  // tela principal e ficam só no Arquivo Morto.
  const monthRecords = timeRecords.filter(r => String(r.collaborator_id) === String(pontoCollaborator) && (r.date || '').startsWith(pontoMonth));
  const monthClosed = monthRecords.length > 0 && monthRecords.some(r => r.archived);
  const visibleTimeRecords = timeRecords.filter(r => !r.archived);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: '#F8FAFC' }}>
      
      {/* HEADER DA PÁGINA E TABS */}
      <div style={{ padding: '30px', background: 'white', borderBottom: '1px solid #E2E8F0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.8rem', color: '#1E293B', display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Briefcase size={28} color="#0D6EFD" /> Recursos Humanos
          </h1>
          <p style={{ color: '#64748B', margin: '5px 0 0 0', fontSize: '0.9rem' }}>Gestão de equipe, plantões e credenciais.</p>
        </div>
        
        <div style={{ display: 'flex', background: '#F1F5F9', padding: '4px', borderRadius: '9999px' }}>
          <button onClick={() => {setActiveTab('funcionarios'); setIsCreating(false); setViewingCollaborator(null); setEditingId(null);}} style={{ padding: '8px 16px', borderRadius: '9999px', border: 'none', background: activeTab === 'funcionarios' ? '#0D6EFD' : 'transparent', color: activeTab === 'funcionarios' ? 'white' : '#64748B', cursor: 'pointer', fontWeight: activeTab === 'funcionarios' ? 'bold' : 'normal', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Users size={18} /> Colaboradores
          </button>
          <button onClick={() => setActiveTab('ponto')} style={{ padding: '8px 16px', borderRadius: '9999px', border: 'none', background: activeTab === 'ponto' ? '#0D6EFD' : 'transparent', color: activeTab === 'ponto' ? 'white' : '#64748B', cursor: 'pointer', fontWeight: activeTab === 'ponto' ? 'bold' : 'normal', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Clock size={18} /> Controle de Ponto
          </button>
          <button onClick={() => setActiveTab('escalas')} style={{ padding: '8px 16px', borderRadius: '9999px', border: 'none', background: activeTab === 'escalas' ? '#0D6EFD' : 'transparent', color: activeTab === 'escalas' ? 'white' : '#64748B', cursor: 'pointer', fontWeight: activeTab === 'escalas' ? 'bold' : 'normal', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Calendar size={18} /> Escalas e Plantões
          </button>
          <button onClick={() => setActiveTab('documentos')} style={{ padding: '8px 16px', borderRadius: '9999px', border: 'none', background: activeTab === 'documentos' ? '#0D6EFD' : 'transparent', color: activeTab === 'documentos' ? 'white' : '#64748B', cursor: 'pointer', fontWeight: activeTab === 'documentos' ? 'bold' : 'normal', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FileText size={18} /> Documentação
          </button>
          <button onClick={() => setActiveTab('acessos')} style={{ padding: '8px 16px', borderRadius: '9999px', border: 'none', background: activeTab === 'acessos' ? '#0D6EFD' : 'transparent', color: activeTab === 'acessos' ? 'white' : '#64748B', cursor: 'pointer', fontWeight: activeTab === 'acessos' ? 'bold' : 'normal', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Shield size={18} /> Quadro de Acessos
          </button>
          <button onClick={() => setActiveTab('clinica')} style={{ padding: '8px 16px', borderRadius: '9999px', border: 'none', background: activeTab === 'clinica' ? '#0D6EFD' : 'transparent', color: activeTab === 'clinica' ? 'white' : '#64748B', cursor: 'pointer', fontWeight: activeTab === 'clinica' ? 'bold' : 'normal', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FileText size={18} /> Dados da Clínica
          </button>
        </div>
      </div>

      {/* ÁREA DE CONTEÚDO */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '30px' }}>
        
        {/* TAB: COLABORADORES */}
        {activeTab === 'funcionarios' && (
          <div style={{ background: 'white', padding: '24px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)', display: 'flex', flexDirection: 'column', minHeight: '100%' }}>
            
            {viewingCollaborator ? (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                  <button onClick={() => setViewingCollaborator(null)} style={{ background: 'transparent', border: '1px solid var(--border-color)', padding: '6px 16px', borderRadius: '9999px', color: '#475569', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <ChevronLeft size={18} /> Voltar
                  </button>
                  <button onClick={() => { setFormData(viewingCollaborator.formData && viewingCollaborator.formData.nome ? viewingCollaborator.formData : {...formData, nome: viewingCollaborator.name, cargo: viewingCollaborator.role, departamento: viewingCollaborator.department, telefone: viewingCollaborator.phone, email: viewingCollaborator.email }); setPhotoBase64(viewingCollaborator.photo_base64 || ''); setEditingId(viewingCollaborator.id); setIsCreating(true); setIsEditingPassword(!(viewingCollaborator.formData && viewingCollaborator.formData.systemPassword)); setViewingCollaborator(null); }} style={{ background: '#10B981', color: 'white', border: 'none', padding: '10px 20px', borderRadius: '9999px', display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontWeight: 'bold' }}>
                    <Edit2 size={18} /> Editar Cadastro
                  </button>
                </div>

                {/* CAPA / BANNER estilo rede social */}
                <div style={{ position: 'relative', height: '160px', borderRadius: '2rem', background: 'linear-gradient(120deg, #1A2F4B, #253a4b)', marginBottom: '64px', boxShadow: 'var(--glass-shadow-soft)' }}>
                  <div style={{ position: 'absolute', left: '32px', bottom: '-64px', width: '128px', height: '128px', borderRadius: '50%', overflow: 'hidden', background: '#E2E8F0', border: '4px solid white', boxShadow: 'var(--glass-shadow-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {viewingCollaborator.photo_base64
                      ? <img src={viewingCollaborator.photo_base64} alt="Foto" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      : <Users size={48} color="#94A3B8" />}
                  </div>
                </div>

                {/* CABEÇALHO: nome + badges de cargo */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '24px', paddingLeft: '4px' }}>
                  <h3 style={{ margin: 0, color: '#1E293B', fontSize: '1.5rem', fontWeight: 800 }}>{viewingCollaborator.name}</h3>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: '#DBEAFE', color: '#1D4ED8', padding: '5px 16px', borderRadius: '9999px', fontSize: '0.85rem', fontWeight: 700 }}>
                      <Briefcase size={14} /> {viewingCollaborator.role}
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: '#D1FAE5', color: '#047857', padding: '5px 16px', borderRadius: '9999px', fontSize: '0.85rem', fontWeight: 700 }}>
                      {viewingCollaborator.department}
                    </span>
                    {viewingCollaborator.formData?.responsavelSetor && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: 'linear-gradient(135deg, #F59E0B, #D97706)', color: 'white', padding: '5px 16px', borderRadius: '9999px', fontSize: '0.85rem', fontWeight: 700, boxShadow: '0 2px 6px rgba(245,158,11,0.3)' }}>
                        <Shield size={14} /> Responsável Técnico do Setor
                      </span>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', overflowY: 'auto', paddingRight: '10px' }}>

                  {/* Pessoais e Contato */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
                    <div style={{ background: 'white', padding: '24px', borderRadius: '1.5rem', boxShadow: '0 4px 14px -4px rgba(71,85,105,0.15)' }}>
                      <h4 style={{ color: '#0D6EFD', margin: '0 0 15px 0', display: 'flex', alignItems: 'center', gap: '8px' }}><Users size={18}/> Dados Pessoais</h4>
                      <p><strong>Nome Completo:</strong> {viewingCollaborator.name}</p>
                      <p><strong>CPF:</strong> {formatCPF(viewingCollaborator.formData?.cpf || '') || 'Não informado'}</p>
                      <p><strong>RG:</strong> {viewingCollaborator.formData?.rg || 'Não informado'}</p>
                      <p><strong>Data de Nascimento:</strong> {viewingCollaborator.formData?.dataNascimento || 'Não informado'}</p>
                      <p><strong>Gênero:</strong> {viewingCollaborator.formData?.genero || 'Não informado'}</p>
                      <p><strong>Estado Civil:</strong> {viewingCollaborator.formData?.estadoCivil || 'Não informado'}</p>
                      <p><strong>Nome da Mãe:</strong> {viewingCollaborator.formData?.nomeMae || 'Não informado'}</p>
                    </div>

                    <div style={{ background: 'white', padding: '24px', borderRadius: '1.5rem', boxShadow: '0 4px 14px -4px rgba(71,85,105,0.15)' }}>
                      <h4 style={{ color: '#0D6EFD', margin: '0 0 15px 0', display: 'flex', alignItems: 'center', gap: '8px' }}><MapPin size={18}/> Contato e Endereço</h4>
                      <p><strong>Telefone:</strong> {formatPhone(viewingCollaborator.phone || '') || 'Não informado'}</p>
                      <p><strong>E-mail Pessoal:</strong> {viewingCollaborator.formData?.email || viewingCollaborator.email}</p>
                      <p><strong>E-mail Corporativo:</strong> {viewingCollaborator.formData?.emailCorp || 'Não informado'}</p>
                      <hr style={{ border: 'none', borderTop: '1px solid #E2E8F0', margin: '15px 0' }} />
                      <p><strong>CEP:</strong> {formatCEP(viewingCollaborator.formData?.cep || '') || 'Não informado'}</p>
                      <p><strong>Endereço:</strong> {viewingCollaborator.formData?.logradouro ? `${viewingCollaborator.formData.logradouro}, ${viewingCollaborator.formData.numero} ${viewingCollaborator.formData.complemento ? ' - ' + viewingCollaborator.formData.complemento : ''}` : 'Não informado'}</p>
                      <p><strong>Bairro:</strong> {viewingCollaborator.formData?.bairro || 'Não informado'}</p>
                      <p><strong>Cidade/UF:</strong> {viewingCollaborator.formData?.cidade ? `${viewingCollaborator.formData.cidade} - ${viewingCollaborator.formData.uf}` : 'Não informado'}</p>
                    </div>
                  </div>

                  {/* Funcionais e Bancários */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
                    <div style={{ background: 'white', padding: '24px', borderRadius: '1.5rem', boxShadow: '0 4px 14px -4px rgba(71,85,105,0.15)' }}>
                      <h4 style={{ color: '#0D6EFD', margin: '0 0 15px 0', display: 'flex', alignItems: 'center', gap: '8px' }}><Briefcase size={18}/> Dados Funcionais</h4>
                      <p><strong>Cargo:</strong> {viewingCollaborator.role}</p>
                      <p><strong>Departamento:</strong> {viewingCollaborator.department}</p>
                      <p><strong>Tipo de Contrato:</strong> {viewingCollaborator.contract_type || viewingCollaborator.formData?.tipoContrato || 'Não informado'}</p>
                      <p><strong>Carga Horária / Escala:</strong> {viewingCollaborator.formData?.cargaHoraria || 'Não informado'}</p>
                      <p><strong>Salário Base:</strong> {viewingCollaborator.base_salary ? `R$ ${Number(viewingCollaborator.base_salary).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : 'Não informado'}</p>
                      {!!viewingCollaborator.transport_allowance && <p><strong>Vale-Transporte:</strong> R$ {Number(viewingCollaborator.transport_allowance).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>}
                      {!!viewingCollaborator.unhealthiness_bonus && <p><strong>Ad. Insalubridade:</strong> R$ {Number(viewingCollaborator.unhealthiness_bonus).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>}
                      {!!viewingCollaborator.night_shift_bonus && <p><strong>Ad. Noturno:</strong> R$ {Number(viewingCollaborator.night_shift_bonus).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>}
                      {!!viewingCollaborator.fixed_bonus && <p><strong>Gratificação Fixa:</strong> R$ {Number(viewingCollaborator.fixed_bonus).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>}
                      <p><strong>Data de Admissão:</strong> {viewingCollaborator.formData?.dataAdmissao || 'Não informado'}</p>
                      <p><strong>Status:</strong> {viewingCollaborator.status}</p>

                      {(viewingCollaborator.formData?.registroConselho || viewingCollaborator.formData?.especialidade) && (
                        <>
                          <hr style={{ border: 'none', borderTop: '1px solid #E2E8F0', margin: '15px 0' }} />
                          <h5 style={{ color: '#64748B', margin: '0 0 10px 0' }}>Credenciais Profissionais</h5>
                          <p><strong>Conselho/Registro:</strong> {viewingCollaborator.formData?.registroConselho} {viewingCollaborator.formData?.ufConselho ? `(${viewingCollaborator.formData.ufConselho})` : ''}</p>
                          <p><strong>Especialidade:</strong> {viewingCollaborator.formData?.especialidade}</p>
                        </>
                      )}
                    </div>

                    <div style={{ background: 'white', padding: '24px', borderRadius: '1.5rem', boxShadow: '0 4px 14px -4px rgba(71,85,105,0.15)' }}>
                      <h4 style={{ color: '#0D6EFD', margin: '0 0 15px 0', display: 'flex', alignItems: 'center', gap: '8px' }}><CreditCard size={18}/> Dados Bancários</h4>
                      <p><strong>Banco:</strong> {bankLabel(viewingCollaborator.bank_code) || viewingCollaborator.formData?.banco || 'Não informado'}</p>
                      <p><strong>Agência:</strong> {viewingCollaborator.agency || viewingCollaborator.formData?.agencia || 'Não informado'}</p>
                      <p><strong>Conta:</strong> {viewingCollaborator.account_number || viewingCollaborator.formData?.conta || 'Não informado'}</p>
                      <p><strong>Tipo de Conta:</strong> {viewingCollaborator.account_type || viewingCollaborator.formData?.tipoConta || 'Não informado'}</p>
                      <p><strong>Chave PIX:</strong> {viewingCollaborator.pix_key || viewingCollaborator.formData?.chavePix || 'Não informado'}</p>
                    </div>
                  </div>

                </div>
              </div>
            ) : !isCreating ? (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                  <div style={{ position: 'relative', width: '300px' }}>
                    <Search size={18} color="#94A3B8" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
                    <input 
                      type="text" 
                      className="form-input" 
                      placeholder="Buscar colaborador..." 
                      value={searchTerm}
                      onChange={e => setSearchTerm(e.target.value)}
                      style={{ paddingLeft: '40px', width: '100%', boxSizing: 'border-box' }}
                    />
                  </div>
                  <button onClick={() => { setIsCreating(true); setIsEditingPassword(true); }} style={{ background: '#0D6EFD', color: 'white', border: 'none', padding: '10px 16px', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontWeight: 'bold' }}>
                    <Plus size={18} /> Novo Colaborador
                  </button>
                </div>

                <div style={{ flex: 1 }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr style={{ borderBottom: '2px solid #E2E8F0', color: '#475569', textAlign: 'left' }}>
                        <th style={{ padding: '12px' }}>Nome do Colaborador</th>
                        <th style={{ padding: '12px' }}>Cargo / Função</th>
                        <th style={{ padding: '12px' }}>Departamento</th>
                        <th style={{ padding: '12px' }}>Contato</th>
                        <th style={{ padding: '12px' }}>Status</th>
                        <th style={{ padding: '12px', textAlign: 'right' }}>Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredCollaborators.map(c => (
                        <tr key={c.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                          <td style={{ padding: '12px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                              <div style={{ width: 36, height: 36, borderRadius: '50%', overflow: 'hidden', background: '#E2E8F0', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                {c.photo_base64 ? <img src={c.photo_base64} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <Users size={18} color="#94A3B8" />}
                              </div>
                              <div>
                                <strong style={{ color: '#1E293B' }}>{c.name}</strong><br/>
                                <span style={{fontSize: '0.8rem', color: '#64748B'}}>{c.email}</span>
                              </div>
                            </div>
                          </td>
                          <td style={{ padding: '12px', color: '#475569' }}>
                            {c.role}
                            {c.formData?.responsavelSetor && (
                              <span style={{ marginLeft: '8px', background: '#F59E0B', color: 'white', padding: '2px 8px', borderRadius: '10px', fontSize: '0.7rem', fontWeight: 'bold' }}>RT</span>
                            )}
                          </td>
                          <td style={{ padding: '12px', color: '#475569' }}>{c.department}</td>
                          <td style={{ padding: '12px', color: '#475569' }}>{c.phone}</td>
                          <td style={{ padding: '12px' }}>
                            <span style={{ 
                              padding: '4px 10px', 
                              borderRadius: '12px', 
                              fontSize: '0.8rem', 
                              fontWeight: 'bold',
                              background: c.status === 'Ativo' ? '#DCFCE7' : '#F1F5F9',
                              color: c.status === 'Ativo' ? '#166534' : '#475569'
                            }}>
                              {c.status}
                            </span>
                          </td>
                          <td style={{ padding: '12px', textAlign: 'right' }}>
                            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                              <button onClick={() => setViewingCollaborator(c)} style={{ background: '#F1F5F9', border: 'none', padding: '6px', borderRadius: '6px', color: '#0D6EFD', cursor: 'pointer' }} title="Visualizar"><Eye size={16} /></button>
                              <button onClick={() => {
                                const base = c.formData && c.formData.nome ? c.formData : {...formData, nome: c.name, cargo: c.role, departamento: c.department, telefone: c.phone, email: c.email };
                                // Remuneração vem das colunas dedicadas → reidrata os campos do form (número → máscara BRL)
                                const toMask = (n: any) => n ? formatCurrency(String(Math.round(Number(n) * 100))) : '';
                                setFormData({ ...base,
                                  tipoContrato: c.contract_type || base.tipoContrato || '',
                                  dataAdmissao: c.admission_date || base.dataAdmissao || '',
                                  salario: toMask(c.base_salary),
                                  valeTransporte: toMask(c.transport_allowance),
                                  insalubridade: toMask(c.unhealthiness_bonus),
                                  adicionalNoturno: toMask(c.night_shift_bonus),
                                  gratificacaoFixa: toMask(c.fixed_bonus),
                                  banco: c.bank_code || base.banco || '',
                                  agencia: c.agency || base.agencia || '',
                                  conta: c.account_number || base.conta || '',
                                  tipoConta: c.account_type || base.tipoConta || '',
                                  chavePix: c.pix_key || base.chavePix || '',
                                });
                                setPhotoBase64(c.photo_base64 || '');
                                setEditingId(c.id); setIsCreating(true); setIsEditingPassword(!(c.formData && c.formData.systemPassword));
                              }} style={{ background: '#F1F5F9', border: 'none', padding: '6px', borderRadius: '6px', color: '#10B981', cursor: 'pointer' }} title="Editar"><Edit2 size={16} /></button>
                            </div>
                          </td>
                        </tr>
                      ))}
                      {filteredCollaborators.length === 0 && (
                        <tr>
                          <td colSpan={5} style={{ textAlign: 'center', padding: '30px', color: '#94A3B8' }}>Nenhum colaborador encontrado.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', borderBottom: '1px solid #E2E8F0', paddingBottom: '15px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
                    <button onClick={() => setIsCreating(false)} style={{ background: 'transparent', border: '1px solid #CBD5E1', padding: '6px 12px', borderRadius: '6px', color: '#475569', cursor: 'pointer', display: 'flex', alignItems: 'center' }}>
                      <ChevronLeft size={18} /> Voltar
                    </button>
                    <h3 style={{ margin: 0, color: '#1E293B', fontSize: '1.3rem' }}>Cadastro de Colaborador</h3>
                  </div>
                  <button onClick={handleSave} disabled={isSaving} style={{ background: isSaving ? '#93C5FD' : '#0D6EFD', color: 'white', border: 'none', padding: '10px 16px', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '8px', cursor: isSaving ? 'not-allowed' : 'pointer', fontWeight: 'bold' }}>
                    <Save size={18} /> {isSaving ? 'Salvando…' : 'Salvar Cadastro'}
                  </button>
                </div>

                <div>
                  
                  {/* DADOS PESSOAIS */}
                  <h4 style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#334155', borderBottom: '1px solid #F1F5F9', paddingBottom: '8px', marginTop: 0 }}>
                    <Users size={18} color="#0D6EFD" /> Dados Pessoais
                  </h4>
                  {/* Foto do colaborador (circular) */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '18px', marginBottom: '20px' }}>
                    <div style={{ width: 84, height: 84, borderRadius: '50%', overflow: 'hidden', background: '#E2E8F0', border: '2px solid #CBD5E1', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      {photoBase64
                        ? <img src={photoBase64} alt="Foto" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        : <Users size={34} color="#94A3B8" />}
                    </div>
                    <div>
                      <label className="btn" style={{ background: '#F1F5F9', color: '#334155', display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', padding: '8px 14px' }}>
                        <Upload size={16} /> {photoBase64 ? 'Trocar foto' : 'Enviar foto'}
                        <input type="file" accept="image/*" style={{ display: 'none' }} onChange={async e => {
                          const file = e.target.files?.[0]; if (!file) return;
                          setPhotoBase64(await compressImageToDataUrl(file));
                        }} />
                      </label>
                      {photoBase64 && <button type="button" onClick={() => setPhotoBase64('')} style={{ marginLeft: 10, background: 'transparent', border: 'none', color: '#EF4444', cursor: 'pointer', fontSize: '0.85rem' }}>Remover</button>}
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px', marginBottom: '25px' }}>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Nome Completo *</label>
                      <input type="text" className="form-input" name="nome" value={formData.nome} onChange={handleChange} placeholder="Nome completo" />
                    </div>
                    <div>
                      <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>CPF</label>
                      <input type="text" className="form-input" name="cpf" value={formData.cpf} onChange={handleChange} placeholder="000.000.000-00" />
                    </div>
                    <div>
                      <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>RG</label>
                      <input type="text" className="form-input" name="rg" value={formData.rg} onChange={handleChange} placeholder="00.000.000-0" />
                    </div>
                    <div>
                      <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Data de Nascimento</label>
                      <input type="date" className="form-input" name="dataNascimento" value={formData.dataNascimento} onChange={handleChange} />
                    </div>
                    <div style={{ display: 'flex', gap: '15px' }}>
                      <div style={{ flex: 1 }}>
                        <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Gênero</label>
                        <select className="form-input" name="genero" value={formData.genero} onChange={handleChange}>
                          <option value="">Selecione...</option>
                          <option value="Feminino">Feminino</option>
                          <option value="Masculino">Masculino</option>
                          <option value="Outro">Outro</option>
                        </select>
                      </div>
                      <div style={{ flex: 1 }}>
                        <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Estado Civil</label>
                        <select className="form-input" name="estadoCivil" value={formData.estadoCivil} onChange={handleChange}>
                          <option value="">Selecione...</option>
                          <option value="Solteiro(a)">Solteiro(a)</option>
                          <option value="Casado(a)">Casado(a)</option>
                          <option value="Divorciado(a)">Divorciado(a)</option>
                          <option value="Viúvo(a)">Viúvo(a)</option>
                        </select>
                      </div>
                    </div>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Nome da Mãe</label>
                      <input type="text" className="form-input" name="nomeMae" value={formData.nomeMae} onChange={handleChange} placeholder="Nome completo da mãe" />
                    </div>
                  </div>

                  {/* CONTATO E ENDEREÇO */}
                  <h4 style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#334155', borderBottom: '1px solid #F1F5F9', paddingBottom: '8px' }}>
                    <MapPin size={18} color="#0D6EFD" /> Contato e Endereço
                  </h4>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px', marginBottom: '25px' }}>
                    <div>
                      <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Telefone (WhatsApp)</label>
                      <input type="text" className="form-input" name="telefone" value={formData.telefone} onChange={handlePhoneChange} placeholder="(00) 0 0000-0000" />
                    </div>
                    <div>
                      <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>E-mail Pessoal</label>
                      <input type="email" className="form-input" name="email" value={formData.email} onChange={handleChange} placeholder="email@exemplo.com" />
                    </div>
                    
                    <div style={{ gridColumn: '1 / -1', display: 'flex', gap: '15px', marginTop: '10px' }}>
                      <div style={{ width: '150px' }}>
                        <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>CEP</label>
                        <input type="text" className="form-input" name="cep" value={formData.cep} onChange={handleCepChange} placeholder="00000-000" maxLength={9} />
                      </div>
                      <div style={{ flex: 2 }}>
                        <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Logradouro</label>
                        <input type="text" className="form-input" name="logradouro" value={formData.logradouro} onChange={handleChange} placeholder="Rua, Avenida..." />
                      </div>
                      <div style={{ width: '100px' }}>
                        <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Número</label>
                        <input type="text" className="form-input" name="numero" value={formData.numero} onChange={handleChange} />
                      </div>
                    </div>
                    
                    <div style={{ gridColumn: '1 / -1', display: 'flex', gap: '15px' }}>
                      <div style={{ flex: 1 }}>
                        <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Complemento</label>
                        <input type="text" className="form-input" name="complemento" value={formData.complemento} onChange={handleChange} placeholder="Apto, Bloco..." />
                      </div>
                      <div style={{ flex: 1 }}>
                        <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Bairro</label>
                        <input type="text" className="form-input" name="bairro" value={formData.bairro} onChange={handleChange} />
                      </div>
                      <div style={{ flex: 1 }}>
                        <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Cidade</label>
                        <input type="text" className="form-input" name="cidade" value={formData.cidade} onChange={handleChange} />
                      </div>
                      <div style={{ width: '80px' }}>
                        <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>UF</label>
                        <input type="text" className="form-input" name="uf" value={formData.uf} onChange={handleChange} maxLength={2} />
                      </div>
                    </div>
                  </div>

                  {/* DADOS FUNCIONAIS */}
                  <h4 style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#334155', borderBottom: '1px solid #F1F5F9', paddingBottom: '8px' }}>
                    <Building size={18} color="#0D6EFD" /> Dados Contratuais e Funcionais
                  </h4>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px', marginBottom: '25px', background: '#F8FAFC', padding: '20px', borderRadius: '2rem', border: '1px solid #E2E8F0' }}>
                    <div>
                      <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Cargo / Função *</label>
                      <select className="form-input" name="cargo" value={formData.cargo} onChange={handleChange}>
                        <option value="">Selecione o cargo...</option>
                        <option value="Médico">Médico</option>
                        <option value="Enfermeiro">Enfermeiro</option>
                        <option value="Técnico de Enfermagem">Técnico de Enfermagem</option>
                        <option value="Psicólogo">Psicólogo</option>
                        <option value="Nutricionista">Nutricionista</option>
                        <option value="Assistente Social">Assistente Social</option>
                        <option value="Farmacêutico">Farmacêutico</option>
                        <option value="Monitor">Monitor</option>
                        <option value="Manutenção">Manutenção</option>
                        <option value="Recepcionista">Recepcionista</option>
                        <option value="Administrativo">Administrativo</option>
                        <option value="Auxiliar de Limpeza">Auxiliar de Limpeza</option>
                      </select>
                    </div>
                    <div>
                      <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Departamento / Setor</label>
                      <select className="form-input" name="departamento" value={formData.departamento} onChange={handleChange}>
                        <option value="">Selecione...</option>
                        <option value="Diretor/Admin">Diretor / Admin</option>
                        <option value="Financeiro">Financeiro</option>
                        <option value="Administrativo">Administrativo</option>
                        <option value="Médico">Médico</option>
                        <option value="Enfermagem">Enfermagem</option>
                        <option value="Monitoria">Monitoria</option>
                        <option value="Farmácia">Farmácia</option>
                        <option value="Nutrição">Nutrição</option>
                        <option value="Psicologia">Psicologia</option>
                        <option value="Serviço Social">Serviço Social</option>
                        <option value="Atendimento/Recepção">Atendimento / Recepção</option>
                        <option value="Manutenção">Manutenção</option>
                        <option value="Apoio/Limpeza">Apoio / Limpeza</option>
                      </select>
                      {formData.hasSystemAccess && (
                        <div style={{ marginTop: '8px', fontSize: '0.8rem', color: '#64748B' }}>
                          {formData.departamento ? (
                            <>Módulos liberados automaticamente: <strong>{(SETOR_MODULOS_PREVIEW[formData.departamento] || ['INICIO']).join(', ')}</strong></>
                          ) : (
                            <>Selecione o Setor para definir os módulos liberados.</>
                          )}
                        </div>
                      )}
                    </div>

                    {/* RESPONSÁVEL PELO SETOR */}
                    <div style={{ gridColumn: '1 / -1', background: formData.responsavelSetor ? 'linear-gradient(135deg, rgba(245,158,11,0.08), rgba(217,119,6,0.08))' : 'rgba(248,250,252,0.5)', padding: '15px 20px', borderRadius: '2rem', border: formData.responsavelSetor ? '2px solid #F59E0B' : '1px solid #E2E8F0', display: 'flex', alignItems: 'center', gap: '12px', transition: 'all 0.3s ease' }}>
                      <input type="checkbox" id="responsavelSetor" name="responsavelSetor" checked={formData.responsavelSetor} onChange={handleChange} style={{ width: '20px', height: '20px', cursor: 'pointer', accentColor: '#F59E0B' }} />
                      <label htmlFor="responsavelSetor" style={{ fontWeight: 'bold', color: formData.responsavelSetor ? '#92400E' : '#475569', cursor: 'pointer', fontSize: '0.95rem' }}>
                        {formData.responsavelSetor ? '⭐ ' : ''}Responsável Técnico / Coordenador do Setor
                      </label>
                      {formData.responsavelSetor && formData.departamento && (
                        <span style={{ marginLeft: 'auto', background: '#F59E0B', color: 'white', padding: '4px 12px', borderRadius: '12px', fontSize: '0.8rem', fontWeight: 'bold' }}>
                          RT - {formData.departamento}
                        </span>
                      )}
                    </div>

                    {/* CREDENCIAIS DINÂMICAS */}
                    {['Médico', 'Enfermeiro', 'Técnico de Enfermagem', 'Psicólogo', 'Nutricionista', 'Assistente Social', 'Farmacêutico'].includes(formData.cargo) && (
                      <div style={{ gridColumn: '1 / -1', background: 'rgba(13, 110, 253, 0.05)', padding: '15px', borderRadius: '2rem', display: 'flex', gap: '15px', border: '1px solid rgba(13, 110, 253, 0.2)' }}>
                        <div style={{ flex: 1 }}>
                          <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#0D6EFD', fontSize: '0.9rem' }}>
                            {formData.cargo === 'Médico' && 'Número do CRM'}
                            {(formData.cargo === 'Enfermeiro' || formData.cargo === 'Técnico de Enfermagem') && 'Número do COREN'}
                            {formData.cargo === 'Psicólogo' && 'Número do CRP'}
                            {formData.cargo === 'Nutricionista' && 'Número do CRN'}
                            {formData.cargo === 'Assistente Social' && 'Número do CRESS'}
                            {formData.cargo === 'Farmacêutico' && 'Número do CRF'}
                          </label>
                          <input type="text" className="form-input" name="registroConselho" value={formData.registroConselho} onChange={handleChange} style={{ borderColor: 'rgba(13, 110, 253, 0.3)' }} />
                        </div>
                        <div style={{ width: '80px' }}>
                          <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#0D6EFD', fontSize: '0.9rem' }}>UF</label>
                          <input type="text" className="form-input" name="ufConselho" value={formData.ufConselho} onChange={handleChange} maxLength={2} style={{ borderColor: 'rgba(13, 110, 253, 0.3)' }} />
                        </div>
                        {formData.cargo === 'Médico' && (
                          <div style={{ flex: 1 }}>
                            <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#0D6EFD', fontSize: '0.9rem' }}>Especialidade / RQE</label>
                            <input type="text" className="form-input" name="especialidade" value={formData.especialidade} onChange={handleChange} style={{ borderColor: 'rgba(13, 110, 253, 0.3)' }} />
                          </div>
                        )}
                      </div>
                    )}

                    <div>
                      <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Tipo de Contratação</label>
                      <select className="form-input" name="tipoContrato" value={formData.tipoContrato} onChange={handleChange}>
                        <option value="">Selecione...</option>
                        <option value="CLT">CLT</option>
                        <option value="PJ">PJ (Pessoa Jurídica)</option>
                        <option value="Autônomo">Autônomo / RPA</option>
                        <option value="Estágio">Estágio</option>
                      </select>
                    </div>
                    <div>
                      <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Data de Admissão</label>
                      <input type="date" className="form-input" name="dataAdmissao" value={formData.dataAdmissao} onChange={handleChange} />
                    </div>

                    <div style={{ gridColumn: '1 / -1', display: 'flex', gap: '15px' }}>
                      <div style={{ flex: 1 }}>
                        <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Carga Horária / Escala</label>
                        <select className="form-input" name="cargaHoraria" value={formData.cargaHoraria} onChange={handleChange}>
                          <option value="">Selecione uma escala/plantão...</option>
                          {schedules.map(s => (
                            <option key={s.id} value={s.name}>{s.name}{s.type ? ` (${s.type})` : ''}</option>
                          ))}
                        </select>
                        {schedules.length === 0 && (
                          <div style={{ fontSize: '0.75rem', color: '#94A3B8', marginTop: '4px' }}>
                            Nenhuma escala cadastrada. Crie na aba "Escalas e Plantões".
                          </div>
                        )}
                      </div>
                      <div style={{ flex: 1 }}>
                        <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Salário Base / Valor Plantão</label>
                        <input type="text" className="form-input" name="salario" value={formData.salario} onChange={handleChange} placeholder="R$ 0,00" />
                      </div>
                    </div>

                    {/* Adicionais fixos mensais — colunas dedicadas, entram na folha (base + Σ adicionais) */}
                    <div style={{ gridColumn: '1 / -1', display: 'flex', gap: '15px' }}>
                      <div style={{ flex: 1 }}>
                        <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Vale-Transporte</label>
                        <input type="text" className="form-input" name="valeTransporte" value={formData.valeTransporte} onChange={handleChange} placeholder="R$ 0,00" />
                      </div>
                      <div style={{ flex: 1 }}>
                        <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Ad. Insalubridade</label>
                        <input type="text" className="form-input" name="insalubridade" value={formData.insalubridade} onChange={handleChange} placeholder="R$ 0,00" />
                      </div>
                      <div style={{ flex: 1 }}>
                        <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Ad. Noturno</label>
                        <input type="text" className="form-input" name="adicionalNoturno" value={formData.adicionalNoturno} onChange={handleChange} placeholder="R$ 0,00" />
                      </div>
                      <div style={{ flex: 1 }}>
                        <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Gratificação Fixa</label>
                        <input type="text" className="form-input" name="gratificacaoFixa" value={formData.gratificacaoFixa} onChange={handleChange} placeholder="R$ 0,00" />
                      </div>
                      <div style={{ flex: 1 }}>
                        <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>E-mail Corporativo</label>
                        <input type="email" className="form-input" name="emailCorp" value={formData.emailCorp} onChange={handleChange} placeholder="nome@clinica.com.br" />
                      </div>
                    </div>
                  </div>

                  {/* DADOS BANCÁRIOS */}
                  <h4 style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#334155', borderBottom: '1px solid #F1F5F9', paddingBottom: '8px' }}>
                    <CreditCard size={18} color="#0D6EFD" /> Dados Bancários
                  </h4>
                  <div style={{ display: 'flex', gap: '15px', marginBottom: '30px' }}>
                    <div style={{ flex: 2 }}>
                      <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Banco (Código COMPE)</label>
                      <select className="form-input" name="banco" value={formData.banco} onChange={handleChange}>
                        <option value="">Selecione o banco...</option>
                        {BANKS.map(b => <option key={b.code} value={b.code}>{b.code} - {b.name}</option>)}
                        {/* Preserva valor legado (nome livre) que não casa com nenhum código */}
                        {formData.banco && !BANKS.some(b => b.code === formData.banco) && (
                          <option value={formData.banco}>{formData.banco} (legado)</option>
                        )}
                      </select>
                    </div>
                    <div style={{ flex: 1 }}>
                      <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Agência</label>
                      <input type="text" className="form-input" name="agencia" value={formData.agencia} onChange={handleChange} placeholder="0000" />
                    </div>
                    <div style={{ flex: 1 }}>
                      <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Conta</label>
                      <input type="text" className="form-input" name="conta" value={formData.conta} onChange={handleChange} placeholder="00000-0" />
                    </div>
                    <div style={{ flex: 1 }}>
                      <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Tipo de Conta</label>
                      <select className="form-input" name="tipoConta" value={formData.tipoConta} onChange={handleChange}>
                        <option value="">Selecione...</option>
                        <option value="Corrente">Corrente</option>
                        <option value="Poupança">Poupança</option>
                      </select>
                    </div>
                    <div style={{ flex: 2 }}>
                      <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Chave PIX</label>
                      <input type="text" className="form-input" name="chavePix" value={formData.chavePix} onChange={handleChange} placeholder="CPF, E-mail, Celular..." />
                    </div>
                  </div>

                  {/* DOCUMENTAÇÃO REGULATÓRIA — alimenta o Dossiê de Fiscalização */}
                  <h4 style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#334155', borderBottom: '1px solid #F1F5F9', paddingBottom: '8px' }}>
                    <FileText size={18} color="#0D6EFD" /> Documentação Regulatória
                  </h4>
                  <div style={{ marginBottom: '30px' }}>
                    {editingId ? (
                      <DossieUploadWidget origem="RH" colaboradorId={editingId} title="Nada Consta, Diploma, COREN/CRM/CRP e demais documentos deste colaborador" />
                    ) : (
                      <p style={{ color: '#94A3B8', fontSize: '0.85rem', background: '#F8FAFC', padding: '15px', borderRadius: '2rem' }}>
                        Salve o cadastro primeiro para poder anexar documentos regulatórios (Nada Consta, COREN, CRM etc).
                      </p>
                    )}
                  </div>

                  {/* ACESSO AO SISTEMA */}
                  {['Monitor', 'Manutenção', 'Enfermeiro', 'Técnico de Enfermagem', 'Médico', 'Farmacêutico', 'Psicólogo', 'RH', 'Financeiro', 'Nutricionista', 'Assistente Social', 'Administrativo', 'Recepcionista', 'Diretor'].includes(formData.cargo) && (
                    <>
                      <h4 style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#334155', borderBottom: '1px solid #F1F5F9', paddingBottom: '8px', marginTop: '30px' }}>
                        <Shield size={18} color="#0D6EFD" /> Acesso ao Sistema
                      </h4>
                      <div style={{ background: '#F8FAFC', padding: '20px', borderRadius: '2rem', border: '1px solid #E2E8F0', marginBottom: '25px' }}>
                        
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '15px' }}>
                          <input type="checkbox" id="hasSystemAccess" name="hasSystemAccess" checked={formData.hasSystemAccess} onChange={handleChange} style={{ width: '18px', height: '18px', cursor: 'pointer' }} />
                          <label htmlFor="hasSystemAccess" style={{ fontWeight: 'bold', color: '#1E293B', cursor: 'pointer' }}>Gerar credenciais de acesso ao sistema para este colaborador</label>
                        </div>

                        
                        {formData.hasSystemAccess && (
                          <div style={{ marginTop: '15px' }}>
                            {isEditingPassword ? (
                              <>
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '15px', marginBottom: '15px' }}>
                                  <div>
                                    <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Login de Acesso *</label>
                                    <div style={{ position: 'relative' }}>
                                      <Users size={16} color="#94A3B8" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
                                      <input type="text" className="form-input" name="systemLogin" value={formData.systemLogin} onChange={handleChange} placeholder="nome.sobrenome" style={{ paddingLeft: '35px' }} />
                                    </div>
                                  </div>
                                  <div>
                                    <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Senha *</label>
                                    <div style={{ position: 'relative' }}>
                                      <Lock size={16} color="#94A3B8" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
                                      <input type="password" className="form-input" name="systemPassword" value={formData.systemPassword} onChange={handleChange} placeholder="••••••••" style={{ paddingLeft: '35px', borderColor: getPasswordColor(), borderWidth: formData.systemPassword ? '2px' : '1px' }} />
                                    </div>
                                    <small style={{ color: '#64748B', display: 'block', marginTop: '4px', fontSize: '0.75rem' }}>Mín. 8 dígitos, 1 maiúscula, 1 número e 1 caractere especial</small>
                                  </div>
                                  <div>
                                    <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Confirmar Senha *</label>
                                    <div style={{ position: 'relative' }}>
                                      <Lock size={16} color="#94A3B8" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
                                      <input type="password" className="form-input" name="confirmPassword" value={formData.confirmPassword} onChange={handleChange} placeholder="••••••••" style={{ paddingLeft: '35px', borderColor: getConfirmPasswordColor(), borderWidth: formData.confirmPassword ? '2px' : '1px' }} />
                                    </div>
                                  </div>
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                                  <button type="button" onClick={() => {
                                    const passRegex = /^(?=.*[A-Z])(?=.*\d)(?=.*[^a-zA-Z\d]).{8,}$/;
                                    if (!formData.systemLogin || !formData.systemPassword) {
                                      addToast('Preencha o login e a senha.', 'error');
                                      return;
                                    }
                                    if (!passRegex.test(formData.systemPassword)) {
                                      addToast('A senha não atende aos requisitos mínimos.', 'error');
                                      return;
                                    }
                                    if (formData.systemPassword !== formData.confirmPassword) {
                                      addToast('As senhas não coincidem.', 'error');
                                      return;
                                    }
                                    setIsEditingPassword(false);
                                    addToast('Credenciais locais válidas. Lembre-se de Salvar o Cadastro!', 'success');
                                  }} style={{ background: '#0D6EFD', color: 'white', border: 'none', padding: '8px 16px', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer' }}>Salvar Credenciais</button>
                                </div>
                              </>
                            ) : (
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'white', padding: '15px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                <div>
                                  <p style={{ margin: '0 0 5px 0', fontWeight: 'bold', color: '#1E293B' }}>Credenciais de Acesso Prontas</p>
                                  <p style={{ margin: 0, color: '#64748B', fontSize: '0.9rem' }}>Login configurado: <strong>{formData.systemLogin}</strong></p>
                                </div>
                                <button type="button" onClick={() => setIsEditingPassword(true)} style={{ background: 'transparent', border: '1px solid #CBD5E1', color: '#475569', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 'bold' }}>
                                  <Edit2 size={16} /> Editar Senha
                                </button>
                              </div>
                            )}
                          </div>
                        )}

                      </div>
                    </>
                  )}
                  
                </div>
              </div>
            )}
          </div>
        )}
        
        {activeTab === 'ponto' && (
          <div style={{ background: 'white', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)', overflow: 'hidden' }}>
            {/* Header */}
            <div style={{ padding: '20px', borderBottom: '1px solid #E2E8F0', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
              <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px', color: '#1E293B' }}><Clock color="#0D6EFD" /> Controle de Ponto</h3>
              <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                <select className="form-input" value={pontoMonth} onChange={e => setPontoMonth(e.target.value)} style={{ width: '130px' }}>
                  {[0, -1, -2, -3].map(offset => {
                    const d = new Date(); d.setMonth(d.getMonth() + offset);
                    return <option key={offset} value={`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`}>{d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</option>;
                  })}
                </select>
                <select className="form-input" value={pontoCollaborator} onChange={e => setPontoCollaborator(e.target.value)} style={{ width: '200px' }}>
                  <option value="">Todos os colaboradores</option>
                  {collaborators.filter(c => c.status === 'Ativo').map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
            </div>

            {/* Sub-tabs */}
            <div style={{ display: 'flex', borderBottom: '1px solid #E2E8F0', background: '#F8FAFC' }}>
              {[['registros', 'Registros'], ['justificativas', 'Justificativas'], ['atestados', 'Atestados']].map(([tab, label]) => (
                <button key={tab} onClick={() => setPontoSubTab(tab as any)} style={{ flex: 1, padding: '10px', border: 'none', background: 'transparent', cursor: 'pointer', fontWeight: pontoSubTab === tab ? 'bold' : 'normal', color: pontoSubTab === tab ? '#0D6EFD' : '#64748B', borderBottom: pontoSubTab === tab ? '2px solid #0D6EFD' : '2px solid transparent' }}>
                  {label} {tab === 'justificativas' ? `(${justifications.length})` : tab === 'atestados' ? `(${certificates.length})` : ''}
                </button>
              ))}
            </div>

            <div style={{ padding: '20px' }}>
              {/* --- REGISTROS DE PONTO --- */}
              {pontoSubTab === 'registros' && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
                    <span style={{ color: '#64748B', fontSize: '0.85rem' }}>{visibleTimeRecords.length} registros no período</span>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      <button className="btn" onClick={() => handlePrintPontoSheet()} disabled={!pontoCollaborator} title={!pontoCollaborator ? 'Selecione um colaborador' : 'Imprimir folha do mês'} style={{ display: 'flex', alignItems: 'center', gap: '6px', background: pontoCollaborator ? '#F1F5F9' : '#F8FAFC', color: pontoCollaborator ? '#334155' : '#CBD5E1', border: '1px solid #E2E8F0', padding: '8px 14px', borderRadius: '6px', cursor: pontoCollaborator ? 'pointer' : 'not-allowed' }}>
                        <Printer size={16} /> Imprimir folha
                      </button>
                      <button className="btn" onClick={() => handleFinalizeMonth()} disabled={!pontoCollaborator} title={!pontoCollaborator ? 'Selecione um colaborador' : 'Finalizar (validar) o mês e imprimir a folha'} style={{ display: 'flex', alignItems: 'center', gap: '6px', background: pontoCollaborator ? '#059669' : '#F8FAFC', color: pontoCollaborator ? 'white' : '#CBD5E1', border: 'none', padding: '8px 14px', borderRadius: '6px', cursor: pontoCollaborator ? 'pointer' : 'not-allowed' }}>
                        <Lock size={16} /> Finalizar mês
                      </button>
                      <button className="btn btn-primary" onClick={openMesGrid} disabled={!pontoCollaborator || monthClosed}
                        title={!pontoCollaborator ? 'Selecione um colaborador' : monthClosed ? 'Mês já fechado' : 'Abrir a folha editável do mês'}
                        style={{ display: 'flex', alignItems: 'center', gap: '6px', opacity: (!pontoCollaborator || monthClosed) ? 0.5 : 1 }}>
                        <Calendar size={16} /> {monthClosed ? 'Mês Fechado' : 'Abrir Folha do Mês'}
                      </button>
                      <button className="btn" onClick={handleCloseMonth} disabled={!pontoCollaborator || monthClosed || monthRecords.length === 0}
                        title={!pontoCollaborator ? 'Selecione um colaborador' : monthClosed ? 'Mês já fechado' : monthRecords.length === 0 ? 'Sem registros no mês' : 'Selar o mês e enviar ao Arquivo Permanente'}
                        style={{ display: 'flex', alignItems: 'center', gap: '6px', background: '#7C3AED', color: 'white', border: 'none', padding: '8px 14px', borderRadius: '6px', cursor: 'pointer', opacity: (!pontoCollaborator || monthClosed || monthRecords.length === 0) ? 0.5 : 1 }}>
                        <Lock size={16} /> Fechar Ponto do Mês
                      </button>
                    </div>
                  </div>
                  {!pontoCollaborator && (
                    <div style={{ fontSize: '0.8rem', color: '#94A3B8', background: '#F8FAFC', border: '1px dashed #E2E8F0', borderRadius: '6px', padding: '8px 12px', marginBottom: '12px' }}>
                      Selecione um colaborador no filtro acima para finalizar o mês e imprimir a folha de ponto.
                    </div>
                  )}

                  {/* Modal: Registro do Mês (grid editável) */}
                  {mesGridOpen && (
                    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999 }}>
                      <div style={{ background: 'white', borderRadius: 12, width: 720, maxHeight: '85vh', display: 'flex', flexDirection: 'column', boxShadow: '0 10px 25px rgba(0,0,0,0.2)' }}>
                        <div style={{ padding: '18px 22px', borderBottom: '1px solid #E2E8F0' }}>
                          <h3 style={{ margin: 0, color: '#1E293B' }}>Registro do Mês — {collaborators.find(c => String(c.id) === String(pontoCollaborator))?.name}</h3>
                          <p style={{ margin: '4px 0 0', color: '#64748B', fontSize: '0.85rem' }}>Preencha os horários dos dias e salve de uma vez.</p>
                        </div>
                        <div style={{ overflowY: 'auto', padding: '12px 22px' }}>
                          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                            <thead>
                              <tr style={{ textAlign: 'left', color: '#64748B' }}>
                                {['Dia', 'Ent. Manhã', 'Saí. Manhã', 'Ent. Tarde', 'Saí. Tarde', 'Tipo'].map(h => <th key={h} style={{ padding: '6px', borderBottom: '1px solid #E2E8F0' }}>{h}</th>)}
                              </tr>
                            </thead>
                            <tbody>
                              {mesGrid.map((row, i) => {
                                const dow = new Date(row.date + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'short' });
                                const isFer = row.record_type === 'FERIAS';
                                return (
                                  <tr key={row.date} style={{ background: isFer ? '#EFF6FF' : row.record_type === 'FALTA' ? '#FEF2F2' : 'transparent' }}>
                                    <td style={{ padding: '4px 6px', whiteSpace: 'nowrap' }}>{row.date.split('-')[2]} <span style={{ color: '#94A3B8' }}>{dow}</span></td>
                                    {['entry_morning', 'exit_morning', 'entry_afternoon', 'exit_afternoon'].map(k => (
                                      <td key={k} style={{ padding: '3px 4px' }}>
                                        <input type="time" value={row[k]} disabled={isFer} onChange={e => setMesCell(i, k, e.target.value)} style={{ width: '100%', padding: '4px', border: '1px solid #E2E8F0', borderRadius: 4 }} />
                                      </td>
                                    ))}
                                    <td style={{ padding: '3px 4px' }}>
                                      <select value={row.record_type} onChange={e => setMesCell(i, 'record_type', e.target.value)} style={{ padding: '4px', border: '1px solid #E2E8F0', borderRadius: 4 }}>
                                        <option value="TRABALHO">Trabalho</option><option value="FALTA">Falta</option><option value="FERIAS">Férias</option>
                                      </select>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                        <div style={{ padding: '16px 22px', borderTop: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                          <button className="btn" style={{ background: '#EFF6FF', color: '#1D4ED8', border: '1px solid #BFDBFE' }}
                            onClick={() => { if (window.confirm('Marcar TODOS os dias do mês como Férias?')) setMesGrid(prev => prev.map(r => ({ ...r, record_type: 'FERIAS' }))); }}>
                            Marcar mês como Férias
                          </button>
                          <div style={{ display: 'flex', gap: 10 }}>
                            <button className="btn" style={{ background: 'white', color: '#334155', border: '1px solid #E2E8F0' }} onClick={() => setMesGridOpen(false)}>Cancelar</button>
                            <button className="btn btn-primary" disabled={mesSaving} onClick={saveMesGrid}>{mesSaving ? 'Salvando…' : 'Salvar Mês'}</button>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Form de edição */}
                  {editingRecord !== null && (
                    <div style={{ background: '#F8FAFC', padding: '16px', borderRadius: '2rem', marginBottom: '16px', border: '1px solid #E2E8F0' }}>
                      <h4 style={{ margin: '0 0 12px 0', color: '#1E293B' }}>{editingRecord?.id ? 'Editar Registro' : 'Novo Registro'}</h4>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '10px' }}>
                        {!editingRecord?.id && (
                          <div>
                            <label style={{ fontSize: '0.8rem', color: '#64748B' }}>Colaborador *</label>
                            <select className="form-input" value={editingRecord?.collaborator_id || ''} onChange={e => setEditingRecord({ ...editingRecord, collaborator_id: e.target.value })}>
                              <option value="">Selecione...</option>
                              {collaborators.filter(c => c.status === 'Ativo').map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                            </select>
                          </div>
                        )}
                        <div>
                          <label style={{ fontSize: '0.8rem', color: '#64748B' }}>Data *</label>
                          <input type="date" className="form-input" value={editingRecord?.date || ''} onChange={e => setEditingRecord({ ...editingRecord, date: e.target.value })} />
                        </div>
                        <div>
                          <label style={{ fontSize: '0.8rem', color: '#64748B' }}>Entrada Manhã</label>
                          <input type="time" className="form-input" value={editingRecord?.entry_morning || ''} onChange={e => setEditingRecord({ ...editingRecord, entry_morning: e.target.value })} />
                        </div>
                        <div>
                          <label style={{ fontSize: '0.8rem', color: '#64748B' }}>Saída Manhã</label>
                          <input type="time" className="form-input" value={editingRecord?.exit_morning || ''} onChange={e => setEditingRecord({ ...editingRecord, exit_morning: e.target.value })} />
                        </div>
                        <div>
                          <label style={{ fontSize: '0.8rem', color: '#64748B' }}>Entrada Tarde</label>
                          <input type="time" className="form-input" value={editingRecord?.entry_afternoon || ''} onChange={e => setEditingRecord({ ...editingRecord, entry_afternoon: e.target.value })} />
                        </div>
                        <div>
                          <label style={{ fontSize: '0.8rem', color: '#64748B' }}>Saída Tarde</label>
                          <input type="time" className="form-input" value={editingRecord?.exit_afternoon || ''} onChange={e => setEditingRecord({ ...editingRecord, exit_afternoon: e.target.value })} />
                        </div>
                        <div>
                          <label style={{ fontSize: '0.8rem', color: '#64748B' }}>Entrada Noite</label>
                          <input type="time" className="form-input" value={editingRecord?.entry_night || ''} onChange={e => setEditingRecord({ ...editingRecord, entry_night: e.target.value })} />
                        </div>
                        <div>
                          <label style={{ fontSize: '0.8rem', color: '#64748B' }}>Saída Noite</label>
                          <input type="time" className="form-input" value={editingRecord?.exit_night || ''} onChange={e => setEditingRecord({ ...editingRecord, exit_night: e.target.value })} />
                        </div>
                        <div>
                          <label style={{ fontSize: '0.8rem', color: '#64748B' }}>Status</label>
                          <select className="form-input" value={editingRecord?.status || 'Pendente'} onChange={e => setEditingRecord({ ...editingRecord, status: e.target.value })}>
                            <option value="Pendente">Pendente</option>
                            <option value="Validado">Validado</option>
                            <option value="Falta">Falta</option>
                            <option value="Folga">Folga</option>
                            <option value="Feriado">Feriado</option>
                            <option value="Licença">Licença</option>
                          </select>
                        </div>
                        <div style={{ gridColumn: '1 / -1' }}>
                          <label style={{ fontSize: '0.8rem', color: '#64748B' }}>Observações</label>
                          <input type="text" className="form-input" value={editingRecord?.notes || ''} onChange={e => setEditingRecord({ ...editingRecord, notes: e.target.value })} placeholder="Ex: Faltou por motivo médico..." />
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
                        <button className="btn btn-primary" onClick={async () => {
                          const ipc = getIpc();
                          if (!ipc) return;
                          if (!editingRecord?.collaborator_id || !editingRecord?.date) { addToast('Preencha colaborador e data.', 'error'); return; }
                          await ipc.invoke('save-time-record', editingRecord);
                          addToast('Registro salvo!', 'success');
                          setEditingRecord(null);
                          fetchPontoData();
                        }} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><Save size={16} /> Salvar</button>
                        <button onClick={() => setEditingRecord(null)} style={{ background: '#F1F5F9', border: 'none', padding: '8px 16px', borderRadius: '6px', cursor: 'pointer', color: '#64748B' }}>Cancelar</button>
                        {editingRecord?.id && (
                          <button onClick={async () => {
                            const ipc = getIpc();
                            if (!ipc) return;
                            await ipc.invoke('delete-time-record', editingRecord.id);
                            addToast('Registro excluído.', 'success');
                            setEditingRecord(null);
                            fetchPontoData();
                          }} style={{ marginLeft: 'auto', background: '#FEE2E2', border: 'none', padding: '8px 16px', borderRadius: '6px', cursor: 'pointer', color: '#DC2626', display: 'flex', alignItems: 'center', gap: '6px' }}><Trash2 size={16} /> Excluir</button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Lista de registros (registros selados/fechados não aparecem — ficam no Arquivo Morto) */}
                  {visibleTimeRecords.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '40px', color: '#94A3B8' }}>Nenhum registro de ponto no período.</div>
                  ) : (
                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                        <thead>
                          <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0' }}>
                            {['Data', 'Colaborador', 'Manhã', 'Tarde', 'Noite', 'Total (h)', 'Status', 'Ações'].map(h => <th key={h} style={{ padding: '10px 8px', textAlign: 'left', color: '#64748B', fontWeight: 'bold' }}>{h}</th>)}
                          </tr>
                        </thead>
                        <tbody>
                          {visibleTimeRecords.map(r => (
                            <tr key={r.id} style={{ borderBottom: '1px solid #F1F5F9', background: 'white' }}
                              onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = '#F8FAFC'}
                              onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'white'}>
                              <td style={{ padding: '8px' }}>{new Date(r.date + 'T00:00:00').toLocaleDateString('pt-BR')}</td>
                              <td style={{ padding: '8px', fontWeight: 500 }}>{r.collaborator_name}</td>
                              <td style={{ padding: '8px' }}>{r.entry_morning || '-'} {r.exit_morning ? `→ ${r.exit_morning}` : ''}</td>
                              <td style={{ padding: '8px' }}>{r.entry_afternoon || '-'} {r.exit_afternoon ? `→ ${r.exit_afternoon}` : ''}</td>
                              <td style={{ padding: '8px' }}>{r.entry_night || '-'} {r.exit_night ? `→ ${r.exit_night}` : ''}</td>
                              <td style={{ padding: '8px', fontWeight: 'bold', color: '#0D6EFD' }}>{r.total_hours ?? '-'}</td>
                              <td style={{ padding: '8px' }}><span style={{ padding: '2px 8px', borderRadius: '12px', background: r.status === 'Validado' ? '#D1FAE5' : r.status === 'Falta' ? '#FEE2E2' : '#FEF3C7', color: r.status === 'Validado' ? '#065F46' : r.status === 'Falta' ? '#991B1B' : '#92400E', fontSize: '0.8rem' }}>{r.status}</span></td>
                              <td style={{ padding: '8px' }}>
                                <button onClick={() => setEditingRecord(r)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#0D6EFD', display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.8rem' }}><Edit2 size={14} /> Editar</button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}

              {/* --- JUSTIFICATIVAS --- */}
              {pontoSubTab === 'justificativas' && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px' }}>
                    <span style={{ color: '#64748B', fontSize: '0.85rem' }}>{justifications.length} justificativas</span>
                    <button className="btn btn-primary" onClick={() => setEditingJustification({})} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><Plus size={16} /> Nova Justificativa</button>
                  </div>

                  {editingJustification !== null && (
                    <div style={{ background: '#F8FAFC', padding: '16px', borderRadius: '2rem', marginBottom: '16px', border: '1px solid #E2E8F0' }}>
                      <h4 style={{ margin: '0 0 12px 0' }}>{editingJustification?.id ? 'Editar Justificativa' : 'Nova Justificativa'}</h4>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: '10px' }}>
                        {!editingJustification?.id && (
                          <div>
                            <label style={{ fontSize: '0.8rem', color: '#64748B' }}>Colaborador *</label>
                            <select className="form-input" value={editingJustification?.collaborator_id || ''} onChange={e => setEditingJustification({ ...editingJustification, collaborator_id: e.target.value })}>
                              <option value="">Selecione...</option>
                              {collaborators.filter(c => c.status === 'Ativo').map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                            </select>
                          </div>
                        )}
                        <div>
                          <label style={{ fontSize: '0.8rem', color: '#64748B' }}>Data de Referência *</label>
                          <input type="date" className="form-input" value={editingJustification?.date || ''} onChange={e => setEditingJustification({ ...editingJustification, date: e.target.value })} />
                        </div>
                        <div>
                          <label style={{ fontSize: '0.8rem', color: '#64748B' }}>Tipo *</label>
                          <select className="form-input" value={editingJustification?.type || ''} onChange={e => setEditingJustification({ ...editingJustification, type: e.target.value })}>
                            <option value="">Selecione...</option>
                            <option value="Atraso">Atraso</option>
                            <option value="Saída Antecipada">Saída Antecipada</option>
                            <option value="Falta Justificada">Falta Justificada</option>
                            <option value="Banco de Horas">Banco de Horas</option>
                            <option value="Compensação">Compensação</option>
                            <option value="Outro">Outro</option>
                          </select>
                        </div>
                        <div style={{ gridColumn: '1 / -1' }}>
                          <label style={{ fontSize: '0.8rem', color: '#64748B' }}>Motivo</label>
                          <input type="text" className="form-input" value={editingJustification?.reason || ''} onChange={e => setEditingJustification({ ...editingJustification, reason: e.target.value })} placeholder="Descreva o motivo..." />
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
                        <button className="btn btn-primary" onClick={async () => {
                          const ipc = getIpc();
                          if (!ipc) return;
                          if (!editingJustification?.collaborator_id || !editingJustification?.date || !editingJustification?.type) { addToast('Preencha os campos obrigatórios.', 'error'); return; }
                          const user = await ipc.invoke('get-current-session') as any;
                          await ipc.invoke('save-ponto-justification', { ...editingJustification, created_by: user?.name || 'RH' });
                          addToast('Justificativa salva!', 'success');
                          setEditingJustification(null);
                          fetchPontoData();
                        }} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><Save size={16} /> Salvar</button>
                        <button onClick={() => setEditingJustification(null)} style={{ background: '#F1F5F9', border: 'none', padding: '8px 16px', borderRadius: '6px', cursor: 'pointer', color: '#64748B' }}>Cancelar</button>
                        {editingJustification?.id && (
                          <button onClick={async () => {
                            const ipc = getIpc();
                            if (!ipc) return;
                            await ipc.invoke('delete-ponto-justification', editingJustification.id);
                            addToast('Excluída.', 'success');
                            setEditingJustification(null);
                            fetchPontoData();
                          }} style={{ marginLeft: 'auto', background: '#FEE2E2', border: 'none', padding: '8px 16px', borderRadius: '6px', cursor: 'pointer', color: '#DC2626', display: 'flex', alignItems: 'center', gap: '6px' }}><Trash2 size={16} /> Excluir</button>
                        )}
                      </div>
                    </div>
                  )}

                  {justifications.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '40px', color: '#94A3B8' }}>Nenhuma justificativa cadastrada.</div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {justifications.map(j => (
                        <div key={j.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', border: '1px solid #E2E8F0', borderRadius: '8px', borderLeft: `4px solid ${j.approved ? '#10B981' : '#F59E0B'}` }}>
                          <div>
                            <div style={{ fontWeight: 600, color: '#1E293B' }}>{j.collaborator_name} <span style={{ fontSize: '0.8rem', color: '#64748B' }}>- {new Date(j.date + 'T00:00:00').toLocaleDateString('pt-BR')}</span></div>
                            <div style={{ fontSize: '0.85rem', color: '#64748B' }}><strong>{j.type}</strong>{j.reason ? ` — ${j.reason}` : ''}</div>
                            <div style={{ fontSize: '0.75rem', color: '#94A3B8' }}>Solicitada por {j.created_by} em {new Date(j.created_at).toLocaleDateString('pt-BR')}</div>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            {j.approved ? (
                              <span style={{ background: '#D1FAE5', color: '#065F46', padding: '4px 10px', borderRadius: '12px', fontSize: '0.8rem', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '4px' }}><CheckCheck size={14} /> Aprovada por {j.approved_by}</span>
                            ) : (
                              <button onClick={async () => {
                                const ipc = getIpc();
                                if (!ipc) return;
                                const user = await ipc.invoke('get-current-session') as any;
                                await ipc.invoke('approve-ponto-justification', { id: j.id, approved_by: user?.name || 'RH' });
                                addToast('Justificativa aprovada!', 'success');
                                fetchPontoData();
                              }} style={{ background: '#10B981', color: 'white', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.85rem' }}><CheckCheck size={14} /> Aprovar</button>
                            )}
                            <button onClick={() => setEditingJustification(j)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#0D6EFD' }}><Edit2 size={16} /></button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

              {/* --- ATESTADOS MÉDICOS --- */}
              {pontoSubTab === 'atestados' && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px' }}>
                    <span style={{ color: '#64748B', fontSize: '0.85rem' }}>{certificates.length} atestados</span>
                    <button className="btn btn-primary" onClick={() => setEditingCertificate({ date: new Date().toISOString().split('T')[0] })} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><Stethoscope size={16} /> Novo Atestado</button>
                  </div>

                  {editingCertificate !== null && (
                    <div style={{ background: '#F8FAFC', padding: '16px', borderRadius: '2rem', marginBottom: '16px', border: '1px solid #E2E8F0' }}>
                      <h4 style={{ margin: '0 0 12px 0' }}>{editingCertificate?.id ? 'Editar Atestado' : 'Novo Atestado Médico'}</h4>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: '10px' }}>
                        {!editingCertificate?.id && (
                          <div>
                            <label style={{ fontSize: '0.8rem', color: '#64748B' }}>Colaborador *</label>
                            <select className="form-input" value={editingCertificate?.collaborator_id || ''} onChange={e => setEditingCertificate({ ...editingCertificate, collaborator_id: e.target.value })}>
                              <option value="">Selecione...</option>
                              {collaborators.filter(c => c.status === 'Ativo').map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                            </select>
                          </div>
                        )}
                        <div>
                          <label style={{ fontSize: '0.8rem', color: '#64748B' }}>Data de Emissão *</label>
                          <input type="date" className="form-input" value={editingCertificate?.date || ''} onChange={e => setEditingCertificate({ ...editingCertificate, date: e.target.value })} />
                        </div>
                        <div>
                          <label style={{ fontSize: '0.8rem', color: '#64748B' }}>Início do Afastamento</label>
                          <input type="date" className="form-input" value={editingCertificate?.start_date || ''} onChange={e => setEditingCertificate({ ...editingCertificate, start_date: e.target.value })} />
                        </div>
                        <div>
                          <label style={{ fontSize: '0.8rem', color: '#64748B' }}>Fim do Afastamento</label>
                          <input type="date" className="form-input" value={editingCertificate?.end_date || ''} onChange={e => setEditingCertificate({ ...editingCertificate, end_date: e.target.value })} />
                        </div>
                        <div>
                          <label style={{ fontSize: '0.8rem', color: '#64748B' }}>CRM do Médico</label>
                          <input type="text" className="form-input" value={editingCertificate?.crm || ''} onChange={e => setEditingCertificate({ ...editingCertificate, crm: e.target.value })} placeholder="CRM-XX 000000" />
                        </div>
                        <div>
                          <label style={{ fontSize: '0.8rem', color: '#64748B' }}>Nome do Médico</label>
                          <input type="text" className="form-input" value={editingCertificate?.doctor_name || ''} onChange={e => setEditingCertificate({ ...editingCertificate, doctor_name: e.target.value })} placeholder="Dr(a). Nome" />
                        </div>
                        <div style={{ gridColumn: '1 / -1' }}>
                          <label style={{ fontSize: '0.8rem', color: '#64748B' }}>Diagnóstico / CID (opcional)</label>
                          <input type="text" className="form-input" value={editingCertificate?.diagnosis || ''} onChange={e => setEditingCertificate({ ...editingCertificate, diagnosis: e.target.value })} placeholder="Descrição do diagnóstico ou CID..." />
                        </div>
                        <div style={{ gridColumn: '1 / -1' }}>
                          <label style={{ fontSize: '0.8rem', color: '#64748B' }}>Observações</label>
                          <input type="text" className="form-input" value={editingCertificate?.notes || ''} onChange={e => setEditingCertificate({ ...editingCertificate, notes: e.target.value })} placeholder="Ex: Colaborador entregou atestado fisico..." />
                        </div>
                        <div style={{ gridColumn: '1 / -1' }}>
                          <label style={{ fontSize: '0.8rem', color: '#64748B' }}>Anexar Documento (PDF ou Imagem)</label>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#E0E7FF', color: '#4338CA', padding: '8px 16px', borderRadius: '8px', cursor: 'pointer', fontSize: '0.9rem', fontWeight: 500 }}>
                              <Upload size={16} /> {editingCertificate?.file_name ? editingCertificate.file_name : 'Selecionar arquivo'}
                              <input type="file" accept=".pdf,image/*" style={{ display: 'none' }} onChange={e => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                const reader = new FileReader();
                                reader.onload = () => {
                                  const base64 = (reader.result as string).split(',')[1];
                                  setEditingCertificate({ ...editingCertificate, file_name: file.name, file_data: base64, file_type: file.type });
                                };
                                reader.readAsDataURL(file);
                              }} />
                            </label>
                            {editingCertificate?.file_name && (
                              <span style={{ fontSize: '0.8rem', color: '#10B981' }}>✓ {editingCertificate.file_name}</span>
                            )}
                            <button onClick={() => setEditingCertificate({ ...editingCertificate, file_name: undefined, file_data: undefined, file_type: undefined })} style={{ background: 'transparent', border: 'none', color: '#DC2626', cursor: 'pointer' }}><X size={16} /></button>
                          </div>
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
                        <button className="btn btn-primary" onClick={async () => {
                          const ipc = getIpc();
                          if (!ipc) return;
                          if (!editingCertificate?.collaborator_id || !editingCertificate?.date) { addToast('Preencha colaborador e data de emissão.', 'error'); return; }
                          await ipc.invoke('save-medical-certificate', editingCertificate);
                          addToast('Atestado salvo!', 'success');
                          setEditingCertificate(null);
                          fetchPontoData();
                        }} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><Save size={16} /> Salvar Atestado</button>
                        <button onClick={() => setEditingCertificate(null)} style={{ background: '#F1F5F9', border: 'none', padding: '8px 16px', borderRadius: '6px', cursor: 'pointer', color: '#64748B' }}>Cancelar</button>
                        {editingCertificate?.id && (
                          <button onClick={async () => {
                            const ipc = getIpc();
                            if (!ipc) return;
                            await ipc.invoke('delete-medical-certificate', editingCertificate.id);
                            addToast('Excluído.', 'success');
                            setEditingCertificate(null);
                            fetchPontoData();
                          }} style={{ marginLeft: 'auto', background: '#FEE2E2', border: 'none', padding: '8px 16px', borderRadius: '6px', cursor: 'pointer', color: '#DC2626', display: 'flex', alignItems: 'center', gap: '6px' }}><Trash2 size={16} /> Excluir</button>
                        )}
                      </div>
                    </div>
                  )}

                  {certificates.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '40px', color: '#94A3B8' }}>Nenhum atestado médico cadastrado.</div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {certificates.map(c => (
                        <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', padding: '14px 16px', border: '1px solid #E2E8F0', borderRadius: '8px', borderLeft: `4px solid ${c.approved ? '#10B981' : '#F59E0B'}` }}>
                          <div style={{ flex: 1 }}>
                            <div style={{ fontWeight: 600, color: '#1E293B' }}>{collaborators.find(col => col.id == c.collaborator_id)?.name || `ID ${c.collaborator_id}`} <span style={{ fontSize: '0.8rem', color: '#64748B' }}>- {new Date(c.date + 'T00:00:00').toLocaleDateString('pt-BR')}</span></div>
                            <div style={{ fontSize: '0.85rem', color: '#64748B' }}>Afastamento: {c.start_date ? `${new Date(c.start_date + 'T00:00:00').toLocaleDateString('pt-BR')}` : '-'} {c.end_date ? `a ${new Date(c.end_date + 'T00:00:00').toLocaleDateString('pt-BR')}` : ''}</div>
                            {c.doctor_name && <div style={{ fontSize: '0.8rem', color: '#94A3B8' }}>Dr(a). {c.doctor_name} {c.crm ? `(${c.crm})` : ''}</div>}
                            {c.diagnosis && <div style={{ fontSize: '0.8rem', color: '#64748B', marginTop: '2px' }}>Diagnóstico: {c.diagnosis}</div>}
                            {c.notes && <div style={{ fontSize: '0.8rem', color: '#94A3B8', fontStyle: 'italic', marginTop: '2px' }}>Obs: {c.notes}</div>}
                            {c.file_data && (
                              <button onClick={() => {
                                const link = document.createElement('a');
                                link.href = c.file_data;
                                link.download = c.file_name || 'atestado';
                                link.click();
                              }} style={{ marginTop: '6px', background: '#E0E7FF', border: 'none', padding: '4px 10px', borderRadius: '6px', cursor: 'pointer', color: '#4338CA', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                <FileText size={13} /> Baixar {c.file_name}
                              </button>
                            )}
                            {c.approved && <div style={{ fontSize: '0.75rem', color: '#10B981', fontWeight: 'bold', marginTop: '4px' }}>Aprovado por {c.approved_by}</div>}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                            {c.file_data && (
                              <button onClick={() => window.open(c.file_data, '_blank')} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#0D6EFD' }}><Eye size={16} /></button>
                            )}
                            {c.approved ? (
                              <span style={{ background: '#D1FAE5', color: '#065F46', padding: '4px 10px', borderRadius: '12px', fontSize: '0.8rem', fontWeight: 'bold' }}><CheckCheck size={13} /> Aprovado</span>
                            ) : (
                              <button onClick={async () => {
                                const ipc = getIpc();
                                if (!ipc) return;
                                const user = await ipc.invoke('get-current-session') as any;
                                await ipc.invoke('approve-medical-certificate', { id: c.id, approved_by: user?.name || 'RH' });
                                addToast('Atestado aprovado!', 'success');
                                fetchPontoData();
                              }} style={{ background: '#10B981', color: 'white', border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.85rem' }}><CheckCheck size={14} /> Aprovar</button>
                            )}
                            <button onClick={() => setEditingCertificate(c)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#0D6EFD' }}><Edit2 size={16} /></button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}
        
        {activeTab === 'escalas' && (
          <div style={{ background: 'white', padding: '20px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)' }}>
            <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: '0 0 6px 0', color: '#1E293B' }}><Calendar color="#0D6EFD" /> Gestão de Escalas e Plantões</h3>
            <p style={{ color: '#64748B', margin: '0 0 20px 0', fontSize: '0.9rem' }}>Cadastre as escalas e plantões. Elas ficam disponíveis como opção no campo "Carga Horária / Escala" na admissão de colaborador.</p>

            {/* Formulário de criação */}
            <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-end', flexWrap: 'wrap', background: '#F8FAFC', padding: '16px', borderRadius: '2rem', marginBottom: '20px' }}>
              <div style={{ flex: '2', minWidth: '180px' }}>
                <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.85rem' }}>Nome da Escala / Plantão</label>
                <input type="text" className="form-input" value={newSchedule.name} onChange={e => setNewSchedule(prev => ({ ...prev, name: e.target.value }))} placeholder="Ex: 40h semanais, 12x36 Diurno, Plantão Noturno..." style={{ width: '100%' }} />
              </div>
              <div style={{ flex: '1', minWidth: '140px' }}>
                <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.85rem' }}>Tipo</label>
                <select className="form-input" value={newSchedule.type} onChange={e => setNewSchedule(prev => ({ ...prev, type: e.target.value }))} style={{ width: '100%' }}>
                  <option value="Escala">Escala</option>
                  <option value="Plantão">Plantão</option>
                </select>
              </div>
              <div style={{ flex: '2', minWidth: '180px' }}>
                <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.85rem' }}>Descrição (opcional)</label>
                <input type="text" className="form-input" value={newSchedule.description} onChange={e => setNewSchedule(prev => ({ ...prev, description: e.target.value }))} placeholder="Detalhes da grade..." style={{ width: '100%' }} />
              </div>
              <button className="btn btn-primary" onClick={handleCreateSchedule} style={{ display: 'flex', alignItems: 'center', gap: '6px', height: '40px' }}>
                <Plus size={18} /> Adicionar
              </button>
            </div>

            {/* Lista de escalas */}
            {schedules.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '30px', color: '#94A3B8', fontSize: '0.9rem' }}>Nenhuma escala ou plantão cadastrado ainda.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {schedules.map(s => (
                  <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', border: '1px solid #E2E8F0', borderRadius: '8px' }}>
                    <div>
                      <div style={{ fontWeight: 600, color: '#1E293B' }}>
                        {s.name}
                        {s.type && <span style={{ marginLeft: '8px', fontSize: '0.75rem', background: '#E0E7FF', color: '#4338CA', padding: '2px 8px', borderRadius: '12px' }}>{s.type}</span>}
                      </div>
                      {s.description && <div style={{ fontSize: '0.8rem', color: '#64748B', marginTop: '2px' }}>{s.description}</div>}
                    </div>
                    <button onClick={() => handleDeleteSchedule(s.id)} style={{ background: 'transparent', border: '1px solid #FCA5A5', color: '#DC2626', borderRadius: '6px', padding: '6px 12px', cursor: 'pointer', fontSize: '0.85rem' }}>Excluir</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'documentos' && (
          <div style={{ background: 'white', padding: '20px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)' }}>
            <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: '0 0 10px 0', color: '#1E293B' }}><FileText color="#0D6EFD" /> Escalas e POPs (Documentação Operacional)</h3>
            <p style={{ color: '#64748B', margin: '0 0 16px 0' }}>Escalas mensais e Procedimentos Operacionais Padrão, direcionados a um setor específico — alimenta o Dossiê Regulatório desse setor.</p>
            <DossieUploadWidget origem="OPERACIONAL" allowSetorPicker />
          </div>
        )}

        {activeTab === 'acessos' && (
          <div style={{ background: 'white', padding: '20px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)' }}>
            <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: '0 0 6px 0', color: '#1E293B' }}><Shield color="#0D6EFD" /> Quadro de Acessos</h3>
            <p style={{ color: '#64748B', margin: '0 0 18px 0' }}>Usuários com credenciais de acesso ao sistema.</p>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: '#F8FAFC', textAlign: 'left' }}>
                  {['Nome', 'E-mail', 'Papel', 'Status'].map(h => <th key={h} style={{ padding: '12px 16px', fontSize: '0.8rem', color: '#64748B', borderBottom: '1px solid #E2E8F0' }}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {collaborators.filter(c => c.hasLogin).length === 0 ? (
                  <tr><td colSpan={4} style={{ padding: 24, textAlign: 'center', color: '#94A3B8' }}>Nenhum usuário com acesso cadastrado.</td></tr>
                ) : collaborators.filter(c => c.hasLogin).map(c => (
                  <tr key={c.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                    <td style={{ padding: '10px 16px', display: 'flex', alignItems: 'center', gap: 10 }}>
                      <div style={{ width: 32, height: 32, borderRadius: '50%', overflow: 'hidden', background: '#E2E8F0', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        {c.photo_base64 ? <img src={c.photo_base64} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <Users size={16} color="#94A3B8" />}
                      </div>
                      {c.name}
                    </td>
                    <td style={{ padding: '10px 16px', color: '#475569' }}>{c.email || c.formData?.systemLogin || '—'}</td>
                    <td style={{ padding: '10px 16px' }}>{c.role}</td>
                    <td style={{ padding: '10px 16px' }}>
                      <span style={{ background: c.status === 'Ativo' ? '#10B98122' : '#94A3B822', color: c.status === 'Ativo' ? '#059669' : '#64748B', padding: '2px 10px', borderRadius: 12, fontSize: '0.78rem', fontWeight: 600 }}>{c.status || 'Ativo'}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {activeTab === 'clinica' && (
          <div style={{ background: 'white', padding: '30px', borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', borderBottom: '1px solid #E2E8F0', paddingBottom: '15px' }}>
              <h3 style={{ margin: 0, color: '#1E293B', display: 'flex', alignItems: 'center', gap: '8px' }}><FileText color="#0D6EFD" /> Dados da Clínica</h3>
              <button className="btn" onClick={async () => {
                const ipc = getIpc();
                if (ipc) {
                  await ipc.invoke('save-clinica-dados', clinicaData);
                  alert('Dados da clínica salvos com sucesso!');
                }
              }} style={{ background: '#10B981', color: 'white', border: 'none', padding: '10px 16px', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold' }}>
                Salvar Configurações
              </button>
            </div>
            
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
              <div>
                <label className="form-label">Nome Fantasia da Clínica</label>
                <input type="text" className="form-input" value={clinicaData.nome} onChange={(e) => setClinicaData({...clinicaData, nome: e.target.value})} placeholder="Nome que aparecerá nos documentos..." />
              </div>
              <div>
                <label className="form-label">Razão Social</label>
                <input type="text" className="form-input" value={clinicaData.razao_social} onChange={(e) => setClinicaData({...clinicaData, razao_social: e.target.value})} placeholder="Razão Social..." />
              </div>
              <div>
                <label className="form-label">CNPJ</label>
                <input type="text" className="form-input" value={formatCNPJ(clinicaData.cnpj)} onChange={(e) => {
                  setClinicaData({...clinicaData, cnpj: formatCNPJ(e.target.value)});
                }} placeholder="00.000.000/0000-00" />
              </div>
              <div>
                <label className="form-label">Telefone de Contato</label>
                <input type="text" className="form-input" value={formatPhone(clinicaData.telefone)} onChange={(e) => setClinicaData({...clinicaData, telefone: formatPhone(e.target.value)})} placeholder="(00) 0000-0000" />
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <label className="form-label">Endereço Completo</label>
                <input type="text" className="form-input" value={clinicaData.endereco} onChange={(e) => setClinicaData({...clinicaData, endereco: e.target.value})} placeholder="Rua, Número, Bairro, Cidade, Estado..." />
              </div>
              <div>
                <label className="form-label">Responsável Administrativo</label>
                <input type="text" className="form-input" value={clinicaData.responsavel_admin} onChange={(e) => setClinicaData({...clinicaData, responsavel_admin: e.target.value})} placeholder="Nome do Responsável Administrativo" />
              </div>
              <div>
                <label className="form-label">Registro / Conselho (Responsável)</label>
                <input type="text" className="form-input" value={clinicaData.crm_responsavel} onChange={(e) => setClinicaData({...clinicaData, crm_responsavel: e.target.value})} placeholder="CRM / CRP / CRESS..." />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Modal: Entrega do PIN do Arquivo Permanente — exibido uma única vez, logo após gerar as credenciais */}
      {pinRevealModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000 }}>
          <div style={{ background: 'white', borderRadius: 12, width: 440, boxShadow: '0 10px 25px rgba(0,0,0,0.3)', padding: '30px', textAlign: 'center' }}>
            <Shield size={40} color="#F59E0B" style={{ marginBottom: '10px' }} />
            <h3 style={{ margin: '0 0 10px 0', color: '#1E293B' }}>Credenciais criadas!</h3>
            <p style={{ margin: '0 0 15px 0', color: '#475569', fontSize: '0.95rem' }}>
              O PIN de acesso ao Arquivo Permanente deste usuário é:
            </p>
            <div style={{ fontSize: '2.2rem', fontWeight: 'bold', letterSpacing: '10px', color: '#0D6EFD', background: '#F0F7FF', border: '2px dashed #93C5FD', borderRadius: 8, padding: '14px 0', marginBottom: '15px' }}>
              {pinRevealModal.pin}
            </div>
            <p style={{ margin: '0 0 20px 0', color: '#B45309', fontSize: '0.85rem', fontWeight: 'bold' }}>
              Anote e entregue ao colaborador — este código não será exibido novamente.
            </p>
            <button className="btn btn-primary" onClick={() => setPinRevealModal(null)} style={{ width: '100%' }}>Ciente, fechar</button>
          </div>
        </div>
      )}
    </div>
  );
};

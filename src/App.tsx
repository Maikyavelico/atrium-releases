import { formatPhone, formatCPF, formatCEP, formatRG, formatCNPJ } from './utils/formatters';
import { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import { getIpc, canAccess, type Role } from './utils/ipc'
import { setAuthToken, clearAuthToken } from './utils/authToken'
import { useRealtimeSync, useRealtimeRefetch } from './hooks/useRealtimeSync'
import { useEscapeKey } from './hooks/useEscapeKey'
import videoBackground from './assets/bgneural.mp4'
const PageTransition = ({ children }: { children: React.ReactNode }) => (
  <motion.div
    initial={{ opacity: 0, x: -10 }}
    animate={{ opacity: 1, x: 0 }}
    exit={{ opacity: 0, x: 10 }}
    transition={{ duration: 0.25, ease: 'easeOut' }}
    style={{ minHeight: '100%', width: '100%' }}
  >
    {children}
  </motion.div>
);
import { HashRouter, Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom'
import { Activity, Users, LogOut, Pill, HeartPulse, Menu, ChevronLeft, ChevronRight, DollarSign, Brain, HandHeart, Apple, Eye, Syringe, CheckCircle, ClipboardList, FileText, Briefcase, Thermometer, Scissors, AlertTriangle, Lock, Clock, Zap, PenTool, X, Plus, Trash2, UserPlus, Package, Home, Printer, Archive, BedDouble, User } from 'lucide-react'
import './index.css'
import { Medico } from './pages/internacao/Medico'
import { Evolucao } from './pages/internacao/Evolucao'
import { ProjetoTerapeutico } from './pages/internacao/ProjetoTerapeutico'
import { Tricotomia } from './pages/internacao/Tricotomia'
import ArquivoMorto from './pages/ArquivoMorto'
import Chat from './pages/Chat'
import { ArquivoPermanenteGuard } from './components/ArquivoPermanenteGuard'
import { setArchiveUnlocked } from './utils/archivePermanenteLock'
import { AlertasEnfermagem } from './pages/monitoria/AlertasEnfermagem'
import { RelatorioPlantao } from './pages/monitoria/RelatorioPlantao'
import { PassagemPlantao } from './pages/monitoria/PassagemPlantao'
import { Psicologia } from './pages/internacao/Psicologia'
import { ServicoSocial } from './pages/internacao/ServicoSocial'
import { Nutricao } from './pages/internacao/Nutricao'
import { Monitoria } from './pages/monitoria/Monitoria'
import { Auditoria } from './pages/admin/Auditoria'
import { Matriciamento } from './pages/internacao/Matriciamento'
import { RecursosHumanos } from './pages/admin/RecursosHumanos'
import { FinanceiroModule } from './pages/financeiro'
import { MainLayout } from './components/MainLayout'
import { NovaAdmissaoStepper } from './pages/internacao/NovaAdmissaoStepper'
import { Avatar } from './components/Avatar'
import { compressImageToDataUrl } from './utils/imageCompress'
import Farmacia from './pages/farmacia/Farmacia';
import DossiePrintView from './pages/DossiePrintView';
import GerarDossieButton from './components/GerarDossieButton';
import { EnfermagemFarmacia } from './pages/farmacia/EnfermagemFarmacia';
import { PatientProfileHeader } from './components/PatientProfileHeader';
import { useToast } from './components/ToastContext'
import { MatriciamentoArchive } from './components/MatriciamentoArchive';
import { EmergencyAlertOverlay } from './components/EmergencyAlertOverlay';
import { SosAlertOverlay } from './components/SosAlertOverlay';
import { UpdaterNotification } from './components/UpdaterNotification';

// IPC Helper — importado de ./utils/ipc

// Components
const Login = ({ onLogin }: { onLogin: (user: any) => void }) => {
  const { addToast } = useToast();
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);

  useEffect(() => {
    const remembered = localStorage.getItem('atrium_remembered_user');
    if (remembered) {
      setLogin(remembered);
      setRememberMe(true);
    }
  }, []);

  // Mágica do avatar: enquanto o usuário digita, busca o colaborador pelo
  // systemLogin e troca a silhueta padrão pela foto real (se existir). Debounce
  // simples para não bater no IPC a cada tecla.
  useEffect(() => {
    if (!login) { setAvatarPreview(null); return; }
    const ipc = getIpc();
    if (!ipc) return;
    const timer = setTimeout(() => {
      ipc.invoke('get-login-avatar-preview', { login }).then((res: any) => {
        setAvatarPreview(res?.photo_base64 || null);
      }).catch(() => setAvatarPreview(null));
    }, 300);
    return () => clearTimeout(timer);
  }, [login]);

  const handleForgotPassword = () => {
    if (!login) {
      addToast('Digite seu Usuário no campo acima para solicitar a redefinição.', 'error');
      return;
    }
    // TODO: Integrar com WebSocket/API do RH
    addToast('Solicitação enviada! O RH foi notificado e gerará sua nova senha.', 'success');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!login || !password) {
      setError('Preencha login e senha.');
      return;
    }
    if (rememberMe) {
      localStorage.setItem('atrium_remembered_user', login);
    } else {
      localStorage.removeItem('atrium_remembered_user');
    }
    setLoading(true);
    try {
      // getIpc() nunca é null num navegador real: no Electron devolve window.api,
      // fora dele cai no apiClient (Ponte de Rede via HTTP/REST) — o sistema é
      // oficialmente híbrido, login pelo navegador na LAN é fluxo esperado, não
      // um caso de erro. Erros de conectividade de verdade (ex.: servidor fora
      // do ar) aparecem no catch abaixo com a mensagem real do apiClient.
      const user = await getIpc()!.invoke('login-user', { login, password });
      if (user) {
        setAuthToken(user.token);
        onLogin(user);
      } else {
        setError('Credenciais inválidas.');
      }
    } catch (err: any) {
      setError(err?.message || 'Ocorreu um erro no servidor.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-video-bg">
      <video className="login-video-bg__video" autoPlay loop muted playsInline>
        <source src={videoBackground} type="video/mp4" />
      </video>
      <div className="login-video-bg__overlay" />
      <div className="login-floating">
        <div className="login-reveal login-reveal--logo login-floating__avatar">
          {avatarPreview ? (
            <img src={avatarPreview} alt={login} style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }} />
          ) : (
            <User size={44} color="#FFFFFF" strokeWidth={1.5} />
          )}
        </div>
        {error && <div className="login-floating__error">{error}</div>}
        <form onSubmit={handleSubmit} style={{ width: '100%' }}>
          <div className="login-reveal login-reveal--user" style={{ position: 'relative', marginBottom: '14px' }}>
            <Users size={18} className="login-floating__icon" />
            <input className="login-flat-input" type="text" value={login} onChange={e => setLogin(e.target.value)} placeholder="Usuário" />
          </div>
          <div className="login-reveal login-reveal--pass" style={{ position: 'relative', marginBottom: '16px' }}>
            <Lock size={18} className="login-floating__icon" />
            <input className="login-flat-input" type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Senha" />
          </div>
          <div className="login-reveal login-floating__options">
            <label className="login-floating__remember">
              <input type="checkbox" checked={rememberMe} onChange={e => setRememberMe(e.target.checked)} />
              Lembrar meu usuário
            </label>
            <span className="login-floating__forgot cursor-pointer hover:text-white transition-colors" onClick={handleForgotPassword}>Esqueceu a senha?</span>
          </div>
          <div className="login-reveal login-reveal--button">
            <button type="submit" disabled={loading} className="login-flat-btn">
              {loading ? 'ENTRANDO...' : 'LOGIN'}
            </button>
          </div>
        </form>
        {/* Fast-Pass: só existe em desenvolvimento (Vite: import.meta.env.DEV). Injeta
            credenciais de admin e força login instantâneo p/ agilizar testes de UI. */}
        {import.meta.env.DEV && (
          <button
            type="button"
            onClick={async () => {
              setError(''); setLogin('admin'); setPassword('Admin@2026'); setLoading(true);
              try {
                const ipc = getIpc();
                if (!ipc) { setError('Dev Mode requer o app (Electron).'); return; }
                const user = await ipc.invoke('login-user', { login: 'admin', password: 'Admin@2026' });
                if (user) { setAuthToken(user.token); onLogin(user); } else setError('Falha no login de desenvolvimento.');
              } catch { setError('Erro no login de desenvolvimento.'); }
              finally { setLoading(false); }
            }}
            className="login-floating__devbtn"
          >
            ⚡ Entrar como Admin (Dev Mode)
          </button>
        )}
      </div>
    </div>
  )
}

const Administrativo = () => {
  const { addToast } = useToast()
  const [patients, setPatients] = useState<any[]>([])
  const [patientThumbnails, setPatientThumbnails] = useState<Record<number, string>>({})

  // UI State
  const [activeAction, setActiveAction] = useState<'admissao' | 'ressocializacao' | 'alta' | 'editar' | 'perfil' | 'nova-internacao' | null>(null)
  const [searchTerm, setSearchTerm] = useState('')
  const [treatmentFilter, setTreatmentFilter] = useState<'Todos' | 'Adicção' | 'Transtorno Mental' | 'Ambos'>('Todos')
  const [expandedPhotosModal, setExpandedPhotosModal] = useState(false)
  const [expandedSinglePhoto, setExpandedSinglePhoto] = useState<string | null>(null)

  // Form State
  const [name, setName] = useState('')
  const [fatherName, setFatherName] = useState('')
  const [motherName, setMotherName] = useState('')
  const [birthDate, setBirthDate] = useState('')
  const [cpf, setCpf] = useState('')
  const [rg, setRg] = useState('')
  const [patientCep, setPatientCep] = useState('')
  const [patientStreet, setPatientStreet] = useState('')
  const [patientNumber, setPatientNumber] = useState('')
  const [patientNeighborhood, setPatientNeighborhood] = useState('')
  const [patientCity, setPatientCity] = useState('')
  const [patientState, setPatientState] = useState('')

  const [respName, setRespName] = useState('')
  const [respCpf, setRespCpf] = useState('')
  const [respRg, setRespRg] = useState('')
  const [respPhone, setRespPhone] = useState('')
  const [respPhoneFixed, setRespPhoneFixed] = useState('')
  const [respCep, setRespCep] = useState('')
  const [respStreet, setRespStreet] = useState('')
  const [respNumber, setRespNumber] = useState('')
  const [respNeighborhood, setRespNeighborhood] = useState('')
  const [respCity, setRespCity] = useState('')
  const [respState, setRespState] = useState('')
  const [modality, setModality] = useState('Particular')
  const [healthPlan, setHealthPlan] = useState('')
  const [healthPlanCard, setHealthPlanCard] = useState('')
  const [healthPlanValidity, setHealthPlanValidity] = useState('')
  
  const [status, setStatus] = useState('Internado')
  const [attemptedSave, setAttemptedSave] = useState(false)
  const [sortConfig, setSortConfig] = useState<{ key: string, direction: 'asc' | 'desc' }>({ key: 'id', direction: 'asc' })

  // Alta Modal State
  const [altaPatientModal, setAltaPatientModal] = useState<{id: number, name: string} | null>(null)
  const [altaDate, setAltaDate] = useState(() => new Date().toISOString().split('T')[0])
  const [clinicaNome, setClinicaNome] = useState(() => localStorage.getItem('clinicaNome') || '')
  const [clinicaCnpj, setClinicaCnpj] = useState(() => localStorage.getItem('clinicaCnpj') || '')
  const [clinicaEnd, setClinicaEnd] = useState(() => localStorage.getItem('clinicaEnd') || '')
  const [clinicaCidade, setClinicaCidade] = useState(() => localStorage.getItem('clinicaCidade') || '')

  // Perfil State
  const [selectedPatient, setSelectedPatient] = useState<any | null>(null)

  // Fotos State
  const [photos, setPhotos] = useState<any[]>([])
  
  // History and Modals State
  const [patientHistory, setPatientHistory] = useState<any[]>([])
  const [patientRessoc, setPatientRessoc] = useState<any[]>([])
  const [showResModal, setShowResModal] = useState(false)
  const [showAltaModal, setShowAltaModal] = useState(false)
  const [altaType, setAltaType] = useState('Médica')
  const [resNotes, setResNotes] = useState('')

  // Tecla ESC: fecha só a camada visível mais "de cima" (foto ampliada > modal de
  // ressoc./alta > perfil do paciente > formulário de admissão/edição aberto).
  useEscapeKey(() => {
    if (expandedSinglePhoto) { setExpandedSinglePhoto(null); return; }
    if (expandedPhotosModal) { setExpandedPhotosModal(false); return; }
    if (showResModal) { setShowResModal(false); return; }
    if (showAltaModal) { setShowAltaModal(false); return; }
    if (activeAction === 'perfil') { setActiveAction(null); setSelectedPatient(null); return; }
    if (activeAction) { handleCloseForm(); return; }
  });

  useEffect(() => {
    fetchPatients()
  }, [])

  const fetchPatients = async () => {
    const ipc = getIpc();
    if (ipc) {
      try {
        const data = await ipc.invoke('get-all-patients')
        setPatients(data)
        ipc.invoke('get-patients-photo-thumbnails').then(setPatientThumbnails).catch(() => {})
      } catch (err) {
        console.error("Erro ao buscar pacientes:", err)
      }
    } else {
      console.warn("IPC não encontrado, você está rodando no browser?")
    }
  }

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    
    // Validação manual
    if (!name || !cpf || !respName || !respCpf || !respPhone || !respStreet || !respNumber || !respNeighborhood || !respCity || !respState) {
      setAttemptedSave(true)
      return
    }

    const ipc = getIpc();
    if (ipc) {
      const payload = {
        name, father_name: fatherName, mother_name: motherName, birth_date: birthDate, cpf, rg,
        patient_cep: patientCep,
        patient_street: patientStreet,
        patient_number: patientNumber,
        patient_neighborhood: patientNeighborhood,
        patient_city: patientCity,
        patient_state: patientState,
        resp_name: respName,
        resp_cpf: respCpf,
        resp_rg: respRg,
        resp_phone: respPhone,
        resp_phone_fixed: respPhoneFixed,
        resp_cep: respCep,
        resp_street: respStreet,
        resp_number: respNumber,
        resp_neighborhood: respNeighborhood,
        resp_city: respCity,
        resp_state: respState,
        modality,
        health_plan: healthPlan,
        health_plan_card: healthPlanCard,
        health_plan_validity: healthPlanValidity,
        date: new Date().toISOString().split('T')[0],
        status
      }

      if (activeAction === 'editar' && selectedPatient) {
        try {
          await ipc.invoke('edit-patient', { id: selectedPatient.id, ...payload })
          clearForm()
          setActiveAction(null)
          setSelectedPatient(null)
          fetchPatients()
          addToast("Paciente editado com sucesso!", "success")
        } catch (err) {
          console.error("Erro ao editar:", err)
          addToast("Erro ao editar paciente.", "error")
        }
      } else {
        try {
          await ipc.invoke('add-patient', payload)
          clearForm()
          setActiveAction(null)
          fetchPatients()
          addToast("Paciente registrado com sucesso!", "success")
        } catch (err) {
          console.error("Erro ao salvar:", err)
          addToast("Erro ao registrar paciente.", "error")
        }
      }
    }
  }

  const handleEditClick = (p: any) => {
    setSelectedPatient(p)
    setName(p.name || ''); setFatherName(p.father_name || ''); setMotherName(p.mother_name || ''); setBirthDate(p.birth_date || ''); setCpf(p.cpf || ''); setRg(p.rg || '');
    setPatientStreet(p.patient_street || ''); setPatientNumber(p.patient_number || ''); 
    setPatientNeighborhood(p.patient_neighborhood || ''); setPatientCity(p.patient_city || ''); setPatientState(p.patient_state || '');
    setRespName(p.resp_name || ''); setRespCpf(p.resp_cpf || ''); setRespRg(p.resp_rg || ''); 
    setRespPhone(p.resp_phone || ''); setRespPhoneFixed(p.resp_phone_fixed || '');
    setRespStreet(p.resp_street || ''); setRespNumber(p.resp_number || ''); 
    setRespNeighborhood(p.resp_neighborhood || ''); setRespCity(p.resp_city || ''); setRespState(p.resp_state || '');
    setModality(p.modality || 'Particular'); setHealthPlan(p.health_plan || '');
    setHealthPlanCard(p.health_plan_card || ''); setHealthPlanValidity(p.health_plan_validity || '');
    setStatus(p.status || 'Internado');
    setActiveAction('editar');
    fetchPhotos(p.id);
  }

  const handleCepChange = async (cepValue: string, isResp: boolean) => {
    let rawCep = cepValue.replace(/\D/g, '').substring(0, 8);
    const formattedCep = formatCEP(cepValue);

    if (isResp) setRespCep(formattedCep);
    else setPatientCep(formattedCep);

    if (rawCep.length === 8) {
      try {
        const response = await fetch(`https://viacep.com.br/ws/${rawCep}/json/`);
        const data = await response.json();
        if (!data.erro) {
          if (isResp) {
            setRespStreet(data.logradouro || '');
            setRespNeighborhood(data.bairro || '');
            setRespCity(data.localidade || '');
            setRespState(data.uf || '');
          } else {
            setPatientStreet(data.logradouro || '');
            setPatientNeighborhood(data.bairro || '');
            setPatientCity(data.localidade || '');
            setPatientState(data.uf || '');
          }
        }
      } catch (error) {
        console.error("Erro ao buscar CEP:", error);
      }
    }
  }

  const handleCpfChange = (val: string, isResp: boolean) => {
    const formatted = formatCPF(val);
    if (isResp) setRespCpf(formatted);
    else setCpf(formatted);
  }

  const fetchPhotos = async (patientId: number) => {
    const ipc = getIpc();
    if (ipc) {
      try {
        const res = await ipc.invoke('get-photos', patientId);
        setPhotos(res);
      } catch (e) {
        console.error(e);
      }
    }
  }

  const fetchRessoc = async (patientId: number) => {
    const ipc = getIpc();
    if (ipc) {
      try {
        const res = await ipc.invoke('get-ressocializacoes', patientId);
        setPatientRessoc(res);
      } catch (e) {
        console.error(e);
      }
    }
  };
  
  const fetchHistory = async (patientId: number) => {
    const ipc = getIpc();
    if (ipc) {
      try {
        const res = await ipc.invoke('get-patient-history', patientId);
        setPatientHistory(res);
      } catch (e) {
        console.error(e);
      }
    }
  }

  const handleActionRessocializacao = async () => {
    if (!selectedPatient) return;
    const ipc = getIpc();
    if (ipc) {
      try {
        await ipc.invoke('update-patient-status', { id: selectedPatient.id, status: 'Ressocialização' });
        addToast("Paciente em Ressocialização", "success");
        setShowResModal(false);
        fetchPatients();
        setSelectedPatient({ ...selectedPatient, status: 'Ressocialização' });
      } catch (e) {
        addToast("Erro", "error");
      }
    }
  };

  const handleActionRetorno = async () => {
    if (!selectedPatient) return;
    const ipc = getIpc();
    if (ipc) {
      try {
        await ipc.invoke('update-patient-status', { id: selectedPatient.id, status: 'Internado' });
        addToast("Paciente retornou à internação", "success");
        fetchPatients();
        setSelectedPatient({ ...selectedPatient, status: 'Internado' });
      } catch (e) {
        addToast("Erro", "error");
      }
    }
  };

  const handleActionAlta = async () => {
    const targetPatientId = altaPatientModal?.id || selectedPatient?.id;
    if (!targetPatientId) return;
    
    // Encontrar os dados completos do paciente para a impressão
    const fullPatient = patients.find(p => p.id === targetPatientId) || selectedPatient;
    
    const ipc = getIpc();
    if (ipc) {
      try {
        await ipc.invoke('register-alta', { 
          patient_id: targetPatientId, 
          admission_date: fullPatient?.date || new Date().toISOString(), 
          discharge_type: altaType 
        });
        
        await ipc.invoke('save-document', {
          patient_id: targetPatientId,
          type: altaType === 'Administrativa' ? 'Alta Administrativa' : 'Alta Familiar',
          data: {
            altaDate,
            clinicaNome,
            clinicaCnpj,
            clinicaEnd,
            clinicaCidade,
            patientName: fullPatient?.name,
            patientCPF: fullPatient?.cpf,
            patientRG: fullPatient?.rg,
            patientMother: fullPatient?.mother_name,
            patientFather: fullPatient?.father_name
          }
        });
        addToast("Alta registrada com sucesso", "success");
        fetchPatients();
        if (selectedPatient && selectedPatient.id === targetPatientId) {
          fetchHistory(selectedPatient.id);
          setSelectedPatient({ ...selectedPatient, status: 'Alta' });
        }
        
        // Disparar impressão via Iframe (Oculto, super robusto e sem conflito de CSS)
        const tipoAlta = altaType === 'Administrativa' ? 'Alta Administrativa' : 'Alta Familiar';
        const dataFormatada = altaDate ? new Date(altaDate + 'T12:00:00').toLocaleDateString('pt-BR') : new Date().toLocaleDateString('pt-BR');
        const cpfFormatado = fullPatient?.cpf ? formatCPF(fullPatient.cpf) : '_______________';
        const codigoForm = altaType === 'Administrativa' ? 'F.GT.AT.04.00' : 'F.GT.AT.05.00';
        
        const pai = fullPatient?.father_name;
        const mae = fullPatient?.mother_name;
        let filiacaoHtml = '';
        if (pai && mae) {
          filiacaoHtml = `, filho(a) de <span class="bold">${pai}</span> e <span class="bold">${mae}</span>`;
        } else if (mae) {
          filiacaoHtml = `, filho(a) de <span class="bold">${mae}</span>`;
        } else if (pai) {
          filiacaoHtml = `, filho(a) de <span class="bold">${pai}</span>`;
        }

        const htmlDoc = `
          <html>
            <head>
              <title>Documento de ${tipoAlta}</title>
              <style>
                @page { size: A4; margin: 10mm; }
                body { font-family: 'Times New Roman', serif; font-size: 11pt; line-height: 1.4; color: #000; padding: 1cm; text-align: justify; }
                table { width: 100%; border-collapse: collapse; border: 2px solid black; margin-bottom: 20px; }
                td { border: 1px solid black; padding: 5px; }
                .text-center { text-align: center; }
                .bold { font-weight: bold; }
                .indent { text-indent: 1.25cm; margin-bottom: 15px; }
                .quote { margin-left: 4cm; margin-bottom: 15px; text-align: justify; font-size: 10pt; }
                .signature-area { text-align: center; margin-top: 40px; }
                .signature-line { margin: 0 0 5px 0; }
              </style>
            </head>
            <body>
              <table>
                <tbody>
                  <tr>
                    <td style="width: 20%;"></td>
                    <td colspan="2" class="text-center bold">
                      INFORMAÇÃO MINISTÉRIO PÚBLICO<br/>
                      ${tipoAlta.toUpperCase()}
                    </td>
                  </tr>
                  <tr>
                    <td colspan="2" style="padding: 5px;">
                      <div style="font-size: 10pt; margin-bottom: 5px;">PROCESSO</div>
                      <div class="text-center bold">ADMINISTRATIVO TERAPÊUTICO</div>
                    </td>
                    <td style="padding: 0; width: 30%; vertical-align: top;">
                      <table style="width: 100%; border-collapse: collapse; height: 100%; border: none; margin: 0;">
                        <tbody>
                          <tr>
                            <td class="text-center" style="width: 60%; border-top: none; border-right: none;">CÓDIGO</td>
                            <td class="text-center" style="border-top: none; border-right: none;">FOLHA Nº</td>
                          </tr>
                          <tr>
                            <td class="text-center" style="border-right: none; border-bottom: none;">${codigoForm}</td>
                            <td class="text-center" style="border-right: none; border-bottom: none;">1/1</td>
                          </tr>
                        </tbody>
                      </table>
                    </td>
                  </tr>
                </tbody>
              </table>

              <p style="margin-bottom: 20px;">Ilmo. Promotor de Justiça</p>

              <p class="indent">
                A <span class="bold">${clinicaNome || '_________________________'}</span>, devidamente inscrita no <span class="bold">${clinicaCnpj || '_________________________'}</span> localizada na <span class="bold">${clinicaEnd || '_________________________'}</span>
                ${altaType === 'Administrativa' ? ' vem a presença deste órgão Ministerial, sobre a Alta Administrativa do Paciente ' : ' vem à presença de este órgão Ministerial informar sobre o desligamento a pedido da família do Paciente '}
                <span class="bold">${fullPatient?.name || '_______________'}</span> devidamente inscrito no <span class="bold">${cpfFormatado}</span>${filiacaoHtml}.
                A notificação em comento encontra-se baseada na Lei 10.216/2001 em artigo 8º § 1º que diz:
              </p>

              <div class="quote">
                Art. 8 (...) § 1º A internação psiquiatra involuntária deverá, no prazo de setenta e duas horas, ser comunicada ao Ministério Público Estadual pelo responsável técnico do estabelecimento no qual tenha ocorrido, devendo esse mesmo procedimento ser adotado quando da respectiva alta.
              </div>

              <p class="indent" style="margin-bottom: 20px;">
                ${altaType === 'Administrativa' 
                  ? `A referida Alta emitida pela ${clinicaNome || '_________________________'}, no dia ${dataFormatada}, ou seja, encontra-se de Alta Administrativa desde esta data.`
                  : `A referida Alta foi solicitada pela família, no dia ${dataFormatada}, ou seja, encontra-se de Alta desde esta data.`}
              </p>

              <p class="indent" style="margin-bottom: 30px;">
                ${altaType === 'Administrativa'
                  ? 'Assim notifica sobre a presente Alta Administrativa para os fins de direito, em cumprimento ao disposto legal.'
                  : 'Assim notifica sobre o presente desligamento a pedido da família para os fins de direito, em cumprimento ao disposto legal.'}
              </p>

              <p class="text-center bold" style="margin-bottom: 40px;">
                ${clinicaCidade || '_________________________'}, ${dataFormatada}
              </p>

              <div class="signature-area">
                <p class="signature-line">_________________________________________________________</p>
                <p class="bold" style="margin: 0;">
                  ${altaType === 'Administrativa' ? 'ADMINISTRATIVO/DIREÇÃO' : 'Familiar'}
                </p>
              </div>
            </body>
          </html>
        `;

        const iframe = document.createElement('iframe');
        iframe.style.position = 'absolute';
        iframe.style.width = '0';
        iframe.style.height = '0';
        iframe.style.border = 'none';
        document.body.appendChild(iframe);
        
        if (iframe.contentWindow) {
          iframe.contentWindow.document.open();
          iframe.contentWindow.document.write(htmlDoc);
          iframe.contentWindow.document.close();
          
          setTimeout(() => {
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
            
            // Cleanup UI
            setShowAltaModal(false);
            setAltaPatientModal(null);
            
            // Remove iframe
            setTimeout(() => {
              if (document.body.contains(iframe)) {
                document.body.removeChild(iframe);
              }
            }, 1000);
          }, 500);
        }
      } catch (e) {
        addToast("Erro", "error");
      }
    }
  };

  const handleActionReadmissao = async () => {
    if (!selectedPatient) return;
    const ipc = getIpc();
    if (ipc) {
      try {
        await ipc.invoke('register-readmission', { patient_id: selectedPatient.id });
        addToast("Paciente readmitido com sucesso", "success");
        fetchPatients();
        const today = new Date().toISOString().split('T')[0];
        setSelectedPatient({ ...selectedPatient, status: 'Internado', date: today });
      } catch (e) {
        addToast("Erro", "error");
      }
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>, type: string) => {
    const file = e.target.files?.[0];
    if (!file || !selectedPatient) return;

    // Retrato (perfil) sempre comprimido — anti-bloat. Carteirinha/documentos
    // (health_card, gallery) mantêm resolução original: precisam de legibilidade
    // de texto, não são "foto de perfil".
    const base64Data = type === 'profile'
      ? await compressImageToDataUrl(file)
      : await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = ev => resolve(ev.target?.result as string);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });

    const ipc = getIpc();
    if (ipc) {
      try {
        await ipc.invoke('save-photo', {
          patientId: selectedPatient.id,
          base64Data,
          type,
          dateAdded: new Date().toISOString()
        });
        fetchPhotos(selectedPatient.id);
      } catch (err) {
        console.error("Erro ao salvar foto", err);
      }
    }
  }

  const handleCloseForm = () => {
    if (name || cpf || rg || respName || respCpf || respPhone) {
      if (window.confirm('Existem dados não salvos. Tem certeza que deseja cancelar a admissão?')) {
        setActiveAction(null);
        clearForm();
      }
    } else {
      setActiveAction(null);
    }
  }

  const clearForm = () => {
    setName(''); setFatherName(''); setMotherName(''); setBirthDate(''); setCpf(''); setRg('');
    setPatientCep(''); setPatientStreet(''); setPatientNumber(''); setPatientNeighborhood(''); setPatientCity(''); setPatientState('');
    setRespName(''); setRespCpf(''); setRespRg(''); setRespPhone(''); setRespPhoneFixed('');
    setRespCep(''); setRespStreet(''); setRespNumber(''); setRespNeighborhood(''); setRespCity(''); setRespState('');
    setModality('Particular'); setHealthPlan(''); setHealthPlanCard(''); setHealthPlanValidity('');
    setStatus('Internado');
    setAttemptedSave(false);
  }

  const formatId = (id: number) => String(id).padStart(3, '0');

  // Helper para estilo de erro
  const getErrorStyle = (value: string) => {
    if (attemptedSave && !value) {
      return { borderColor: '#EAB308', backgroundColor: '#FEF9C3' }; // Amarelo
    }
    return {};
  };
  
  const ReqStar = () => <span style={{ color: '#EAB308', fontWeight: 'bold' }}>*</span>;
  const visiblePatients = patients
    .filter(p => {
      if (searchTerm) {
        return p.name.toLowerCase().includes(searchTerm.toLowerCase()) || formatId(p.id).includes(searchTerm);
      }
      return p.status === 'Internado' || p.status === 'Ressocialização';
    })
    .sort((a, b) => {
      if (sortConfig.key === 'id') {
        return sortConfig.direction === 'asc' ? a.id - b.id : b.id - a.id;
      }
      if (sortConfig.key === 'status') {
        return sortConfig.direction === 'asc' 
          ? a.status.localeCompare(b.status)
          : b.status.localeCompare(a.status);
      }
      if (sortConfig.key === 'modality') {
        const valA = a.modality === 'Plano de Saúde' ? (a.health_plan || 'Plano') : (a.modality || 'Particular');
        const valB = b.modality === 'Plano de Saúde' ? (b.health_plan || 'Plano') : (b.modality || 'Particular');
        return sortConfig.direction === 'asc' 
          ? valA.localeCompare(valB)
          : valB.localeCompare(valA);
      }
      return 0;
    });

  const handleSort = (key: string) => {
    let direction: 'asc' | 'desc' = 'asc';
    if (sortConfig.key === key && sortConfig.direction === 'asc') {
    }
    setSortConfig({ key, direction });
  };

  const getSortIndicator = (key: string) => {
    if (sortConfig.key !== key) return ' ⇕ ';
    return sortConfig.direction === 'asc' ? ' ↑ ' : ' ↓ ';
  };

  // TELA DEDICADA DE PERFIL DO PACIENTE
  // Submódulo: Nova Admissão (Stepper de 5 etapas — cadastro + responsável legal +
  // faturamento + contrato + documentos + pacote assinado, full-screen)
  if (activeAction === 'nova-internacao') {
    return <NovaAdmissaoStepper onBack={() => setActiveAction(null)} onSaved={() => { setActiveAction(null); fetchPatients(); }} />;
  }

  if (activeAction === 'perfil' && selectedPatient) {
    const profilePhoto = photos.find(p => p.type === 'profile');
    const healthCardPhoto = photos.find(p => p.type === 'health_card');
    const galleryPhotos = photos.filter(p => p.type === 'gallery');
    const lastGalleryPhoto = galleryPhotos.length > 0 ? galleryPhotos[0] : null; // photos comes ordered by DESC

    return (
      <div className="card" style={{ minHeight: '80vh', position: 'relative' }}>
        <button 
          onClick={() => { setActiveAction(null); setSelectedPatient(null); setExpandedPhotosModal(false); setExpandedSinglePhoto(null); }}
          style={{ position: 'absolute', top: '20px', right: '20px', background: 'transparent', border: 'none', fontSize: '1.5rem', cursor: 'pointer', color: 'var(--text-muted)' }}
          title="Voltar"
        >
          ✕ 
        </button>
        <h2 className="page-title" style={{ marginBottom: '10px' }}>Perfil do Paciente</h2>
        <p style={{ color: 'var(--text-muted)', marginBottom: '30px' }}>Visão geral dos dados e evolução do paciente.</p>
        
        {/* Comparativo de Fotos */}
        <div style={{ marginBottom: '40px', background: '#F9FAFB', padding: '30px', borderRadius: '8px', border: '1px solid var(--border)' }}>

          
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
            {/* Antes */}
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <div style={{ width: '200px', height: '200px', background: '#E5E7EB', borderRadius: '8px', overflow: 'hidden', border: '1px solid #D1D5DB', marginBottom: '10px' }}>
                {profilePhoto && profilePhoto.base64 ? (
                  <img src={profilePhoto.base64} alt="Antes" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: '#9CA3AF' }}>Sem Foto</div>
                )}
              </div>
              <strong style={{ color: 'var(--text-main)' }}>Antes (Admissão)</strong>
              <span style={{ fontSize: '0.8rem', color: '#var(--text-muted)' }}>
                {profilePhoto ? new Date(profilePhoto.date_added).toLocaleString() : '-'}
              </span>
            </div>

            {/* Depois */}
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <div style={{ width: '200px', height: '200px', background: '#E5E7EB', borderRadius: '8px', overflow: 'hidden', border: '1px solid #D1D5DB', marginBottom: '10px' }}>
                {lastGalleryPhoto && lastGalleryPhoto.base64 ? (
                  <img src={lastGalleryPhoto.base64} alt="Depois" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: '#9CA3AF' }}>Sem Foto</div>
                )}
              </div>
              <strong style={{ color: 'var(--text-main)' }}>Depois (Atual)</strong>
              <span style={{ fontSize: '0.8rem', color: '#var(--text-muted)' }}>
                {lastGalleryPhoto ? new Date(lastGalleryPhoto.date_added).toLocaleString() : '-'}
              </span>
            </div>
          </div>
          
          <div style={{ display: 'flex', justifyContent: 'center', marginTop: '20px', borderTop: '1px solid #E5E7EB', paddingTop: '15px' }}>
            <button 
              className="btn" 
              style={{ padding: '4px 10px', fontSize: '0.8rem', background: '#E5E7EB', color: '#374151' }}
              onClick={() => setExpandedPhotosModal(true)}
            >
              Exibir Ampliado
            </button>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '30px' }}>
          <div>
            <h4 style={{ marginBottom: '15px', color: 'var(--brand-primary)', borderBottom: '2px solid #E5E7EB', paddingBottom: '10px' }}>Dados do Paciente</h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div><strong>Nome:</strong> {selectedPatient.name}</div>
              {selectedPatient.birth_date && <div><strong>Data de Nascimento:</strong> {selectedPatient.birth_date}</div>}
              <div><strong>Prontuário:</strong> {formatId(selectedPatient.id)}</div>
              <div><strong>Status:</strong> {selectedPatient.status} {selectedPatient.alta_type ? `(${selectedPatient.alta_type})` : ''}</div>
              <div><strong>CPF:</strong> {formatCPF(selectedPatient.cpf || '')}</div>
              <div><strong>RG:</strong> {formatRG(selectedPatient.rg) || 'Não informado'}</div>
              <div><strong>Endereço:</strong> {selectedPatient.patient_street}, {selectedPatient.patient_number} - {selectedPatient.patient_neighborhood} - {selectedPatient.patient_city}/{selectedPatient.patient_state}</div>
              <div><strong>Data de Admissão:</strong> {selectedPatient.date}</div>
            </div>
            
            {selectedPatient.modality === 'Plano de Saúde' && (
              <div style={{ marginTop: '30px' }}>
                <h4 style={{ marginBottom: '15px', color: 'var(--brand-primary)', borderBottom: '2px solid #E5E7EB', paddingBottom: '10px' }}>Plano de Saúde</h4>
                <div style={{ background: '#F9FAFB', padding: '15px', borderRadius: '8px', border: '1px solid var(--border)', display: 'flex', gap: '20px', alignItems: 'center' }}>
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div><strong>Nome do Plano:</strong> {selectedPatient.health_plan}</div>
                    <div><strong>Carteirinha:</strong> {selectedPatient.health_plan_card || 'Não informada'}</div>
                    <div><strong>Vigência:</strong> {selectedPatient.health_plan_validity || 'Não informada'}</div>
                  </div>
                  {healthCardPhoto && healthCardPhoto.base64 && (
                    <div 
                      onClick={() => setExpandedSinglePhoto(healthCardPhoto.base64)}
                      style={{ width: '150px', aspectRatio: '16/9', background: '#E5E7EB', borderRadius: '6px', overflow: 'hidden', border: '1px solid #D1D5DB', cursor: 'pointer', flexShrink: 0 }}
                    >
                      <img src={healthCardPhoto.base64} alt="Carteirinha" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
          <div>
            <h4 style={{ marginBottom: '15px', color: 'var(--brand-primary)', borderBottom: '2px solid #E5E7EB', paddingBottom: '10px' }}>Dados do Responsável</h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div><strong>Nome:</strong> {selectedPatient.resp_name}</div>
              <div><strong>CPF:</strong> {formatCPF(selectedPatient.resp_cpf || '')}</div>
              <div><strong>RG:</strong> {formatRG(selectedPatient.resp_rg) || 'Não informado'}</div>
              <div><strong>Telefone:</strong> {formatPhone(selectedPatient.resp_phone || '')}</div>
              <div><strong>Fixo:</strong> {selectedPatient.resp_phone_fixed ? formatPhone(selectedPatient.resp_phone_fixed) : 'Não informado'}</div>
              <div><strong>Endereço:</strong> {selectedPatient.resp_street}, {selectedPatient.resp_number} - {selectedPatient.resp_neighborhood} - {selectedPatient.resp_city}/{selectedPatient.resp_state}</div>
            </div>
          </div>
        </div>

        {/* Modal de Exibição Ampliada */}
        {expandedPhotosModal && (
          <div className="fade-in-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.85)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 2000 }}>
            <button
              onClick={() => setExpandedPhotosModal(false)}
              style={{ position: 'absolute', top: '30px', right: '40px', background: 'transparent', border: 'none', fontSize: '2rem', cursor: 'pointer', color: 'white' }}
            >
              ✕ 
            </button>
            <div className="scale-in-modal" style={{ display: 'flex', gap: '50px', alignItems: 'center' }}>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <h3 style={{ color: 'white', marginBottom: '30px' }}>Antes</h3>
                <div style={{ width: '400px', height: '400px', background: '#333', borderRadius: '12px', overflow: 'hidden', boxShadow: '0 10px 25px rgba(0,0,0,0.5)' }}>
                  {profilePhoto && profilePhoto.base64 ? (
                    <img src={profilePhoto.base64} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: '#888' }}>Sem Foto</div>
                  )}
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <h3 style={{ color: 'white', marginBottom: '30px' }}>Depois</h3>
                <div style={{ width: '400px', height: '400px', background: '#333', borderRadius: '12px', overflow: 'hidden', boxShadow: '0 10px 25px rgba(0,0,0,0.5)' }}>
                  {lastGalleryPhoto && lastGalleryPhoto.base64 ? (
                    <img src={lastGalleryPhoto.base64} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: '#888' }}>Sem Foto</div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Modal de Exibição Única Ampliada */}
        {expandedSinglePhoto && (
          <div className="fade-in-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.85)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 2000 }} onClick={() => setExpandedSinglePhoto(null)}>
            <button 
              onClick={() => setExpandedSinglePhoto(null)}
              style={{ position: 'absolute', top: '30px', right: '40px', background: 'transparent', border: 'none', fontSize: '2rem', cursor: 'pointer', color: 'white' }}
            >
              ✕ 
            </button>
            <div className="scale-in-modal" style={{ width: '80%', height: '80%', display: 'flex', justifyContent: 'center', alignItems: 'center' }} onClick={(e) => e.stopPropagation()}>
              <img src={expandedSinglePhoto} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', borderRadius: '12px', boxShadow: '0 10px 25px rgba(0,0,0,0.5)' }} />
            </div>
          </div>
        )}

        {/* Action Buttons & History Section */}
        <div style={{ marginTop: '40px', borderTop: '1px solid var(--border)', paddingTop: '20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            {/* Histórico de Ressocializações / Saídas */}
            <div style={{ flex: 1, marginRight: '30px', marginTop: '20px' }}>
              <h4 style={{ marginBottom: '15px', color: 'var(--brand-primary)', borderBottom: '2px solid #E5E7EB', paddingBottom: '10px' }}>Registro de Saídas / Ressocialização</h4>
              {patientRessoc && patientRessoc.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {patientRessoc.map((r, i) => (
                    <div key={i} style={{ padding: '10px', background: '#F9FAFB', border: '1px solid #E5E7EB', borderRadius: '6px' }}>
                      <strong>{new Date(r.data_saida).toLocaleDateString('pt-BR')} até {new Date(r.data_retorno).toLocaleDateString('pt-BR')}</strong>
                      <span style={{ marginLeft: '10px', background: '#DBEAFE', color: '#1E40AF', padding: '2px 8px', borderRadius: '12px', fontSize: '0.8rem' }}>{r.tipo}</span>
                      <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                        Responsável: <strong>{r.responsavel_nome || 'Não informado'}</strong> | Motivo: {r.motivo || 'Nenhum'}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p style={{ color: 'var(--text-muted)' }}>Nenhum registro de saída.</p>
              )}
            </div>

            {/* Histórico de Internações */}
            <div style={{ flex: 1, marginRight: '30px' }}>
              <h4 style={{ marginBottom: '15px', color: 'var(--brand-primary)', borderBottom: '2px solid #E5E7EB', paddingBottom: '10px' }}>Histórico de Internações</h4>
              {patientHistory.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {patientHistory.map((h, i) => {
                    const start = new Date(h.admission_date);
                    const end = new Date(h.discharge_date);
                    const months = Math.max(1, Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24 * 30)));
                    return (
                      <div key={i} style={{ padding: '10px', background: '#F9FAFB', border: '1px solid #E5E7EB', borderRadius: '6px' }}>
                        <strong>{start.toLocaleDateString('pt-BR')} até {end.toLocaleDateString('pt-BR')}</strong> ({months} {months === 1 ? 'mês' : 'meses'})
                        <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: '4px' }}>Motivo: {h.discharge_type}</div>
                      </div>
                    );
                  })}
                  <div style={{ padding: '10px', background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: '6px' }}>
                    <strong>{new Date(selectedPatient.date).toLocaleDateString('pt-BR')}</strong> (Atualmente)
                  </div>
                </div>
              ) : (
                <p style={{ color: 'var(--text-muted)' }}>Nenhum histórico de internações anteriores.</p>
              )}
            </div>

            {/* Ações (Alta, Ressoc., Readmissão) */}
            <div style={{ display: 'flex', gap: '10px', flexDirection: 'column', minWidth: '200px' }}>
              <h4 style={{ marginBottom: '15px', color: 'var(--brand-primary)', borderBottom: '2px solid #E5E7EB', paddingBottom: '10px' }}>Ações Rápidas</h4>
              
              {selectedPatient.status === 'Internado' && (
                <>
                  <button className="btn" style={{ background: '#F97316' }} onClick={() => setShowResModal(true)}>Ressocialização</button>
                  <button className="btn" style={{ background: 'var(--brand-danger)' }} onClick={() => setShowAltaModal(true)}>Dar Alta</button>
                </>
              )}
              {selectedPatient.status === 'Ressocialização' && (
                <>
                  <button className="btn" style={{ background: '#3B82F6' }} onClick={handleActionRetorno}>Retorno</button>
                  <button className="btn" style={{ background: 'var(--brand-danger)' }} onClick={() => setShowAltaModal(true)}>Dar Alta</button>
                </>
              )}
              {selectedPatient.status === 'Alta' && (
                <button className="btn" style={{ background: '#10B981' }} onClick={handleActionReadmissao}>Readmissão</button>
              )}
            </div>
          </div>
        </div>

        {/* Modal Ressocialização */}
        {showResModal && (
          <div className="fade-in-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999 }}>
            <div className="scale-in-modal" style={{ background: 'white', padding: '30px', borderRadius: '12px', width: '500px', boxShadow: '0 10px 25px rgba(0,0,0,0.2)' }}>
              <h3 style={{ marginTop: 0, marginBottom: '20px', color: '#1E293B' }}>Autorizar Ressocialização</h3>
              <p style={{ color: 'var(--text-muted)', marginBottom: '20px' }}>Preencha os dados necessários para liberar o paciente para ressocialização.</p>
              
              <div className="form-group">
                <label className="form-label">Observações / Condições</label>
                <textarea 
                  className="form-input" 
                  rows={4} 
                  placeholder="Detalhes sobre a ressocialização..."
                  value={resNotes}
                  onChange={(e) => setResNotes(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '30px' }}>
                <button className="btn" style={{ background: 'white', color: 'var(--text-main)', border: '1px solid var(--border)' }} onClick={() => setShowResModal(false)}>Cancelar</button>
                <button className="btn" style={{ background: '#F97316' }} onClick={handleActionRessocializacao}>Confirmar Ressocialização</button>
              </div>
            </div>
          </div>
        )}

        {/* Modal Alta */}
        {showAltaModal && (
          <div className="fade-in-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999 }}>
            <div className="scale-in-modal" style={{ background: 'white', padding: '30px', borderRadius: '12px', width: '500px', boxShadow: '0 10px 25px rgba(0,0,0,0.2)', maxHeight: '90vh', overflowY: 'auto' }}>
              <h3 style={{ marginTop: 0, marginBottom: '20px', color: '#1E293B' }}>Gerar Documento de Alta</h3>
              <p style={{ marginBottom: '20px' }}>Paciente: <strong>{selectedPatient?.name}</strong></p>
              
              <div style={{ marginBottom: '15px' }}>
                <label className="form-label" style={{ fontWeight: 600 }}>Tipo da Alta</label>
                <select className="form-input" value={altaType} onChange={e => setAltaType(e.target.value)} style={{ width: '100%', marginTop: '5px' }}>
                  <option value="Administrativa">Alta Administrativa</option>
                  <option value="Familiar">Alta Familiar</option>
                </select>
              </div>

              <div style={{ marginBottom: '20px' }}>
                <label className="form-label" style={{ fontWeight: 600 }}>Data da Alta</label>
                <input type="date" className="form-input" value={altaDate} onChange={e => setAltaDate(e.target.value)} style={{ width: '100%', marginTop: '5px' }} />
              </div>

              <h4 style={{ margin: '20px 0 10px 0', color: '#64748B' }}>Dados da Clínica</h4>
              <div style={{ marginBottom: '10px' }}>
                <label className="form-label" style={{ fontWeight: 600 }}>Nome da Clínica</label>
                <input type="text" className="form-input" value={clinicaNome} onChange={e => { setClinicaNome(e.target.value); localStorage.setItem('clinicaNome', e.target.value); }} style={{ width: '100%', marginTop: '5px' }} />
              </div>
              <div style={{ marginBottom: '10px' }}>
                <label className="form-label" style={{ fontWeight: 600 }}>CNPJ</label>
                <input type="text" className="form-input" placeholder="00.000.000/0000-00" value={clinicaCnpj} onChange={e => { const v = formatCNPJ(e.target.value); setClinicaCnpj(v); localStorage.setItem('clinicaCnpj', v); }} style={{ width: '100%', marginTop: '5px' }} />
              </div>
              <div style={{ marginBottom: '10px' }}>
                <label className="form-label" style={{ fontWeight: 600 }}>Endereço Completo</label>
                <input type="text" className="form-input" value={clinicaEnd} onChange={e => { setClinicaEnd(e.target.value); localStorage.setItem('clinicaEnd', e.target.value); }} style={{ width: '100%', marginTop: '5px' }} />
              </div>
              <div style={{ marginBottom: '25px' }}>
                <label className="form-label" style={{ fontWeight: 600 }}>Cidade / UF</label>
                <input type="text" className="form-input" value={clinicaCidade} onChange={e => { setClinicaCidade(e.target.value); localStorage.setItem('clinicaCidade', e.target.value); }} style={{ width: '100%', marginTop: '5px' }} />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '30px' }}>
                <button className="btn" style={{ background: 'white', color: 'var(--text-main)', border: '1px solid var(--border)' }} onClick={() => setShowAltaModal(false)}>Cancelar</button>
                <button className="btn" style={{ background: 'var(--brand-danger)', display: 'flex', alignItems: 'center', gap: '8px' }} onClick={handleActionAlta}>
                  <Printer size={16} /> Salvar e Imprimir
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    )
  }

  // TELA DEDICADA DE ALTA
  if (activeAction === 'alta') {
    const altaPatients = patients.filter(p => {
      if (searchTerm) {
        return p.name.toLowerCase().includes(searchTerm.toLowerCase()) || formatId(p.id).includes(searchTerm);
      }
      return p.status === 'Internado' || p.status === 'Ressocialização';
    }).sort((a, b) => a.id - b.id);

    return (
      <div className="card" style={{ minHeight: '80vh', position: 'relative' }}>
        <button 
          onClick={() => { setActiveAction(null); setSearchTerm(''); }}
          style={{ position: 'absolute', top: '20px', right: '20px', background: 'transparent', border: 'none', fontSize: '1.5rem', cursor: 'pointer', color: 'var(--text-muted)' }}
          title="Voltar"
        >
          ✕ 
        </button>
        
        <h2 className="page-title" style={{ marginBottom: '10px' }}>Desligamento / Alta</h2>
        <p style={{ color: 'var(--text-muted)', marginBottom: '30px' }}>Selecione o paciente que está recebendo alta da unidade.</p>
        
        <div style={{ marginBottom: '30px' }}>
          <input 
            type="text" 
            className="form-input" 
            placeholder="Pesquisar paciente por nome ou prontuário..." 
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            style={{ width: '100%', padding: '12px' }}
          />
        </div>

        <table>
          <thead>
            <tr>
              <th style={{ width: '120px' }}>Prontuário</th>
              <th>Nome</th>
              <th style={{ width: '150px' }}>Status Atual</th>
              <th style={{ width: '150px' }}>Ação</th>
            </tr>
          </thead>
          <motion.tbody
            initial="hidden" animate="show"
            variants={{ hidden: {opacity:0}, show: {opacity:1, transition: {staggerChildren: 0.1}} }}
          >
            {altaPatients.map(p => (
              <motion.tr key={p.id} variants={{ hidden: {opacity:0, y: 15}, show: {opacity:1, y:0} }}>
                <td style={{ fontWeight: 'bold' }}>{formatId(p.id)}</td>
                <td>{p.name}</td>
                <td>
                  <span style={{ 
                    background: p.status === 'Internado' ? '#DEF7EC' : '#FFEDD5', 
                    color: p.status === 'Internado' ? '#03543F' : '#9A3412',
                    padding: '4px 12px', borderRadius: '20px', fontSize: '0.85rem', fontWeight: 500, display: 'inline-block'
                  }}>
                    {p.status}
                  </span>
                </td>
                <td style={{ textAlign: 'right' }}>
                  <button 
                    className="btn" 
                    style={{padding: '6px 12px', fontSize: '0.875rem', background: 'var(--brand-danger)'}}
                    onClick={() => setAltaPatientModal({ id: p.id, name: p.name })}
                  >
                    Dar Alta
                  </button>
                </td>
              </motion.tr>
            ))}
            {altaPatients.length === 0 && (
              <motion.tr><td colSpan={4} style={{textAlign: 'center', padding: '30px', color: 'var(--text-muted)'}}>Nenhum paciente encontrado.</td></motion.tr>
            )}
          </motion.tbody>
        </table>

        
        {/* Modal de Tipo de Alta */}
        {altaPatientModal && (
          <div className="fade-in-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 1000 }}>
            <motion.div
              className="card scale-in-modal"
              style={{ width: '500px', padding: '30px', maxHeight: '90vh', overflowY: 'auto' }}
              initial={{ scale: 0.8, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: "spring", damping: 25, stiffness: 300 }}
            >
              <h3 style={{ marginTop: 0, marginBottom: '20px', color: 'var(--brand-danger)' }}>Gerar Documento de Alta</h3>
              <p style={{ marginBottom: '20px' }}>
                Paciente: <strong>{altaPatientModal.name}</strong>
              </p>
              
              <div style={{ marginBottom: '15px' }}>
                <label className="form-label" style={{ fontWeight: 600 }}>Tipo da Alta</label>
                <select className="form-input" value={altaType} onChange={e => setAltaType(e.target.value)} style={{ width: '100%', marginTop: '5px' }}>
                  <option value="Administrativa">Alta Administrativa</option>
                  <option value="Familiar">Alta Familiar</option>
                </select>
              </div>

              <div style={{ marginBottom: '20px' }}>
                <label className="form-label" style={{ fontWeight: 600 }}>Data da Alta</label>
                <input type="date" className="form-input" value={altaDate} onChange={e => setAltaDate(e.target.value)} style={{ width: '100%', marginTop: '5px' }} />
              </div>

              <h4 style={{ margin: '20px 0 10px 0', color: '#64748B' }}>Dados da Clínica</h4>
              <div style={{ marginBottom: '10px' }}>
                <label className="form-label" style={{ fontWeight: 600 }}>Nome da Clínica</label>
                <input type="text" className="form-input" value={clinicaNome} onChange={e => { setClinicaNome(e.target.value); localStorage.setItem('clinicaNome', e.target.value); }} style={{ width: '100%', marginTop: '5px' }} placeholder="Ex: Clínica Nova Vida" />
              </div>
              <div style={{ marginBottom: '10px' }}>
                <label className="form-label" style={{ fontWeight: 600 }}>CNPJ</label>
                <input type="text" className="form-input" value={clinicaCnpj} onChange={e => { const v = formatCNPJ(e.target.value); setClinicaCnpj(v); localStorage.setItem('clinicaCnpj', v); }} style={{ width: '100%', marginTop: '5px' }} placeholder="00.000.000/0000-00" />
              </div>
              <div style={{ marginBottom: '10px' }}>
                <label className="form-label" style={{ fontWeight: 600 }}>Endereço Completo</label>
                <input type="text" className="form-input" value={clinicaEnd} onChange={e => { setClinicaEnd(e.target.value); localStorage.setItem('clinicaEnd', e.target.value); }} style={{ width: '100%', marginTop: '5px' }} placeholder="Rua X, 123 - Bairro" />
              </div>
              <div style={{ marginBottom: '25px' }}>
                <label className="form-label" style={{ fontWeight: 600 }}>Cidade / UF</label>
                <input type="text" className="form-input" value={clinicaCidade} onChange={e => { setClinicaCidade(e.target.value); localStorage.setItem('clinicaCidade', e.target.value); }} style={{ width: '100%', marginTop: '5px' }} placeholder="São Paulo - SP" />
              </div>

              <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
                <button 
                  className="btn" 
                  style={{ background: '#E5E7EB', color: '#374151' }}
                  onClick={() => setAltaPatientModal(null)}
                >
                  Cancelar
                </button>
                <button 
                  className="btn" 
                  style={{ background: 'var(--brand-danger)', display: 'flex', alignItems: 'center', gap: '8px' }}
                  onClick={handleActionAlta}
                >
                  <Printer size={16} /> Salvar e Imprimir
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {/* IMPRESSÃO DE ALTA (Invisível na tela, apenas CSS print) */}
        <div id="printable-report" className="print-only" style={{ display: 'none' }}>
          {(altaPatientModal || selectedPatient) && (
            (() => {
              const pModal = patients.find(p => p.id === (altaPatientModal || selectedPatient)?.id);
              const pai = pModal?.father_name;
              const mae = pModal?.mother_name;
              let renderFiliacaoPreview: React.ReactNode = null;
              if (pai && mae) renderFiliacaoPreview = <span>, filho de <strong>{pai}</strong> e <strong>{mae}</strong></span>;
              else if (mae) renderFiliacaoPreview = <span>, filho de <strong>{mae}</strong></span>;
              else if (pai) renderFiliacaoPreview = <span>, filho de <strong>{pai}</strong></span>;

              return (
            <div style={{ fontFamily: 'Times New Roman, serif', fontSize: '12pt', lineHeight: '1.5', color: '#000', padding: '1cm', textAlign: 'justify' }}>
              
              {/* CABEÇALHO TABELA */}
              <table style={{ width: '100%', borderCollapse: 'collapse', border: '2px solid black', marginBottom: '20px' }}>
                <tbody>
                  <tr>
                    <td colSpan={1} style={{ border: '1px solid black', width: '20%' }}></td>
                    <td colSpan={2} style={{ border: '1px solid black', textAlign: 'center', fontWeight: 'bold' }}>
                      INFORMAÇÃO MINISTÉRIO PÚBLICO<br/>
                      {altaType === 'Administrativa' ? 'ALTA ADMINISTRATIVA' : 'INFORMAÇÃO DE ALTA A PEDIDO DA FAMÍLIA'}
                    </td>
                  </tr>
                  <tr>
                    <td colSpan={2} style={{ border: '1px solid black', padding: '5px' }}>
                      <div style={{ fontSize: '10pt', marginBottom: '5px' }}>PROCESSO</div>
                      <div style={{ textAlign: 'center', fontWeight: 'bold' }}>ADMINISTRATIVO TERAPÊUTICO</div>
                    </td>
                    <td style={{ padding: 0, width: '30%', verticalAlign: 'top' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', height: '100%' }}>
                        <tbody>
                          <tr>
                            <td style={{ border: '1px solid black', borderTop: 'none', borderRight: 'none', padding: '5px', textAlign: 'center', width: '60%' }}>CÓDIGO</td>
                            <td style={{ border: '1px solid black', borderTop: 'none', borderRight: 'none', padding: '5px', textAlign: 'center' }}>FOLHA Nº</td>
                          </tr>
                          <tr>
                            <td style={{ border: '1px solid black', borderRight: 'none', borderBottom: 'none', padding: '5px', textAlign: 'center' }}>
                              {altaType === 'Administrativa' ? 'F.GT.AT.04.00' : 'F.GT.AT.05.00'}
                            </td>
                            <td style={{ border: '1px solid black', borderRight: 'none', borderBottom: 'none', padding: '5px', textAlign: 'center' }}>1/1</td>
                          </tr>
                        </tbody>
                      </table>
                    </td>
                  </tr>
                </tbody>
              </table>

              {/* CONTEÚDO */}
              <p style={{ marginBottom: '20px' }}>
                Ilmo. Promotor de Justiça
              </p>

              <p style={{ textIndent: '1.25cm', marginBottom: '20px' }}>
                A <strong>{clinicaNome || '_________________________'}</strong>, devidamente inscrita no <strong>{clinicaCnpj || '_________________________'}</strong> localizada na <strong>{clinicaEnd || '_________________________'}</strong>
                {altaType === 'Administrativa' 
                  ? ' vem a presença deste órgão Ministerial, sobre a Alta Administrativa do Paciente '
                  : ' vem à presença de este órgão Ministerial informar sobre o desligamento a pedido da família do Paciente '}
                <strong>{(altaPatientModal || selectedPatient)?.name}</strong> devidamente inscrito no <strong>{formatCPF(pModal?.cpf || '') || '_________________________'}</strong>{renderFiliacaoPreview}.
                {altaType === 'Administrativa' 
                  ? ' A notificação em comento encontra-se baseada na Lei 10.216/2001 em artigo 8º § 1º que diz:'
                  : ' A notificação em comento encontra-se baseada na Lei 10.216/2001 em artigo 8º § 1º que diz:'}
              </p>

              <div style={{ marginLeft: '4cm', marginBottom: '15px', textAlign: 'justify', fontSize: '10pt' }}>
                Art. 8 (...) § 1º A internação psiquiatra involuntária deverá, no prazo de setenta e duas horas, ser comunicada ao Ministério Público Estadual pelo responsável técnico do estabelecimento no qual tenha ocorrido, devendo esse mesmo procedimento ser adotado quando da respectiva alta.
              </div>

              <p style={{ textIndent: '1.25cm', marginBottom: '20px' }}>
                {altaType === 'Administrativa'
                  ? `A referida Alta emitida pela ${clinicaNome || '_________________________'}, no dia ${altaDate ? new Date(altaDate).toLocaleDateString('pt-BR', {timeZone: 'UTC'}) : '___/___/____'}, ou seja, encontra-se de Alta Administrativa desde esta data.`
                  : `A referida Alta foi solicitada pela família, no dia ${altaDate ? new Date(altaDate).toLocaleDateString('pt-BR', {timeZone: 'UTC'}) : '___/___/____'}, ou seja, encontra-se de Alta desde esta data.`}
              </p>

              <p style={{ textIndent: '1.25cm', marginBottom: '30px' }}>
                {altaType === 'Administrativa'
                  ? 'Assim notifica sobre a presente Alta Administrativa para os fins de direito, em cumprimento ao disposto legal.'
                  : 'Assim notifica sobre o presente desligamento a pedido da família para os fins de direito, em cumprimento ao disposto legal.'}
              </p>

              <p style={{ textAlign: 'center', marginBottom: '40px', fontWeight: 'bold' }}>
                {clinicaCidade || '_________________________'}, {altaDate ? new Date(altaDate).toLocaleDateString('pt-BR', {timeZone: 'UTC', day: '2-digit', month: 'long', year: 'numeric'}) : '___ de ____________ de ____'}
              </p>

              <div style={{ textAlign: 'center', marginTop: '40px' }}>
                <p style={{ margin: '0 0 5px 0' }}>_________________________________________________________</p>
                <p style={{ margin: 0, fontWeight: 'bold' }}>
                  {altaType === 'Administrativa' ? 'ADMINISTRATIVO/DIREÇÃO' : 'Familiar'}
                </p>
              </div>

            </div>
              );
            })()
          )}
        </div>


      </div>
    )
  }

  // TELA DEDICADA DE ADMISSÃO / EDIÇÃO
  if (activeAction === 'admissao' || activeAction === 'editar') {
    const profilePhoto = photos.find(p => p.type === 'profile');
    const galleryPhotos = photos.filter(p => p.type === 'gallery');

    return (
      <div className="card" style={{ minHeight: '80vh', position: 'relative' }}>
        <button 
          onClick={handleCloseForm}
          style={{ position: 'absolute', top: '20px', right: '20px', background: 'transparent', border: 'none', fontSize: '1.5rem', cursor: 'pointer', color: 'var(--text-muted)' }}
          title="Cancelar"
        >
          ✕ 
        </button>
        
        <h2 className="page-title" style={{ marginBottom: '30px' }}>
          {activeAction === 'editar' ? 'Editar Dados e Galeria do Paciente' : 'Nova Ficha de Admissão'}
        </h2>

        {activeAction === 'editar' && (
          <div style={{ marginBottom: '40px', background: '#F9FAFB', padding: '30px', borderRadius: '8px', border: '1px solid var(--border)' }}>
            <h4 style={{ marginBottom: '30px', color: 'var(--brand-primary)', borderBottom: '2px solid #E5E7EB', paddingBottom: '10px' }}>Área de Fotos e Evolução do paciente</h4>
            
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 3fr', gap: '30px' }}>
              {/* Foto de Perfil */}
              <div>
                <h5 style={{ marginBottom: '10px' }}>Foto de Perfil (Admissão)</h5>
                <div style={{ width: '100%', aspectRatio: '1/1', background: '#E5E7EB', borderRadius: '8px', overflow: 'hidden', position: 'relative', border: '1px solid #D1D5DB' }}>
                  {profilePhoto && profilePhoto.base64 ? (
                    <img src={profilePhoto.base64} alt="Perfil" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: '#9CA3AF' }}>Sem Foto</div>
                  )}
                  <label style={{ position: 'absolute', bottom: 0, left: 0, right: 0, background: 'rgba(0,0,0,0.6)', color: 'white', textAlign: 'center', padding: '8px', cursor: 'pointer', fontSize: '0.85rem' }}>
                    Alterar Foto
                    <input type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => handlePhotoUpload(e, 'profile')} />
                  </label>
                </div>
              </div>

              {/* Mini-Galeria */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                  <h5 style={{ margin: 0 }}>Galeria de Progressão (Depois)</h5>
                  <label className="btn" style={{ background: 'var(--brand-primary)', color: 'white', cursor: 'pointer', fontSize: '0.85rem', padding: '6px 12px' }}>
                    + Adicionar Foto
                    <input type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => handlePhotoUpload(e, 'gallery')} />
                  </label>
                </div>
                
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: '15px' }}>
                  {galleryPhotos.map((photo, index) => (
                    <div key={photo.id || index} style={{ width: '100%', aspectRatio: '1/1', background: '#E5E7EB', borderRadius: '8px', overflow: 'hidden', border: '1px solid #D1D5DB' }}>
                      {photo.base64 ? (
                        <img src={photo.base64} alt="Progresso" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      ) : (
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>Erro</div>
                      )}
                    </div>
                  ))}
                  {galleryPhotos.length === 0 && (
                    <div style={{ gridColumn: '1 / -1', padding: '30px', textAlign: 'center', color: '#9CA3AF', background: 'white', borderRadius: '8px', border: '1px dashed #D1D5DB' }}>
                      Nenhuma foto de progressão adicionada ainda.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
        
        <form onSubmit={handleAdd}>
          <div style={{ marginBottom: '30px' }}>
            <h4 style={{ marginBottom: '15px', color: 'var(--brand-primary)', borderBottom: '2px solid #E5E7EB', paddingBottom: '10px' }}>1. Dados Pessoais do Paciente</h4>
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: '20px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
                <div className="form-group">
                  <label className="form-label">Nome Completo <ReqStar /></label>
                  <input className="form-input" style={getErrorStyle(name)} value={name} onChange={e => setName(e.target.value)} placeholder="Nome do paciente" />
                </div>
                
                <div className="form-group">
                  <label className="form-label">Data de Nascimento</label>
                  <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                    <input className="form-input" type="text" placeholder="DD/MM/AAAA" value={birthDate} onChange={e => {
                      let val = e.target.value.replace(/\D/g, '');
                      if (val.length > 2) val = val.substring(0, 2) + '/' + val.substring(2);
                      if (val.length > 5) val = val.substring(0, 5) + '/' + val.substring(5, 9);
                      setBirthDate(val);
                    }} />
                    {birthDate && birthDate.length === 10 && (
                      <span style={{ whiteSpace: 'nowrap', color: 'var(--text-muted)' }}>
                        ({Math.floor((new Date().getTime() - new Date(birthDate.split('/').reverse().join('-')).getTime()) / 31557600000)} anos)
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div>
                <label className="form-label">CPF <ReqStar /></label>
                <input type="text" className="form-input" style={getErrorStyle(cpf)} placeholder="000.000.000-00" value={cpf} onChange={e => handleCpfChange(e.target.value, false)} />
              </div>
              <div>
                <label className="form-label">RG</label>
                <input type="text" className="form-input" placeholder="00.000.000-0" value={rg} onChange={e => setRg(formatRG(e.target.value))} />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px', marginTop: '15px' }}>
              <div className="form-group">
                <label className="form-label">Nome da Mãe</label>
                <input type="text" className="form-input" value={motherName} onChange={e => setMotherName(e.target.value)} placeholder="Nome da mãe do paciente" />
              </div>
              <div className="form-group">
                <label className="form-label">Nome do Pai</label>
                <input type="text" className="form-input" value={fatherName} onChange={e => setFatherName(e.target.value)} placeholder="Nome do pai do paciente" />
              </div>
            </div>
            
            <h4 style={{ marginTop: '20px', marginBottom: '15px', color: 'var(--brand-primary)', borderBottom: '2px solid #E5E7EB', paddingBottom: '10px' }}>2. Endereço do Paciente</h4>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 3fr 1fr 2fr', gap: '20px' }}>
              <div>
                <label className="form-label">CEP</label>
                <input type="text" className="form-input" placeholder="00000-000" value={patientCep} onChange={e => handleCepChange(e.target.value, false)} />
              </div>
              <div>
                <label className="form-label">Rua</label>
                <input type="text" className="form-input" value={patientStreet} onChange={e => setPatientStreet(e.target.value)} />
              </div>
              <div>
                <label className="form-label">Número</label>
                <input type="text" className="form-input" value={patientNumber} onChange={e => setPatientNumber(e.target.value)} />
              </div>
              <div>
                <label className="form-label">Bairro</label>
                <input type="text" className="form-input" value={patientNeighborhood} onChange={e => setPatientNeighborhood(e.target.value)} />
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: '20px', marginTop: '15px' }}>
              <div>
                <label className="form-label">Cidade</label>
                <input type="text" className="form-input" value={patientCity} onChange={e => setPatientCity(e.target.value)} />
              </div>
              <div>
                <label className="form-label">Estado (UF)</label>
                <input type="text" className="form-input" value={patientState} onChange={e => setPatientState(e.target.value)} />
              </div>
              <div>
                <label className="form-label">Status Inicial</label>
                <select className="form-input" value={status} onChange={e => setStatus(e.target.value)}>
                  <option value="Internado">Internado</option>
                  <option value="Ressocialização">Ressocialização</option>
                </select>
              </div>
            </div>
          </div>

          <div style={{ marginBottom: '40px' }}>
            <h4 style={{ marginBottom: '15px', color: 'var(--brand-primary)', borderBottom: '2px solid #E5E7EB', paddingBottom: '10px' }}>3. Dados Pessoais do Responsável</h4>
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: '20px' }}>
              <div>
                <label className="form-label">Nome Completo <ReqStar /></label>
                <input type="text" className="form-input" style={getErrorStyle(respName)} value={respName} onChange={e => setRespName(e.target.value)} />
              </div>
              <div>
                <label className="form-label">CPF <ReqStar /></label>
                <input type="text" className="form-input" style={getErrorStyle(respCpf)} placeholder="000.000.000-00" value={respCpf} onChange={e => handleCpfChange(e.target.value, true)} />
              </div>
              <div>
                <label className="form-label">RG</label>
                <input type="text" className="form-input" placeholder="00.000.000-0" value={respRg} onChange={e => setRespRg(formatRG(e.target.value))} />
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 2fr', gap: '20px', marginTop: '15px' }}>
              <div>
                <label className="form-label">Telefone (Celular com DDD) <ReqStar /></label>
                <input type="text" className="form-input" style={getErrorStyle(respPhone)} placeholder="(00) 00000-0000" value={respPhone} onChange={e => setRespPhone(formatPhone(e.target.value))} />
              </div>
              <div>
                <label className="form-label">Telefone Fixo (Opcional)</label>
                <input type="text" className="form-input" placeholder="(00) 0000-0000" value={respPhoneFixed} onChange={e => setRespPhoneFixed(formatPhone(e.target.value))} />
              </div>
              <div></div>
            </div>

            <h4 style={{ marginTop: '20px', marginBottom: '15px', color: 'var(--brand-primary)', borderBottom: '2px solid #E5E7EB', paddingBottom: '10px' }}>4. Endereço do Responsável</h4>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 3fr 1fr 2fr', gap: '20px' }}>
              <div>
                <label className="form-label">CEP</label>
                <input type="text" className="form-input" placeholder="00000-000" value={respCep} onChange={e => handleCepChange(e.target.value, true)} />
              </div>
              <div>
                <label className="form-label">Rua <ReqStar /></label>
                <input type="text" className="form-input" style={getErrorStyle(respStreet)} value={respStreet} onChange={e => setRespStreet(e.target.value)} />
              </div>
              <div>
                <label className="form-label">Número <ReqStar /></label>
                <input type="text" className="form-input" style={getErrorStyle(respNumber)} value={respNumber} onChange={e => setRespNumber(e.target.value)} />
              </div>
              <div>
                <label className="form-label">Bairro <ReqStar /></label>
                <input type="text" className="form-input" style={getErrorStyle(respNeighborhood)} value={respNeighborhood} onChange={e => setRespNeighborhood(e.target.value)} />
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: '20px', marginTop: '15px' }}>
              <div>
                <label className="form-label">Cidade <ReqStar /></label>
                <input type="text" className="form-input" style={getErrorStyle(respCity)} value={respCity} onChange={e => setRespCity(e.target.value)} />
              </div>
              <div>
                <label className="form-label">Estado (UF) <ReqStar /></label>
                <input type="text" className="form-input" style={getErrorStyle(respState)} value={respState} onChange={e => setRespState(e.target.value)} />
              </div>
              <div></div>
            </div>

            <h4 style={{ marginTop: '20px', marginBottom: '15px', color: 'var(--brand-primary)', borderBottom: '2px solid #E5E7EB', paddingBottom: '10px' }}>5. Modalidade de Internação</h4>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '20px' }}>
              <div>
                <label className="form-label">Modalidade <ReqStar /></label>
                <select className="form-input" value={modality} onChange={e => {
                  setModality(e.target.value);
                  if (e.target.value === 'Particular') {
                    setHealthPlan('');
                    setHealthPlanCard('');
                    setHealthPlanValidity('');
                  }
                }}>
                  <option value="Particular">Particular</option>
                  <option value="Plano de Saúde">Plano de Saúde</option>
                </select>
              </div>
              {modality === 'Plano de Saúde' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <label className="form-label">Nome do Plano de Saúde <ReqStar /></label>
                    <input type="text" className="form-input" style={getErrorStyle(healthPlan)} placeholder="Ex: Unimed, Bradesco..." value={healthPlan} onChange={e => setHealthPlan(e.target.value)} />
                  </div>
                  <div>
                    <label className="form-label">Número da Carteirinha</label>
                    <input type="text" className="form-input" placeholder="Opcional" value={healthPlanCard} onChange={e => setHealthPlanCard(e.target.value)} />
                  </div>
                  <div>
                    <label className="form-label">Vigência (Validade)</label>
                    <input type="text" className="form-input" placeholder="MM/AAAA (ex: 12/2030)" value={healthPlanValidity} onChange={e => { let v = e.target.value.replace(/\D/g, '').substring(0, 6); if (v.length > 2) v = v.substring(0, 2) + '/' + v.substring(2); setHealthPlanValidity(v); }} />
                  </div>
                  {activeAction === 'editar' && (
                    <div style={{ gridColumn: '1 / -1', marginTop: '10px' }}>
                      <label className="form-label">Foto da Carteirinha (Frente e Verso/Opcional)</label>
                      <label className="btn" style={{ background: 'var(--brand-primary)', color: 'white', cursor: 'pointer', display: 'inline-block', padding: '8px 16px', fontSize: '0.9rem' }}>
                        + Anexar Foto da Carteirinha
                        <input type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => handlePhotoUpload(e, 'health_card')} />
                      </label>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
          
          {attemptedSave && (!name || !cpf || !respName || !respCpf || !respPhone || !respStreet || !respNumber || !respNeighborhood || !respCity || !respState || (modality === 'Plano de Saúde' && !healthPlan)) && (
            <div style={{ padding: '10px 15px', background: '#FEF9C3', color: '#854D0E', borderRadius: '8px', marginBottom: '30px', border: '1px solid #FEF08A' }}>
              <strong>Atenção:</strong> Por favor, preencha todos os campos obrigatórios marcados em amarelo antes de salvar.
            </div>
          )}
          
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '15px', marginTop: '20px' }}>
            <button type="button" className="btn" style={{ background: '#E5E7EB', color: '#374151' }} onClick={handleCloseForm}>
              Cancelar
            </button>
            <button type="submit" className="btn" style={{ background: 'var(--brand-primary)' }}>
              {activeAction === 'editar' ? 'Salvar Alterações' : 'Salvar Registro do Paciente'}
            </button>
          </div>
        </form>
      </div>
    )
  }

    const totalInternados = patients.filter(p => p.status === 'Internado').length;
    const totalRessocializacao = patients.filter(p => p.status === 'Ressocialização').length;
    const totalAltas = patients.filter(p => p.status === 'Alta').length;

    const filteredPatientsList = patients.filter(p => {
      const matchesSearch = p.name.toLowerCase().includes(searchTerm.toLowerCase()) || formatId(p.id).includes(searchTerm);
      const matchesTreatment = treatmentFilter === 'Todos' || p.treatment_type === treatmentFilter;
      const matchesStatus = searchTerm ? true : p.status !== 'Alta';
      return matchesSearch && matchesTreatment && matchesStatus;
    }).sort((a, b) => {
      if (sortConfig.direction === 'asc') {
        return a[sortConfig.key] > b[sortConfig.key] ? 1 : -1;
      }
      return a[sortConfig.key] < b[sortConfig.key] ? 1 : -1;
    });

  // TELA PRINCIPAL (LISTAGEM)
  return (
    <div className="card">
      <h2 className="page-title">Administrativo</h2>
      
      {/* Dashboard Analytics */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '20px', marginBottom: '30px' }}>
        <div style={{ background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: '8px', padding: '30px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <p style={{ margin: 0, color: '#1D4ED8', fontWeight: 600, fontSize: '0.9rem' }}>Pacientes Internados</p>
            <h2 style={{ margin: '5px 0 0 0', color: '#1E3A8A', fontSize: '2rem' }}>{totalInternados}</h2>
          </div>
          <Users size={32} color="#3B82F6" />
        </div>
        <div style={{ background: '#FEF3C7', border: '1px solid #FDE68A', borderRadius: '8px', padding: '30px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <p style={{ margin: 0, color: '#B45309', fontWeight: 600, fontSize: '0.9rem' }}>Em Ressocialização</p>
            <h2 style={{ margin: '5px 0 0 0', color: '#92400E', fontSize: '2rem' }}>{totalRessocializacao}</h2>
          </div>
          <Activity size={32} color="#F59E0B" />
        </div>
        <div style={{ background: '#F0FDF4', border: '1px solid #BBF7D0', borderRadius: '8px', padding: '30px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <p style={{ margin: 0, color: '#15803D', fontWeight: 600, fontSize: '0.9rem' }}>Altas Concedidas</p>
            <h2 style={{ margin: '5px 0 0 0', color: '#166534', fontSize: '2rem' }}>{totalAltas}</h2>
          </div>
          <CheckCircle size={32} color="#22C55E" />
        </div>
      </div>
      


      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '10px', marginBottom: '15px' }}>
        <h3 style={{ margin: 0 }}>Base de dados</h3>
        
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          <div style={{ display: 'flex', background: '#F3F4F6', padding: '4px', borderRadius: '8px', gap: '4px' }}>
            {['Todos', 'Adicção', 'Transtorno Mental'].map(f => (
              <button 
                key={f}
                className="btn"
                style={{ 
                  background: treatmentFilter === f ? 'white' : 'transparent', 
                  color: treatmentFilter === f ? '#111827' : '#6B7280',
                  boxShadow: treatmentFilter === f ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                  border: 'none',
                  padding: '6px 12px',
                  fontSize: '0.85rem'
                }}
                onClick={() => setTreatmentFilter(f as any)}
              >
                {f}
              </button>
            ))}
          </div>
          
          <input 
            type="text" 
            className="form-input" 
            placeholder="Pesquisar por nome ou prontuário (ex: 001)..." 
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            style={{ width: '280px', padding: '8px 12px' }}
          />
          <button
            className="btn"
            onClick={() => setActiveAction('nova-internacao')}
            style={{ padding: '8px 16px', background: '#10B981', color: 'white', display: 'flex', alignItems: 'center', gap: '8px' }}
          >
            <BedDouble size={18} /> Nova Admissão
          </button>
        </div>
      </div>
      
      <table className="saas-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem', textAlign: 'left' }}>
        <thead>
          <tr>
            <th style={{ width: '120px', cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSort('id')} title="Ordenar por Prontuário">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span>Prontuário</span>
                <span style={{ width: '20px', textAlign: 'center' }}>{getSortIndicator('id')}</span>
              </div>
            </th>
            <th style={{ width: '48px' }}></th>
            <th style={{ width: '100%' }}>Nome</th>
            <th style={{ width: '100px', textAlign: 'center' }}>Acessar</th>
            <th style={{ width: '150px', cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSort('modality')} title="Ordenar por Modalidade/Plano">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span>Modalidade</span>
                <span style={{ width: '20px', textAlign: 'center' }}>{getSortIndicator('modality')}</span>
              </div>
            </th>
            <th style={{ width: '150px', cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSort('status')} title="Ordenar por Status">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span>Status</span>
                <span style={{ width: '20px', textAlign: 'center' }}>{getSortIndicator('status')}</span>
              </div>
            </th>
            <th style={{ width: '100px', textAlign: 'right' }}>Ações</th>
          </tr>
        </thead>
        <tbody>
          {filteredPatientsList.map(p => (
            <tr key={p.id}>
              <td style={{ fontWeight: 'bold' }}>{formatId(p.id)}</td>
              <td><Avatar src={patientThumbnails[p.id]} name={p.name} size={32} /></td>
              <td>{p.name}</td>
              <td style={{ textAlign: 'center' }}>
                <button 
                  className="btn" 
                  style={{ background: 'transparent', color: '#3B82F6', border: 'none', padding: '5px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                  onClick={() => { setSelectedPatient(p); setActiveAction('perfil'); fetchPhotos(p.id); fetchHistory(p.id); fetchRessoc(p.id); }}
                  title="Ver Perfil"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="11" cy="11" r="8"></circle>
                    <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                  </svg>
                </button>
              </td>
              <td>
                <span style={{ 
                  background: p.modality === 'Plano de Saúde' ? '#FFFFFF' : '#3B82F6', 
                  color: p.modality === 'Plano de Saúde' ? '#374151' : '#FFFFFF',
                  border: p.modality === 'Plano de Saúde' ? '1px solid #D1D5DB' : 'none',
                  padding: '4px 12px', borderRadius: '20px', fontSize: '0.85rem', fontWeight: 500, display: 'inline-block',
                  textAlign: 'center', minWidth: '80px'
                }}>
                  {p.modality === 'Plano de Saúde' ? (p.health_plan || 'Plano') : (p.modality || 'Particular')}
                </span>
              </td>
              <td>
                <span style={{ 
                  background: p.status === 'Internado' ? '#DEF7EC' : (p.status === 'Ressocialização' ? '#FFEDD5' : (p.status === 'Alta' ? '#FEE2E2' : '#E5E7EB')), 
                  color: p.status === 'Internado' ? '#03543F' : (p.status === 'Ressocialização' ? '#9A3412' : (p.status === 'Alta' ? '#DC2626' : '#374151')),
                  padding: '4px 12px', borderRadius: '20px', fontSize: '0.85rem', fontWeight: 500, display: 'inline-block'
                }}>
                  {p.status}
                </span>
              </td>
              <td style={{ textAlign: 'right' }}>
                <button 
                  className="btn" 
                  style={{padding: '6px 12px', fontSize: '0.875rem', background: '#F3F4F6', color: 'var(--text-main)'}}
                  onClick={() => handleEditClick(p)}
                >
                  Editar
                </button>
              </td>
            </tr>
          ))}
          {visiblePatients.length === 0 && (
            <tr><td colSpan={6} style={{textAlign: 'center', padding: '30px', color: 'var(--text-muted)'}}>Nenhum paciente encontrado.</td></tr>
          )}
        </tbody>
      </table>

      <div style={{ marginTop: '30px' }}>
        <MatriciamentoArchive />
      </div>
    
    </div>
  )
}

const MedicoWrapper = () => {
  return <Medico getIpc={getIpc} />;
}


// Grade de Aprazamento Institucional: a clínica opera com apenas 3 horários
// fixos por dia — 09:00, 14:00 e 20:00. Frequências mais curtas ocupam mais
// desses 3 horários (nunca horários soltos como 08:00/22:00); frequência 0
// (ou ausente) é "Se Necessário" (PRN), sem horário fixo.
const GRADE_APRAZAMENTO = ['09:00', '14:00', '20:00'];
const horariosParaFrequencia = (frequenciaHoras: number): string[] => {
  if (!frequenciaHoras || frequenciaHoras <= 0) return ['PRN'];
  if (frequenciaHoras <= 8) return GRADE_APRAZAMENTO;
  if (frequenciaHoras <= 12) return ['09:00', '20:00'];
  return ['09:00'];
};

const Enfermagem = () => {
  const location = useLocation();
  const { addToast } = useToast();
  const [activeScreen, setActiveScreen] = useState<string | null>(null);

  useEffect(() => {
    if (location.state && (location.state as any).reset) {
      setActiveScreen(null);
    }
  }, [location.state]);
  const [patients, setPatients] = useState<any[]>([]);
  const [isPrinting, setIsPrinting] = useState(false);
  const [vitalsToday, setVitalsToday] = useState<any[]>([]);
  
  const [selectedMedPatient, setSelectedMedPatient] = useState<any>(null);
  const [prescricoes, setPrescricoes] = useState<any[]>([]);
  const [selectedProntuarioPatient, setSelectedProntuarioPatient] = useState<any>(null);
  // Saldo dinâmico da Farmácia (farm_produtos), por nome de medicamento em
  // minúsculas — usado só pra bloquear o botão "Administrar" quando zerado.
  const [farmSaldoPorMedicamento, setFarmSaldoPorMedicamento] = useState<Record<string, number>>({});

  const [refusalPrompt, setRefusalPrompt] = useState<{itemId: number, horario: string} | null>(null);
  const [refusalReason, setRefusalReason] = useState('');

  const fetchFarmSaldos = async () => {
    const ipc = getIpc();
    if (!ipc) return;
    try {
      const data = await ipc.invoke('get-farm-produtos');
      const map: Record<string, number> = {};
      (data || []).forEach((p: any) => { map[String(p.nome_medicamento).trim().toLowerCase()] = p.saldo_atual; });
      setFarmSaldoPorMedicamento(map);
    } catch (err) {
      console.error('Erro ao buscar saldos da Farmácia:', err);
    }
  };

  // Prescrição nova (Médico) ou checagem de outro terminal de Enfermagem
  // atualizam a grade de aprazamento aberta na hora, sem precisar de F5.
  useRealtimeRefetch('MEDICO', () => { if (selectedMedPatient) fetchMedications(selectedMedPatient.id); });
  useRealtimeRefetch('ENFERMAGEM', () => { if (selectedMedPatient) fetchMedications(selectedMedPatient.id); });
  useRealtimeRefetch('FARMACIA', fetchFarmSaldos);
  
  // Notice Board State
  const [notices, setNotices] = useState<any[]>([]);
  const [showNoticeModal, setShowNoticeModal] = useState(false);
  const [newNoticeContent, setNewNoticeContent] = useState('');
  const [newNoticeColor, setNewNoticeColor] = useState('#FEF08A'); // yellow default
  const [noticeToDelete, setNoticeToDelete] = useState<number | null>(null);
  
  const todayStr = new Date().toISOString().split('T')[0];
  const [vitalsDate, setVitalsDate] = useState<string>(todayStr);
  const [medDate, setMedDate] = useState<string>(todayStr);
  const isPastDate = vitalsDate < todayStr;

  // Contagens reais dos badges do dashboard (substitui os números fixos/fake)
  const [badges, setBadges] = useState<{ pacientes: number; sinais: number; alertas: number }>({ pacientes: 0, sinais: 0, alertas: 0 });

  const fetchBadges = async () => {
    const ipc = getIpc();
    if (ipc) {
      try {
        const b = await ipc.invoke('get-enfermagem-badges', { date: todayStr });
        setBadges({ pacientes: b?.pacientes || 0, sinais: b?.sinais || 0, alertas: b?.alertas || 0 });
      } catch (err) {
        console.error("Erro ao buscar contadores da enfermagem:", err);
      }
    }
  };

  const fetchPatients = async () => {
    const ipc = getIpc();
    if (ipc) {
      try {
        const data = await ipc.invoke('get-all-patients');
        // Apenas pacientes internados ou em ressocialização, ordenados por prontuário (id crescente)
        const filtered = data.filter((p: any) => p.status === 'Internado' || p.status === 'Ressocialização');
        setPatients(filtered.sort((a: any, b: any) => a.id - b.id));
      } catch (err) {
        console.error("Erro ao buscar pacientes na enfermagem:", err);
      }
    }
  };

  const fetchNotices = async () => {
    const ipc = getIpc();
    if (ipc) {
      try {
        const data = await ipc.invoke('get-notices');
        setNotices(data);
      } catch (err) {
        console.error(err);
      }
    }
  };

  const handleAddNotice = async () => {
    if (!newNoticeContent.trim()) return;
    const ipc = getIpc();
    if (ipc) {
      try {
        const loginInfo = "Enf. Plantonista";
        const author = `${loginInfo}`; 
        await ipc.invoke('add-notice', {
          content: newNoticeContent,
          color: newNoticeColor,
          author: author
        });
        setNewNoticeContent('');
        setNewNoticeColor('#FEF08A');
        setShowNoticeModal(false);
        fetchNotices();
      } catch (err) {
        console.error(err);
      }
    }
  };

  const handleDeleteNotice = async (id: number) => {
    const ipc = getIpc();
    if (ipc) {
      try {
        await ipc.invoke('delete-notice', id);
        fetchNotices();
      } catch (err) {
        console.error(err);
      }
    }
  };

  const fetchVitals = async (date: string) => {
    const ipc = getIpc();
    if (ipc) {
      try {
        const data = await ipc.invoke('get-vitals', date);
        setVitalsToday(data);
      } catch (err) {
        console.error("Erro ao buscar sinais vitais:", err);
      }
    }
  };

  const fetchMedications = async (patientId: number) => {
    const ipc = getIpc();
    if (ipc) {
      try {
        const data = await ipc.invoke('clin-get-prescricoes', patientId);
        setPrescricoes(data || []);
        fetchFarmSaldos();
      } catch (err) {
        console.error("Erro ao buscar medicações:", err);
      }
    }
  };

  const handleAdminister = async (itemId: number, horario: string, status: 'Administrado' | 'Recusado', observacao: string = '') => {
    const ipc = getIpc();
    if (ipc && selectedMedPatient) {
      try {
        await ipc.invoke('enf-registrar-checagem', {
          prescricao_item_id: itemId,
          status_checagem: status,
          horario_grade: horario,
          data_referencia: medDate,
          observacao,
        });
        fetchMedications(selectedMedPatient.id);
        addToast(status === 'Administrado' ? "Medicação confirmada." : "Recusa registrada.", status === 'Administrado' ? 'success' : 'error');
      } catch (err: any) {
        console.error(err);
        addToast(`Erro ao registrar checagem: ${err?.message || err}`, "error");
      }
    }
  };

  useEffect(() => {
    if (activeScreen === null || activeScreen === 'pacientes' || activeScreen === 'sinais' || activeScreen === 'medicacoes' || activeScreen === 'prontuarios') {
      fetchPatients();
      if (activeScreen === 'sinais') fetchVitals(vitalsDate);
      if (activeScreen === null) {
        fetchNotices();
        fetchBadges();
      }
    }
  }, [activeScreen, vitalsDate]);

  useEffect(() => {
    if ((activeScreen === 'pacientes' || activeScreen === 'sinais') && isPrinting) {
      const style = document.createElement('style');
      style.id = 'print-landscape-style';
      style.innerHTML = `@media print { @page { size: A4 landscape !important; margin: 10mm; } }`;
      document.head.appendChild(style);
      return () => {
        const el = document.getElementById('print-landscape-style');
        if (el) el.remove();
      };
    }
  }, [activeScreen, isPrinting]);

  const handlePrint = () => {
    setIsPrinting(true);
    setTimeout(() => {
      window.print();
      setIsPrinting(false);
    }, 200);
  };

  const formatId = (id: number) => String(id).padStart(3, '0');
  
  const formatDate = (dateStr: string) => {
    if (!dateStr) return '';
    const [year, month, day] = dateStr.split('-');
    return `${day}/${month}/${year}`;
  };
const getPatientVitals = (patientId: number) => {
    return vitalsToday.find(v => v.patient_id === patientId) || {
      patient_id: patientId, date: vitalsDate,
      manha_pa: '', manha_o2: '', manha_bpm: '', manha_temp: '', manha_hgt: '',
      tarde_pa: '', tarde_o2: '', tarde_bpm: '', tarde_temp: '', tarde_hgt: '',
      noite_pa: '', noite_o2: '', noite_bpm: '', noite_temp: '', noite_hgt: '',
      finalized: 0
    };
  };

  const updateVitalField = (patientId: number, shift: string, field: string, value: string) => {
    if (isPastDate) return;
    const existing = getPatientVitals(patientId);
    if (existing.finalized === 1) return;
    
    const updated = { ...existing, [`${shift}_${field}`]: value };
    setVitalsToday(prev => {
      const filtered = prev.filter(v => v.patient_id !== patientId);
      return [...filtered, updated];
    });
  };

  const handleBlurVitalField = (patientId: number, shift: string, field: string) => {
    if (isPastDate) return;
    const existing = getPatientVitals(patientId);
    if (existing.finalized === 1) return;

    let value = existing[`${shift}_${field}`] || '';
    if (value && value.toLowerCase() !== 'recusa') {
      let raw = value.replace(/[^\d.,xX/]/g, '').trim();
      if (raw) {
        if (field === 'o2' && !value.includes('%')) value = `${raw}%`;
        if (field === 'temp' && !value.includes('º')) value = `${raw.replace('.', ',')}º`;
        if (field === 'bpm' && !value.toLowerCase().includes('bpm')) value = `${raw} bpm`;
        if (field === 'pa') value = raw.toUpperCase().replace('/', 'X');
      }
    }

    const updated = { ...existing, [`${shift}_${field}`]: value };

    // Atualiza state formatado
    setVitalsToday(prev => {
      const filtered = prev.filter(v => v.patient_id !== patientId);
      return [...filtered, updated];
    });

    // Salva no DB
    const ipc = getIpc();
    if (ipc) {
      ipc.invoke('save-vitals', {
        patient_id: patientId,
        date: vitalsDate,
        shift: shift,
        pa: updated[`${shift}_pa`],
        o2: updated[`${shift}_o2`],
        bpm: updated[`${shift}_bpm`],
        temp: updated[`${shift}_temp`],
        hgt: updated[`${shift}_hgt`]
      });
    }
  };

  const getRiskStyle = (field: string, value: string) => {
    if (!value || value.toLowerCase() === 'recusa') return {};
    let raw = value.replace(/[^\d.,xX/]/g, '').trim();
    if (!raw) return {};
    
    if (field === 'temp') {
      let tempNum = parseFloat(raw.replace(',', '.'));
      if (tempNum >= 37.8) return { color: '#DC2626', background: '#FEE2E2', fontWeight: 'bold' };
      if (tempNum <= 35.0) return { color: '#2563EB', background: '#DBEAFE', fontWeight: 'bold' };
    }
    if (field === 'o2') {
      let o2Num = parseInt(raw);
      if (o2Num < 92) return { color: '#DC2626', background: '#FEE2E2', fontWeight: 'bold' };
    }
    if (field === 'pa') {
      let parts = raw.toUpperCase().split('X');
      if (parts.length === 2) {
        let sys = parseInt(parts[0]);
        let dia = parseInt(parts[1]);
        if (sys >= 140 || dia >= 90) return { color: '#DC2626', background: '#FEE2E2', fontWeight: 'bold' };
        if (sys <= 90 || dia <= 60) return { color: '#D97706', background: '#FEF3C7', fontWeight: 'bold' };
      }
    }
    if (field === 'hgt') {
      let hgtNum = parseInt(raw);
      if (hgtNum < 70) return { color: '#2563EB', background: '#DBEAFE', fontWeight: 'bold' };
      if (hgtNum > 200) return { color: '#DC2626', background: '#FEE2E2', fontWeight: 'bold' };
    }
    return {};
  };

  const handleFinalizeVitals = async (patientId: number) => {
    if (isPastDate) return;
    const ipc = getIpc();
    if (ipc) {
      try {
        await ipc.invoke('finalize-vitals', { patient_id: patientId, date: vitalsDate });
        addToast("Aferições finalizadas com sucesso!", "success");
        fetchVitals(vitalsDate);
      } catch(err) {
        console.error(err);
        addToast("Erro ao finalizar.", "error");
      }
    }
  };

  const isFinalizable = (vitals: any, patient: any) => {
    const baseOk = !!(
      vitals.manha_pa && vitals.manha_o2 && vitals.manha_bpm && vitals.manha_temp &&
      vitals.tarde_pa && vitals.tarde_o2 && vitals.tarde_bpm && vitals.tarde_temp &&
      vitals.noite_pa && vitals.noite_o2 && vitals.noite_bpm && vitals.noite_temp
    );
    const isDiab = patient.comorbidities?.toLowerCase().includes('diabet');
    if (isDiab) {
      return baseOk && !!(vitals.manha_hgt && vitals.tarde_hgt && vitals.noite_hgt);
    }
    return baseOk;
  };

  // Badges ligados em dados reais; onde não há métrica barata/clara, fica 0 (badge some)
  const col1 = [
    { id: 'pacientes', title: 'Lista de Pacientes', icon: <Users size={24} />, count: badges.pacientes, color: '#6366F1' },
    { id: 'sinais', title: 'Sinais Vitais', icon: <Thermometer size={24} />, count: badges.sinais, color: '#3B82F6' },
    { id: 'medicacoes', title: 'Medicações', icon: <Pill size={24} />, count: 0, color: '#EF4444' },
    { id: 'tricotomia', title: 'Tricotomia', icon: <Scissors size={24} />, count: 0, color: '#EC4899' },
    { id: 'farmacia', title: 'Farmácia & Insumos', icon: <Package size={24} />, count: 0, color: '#0EA5E9' },
  ];

  const col2 = [
    { id: 'prontuarios', title: 'Prontuário', icon: <FileText size={24} />, count: 0, color: '#F59E0B' },
    { id: 'evolucao', title: 'Evolução', icon: <ClipboardList size={24} />, count: 0, color: '#10B981' },
    { id: 'alertas', title: 'Alertas', icon: <AlertTriangle size={24} />, count: badges.alertas, color: '#F43F5E' },
    { id: 'relatorio', title: 'Relatório do Plantão', icon: <FileText size={24} />, count: 0, color: '#8B5CF6' },
    { id: 'passagem', title: 'Passagem Plantão', icon: <Clock size={24} />, count: 0, color: '#14B8A6' },
  ];

  const renderCard = (card: any) => (
    <div 
      key={card.id}
      onClick={() => {
        if (card.id === 'pacientes') setActiveScreen('pacientes');
        if (card.id === 'sinais') setActiveScreen('sinais');
        if (card.id === 'medicacoes') {
          setActiveScreen('medicacoes');
          setSelectedMedPatient(null);
        }
        if (card.id === 'prontuarios') {
          setActiveScreen('prontuarios');
          setSelectedProntuarioPatient(null);
        }
        if (card.id === 'evolucao') setActiveScreen('evolucao');
        if (card.id === 'tricotomia') setActiveScreen('tricotomia');
        if (card.id === 'alertas') setActiveScreen('alertas');
        if (card.id === 'relatorio') setActiveScreen('relatorio');
        if (card.id === 'passagem') setActiveScreen('passagem');
        if (card.id === 'farmacia') setActiveScreen('farmacia');
        if (card.id === 'psicologia') setActiveScreen('psicologia');
        if (card.id === 'servico-social') setActiveScreen('servico-social');
      }}
      style={{ 
        background: 'white', 
        borderRadius: '9999px',
        padding: '12px 24px', 
        display: 'inline-flex', 
        alignItems: 'center',
        width: '280px',
        boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05), 0 2px 4px -1px rgba(0,0,0,0.03)',
        cursor: 'pointer',
        border: '1px solid #E5E7EB',
        transition: 'all 0.2s ease',
      }}
      onMouseOver={(e) => {
        e.currentTarget.style.transform = 'translateY(-2px)';
        e.currentTarget.style.boxShadow = '0 10px 15px -3px rgba(0,0,0,0.1)';
        e.currentTarget.style.borderColor = card.color;
      }}
      onMouseOut={(e) => {
        e.currentTarget.style.transform = 'translateY(0)';
        e.currentTarget.style.boxShadow = '0 4px 6px -1px rgba(0,0,0,0.05)';
        e.currentTarget.style.borderColor = '#E5E7EB';
      }}
    >
      <div style={{ 
        background: `${card.color}15`, 
        color: card.color, 
        padding: '12px', 
        borderRadius: '50%', 
        display: 'flex', 
        alignItems: 'center', 
        justifyContent: 'center',
        marginRight: '15px'
      }}>
        {card.icon}
      </div>
      
      <div style={{ flex: 1 }}>
        <h3 style={{ margin: 0, fontSize: '1rem', color: '#1F2937', fontWeight: 600 }}>{card.title}</h3>
      </div>
      
      {card.count > 0 && (
        <div style={{ 
          background: card.color, 
          color: 'white', 
          fontWeight: 'bold', 
          fontSize: '0.85rem', 
          minWidth: '24px',
          height: '24px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: '9999px',
          marginLeft: '10px',
          padding: '0 8px'
        }}>
          {card.count}
        </div>
      )}
    </div>
  );
  const changeDate = (days: number) => {
    const [y, m, d] = vitalsDate.split('-');
    const dateObj = new Date(Number(y), Number(m)-1, Number(d));
    dateObj.setDate(dateObj.getDate() + days);
    const ny = dateObj.getFullYear();
    const nm = String(dateObj.getMonth() + 1).padStart(2, '0');
    const nd = String(dateObj.getDate()).padStart(2, '0');
    setVitalsDate(`${ny}-${nm}-${nd}`);
  };

  const getFormattedDate = (dateString: string) => {
    const [y, m, d] = dateString.split('-');
    const dateObj = new Date(Number(y), Number(m)-1, Number(d));
    const weekDays = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
    const dayName = weekDays[dateObj.getDay()];
    return `${dayName}, ${d}/${m}/${y.substring(2)}`;
  };

  if (activeScreen === 'evolucao') {
    return <Evolucao onBack={() => setActiveScreen(null)} />;
  }

  if (activeScreen === 'tricotomia') {
    return <Tricotomia onBack={() => setActiveScreen(null)} />;
  }

  if (activeScreen === 'alertas') {
    return <AlertasEnfermagem onBack={() => setActiveScreen(null)} />;
  }

  if (activeScreen === 'relatorio') {
    return <RelatorioPlantao onBack={() => setActiveScreen(null)} />;
  }

  if (activeScreen === 'passagem') {
    return <PassagemPlantao onBack={() => setActiveScreen(null)} />;
  }

  if (activeScreen === 'farmacia') {
    return <EnfermagemFarmacia onBack={() => setActiveScreen(null)} defaultTab="solicitar" />;
  }

  if (activeScreen === 'psicologia') {
    return <Psicologia onBack={() => setActiveScreen(null)} />;
  }

  if (activeScreen === 'servico-social') {
    return <ServicoSocial onBack={() => setActiveScreen(null)} />;
  }

  if (activeScreen === 'sinais') {
    return (
      <div style={{ padding: '30px' }}>
        <div style={{ marginBottom: '30px', marginTop: '10px' }}>
          <h2 className="page-title" style={{ margin: '0 0 20px 0', textAlign: 'center' }}>Sinais Vitais</h2>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ flex: 1, display: 'flex', justifyContent: 'flex-start' }}>
              <button className="btn btn-outline" onClick={() => setActiveScreen(null)} style={{ padding: '8px 16px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                <ChevronLeft size={18} /> Voltar
              </button>
            </div>
            
            <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
              <button 
                className="btn btn-outline" 
                onClick={() => changeDate(-1)} 
                style={{ padding: '6px 12px' }}
              >
                <ChevronLeft size={20}/>
              </button>
              <span style={{ 
                fontWeight: 600, 
                fontSize: '1.05rem', 
                color: isPastDate ? '#64748B' : 'var(--brand-primary)', 
                width: '220px', 
                textAlign: 'center',
                flexShrink: 0,
                whiteSpace: 'nowrap'
              }}>
                {getFormattedDate(vitalsDate)}
              </span>
              <button 
                className="btn btn-outline" 
                disabled={vitalsDate >= todayStr} 
                onClick={() => changeDate(1)} 
                style={{ padding: '6px 12px', opacity: vitalsDate >= todayStr ? 0.3 : 1 }}
              >
                <ChevronRight size={20}/>
              </button>
            </div>

            <div style={{ flex: 1, display: 'flex', justifyContent: 'flex-end' }}>
              <button className="btn" style={{ background: 'white', color: 'var(--text)', border: '1px solid #CBD5E1', display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 16px' }} onClick={handlePrint}>
                <FileText size={18} /> Imprimir Mapa
              </button>
            </div>
          </div>
        </div>
        
        <div className="table-container" style={{ background: 'white', padding: '30px', borderRadius: '8px', boxShadow: '0 1px 3px rgba(0,0,0,0.1)' }}>
          <table className="data-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
            <thead>
              <tr style={{ background: '#F8FAFC' }}>
                <th style={{ minWidth: '150px' }}>Pront. / Nome</th>
                <th style={{ background: '#FDF8F6', color: '#EA580C', borderTop: '3px solid #EA580C', textAlign: 'center' }}>Manhã</th>
                <th style={{ background: '#F0FDF4', color: '#16A34A', borderTop: '3px solid #16A34A', textAlign: 'center' }}>Tarde</th>
                <th style={{ background: '#EFF6FF', color: '#2563EB', borderTop: '3px solid #2563EB', textAlign: 'center' }}>Noite</th>
                <th>Ação</th>
              </tr>
            </thead>
            <tbody>
              {patients.map(p => {
                const vitals = getPatientVitals(p.id);
                const finalizable = isFinalizable(vitals, p);
                const isDiab = p.comorbidities?.toLowerCase().includes('diabet');
                
                const shiftStyles: any = {
                  'manha': { bg: '#FFF7ED', border: '#FFEDD5' },
                  'tarde': { bg: '#F0FDF4', border: '#DCFCE7' },
                  'noite': { bg: '#EFF6FF', border: '#DBEAFE' }
                };

                return (
                  <tr key={p.id}>
                    <td>
                      <div style={{ fontWeight: 'bold' }}>{formatId(p.id)}</div>
                      <div style={{ color: 'var(--text-muted)' }}>{p.name}</div>
                    </td>
                    
                    {['manha', 'tarde', 'noite'].map(shift => (
                      <td key={shift} style={{ borderLeft: '1px dashed #E2E8F0', padding: '10px', background: shiftStyles[shift].bg }}>
                        <div style={{ display: 'grid', gridTemplateColumns: isDiab ? '1fr 1fr 1fr' : '1fr 1fr', gap: '5px' }}>
                          <input 
                            placeholder="PA" 
                            disabled={vitals.finalized === 1 || isPastDate}
                            value={vitals[`${shift}_pa`] || ''} 
                            onChange={(e) => updateVitalField(p.id, shift, 'pa', e.target.value)}
                            onBlur={() => handleBlurVitalField(p.id, shift, 'pa')}
                            style={{ padding: '4px', border: `1px solid ${shiftStyles[shift].border}`, borderRadius: '4px', width: '100%', background: (vitals.finalized === 1 || isPastDate) ? '#F1F5F9' : 'white', cursor: (vitals.finalized === 1 || isPastDate) ? 'not-allowed' : 'text', ...getRiskStyle('pa', vitals[`${shift}_pa`]) }} 
                          />
                          <input 
                            placeholder="O2" 
                            disabled={vitals.finalized === 1 || isPastDate}
                            value={vitals[`${shift}_o2`] || ''} 
                            onChange={(e) => updateVitalField(p.id, shift, 'o2', e.target.value)}
                            onBlur={() => handleBlurVitalField(p.id, shift, 'o2')}
                            style={{ padding: '4px', border: `1px solid ${shiftStyles[shift].border}`, borderRadius: '4px', width: '100%', background: (vitals.finalized === 1 || isPastDate) ? '#F1F5F9' : 'white', cursor: (vitals.finalized === 1 || isPastDate) ? 'not-allowed' : 'text', ...getRiskStyle('o2', vitals[`${shift}_o2`]) }} 
                          />
                          <input 
                            placeholder="BPM" 
                            disabled={vitals.finalized === 1 || isPastDate}
                            value={vitals[`${shift}_bpm`] || ''} 
                            onChange={(e) => updateVitalField(p.id, shift, 'bpm', e.target.value)}
                            onBlur={() => handleBlurVitalField(p.id, shift, 'bpm')}
                            style={{ padding: '4px', border: `1px solid ${shiftStyles[shift].border}`, borderRadius: '4px', width: '100%', background: (vitals.finalized === 1 || isPastDate) ? '#F1F5F9' : 'white', cursor: (vitals.finalized === 1 || isPastDate) ? 'not-allowed' : 'text' }} 
                          />
                          <input 
                            placeholder="Temp" 
                            disabled={vitals.finalized === 1 || isPastDate}
                            value={vitals[`${shift}_temp`] || ''} 
                            onChange={(e) => updateVitalField(p.id, shift, 'temp', e.target.value)}
                            onBlur={() => handleBlurVitalField(p.id, shift, 'temp')}
                            style={{ padding: '4px', border: `1px solid ${shiftStyles[shift].border}`, borderRadius: '4px', width: '100%', background: (vitals.finalized === 1 || isPastDate) ? '#F1F5F9' : 'white', cursor: (vitals.finalized === 1 || isPastDate) ? 'not-allowed' : 'text', ...getRiskStyle('temp', vitals[`${shift}_temp`]) }} 
                          />
                          {isDiab && (
                            <input 
                              placeholder="HGT" 
                              disabled={vitals.finalized === 1 || isPastDate}
                              value={vitals[`${shift}_hgt`] || ''} 
                              onChange={(e) => updateVitalField(p.id, shift, 'hgt', e.target.value)}
                              onBlur={() => handleBlurVitalField(p.id, shift, 'hgt')}
                              style={{ padding: '4px', border: `1px solid ${shiftStyles[shift].border}`, borderRadius: '4px', width: '100%', background: (vitals.finalized === 1 || isPastDate) ? '#F1F5F9' : 'white', cursor: (vitals.finalized === 1 || isPastDate) ? 'not-allowed' : 'text', ...getRiskStyle('hgt', vitals[`${shift}_hgt`]), gridColumn: 'span 2' }} 
                            />
                          )}
                        </div>
                      </td>
                    ))}
                    <td style={{ borderLeft: '1px dashed #E2E8F0', textAlign: 'center' }}>
                      <button 
                        className="btn"
                        onClick={() => handleFinalizeVitals(p.id)}
                        disabled={vitals.finalized === 1 || !finalizable || isPastDate}
                        style={{ 
                          background: vitals.finalized === 1 ? '#10B981' : (finalizable && !isPastDate ? 'var(--brand-primary)' : '#CBD5E1'), 
                          color: 'white',
                          padding: '8px 12px',
                          cursor: (vitals.finalized === 1 || !finalizable || isPastDate) ? 'not-allowed' : 'pointer'
                        }}
                      >
                        {vitals.finalized === 1 ? 'Finalizado' : (isPastDate ? 'Travado' : 'Finalizar')}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Layout Oculto de Impressão do Mapa */}
        {isPrinting && (
          <div id="printable-report" style={{ padding: '30px', background: 'white', color: 'black' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #E5E7EB', paddingBottom: '20px', marginBottom: '30px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
                <div style={{ 
                  width: '80px', height: '80px', 
                  border: '2px dashed #CBD5E1', 
                  borderRadius: '8px',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  color: '#94A3B8', fontSize: '0.8rem', textAlign: 'center'
                }}>
                  Sua Logo<br/>Aqui
                </div>
                <div>
                  <h1 style={{ margin: 0, color: '#0F172A', fontSize: '1.8rem' }}>Nome da Clínica</h1>
                  <p style={{ margin: '5px 0 0 0', color: '#64748B', fontSize: '1rem' }}>Mapa Diário de Sinais Vitais - Enfermagem</p>
                </div>
              </div>
              <div style={{ textAlign: 'right', color: '#64748B' }}>
                <p style={{ margin: 0, fontSize: '1.1rem', fontWeight: 'bold' }}>Referência: {getFormattedDate(vitalsDate)}</p>
                <p style={{ margin: '5px 0 0 0' }}>Impresso em: {new Date().toLocaleDateString('pt-BR')} às {new Date().toLocaleTimeString('pt-BR', {hour: '2-digit', minute:'2-digit'})}</p>
              </div>
            </div>

            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.9rem' }}>
              <thead>
                <tr style={{ background: '#F8FAFC', borderBottom: '2px solid #CBD5E1' }}>
                  <th style={{ padding: '12px 8px', color: '#334155', borderRight: '1px solid #E2E8F0', width: '20%' }}>Pront. / Paciente</th>
                  <th style={{ padding: '12px 8px', color: '#334155', textAlign: 'center', borderRight: '1px solid #E2E8F0', width: '26%' }}>Manhã</th>
                  <th style={{ padding: '12px 8px', color: '#334155', textAlign: 'center', borderRight: '1px solid #E2E8F0', width: '26%' }}>Tarde</th>
                  <th style={{ padding: '12px 8px', color: '#334155', textAlign: 'center', width: '26%' }}>Noite</th>
                </tr>
              </thead>
              <tbody>
                {patients.map(p => {
                  const isDiab = p.comorbidities?.toLowerCase().includes('diabet');
                  const vitals = getPatientVitals(p.id);
                  return (
                    <tr key={p.id} style={{ borderBottom: '1px solid #E2E8F0' }}>
                      <td style={{ padding: '12px 8px', borderRight: '1px solid #E2E8F0' }}>
                        <div style={{ fontWeight: 'bold', color: '#0F172A' }}>{formatId(p.id)}</div>
                        <div style={{ color: '#64748B', fontSize: '0.85rem' }}>{p.name}</div>
                        {isDiab && <div style={{ color: '#DC2626', fontSize: '0.75rem', marginTop: '4px', fontWeight: 'bold' }}>DIABÉTICO</div>}
                      </td>
                      {['manha', 'tarde', 'noite'].map(shift => (
                        <td key={shift} style={{ padding: '8px', borderRight: shift !== 'noite' ? '1px solid #E2E8F0' : 'none' }}>
                          <div style={{ display: 'grid', gridTemplateColumns: isDiab ? '1fr 1fr 1fr' : '1fr 1fr', gap: '4px' }}>
                            <div style={{ border: '1px solid #CBD5E1', padding: '4px 8px', borderRadius: '4px', fontSize: '0.8rem', color: '#475569' }}>
                              <span style={{ fontSize: '0.65rem', display: 'block', color: '#94A3B8' }}>PA</span>
                              {vitals[`${shift}_pa`] || '\u00A0'}
                            </div>
                            <div style={{ border: '1px solid #CBD5E1', padding: '4px 8px', borderRadius: '4px', fontSize: '0.8rem', color: '#475569' }}>
                              <span style={{ fontSize: '0.65rem', display: 'block', color: '#94A3B8' }}>O2</span>
                              {vitals[`${shift}_o2`] || '\u00A0'}
                            </div>
                            <div style={{ border: '1px solid #CBD5E1', padding: '4px 8px', borderRadius: '4px', fontSize: '0.8rem', color: '#475569' }}>
                              <span style={{ fontSize: '0.65rem', display: 'block', color: '#94A3B8' }}>BPM</span>
                              {vitals[`${shift}_bpm`] || '\u00A0'}
                            </div>
                            <div style={{ border: '1px solid #CBD5E1', padding: '4px 8px', borderRadius: '4px', fontSize: '0.8rem', color: '#475569' }}>
                              <span style={{ fontSize: '0.65rem', display: 'block', color: '#94A3B8' }}>TEMP</span>
                              {vitals[`${shift}_temp`] || '\u00A0'}
                            </div>
                            {isDiab && (
                              <div style={{ border: '1px solid #CBD5E1', padding: '4px 8px', borderRadius: '4px', fontSize: '0.8rem', color: '#475569', gridColumn: 'span 2' }}>
                                <span style={{ fontSize: '0.65rem', display: 'block', color: '#94A3B8' }}>HGT</span>
                                {vitals[`${shift}_hgt`] || '\u00A0'}
                              </div>
                            )}
                          </div>
                        </td>
                      ))}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }
  if (activeScreen === 'medicacoes') {
    if (!selectedMedPatient) {
      // Level 1: Lista
      return (
        <div style={{ padding: '30px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '30px', marginTop: '10px' }}>
            <div style={{ flex: 1, display: 'flex', justifyContent: 'flex-start' }}>
              <button className="btn btn-outline" onClick={() => setActiveScreen(null)} style={{ padding: '8px 16px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                <ChevronLeft size={18} /> Voltar
              </button>
            </div>
            <h2 className="page-title" style={{ margin: 0, textAlign: 'center' }}>Medicações (Enfermagem)</h2>
            <div style={{ flex: 1 }}></div>
          </div>
          
          <div className="table-container" style={{ background: 'white', padding: '30px', borderRadius: '8px', boxShadow: '0 1px 3px rgba(0,0,0,0.1)' }}>
            <table className="data-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
              <thead>
                <tr style={{ background: '#F8FAFC' }}>
                  <th style={{ textAlign: 'left', padding: '12px', borderBottom: '2px solid #E2E8F0' }}>Prontuário</th>
                  <th style={{ textAlign: 'left', padding: '12px', borderBottom: '2px solid #E2E8F0' }}>Paciente</th>
                  <th style={{ textAlign: 'left', padding: '12px', borderBottom: '2px solid #E2E8F0' }}>Status</th>
                  <th style={{ textAlign: 'right', padding: '12px', borderBottom: '2px solid #E2E8F0' }}>Ação</th>
                </tr>
              </thead>
              <motion.tbody
                initial="hidden"
                animate="show"
                variants={{
                  hidden: { opacity: 0 },
                  show: {
                    opacity: 1,
                    transition: { staggerChildren: 0.1 }
                  }
                }}
              >
                {patients.map(p => (
                  <motion.tr 
                    key={p.id} 
                    variants={{ hidden: { opacity: 0, y: 15 }, show: { opacity: 1, y: 0 } }}
                    style={{ borderBottom: '1px solid #F1F5F9' }}
                    whileHover={{ backgroundColor: '#F8FAFC', scale: 1.01 }}
                  >
                    <td style={{ padding: '12px', fontWeight: 'bold' }}>{formatId(p.id)}</td>
                    <td style={{ padding: '12px' }}>{p.name}</td>
                    <td style={{ padding: '12px' }}><span style={{ background: '#E0E7FF', color: '#4338CA', padding: '4px 8px', borderRadius: '12px', fontSize: '0.8rem', fontWeight: 'bold' }}>{p.status}</span></td>
                    <td style={{ padding: '12px', textAlign: 'right' }}>
                      <button className="btn btn-primary" onClick={() => { setSelectedMedPatient(p); fetchMedications(p.id); }} style={{ padding: '6px 12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                        <Pill size={16} /> Ver Prescrições
                      </button>
                    </td>
                  </motion.tr>
                ))}
              </motion.tbody>
            </table>
          </div>
        </div>
      );
    } else {
      // Level 2: Prontuário Medicamentoso
      return (
        <div style={{ padding: '30px' }}>
          {refusalPrompt && (
            <div className="fade-in-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999 }}>
              <div className="scale-in-modal" style={{ background: 'white', padding: '30px', borderRadius: '8px', width: '400px', boxShadow: '0 4px 6px rgba(0,0,0,0.1)' }}>
                <h3 style={{ marginTop: 0 }}>Motivo da Recusa</h3>
                <textarea 
                  autoFocus
                  value={refusalReason} 
                  onChange={e => setRefusalReason(e.target.value)} 
                  placeholder="Digite o motivo da recusa (ex: paciente dormindo, recusou verbalmente...)"
                  style={{ width: '100%', height: '100px', padding: '10px', borderRadius: '4px', border: '1px solid #CBD5E1', marginBottom: '15px' }}
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                  <button className="btn btn-outline" onClick={() => { setRefusalPrompt(null); setRefusalReason(''); }}>Cancelar</button>
                  <button className="btn" style={{ background: '#EF4444', color: 'white', border: 'none' }} onClick={() => {
                    if (refusalReason.trim()) {
                      handleAdminister(refusalPrompt.itemId, refusalPrompt.horario, 'Recusado', refusalReason);
                      setRefusalPrompt(null);
                      setRefusalReason('');
                    }
                  }}>Confirmar Recusa</button>
                </div>
              </div>
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '10px' }}>
            <button className="btn btn-outline" onClick={() => setSelectedMedPatient(null)} style={{ padding: '8px 16px', display: 'flex', alignItems: 'center', gap: '5px' }}>
              <ChevronLeft size={18} /> Voltar p/ Lista
            </button>
            <h2 className="page-title" style={{ margin: 0 }}>Prontuário Medicamentoso</h2>
          </div>

          <PatientProfileHeader
            name={selectedMedPatient.name}
            photoBase64={selectedMedPatient.photo_base64}
            subtitle={`Prontuário: ${formatId(selectedMedPatient.id)}`}
          />

          <div style={{ background: 'white', padding: '30px', borderRadius: '8px', boxShadow: '0 1px 3px rgba(0,0,0,0.1)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #E2E8F0', paddingBottom: '15px' }}>
              <h3 style={{ margin: 0, color: '#334155', display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Pill size={20} color="var(--brand-primary)" /> Prescrições Dispensadas (Farmácia)
              </h3>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ fontWeight: 'bold', color: '#64748B' }}>Referência:</span>
                <input
                  type="date"
                  className="form-control"
                  value={medDate}
                  max={todayStr}
                  onChange={e => setMedDate(e.target.value)}
                  style={{ width: '150px' }}
                />
              </div>
            </div>

            {prescricoes.length === 0 || prescricoes.every((p: any) => (p.itens || []).length === 0) ? (
              <p style={{ color: '#64748B', fontStyle: 'italic', padding: '20px 0' }}>Nenhuma prescrição registrada para este paciente.</p>
            ) : (
              <div style={{ display: 'grid', gap: '15px', marginTop: '20px' }}>
                {prescricoes.flatMap((presc: any) => (presc.itens || []).map((item: any) => {
                  const horarios = horariosParaFrequencia(item.frequencia_horas);
                  return (
                    <div key={item.id} style={{ border: '1px solid #E2E8F0', borderRadius: '8px', padding: '15px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '15px' }}>
                        <div>
                          <div style={{ fontWeight: 'bold', fontSize: '1.2rem', color: '#0F172A' }}>{item.medicamento}</div>
                          <div style={{ color: '#64748B', fontSize: '0.9rem' }}>Posologia: {item.posologia} · Prescrito por {presc.medico_nome}</div>
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                        {horarios.map((t: string) => {
                          const label = t === 'PRN' ? 'Se Necessário' : t;
                          const checagem = (item.checagens || []).find((c: any) => c.horario_grade === t && c.data_referencia === medDate);
                          if (checagem) {
                            if (checagem.status_checagem === 'Administrado') {
                              return <div key={t} style={{ background: '#DCFCE7', color: '#16A34A', padding: '8px 12px', borderRadius: '6px', fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: '5px', fontWeight: 'bold' }}><CheckCircle size={16}/> {label} Administrado</div>;
                            } else {
                              return <div key={t} title={checagem.observacao} style={{ background: '#FEE2E2', color: '#DC2626', padding: '8px 12px', borderRadius: '6px', fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: '5px', fontWeight: 'bold' }}><AlertTriangle size={16}/> {label} Recusado</div>;
                            }
                          } else {
                            const saldoMed = farmSaldoPorMedicamento[String(item.medicamento).trim().toLowerCase()];
                            const semEstoque = saldoMed === 0;
                            return (
                              <div key={t} style={{ border: '1px solid #E2E8F0', background: '#F8FAFC', padding: '10px', borderRadius: '6px', display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'center' }}>
                                <div style={{ fontWeight: 'bold', color: '#475569' }}>{label}</div>
                                <div style={{ display: 'flex', gap: '5px' }}>
                                  {semEstoque ? (
                                    <div title="Sem estoque na Farmácia — administração bloqueada." style={{ display: 'flex', alignItems: 'center', gap: '5px', background: '#FEE2E2', color: '#DC2626', padding: '6px 10px', borderRadius: '4px', fontSize: '0.8rem', fontWeight: 'bold' }}>
                                      <AlertTriangle size={14} /> Sem Estoque
                                    </div>
                                  ) : (
                                    <button onClick={() => handleAdminister(item.id, t, 'Administrado')} style={{ background: '#22C55E', color: 'white', border: 'none', borderRadius: '4px', padding: '6px', cursor: 'pointer' }} title="Administrar"><CheckCircle size={18}/></button>
                                  )}
                                  <button onClick={() => setRefusalPrompt({itemId: item.id, horario: t})} style={{ background: '#EF4444', color: 'white', border: 'none', borderRadius: '4px', padding: '6px', cursor: 'pointer' }} title="Recusar (Exigir justificativa)"><AlertTriangle size={18}/></button>
                                </div>
                              </div>
                            );
                          }
                        })}
                      </div>
                    </div>
                  );
                }))}
              </div>
            )}
          </div>
        </div>
      );
    }
  }

  if (activeScreen === 'prontuarios') {
    if (!selectedProntuarioPatient) {
      // Level 1: Lista de pacientes
      return (
        <div style={{ padding: '30px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '30px', marginTop: '10px' }}>
            <div style={{ flex: 1, display: 'flex', justifyContent: 'flex-start' }}>
              <button className="btn btn-outline" onClick={() => setActiveScreen(null)} style={{ padding: '8px 16px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                <ChevronLeft size={18} /> Voltar
              </button>
            </div>
            <h2 className="page-title" style={{ margin: 0, textAlign: 'center' }}>Prontuário</h2>
            <div style={{ flex: 1 }}></div>
          </div>

          <div className="table-container" style={{ background: 'white', padding: '30px', borderRadius: '8px', boxShadow: '0 1px 3px rgba(0,0,0,0.1)' }}>
            <table className="data-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
              <thead>
                <tr style={{ background: '#F8FAFC' }}>
                  <th style={{ textAlign: 'left', padding: '12px', borderBottom: '2px solid #E2E8F0' }}>Prontuário</th>
                  <th style={{ textAlign: 'left', padding: '12px', borderBottom: '2px solid #E2E8F0' }}>Paciente</th>
                  <th style={{ textAlign: 'left', padding: '12px', borderBottom: '2px solid #E2E8F0' }}>Status</th>
                  <th style={{ textAlign: 'right', padding: '12px', borderBottom: '2px solid #E2E8F0' }}>Ação</th>
                </tr>
              </thead>
              <tbody>
                {patients.map(p => (
                  <tr key={p.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                    <td style={{ padding: '12px', fontWeight: 'bold' }}>{formatId(p.id)}</td>
                    <td style={{ padding: '12px' }}>{p.name}</td>
                    <td style={{ padding: '12px' }}><span style={{ background: '#E0E7FF', color: '#4338CA', padding: '4px 8px', borderRadius: '12px', fontSize: '0.8rem', fontWeight: 'bold' }}>{p.status}</span></td>
                    <td style={{ padding: '12px', textAlign: 'right' }}>
                      <button className="btn btn-primary" onClick={() => setSelectedProntuarioPatient(p)} style={{ padding: '6px 12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                        <FileText size={16} /> Ver Prontuário
                      </button>
                    </td>
                  </tr>
                ))}
                {patients.length === 0 && (
                  <tr><td colSpan={4} style={{ textAlign: 'center', padding: '30px', color: 'var(--text-muted)' }}>Nenhum paciente cadastrado.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      );
    } else {
      // Level 2: Perfil / Prontuário do paciente
      return (
        <div style={{ padding: '30px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '10px' }}>
            <button className="btn btn-outline" onClick={() => setSelectedProntuarioPatient(null)} style={{ padding: '8px 16px', display: 'flex', alignItems: 'center', gap: '5px' }}>
              <ChevronLeft size={18} /> Voltar p/ Lista
            </button>
            <h2 className="page-title" style={{ margin: 0 }}>Prontuário do Paciente</h2>
          </div>

          <PatientProfileHeader
            name={selectedProntuarioPatient.name}
            photoBase64={selectedProntuarioPatient.photo_base64}
            subtitle={`Prontuário: ${formatId(selectedProntuarioPatient.id)} | Leito: ${selectedProntuarioPatient.bed_number || 'N/I'} | Data de Nascimento: ${selectedProntuarioPatient.birth_date ? new Date(selectedProntuarioPatient.birth_date).toLocaleDateString('pt-BR') : 'Não informada'}`}
            badges={[{ label: 'Enfermagem', icon: <HeartPulse size={14} />, background: '#D1FAE5', color: '#047857' }]}
          />

          <div style={{ background: 'white', padding: '30px', borderRadius: '8px', boxShadow: '0 1px 3px rgba(0,0,0,0.1)' }}>
            <h3 style={{ margin: '0 0 20px 0', color: '#334155', display: 'flex', alignItems: 'center', gap: '10px' }}>
              <User size={20} color="var(--brand-primary)" /> Dados Gerais
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '20px' }}>
              <div><strong style={{ display: 'block', fontSize: '0.8rem', color: '#64748B', textTransform: 'uppercase' }}>Status</strong>{selectedProntuarioPatient.status || '-'}</div>
              <div><strong style={{ display: 'block', fontSize: '0.8rem', color: '#64748B', textTransform: 'uppercase' }}>Modalidade</strong>{selectedProntuarioPatient.treatment_type || '-'}</div>
              <div><strong style={{ display: 'block', fontSize: '0.8rem', color: '#64748B', textTransform: 'uppercase' }}>Data da Internação</strong>{selectedProntuarioPatient.admission_date ? formatDate(selectedProntuarioPatient.admission_date) : '-'}</div>
              <div><strong style={{ display: 'block', fontSize: '0.8rem', color: '#64748B', textTransform: 'uppercase' }}>CPF</strong>{selectedProntuarioPatient.cpf || '-'}</div>
              <div><strong style={{ display: 'block', fontSize: '0.8rem', color: '#64748B', textTransform: 'uppercase' }}>RG</strong>{selectedProntuarioPatient.rg || '-'}</div>
              <div><strong style={{ display: 'block', fontSize: '0.8rem', color: '#64748B', textTransform: 'uppercase' }}>Comorbidades</strong>{selectedProntuarioPatient.comorbidities || 'Nenhuma registrada'}</div>
            </div>
          </div>
        </div>
      );
    }
  }

  if (activeScreen === 'pacientes') {
    return (
      <div style={{ padding: '30px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '30px', marginTop: '10px' }}>
          <div style={{ flex: 1, display: 'flex', justifyContent: 'flex-start' }}>
            <button className="btn btn-outline" onClick={() => setActiveScreen(null)} style={{ padding: '8px 16px', display: 'flex', alignItems: 'center', gap: '5px' }}>
              <ChevronLeft size={18} /> Voltar
            </button>
          </div>
          <h2 className="page-title" style={{ margin: 0, textAlign: 'center' }}>Gestão de Pacientes</h2>
          <div style={{ flex: 1, display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
            <button className="btn" style={{ background: 'var(--brand-primary)', display: 'flex', alignItems: 'center', gap: '8px' }} onClick={handlePrint}>
              <FileText size={18} /> Imprimir Lista
            </button>
          </div>
        </div>

        {/* View Normal da Tabela */}
        <div className="table-container" style={{ background: 'white', padding: '30px', borderRadius: '8px', boxShadow: '0 1px 3px rgba(0,0,0,0.1)' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Prontuário</th>
                <th>Nome</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {patients.map(p => (
                <tr key={p.id}>
                  <td style={{ fontWeight: 'bold' }}>{formatId(p.id)}</td>
                  <td>{p.name}</td>
                  <td>
                    <span className={`status-badge ${
                      p.status === 'Internado' ? 'status-internado' :
                      p.status === 'Alta' ? 'status-alta' : 'status-ressocializacao'
                    }`}>
                      {p.status}
                    </span>
                  </td>
                </tr>
              ))}
              {patients.length === 0 && (
                <tr><td colSpan={3} style={{ textAlign: 'center', padding: '30px', color: 'var(--text-muted)' }}>Nenhum paciente cadastrado.</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Layout Oculto de Impressão */}
        {isPrinting && (
          <div id="printable-report" style={{ padding: '30px', background: 'white', color: 'black' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #E5E7EB', paddingBottom: '20px', marginBottom: '30px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
                <div style={{ 
                  width: '80px', height: '80px', 
                  border: '2px dashed #CBD5E1', 
                  borderRadius: '8px',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  color: '#94A3B8', fontSize: '0.8rem', textAlign: 'center'
                }}>
                  Sua Logo<br/>Aqui
                </div>
                <div>
                  <h1 style={{ margin: 0, color: '#0F172A', fontSize: '1.8rem' }}>Nome da Clínica</h1>
                  <p style={{ margin: '5px 0 0 0', color: '#64748B', fontSize: '1rem' }}>Relatório de Pacientes - Enfermagem</p>
                </div>
              </div>
              <div style={{ textAlign: 'right', color: '#64748B' }}>
                <p style={{ margin: 0 }}>Impresso em: {new Date().toLocaleDateString('pt-BR')} às {new Date().toLocaleTimeString('pt-BR', {hour: '2-digit', minute:'2-digit'})}</p>
                <p style={{ margin: '5px 0 0 0', fontWeight: 'bold' }}>Total: {patients.length} pacientes</p>
              </div>
            </div>

            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.9rem' }}>
              <thead>
                <tr style={{ background: '#F8FAFC', borderBottom: '2px solid #CBD5E1' }}>
                  <th style={{ padding: '12px 8px', color: '#334155' }}>Prontuário</th>
                  <th style={{ padding: '12px 8px', color: '#334155' }}>Nome</th>
                  <th style={{ padding: '12px 8px', color: '#334155' }}>Status da Internação</th>
                  <th style={{ padding: '12px 8px', color: '#334155' }}>Modalidade</th>
                  <th style={{ padding: '12px 8px', color: '#334155' }}>Data da Internação</th>
                </tr>
              </thead>
              <tbody>
                {patients.map(p => (
                  <tr key={p.id} style={{ borderBottom: '1px solid #E2E8F0' }}>
                    <td style={{ padding: '12px 8px', color: '#64748B' }}>{formatId(p.id)}</td>
                    <td style={{ padding: '12px 8px', color: '#0F172A' }}>{p.name}</td>
                    <td style={{ padding: '12px 8px' }}>{p.status} {p.alta_type ? `(${p.alta_type})` : ''}</td>
                    <td style={{ padding: '12px 8px' }}>{p.treatment_type || '-'}</td>
                    <td style={{ padding: '12px 8px' }}>{formatDate(p.admission_date)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  return (
    <div style={{ padding: '30px', paddingBottom: '60px', minHeight: 'calc(100vh - 80px)', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', gap: '40px', flex: 1, alignItems: 'stretch' }}>
        
        {/* Left Side: Header & Columns */}
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '40px', gap: '15px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
              <div style={{ background: 'var(--brand-primary)', color: 'white', padding: '12px', borderRadius: '12px' }}>
                <Syringe size={30} />
              </div>
              <div>
                <h2 className="page-title" style={{ margin: 0 }}>Posto de Enfermagem</h2>
                <p style={{ margin: 0, color: 'var(--text-muted)' }}>Bem-vindo ao painel de rotinas do plantão.</p>
              </div>
            </div>
            <GerarDossieButton setor="ENFERMAGEM" />
          </div>

          <div style={{ 
            display: 'flex', 
            justifyContent: 'flex-start', 
            gap: '30px',
          }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <h3 style={{ margin: '0 0 10px 10px', color: 'var(--text-muted)', fontSize: '0.9rem', textTransform: 'uppercase', letterSpacing: '1px' }}>Cuidados e Acompanhamento</h3>
              {col1.map(renderCard)}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <h3 style={{ margin: '0 0 10px 10px', color: 'var(--text-muted)', fontSize: '0.9rem', textTransform: 'uppercase', letterSpacing: '1px' }}>Prontuário e Plantão</h3>
              {col2.map(renderCard)}
            </div>
          </div>
        </div>

        {/* Right Side: Quadro de Avisos */}
        <div style={{ flex: 1, background: 'white', padding: '30px', borderRadius: '12px', boxShadow: '0 4px 6px rgba(0,0,0,0.05)', minWidth: '400px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #E2E8F0', paddingBottom: '15px', marginBottom: '30px' }}>
            <h3 style={{ margin: 0, fontSize: '1.4rem', color: '#1E293B', display: 'flex', alignItems: 'center', gap: '10px' }}>
              <ClipboardList size={26} color="var(--brand-primary)" /> Quadro de Avisos
            </h3>
            <button 
              className="btn btn-primary" 
              onClick={() => setShowNoticeModal(true)} 
              disabled={notices.length >= 6}
              style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 16px', borderRadius: '8px', opacity: notices.length >= 6 ? 0.5 : 1, cursor: notices.length >= 6 ? 'not-allowed' : 'pointer' }}
            >
              <Plus size={18} /> {notices.length >= 6 ? 'Limite (6)' : 'Novo Aviso'}
            </button>
          </div>

          {notices.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px', color: '#94A3B8', fontStyle: 'italic' }}>
              Nenhum aviso no quadro. Clique em "Novo Aviso" para adicionar post-its.
            </div>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '20px', alignItems: 'flex-start' }}>
              {notices.map(notice => (
                <div key={notice.id} style={{ 
                  background: notice.color || '#FEF08A', 
                  width: '200px', 
                  minHeight: '160px', 
                  padding: '15px', 
                  boxShadow: '3px 5px 8px rgba(0,0,0,0.15)',
                  borderRadius: '2px 2px 15px 2px',
                  position: 'relative',
                  transform: `rotate(${Math.random() * 4 - 2}deg)`,
                  transition: 'transform 0.2s',
                  display: 'flex',
                  flexDirection: 'column'
                }}>
                  <button 
                    onClick={() => setNoticeToDelete(notice.id)}
                    style={{ position: 'absolute', top: '10px', right: '10px', background: 'transparent', border: 'none', cursor: 'pointer', opacity: 0.5 }}
                  >
                    <X size={16} />
                  </button>
                  <div style={{ 
                    flex: 1, 
                    fontSize: '1rem', 
                    color: '#334155', 
                    fontFamily: '"Comic Sans MS", "Chalkboard SE", sans-serif',
                    whiteSpace: 'pre-wrap',
                    marginBottom: '15px'
                  }}>
                    {notice.content}
                  </div>
                  <div style={{ borderTop: '1px solid rgba(0,0,0,0.1)', paddingTop: '10px', fontSize: '0.8rem', color: 'rgba(0,0,0,0.6)' }}>
                    <div style={{ fontWeight: 'bold' }}>{notice.author}</div>
                    <div>{new Date(notice.created_at).toLocaleString('pt-BR')}</div>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div style={{ marginTop: '30px' }}>
            <MatriciamentoArchive />
          </div>
        </div>
      </div>

      {/* Modal Novo Aviso */}
      {showNoticeModal && (
        <div className="fade-in-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999 }}>
          <div className="scale-in-modal" style={{ background: 'white', padding: '30px', borderRadius: '12px', width: '500px', boxShadow: '0 10px 25px rgba(0,0,0,0.2)' }}>
            <h3 style={{ marginTop: 0, marginBottom: '30px', fontSize: '1.3rem', color: '#1E293B' }}>Adicionar Post-it</h3>
            
            <div style={{ marginBottom: '15px' }}>
              <label style={{ display: 'block', marginBottom: '8px', fontWeight: 'bold', color: '#475569' }}>Cor do Post-it</label>
              <div style={{ display: 'flex', gap: '10px' }}>
                {['#FEF08A', '#A7F3D0', '#FECACA', '#BFDBFE', '#E9D5FF'].map(color => (
                  <div 
                    key={color} 
                    onClick={() => setNewNoticeColor(color)}
                    style={{ 
                      width: '30px', height: '30px', borderRadius: '50%', background: color, cursor: 'pointer',
                      border: newNoticeColor === color ? '3px solid #475569' : '1px solid #CBD5E1' 
                    }}
                  />
                ))}
              </div>
            </div>

            <textarea 
              autoFocus
              value={newNoticeContent} 
              onChange={e => setNewNoticeContent(e.target.value)} 
              placeholder="Digite a mensagem do aviso..."
              style={{ width: '100%', height: '150px', padding: '15px', borderRadius: '8px', border: '1px solid #CBD5E1', marginBottom: '30px', fontFamily: '"Comic Sans MS", "Chalkboard SE", sans-serif', fontSize: '1.1rem', resize: 'none' }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button className="btn btn-outline" onClick={() => { setShowNoticeModal(false); setNewNoticeContent(''); setNewNoticeColor('#FEF08A'); }}>Cancelar</button>
              <button className="btn btn-primary" onClick={handleAddNotice}>Adicionar ao Quadro</button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Confirmar Exclusão */}
      {noticeToDelete !== null && (
        <div className="fade-in-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999 }}>
          <div className="scale-in-modal" style={{ background: 'white', padding: '30px', borderRadius: '12px', width: '400px', boxShadow: '0 10px 25px rgba(0,0,0,0.2)' }}>
            <h3 style={{ marginTop: 0, marginBottom: '30px', fontSize: '1.3rem', color: '#1E293B', display: 'flex', alignItems: 'center', gap: '10px' }}>
              <AlertTriangle size={24} color="#EF4444" /> Confirmar Exclusão
            </h3>
            <p style={{ color: '#475569', fontSize: '1.1rem', marginBottom: '25px' }}>
              Tem certeza que deseja excluir este post-it do quadro de avisos?
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button className="btn btn-outline" onClick={() => setNoticeToDelete(null)}>Cancelar</button>
              <button className="btn" style={{ background: '#EF4444', color: 'white', border: 'none' }} onClick={() => {
                handleDeleteNotice(noticeToDelete);
                setNoticeToDelete(null);
              }}>Excluir</button>
            </div>
          </div>
        </div>
      )}
    
      
</div>
  );
}



  



const Dashboard = ({ user }: { user?: any }) => {
  const getGreeting = (user: any) => {
    if (!user) return 'Visão Geral da Clínica';
    const isFemale = user.gender === 'Feminino';
    const welcome = isFemale ? 'Bem-vinda' : 'Bem-vindo';
    
    let title = '';
    if (user.role && user.role.toLowerCase().includes('médic')) {
      title = isFemale ? 'Dra. ' : 'Dr. ';
    }
    
    const firstName = user.name ? user.name.split(' ')[0] : '';
    return `${welcome}, ${title}${firstName}`;
  };

  const [patients, setPatients] = useState<any[]>([])
  const [alerts, setAlerts] = useState<any[]>([])
  const [activeCard, setActiveCard] = useState<string | null>(null)
  const [lastShiftIncidents, setLastShiftIncidents] = useState<any[]>([])

  useEffect(() => {
    const fetchData = async () => {
      const ipc = getIpc()
      if (ipc) {
        const pts = await ipc.invoke('get-all-patients')
        setPatients(pts)

        const alrts = await ipc.invoke('get-nursing-alerts')
        setAlerts(alrts)

        // Ocorrências reais do último relatório de plantão finalizado
        const history = await ipc.invoke('get-shift-history') as any[]
        if (history && history.length > 0) {
          const last = history[0];
          setLastShiftIncidents((last.entries || []).filter((e: any) => e.severity && e.severity !== 'rotina'));
        }
      }
    }
    fetchData()
  }, [])

  const internados = patients.filter(p => p.status === 'Internado')

  // Filtra alertas: ativos ou resolvidos há menos de 48h
  const visibleAlerts = alerts.filter(al => {
    if (al.status === 'active') return true;
    if (al.resolved_at) {
      const resolvedDate = new Date(al.resolved_at).getTime();
      const now = new Date().getTime();
      const diffHours = (now - resolvedDate) / (1000 * 60 * 60);
      return diffHours <= 48;
    }
    return false;
  });

  const activeAlertsCount = alerts.filter(a => a.status === 'active').length;

  const toggleCard = (card: string) => {
    setActiveCard(activeCard === card ? null : card)
  }

  return (
    <div className="card">
      <h2 className="page-title" style={{ color: '#1E293B', fontSize: '1.8rem', marginBottom: '5px' }}>{getGreeting(user)}</h2>
      <p style={{ color: '#64748B', marginBottom: '20px' }}>Aqui está o resumo das atividades de hoje.</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '20px', marginTop: '20px' }}>
        
        <div 
          onClick={() => toggleCard('pacientes')}
          style={{ padding: '30px', background: activeCard === 'pacientes' ? '#E0E7FF' : '#F3F4F6', borderRadius: '8px', cursor: 'pointer', transition: 'background 0.2s' }}
        >
          <h3>Pacientes (Internados)</h3>
          <p style={{ fontSize: '2rem', fontWeight: 'bold', color: 'var(--brand-primary)' }}>{internados.length}</p>
        </div>
        
        <div 
          onClick={() => toggleCard('enfermagem')}
          style={{ padding: '30px', background: activeCard === 'enfermagem' ? '#D1FAE5' : '#F3F4F6', borderRadius: '8px', cursor: 'pointer', transition: 'background 0.2s' }}
        >
          <h3>Alertas Enfermagem</h3>
          <p style={{ fontSize: '2rem', fontWeight: 'bold', color: activeAlertsCount > 0 ? 'var(--brand-danger)' : 'var(--brand-primary)' }}>{activeAlertsCount}</p>
        </div>
        
        <div
          onClick={() => toggleCard('ocorrencias')}
          style={{ padding: '30px', background: activeCard === 'ocorrencias' ? '#FEE2E2' : '#F3F4F6', borderRadius: '8px', cursor: 'pointer', transition: 'background 0.2s' }}
        >
          <h3>Ocorrências (24h)</h3>
          <p style={{ fontSize: '2rem', fontWeight: 'bold', color: 'var(--brand-danger)' }}>{lastShiftIncidents.length}</p>
        </div>
      </div>

      {activeCard === 'pacientes' && (
        <div style={{ marginTop: '20px', padding: '30px', background: '#F9FAFB', borderRadius: '8px', border: '1px solid var(--border)' }}>
          <h3 style={{ marginBottom: '15px' }}>Pacientes Atualmente Internados na Unidade</h3>
          <ul style={{ listStyle: 'none', padding: 0 }}>
            {internados.map(p => (
              <li key={p.id} style={{ padding: '8px 0', borderBottom: '1px solid #E5E7EB' }}>
                <strong>{String(p.id).padStart(3, '0')} - {p.name}</strong>
              </li>
            ))}
            {internados.length === 0 && <p>Nenhum paciente internado.</p>}
          </ul>
        </div>
      )}

      {activeCard === 'enfermagem' && (
        <div style={{ marginTop: '20px', padding: '30px', background: '#F9FAFB', borderRadius: '8px', border: '1px solid var(--border)' }}>
          <h3 style={{ marginBottom: '15px' }}>Alertas Enfermagem (Visíveis nas últimas 48h)</h3>
          <ul style={{ listStyle: 'none', padding: 0 }}>
            {visibleAlerts.length === 0 ? (
              <p>Nenhum alerta recente.</p>
            ) : (
              visibleAlerts.map(al => (
                <li key={al.id} style={{ 
                  padding: '15px', 
                  background: '#fff', 
                  borderLeft: `4px solid ${al.status === 'active' ? '#EF4444' : '#10B981'}`, 
                  marginBottom: '10px', 
                  boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '5px'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <strong style={{ color: al.status === 'active' ? '#EF4444' : '#1E293B' }}>{al.message}</strong>
                    <span style={{ fontSize: '0.8rem', color: '#64748B' }}>Para: {al.target_sector}</span>
                  </div>
                  <small style={{ color: 'var(--text-muted)' }}>
                    <em>Emitido por {al.author} em {new Date(al.created_at).toLocaleString('pt-BR')}</em>
                  </small>
                  {al.status === 'resolved' && (
                    <small style={{ color: '#10B981', fontWeight: 'bold' }}>
                      Resolvido por {al.resolved_by}
                    </small>
                  )}
                </li>
              ))
            )}
          </ul>
        </div>
      )}

      {activeCard === 'ocorrencias' && (
        <div style={{ marginTop: '20px', padding: '30px', background: '#F9FAFB', borderRadius: '8px', border: '1px solid var(--border)' }}>
          <h3 style={{ marginBottom: '15px' }}>Ocorrências (Último Plantão)</h3>
          <ul style={{ listStyle: 'none', padding: 0 }}>
            {lastShiftIncidents.length === 0 ? (
              <p style={{ color: 'var(--text-muted)' }}>Sem ocorrências registradas no último plantão.</p>
            ) : lastShiftIncidents.map(inc => (
              <li key={inc.id} style={{ padding: '10px', background: '#fff', borderLeft: `4px solid ${inc.severity === 'Alta' ? 'var(--brand-danger)' : 'var(--brand-warning)'}`, marginBottom: '10px', boxShadow: '0 1px 2px rgba(0,0,0,0.05)' }}>
                <strong>{inc.hour} - {inc.patientName || 'Geral'}:</strong> {inc.content}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

const AppRoutes = ({ user, onLogout, onLogin, onUpdateOwnPhoto }: { user: any | null, onLogout: () => void, onLogin: (u: any) => void, onUpdateOwnPhoto: (photo: string | null) => void }) => {
  const location = useLocation();
  // Sincronização em tempo real: um único WebSocket para o app inteiro (o hook
  // deduplica entre remounts). Cada tela decide o que fazer com os eventos via
  // useRealtimeRefetch/window.addEventListener('db_changed', ...).
  useRealtimeSync();

  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<Login onLogin={onLogin} />} />
        <Route path="*" element={<Navigate to="/login" />} />
      </Routes>
    )
  }

  // Guard: se o usuário não tem permissão na rota atual, redireciona para "/"
  const requestedPath = location.pathname;
  if (requestedPath !== '/login' && !canAccess(requestedPath, user.role)) {
    return <Navigate to="/" replace />;
  }

  return (
    <MainLayout user={user} onLogout={onLogout}>
        <UpdaterNotification />
        <EmergencyAlertOverlay />
        <SosAlertOverlay user={user} />
        <Routes location={location} key={location.pathname + (location.state?.reset || '')}>
          <Route path="/" element={<PageTransition><Dashboard user={user} /></PageTransition>} />
          <Route path="/administrativo" element={<PageTransition><Administrativo /></PageTransition>} />
          <Route path="/financeiro" element={<PageTransition><FinanceiroModule user={user} /></PageTransition>} />
          <Route path="/recursos-humanos" element={<PageTransition><RecursosHumanos currentUser={user} onUpdateOwnPhoto={onUpdateOwnPhoto} /></PageTransition>} />
          <Route path="/medico" element={<PageTransition><MedicoWrapper /></PageTransition>} />
          <Route path="/enfermagem" element={<PageTransition><Enfermagem /></PageTransition>} />
          <Route path="/psicologia" element={<PageTransition><Psicologia onBack={() => {}} /></PageTransition>} />
          <Route path="/servico-social" element={<PageTransition><ServicoSocial onBack={() => {}} /></PageTransition>} />
          <Route path="/farmacia" element={<PageTransition><Farmacia /></PageTransition>} />
          <Route path="/dossie-regulatorio/:setor" element={<PageTransition><DossiePrintView /></PageTransition>} />
          <Route path="/nutricao" element={<PageTransition><Nutricao onBack={() => {}} /></PageTransition>} />
          <Route path="/monitoria" element={<PageTransition><Monitoria onBack={() => {}} user={user} /></PageTransition>} />
          <Route path="/pts" element={<PageTransition><ProjetoTerapeutico /></PageTransition>} />
          <Route path="/matriciamento" element={<PageTransition><Matriciamento /></PageTransition>} />
          <Route path="/chat" element={<PageTransition><Chat /></PageTransition>} />
          <Route path="/arquivo-morto" element={<PageTransition><ArquivoPermanenteGuard><ArquivoMorto /></ArquivoPermanenteGuard></PageTransition>} />
          <Route path="/auditoria" element={<PageTransition><Auditoria /></PageTransition>} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
    </MainLayout>
  )
}

function App() {
  const [user, setUser] = useState<any | null>(null);
  const [bootstrapping, setBootstrapping] = useState(true);

  // Restaura sessão consultando o main (server-side) — localStorage não é mais
  // fonte de verdade: usuário podia editar e ganhar acesso de Diretor.
  useEffect(() => {
    const ipc = getIpc();
    if (ipc) {
      ipc.getSession().then((s: any) => {
        if (s) setUser(s);
        setBootstrapping(false);
      }).catch(() => setBootstrapping(false));
    } else {
      setBootstrapping(false);
    }
  }, []);

  const handleLogin = (u: any) => setUser(u);

  const handleUpdateOwnPhoto = (photo: string | null) => {
    setUser((prev: any) => prev ? { ...prev, photo_base64: photo } : prev);
  };

  const handleLogout = async () => {
    const ipc = getIpc();
    if (ipc) await ipc.invoke('logout-user');
    clearAuthToken();
    setArchiveUnlocked(false);
    setUser(null);
  };

  if (bootstrapping) {
    return <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh' }}>Carregando…</div>;
  }

  return (
    <HashRouter>
      <AppRoutes user={user} onLogout={handleLogout} onLogin={handleLogin} onUpdateOwnPhoto={handleUpdateOwnPhoto} />
    </HashRouter>
  );
}
export default App

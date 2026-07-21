// Nova Admissão — Stepper único de 5 etapas (Ficha → Faturamento → Contrato →
// Documentos → Arquivo). Substitui os fluxos separados "Nova Internação" e
// "Novo Paciente". Nada é persistido no banco antes da Etapa 5: todo o
// rascunho vive em memória e só é enviado ao concluir, numa única transação
// (create-admissao-completa), evitando registros órfãos se o usuário abandonar
// o assistente no meio do caminho.
import { useEffect, useState } from 'react';
import {
  User, Wallet, ShieldCheck, FileSignature, UploadCloud, ArrowLeft, ArrowRight,
  Check, BedDouble, Printer, X,
} from 'lucide-react';
type Leito = { id: number; leito_nome: string; quarto_nome: string };
import { getIpc } from '../../utils/ipc';
import { useToast } from '../../components/ToastContext';
import { useEscapeKey } from '../../hooks/useEscapeKey';
import { formatCPF, formatRG, formatCEP, formatPhone, formatCurrency } from '../../utils/formatters';
import { compressImageToDataUrl } from '../../utils/imageCompress';
import { Avatar } from '../../components/Avatar';

type Convenio = { id: number; nome: string; valor_diaria_global: number };
type Modalidade = 'PARTICULAR' | 'CONVENIO' | '';
type TipoInternacao = 'VOLUNTARIA' | 'INVOLUNTARIA' | '';

const brl = (v: number) => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const hoje = () => new Date().toLocaleDateString('pt-BR');

const PARENTESCOS = ['Pai', 'Mãe', 'Cônjuge', 'Filho(a)', 'Irmão(ã)', 'Curador(a)', 'Outro'];

const STEPS = [
  { key: 'ficha', label: 'Ficha de Admissão', icon: User },
  { key: 'faturamento', label: 'Faturamento', icon: Wallet },
  { key: 'contrato', label: 'Contrato', icon: ShieldCheck },
  { key: 'documentos', label: 'Documentos', icon: FileSignature },
  { key: 'arquivo', label: 'Digitalização', icon: UploadCloud },
] as const;

function Field({ label, children, span }: { label: string; children: React.ReactNode; span?: number }) {
  return (
    <div style={{ gridColumn: span ? `span ${span}` : undefined }}>
      <label style={{ display: 'block', marginBottom: 6, fontWeight: 600, color: '#475569', fontSize: '0.82rem' }}>{label}</label>
      {children}
    </div>
  );
}

const grid3: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 };

function SectionCard({ icon, titulo, subtitulo, children }: { icon: React.ReactNode; titulo: string; subtitulo?: string; children: React.ReactNode }) {
  return (
    <div className="card" style={{ padding: '20px 22px', border: '1px solid var(--border)', marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18 }}>
        <div style={{
          width: 34, height: 34, borderRadius: 9, display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'var(--brand-primary)10', color: 'var(--brand-primary)', flexShrink: 0,
        }}>{icon}</div>
        <div>
          <div style={{ fontWeight: 700, color: 'var(--text-main)' }}>{titulo}</div>
          {subtitulo && <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: 2 }}>{subtitulo}</div>}
        </div>
      </div>
      {children}
    </div>
  );
}

export function NovaAdmissaoStepper({ onBack, onSaved }: { onBack?: () => void; onSaved?: () => void } = {}) {
  const { addToast } = useToast();
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [convenios, setConvenios] = useState<Convenio[]>([]);
  const [leitos, setLeitos] = useState<Leito[]>([]);
  const [leitoId, setLeitoId] = useState('');

  // Etapa 1 — Paciente
  const [nome, setNome] = useState(''); const [nascimento, setNascimento] = useState('');
  const [sexo, setSexo] = useState(''); const [cpf, setCpf] = useState('');
  const [fotoPaciente, setFotoPaciente] = useState<string | null>(null); // já comprimida (compressImageToDataUrl)

  // Etapa 1 — Responsável Legal (sempre obrigatório)
  const [legal, setLegal] = useState({ nome: '', cpf: '', rg: '', parentesco: '', telefone: '' });
  const setLegalF = (k: keyof typeof legal, v: string) => setLegal(prev => ({ ...prev, [k]: v }));

  // Etapa 2 — Faturamento
  const [modalidade, setModalidade] = useState<Modalidade>('');
  const [mensalidade, setMensalidade] = useState('');
  const [diaVenc, setDiaVenc] = useState('5');
  const [convenioId, setConvenioId] = useState('');

  // Etapa 3 — Contrato
  const [tipoInternacao, setTipoInternacao] = useState<TipoInternacao>('');
  const [r, setR] = useState({ nome: '', cpf: '', email: '', celular: '', cep: '', logradouro: '', numero: '', bairro: '', cidade: '', estado: '' });
  const setRf = (k: keyof typeof r, v: string) => setR(prev => ({ ...prev, [k]: v }));

  // Etapa 5 — Pacote assinado
  const [pacote, setPacote] = useState<{ nome: string; tipo: string; url: string } | null>(null);
  const [dragOver, setDragOver] = useState(false);

  useEscapeKey(() => { if (onBack) onBack(); }, !!onBack);

  const fetchLeitosLivres = () => {
    const ipc = getIpc();
    if (ipc) ipc.invoke('get-leitos-livres').then(setLeitos).catch((e: any) => addToast(e?.message || 'Falha ao carregar leitos.', 'error'));
  };

  useEffect(() => {
    const ipc = getIpc();
    if (ipc) ipc.invoke('fin-list-convenios').then(setConvenios).catch((e: any) => addToast(e?.message || 'Falha ao carregar convênios.', 'error'));
    fetchLeitosLivres();
  }, []);

  // Reconsulta ao entrar na Etapa 1 — reflete leitos que ficaram livres/ocupados
  // em outra tela enquanto o usuário navegava pelo wizard.
  useEffect(() => { if (step === 0) fetchLeitosLivres(); }, [step]);

  const convenioSel = convenios.find(c => String(c.id) === convenioId);

  const buscaCep = async (raw: string) => {
    const cep = raw.replace(/\D/g, '');
    setRf('cep', formatCEP(raw));
    if (cep.length === 8) {
      try {
        const res = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
        const d = await res.json();
        if (!d.erro) setR(prev => ({ ...prev, logradouro: d.logradouro || '', bairro: d.bairro || '', cidade: d.localidade || '', estado: d.uf || '' }));
      } catch { /* offline: preenchimento manual */ }
    }
  };

  const pacienteOk = !!nome.trim();
  const legalOk = ['nome', 'cpf', 'parentesco', 'telefone'].every(k => legal[k as keyof typeof legal].trim());
  const leitoOk = !!leitoId;
  const step1Ok = pacienteOk && legalOk && leitoOk;

  const faturamentoOk = modalidade === 'PARTICULAR' ? !!mensalidade : modalidade === 'CONVENIO' ? !!convenioId : false;

  const respObrig = modalidade === 'PARTICULAR';
  const respOk = !respObrig || (['nome', 'cpf', 'email', 'celular', 'cep', 'logradouro', 'numero', 'bairro', 'cidade', 'estado'] as const).every(k => r[k].trim());
  const step3Ok = !!tipoInternacao && respOk;

  const canAdvance = [step1Ok, faturamentoOk, step3Ok, true, false][step];

  const goNext = () => {
    if (!canAdvance && step !== 4) {
      if (step === 0) addToast(!pacienteOk ? 'Informe o nome do paciente.' : !legalOk ? 'Complete os dados do Responsável Legal.' : 'Selecione a Designação de Leito.', 'error');
      else if (step === 1) addToast('Complete a modalidade de faturamento.', 'error');
      else if (step === 2) addToast(!tipoInternacao ? 'Selecione o tipo de internação.' : 'Preencha os dados do Responsável Financeiro.', 'error');
      return;
    }
    setStep(s => Math.min(s + 1, STEPS.length - 1));
  };
  const goBack = () => step === 0 ? onBack?.() : setStep(s => Math.max(s - 1, 0));

  const handleFile = (file: File) => {
    if (file.type !== 'application/pdf') { addToast('Anexe o pacote assinado em PDF.', 'error'); return; }
    const reader = new FileReader();
    reader.onload = ev => setPacote({ nome: file.name, tipo: file.type, url: ev.target?.result as string });
    reader.readAsDataURL(file);
  };

  const handleConcluir = async () => {
    if (!pacote) { addToast('Anexe o pacote de admissão assinado (PDF).', 'error'); return; }
    setSaving(true);
    try {
      const res = await getIpc()!.invoke('create-admissao-completa', {
        patient: {
          name: nome.trim(), birth_date: nascimento, sex: sexo, cpf,
          resp_name: legal.nome.trim(), resp_cpf: legal.cpf.trim(), resp_rg: legal.rg.trim(),
          resp_phone: legal.telefone.trim(), resp_parentesco: legal.parentesco.trim(),
        },
        modalidade,
        convenio_id: modalidade === 'CONVENIO' ? Number(convenioId) : undefined,
        valor_mensalidade: modalidade === 'PARTICULAR' ? mensalidade : undefined,
        dia_vencimento: modalidade === 'PARTICULAR' ? Number(diaVenc) : undefined,
        tipo_internacao: tipoInternacao,
        responsavel: respObrig ? r : undefined,
        leito_id: Number(leitoId),
        pacote: { arquivo_nome: pacote.nome, arquivo_tipo: pacote.tipo, arquivo_url: pacote.url },
      });
      if (fotoPaciente) {
        // Foto vive fora da transação principal (arquivo em disco não é
        // transacional) — mesmo padrão já usado pelo formulário antigo de paciente.
        getIpc()!.invoke('save-photo', {
          patientId: res.patientId, base64Data: fotoPaciente, type: 'profile', dateAdded: new Date().toISOString(),
        }).catch(() => addToast('Admissão concluída, mas houve falha ao salvar a foto do paciente.', 'error'));
      }
      addToast(`Admissão concluída — paciente internado (contrato #${res.contratoId}).`, 'success');
      onSaved?.();
    } catch (e: any) {
      addToast(e?.message || 'Erro ao concluir admissão.', 'error');
    } finally { setSaving(false); }
  };

  return (
    <div style={{ maxWidth: 960, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16, paddingBottom: 40 }}>
      {/* Cabeçalho */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        {onBack && (
          <button onClick={onBack} className="btn" title="Cancelar"
            style={{ background: 'transparent', border: '1px solid var(--border)', color: 'var(--text-muted)', padding: '8px 12px', display: 'flex', alignItems: 'center', gap: 6 }}>
            <X size={18} /> Cancelar
          </button>
        )}
        <BedDouble size={26} color="var(--brand-primary)" />
        <div>
          <h2 className="page-title" style={{ margin: 0 }}>Nova Admissão</h2>
          <p style={{ color: 'var(--text-muted)', margin: '2px 0 0' }}>Assistente de 5 etapas — do cadastro ao pacote de contrato assinado.</p>
        </div>
      </div>

      {/* Indicador de etapas */}
      <div style={{ display: 'flex', gap: 8 }}>
        {STEPS.map((s, i) => {
          const Icon = s.icon;
          const active = i === step; const done = i < step;
          return (
            <div key={s.key} style={{
              flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, padding: '10px 4px',
              borderRadius: 10, background: active ? 'rgba(255,255,255,0.08)' : 'transparent',
              border: active ? '1px solid rgba(255,255,255,0.3)' : '1px solid transparent',
            }}>
              <div style={{
                width: 30, height: 30, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: done ? '#10B981' : active ? '#ffffff' : 'rgba(255,255,255,0.1)',
                color: done ? 'white' : active ? '#253a4b' : 'rgba(255,255,255,0.7)',
                border: !done && !active ? '1px solid rgba(255,255,255,0.2)' : 'none',
                boxShadow: active ? '0 2px 6px rgba(0,0,0,0.25)' : 'none',
              }}>{done ? <Check size={16} /> : <Icon size={15} />}</div>
              <span style={{
                fontSize: '0.72rem', fontWeight: active ? 700 : 600, textAlign: 'center',
                color: active ? '#ffffff' : 'rgba(255,255,255,0.6)',
              }}>{s.label}</span>
            </div>
          );
        })}
      </div>

      {/* ETAPA 1 — Ficha de Admissão */}
      {step === 0 && (
        <>
          <SectionCard icon={<User size={19} />} titulo="Dados do Paciente" subtitulo="Nome, nascimento, sexo, CPF">
            <div style={{ display: 'flex', gap: 20, marginBottom: 18, alignItems: 'center' }}>
              <Avatar src={fotoPaciente} name={nome} size={72} />
              <div>
                <label className="btn" style={{ background: '#F1F5F9', color: '#334155', display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', padding: '8px 14px' }}>
                  {fotoPaciente ? 'Trocar foto' : 'Foto do Paciente (opcional)'}
                  <input type="file" accept="image/*" style={{ display: 'none' }} onChange={async e => {
                    const file = e.target.files?.[0]; if (!file) return;
                    setFotoPaciente(await compressImageToDataUrl(file));
                  }} />
                </label>
                {fotoPaciente && <button type="button" onClick={() => setFotoPaciente(null)} style={{ marginLeft: 10, background: 'transparent', border: 'none', color: '#EF4444', cursor: 'pointer', fontSize: '0.85rem' }}>Remover</button>}
              </div>
            </div>
            <div style={grid3}>
              <Field label="Nome completo *" span={3}>
                <input className="form-input" value={nome} onChange={e => setNome(e.target.value)} placeholder="Nome do paciente" />
              </Field>
              <Field label="Data de nascimento">
                <input type="date" className="form-input" value={nascimento} onChange={e => setNascimento(e.target.value)} />
              </Field>
              <Field label="Sexo">
                <select className="form-input" value={sexo} onChange={e => setSexo(e.target.value)}>
                  <option value="">Selecione...</option><option>Masculino</option><option>Feminino</option><option>Outro</option>
                </select>
              </Field>
              <Field label="CPF">
                <input className="form-input" value={cpf} onChange={e => setCpf(formatCPF(e.target.value))} placeholder="000.000.000-00" />
              </Field>
            </div>
          </SectionCard>

          <SectionCard icon={<ShieldCheck size={19} />} titulo="Dados do Responsável Legal" subtitulo="Obrigatório — essencial para internações involuntárias">
            <div style={grid3}>
              <Field label="Nome completo *" span={2}>
                <input className="form-input" value={legal.nome} onChange={e => setLegalF('nome', e.target.value)} />
              </Field>
              <Field label="CPF *">
                <input className="form-input" value={legal.cpf} onChange={e => setLegalF('cpf', formatCPF(e.target.value))} placeholder="000.000.000-00" />
              </Field>
              <Field label="RG">
                <input className="form-input" value={legal.rg} onChange={e => setLegalF('rg', formatRG(e.target.value))} />
              </Field>
              <Field label="Parentesco *">
                <select className="form-input" value={legal.parentesco} onChange={e => setLegalF('parentesco', e.target.value)}>
                  <option value="">Selecione...</option>
                  {PARENTESCOS.map(p => <option key={p}>{p}</option>)}
                </select>
              </Field>
              <Field label="Contato (telefone) *">
                <input className="form-input" value={legal.telefone} onChange={e => setLegalF('telefone', formatPhone(e.target.value))} placeholder="(00) 0 0000-0000" />
              </Field>
            </div>
          </SectionCard>

          <SectionCard icon={<BedDouble size={19} />} titulo="Designação de Leito" subtitulo="Apenas leitos livres aparecem nesta lista">
            <div style={grid3}>
              <Field label="Leito *" span={3}>
                <select className="form-input" value={leitoId} onChange={e => setLeitoId(e.target.value)}>
                  <option value="">Selecione o leito...</option>
                  {leitos.map(l => <option key={l.id} value={l.id}>{l.quarto_nome} — {l.leito_nome}</option>)}
                </select>
                {leitos.length === 0 && <div style={{ fontSize: '0.78rem', color: '#EF4444', marginTop: 6 }}>Nenhum leito livre no momento.</div>}
              </Field>
            </div>
          </SectionCard>
        </>
      )}

      {/* ETAPA 2 — Modalidade de Faturamento */}
      {step === 1 && (
        <SectionCard icon={<Wallet size={19} />} titulo="Modalidade de Faturamento" subtitulo="Particular ou Convênio">
          <div style={{ display: 'flex', gap: 12, marginBottom: 20 }}>
            {(['PARTICULAR', 'CONVENIO'] as const).map(m => {
              const active = modalidade === m;
              return (
                <button key={m} onClick={() => setModalidade(m)} style={{
                  flex: 1, padding: '14px', borderRadius: 10, cursor: 'pointer', fontWeight: 700,
                  border: active ? '2px solid var(--brand-primary)' : '1px solid var(--border)',
                  background: active ? 'var(--brand-primary)0D' : 'transparent',
                  color: active ? 'var(--brand-primary)' : 'var(--text-muted)',
                }}>{m === 'PARTICULAR' ? 'Particular' : 'Convênio'}</button>
              );
            })}
          </div>

          {modalidade === 'PARTICULAR' && (
            <div style={grid3}>
              <Field label="Valor da mensalidade *">
                <input className="form-input" value={mensalidade} onChange={e => setMensalidade(formatCurrency(e.target.value))} placeholder="R$ 0,00" />
              </Field>
              <Field label="Dia de vencimento">
                <select className="form-input" value={diaVenc} onChange={e => setDiaVenc(e.target.value)}>
                  {[5, 10, 15, 20, 25].map(d => <option key={d} value={d}>Dia {d}</option>)}
                </select>
              </Field>
            </div>
          )}

          {modalidade === 'CONVENIO' && (
            <div style={grid3}>
              <Field label="Convênio *" span={2}>
                <select className="form-input" value={convenioId} onChange={e => setConvenioId(e.target.value)}>
                  <option value="">Selecione o convênio...</option>
                  {convenios.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
                </select>
              </Field>
              <Field label="Diária global (contratada)">
                <input className="form-input" readOnly value={convenioSel ? brl(convenioSel.valor_diaria_global) : '—'}
                  style={{ background: '#F1F5F9', color: 'var(--text-muted)', cursor: 'not-allowed' }} />
              </Field>
            </div>
          )}
        </SectionCard>
      )}

      {/* ETAPA 3 — Contrato */}
      {step === 2 && (
        <>
          <SectionCard icon={<ShieldCheck size={19} />} titulo="Tipo de Internação">
            <div style={{ display: 'flex', gap: 12, marginBottom: modalidade === 'PARTICULAR' ? 20 : 0 }}>
              {(['VOLUNTARIA', 'INVOLUNTARIA'] as const).map(t => {
                const active = tipoInternacao === t;
                return (
                  <button key={t} onClick={() => setTipoInternacao(t)} style={{
                    flex: 1, padding: '14px', borderRadius: 10, cursor: 'pointer', fontWeight: 700,
                    border: active ? '2px solid var(--brand-primary)' : '1px solid var(--border)',
                    background: active ? 'var(--brand-primary)0D' : 'transparent',
                    color: active ? 'var(--brand-primary)' : 'var(--text-muted)',
                  }}>{t === 'VOLUNTARIA' ? 'Voluntária' : 'Involuntária'}</button>
                );
              })}
            </div>
          </SectionCard>

          {modalidade === 'PARTICULAR' && (
            <SectionCard icon={<ShieldCheck size={19} />} titulo="Responsável Financeiro" subtitulo="KYC obrigatório para emissão de boletos">
              <div style={grid3}>
                <Field label="Nome completo *" span={2}><input className="form-input" value={r.nome} onChange={e => setRf('nome', e.target.value)} /></Field>
                <Field label="CPF *"><input className="form-input" value={r.cpf} onChange={e => setRf('cpf', formatCPF(e.target.value))} placeholder="000.000.000-00" /></Field>
                <Field label="E-mail *"><input className="form-input" value={r.email} onChange={e => setRf('email', e.target.value)} placeholder="email@exemplo.com" /></Field>
                <Field label="Celular *"><input className="form-input" value={r.celular} onChange={e => setRf('celular', formatPhone(e.target.value))} placeholder="(00) 0 0000-0000" /></Field>
                <Field label="CEP *"><input className="form-input" value={r.cep} onChange={e => buscaCep(e.target.value)} placeholder="00000-000" maxLength={9} /></Field>
                <Field label="Logradouro *" span={2}><input className="form-input" value={r.logradouro} onChange={e => setRf('logradouro', e.target.value)} /></Field>
                <Field label="Número *"><input className="form-input" value={r.numero} onChange={e => setRf('numero', e.target.value)} /></Field>
                <Field label="Bairro *"><input className="form-input" value={r.bairro} onChange={e => setRf('bairro', e.target.value)} /></Field>
                <Field label="Cidade *"><input className="form-input" value={r.cidade} onChange={e => setRf('cidade', e.target.value)} /></Field>
                <Field label="Estado *"><input className="form-input" value={r.estado} onChange={e => setRf('estado', e.target.value.toUpperCase())} maxLength={2} placeholder="UF" /></Field>
              </div>
            </SectionCard>
          )}

          {tipoInternacao && (
            <SectionCard icon={<FileSignature size={19} />} titulo="Prévia do Contrato" subtitulo={`Modelo ${tipoInternacao === 'VOLUNTARIA' ? 'Voluntária' : 'Involuntária'} — texto placeholder, customização futura`}>
              <ContratoTexto tipo={tipoInternacao} nomePaciente={nome || '[Nome do Paciente]'} cpfPaciente={cpf || '[CPF]'}
                nomeResp={legal.nome || '[Nome do Responsável Legal]'} cpfResp={legal.cpf || '[CPF]'} parentesco={legal.parentesco || '[Parentesco]'} />
            </SectionCard>
          )}
        </>
      )}

      {/* ETAPA 4 — Geração de Documentos */}
      {step === 3 && (
        <SectionCard icon={<FileSignature size={19} />} titulo="Pacote Legal de Admissão" subtitulo="Documentos prontos para impressão em A4">
          <PacotePreview
            nome={nome} cpf={cpf} nascimento={nascimento} sexo={sexo}
            legal={legal} tipoInternacao={tipoInternacao} modalidade={modalidade}
            mensalidade={mensalidade} convenioSel={convenioSel} r={r}
            leitoLabel={leitos.find(l => String(l.id) === leitoId) ? `${leitos.find(l => String(l.id) === leitoId)!.quarto_nome} — ${leitos.find(l => String(l.id) === leitoId)!.leito_nome}` : '—'}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
            <button className="btn" onClick={() => window.print()} style={{ background: '#8B5CF6', color: 'white', display: 'flex', alignItems: 'center', gap: 8, padding: '12px 24px' }}>
              <Printer size={18} /> Imprimir Pacote de Admissão
            </button>
          </div>
        </SectionCard>
      )}

      {/* ETAPA 5 — Digitalização e Arquivo */}
      {step === 4 && (
        <SectionCard icon={<UploadCloud size={19} />} titulo="Digitalização e Arquivo Permanente" subtitulo="Após a assinatura física, anexe o pacote assinado (PDF)">
          <div
            onDragOver={e => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={e => { e.preventDefault(); setDragOver(false); const f = e.dataTransfer.files?.[0]; if (f) handleFile(f); }}
            style={{
              border: `2px dashed ${dragOver ? 'var(--brand-primary)' : '#CBD5E1'}`, borderRadius: 12, padding: '40px 20px',
              textAlign: 'center', background: dragOver ? 'var(--brand-primary)0D' : '#F8FAFC', transition: 'all .15s',
            }}
          >
            <UploadCloud size={36} color={dragOver ? 'var(--brand-primary)' : '#94A3B8'} style={{ marginBottom: 10 }} />
            {pacote ? (
              <div>
                <div style={{ fontWeight: 700, color: 'var(--text-main)' }}>{pacote.nome}</div>
                <div style={{ fontSize: '0.8rem', color: '#10B981', marginTop: 4 }}>Pronto para concluir a admissão.</div>
                <button className="btn" onClick={() => setPacote(null)} style={{ marginTop: 12, background: 'transparent', border: '1px solid var(--border)', color: 'var(--text-muted)' }}>Trocar arquivo</button>
              </div>
            ) : (
              <>
                <div style={{ color: 'var(--text-muted)', marginBottom: 10 }}>Arraste o Pacote Assinado (PDF) aqui, ou</div>
                <label className="btn btn-outline" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  Escolher arquivo
                  <input type="file" accept="application/pdf" style={{ display: 'none' }} onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); }} />
                </label>
              </>
            )}
          </div>
        </SectionCard>
      )}

      {/* Navegação */}
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginTop: 4 }}>
        <button className="btn" onClick={goBack}
          style={{ background: 'transparent', border: '1px solid var(--border)', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 8, padding: '12px 24px' }}>
          <ArrowLeft size={18} /> {step === 0 ? 'Cancelar' : 'Voltar'}
        </button>
        {step < STEPS.length - 1 ? (
          <button className="btn" onClick={goNext}
            style={{ background: 'var(--brand-primary)', color: 'white', display: 'flex', alignItems: 'center', gap: 8, padding: '12px 24px' }}>
            Próximo <ArrowRight size={18} />
          </button>
        ) : (
          <button className="btn" onClick={handleConcluir} disabled={saving || !pacote}
            style={{ background: '#10B981', color: 'white', display: 'flex', alignItems: 'center', gap: 8, padding: '12px 24px', opacity: (!pacote || saving) ? 0.6 : 1 }}>
            <Check size={18} /> {saving ? 'Concluindo…' : 'Concluir Admissão'}
          </button>
        )}
      </div>
    </div>
  );
}

// Texto placeholder do contrato — merge de variáveis do rascunho. Marcado para
// customização jurídica futura (texto real do modelo ainda não definido).
function ContratoTexto({ tipo, nomePaciente, cpfPaciente, nomeResp, cpfResp, parentesco }: {
  tipo: TipoInternacao; nomePaciente: string; cpfPaciente: string; nomeResp: string; cpfResp: string; parentesco: string;
}) {
  return (
    <div style={{ fontSize: '0.85rem', color: '#334155', lineHeight: 1.7, background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 10, padding: 20, maxHeight: 260, overflowY: 'auto' }}>
      <p><strong>CONTRATO DE PRESTAÇÃO DE SERVIÇOS DE INTERNAÇÃO {tipo === 'VOLUNTARIA' ? 'VOLUNTÁRIA' : 'INVOLUNTÁRIA'}</strong></p>
      <p>Pelo presente instrumento, de um lado a CONTRATADA, e de outro o paciente <strong>{nomePaciente}</strong>, CPF {cpfPaciente},
        {tipo === 'INVOLUNTARIA' ? <> representado por seu responsável legal <strong>{nomeResp}</strong> ({parentesco}), CPF {cpfResp}, nos termos da Lei nº 10.216/2001,</> : <> assistido por seu responsável legal <strong>{nomeResp}</strong> ({parentesco}), CPF {cpfResp},</>} têm entre si justo e contratado o presente termo de internação, cujas cláusulas serão detalhadas em modelo definitivo a ser customizado.</p>
      <p><em>[Texto placeholder — modelo jurídico completo a ser customizado futuramente.]</em></p>
    </div>
  );
}

// Preview compacto (não-print) dos 5 documentos do pacote, na própria Etapa 4.
// O CSS de impressão A4 real (@page) fica em PacoteAdmissaoPrintView.
function PacotePreview({ nome, cpf, nascimento, sexo, legal, tipoInternacao, modalidade, mensalidade, convenioSel, r, leitoLabel }: any) {
  const docs = [
    'Ficha Cadastral', 'Contrato Completo', 'TCLE (Termo de Consentimento)',
    'Termo de Responsabilidade Financeira', 'Termo de Guarda de Pertences',
  ];
  return (
    <>
      <style>{`
        @media print {
          @page { size: A4; margin: 0; }
          .no-print { display: none !important; }
          body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
        .a4-page {
          width: 210mm; min-height: 297mm; box-sizing: border-box; padding: 16mm;
          margin: 0 auto 8px auto; background: white; page-break-after: always; break-after: page;
        }
        .a4-page h2 { text-align: center; margin-bottom: 4px; }
        .a4-page .sub { text-align: center; color: #64748B; margin-bottom: 24px; font-size: 12px; }
        .a4-page p { font-size: 13px; color: #1E293B; line-height: 1.7; }
        .assinatura-linha { border-top: 1px solid #1E293B; margin-top: 60px; padding-top: 6px; font-size: 12px; }
      `}</style>
      <div style={{ display: 'grid', gap: 10 }}>
        {docs.map(d => (
          <div key={d} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 8 }}>
            <FileSignature size={16} color="var(--brand-primary)" />
            <span style={{ fontWeight: 600, color: 'var(--text-main)', fontSize: '0.88rem' }}>{d}</span>
          </div>
        ))}
      </div>
      <div id="printable-pacote-admissao">
        <div className="a4-page">
          <h2>Ficha Cadastral</h2>
          <div className="sub">Emitida em {hoje()}</div>
          <p><strong>Paciente:</strong> {nome || '—'}<br />
            <strong>CPF:</strong> {cpf || '—'} &nbsp; <strong>Nascimento:</strong> {nascimento || '—'} &nbsp; <strong>Sexo:</strong> {sexo || '—'}</p>
          <p><strong>Responsável Legal:</strong> {legal.nome || '—'} ({legal.parentesco || '—'})<br />
            <strong>CPF:</strong> {legal.cpf || '—'} &nbsp; <strong>Contato:</strong> {legal.telefone || '—'}</p>
          <p><strong>Modalidade:</strong> {modalidade === 'PARTICULAR' ? `Particular — ${mensalidade || 'R$ 0,00'}` : modalidade === 'CONVENIO' ? `Convênio — ${convenioSel?.nome || '—'}` : '—'}<br />
            <strong>Leito:</strong> {leitoLabel}</p>
        </div>
        <div className="a4-page">
          <h2>Contrato Completo</h2>
          <div className="sub">Internação {tipoInternacao === 'VOLUNTARIA' ? 'Voluntária' : 'Involuntária'}</div>
          <ContratoTexto tipo={tipoInternacao} nomePaciente={nome || '—'} cpfPaciente={cpf || '—'} nomeResp={legal.nome || '—'} cpfResp={legal.cpf || '—'} parentesco={legal.parentesco || '—'} />
          <div className="assinatura-linha">Assinatura do Responsável Legal</div>
        </div>
        <div className="a4-page">
          <h2>TCLE — Termo de Consentimento Livre e Esclarecido</h2>
          <p><em>[Texto placeholder — a ser customizado futuramente.]</em> Declaro estar ciente dos procedimentos, riscos e benefícios associados à internação de {nome || '[paciente]'}.</p>
          <div className="assinatura-linha">Assinatura</div>
        </div>
        <div className="a4-page">
          <h2>Termo de Responsabilidade Financeira</h2>
          <p><em>[Texto placeholder — a ser customizado futuramente.]</em> {modalidade === 'PARTICULAR' ? `${r?.nome || '[Responsável Financeiro]'} assume a responsabilidade financeira pela mensalidade de ${mensalidade || 'R$ 0,00'}.` : `Cobertura via convênio ${convenioSel?.nome || '—'}.`}</p>
          <div className="assinatura-linha">Assinatura do Responsável Financeiro</div>
        </div>
        <div className="a4-page">
          <h2>Termo de Guarda de Pertences</h2>
          <p><em>[Texto placeholder — a ser customizado futuramente.]</em> Relação de pertences entregues à guarda da instituição no ato da admissão de {nome || '[paciente]'}.</p>
          <div className="assinatura-linha">Assinatura</div>
        </div>
      </div>
    </>
  );
}

export default NovaAdmissaoStepper;

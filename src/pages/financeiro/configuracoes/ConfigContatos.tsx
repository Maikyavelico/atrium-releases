// Painel Segmentado de Contatos — 4 abas: Clientes | Fornecedores | Funcionários | Sócios.
// Clientes/Funcionários são somente-leitura (fonte única: patients/collaborators).
// Fornecedores/Sócios têm CRUD próprio (não existem em outro módulo).
import { useEffect, useState } from 'react';
import { Plus, Users, Truck, Briefcase, Handshake, Eye } from 'lucide-react';
import { getIpc } from '../../../utils/ipc';
import { useToast } from '../../../components/ToastContext';
import { formatCPF, formatCNPJ, formatCEP, formatPhone } from '../../../utils/formatters';
import { BANKS } from '../../../data/banks';

type Contato = {
  id: number; nome: string; documento: string; tipo_documento: string; email: string; telefone: string;
  bank_code: string; agency: string; account_number: string; account_type: string; pix_key: string;
  cep: string; logradouro: string; numero: string; bairro: string; cidade: string; estado: string;
  status: string; participacao_pct?: number;
};
const emptyContato = () => ({
  nome: '', documento: '', tipo_documento: 'CNPJ', email: '', telefone: '',
  bank_code: '', agency: '', account_number: '', account_type: 'Corrente', pix_key: '',
  cep: '', logradouro: '', numero: '', bairro: '', cidade: '', estado: '', participacao_pct: '',
});

const SUBTABS = [
  { key: 'clientes', label: 'Clientes', icon: <Users size={15} /> },
  { key: 'fornecedores', label: 'Fornecedores', icon: <Truck size={15} /> },
  { key: 'funcionarios', label: 'Funcionários', icon: <Briefcase size={15} /> },
  { key: 'socios', label: 'Sócios', icon: <Handshake size={15} /> },
];

export function ConfigContatos() {
  const { addToast } = useToast();
  const [sub, setSub] = useState('clientes');
  const [patients, setPatients] = useState<any[]>([]);
  const [collaborators, setCollaborators] = useState<any[]>([]);
  const [fornecedores, setFornecedores] = useState<Contato[]>([]);
  const [socios, setSocios] = useState<Contato[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Contato | null>(null);
  const [form, setForm] = useState<any>(emptyContato());
  const [busy, setBusy] = useState(false);

  const fetchAll = async () => {
    const ipc = getIpc(); if (!ipc) return;
    const [pts, cols, forns, socs] = await Promise.all([
      ipc.invoke('get-all-patients').catch(() => []),
      ipc.invoke('get-collaborators').catch(() => []),
      ipc.invoke('fin-list-fornecedores').catch(() => []),
      ipc.invoke('fin-list-socios').catch(() => []),
    ]);
    setPatients(pts || []); setCollaborators(cols || []); setFornecedores(forns || []); setSocios(socs || []);
  };
  useEffect(() => { fetchAll(); }, []);

  const isSocio = sub === 'socios';
  const table = isSocio ? 'socio' : 'fornecedor';

  const openNew = () => { setEditing(null); setForm(emptyContato()); setFormOpen(true); };
  const openEdit = (c: Contato) => { setEditing(c); setForm({ ...c, participacao_pct: c.participacao_pct != null ? String(c.participacao_pct) : '' }); setFormOpen(true); };

  const handleSave = async () => {
    if (!form.nome.trim()) { addToast('Nome é obrigatório.', 'error'); return; }
    setBusy(true);
    try {
      const ipc = getIpc()!;
      const channel = editing ? `fin-update-${table}` : `fin-create-${table}`;
      await ipc.invoke(channel, { ...form, id: editing?.id });
      addToast(editing ? 'Contato atualizado com sucesso!' : 'Contato cadastrado com sucesso!', 'success');
      setFormOpen(false);
      fetchAll();
    } catch (e: any) {
      addToast(`Erro ao salvar contato: ${e?.message || e}`, 'error');
    } finally { setBusy(false); }
  };

  const buscaCep = async (raw: string) => {
    const cep = raw.replace(/\D/g, '');
    setForm({ ...form, cep: formatCEP(raw) });
    if (cep.length === 8) {
      try {
        const res = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
        const d = await res.json();
        if (!d.erro) setForm((prev: any) => ({ ...prev, logradouro: d.logradouro || '', bairro: d.bairro || '', cidade: d.localidade || '', estado: d.uf || '' }));
      } catch { /* offline */ }
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div>
        <h3 style={{ margin: 0 }}>Contatos</h3>
        <p style={{ color: 'var(--text-muted)', margin: '4px 0 0', fontSize: '0.85rem' }}>Clientes e Funcionários vêm dos cadastros globais (somente leitura). Fornecedores e Sócios são geridos aqui.</p>
      </div>

      {/* Sub-abas */}
      <div style={{ display: 'flex', gap: 4, borderBottom: '1px solid var(--border)' }}>
        {SUBTABS.map(t => {
          const active = sub === t.key;
          return (
            <button key={t.key} onClick={() => setSub(t.key)} style={{
              display: 'flex', alignItems: 'center', gap: 6, padding: '10px 14px', border: 'none', background: 'transparent',
              cursor: 'pointer', fontWeight: 600, fontSize: '0.85rem',
              color: active ? 'var(--brand-primary)' : 'var(--text-muted)',
              borderBottom: active ? '2px solid var(--brand-primary)' : '2px solid transparent', marginBottom: -1,
            }}>{t.icon}{t.label}</button>
          );
        })}
      </div>

      {/* CLIENTES — somente leitura, de patients */}
      {sub === 'clientes' && (
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ padding: '10px 16px', background: '#F8FAFC', fontSize: '0.78rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
            <Eye size={13} /> Somente leitura — fonte: cadastro de Pacientes/Internados
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr style={{ background: '#F8FAFC', textAlign: 'left' }}>
              {['Nome', 'CPF', 'Responsável', 'Modalidade', 'Status'].map(h => <th key={h} style={{ padding: '10px 16px', fontSize: '0.78rem', color: 'var(--text-muted)' }}>{h}</th>)}
            </tr></thead>
            <tbody>
              {patients.length === 0 ? <tr><td colSpan={5} style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)' }}>Nenhum paciente.</td></tr> :
                patients.map(p => (
                  <tr key={p.id} style={{ borderTop: '1px solid #F1F5F9' }}>
                    <td style={{ padding: '9px 16px', fontWeight: 600 }}>{p.name}</td>
                    <td style={{ padding: '9px 16px' }}>{formatCPF(p.cpf || '')}</td>
                    <td style={{ padding: '9px 16px' }}>{p.resp_name || '—'}</td>
                    <td style={{ padding: '9px 16px' }}>{p.modality || '—'}</td>
                    <td style={{ padding: '9px 16px' }}>{p.status}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}

      {/* FUNCIONÁRIOS — somente leitura, de collaborators */}
      {sub === 'funcionarios' && (
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ padding: '10px 16px', background: '#F8FAFC', fontSize: '0.78rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
            <Eye size={13} /> Somente leitura — fonte: cadastro de Recursos Humanos
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr style={{ background: '#F8FAFC', textAlign: 'left' }}>
              {['Nome', 'Cargo', 'Contrato', 'E-mail', 'Status'].map(h => <th key={h} style={{ padding: '10px 16px', fontSize: '0.78rem', color: 'var(--text-muted)' }}>{h}</th>)}
            </tr></thead>
            <tbody>
              {collaborators.length === 0 ? <tr><td colSpan={5} style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)' }}>Nenhum colaborador.</td></tr> :
                collaborators.map(c => (
                  <tr key={c.id} style={{ borderTop: '1px solid #F1F5F9' }}>
                    <td style={{ padding: '9px 16px', fontWeight: 600 }}>{c.name}</td>
                    <td style={{ padding: '9px 16px' }}>{c.role}</td>
                    <td style={{ padding: '9px 16px' }}>{c.contract_type || '—'}</td>
                    <td style={{ padding: '9px 16px' }}>{c.email || '—'}</td>
                    <td style={{ padding: '9px 16px' }}>{c.status}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}

      {/* FORNECEDORES / SÓCIOS — CRUD */}
      {(sub === 'fornecedores' || sub === 'socios') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button className="btn" onClick={openNew} style={{ background: 'var(--brand-primary)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Plus size={16} /> Novo {isSocio ? 'Sócio' : 'Fornecedor'}
            </button>
          </div>
          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr style={{ background: '#F8FAFC', textAlign: 'left' }}>
                {['Nome', 'Documento', 'E-mail', 'Telefone', isSocio ? 'Participação' : 'Status', ''].map(h => <th key={h} style={{ padding: '10px 16px', fontSize: '0.78rem', color: 'var(--text-muted)' }}>{h}</th>)}
              </tr></thead>
              <tbody>
                {(isSocio ? socios : fornecedores).length === 0 ? (
                  <tr><td colSpan={6} style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)' }}>Nenhum registro.</td></tr>
                ) : (isSocio ? socios : fornecedores).map(c => (
                  <tr key={c.id} style={{ borderTop: '1px solid #F1F5F9', opacity: c.status === 'Ativo' ? 1 : 0.55 }}>
                    <td style={{ padding: '9px 16px', fontWeight: 600 }}>{c.nome}</td>
                    <td style={{ padding: '9px 16px' }}>{c.tipo_documento === 'CNPJ' ? formatCNPJ(c.documento) : formatCPF(c.documento)}</td>
                    <td style={{ padding: '9px 16px' }}>{c.email || '—'}</td>
                    <td style={{ padding: '9px 16px' }}>{formatPhone(c.telefone || '')}</td>
                    <td style={{ padding: '9px 16px' }}>{isSocio ? `${c.participacao_pct || 0}%` : c.status}</td>
                    <td style={{ padding: '9px 16px' }}><button onClick={() => openEdit(c)} style={{ background: '#F1F5F9', border: 'none', padding: '5px 10px', borderRadius: 6, cursor: 'pointer', fontSize: '0.78rem', fontWeight: 600 }}>Editar</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal de cadastro/edição (Fornecedor/Sócio) */}
      {formOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: 20 }}>
          <div style={{ background: 'white', padding: 28, borderRadius: 12, width: 640, maxHeight: '88vh', overflowY: 'auto', boxShadow: '0 10px 25px rgba(0,0,0,0.2)' }}>
            <h3 style={{ marginTop: 0 }}>{editing ? 'Editar' : 'Novo'} {isSocio ? 'Sócio' : 'Fornecedor'}</h3>

            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 10 }}>
              <div><label className="form-label" style={{ fontWeight: 600 }}>Nome / Razão Social *</label><input className="form-input" value={form.nome} onChange={e => setForm({ ...form, nome: e.target.value })} /></div>
              <div><label className="form-label" style={{ fontWeight: 600 }}>Tipo Doc.</label>
                <select className="form-input" value={form.tipo_documento} onChange={e => setForm({ ...form, tipo_documento: e.target.value })}>
                  <option value="CNPJ">CNPJ</option><option value="CPF">CPF</option>
                </select>
              </div>
              <div><label className="form-label" style={{ fontWeight: 600 }}>Documento</label>
                <input className="form-input" value={form.documento} onChange={e => setForm({ ...form, documento: form.tipo_documento === 'CNPJ' ? formatCNPJ(e.target.value) : formatCPF(e.target.value) })} />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: isSocio ? '2fr 1fr 1fr' : '1fr 1fr', gap: 10, marginTop: 10 }}>
              <div><label className="form-label" style={{ fontWeight: 600 }}>E-mail</label><input className="form-input" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></div>
              <div><label className="form-label" style={{ fontWeight: 600 }}>Telefone</label><input className="form-input" value={form.telefone} onChange={e => setForm({ ...form, telefone: formatPhone(e.target.value) })} /></div>
              {isSocio && <div><label className="form-label" style={{ fontWeight: 600 }}>Participação (%)</label><input className="form-input" value={form.participacao_pct} onChange={e => setForm({ ...form, participacao_pct: e.target.value.replace(/[^\d.,]/g, '') })} placeholder="0-100" /></div>}
            </div>

            <h4 style={{ margin: '18px 0 8px', color: '#0D6EFD', fontSize: '0.88rem' }}>Dados Bancários</h4>
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 10 }}>
              <div><label className="form-label" style={{ fontWeight: 600 }}>Banco</label>
                <select className="form-input" value={form.bank_code} onChange={e => setForm({ ...form, bank_code: e.target.value })}>
                  <option value="">Selecione…</option>
                  {BANKS.map(b => <option key={b.code} value={b.code}>{b.code} - {b.name}</option>)}
                </select>
              </div>
              <div><label className="form-label" style={{ fontWeight: 600 }}>Tipo de Conta</label>
                <select className="form-input" value={form.account_type} onChange={e => setForm({ ...form, account_type: e.target.value })}>
                  <option value="Corrente">Corrente</option><option value="Poupança">Poupança</option>
                </select>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10, marginTop: 10 }}>
              <div><label className="form-label" style={{ fontWeight: 600 }}>Agência</label><input className="form-input" value={form.agency} onChange={e => setForm({ ...form, agency: e.target.value })} /></div>
              <div><label className="form-label" style={{ fontWeight: 600 }}>Conta</label><input className="form-input" value={form.account_number} onChange={e => setForm({ ...form, account_number: e.target.value })} /></div>
              <div><label className="form-label" style={{ fontWeight: 600 }}>Chave PIX</label><input className="form-input" value={form.pix_key} onChange={e => setForm({ ...form, pix_key: e.target.value })} /></div>
            </div>

            <h4 style={{ margin: '18px 0 8px', color: '#0D6EFD', fontSize: '0.88rem' }}>Endereço</h4>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr 1fr', gap: 10 }}>
              <div><label className="form-label" style={{ fontWeight: 600 }}>CEP</label><input className="form-input" value={form.cep} onChange={e => buscaCep(e.target.value)} maxLength={9} /></div>
              <div><label className="form-label" style={{ fontWeight: 600 }}>Logradouro</label><input className="form-input" value={form.logradouro} onChange={e => setForm({ ...form, logradouro: e.target.value })} /></div>
              <div><label className="form-label" style={{ fontWeight: 600 }}>Número</label><input className="form-input" value={form.numero} onChange={e => setForm({ ...form, numero: e.target.value })} /></div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10, marginTop: 10 }}>
              <div><label className="form-label" style={{ fontWeight: 600 }}>Bairro</label><input className="form-input" value={form.bairro} onChange={e => setForm({ ...form, bairro: e.target.value })} /></div>
              <div><label className="form-label" style={{ fontWeight: 600 }}>Cidade</label><input className="form-input" value={form.cidade} onChange={e => setForm({ ...form, cidade: e.target.value })} /></div>
              <div><label className="form-label" style={{ fontWeight: 600 }}>UF</label><input className="form-input" value={form.estado} onChange={e => setForm({ ...form, estado: e.target.value.toUpperCase() })} maxLength={2} /></div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 22 }}>
              <button className="btn" style={{ background: 'white', color: 'var(--text-main)', border: '1px solid var(--border)' }} onClick={() => setFormOpen(false)}>Cancelar</button>
              <button className="btn" style={{ background: 'var(--brand-primary)' }} disabled={busy} onClick={handleSave}>{busy ? 'Salvando…' : 'Salvar'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default ConfigContatos;

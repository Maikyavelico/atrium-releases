// Contas a Pagar (AP) — listagem filtrável por lote/status + estorno em lote.
// Regra crítica: estorno em lote exige motivo (gravado no audit_log pelo main).
import { useEffect, useState } from 'react';
import { RotateCcw, Filter, AlertTriangle, Plus, Wallet, Tag, Users2, CalendarRange, CheckCircle2 } from 'lucide-react';
import { getIpc } from '../../utils/ipc';
import { useToast } from '../../components/ToastContext';
import { money } from '../../components/charts/Charts';
import { formatCurrency } from '../../utils/formatters';
import { EntidadeSelect, type EntidadeValue } from './EntidadeSelect';
import { useRealtimeRefetch } from '../../hooks/useRealtimeSync';

type Batch = { batch_id: string; competencia: string; qtd: number; total: number; pendentes: number };
type Lancamento = {
  id: number; descricao: string; valor: number; vencimento: string; competencia: string;
  status: string; batch_id: string | null; collaborator_name: string | null;
  conta_nome: string | null; categoria_nome: string | null; entidade_nome: string | null;
};
type Conta = { id: number; nome: string };
type Categoria = { id: number; nome: string; tipo: 'RECEITA' | 'DESPESA' };

const STATUS_COLORS: Record<string, string> = {
  Pendente: '#F97316', Pago: '#10B981', Baixado: '#0D6EFD', Estornado: '#94A3B8',
};

const EMPTY_NOVO = {
  descricao: '', valor: '', conta_id: '', categoria_id: '',
  competencia: '', vencimento: '', entidade: { entidade_tipo: '', entidade_id: null } as EntidadeValue,
};

// Rótulo de seção do formulário: minimalista, geométrico, sem enfeite.
const SectionLabel = ({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 8 }}>
    {icon}{children}
  </div>
);

export function ContasPagar() {
  const { addToast } = useToast();
  const [batches, setBatches] = useState<Batch[]>([]);
  const [batchId, setBatchId] = useState('');
  const [status, setStatus] = useState('');
  const [rows, setRows] = useState<Lancamento[]>([]);
  const [estornoOpen, setEstornoOpen] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [busy, setBusy] = useState(false);
  const [novoOpen, setNovoOpen] = useState(false);
  const [novo, setNovo] = useState(EMPTY_NOVO);
  const [contas, setContas] = useState<Conta[]>([]);
  const [categorias, setCategorias] = useState<Categoria[]>([]);

  const fetchBatches = async () => {
    const ipc = getIpc(); if (!ipc) return;
    setBatches(await ipc.invoke('fin-list-batches'));
  };
  const fetchRows = async () => {
    const ipc = getIpc(); if (!ipc) return;
    setRows(await ipc.invoke('fin-list-ap', { batch_id: batchId || undefined, status: status || undefined }));
  };

  useEffect(() => { fetchBatches(); }, []);
  useEffect(() => { fetchRows(); }, [batchId, status]);
  // Tempo real: outro usuário lançou/pagou/estornou em Financeiro (Electron
  // local ou navegador na LAN) → recarrega sozinho, sem precisar de F5.
  useRealtimeRefetch('FINANCEIRO', () => { fetchBatches(); fetchRows(); });
  useEffect(() => {
    const ipc = getIpc(); if (!ipc) return;
    ipc.invoke('fin-list-contas').then(setContas);
    ipc.invoke('fin-list-categorias').then((cs: Categoria[]) => setCategorias(cs.filter(c => c.tipo === 'DESPESA')));
  }, []);

  const selectedBatch = batches.find(b => b.batch_id === batchId);
  const total = rows.reduce((s, r) => s + r.valor, 0);

  const abrirNovo = () => {
    setNovo({ ...EMPTY_NOVO, conta_id: contas[0] ? String(contas[0].id) : '' });
    setNovoOpen(true);
  };

  const handleNovo = async () => {
    if (!novo.descricao.trim() || !novo.valor || !novo.conta_id) {
      addToast('Preencha descrição, valor e conta bancária.', 'error'); return;
    }
    setBusy(true);
    try {
      await getIpc()!.invoke('fin-create-lancamento', {
        descricao: novo.descricao.trim(), valor: novo.valor, conta_id: Number(novo.conta_id),
        categoria_id: novo.categoria_id ? Number(novo.categoria_id) : null,
        entidade_tipo: novo.entidade.entidade_tipo || null, entidade_id: novo.entidade.entidade_id,
        competencia: novo.competencia || null, vencimento: novo.vencimento || null,
      });
      addToast('Lançamento criado.', 'success');
      setNovoOpen(false); setNovo(EMPTY_NOVO);
      fetchRows();
    } catch (e: any) { addToast(e?.message || 'Erro ao criar lançamento.', 'error'); }
    finally { setBusy(false); }
  };

  const handleBaixar = async (id: number) => {
    setBusy(true);
    try {
      await getIpc()!.invoke('fin-efetivar-transacao', { id });
      addToast('Baixa registrada. Lançamento movido para Contas Pagas.', 'success');
      fetchBatches(); fetchRows();
    } catch (e: any) { addToast(e?.message || 'Erro ao dar baixa.', 'error'); }
    finally { setBusy(false); }
  };

  const handleEstornar = async () => {
    if (!motivo.trim()) { addToast('Informe o motivo do estorno.', 'error'); return; }
    setBusy(true);
    try {
      const ipc = getIpc();
      const res = await ipc!.invoke('fin-estornar-lote', { batch_id: batchId, motivo_estorno: motivo.trim() });
      addToast(`Lote estornado: ${res.estornados} lançamento(s). ${res.selados} selado(s) preservado(s).`, 'success');
      setEstornoOpen(false); setMotivo('');
      fetchBatches(); fetchRows();
    } catch (e: any) {
      addToast(e?.message || 'Erro ao estornar lote.', 'error');
    } finally { setBusy(false); }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
        <div>
          <h2 className="page-title" style={{ margin: 0 }}>Contas a Pagar</h2>
          <p style={{ color: 'var(--text-muted)', margin: '4px 0 0' }}>Lançamentos de despesas, folha e honorários.</p>
        </div>
        <button className="btn" onClick={abrirNovo} style={{ background: 'var(--brand-primary)', display: 'flex', alignItems: 'center', gap: 8 }}>
          <Plus size={18} /> Novo Lançamento
        </button>
      </div>

      {/* Filtros */}
      <div className="card" style={{ padding: 16, display: 'flex', gap: 16, alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <Filter size={18} color="var(--text-muted)" style={{ marginBottom: 8 }} />
        <div>
          <label className="form-label" style={{ fontWeight: 600 }}>Lote (competência)</label>
          <select className="form-input" value={batchId} onChange={e => setBatchId(e.target.value)} style={{ marginTop: 4, minWidth: 220 }}>
            <option value="">Todos os lançamentos</option>
            {batches.map(b => <option key={b.batch_id} value={b.batch_id}>{b.batch_id} · {b.qtd} itens · {money(b.total)}</option>)}
          </select>
        </div>
        <div>
          <label className="form-label" style={{ fontWeight: 600 }}>Status</label>
          <select className="form-input" value={status} onChange={e => setStatus(e.target.value)} style={{ marginTop: 4 }}>
            <option value="">Todos</option>
            {['Pendente', 'Pago', 'Baixado', 'Estornado'].map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        {selectedBatch && selectedBatch.pendentes > 0 && (
          <button className="btn" onClick={() => setEstornoOpen(true)} style={{ background: 'var(--brand-danger)', display: 'flex', alignItems: 'center', gap: 8, marginLeft: 'auto' }}>
            <RotateCcw size={16} /> Estornar Lote ({selectedBatch.pendentes} pendentes)
          </button>
        )}
      </div>

      {/* Tabela */}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ background: '#F8FAFC', textAlign: 'left' }}>
              {['Descrição', 'Categoria', 'Conta', 'Vencimento', 'Valor', 'Status', ''].map(h =>
                <th key={h} style={{ padding: '12px 16px', fontSize: '0.8rem', color: 'var(--text-muted)', borderBottom: '1px solid var(--border)' }}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={7} style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>Nenhum lançamento.</td></tr>
            ) : rows.map(r => {
              // Formatação condicional de risco: pendente com vencimento <= hoje = vencido
              const hoje = new Date().toISOString().split('T')[0];
              const vencido = r.status === 'Pendente' && !!r.vencimento && r.vencimento <= hoje;
              return (
              <tr key={r.id} style={{ borderBottom: '1px solid #F1F5F9', opacity: r.status === 'Estornado' ? 0.55 : 1, background: vencido ? '#FEF2F2' : 'transparent' }}>
                <td style={{ padding: '10px 16px', color: vencido ? '#B91C1C' : 'inherit', fontWeight: vencido ? 600 : 400 }}>
                  {vencido && <AlertTriangle size={14} style={{ display: 'inline', verticalAlign: 'text-bottom', marginRight: 6 }} />}
                  {r.descricao}
                  {r.entidade_nome && <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontWeight: 400 }}>{r.entidade_nome}</div>}
                </td>
                <td style={{ padding: '10px 16px', fontSize: '0.82rem', color: 'var(--text-muted)' }}>{r.categoria_nome || '—'}</td>
                <td style={{ padding: '10px 16px', fontSize: '0.82rem', color: 'var(--text-muted)' }}>{r.conta_nome || '—'}</td>
                <td style={{ padding: '10px 16px', color: vencido ? '#B91C1C' : 'inherit', fontWeight: vencido ? 600 : 400 }}>{r.vencimento ? r.vencimento.split('-').reverse().join('/') : '—'}</td>
                <td style={{ padding: '10px 16px', fontWeight: 600, color: vencido ? '#B91C1C' : 'inherit', textDecoration: r.status === 'Estornado' ? 'line-through' : 'none' }}>{money(r.valor)}</td>
                <td style={{ padding: '10px 16px' }}>
                  {vencido
                    ? <span style={{ background: '#FEE2E2', color: '#B91C1C', padding: '2px 10px', borderRadius: 12, fontSize: '0.78rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}><AlertTriangle size={12} /> Vencido</span>
                    : <span style={{ background: (STATUS_COLORS[r.status] || '#94A3B8') + '22', color: STATUS_COLORS[r.status] || '#64748B', padding: '2px 10px', borderRadius: 12, fontSize: '0.78rem', fontWeight: 600 }}>{r.status}</span>}
                </td>
                <td style={{ padding: '10px 16px' }}>
                  {r.status === 'Pendente' && (
                    <button className="btn" disabled={busy} onClick={() => handleBaixar(r.id)} style={{ background: '#10B981', display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', fontSize: '0.78rem' }}>
                      <CheckCircle2 size={14} /> Dar Baixa
                    </button>
                  )}
                </td>
              </tr>
            );})}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr style={{ background: '#F8FAFC' }}>
                <td colSpan={4} style={{ padding: '12px 16px', textAlign: 'right', fontWeight: 700 }}>Total exibido</td>
                <td colSpan={3} style={{ padding: '12px 16px', fontWeight: 700 }}>{money(total)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* Modal Novo Lançamento — padrão Nibo: conta, categoria, entidade, datas, valor */}
      {novoOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999 }}>
          <div style={{ background: 'white', borderRadius: 10, width: 560, maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 20px 50px rgba(0,0,0,0.25)', border: '1px solid var(--border)' }}>
            <div style={{ padding: '20px 26px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ width: 34, height: 34, borderRadius: 8, background: 'var(--brand-primary)15', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Plus size={18} color="var(--brand-primary)" />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.05rem' }}>Novo Lançamento</h3>
                <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-muted)' }}>Contas a Pagar</p>
              </div>
            </div>

            <div style={{ padding: '22px 26px', display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div>
                <SectionLabel icon={<Tag size={13} />}>Descrição</SectionLabel>
                <input className="form-input" value={novo.descricao} onChange={e => setNovo({ ...novo, descricao: e.target.value })} placeholder="Ex.: Conta de energia, fornecedor…" />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <div>
                  <SectionLabel icon={<Wallet size={13} />}>Conta Bancária *</SectionLabel>
                  <select className="form-input" value={novo.conta_id} onChange={e => setNovo({ ...novo, conta_id: e.target.value })}>
                    <option value="">Selecione…</option>
                    {contas.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
                  </select>
                </div>
                <div>
                  <SectionLabel icon={<Tag size={13} />}>Categoria</SectionLabel>
                  <select className="form-input" value={novo.categoria_id} onChange={e => setNovo({ ...novo, categoria_id: e.target.value })}>
                    <option value="">Selecione…</option>
                    {categorias.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
                  </select>
                </div>
              </div>

              <div>
                <SectionLabel icon={<Users2 size={13} />}>Contato (Paciente / Colaborador / Fornecedor / Sócio)</SectionLabel>
                <EntidadeSelect value={novo.entidade} onChange={v => setNovo({ ...novo, entidade: v })} />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <div>
                  <SectionLabel icon={<CalendarRange size={13} />}>Competência</SectionLabel>
                  <input type="month" className="form-input" value={novo.competencia} onChange={e => setNovo({ ...novo, competencia: e.target.value })} />
                </div>
                <div>
                  <SectionLabel icon={<CalendarRange size={13} />}>Vencimento</SectionLabel>
                  <input type="date" className="form-input" value={novo.vencimento} onChange={e => setNovo({ ...novo, vencimento: e.target.value })} />
                </div>
              </div>

              <div>
                <SectionLabel icon={<Wallet size={13} />}>Valor *</SectionLabel>
                <input className="form-input" value={novo.valor} onChange={e => setNovo({ ...novo, valor: formatCurrency(e.target.value) })} placeholder="R$ 0,00" style={{ fontSize: '1.1rem', fontWeight: 600 }} />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, padding: '16px 26px', borderTop: '1px solid var(--border)' }}>
              <button className="btn" style={{ background: 'white', color: 'var(--text-main)', border: '1px solid var(--border)' }} onClick={() => setNovoOpen(false)}>Cancelar</button>
              <button className="btn" style={{ background: 'var(--brand-primary)' }} disabled={busy} onClick={handleNovo}>{busy ? 'Salvando…' : 'Salvar Lançamento'}</button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de estorno em lote */}
      {estornoOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999 }}>
          <div style={{ background: 'white', padding: 30, borderRadius: 12, width: 520, boxShadow: '0 10px 25px rgba(0,0,0,0.2)' }}>
            <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 8, color: '#B91C1C' }}><AlertTriangle size={20} /> Estornar Lote {batchId}</h3>
            <p style={{ color: 'var(--text-muted)' }}>
              Serão estornados <strong>{selectedBatch?.pendentes}</strong> lançamento(s) <strong>Pendente(s)</strong>.
              Lançamentos já <strong>Pagos/Baixados</strong> não são afetados. Esta ação é registrada em auditoria.
            </p>
            <div className="form-group">
              <label className="form-label" style={{ fontWeight: 600 }}>Motivo do estorno <span style={{ color: 'var(--brand-danger)' }}>*</span></label>
              <textarea className="form-input" rows={3} value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="Ex.: erro de competência, reprocessamento por ajuste salarial…" />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
              <button className="btn" style={{ background: 'white', color: 'var(--text-main)', border: '1px solid var(--border)' }} onClick={() => { setEstornoOpen(false); setMotivo(''); }}>Cancelar</button>
              <button className="btn" style={{ background: 'var(--brand-danger)' }} disabled={busy || !motivo.trim()} onClick={handleEstornar}>{busy ? 'Estornando…' : 'Confirmar Estorno'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default ContasPagar;

// Contas a Receber (AR) — registra e controla a ENTRADA do dinheiro (mensalidades
// particulares, repasses de convênio). NÃO emite fatura/nota — o faturamento junto
// à operadora acontece no portal do convênio, fora deste sistema.
import { useEffect, useState } from 'react';
import { Plus, ArrowDownCircle, CheckCircle2, Wallet, Tag, Users2, CalendarRange } from 'lucide-react';
import { getIpc } from '../../utils/ipc';
import { useToast } from '../../components/ToastContext';
import { money } from '../../components/charts/Charts';
import { formatCurrency } from '../../utils/formatters';
import { EntidadeSelect, type EntidadeValue } from './EntidadeSelect';
import { useRealtimeRefetch } from '../../hooks/useRealtimeSync';

type Receb = {
  id: number; descricao: string; competencia: string | null; valor_esperado: number; valor_recebido: number;
  data_vencimento: string | null; data_pagamento: string | null; status: string; patient_name: string | null; modalidade: string | null;
  conta_nome: string | null; categoria_nome: string | null; entidade_nome: string | null;
};
type Conta = { id: number; nome: string };
type Categoria = { id: number; nome: string; tipo: 'RECEITA' | 'DESPESA' };

const STATUS_COLORS: Record<string, string> = {
  PENDENTE: '#F97316', PAGO: '#10B981', ATRASADO: '#EF4444', GLOSADO: '#8B5CF6', CANCELADO: '#94A3B8',
};

const EMPTY_NOVO = {
  descricao: '', valor_esperado: '', conta_id: '', categoria_id: '',
  competencia: '', data_vencimento: '', entidade: { entidade_tipo: '', entidade_id: null } as EntidadeValue,
};

const SectionLabel = ({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 8 }}>
    {icon}{children}
  </div>
);

export function ContasReceber() {
  const { addToast } = useToast();
  const [rows, setRows] = useState<Receb[]>([]);
  const [status, setStatus] = useState('');
  const [novoOpen, setNovoOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [novo, setNovo] = useState(EMPTY_NOVO);
  const [pagar, setPagar] = useState<Receb | null>(null);
  const [dataPagamento, setDataPagamento] = useState(() => new Date().toISOString().split('T')[0]);
  const [contas, setContas] = useState<Conta[]>([]);
  const [categorias, setCategorias] = useState<Categoria[]>([]);

  const fetchRows = async () => {
    const ipc = getIpc(); if (!ipc) return;
    setRows(await ipc.invoke('fin-list-ar', { status: status || undefined }));
  };
  useEffect(() => { fetchRows(); }, [status]);
  // Tempo real: outro usuário registrou/recebeu/estornou em Financeiro
  // (Electron local ou navegador na LAN) → recarrega sozinho, sem F5.
  useRealtimeRefetch('FINANCEIRO', fetchRows);
  useEffect(() => {
    const ipc = getIpc(); if (!ipc) return;
    ipc.invoke('fin-list-contas').then(setContas);
    ipc.invoke('fin-list-categorias').then((cs: Categoria[]) => setCategorias(cs.filter(c => c.tipo === 'RECEITA')));
  }, []);

  const total = rows.reduce((s, r) => s + (r.valor_esperado || 0), 0);

  const abrirNovo = () => {
    setNovo({ ...EMPTY_NOVO, conta_id: contas[0] ? String(contas[0].id) : '' });
    setNovoOpen(true);
  };

  const handleRegistrarPagamento = async () => {
    if (!pagar) return;
    setBusy(true);
    try {
      await getIpc()!.invoke('fin-receber-pagamento', { id: pagar.id, data_pagamento: dataPagamento });
      addToast('Pagamento registrado.', 'success');
      setPagar(null);
      fetchRows();
    } catch (e: any) { addToast(e?.message || 'Erro ao registrar pagamento.', 'error'); }
    finally { setBusy(false); }
  };

  const handleNovo = async () => {
    if (!novo.descricao.trim() || !novo.valor_esperado || !novo.conta_id) {
      addToast('Preencha descrição, valor e conta bancária.', 'error'); return;
    }
    setBusy(true);
    try {
      await getIpc()!.invoke('fin-create-recebimento', {
        descricao: novo.descricao.trim(), valor_esperado: novo.valor_esperado, conta_id: Number(novo.conta_id),
        categoria_id: novo.categoria_id ? Number(novo.categoria_id) : null,
        entidade_tipo: novo.entidade.entidade_tipo || null, entidade_id: novo.entidade.entidade_id,
        competencia: novo.competencia || null, data_vencimento: novo.data_vencimento || null,
      });
      addToast('Cobrança criada.', 'success');
      setNovoOpen(false); setNovo(EMPTY_NOVO);
      fetchRows();
    } catch (e: any) { addToast(e?.message || 'Erro ao criar cobrança.', 'error'); }
    finally { setBusy(false); }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
        <div>
          <h2 className="page-title" style={{ margin: 0 }}>Contas a Receber</h2>
          <p style={{ color: 'var(--text-muted)', margin: '4px 0 0' }}>Controle de entrada — mensalidades particulares e repasses de convênio.</p>
        </div>
        <button className="btn" onClick={abrirNovo} style={{ background: '#10B981', display: 'flex', alignItems: 'center', gap: 8 }}>
          <Plus size={18} /> Nova Cobrança
        </button>
      </div>

      <div className="card" style={{ padding: 16, display: 'flex', gap: 16, alignItems: 'flex-end' }}>
        <div>
          <label className="form-label" style={{ fontWeight: 600 }}>Status</label>
          <select className="form-input" value={status} onChange={e => setStatus(e.target.value)} style={{ marginTop: 4 }}>
            <option value="">Todos</option>
            {['PENDENTE', 'PAGO', 'ATRASADO', 'GLOSADO', 'CANCELADO'].map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      </div>

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ background: '#F8FAFC', textAlign: 'left' }}>
              {['Descrição', 'Contato', 'Categoria', 'Vencimento', 'Esperado', 'Recebido', 'Status', 'Ações'].map(h =>
                <th key={h} style={{ padding: '12px 16px', fontSize: '0.8rem', color: 'var(--text-muted)', borderBottom: '1px solid var(--border)' }}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={8} style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
                <ArrowDownCircle size={28} style={{ opacity: 0.3, display: 'block', margin: '0 auto 8px' }} />Nenhuma cobrança.
              </td></tr>
            ) : rows.map(r => (
              <tr key={r.id} style={{ borderBottom: '1px solid #F1F5F9', opacity: r.status === 'CANCELADO' ? 0.55 : 1 }}>
                <td style={{ padding: '10px 16px' }}>{r.descricao}</td>
                <td style={{ padding: '10px 16px', color: 'var(--text-muted)' }}>{r.patient_name || r.entidade_nome || '—'}</td>
                <td style={{ padding: '10px 16px', fontSize: '0.82rem', color: 'var(--text-muted)' }}>{r.categoria_nome || '—'}</td>
                <td style={{ padding: '10px 16px' }}>{r.data_vencimento ? r.data_vencimento.split('-').reverse().join('/') : '—'}</td>
                <td style={{ padding: '10px 16px', fontWeight: 600 }}>{money(r.valor_esperado)}</td>
                <td style={{ padding: '10px 16px' }}>{money(r.valor_recebido || 0)}</td>
                <td style={{ padding: '10px 16px' }}>
                  <span style={{ background: (STATUS_COLORS[r.status] || '#94A3B8') + '22', color: STATUS_COLORS[r.status] || '#64748B', padding: '2px 10px', borderRadius: 12, fontSize: '0.78rem', fontWeight: 600 }}>{r.status}</span>
                </td>
                <td style={{ padding: '10px 16px' }}>
                  {(r.status === 'PENDENTE' || r.status === 'ATRASADO') && (
                    <button className="btn" onClick={() => { setPagar(r); setDataPagamento(new Date().toISOString().split('T')[0]); }}
                      style={{ background: '#10B981', color: 'white', display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 10px', fontSize: '0.78rem' }}>
                      <CheckCircle2 size={14} /> Registrar Pagamento
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr style={{ background: '#F8FAFC' }}>
                <td colSpan={4} style={{ padding: '12px 16px', textAlign: 'right', fontWeight: 700 }}>Total esperado</td>
                <td colSpan={4} style={{ padding: '12px 16px', fontWeight: 700 }}>{money(total)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* Modal Registrar Pagamento */}
      {pagar && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999 }}>
          <div style={{ background: 'white', padding: 30, borderRadius: 12, width: 440, boxShadow: '0 10px 25px rgba(0,0,0,0.2)' }}>
            <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 8 }}><CheckCircle2 size={20} color="#10B981" /> Registrar Pagamento</h3>
            <p style={{ color: 'var(--text-muted)', margin: '0 0 16px' }}>
              <strong>{pagar.descricao}</strong> — {money(pagar.valor_esperado)}
            </p>
            <div className="form-group">
              <label className="form-label" style={{ fontWeight: 600 }}>Data do recebimento *</label>
              <input type="date" className="form-input" value={dataPagamento} onChange={e => setDataPagamento(e.target.value)} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 22 }}>
              <button className="btn" style={{ background: 'white', color: 'var(--text-main)', border: '1px solid var(--border)' }} onClick={() => setPagar(null)}>Cancelar</button>
              <button className="btn" style={{ background: '#10B981' }} disabled={busy} onClick={handleRegistrarPagamento}>{busy ? 'Registrando…' : 'Confirmar Recebimento'}</button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Nova Cobrança — padrão Nibo: conta, categoria, entidade, datas, valor */}
      {novoOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999 }}>
          <div style={{ background: 'white', borderRadius: 10, width: 560, maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 20px 50px rgba(0,0,0,0.25)', border: '1px solid var(--border)' }}>
            <div style={{ padding: '20px 26px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ width: 34, height: 34, borderRadius: 8, background: '#10B98115', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Plus size={18} color="#10B981" />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.05rem' }}>Nova Cobrança</h3>
                <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-muted)' }}>Contas a Receber</p>
              </div>
            </div>

            <div style={{ padding: '22px 26px', display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div>
                <SectionLabel icon={<Tag size={13} />}>Descrição</SectionLabel>
                <input className="form-input" value={novo.descricao} onChange={e => setNovo({ ...novo, descricao: e.target.value })} placeholder="Ex.: Mensalidade, repasse de convênio…" />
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
                  <input type="date" className="form-input" value={novo.data_vencimento} onChange={e => setNovo({ ...novo, data_vencimento: e.target.value })} />
                </div>
              </div>

              <div>
                <SectionLabel icon={<Wallet size={13} />}>Valor Esperado *</SectionLabel>
                <input className="form-input" value={novo.valor_esperado} onChange={e => setNovo({ ...novo, valor_esperado: formatCurrency(e.target.value) })} placeholder="R$ 0,00" style={{ fontSize: '1.1rem', fontWeight: 600 }} />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, padding: '16px 26px', borderTop: '1px solid var(--border)' }}>
              <button className="btn" style={{ background: 'white', color: 'var(--text-main)', border: '1px solid var(--border)' }} onClick={() => setNovoOpen(false)}>Cancelar</button>
              <button className="btn" style={{ background: '#10B981' }} disabled={busy} onClick={handleNovo}>{busy ? 'Salvando…' : 'Salvar Cobrança'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default ContasReceber;

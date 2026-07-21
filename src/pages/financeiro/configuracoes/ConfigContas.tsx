// Gestão de Contas — bancos e caixinhas físicos. saldo_atual é somente leitura
// (calculado no backend a partir do livro razão); aqui só se define o saldo_inicial.
import { useEffect, useState } from 'react';
import { Plus, Landmark, Wallet } from 'lucide-react';
import { getIpc } from '../../../utils/ipc';
import { useToast } from '../../../components/ToastContext';
import { money } from '../../../components/charts/Charts';
import { formatCurrency } from '../../../utils/formatters';

type Conta = { id: number; nome: string; tipo: string; saldo_inicial: number; saldo_atual: number; status: string };

export function ConfigContas() {
  const { addToast } = useToast();
  const [contas, setContas] = useState<Conta[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ nome: '', tipo: 'BANCO', saldo_inicial: '' });

  const fetchContas = async () => {
    const ipc = getIpc(); if (!ipc) return;
    setContas(await ipc.invoke('fin-list-contas'));
  };
  useEffect(() => { fetchContas(); }, []);

  const handleSave = async () => {
    if (!form.nome.trim()) { addToast('Nome da conta é obrigatório.', 'error'); return; }
    setBusy(true);
    try {
      await getIpc()!.invoke('fin-create-conta', { nome: form.nome.trim(), tipo: form.tipo, saldo_inicial: form.saldo_inicial });
      addToast('Conta criada com sucesso!', 'success');
      setOpen(false); setForm({ nome: '', tipo: 'BANCO', saldo_inicial: '' });
      fetchContas();
    } catch (e: any) {
      addToast(`Erro ao criar conta: ${e?.message || e}`, 'error');
    } finally { setBusy(false); }
  };

  const total = contas.filter(c => c.status === 'Ativo').reduce((s, c) => s + (c.saldo_atual || 0), 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h3 style={{ margin: 0 }}>Gestão de Contas</h3>
          <p style={{ color: 'var(--text-muted)', margin: '4px 0 0', fontSize: '0.85rem' }}>Contas bancárias e caixinhas físicos. Saldo calculado automaticamente.</p>
        </div>
        <button className="btn" onClick={() => setOpen(true)} style={{ background: 'var(--brand-primary)', display: 'flex', alignItems: 'center', gap: 8 }}>
          <Plus size={18} /> Nova Conta
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
        {contas.length === 0 && <p style={{ color: 'var(--text-muted)' }}>Nenhuma conta cadastrada.</p>}
        {contas.map(c => (
          <div key={c.id} className="card" style={{ padding: 18, opacity: c.status === 'Ativo' ? 1 : 0.55 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
              {c.tipo === 'BANCO' ? <Landmark size={18} color="var(--brand-primary)" /> : <Wallet size={18} color="#F97316" />}
              <strong>{c.nome}</strong>
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: 4 }}>{c.tipo === 'BANCO' ? 'Conta Bancária' : 'Caixinha Física'}</div>
            <div style={{ fontSize: '1.3rem', fontWeight: 700, color: (c.saldo_atual || 0) >= 0 ? '#10B981' : '#EF4444' }}>{money(c.saldo_atual || 0)}</div>
          </div>
        ))}
      </div>

      {contas.length > 0 && (
        <div className="card" style={{ padding: 16, background: '#F8FAFC', fontWeight: 700 }}>
          Saldo Total (contas ativas): {money(total)}
        </div>
      )}

      {open && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999 }}>
          <div style={{ background: 'white', padding: 30, borderRadius: 12, width: 440, boxShadow: '0 10px 25px rgba(0,0,0,0.2)' }}>
            <h3 style={{ marginTop: 0 }}>Nova Conta</h3>
            <div className="form-group">
              <label className="form-label" style={{ fontWeight: 600 }}>Nome *</label>
              <input className="form-input" value={form.nome} onChange={e => setForm({ ...form, nome: e.target.value })} placeholder="Ex.: Itaú Conta Corrente, Caixa da Recepção…" />
            </div>
            <div style={{ display: 'flex', gap: 12, marginTop: 12 }}>
              <div className="form-group" style={{ flex: 1 }}>
                <label className="form-label" style={{ fontWeight: 600 }}>Tipo *</label>
                <select className="form-input" value={form.tipo} onChange={e => setForm({ ...form, tipo: e.target.value })}>
                  <option value="BANCO">Banco</option>
                  <option value="CAIXINHA_FISICO">Caixinha Física</option>
                </select>
              </div>
              <div className="form-group" style={{ flex: 1 }}>
                <label className="form-label" style={{ fontWeight: 600 }}>Saldo Inicial</label>
                <input className="form-input" value={form.saldo_inicial} onChange={e => setForm({ ...form, saldo_inicial: formatCurrency(e.target.value) })} placeholder="R$ 0,00" />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 22 }}>
              <button className="btn" style={{ background: 'white', color: 'var(--text-main)', border: '1px solid var(--border)' }} onClick={() => setOpen(false)}>Cancelar</button>
              <button className="btn" style={{ background: 'var(--brand-primary)' }} disabled={busy} onClick={handleSave}>{busy ? 'Salvando…' : 'Salvar'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default ConfigContas;

// Plano de Contas — categorias de Receita/Despesa + Centro de Custo.
import { useEffect, useState } from 'react';
import { Plus, TrendingUp, TrendingDown } from 'lucide-react';
import { getIpc } from '../../../utils/ipc';
import { useToast } from '../../../components/ToastContext';

type Categoria = { id: number; nome: string; tipo: string; centro_custo: string | null; status: string };

export function ConfigPlanoContas() {
  const { addToast } = useToast();
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ nome: '', tipo: 'DESPESA', centro_custo: '' });

  const fetchCategorias = async () => {
    const ipc = getIpc(); if (!ipc) return;
    setCategorias(await ipc.invoke('fin-list-categorias'));
  };
  useEffect(() => { fetchCategorias(); }, []);

  const handleSave = async () => {
    if (!form.nome.trim()) { addToast('Nome da categoria é obrigatório.', 'error'); return; }
    setBusy(true);
    try {
      await getIpc()!.invoke('fin-create-categoria', { nome: form.nome.trim(), tipo: form.tipo, centro_custo: form.centro_custo.trim() || null });
      addToast('Categoria criada com sucesso!', 'success');
      setOpen(false); setForm({ nome: '', tipo: 'DESPESA', centro_custo: '' });
      fetchCategorias();
    } catch (e: any) {
      addToast(`Erro ao criar categoria: ${e?.message || e}`, 'error');
    } finally { setBusy(false); }
  };

  const receitas = categorias.filter(c => c.tipo === 'RECEITA');
  const despesas = categorias.filter(c => c.tipo === 'DESPESA');

  const Coluna = ({ titulo, itens, icon, cor }: { titulo: string; itens: Categoria[]; icon: React.ReactNode; cor: string }) => (
    <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
      <div style={{ padding: '12px 16px', background: '#F8FAFC', display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: cor }}>
        {icon} {titulo} <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>({itens.length})</span>
      </div>
      {itens.length === 0 ? (
        <div style={{ padding: 20, color: 'var(--text-muted)', fontSize: '0.85rem' }}>Nenhuma categoria.</div>
      ) : itens.map(c => (
        <div key={c.id} style={{ padding: '10px 16px', borderTop: '1px solid #F1F5F9', display: 'flex', justifyContent: 'space-between', opacity: c.status === 'Ativo' ? 1 : 0.55 }}>
          <span>{c.nome}</span>
          {c.centro_custo && <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', background: '#F1F5F9', padding: '1px 8px', borderRadius: 10 }}>{c.centro_custo}</span>}
        </div>
      ))}
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h3 style={{ margin: 0 }}>Plano de Contas</h3>
          <p style={{ color: 'var(--text-muted)', margin: '4px 0 0', fontSize: '0.85rem' }}>Categorias de receita/despesa e centros de custo.</p>
        </div>
        <button className="btn" onClick={() => setOpen(true)} style={{ background: 'var(--brand-primary)', display: 'flex', alignItems: 'center', gap: 8 }}>
          <Plus size={18} /> Nova Categoria
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <Coluna titulo="Receitas" itens={receitas} icon={<TrendingUp size={16} />} cor="#10B981" />
        <Coluna titulo="Despesas" itens={despesas} icon={<TrendingDown size={16} />} cor="#EF4444" />
      </div>

      {open && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999 }}>
          <div style={{ background: 'white', padding: 30, borderRadius: 12, width: 440, boxShadow: '0 10px 25px rgba(0,0,0,0.2)' }}>
            <h3 style={{ marginTop: 0 }}>Nova Categoria</h3>
            <div className="form-group">
              <label className="form-label" style={{ fontWeight: 600 }}>Nome *</label>
              <input className="form-input" value={form.nome} onChange={e => setForm({ ...form, nome: e.target.value })} placeholder="Ex.: Aluguel, Mensalidades Particulares…" />
            </div>
            <div style={{ display: 'flex', gap: 12, marginTop: 12 }}>
              <div className="form-group" style={{ flex: 1 }}>
                <label className="form-label" style={{ fontWeight: 600 }}>Tipo *</label>
                <select className="form-input" value={form.tipo} onChange={e => setForm({ ...form, tipo: e.target.value })}>
                  <option value="DESPESA">Despesa</option>
                  <option value="RECEITA">Receita</option>
                </select>
              </div>
              <div className="form-group" style={{ flex: 1 }}>
                <label className="form-label" style={{ fontWeight: 600 }}>Centro de Custo</label>
                <input className="form-input" value={form.centro_custo} onChange={e => setForm({ ...form, centro_custo: e.target.value })} placeholder="Ex.: Enfermaria, Administrativo…" />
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

export default ConfigPlanoContas;

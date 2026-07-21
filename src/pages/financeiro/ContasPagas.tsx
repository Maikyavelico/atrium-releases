// Contas Pagas — histórico de lançamentos de Contas a Pagar já baixados
// (status EFETIVADO/CONCILIADO). Alimenta o mesmo motor de fin_transacoes;
// os valores aqui já contam para o KPI de Despesa no Dashboard Principal.
import { useEffect, useState } from 'react';
import { CheckCircle2, Filter } from 'lucide-react';
import { getIpc } from '../../utils/ipc';
import { money } from '../../components/charts/Charts';
import { useRealtimeRefetch } from '../../hooks/useRealtimeSync';

type Lancamento = {
  id: number; descricao: string; valor: number; vencimento: string; competencia: string;
  status: string; batch_id: string | null; collaborator_name: string | null;
  conta_nome: string | null; categoria_nome: string | null; entidade_nome: string | null;
};

export function ContasPagas() {
  const [rows, setRows] = useState<Lancamento[]>([]);
  const [batchId, setBatchId] = useState('');

  const fetchRows = async () => {
    const ipc = getIpc(); if (!ipc) return;
    setRows(await ipc.invoke('fin-list-ap', { batch_id: batchId || undefined, status: 'Pago' }));
  };

  useEffect(() => { fetchRows(); }, [batchId]);
  useRealtimeRefetch('FINANCEIRO', fetchRows);

  const total = rows.reduce((s, r) => s + r.valor, 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div>
        <h2 className="page-title" style={{ margin: 0 }}>Contas Pagas</h2>
        <p style={{ color: 'var(--text-muted)', margin: '4px 0 0' }}>Histórico de lançamentos já baixados (pagos).</p>
      </div>

      <div className="card" style={{ padding: 16, display: 'flex', gap: 16, alignItems: 'center' }}>
        <Filter size={18} color="var(--text-muted)" />
        <input className="form-input" placeholder="Filtrar por lote (batch_id)…" value={batchId} onChange={e => setBatchId(e.target.value)} style={{ maxWidth: 260 }} />
      </div>

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ background: '#F8FAFC', textAlign: 'left' }}>
              {['Descrição', 'Categoria', 'Conta', 'Vencimento', 'Valor', 'Status'].map(h =>
                <th key={h} style={{ padding: '12px 16px', fontSize: '0.8rem', color: 'var(--text-muted)', borderBottom: '1px solid var(--border)' }}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={6} style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>Nenhuma conta paga ainda.</td></tr>
            ) : rows.map(r => (
              <tr key={r.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                <td style={{ padding: '10px 16px' }}>
                  {r.descricao}
                  {r.entidade_nome && <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>{r.entidade_nome}</div>}
                </td>
                <td style={{ padding: '10px 16px', fontSize: '0.82rem', color: 'var(--text-muted)' }}>{r.categoria_nome || '—'}</td>
                <td style={{ padding: '10px 16px', fontSize: '0.82rem', color: 'var(--text-muted)' }}>{r.conta_nome || '—'}</td>
                <td style={{ padding: '10px 16px' }}>{r.vencimento ? r.vencimento.split('-').reverse().join('/') : '—'}</td>
                <td style={{ padding: '10px 16px', fontWeight: 600 }}>{money(r.valor)}</td>
                <td style={{ padding: '10px 16px' }}>
                  <span style={{ background: '#10B98122', color: '#10B981', padding: '2px 10px', borderRadius: 12, fontSize: '0.78rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <CheckCircle2 size={12} /> Pago
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr style={{ background: '#F8FAFC' }}>
                <td colSpan={4} style={{ padding: '12px 16px', textAlign: 'right', fontWeight: 700 }}>Total pago</td>
                <td colSpan={2} style={{ padding: '12px 16px', fontWeight: 700 }}>{money(total)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}

export default ContasPagas;

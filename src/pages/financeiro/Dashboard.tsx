// Dashboard Financeiro — VIEW-ONLY (não altera lançamentos; só lê métricas).
// Consome um único handler agregador ('fin-get-dashboard') para evitar N chamadas.
// Layout "Cards Flutuantes" (Referência Premium): 4 KPIs no topo, gráfico largo
// Receita x Despesa com Exportar, e tabela de Transações Recentes na base.
import { useEffect, useState } from 'react';
import { TrendingUp, TrendingDown, AlertTriangle, Wallet, Download } from 'lucide-react';
import { getIpc } from '../../utils/ipc';
import { GroupedBars, LineTrend, Donut, PALETTE, money } from '../../components/charts/Charts';

type Dash = {
  kpis: { receita: number; despesa: number; resultado: number; inadimplenciaPct: number; glosaPct: number };
  mensal: { label: string; receita: number; despesa: number }[];       // 12 meses
  caixa: { label: string; value: number }[];                            // saldo acumulado
  glosas: { status: string; qtd: number }[];                            // Pendente/Recorrida/Aceita/Negada
  inadimplencia: { convenio: string; pct: number }[];
};

type Transacao = {
  id: number; tipo: 'ENTRADA' | 'SAIDA'; valor: number; status: string;
  data_pagamento: string | null; data_vencimento: string | null; data_competencia: string | null;
  observacoes: string | null; conta_nome: string | null; categoria_nome: string | null;
};

const GLOSA_COLORS: Record<string, string> = {
  PENDENTE: '#F97316', PAGO: '#10B981', ATRASADO: '#EF4444', GLOSADO: '#8B5CF6', CANCELADO: '#94A3B8',
};

const STATUS_LABEL: Record<string, string> = {
  PREVISTO: 'Previsto', EFETIVADO: 'Efetivado', CONCILIADO: 'Conciliado', ESTORNADO: 'Estornado', GLOSADO: 'Glosado',
};

const STATUS_COLOR: Record<string, string> = {
  PREVISTO: '#F59E0B', EFETIVADO: '#10B981', CONCILIADO: '#0D6EFD', ESTORNADO: '#94A3B8', GLOSADO: '#EF4444',
};

// KPI flutuante: primeiro cartão (destaque) fundo azul vibrante + texto branco;
// os demais brancos com ícone na cor de marca. rounded-3xl (2rem) + shadow-sm.
const FloatingKpi = ({ label, value, sub, icon, highlight }: {
  label: string; value: string; sub?: string; icon: React.ReactNode; highlight?: boolean;
}) => (
  <div style={{
    borderRadius: '2rem',
    boxShadow: 'var(--glass-shadow-soft)',
    padding: '22px 24px',
    background: highlight ? '#3B82F6' : '#FFFFFF',
    color: highlight ? '#FFFFFF' : '#253a4b',
    display: 'flex', flexDirection: 'column', gap: 8,
  }}>
    <div style={{
      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
      fontSize: '0.82rem', fontWeight: 600,
      color: highlight ? 'rgba(255,255,255,0.85)' : '#64748B',
    }}>
      <span>{label}</span>
      <span style={{ color: highlight ? '#FFFFFF' : '#253a4b', display: 'flex' }}>{icon}</span>
    </div>
    <div style={{ fontSize: '1.7rem', fontWeight: 800 }}>{value}</div>
    {sub && <div style={{ fontSize: '0.78rem', color: highlight ? 'rgba(255,255,255,0.85)' : '#94A3B8' }}>{sub}</div>}
  </div>
);

const fmtData = (t: Transacao) => {
  const d = t.data_pagamento || t.data_vencimento || t.data_competencia;
  if (!d) return '—';
  const iso = d.length === 7 ? `${d}-01` : d;
  const [ano, mes, dia] = iso.split('-');
  return dia ? `${dia}/${mes}/${ano}` : `${mes}/${ano}`;
};

const exportarCsv = (mensal: Dash['mensal']) => {
  const linhas = [
    ['Mês', 'Receita', 'Despesa'],
    ...mensal.map(m => [m.label, String(m.receita), String(m.despesa)]),
  ];
  const csv = linhas.map(l => l.join(';')).join('\n');
  const blob = new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `receita-despesa-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
};

export function FinanceiroDashboard() {
  const [data, setData] = useState<Dash | null>(null);
  const [transacoes, setTransacoes] = useState<Transacao[]>([]);
  const [ano, setAno] = useState(new Date().getFullYear());

  useEffect(() => {
    const ipc = getIpc();
    if (!ipc) return;
    ipc.invoke('fin-get-dashboard', { ano }).then(setData).catch(console.error);
  }, [ano]);

  useEffect(() => {
    const ipc = getIpc();
    if (!ipc) return;
    ipc.invoke('fin-list-transacoes', {}).then((rows: Transacao[]) => setTransacoes((rows || []).slice(0, 8))).catch(console.error);
  }, [ano]);

  if (!data) return <div style={{ borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)', background: '#FFFFFF', padding: 40, textAlign: 'center', color: '#64748B' }}>Carregando indicadores…</div>;

  const { kpis } = data;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h2 className="page-title" style={{ margin: 0 }}>Dashboard Financeiro</h2>
          <p style={{ color: 'var(--text-muted)', margin: '4px 0 0' }}>Visão consolidada · exercício {ano}</p>
        </div>
        <select className="form-input" value={ano} onChange={e => setAno(Number(e.target.value))} style={{ width: 120 }}>
          {[0, 1, 2].map(o => { const y = new Date().getFullYear() - o; return <option key={y} value={y}>{y}</option>; })}
        </select>
      </div>

      {/* KPIs — cartões flutuantes: 1º em destaque azul, demais brancos */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16 }}>
        <FloatingKpi label="Receita Total" value={money(kpis.receita)} icon={<TrendingUp size={18} />} highlight />
        <FloatingKpi label="Despesas" value={money(kpis.despesa)} icon={<TrendingDown size={18} color="#EF4444" />} />
        <FloatingKpi label="Saldo" value={money(kpis.resultado)} icon={<Wallet size={18} color="#253a4b" />}
          sub={kpis.resultado >= 0 ? 'Resultado positivo' : 'Resultado negativo'} />
        <FloatingKpi label="Inadimplência" value={`${kpis.inadimplenciaPct.toFixed(1)}%`} icon={<AlertTriangle size={18} color="#F59E0B" />}
          sub={`Glosa ${kpis.glosaPct.toFixed(1)}%`} />
      </div>

      {/* Bloco largo: Receita x Despesa + Exportar */}
      <div style={{ borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)', background: '#FFFFFF', padding: 24 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <h3 style={{ margin: 0, color: '#253a4b' }}>Receita × Despesa mensal</h3>
          <button
            onClick={() => exportarCsv(data.mensal)}
            className="btn"
            style={{ background: '#253a4b' }}
          >
            <Download size={16} /> Exportar
          </button>
        </div>
        <GroupedBars
          data={data.mensal.map(m => ({ label: m.label, values: [m.receita, m.despesa] }))}
          series={[{ name: 'Receita', color: PALETTE[0] }, { name: 'Despesa', color: PALETTE[3] }]}
        />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 24 }}>
        {/* Fluxo de caixa acumulado */}
        <div style={{ borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)', background: '#FFFFFF', padding: 24 }}>
          <h3 style={{ marginTop: 0, color: '#253a4b' }}>Fluxo de caixa acumulado</h3>
          <LineTrend points={data.caixa} color={PALETTE[1]} />
        </div>

        {/* Recebimentos por status (AR real) */}
        <div style={{ borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)', background: '#FFFFFF', padding: 24 }}>
          <h3 style={{ marginTop: 0, color: '#253a4b' }}>Recebimentos por status</h3>
          {data.glosas.length === 0
            ? <p style={{ color: 'var(--text-muted)' }}>Nenhuma cobrança lançada.</p>
            : <Donut data={data.glosas.map(g => ({ label: g.status, value: g.qtd, color: GLOSA_COLORS[g.status] || '#94A3B8' }))} />}
        </div>
      </div>

      {/* Base: tabela limpa de Transações Recentes */}
      <div style={{ borderRadius: '2rem', boxShadow: 'var(--glass-shadow-soft)', background: '#FFFFFF', padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '20px 24px 4px' }}>
          <h3 style={{ margin: 0, color: '#253a4b' }}>Transações Recentes</h3>
        </div>
        {transacoes.length === 0 ? (
          <p style={{ padding: '0 24px 24px', color: '#94A3B8' }}>Nenhuma transação lançada.</p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 12 }}>
            <thead>
              <tr style={{ textAlign: 'left', color: '#64748B', fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                <th style={{ padding: '10px 24px' }}>Data</th>
                <th style={{ padding: '10px 24px' }}>Descrição</th>
                <th style={{ padding: '10px 24px' }}>Conta</th>
                <th style={{ padding: '10px 24px' }}>Status</th>
                <th style={{ padding: '10px 24px', textAlign: 'right' }}>Valor</th>
              </tr>
            </thead>
            <tbody>
              {transacoes.map(t => (
                <tr key={t.id} style={{ borderTop: '1px solid #F1F5F9' }}>
                  <td style={{ padding: '12px 24px', color: '#253a4b', fontSize: '0.85rem' }}>{fmtData(t)}</td>
                  <td style={{ padding: '12px 24px', color: '#253a4b', fontSize: '0.85rem' }}>{t.observacoes || t.categoria_nome || '—'}</td>
                  <td style={{ padding: '12px 24px', color: '#64748B', fontSize: '0.85rem' }}>{t.conta_nome || '—'}</td>
                  <td style={{ padding: '12px 24px' }}>
                    <span style={{
                      fontSize: '0.72rem', fontWeight: 700, padding: '3px 10px', borderRadius: 9999,
                      background: `${STATUS_COLOR[t.status] || '#94A3B8'}1A`, color: STATUS_COLOR[t.status] || '#64748B',
                    }}>
                      {STATUS_LABEL[t.status] || t.status}
                    </span>
                  </td>
                  <td style={{
                    padding: '12px 24px', textAlign: 'right', fontWeight: 700, fontVariantNumeric: 'tabular-nums',
                    color: t.tipo === 'ENTRADA' ? '#10B981' : '#EF4444',
                  }}>
                    {t.tipo === 'ENTRADA' ? '+' : '-'} {money(t.valor)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

export default FinanceiroDashboard;

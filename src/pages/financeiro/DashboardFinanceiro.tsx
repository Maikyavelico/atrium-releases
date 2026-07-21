// Visão Estratégica da Diretoria — KPIs de período + DRE automatizada.
// VIEW-ONLY: não altera lançamentos, só lê e agrega (fin-get-dashboard-kpis,
// fin-get-dre). Gate de acesso (Diretor/Financeiro) já é aplicado no backend;
// aqui só existe leitura.
import { useEffect, useMemo, useState } from 'react';
import { TrendingUp, TrendingDown, Wallet, AlertTriangle, CalendarRange } from 'lucide-react';
import { getIpc } from '../../utils/ipc';
import { useToast } from '../../components/ToastContext';
import { KpiCard, GroupedBars, PALETTE, money } from '../../components/charts/Charts';
import { useRealtimeRefetch } from '../../hooks/useRealtimeSync';

type Kpis = {
  periodo: { dataInicio: string; dataFim: string };
  totalRecebido: number; totalPago: number; saldo: number;
  previsaoRecebimento: number;
  inadimplenciaValor: number; inadimplenciaQtd: number;
  fluxo: { label: string; entradas: number; saidas: number }[];
};

type Dre = {
  periodo: { dataInicio: string; dataFim: string };
  receitaBruta: number; impostos: number; receitaLiquida: number;
  custosPorCategoria: { categoria: string; valor: number }[];
  custosOperacionaisTotal: number;
  lucroLiquido: number;
};

type PeriodoKey = 'mes_atual' | 'mes_passado' | 'ano' | 'custom';

const pad = (n: number) => String(n).padStart(2, '0');
const toISO = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function calcularPeriodo(key: PeriodoKey, customInicio: string, customFim: string): { dataInicio: string; dataFim: string } {
  const hoje = new Date();
  if (key === 'mes_atual') {
    return {
      dataInicio: toISO(new Date(hoje.getFullYear(), hoje.getMonth(), 1)),
      dataFim: toISO(new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0)),
    };
  }
  if (key === 'mes_passado') {
    return {
      dataInicio: toISO(new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1)),
      dataFim: toISO(new Date(hoje.getFullYear(), hoje.getMonth(), 0)),
    };
  }
  if (key === 'ano') {
    return { dataInicio: `${hoje.getFullYear()}-01-01`, dataFim: `${hoje.getFullYear()}-12-31` };
  }
  return { dataInicio: customInicio || toISO(hoje), dataFim: customFim || toISO(hoje) };
}

const fmtLabel = (chave: string) => {
  // chave vem como YYYY-MM-DD (dia) ou YYYY-MM (mês)
  if (chave.length === 7) {
    const [ano, mes] = chave.split('-');
    return `${mes}/${ano.slice(2)}`;
  }
  const [, m, d] = chave.split('-');
  return `${d}/${m}`;
};

export function DashboardFinanceiro() {
  const { addToast } = useToast();
  const [periodoKey, setPeriodoKey] = useState<PeriodoKey>('mes_atual');
  const [customInicio, setCustomInicio] = useState(toISO(new Date()));
  const [customFim, setCustomFim] = useState(toISO(new Date()));
  const [kpis, setKpis] = useState<Kpis | null>(null);
  const [dre, setDre] = useState<Dre | null>(null);
  const [loading, setLoading] = useState(false);

  const periodo = useMemo(() => calcularPeriodo(periodoKey, customInicio, customFim), [periodoKey, customInicio, customFim]);

  const fetchAll = () => {
    const ipc = getIpc();
    if (!ipc) return;
    setLoading(true);
    Promise.all([
      ipc.invoke('fin-get-dashboard-kpis', periodo),
      ipc.invoke('fin-get-dre', periodo),
    ])
      .then(([kpisRes, dreRes]) => { setKpis(kpisRes); setDre(dreRes); })
      .catch((err: any) => addToast(err?.message || 'Erro ao carregar indicadores.', 'error'))
      .finally(() => setLoading(false));
  };

  useEffect(fetchAll, [periodo.dataInicio, periodo.dataFim]);
  // Tempo real: qualquer lançamento/pagamento/estorno/conciliação em Financeiro
  // recalcula os KPIs e a DRE na hora, sem precisar trocar o período pra forçar reload.
  useRealtimeRefetch('FINANCEIRO', fetchAll);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 className="page-title" style={{ margin: 0 }}>Visão Estratégica</h2>
          <p style={{ color: 'var(--text-muted)', margin: '4px 0 0' }}>
            Período: {periodo.dataInicio.split('-').reverse().join('/')} a {periodo.dataFim.split('-').reverse().join('/')}
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <CalendarRange size={16} color="var(--text-muted)" />
          <select className="form-input" value={periodoKey} onChange={e => setPeriodoKey(e.target.value as PeriodoKey)} style={{ width: 160 }}>
            <option value="mes_atual">Mês Atual</option>
            <option value="mes_passado">Mês Passado</option>
            <option value="ano">Ano</option>
            <option value="custom">Customizado</option>
          </select>
          {periodoKey === 'custom' && (
            <>
              <input type="date" className="form-input" value={customInicio} onChange={e => setCustomInicio(e.target.value)} />
              <span style={{ color: 'var(--text-muted)' }}>até</span>
              <input type="date" className="form-input" value={customFim} onChange={e => setCustomFim(e.target.value)} />
            </>
          )}
        </div>
      </div>

      {loading && !kpis ? (
        <div className="card" style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>Carregando indicadores…</div>
      ) : kpis && dre ? (
        <>
          {/* KPIs */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16 }}>
            <KpiCard label="Entradas" value={money(kpis.totalRecebido)} tone="good" icon={<TrendingUp size={16} />}
              sub={`Previsão: ${money(kpis.previsaoRecebimento)}`} />
            <KpiCard label="Saídas" value={money(kpis.totalPago)} tone="bad" icon={<TrendingDown size={16} />} />
            <KpiCard label="Saldo" value={money(kpis.saldo)} tone={kpis.saldo >= 0 ? 'good' : 'bad'} icon={<Wallet size={16} />} />
            <KpiCard label="Inadimplência" value={money(kpis.inadimplenciaValor)} tone={kpis.inadimplenciaValor > 0 ? 'bad' : 'neutral'}
              icon={<AlertTriangle size={16} />} sub={`${kpis.inadimplenciaQtd} conta(s) vencida(s)`} />
          </div>

          {/* Fluxo de caixa: Entradas x Saídas */}
          <div className="card" style={{ padding: 24 }}>
            <h3 style={{ marginTop: 0 }}>Fluxo de Caixa — Entradas × Saídas</h3>
            {kpis.fluxo.length === 0 ? (
              <p style={{ color: 'var(--text-muted)' }}>Nenhuma movimentação efetivada no período.</p>
            ) : (
              <GroupedBars
                data={kpis.fluxo.map(f => ({ label: fmtLabel(f.label), values: [f.entradas, f.saidas] }))}
                series={[{ name: 'Entradas', color: PALETTE[1] }, { name: 'Saídas', color: PALETTE[3] }]}
              />
            )}
          </div>

          {/* DRE */}
          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            <div style={{ padding: '18px 24px', borderBottom: '1px solid var(--border)' }}>
              <h3 style={{ margin: 0 }}>DRE — Demonstração do Resultado do Exercício</h3>
            </div>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <tbody>
                <DreLinha label="Receita Bruta" valor={dre.receitaBruta} />
                <DreLinha label="(-) Impostos / Deduções" valor={-dre.impostos} negativo />
                <DreLinha label="(=) Receita Líquida" valor={dre.receitaLiquida} subtotal />
                {dre.custosPorCategoria.length === 0 ? (
                  <tr><td colSpan={2} style={{ padding: '10px 24px', color: 'var(--text-muted)', fontStyle: 'italic' }}>Sem custos operacionais lançados no período.</td></tr>
                ) : dre.custosPorCategoria.map(c => (
                  <DreLinha key={c.categoria} label={`(-) ${c.categoria}`} valor={-c.valor} negativo indent />
                ))}
                <DreLinha label="(-) Total de Custos Operacionais" valor={-dre.custosOperacionaisTotal} negativo subtotal />
                <DreLinha label={dre.lucroLiquido >= 0 ? '(=) Lucro Líquido' : '(=) Prejuízo Líquido'} valor={dre.lucroLiquido} final />
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div className="card" style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>Sem dados para o período selecionado.</div>
      )}
    </div>
  );
}

function DreLinha({ label, valor, negativo, subtotal, final, indent }: {
  label: string; valor: number; negativo?: boolean; subtotal?: boolean; final?: boolean; indent?: boolean;
}) {
  const cor = final ? (valor >= 0 ? '#059669' : '#DC2626') : negativo ? '#DC2626' : 'var(--text-main)';
  return (
    <tr style={{
      background: final ? (valor >= 0 ? '#ECFDF5' : '#FEF2F2') : subtotal ? '#F8FAFC' : 'transparent',
      borderBottom: '1px solid var(--border)',
    }}>
      <td style={{ padding: `10px 24px 10px ${indent ? 40 : 24}px`, fontWeight: final || subtotal ? 700 : 400, color: final ? cor : 'var(--text-main)' }}>
        {label}
      </td>
      <td style={{ padding: '10px 24px', textAlign: 'right', fontWeight: final || subtotal ? 700 : 400, color: cor, fontVariantNumeric: 'tabular-nums' }}>
        {money(valor)}
      </td>
    </tr>
  );
}

export default DashboardFinanceiro;

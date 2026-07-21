// Folha / Honorários — gera lançamentos no Contas a Pagar a partir de Colaboradores.
// Arquitetura Dry-Run: 1) "Gerar prévia" (dry_run=true) só calcula e mostra;
// 2) "Confirmar e Lançar" (dry_run=false) persiste o lote (batch_id = FOLHA-YYYY-MM).
import { useState } from 'react';
import { Calculator, CheckCircle2, PlusCircle, RefreshCw, Ban, DollarSign, Printer } from 'lucide-react';
import { getIpc } from '../../utils/ipc';
import { useToast } from '../../components/ToastContext';
import { money } from '../../components/charts/Charts';

type Composicao = { base_salary: number; transport_allowance: number; unhealthiness_bonus: number; night_shift_bonus: number; fixed_bonus: number };
type Item = {
  collaborator_id: number; name: string; contract_type: string;
  descricao: string; valor: number; vencimento: string; composicao: Composicao;
  action: 'insert' | 'update' | 'skip'; reason?: string; lancamento_id?: number;
};

// Rótulos da memória de cálculo (só componentes > 0 aparecem)
const COMP_LABELS: [keyof Composicao, string][] = [
  ['base_salary', 'Salário Base'], ['unhealthiness_bonus', 'Insalubridade'],
  ['night_shift_bonus', 'Ad. Noturno'], ['transport_allowance', 'Vale-Transporte'], ['fixed_bonus', 'Gratificação'],
];
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const memoriaParts = (c: Composicao) => COMP_LABELS.filter(([k]) => (c[k] || 0) > 0).map(([k, label]) => ({ label, value: c[k] }));
const memoriaText = (c: Composicao) => {
  const parts = memoriaParts(c);
  return parts.length ? parts.map(p => `${brl(p.value)} (${p.label})`).join(' + ') : '—';
};
type Result = { competencia: string; batchId: string; dryRun: boolean; inserted: number; updated: number; skipped: number; total: number; items: Item[] };

const ACTION = {
  insert: { label: 'Novo', color: '#10B981', icon: <PlusCircle size={14} /> },
  update: { label: 'Atualizar', color: '#0D6EFD', icon: <RefreshCw size={14} /> },
  skip: { label: 'Ignorar', color: '#94A3B8', icon: <Ban size={14} /> },
};

export function FolhaPagamento() {
  const { addToast } = useToast();
  const [competencia, setCompetencia] = useState(() => new Date().toISOString().slice(0, 7));
  const [preview, setPreview] = useState<Result | null>(null);
  const [loading, setLoading] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const run = async (dry_run: boolean): Promise<Result | null> => {
    return getIpc()!.invoke('fin-gerar-folha', { competencia, dry_run });
  };

  const handlePreview = async () => {
    setLoading(true); setPreview(null);
    try {
      const res = await run(true);
      if (res) { setPreview(res); if (res.total === 0) addToast('Nenhum colaborador ativo elegível para folha.', 'info'); }
    } catch (e: any) { addToast(e?.message || 'Erro ao gerar prévia.', 'error'); }
    finally { setLoading(false); }
  };

  const handleConfirm = async () => {
    if (!preview) return;
    setConfirming(true);
    try {
      const res = await run(false);
      if (res) {
        addToast(`Lote ${res.batchId} lançado: ${res.inserted} novos, ${res.updated} atualizados.`, 'success');
        setPreview(null);
      }
    } catch (e: any) { addToast(e?.message || 'Erro ao lançar folha.', 'error'); }
    finally { setConfirming(false); }
  };

  const toLancar = preview?.items.filter(i => i.action !== 'skip') ?? [];
  const totalValor = toLancar.reduce((s, i) => s + i.valor, 0);
  // Segregação de regimes: Bloco A (CLT/Estágio) x Bloco B (PJ/Autônomo)
  const blocoA = toLancar.filter(i => i.contract_type === 'CLT' || i.contract_type === 'Estágio');
  const blocoB = toLancar.filter(i => i.contract_type === 'PJ' || i.contract_type === 'Autônomo');

  const handleExportEspelho = () => {
    if (!preview) return;
    printEspelho(preview, blocoA, blocoB, totalValor);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <div>
        <h2 className="page-title" style={{ margin: 0 }}>Folha & Honorários</h2>
        <p style={{ color: 'var(--text-muted)', margin: '4px 0 0' }}>
          Gera os lançamentos de pagamento no Contas a Pagar a partir do cadastro de colaboradores.
        </p>
      </div>

      {/* Barra de comando */}
      <div className="card" style={{ padding: 20, display: 'flex', gap: 16, alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <div>
          <label className="form-label" style={{ fontWeight: 600 }}>Competência</label>
          <input type="month" className="form-input" value={competencia} onChange={e => { setCompetencia(e.target.value); setPreview(null); }} style={{ marginTop: 4 }} />
        </div>
        <button className="btn" onClick={handlePreview} disabled={loading} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Calculator size={16} /> {loading ? 'Calculando…' : 'Gerar prévia'}
        </button>
        {preview && <span style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>Lote: <strong>{preview.batchId}</strong> · prévia (nada gravado ainda)</span>}
      </div>

      {preview && (
        <>
          {/* Resumo */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px,1fr))', gap: 16 }}>
            <Stat label="A lançar" value={money(totalValor)} tone="#10B981" icon={<DollarSign size={16} />} />
            <Stat label="Novos" value={String(preview.inserted)} tone="#10B981" />
            <Stat label="Atualizações" value={String(preview.updated)} tone="#0D6EFD" />
            <Stat label="Ignorados (selados)" value={String(preview.skipped)} tone="#94A3B8" />
          </div>

          {/* Blocos segregados por regime */}
          <BlocoTable titulo="Bloco A — CLT / Estágio (Folha)" itens={blocoA} />
          <BlocoTable titulo="Bloco B — Relação de Pagamentos PJ / Autônomos" itens={blocoB} />

          {/* Ignorados (selados / sem valor) */}
          {preview.skipped > 0 && (
            <details className="card" style={{ padding: 16 }}>
              <summary style={{ cursor: 'pointer', color: 'var(--text-muted)', fontWeight: 600 }}>{preview.skipped} lançamento(s) ignorado(s)</summary>
              <div style={{ marginTop: 10 }}>
                {preview.items.filter(i => i.action === 'skip').map(i => (
                  <div key={i.collaborator_id} style={{ fontSize: '0.85rem', color: 'var(--text-muted)', display: 'flex', gap: 6, alignItems: 'center' }}>
                    <Ban size={13} /> {i.name} — {i.reason}
                  </div>
                ))}
              </div>
            </details>
          )}

          {/* Ações */}
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <button className="btn" onClick={handleExportEspelho} style={{ background: '#334155', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Printer size={16} /> Exportar Espelho (PDF)
            </button>
            <div style={{ display: 'flex', gap: 12 }}>
              <button className="btn" style={{ background: 'white', color: 'var(--text-main)', border: '1px solid var(--border)' }} onClick={() => setPreview(null)}>Cancelar</button>
              <button className="btn" onClick={handleConfirm} disabled={confirming || toLancar.length === 0} style={{ background: '#10B981', display: 'flex', alignItems: 'center', gap: 8 }}>
                <CheckCircle2 size={16} /> {confirming ? 'Lançando…' : `Confirmar e Lançar no Contas a Pagar (${toLancar.length})`}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// Tabela de um bloco (regime) com memória de cálculo visível
const BlocoTable = ({ titulo, itens }: { titulo: string; itens: Item[] }) => {
  const total = itens.reduce((s, i) => s + i.valor, 0);
  return (
    <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
      <div style={{ padding: '12px 16px', background: '#F1F5F9', fontWeight: 700, color: 'var(--text-main)', display: 'flex', justifyContent: 'space-between' }}>
        <span>{titulo}</span><span>{itens.length} · {brl(total)}</span>
      </div>
      {itens.length === 0 ? (
        <div style={{ padding: 16, color: 'var(--text-muted)', fontSize: '0.85rem' }}>Nenhum lançamento neste regime.</div>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ background: '#F8FAFC', textAlign: 'left' }}>
              {['Colaborador', 'Memória de Cálculo', 'Vencimento', 'Total', 'Ação'].map(h =>
                <th key={h} style={{ padding: '10px 16px', fontSize: '0.78rem', color: 'var(--text-muted)', borderBottom: '1px solid var(--border)' }}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {itens.map(it => {
              const a = ACTION[it.action];
              return (
                <tr key={it.collaborator_id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                  <td style={{ padding: '10px 16px', fontWeight: 600 }}>{it.name}</td>
                  <td style={{ padding: '10px 16px', color: 'var(--text-muted)', fontSize: '0.82rem' }}>{memoriaText(it.composicao)}</td>
                  <td style={{ padding: '10px 16px' }}>{it.vencimento.split('-').reverse().join('/')}</td>
                  <td style={{ padding: '10px 16px', fontWeight: 700 }}>{money(it.valor)}</td>
                  <td style={{ padding: '10px 16px' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: a.color, fontSize: '0.8rem', fontWeight: 600 }}>{a.icon}{a.label}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
};

// Espelho da folha (PDF via window.print em iframe oculto — não onera o backend).
// Segrega Bloco A/B, exibe memória de cálculo, metadados no cabeçalho e visto no rodapé.
function printEspelho(preview: Result, blocoA: Item[], blocoB: Item[], totalGeral: number) {
  const [ano, mes] = preview.competencia.split('-');
  const compBR = `${mes}/${ano}`;
  const geradoEm = new Date().toLocaleString('pt-BR');
  const clinica = localStorage.getItem('clinicaNome') || 'Clínica Alpha';

  const linhaMemoria = (c: Composicao) => {
    const parts = memoriaParts(c);
    if (!parts.length) return '—';
    return parts.map(p => `${brl(p.value)} <small>(${p.label})</small>`).join(' <b>+</b> ');
  };
  const rows = (itens: Item[]) => itens.map((it, i) => `
    <tr>
      <td class="c">${i + 1}</td>
      <td>${it.name}</td>
      <td class="mem">${linhaMemoria(it.composicao)}</td>
      <td class="c">${it.vencimento.split('-').reverse().join('/')}</td>
      <td class="r b">${brl(it.valor)}</td>
    </tr>`).join('');
  const bloco = (titulo: string, itens: Item[]) => {
    const total = itens.reduce((s, i) => s + i.valor, 0);
    return `
      <h3>${titulo}</h3>
      <table>
        <thead><tr><th class="c">#</th><th>Colaborador</th><th>Memória de Cálculo</th><th class="c">Vencimento</th><th class="r">Total</th></tr></thead>
        <tbody>${itens.length ? rows(itens) : '<tr><td colspan="5" class="c muted">Sem lançamentos neste regime.</td></tr>'}</tbody>
        <tfoot><tr><td colspan="4" class="r b">Subtotal ${titulo.startsWith('Bloco A') ? 'CLT/Estágio' : 'PJ/Autônomos'}</td><td class="r b">${brl(total)}</td></tr></tfoot>
      </table>`;
  };

  const html = `
    <html><head><title>Espelho de Folha ${preview.batchId}</title>
    <style>
      @page { size: A4; margin: 14mm; }
      * { font-family: Arial, Helvetica, sans-serif; }
      body { color: #111; font-size: 11px; }
      .head { border-bottom: 2px solid #111; padding-bottom: 8px; margin-bottom: 14px; }
      .head h1 { font-size: 16px; margin: 0 0 2px; }
      .meta { display: flex; flex-wrap: wrap; gap: 4px 24px; margin-top: 6px; font-size: 11px; }
      .meta b { display: inline-block; min-width: 90px; }
      h3 { font-size: 12px; margin: 18px 0 6px; background: #EEE; padding: 5px 8px; border-left: 4px solid #111; }
      table { width: 100%; border-collapse: collapse; margin-bottom: 6px; }
      th, td { border: 1px solid #999; padding: 4px 6px; vertical-align: top; }
      th { background: #F2F2F2; text-align: left; font-size: 10px; }
      td.c, th.c { text-align: center; } td.r, th.r { text-align: right; } .b { font-weight: bold; }
      .mem small { color: #555; } .muted { color: #888; }
      .grand { margin-top: 12px; text-align: right; font-size: 14px; font-weight: bold; border-top: 2px solid #111; padding-top: 8px; }
      .visto { margin-top: 50px; display: flex; justify-content: space-around; }
      .visto div { text-align: center; width: 45%; }
      .visto .line { border-top: 1px solid #111; padding-top: 4px; margin-top: 40px; }
    </style></head>
    <body>
      <div class="head">
        <h1>${clinica} — Espelho de Folha de Pagamento</h1>
        <div class="meta">
          <span><b>Competência:</b> ${compBR}</span>
          <span><b>Lote (batch):</b> ${preview.batchId}</span>
          <span><b>Gerado em:</b> ${geradoEm}</span>
          <span><b>Total do Lote:</b> ${brl(totalGeral)}</span>
        </div>
      </div>
      ${bloco('Bloco A — CLT / Estágio (Folha)', blocoA)}
      ${bloco('Bloco B — Relação de Pagamentos PJ / Autônomos', blocoB)}
      <div class="grand">TOTAL GERAL DO LOTE: ${brl(totalGeral)}</div>
      <div class="visto">
        <div><div class="line">Visto do Gestor Financeiro</div></div>
        <div><div class="line">Data</div></div>
      </div>
    </body></html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'absolute'; iframe.style.width = '0'; iframe.style.height = '0'; iframe.style.border = 'none';
  document.body.appendChild(iframe);
  const doc = iframe.contentWindow?.document;
  if (doc) {
    doc.open(); doc.write(html); doc.close();
    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => { if (document.body.contains(iframe)) document.body.removeChild(iframe); }, 1000);
    }, 400);
  }
}

const Stat = ({ label, value, tone, icon }: { label: string; value: string; tone: string; icon?: React.ReactNode }) => (
  <div className="card" style={{ padding: '16px 18px', borderLeft: `4px solid ${tone}` }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-muted)', fontSize: '0.78rem', fontWeight: 600 }}><span>{label}</span>{icon}</div>
    <div style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--text-main)', marginTop: 4 }}>{value}</div>
  </div>
);

export default FolhaPagamento;

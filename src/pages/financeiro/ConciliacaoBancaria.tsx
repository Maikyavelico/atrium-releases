// Conciliação Bancária — importa o extrato do banco (OFX/CSV), cruza com os
// lançamentos abertos do sistema (± 3 dias, valor exato) e deixa o gestor
// confirmar em lote os que bateram automaticamente, ou vincular manualmente
// os que não bateram. Não inventa dado: quem decide o vínculo manual é sempre
// o usuário; o motor só sugere.
import { useRef, useState } from 'react';
import { Upload, CheckCircle2, Search, Link2, AlertTriangle, FileText, X } from 'lucide-react';
import { getIpc } from '../../utils/ipc';
import { useToast } from '../../components/ToastContext';
import { money } from '../../components/charts/Charts';

type MovimentoExtrato = {
  data: string;
  valor: number;
  tipo: 'Crédito' | 'Débito';
  descricao: string;
  autoMatched: boolean;
  matchedTransacaoId: number | null;
  matchedTransacao: TransacaoSistema | null;
};

type TransacaoSistema = {
  id: number;
  tipo: 'ENTRADA' | 'SAIDA';
  valor: number;
  status: string;
  observacoes: string | null;
  data_vencimento: string | null;
  data_pagamento: string | null;
  data_competencia: string | null;
  conta_nome: string | null;
  categoria_nome: string | null;
};

const fmtData = (d: string | null) => {
  if (!d) return '—';
  const [y, m, day] = d.slice(0, 10).split('-');
  return `${day}/${m}/${y}`;
};

export function ConciliacaoBancaria() {
  const { addToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [extrato, setExtrato] = useState<MovimentoExtrato[]>([]);
  const [conciliadoIdx, setConciliadoIdx] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [vinculando, setVinculando] = useState<number | null>(null); // índice da linha em vínculo manual
  const [candidatos, setCandidatos] = useState<TransacaoSistema[]>([]);
  const [buscaCandidato, setBuscaCandidato] = useState('');

  const handleImportar = () => fileInputRef.current?.click();

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const conteudo = await file.text();
      const res = await getIpc()!.invoke('fin-upload-extrato', { conteudo });
      setExtrato(res.transacoes || []);
      setConciliadoIdx(new Set());
      const matched = (res.transacoes || []).filter((t: MovimentoExtrato) => t.autoMatched).length;
      addToast(`Extrato importado: ${res.transacoes.length} movimento(s), ${matched} com match automático.`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Erro ao importar o extrato.', 'error');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const abrirVinculoManual = async (idx: number) => {
    setVinculando(idx);
    setBuscaCandidato('');
    try {
      const mov = extrato[idx];
      const tipoSistema = mov.tipo === 'Crédito' ? 'ENTRADA' : 'SAIDA';
      const rows = await getIpc()!.invoke('fin-list-transacoes', { entidade_tipo: undefined });
      setCandidatos((rows || []).filter((r: TransacaoSistema) => r.tipo === tipoSistema && r.status !== 'CONCILIADO'));
    } catch (err: any) {
      addToast(err?.message || 'Erro ao buscar lançamentos do sistema.', 'error');
      setVinculando(null);
    }
  };

  const vincularManualmente = (transacao: TransacaoSistema) => {
    if (vinculando === null) return;
    setExtrato(prev => prev.map((mov, i) => i === vinculando
      ? { ...mov, autoMatched: true, matchedTransacaoId: transacao.id, matchedTransacao: transacao }
      : mov));
    setVinculando(null);
  };

  const handleConciliarVerdes = async () => {
    const alvos = extrato
      .map((mov, idx) => ({ mov, idx }))
      .filter(({ mov, idx }) => mov.autoMatched && mov.matchedTransacaoId && !conciliadoIdx.has(idx));
    if (!alvos.length) { addToast('Nenhuma transação verde pendente de conciliação.', 'error'); return; }

    setBusy(true);
    try {
      const ids = alvos.map(a => a.mov.matchedTransacaoId as number);
      const res = await getIpc()!.invoke('fin-conciliar-transacoes', { ids });
      setConciliadoIdx(prev => {
        const next = new Set(prev);
        alvos.forEach(a => next.add(a.idx));
        return next;
      });
      addToast(`${res.conciliados} transação(ões) conciliada(s) com sucesso.`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Erro ao conciliar transações.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const candidatosFiltrados = candidatos.filter(c =>
    !buscaCandidato.trim() ||
    (c.observacoes || '').toLowerCase().includes(buscaCandidato.toLowerCase()) ||
    (c.categoria_nome || '').toLowerCase().includes(buscaCandidato.toLowerCase())
  );

  const pendentesVerdes = extrato.filter((mov, idx) => mov.autoMatched && !conciliadoIdx.has(idx)).length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, position: 'relative', minHeight: 300 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h3 style={{ margin: 0, color: 'var(--text-main)' }}>Conciliação Bancária</h3>
          <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
            Importe o extrato do banco (OFX ou CSV) e confira o cruzamento automático com os lançamentos do sistema.
          </p>
        </div>
        <div>
          <input ref={fileInputRef} type="file" accept=".ofx,.csv,.txt,.qfx" onChange={handleFile} style={{ display: 'none' }} />
          <button className="btn btn-primary" onClick={handleImportar} disabled={busy} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Upload size={16} /> {busy ? 'Processando…' : 'Importar Extrato (OFX/CSV)'}
          </button>
        </div>
      </div>

      {extrato.length === 0 ? (
        <div className="card" style={{ padding: 50, textAlign: 'center', color: 'var(--text-muted)' }}>
          <FileText size={40} style={{ marginBottom: 10, opacity: 0.5 }} />
          <p>Nenhum extrato importado ainda. Clique em "Importar Extrato" para começar a conciliação.</p>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <div>
            <div style={{ fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 8 }}>
              Extrato do Banco ({extrato.length})
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {extrato.map((mov, idx) => {
                const conciliado = conciliadoIdx.has(idx);
                const bg = conciliado ? '#E0F2FE' : mov.autoMatched ? '#DCFCE7' : '#FEF9C3';
                const border = conciliado ? '#7DD3FC' : mov.autoMatched ? '#86EFAC' : '#FDE047';
                return (
                  <div key={idx} className="card" style={{ padding: 14, background: bg, border: `1px solid ${border}` }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <div>
                        <strong style={{ color: '#1E293B' }}>{mov.descricao || (mov.tipo === 'Crédito' ? 'Crédito' : 'Débito')}</strong>
                        <div style={{ fontSize: '0.8rem', color: '#475569', marginTop: 2 }}>{fmtData(mov.data)} • {mov.tipo}</div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div style={{ fontWeight: 700, color: mov.tipo === 'Crédito' ? '#059669' : '#DC2626' }}>
                          {mov.tipo === 'Crédito' ? '+' : '-'}{money(mov.valor)}
                        </div>
                        {conciliado && <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#0369A1' }}>CONCILIADO</span>}
                        {!conciliado && mov.autoMatched && <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#15803D', display: 'flex', alignItems: 'center', gap: 4, justifyContent: 'flex-end' }}><CheckCircle2 size={13} /> Match automático</span>}
                        {!conciliado && !mov.autoMatched && (
                          <button
                            onClick={() => abrirVinculoManual(idx)}
                            style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 4, background: '#FEF3C7', border: '1px solid #FDE047', color: '#92400E', padding: '4px 10px', borderRadius: 6, cursor: 'pointer', fontSize: '0.78rem', fontWeight: 600 }}
                          >
                            <Search size={12} /> Vincular manualmente
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <div style={{ fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 8 }}>
              Lançamentos no Sistema
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {extrato.map((mov, idx) => {
                const conciliado = conciliadoIdx.has(idx);
                const bg = conciliado ? '#E0F2FE' : mov.autoMatched ? '#DCFCE7' : '#FEF9C3';
                const border = conciliado ? '#7DD3FC' : mov.autoMatched ? '#86EFAC' : '#FDE047';
                const t = mov.matchedTransacao;
                return (
                  <div key={idx} className="card" style={{ padding: 14, background: bg, border: `1px solid ${border}`, minHeight: 56 }}>
                    {t ? (
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                        <div>
                          <strong style={{ color: '#1E293B' }}>{t.observacoes || t.categoria_nome || `Lançamento #${t.id}`}</strong>
                          <div style={{ fontSize: '0.8rem', color: '#475569', marginTop: 2 }}>
                            {fmtData(t.data_pagamento || t.data_vencimento || t.data_competencia)} • {t.conta_nome || '—'} • {t.status}
                          </div>
                        </div>
                        <div style={{ fontWeight: 700, color: t.tipo === 'ENTRADA' ? '#059669' : '#DC2626' }}>
                          {money(t.valor)}
                        </div>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#92400E', fontSize: '0.85rem' }}>
                        <AlertTriangle size={16} /> Nenhum lançamento correspondente encontrado no sistema.
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Botão flutuante: conciliar tudo que bateu automaticamente */}
      {pendentesVerdes > 0 && (
        <button
          onClick={handleConciliarVerdes}
          disabled={busy}
          style={{
            position: 'fixed', bottom: 30, right: 30, zIndex: 500,
            background: '#059669', color: 'white', border: 'none', borderRadius: 999,
            padding: '14px 24px', fontWeight: 700, fontSize: '0.95rem', boxShadow: '0 10px 20px rgba(5,150,105,0.35)',
            display: 'flex', alignItems: 'center', gap: 10, cursor: busy ? 'not-allowed' : 'pointer', opacity: busy ? 0.7 : 1,
          }}
        >
          <CheckCircle2 size={20} /> Conciliar Transações Verdes ({pendentesVerdes})
        </button>
      )}

      {/* Modal de vínculo manual */}
      {vinculando !== null && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div className="card" style={{ width: 520, maxHeight: '70vh', display: 'flex', flexDirection: 'column', padding: 0, overflow: 'hidden' }}>
            <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>Vincular manualmente</strong>
              <button onClick={() => setVinculando(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <div style={{ padding: '12px 20px' }}>
              <input
                className="form-input" placeholder="Buscar por descrição ou categoria..."
                value={buscaCandidato} onChange={e => setBuscaCandidato(e.target.value)}
                style={{ width: '100%', boxSizing: 'border-box' }}
              />
            </div>
            <div style={{ overflowY: 'auto', padding: '0 20px 16px' }}>
              {candidatosFiltrados.length === 0 ? (
                <p style={{ color: 'var(--text-muted)', textAlign: 'center', padding: 20 }}>Nenhum lançamento aberto encontrado.</p>
              ) : candidatosFiltrados.map(c => (
                <div key={c.id} onClick={() => vincularManualmente(c)}
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', borderRadius: 8, cursor: 'pointer', border: '1px solid var(--border)', marginBottom: 6 }}
                  onMouseEnter={e => (e.currentTarget.style.background = '#F1F5F9')}
                  onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                >
                  <div>
                    <div style={{ fontWeight: 600 }}>{c.observacoes || c.categoria_nome || `Lançamento #${c.id}`}</div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{fmtData(c.data_vencimento || c.data_competencia)} • {c.status}</div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <strong>{money(c.valor)}</strong>
                    <Link2 size={14} color="var(--text-muted)" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

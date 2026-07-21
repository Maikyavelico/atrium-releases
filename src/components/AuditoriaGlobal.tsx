// Auditoria Global — leitura do Motor de Auditoria (sys_auditoria). Tabela densa,
// filtros rigorosos (período/colaborador/módulo) e comparativo ANTES/DEPOIS.
// Somente leitura: não existe (nem deve existir) update/delete desta fonte.
import { useEffect, useState } from 'react';
import { Filter, Eye, X, ShieldAlert, RotateCcw } from 'lucide-react';
import { getIpc } from '../utils/ipc';

type AuditRow = {
  id: number; usuario_id: number | null; usuario_nome: string; data_hora: string;
  modulo: string; acao: string; descricao: string;
  dados_antigos: Record<string, any> | null; dados_novos: Record<string, any> | null;
};
type Usuario = { usuario_id: number; usuario_nome: string };

const MODULOS = ['SEGURANCA', 'FINANCEIRO', 'MEDICO', 'ENFERMAGEM', 'RH', 'ADMINISTRATIVO'];

const MODULO_COLORS: Record<string, string> = {
  SEGURANCA: '#EF4444', FINANCEIRO: '#0D6EFD', MEDICO: '#10B981',
  ENFERMAGEM: '#0EA5E9', RH: '#8B5CF6', ADMINISTRATIVO: '#64748B',
};

// Ações que merecem alerta visual imediato — estornos e falhas de acesso.
const isRisco = (acao: string) => /estorno|falho|failed/i.test(acao);
const isAlerta = (acao: string) => /update|edit|alterou|editou/i.test(acao);

function todayISO() { return new Date().toISOString().split('T')[0]; }
function daysAgoISO(n: number) { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().split('T')[0]; }

export function AuditoriaGlobal() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [dataInicio, setDataInicio] = useState(daysAgoISO(7));
  const [dataFim, setDataFim] = useState(todayISO());
  const [usuarioId, setUsuarioId] = useState('');
  const [modulo, setModulo] = useState('');
  const [detalhe, setDetalhe] = useState<AuditRow | null>(null);
  const [loading, setLoading] = useState(false);

  const fetchRows = async () => {
    const ipc = getIpc(); if (!ipc) return;
    setLoading(true);
    try {
      const data = await ipc.invoke('sys-auditoria-query', {
        dataInicio: dataInicio || undefined, dataFim: dataFim || undefined,
        usuarioId: usuarioId ? Number(usuarioId) : undefined, modulo: modulo || undefined,
      });
      setRows(data || []);
    } finally { setLoading(false); }
  };

  useEffect(() => {
    const ipc = getIpc(); if (!ipc) return;
    ipc.invoke('sys-auditoria-usuarios').then(setUsuarios).catch(() => {});
  }, []);
  useEffect(() => { fetchRows(); }, [dataInicio, dataFim, usuarioId, modulo]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <ShieldAlert size={22} color="#1E293B" />
        <div>
          <h2 style={{ margin: 0, color: '#1E293B' }}>Auditoria Global</h2>
          <p style={{ margin: 0, fontSize: '0.82rem', color: '#64748B' }}>Registro imutável de ações sensíveis (LGPD) — segurança, financeiro, RH e clínico.</p>
        </div>
      </div>

      {/* Filtros */}
      <div style={{ background: 'white', borderRadius: 10, padding: 16, display: 'flex', gap: 16, alignItems: 'flex-end', flexWrap: 'wrap', boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
        <Filter size={18} color="#64748B" style={{ marginBottom: 8 }} />
        <div>
          <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#64748B', marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.04em' }}>De</label>
          <input type="date" className="form-input" value={dataInicio} onChange={e => setDataInicio(e.target.value)} />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#64748B', marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Até</label>
          <input type="date" className="form-input" value={dataFim} onChange={e => setDataFim(e.target.value)} />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#64748B', marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Colaborador</label>
          <select className="form-input" value={usuarioId} onChange={e => setUsuarioId(e.target.value)} style={{ minWidth: 200 }}>
            <option value="">Todos</option>
            {usuarios.map(u => <option key={u.usuario_id} value={u.usuario_id}>{u.usuario_nome}</option>)}
          </select>
        </div>
        <div>
          <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#64748B', marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Módulo</label>
          <select className="form-input" value={modulo} onChange={e => setModulo(e.target.value)} style={{ minWidth: 170 }}>
            <option value="">Todos</option>
            {MODULOS.map(m => <option key={m} value={m}>{m}</option>)}
          </select>
        </div>
        <button className="btn" onClick={fetchRows} style={{ background: '#1E293B', display: 'flex', alignItems: 'center', gap: 8, marginLeft: 'auto' }}>
          <RotateCcw size={15} /> Atualizar
        </button>
      </div>

      {/* Tabela densa */}
      <div style={{ background: 'white', borderRadius: 10, overflow: 'hidden', boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
          <thead>
            <tr style={{ background: '#F8FAFC', textAlign: 'left' }}>
              {['Data/Hora', 'Usuário', 'Módulo', 'Ação', 'Descrição', ''].map(h =>
                <th key={h} style={{ padding: '10px 14px', fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#64748B', borderBottom: '1px solid #E2E8F0' }}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={6} style={{ padding: 20, textAlign: 'center', color: '#94A3B8' }}>Carregando…</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={6} style={{ padding: 20, textAlign: 'center', color: '#94A3B8' }}>Nenhum evento no período/filtro selecionado.</td></tr>
            ) : rows.map(r => {
              const risco = isRisco(r.acao);
              const alerta = !risco && isAlerta(r.acao);
              const temDetalhe = !!(r.dados_antigos || r.dados_novos);
              return (
                <tr key={r.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                  <td style={{ padding: '9px 14px', whiteSpace: 'nowrap', color: '#475569', fontVariantNumeric: 'tabular-nums' }}>{r.data_hora}</td>
                  <td style={{ padding: '9px 14px', fontWeight: 600, color: '#1E293B' }}>{r.usuario_nome}</td>
                  <td style={{ padding: '9px 14px' }}>
                    <span style={{ background: (MODULO_COLORS[r.modulo] || '#64748B') + '1A', color: MODULO_COLORS[r.modulo] || '#64748B', padding: '2px 9px', borderRadius: 10, fontSize: '0.72rem', fontWeight: 700 }}>{r.modulo}</span>
                  </td>
                  <td style={{ padding: '9px 14px' }}>
                    <span style={{
                      background: risco ? '#FEE2E2' : alerta ? '#FEF3C7' : '#F1F5F9',
                      color: risco ? '#B91C1C' : alerta ? '#B45309' : '#475569',
                      padding: '2px 9px', borderRadius: 10, fontSize: '0.72rem', fontWeight: 700,
                    }}>{r.acao}</span>
                  </td>
                  <td style={{ padding: '9px 14px', color: '#334155', maxWidth: 420 }}>{r.descricao}</td>
                  <td style={{ padding: '9px 14px', textAlign: 'right' }}>
                    {temDetalhe && (
                      <button onClick={() => setDetalhe(r)} style={{ background: 'transparent', border: '1px solid #E2E8F0', borderRadius: 6, padding: '4px 8px', fontSize: '0.74rem', color: '#334155', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <Eye size={13} /> Ver Detalhes
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Modal ANTES / DEPOIS */}
      {detalhe && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999 }}>
          <div style={{ background: 'white', borderRadius: 10, width: 720, maxHeight: '85vh', overflowY: 'auto', boxShadow: '0 20px 50px rgba(0,0,0,0.3)' }}>
            <div style={{ padding: '18px 24px', borderBottom: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.02rem', color: '#1E293B' }}>{detalhe.acao}</h3>
                <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: '#64748B' }}>{detalhe.usuario_nome} · {detalhe.data_hora}</p>
              </div>
              <button onClick={() => setDetalhe(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#64748B' }}><X size={20} /></button>
            </div>
            <div style={{ padding: 20 }}>
              <p style={{ margin: '0 0 16px', color: '#334155' }}>{detalhe.descricao}</p>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                <div>
                  <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#B91C1C', marginBottom: 6 }}>Antes</div>
                  <pre style={{ background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 8, padding: 12, fontSize: '0.78rem', overflowX: 'auto', color: '#7F1D1D', margin: 0 }}>
                    {detalhe.dados_antigos ? JSON.stringify(detalhe.dados_antigos, null, 2) : '— (registro novo)'}
                  </pre>
                </div>
                <div>
                  <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#047857', marginBottom: 6 }}>Depois</div>
                  <pre style={{ background: '#F0FDF4', border: '1px solid #BBF7D0', borderRadius: 8, padding: 12, fontSize: '0.78rem', overflowX: 'auto', color: '#064E3B', margin: 0 }}>
                    {detalhe.dados_novos ? JSON.stringify(detalhe.dados_novos, null, 2) : '—'}
                  </pre>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default AuditoriaGlobal;

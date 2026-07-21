// Shell do Módulo Financeiro — guard de rota + navegação por abas.
// Só perfis Diretor (admin) e Financeiro montam este componente.
import { useState } from 'react';
import { Lock, LayoutDashboard, ArrowDownCircle, ArrowUpCircle, Users, Settings, Landmark, BarChart3, ShieldCheck, CheckCircle2 } from 'lucide-react';
import { FinanceiroDashboard } from './Dashboard';
import { ContasPagar } from './ContasPagar';
import { ContasReceber } from './ContasReceber';
import { ContasPagas } from './ContasPagas';
import { FolhaPagamento } from './FolhaPagamento';
import { ConfiguracoesERP } from './configuracoes';
import { ConciliacaoBancaria } from './ConciliacaoBancaria';
import { DashboardFinanceiro } from './DashboardFinanceiro';
import { AlvarasLicencas } from './AlvarasLicencas';

const ALLOWED_ROLES = ['Diretor', 'Financeiro']; // Diretor = admin do sistema

const TABS = [
  { key: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard size={16} /> },
  { key: 'estrategica', label: 'Visão Estratégica (DRE)', icon: <BarChart3 size={16} /> },
  { key: 'ap', label: 'Contas a Pagar', icon: <ArrowUpCircle size={16} /> },
  { key: 'ar', label: 'Contas a Receber', icon: <ArrowDownCircle size={16} /> },
  { key: 'pagas', label: 'Contas Pagas', icon: <CheckCircle2 size={16} /> },
  { key: 'conciliacao', label: 'Conciliação Bancária', icon: <Landmark size={16} /> },
  { key: 'folha', label: 'Folha de Pagamento', icon: <Users size={16} /> },
  { key: 'config', label: 'Configurações ERP', icon: <Settings size={16} /> },
  { key: 'alvaras', label: 'Alvarás e Licenças', icon: <ShieldCheck size={16} /> },
];

export function FinanceiroModule({ user }: { user: { role?: string } | null }) {
  const [tab, setTab] = useState('dashboard');

  // Guard: bloqueia a renderização para perfis não autorizados
  if (!user || !ALLOWED_ROLES.includes(user.role || '')) {
    return (
      <div className="card" style={{ padding: 60, textAlign: 'center' }}>
        <Lock size={44} color="var(--brand-danger)" style={{ marginBottom: 14 }} />
        <h2 style={{ margin: 0, color: 'var(--text-main)' }}>Acesso Restrito</h2>
        <p style={{ color: 'var(--text-muted)', marginTop: 8 }}>
          O Módulo Financeiro é exclusivo para os perfis <strong>Diretor</strong> e <strong>Financeiro</strong>.
        </p>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Abas */}
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
        {TABS.map(t => {
          const active = tab === t.key;
          return (
            <button key={t.key} onClick={() => setTab(t.key)} className={`tab-pill ${active ? 'active' : ''}`} style={{
              display: 'flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap',
            }}>
              {t.icon}{t.label}
            </button>
          );
        })}
      </div>

      {/* Conteúdo */}
      {tab === 'dashboard' && <FinanceiroDashboard />}
      {tab === 'estrategica' && <DashboardFinanceiro />}
      {tab === 'ap' && <ContasPagar />}
      {tab === 'ar' && <ContasReceber />}
      {tab === 'pagas' && <ContasPagas />}
      {tab === 'conciliacao' && <ConciliacaoBancaria />}
      {tab === 'folha' && <FolhaPagamento />}
      {tab === 'config' && <ConfiguracoesERP />}
      {tab === 'alvaras' && <AlvarasLicencas />}
    </div>
  );
}

export default FinanceiroModule;

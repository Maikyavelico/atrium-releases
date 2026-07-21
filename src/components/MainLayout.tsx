// Layout global da aplicação (App Shell): sidebar fixa + topbar + área de conteúdo.
// Envolve todas as rotas autenticadas. Reusa as classes de estilo do projeto
// (.app-container, .sidebar, .main-content, .topbar, .saas-content-area).
import { useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Home, Users, DollarSign, Briefcase, HeartPulse, Syringe,
  Brain, HandHeart, Pill, Apple, Eye, Archive, LogOut, ChevronLeft, Menu,
  ClipboardList, ScrollText, RefreshCw, MessageCircle,
} from 'lucide-react';
import { canAccess } from '../utils/ipc';
import { getIpc } from '../utils/ipc';
import { Avatar } from './Avatar';
import { SosButton } from './SosButton';

type NavItem = { path: string; label: string; icon: React.ReactNode };

// Itens de topo pedidos + módulos clínicos existentes. A visibilidade é filtrada
// por papel (canAccess); rotas sem permissão cadastrada simplesmente não aparecem.
// Lista oficial de módulos da clínica. Leitos/Posto/Agenda/Pacientes/Recepção
// deixaram de ser itens de topo — viraram submódulos internos (ex.: Nova Internação
// dentro de Administrativo).
const NAV: NavItem[] = [
  { path: '/', label: 'Início', icon: <Home size={20} /> },
  { path: '/chat', label: 'Chat', icon: <MessageCircle size={20} /> },
  { path: '/financeiro', label: 'Financeiro', icon: <DollarSign size={20} /> },
  { path: '/recursos-humanos', label: 'Recursos Humanos', icon: <Briefcase size={20} /> },
  { path: '/administrativo', label: 'Administrativo', icon: <Users size={20} /> },
  { path: '/medico', label: 'Médico', icon: <HeartPulse size={20} /> },
  { path: '/enfermagem', label: 'Enfermagem', icon: <Syringe size={20} /> },
  { path: '/psicologia', label: 'Psicologia', icon: <Brain size={20} /> },
  { path: '/servico-social', label: 'Serviço Social', icon: <HandHeart size={20} /> },
  { path: '/farmacia', label: 'Farmácia', icon: <Pill size={20} /> },
  { path: '/nutricao', label: 'Nutrição', icon: <Apple size={20} /> },
  { path: '/monitoria', label: 'Monitoria', icon: <Eye size={20} /> },
  { path: '/pts', label: 'PTS - Evolução', icon: <ClipboardList size={20} /> },
  { path: '/matriciamento', label: 'Matriciamento', icon: <Users size={20} /> },
  { path: '/arquivo-morto', label: 'Arquivo Permanente', icon: <Archive size={20} /> },
  { path: '/auditoria', label: 'Auditoria', icon: <ScrollText size={20} /> },
];

export function MainLayout({ user, onLogout, children }: { user: any; onLogout: () => void; children: React.ReactNode }) {
  const [isOpen, setIsOpen] = useState(true);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const links = NAV.filter(l => canAccess(l.path, user?.role));
  const location = useLocation();
  const navigate = useNavigate();

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    try {
      await getIpc()?.invoke('updater:check');
    } finally {
      setTimeout(() => setCheckingUpdate(false), 2000);
    }
  };

  return (
    <div className="app-container">
      <div className={`sidebar ${isOpen ? '' : 'closed'}`}>
        <div className="sidebar-header">
          <span style={{ fontFamily: "'Playfair Display', Georgia, 'Times New Roman', serif", fontSize: '1.3rem', fontWeight: 700, letterSpacing: '0.5px', color: 'var(--text-primary)' }}>ATRIUM</span>
        </div>
        <div className="sidebar-nav" style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '12px 14px', overflowY: 'auto' }}>
          {links.map(link => {
            const isActive = link.path === '/' ? location.pathname === '/' : location.pathname === link.path;
            return (
              <NavLink
                key={link.path}
                to={link.path}
                end={link.path === '/'}
                onClick={(e) => {
                  // Se o módulo já está ativo, um clique nele reseta a tela (fecha
                  // formulários/telas internas e volta pra visão inicial do módulo)
                  // em vez de não fazer nada — remonta a rota via key em AppRoutes.
                  if (isActive) {
                    e.preventDefault();
                    navigate(link.path, { state: { reset: Date.now() } });
                  }
                }}
                className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
                style={({ isActive }) => ({
                  display: 'flex', alignItems: 'center', gap: 12, padding: '10px 16px', borderRadius: 9999,
                  fontWeight: isActive ? 700 : 500, fontSize: '0.92rem', whiteSpace: 'nowrap',
                  background: isActive ? 'var(--sidebar-active)' : 'transparent',
                  color: isActive ? 'var(--sidebar-active-text)' : 'var(--sidebar-text-muted)',
                  transition: 'background .2s, color .2s',
                })}
              >
                {link.icon}{link.label}
              </NavLink>
            );
          })}
        </div>
        {/* Identidade do usuário logado + logout */}
        <div style={{ padding: 15, borderTop: '1px solid var(--border-color)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20 }}>
            <Avatar src={user?.photo_base64} name={user?.name} size={36} />
            <div style={{ overflow: 'hidden' }}>
              <div style={{ color: 'var(--text-primary)', fontWeight: 600, fontSize: '0.88rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{user?.name || 'Usuário'}</div>
              <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>{user?.role || '—'}</div>
            </div>
          </div>
          <button onClick={onLogout} style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', display: 'flex', gap: 10, alignItems: 'center', cursor: 'pointer' }}>
            <LogOut size={20} /> Sair
          </button>
        </div>
      </div>

      <div className="main-content">
        <div className="topbar">
          <button
            onClick={() => setIsOpen(!isOpen)}
            style={{ marginRight: 'auto', background: 'transparent', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', color: 'var(--text-secondary)' }}
            title={isOpen ? 'Ocultar Menu' : 'Exibir Menu'}
          >
            {isOpen ? <ChevronLeft size={24} /> : <Menu size={24} />}
          </button>
          <button
            onClick={handleCheckUpdate}
            disabled={checkingUpdate}
            title="Verificar Atualizações"
            style={{
              marginLeft: 16, background: 'transparent', border: '1px solid var(--border-color)',
              borderRadius: 9999, padding: '6px 14px', display: 'flex', alignItems: 'center', gap: 8,
              color: 'var(--text-secondary)', cursor: checkingUpdate ? 'default' : 'pointer',
              fontSize: '0.8rem', opacity: checkingUpdate ? 0.6 : 1,
            }}
          >
            <RefreshCw size={16} className={checkingUpdate ? 'spin' : ''} />
            {checkingUpdate ? 'Verificando...' : 'Verificar Atualizações'}
          </button>
          <SosButton user={user} />
        </div>
        <div className="saas-content-area">
          <div key={location.pathname} className="page-transition">{children}</div>
        </div>
      </div>

    </div>
  );
}

export default MainLayout;

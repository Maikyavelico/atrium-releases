// Auditoria — módulo de primeiro nível (extraído de Monitoria). Mesma regra de
// segurança de antes: acesso restrito a Diretor, aplicado tanto na Sidebar
// (canAccess/PAGE_PERMISSIONS) quanto no backend (sys-auditoria-query/usuarios
// rejeitam quem não for Diretor) — nada mudou na fronteira de RBAC, só o local
// de exibição na UI.
import { AuditoriaGlobal } from '../../components/AuditoriaGlobal';

export function Auditoria() {
  return (
    <div style={{ padding: '30px' }}>
      <AuditoriaGlobal />
    </div>
  );
}

export default Auditoria;

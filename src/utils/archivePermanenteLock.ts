// Estado da fechadura digital do Arquivo Permanente. Variável de módulo (não
// React state, não localStorage): sobrevive à navegação entre rotas — que
// remonta a árvore de páginas (ver key em AppRoutes) — mas é zerada num reload
// de página ou no logout, exatamente como pedido ("destranca até a sessão
// expirar ou a página ser recarregada").
let unlocked = false;

export const isArchiveUnlocked = () => unlocked;
export const setArchiveUnlocked = (value: boolean) => { unlocked = value; };

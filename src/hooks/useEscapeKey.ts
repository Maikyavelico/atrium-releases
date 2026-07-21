// Hook global de cancelamento: qualquer modal/drawer/formulário aberto pode
// chamar useEscapeKey(callback) para fechar/cancelar ao pressionar ESC. Vários
// componentes montados ao mesmo tempo cada um regista seu próprio listener —
// o React não garante ordem de desmontagem entre eles, então cada callback só
// reage enquanto o componente que o registrou estiver de fato montado.
import { useEffect } from 'react';

export function useEscapeKey(onEscape: () => void, enabled: boolean = true) {
  useEffect(() => {
    if (!enabled) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onEscape();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);
}

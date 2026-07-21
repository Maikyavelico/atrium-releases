// Sirene sintética (Web Audio API, sem arquivos externos): dois tons alternando
// rapidamente, em loop, até o alerta ser reconhecido — garante que a equipe
// olhe para o monitor mesmo sem estar de olho na tela no momento do disparo.
export function startSiren(): () => void {
  const Ctx = window.AudioContext || (window as any).webkitAudioContext;
  if (!Ctx) return () => {};
  const ctx: AudioContext = new Ctx();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'square';
  gain.gain.value = 0.18;
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start();

  let high = true;
  osc.frequency.setValueAtTime(880, ctx.currentTime);
  const toggle = setInterval(() => {
    high = !high;
    osc.frequency.setValueAtTime(high ? 880 : 440, ctx.currentTime);
  }, 350);

  return () => {
    clearInterval(toggle);
    try { osc.stop(); } catch (e) { /* já parado */ }
    ctx.close().catch(() => {});
  };
}

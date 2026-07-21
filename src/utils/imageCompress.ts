// Compressão/redimensionamento de fotos de perfil antes de virarem base64 e
// irem pro IPC. Sem isso, uma foto de celular (3-5MB) salva crua no disco a
// cada paciente/colaborador incha o armazenamento rapidamente. Alvo: caber em
// maxDim×maxDim e ~targetKB de base64, via Canvas API nativa (sem dependência nova).
export async function compressImageToDataUrl(
  file: File,
  { maxDim = 400, targetKB = 50 }: { maxDim?: number; targetKB?: number } = {}
): Promise<string> {
  const bitmap = await loadBitmap(file);
  const { width, height } = fitDimensions(bitmap.width, bitmap.height, maxDim);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D não suportado neste ambiente.');
  ctx.drawImage(bitmap as CanvasImageSource, 0, 0, width, height);

  const targetBytes = targetKB * 1024;
  let quality = 0.8;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  while (base64Size(dataUrl) > targetBytes && quality > 0.4) {
    quality -= 0.1;
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }
  return dataUrl;
}

function fitDimensions(w: number, h: number, maxDim: number) {
  if (w <= maxDim && h <= maxDim) return { width: w, height: h };
  const ratio = Math.min(maxDim / w, maxDim / h);
  return { width: Math.round(w * ratio), height: Math.round(h * ratio) };
}

function base64Size(dataUrl: string): number {
  const raw = dataUrl.split(',')[1] || '';
  return Math.floor((raw.length * 3) / 4);
}

async function loadBitmap(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if ('createImageBitmap' in window) {
    try { return await createImageBitmap(file); } catch { /* fallback abaixo */ }
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

const MAX_SIDE = 1600;

/** A phone photo or a designer's export, shrunk to what a TV can show. */
export async function posterFromFile(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('No se pudo leer la imagen. Usa un JPG, PNG o WebP.');
  });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d')!;
  // Transparent areas turn black, like the TV behind them.
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.85);
}

/** "sábado, 9 de enero", from the stored YYYY-MM-DD. */
export function showDateText(date: string) {
  return new Date(`${date}T12:00:00`).toLocaleDateString('es-BO', { weekday: 'long', day: 'numeric', month: 'long' });
}

/** The bar's night turns over at 06:00 in La Paz (UTC-4), as on the server. */
export function tonightKey(now = new Date()) {
  return new Date(now.getTime() - 10 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

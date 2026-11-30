/**
 * Общий кэш картинок для холста: dataUrl → HTMLImageElement.
 * Загрузка асинхронна; по готовности вызывается onLoad (стор поднимает
 * версию, холст перерисовывается). Переиспользуется токенами-образами
 * (итерация 13) и подложками (итерация 11).
 */

const cache = new Map<string, HTMLImageElement>();

export function getCachedImage(dataUrl: string, onLoad: () => void): HTMLImageElement | null {
  const cached = cache.get(dataUrl);
  if (cached) return cached.complete && cached.naturalWidth > 0 ? cached : null;
  const img = new Image();
  img.onload = onLoad;
  cache.set(dataUrl, img);
  img.src = dataUrl;
  return null;
}

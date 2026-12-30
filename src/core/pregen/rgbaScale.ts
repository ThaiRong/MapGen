/**
 * Даунскейл RGBA-буфера (фикс F17): отладочные слои рендера
 * (hillshade/hypsometry/forest/water) нужны только для диагностики,
 * полный размер сетки не оправдан — кодируем их уменьшенными.
 * Box-average по исходным пикселям, чистая функция.
 */

export interface RgbaImage {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}

/**
 * Уменьшает изображение так, чтобы большая сторона ≤ maxSide.
 * Меньшие изображения возвращаются как есть (та же ссылка на буфер).
 */
export function downscaleRgba(rgba: Uint8ClampedArray, width: number, height: number, maxSide: number): RgbaImage {
  const side = Math.max(width, height);
  if (side <= maxSide || width <= 0 || height <= 0) return { rgba, width, height };
  const k = maxSide / side;
  const w2 = Math.max(1, Math.round(width * k));
  const h2 = Math.max(1, Math.round(height * k));
  const acc = new Float64Array(w2 * h2 * 4);
  const cnt = new Uint32Array(w2 * h2);
  for (let y = 0; y < height; y += 1) {
    const dy = Math.min(h2 - 1, Math.floor(y * k));
    for (let x = 0; x < width; x += 1) {
      const dx = Math.min(w2 - 1, Math.floor(x * k));
      const si = (y * width + x) * 4;
      const di = (dy * w2 + dx) * 4;
      acc[di] += rgba[si];
      acc[di + 1] += rgba[si + 1];
      acc[di + 2] += rgba[si + 2];
      acc[di + 3] += rgba[si + 3];
      cnt[dy * w2 + dx] += 1;
    }
  }
  const out = new Uint8ClampedArray(w2 * h2 * 4);
  for (let i = 0; i < w2 * h2; i += 1) {
    const n = Math.max(1, cnt[i]);
    out[i * 4] = acc[i * 4] / n;
    out[i * 4 + 1] = acc[i * 4 + 1] / n;
    out[i * 4 + 2] = acc[i * 4 + 2] / n;
    out[i * 4 + 3] = acc[i * 4 + 3] / n;
  }
  return { rgba: out, width: w2, height: h2 };
}

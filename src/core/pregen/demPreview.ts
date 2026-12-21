/**
 * Прегенерация (итерация 20): растровый предпросмотр DEM.
 *
 * Чистая функция DEM → RGBA (без DOM/canvas): гипсометрическая шкала —
 * вода синяя (глубже = темнее), суша зелёно-коричнево-серо-белая по
 * высоте относительно (seaLevelM … maxElevationM). Альфа всегда 255.
 * Детерминизм: выход зависит только от входных массивов и порогов.
 */

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Линейная интерполяция RGB между двумя точками шкалы. */
function mix3(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

/** Точки гипсометрической шкалы суши (t 0→1: побережье → пики). */
const LAND_STOPS: [number, [number, number, number]][] = [
  [0, [142, 170, 96]],
  [0.25, [104, 140, 74]],
  [0.5, [150, 138, 88]],
  [0.75, [132, 118, 104]],
  [0.9, [168, 164, 160]],
  [1, [255, 255, 255]],
];

/** Точки шкалы воды (t 0→1: урез → глубина). */
const WATER_STOPS: [number, [number, number, number]][] = [
  [0, [120, 172, 205]],
  [1, [32, 68, 120]],
];

function sampleStops(stops: [number, [number, number, number]][], t: number): [number, number, number] {
  const tt = clamp01(t);
  for (let i = 1; i < stops.length; i += 1) {
    if (tt <= stops[i][0]) {
      const [t0, c0] = stops[i - 1];
      const [t1, c1] = stops[i];
      const k = t1 > t0 ? (tt - t0) / (t1 - t0) : 0;
      return mix3(c0, c1, clamp01(k));
    }
  }
  return stops[stops.length - 1][1];
}

/**
 * Возвращает RGBA-буфер (width*height*4) для DEM. Входные массивы
 * должны иметь длину width*height; нарушение — ошибка вызова.
 */
export function demToRgba(
  dem: Float32Array,
  waterMask: Uint8Array,
  width: number,
  height: number,
  seaLevelM: number,
  maxElevationM: number,
): Uint8ClampedArray {
  const n = width * height;
  if (dem.length !== n || waterMask.length !== n) {
    throw new Error(`demToRgba: ожидается ${n} ячеек, получено dem=${dem.length}, waterMask=${waterMask.length}`);
  }
  const landSpan = Math.max(1, maxElevationM - seaLevelM);
  // Глубина условная: самая тёмная вода на (sea − 0.15 × landSpan).
  const deepM = seaLevelM - landSpan * 0.15;
  const rgba = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i += 1) {
    const o = i * 4;
    if (waterMask[i] === 1) {
      // В DEM вода плоская на seaLevelM; оттенок — по мелкой детали ниже
      // уреза нет, берём фиксированную «среднюю» воду t=0.35.
      const t = dem[i] < seaLevelM ? clamp01((seaLevelM - dem[i]) / Math.max(1, seaLevelM - deepM)) : 0.35;
      const [r, g, b] = sampleStops(WATER_STOPS, t);
      rgba[o] = r;
      rgba[o + 1] = g;
      rgba[o + 2] = b;
    } else {
      const t = clamp01((dem[i] - seaLevelM) / landSpan);
      const [r, g, b] = sampleStops(LAND_STOPS, t);
      rgba[o] = r;
      rgba[o + 1] = g;
      rgba[o + 2] = b;
    }
    rgba[o + 3] = 255;
  }
  return rgba;
}

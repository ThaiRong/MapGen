/**
 * Структурные референсы (итерация 27, ТЗ §12): чтение shapefile
 * береговых линий и профиль изрезанности берега.
 *
 * Идея: реальные полилинии (Natural Earth) — ОБРАЗЕЦ ПРАВДОПОДОБНЫХ
 * СТРУКТУР, а не география к копированию. Из них извлекается
 * статистика (амплитуда и масштаб изрезанности), которой калибруется
 * детальное поле в generateDem; состав суши/воды по-прежнему задают
 * спека (landWaterRatio) и маски схемы.
 *
 * Модуль — чистые функции: ни fs, ни сети, ни DOM. Байты файлов
 * поставляет слой хранения через хук PipelineHooks.loadStructureReference.
 * Необязательный источник: повреждённые/пустые данные → предупреждения
 * и null-профиль, генерация не падает (ТЗ §12).
 *
 * Система координат shapefile НЕ интерпретируется: нас интересует
 * только форма кривых, поэтому градусы переводятся в километры
 * приближённо (см. KM_PER_DEGREE), без геодезии и проекций.
 */

import { SourcesError } from "./sources";

/** Версия алгоритма структурных референсов (в structure_stats.json). */
export const STRUCTURE_ALGO_VERSION = "27.1";

/**
 * Приближённый перевод градусов в километры: среднее между 111.32 км
 * (экваториальная параллель) и 110.57 км (меридиан) — точности формы
 * кривой достаточно, геодезия не нужна (см. шапку).
 */
const KM_PER_DEGREE = 111.195;

/**
 * Окно детренда скользящего среднего, км (эвристика): формы крупнее
 * ~20 км считаются «трендом» берега (заливы, полуострова), мельче —
 * «изрезанностью», которую мы и калибруем.
 */
const DETREND_WINDOW_KM = 20;

/**
 * Нормировка изрезанности (эвристика): jaggedness = clamp01(amp/scale
 * × JAGGEDNESS_NORM). При отношении амплитуды к масштабу ~0.5 линия
 * считается максимально «рваной».
 */
const JAGGEDNESS_NORM = 2;

/** Верхняя граница лага автокорреляции (в шагах ресэмплинга). */
const MAX_AUTOCORR_LAG = 200;

/** Минимум исходных точек полилинии для участия в профиле. */
const MIN_SOURCE_POINTS = 3;

export interface ShpPoint {
  x: number;
  y: number;
}

export interface Polyline {
  points: ShpPoint[];
}

export interface ShpParseResult {
  polylines: Polyline[];
  warnings: string[];
}

export interface CoastlineProfile {
  /** Суммарная длина использованных полилиний после ресэмплинга, км. */
  referenceLengthKm: number;
  /** RMS отклонения точек от тренда (окно DETREND_WINDOW_KM), км. */
  detailAmplitudeKm: number;
  /** Характерный масштаб изрезанности (первый лаг автокорреляции < 0), км. */
  dominantScaleKm: number;
  /** Изрезанность 0..1 (эвристика JAGGEDNESS_NORM). */
  jaggedness: number;
  /** Сколько полилиний вошло в профиль. */
  polylinesUsed: number;
  warnings: string[];
}

export interface CoastProfileResult {
  /** null — профиль построить не удалось (ввод пуст/вырожден). */
  profile: CoastlineProfile | null;
  warnings: string[];
}

function failShp(message: string): never {
  throw new SourcesError("shp", `Повреждённый shapefile: ${message}`);
}

/**
 * Минимальный читатель shapefile БЕЗ зависимостей.
 * Поддерживаются записи PolyLine (тип 3) и Polygon (тип 5 — кольца
 * трактуются как полилинии); Null Shape (0) пропускается тихо, прочие
 * типы — с предупреждением. Все чтения проверяют границы; усечённый
 * файл — SourcesError.
 */
export function parseShpPolylines(bytes: Uint8Array): ShpParseResult {
  const warnings: string[] = [];
  if (bytes.length < 100) failShp("файл меньше главного заголовка (100 байт)");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getInt32(0, false) !== 9994) failShp("неверный код файла (ожидается 9994)");
  // Спецификация shapefile: длина файла (16-бит слова) — смещение 24,
  // big-endian; версия — смещение 28, little-endian; тип геометрии —
  // смещение 32, little-endian. (Фикс F16: раньше смещения 24/28 были
  // перепутаны, валидные файлы Natural Earth отклонялись.)
  const fileWords = view.getInt32(24, false);
  const fileBytes = fileWords * 2;
  if (view.getInt32(28, true) !== 1000) failShp("неверная версия файла (ожидается 1000)");
  if (fileBytes > bytes.length) failShp("файл усечён (длина из заголовка больше фактической)");
  const mainType = view.getInt32(32, true);
  if (mainType !== 3 && mainType !== 5 && mainType !== 0) {
    warnings.push(`тип геометрии ${mainType} не поддерживается (нужны PolyLine/Polygon) — записи будут пропущены по типу`);
  }

  const polylines: Polyline[] = [];
  let offset = 100;
  let skippedByType = 0;
  while (offset < fileBytes) {
    if (offset + 8 > fileBytes) failShp("усечён заголовок записи");
    const contentWords = view.getInt32(offset + 4, false);
    const contentBytes = contentWords * 2;
    const contentStart = offset + 8;
    if (contentBytes < 4 || contentStart + contentBytes > fileBytes) {
      failShp("усечено содержимое записи");
    }
    const shapeType = view.getInt32(contentStart, true);
    if (shapeType === 3 || shapeType === 5) {
      // Box (32 байта) + numParts + numPoints + parts + points.
      if (contentBytes < 44) failShp("запись PolyLine/Polygon короче заголовка");
      const numParts = view.getInt32(contentStart + 36, true);
      const numPoints = view.getInt32(contentStart + 40, true);
      if (numParts < 0 || numPoints < 0) failShp("отрицательное число частей/точек");
      const partsEnd = contentStart + 44 + numParts * 4;
      const pointsEnd = partsEnd + numPoints * 16;
      if (pointsEnd > contentStart + contentBytes) failShp("усечены массивы parts/points");
      for (let part = 0; part < numParts; part += 1) {
        const first = view.getInt32(contentStart + 44 + part * 4, true);
        const last = part + 1 < numParts ? view.getInt32(contentStart + 44 + (part + 1) * 4, true) : numPoints;
        if (first < 0 || last < first || last > numPoints) failShp("некорректные границы части");
        const points: ShpPoint[] = [];
        for (let p = first; p < last; p += 1) {
          const base = partsEnd + p * 16;
          const x = view.getFloat64(base, true);
          const y = view.getFloat64(base + 8, true);
          if (!Number.isFinite(x) || !Number.isFinite(y)) failShp("нечисловые координаты точки");
          points.push({ x, y });
        }
        if (points.length > 0) polylines.push({ points });
      }
    } else if (shapeType !== 0) {
      skippedByType += 1;
    }
    offset = contentStart + contentBytes;
  }
  if (skippedByType > 0) {
    warnings.push(`пропущено записей неподдерживаемого типа: ${skippedByType}`);
  }
  return { polylines, warnings };
}

/* ---------- Профиль береговой линии ---------- */

interface KmPoint {
  x: number;
  y: number;
}

/**
 * Градусы → километры, приближённо: ось Y масштабируется константой,
 * ось X — константой × cos(средней широты). Погрешность на полюсах
 * велика, но нас интересует только форма кривой (см. шапку).
 */
function toKm(points: ShpPoint[]): KmPoint[] {
  let latSum = 0;
  for (const p of points) latSum += p.y;
  const lat0 = points.length > 0 ? (latSum / points.length) * (Math.PI / 180) : 0;
  const kx = KM_PER_DEGREE * Math.cos(lat0);
  return points.map((p) => ({ x: p.x * kx, y: p.y * KM_PER_DEGREE }));
}

/** Ресэмплинг линейной интерполяцией по длине дуги с шагом stepKm. */
function resample(points: KmPoint[], stepKm: number): KmPoint[] {
  if (points.length < 2 || stepKm <= 0) return [];
  const cumulative: number[] = [0];
  for (let i = 1; i < points.length; i += 1) {
    const dx = points[i].x - points[i - 1].x;
    const dy = points[i].y - points[i - 1].y;
    cumulative.push(cumulative[i - 1] + Math.hypot(dx, dy));
  }
  const total = cumulative[cumulative.length - 1];
  if (total <= 0) return [];
  const out: KmPoint[] = [];
  let seg = 1;
  for (let target = 0; target <= total; target += stepKm) {
    while (seg < points.length - 1 && cumulative[seg] < target) seg += 1;
    const segStart = cumulative[seg - 1];
    const segLen = cumulative[seg] - segStart;
    const t = segLen > 0 ? (target - segStart) / segLen : 0;
    out.push({
      x: points[seg - 1].x + (points[seg].x - points[seg - 1].x) * t,
      y: points[seg - 1].y + (points[seg].y - points[seg - 1].y) * t,
    });
  }
  return out;
}

/**
 * Отклонения точек от локального тренда: ЗНАКОВОЕ перпендикулярное
 * расстояние от p_i до хорды окна (p_from → p_to, окно по
 * DETREND_WINDOW_KM). Знак — сторона хорды (cross-product), он нужен
 * автокорреляции: у «рваной» линии знак чередуется с характерным
 * периодом. Расстояние до ХОРДЫ, а не до точки скользящего среднего:
 * среднее точек прямой линии смещено вдоль неё, и наивная метрика
 * «расстояние до среднего» давала бы прямой линии ложную
 * изрезанность. Возвращает ряд отклонений в км (внутренние точки).
 */
function detrendedDeviations(points: KmPoint[], stepKm: number): number[] {
  const n = points.length;
  const half = Math.max(1, Math.round(DETREND_WINDOW_KM / stepKm / 2));
  const out: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const from = Math.max(0, i - half);
    const to = Math.min(n - 1, i + half);
    if (to === from) continue;
    const ax = points[from].x;
    const ay = points[from].y;
    const bx = points[to].x;
    const by = points[to].y;
    const chordX = bx - ax;
    const chordY = by - ay;
    const chordLen = Math.hypot(chordX, chordY);
    if (chordLen <= 0) continue;
    // Перпендикулярное расстояние со знаком стороны хорды.
    const cross = chordX * (points[i].y - ay) - chordY * (points[i].x - ax);
    out.push(cross / chordLen);
  }
  return out;
}

/**
 * Профиль изрезанности по набору полилиний. Пустой/вырожденный ввод
 * (нет полилиний ≥ MIN_SOURCE_POINTS точек, нулевая длина после
 * ресэмплинга) → profile = null + предупреждение: источник
 * необязательный, генерация продолжается без калибровки (ТЗ §12).
 */
export function coastProfileFromPolylines(polylines: Polyline[], stepKm = 1): CoastProfileResult {
  const warnings: string[] = [];
  const series: { deviations: number[]; lengthKm: number }[] = [];
  let considered = 0;
  for (const line of polylines) {
    if (line.points.length < MIN_SOURCE_POINTS) continue;
    considered += 1;
    const resampled = resample(toKm(line.points), stepKm);
    if (resampled.length < MIN_SOURCE_POINTS) continue;
    series.push({
      deviations: detrendedDeviations(resampled, stepKm),
      lengthKm: (resampled.length - 1) * stepKm,
    });
  }
  if (series.length === 0) {
    warnings.push(
      considered === 0
        ? "в structure-паке нет полилиний с ≥ 3 точками — калибровка пропущена"
        : "полилинии слишком короткие для шага ресэмплинга — калибровка пропущена",
    );
    return { profile: null, warnings };
  }

  let lengthSum = 0;
  let sqSum = 0;
  let countSum = 0;
  for (const s of series) {
    lengthSum += s.lengthKm;
    for (const d of s.deviations) {
      sqSum += d * d;
      countSum += 1;
    }
  }
  const detailAmplitudeKm = countSum > 0 ? Math.sqrt(sqSum / countSum) : 0;

  // Автокорреляция рядов отклонений (по каждой полилинии отдельно,
  // числители/знаменатели суммируются): первый лаг < 0 — характерный
  // масштаб. Вырожденные ряды (нулевая дисперсия) — fallback на окно
  // детренда с предупреждением.
  const means = series.map((s) => {
    let sum = 0;
    for (const d of s.deviations) sum += d;
    return s.deviations.length > 0 ? sum / s.deviations.length : 0;
  });
  let den = 0;
  for (let si = 0; si < series.length; si += 1) {
    for (const d of series[si].deviations) {
      const v = d - means[si];
      den += v * v;
    }
  }
  let dominantScaleKm: number;
  if (den <= 0) {
    warnings.push("отклонения вырождены (прямые линии) — масштаб изрезанности принят равным окну детренда");
    dominantScaleKm = DETREND_WINDOW_KM;
  } else {
    const maxLag = Math.min(MAX_AUTOCORR_LAG, ...series.map((s) => Math.max(1, Math.floor(s.deviations.length / 2))));
    let found: number | null = null;
    for (let lag = 1; lag <= maxLag; lag += 1) {
      let num = 0;
      for (let si = 0; si < series.length; si += 1) {
        const dev = series[si].deviations;
        for (let i = 0; i + lag < dev.length; i += 1) {
          num += (dev[i] - means[si]) * (dev[i + lag] - means[si]);
        }
      }
      if (num < 0) {
        found = lag;
        break;
      }
    }
    if (found === null) {
      warnings.push(`автокорреляция не падает ниже 0 до лага ${maxLag} — масштаб принят равным окну детренда`);
      dominantScaleKm = DETREND_WINDOW_KM;
    } else {
      dominantScaleKm = found * stepKm;
    }
  }

  const jaggedness =
    dominantScaleKm > 0
      ? Math.min(1, Math.max(0, (detailAmplitudeKm / dominantScaleKm) * JAGGEDNESS_NORM))
      : 0;

  return {
    profile: {
      referenceLengthKm: lengthSum,
      detailAmplitudeKm,
      dominantScaleKm,
      jaggedness,
      polylinesUsed: series.length,
      warnings,
    },
    warnings,
  };
}

/**
 * Прегенерация (итерация 24): минимальный GeoTIFF-писатель/читатель.
 *
 * Пишет baseline TIFF (little-endian), одна полоса float32
 * (SampleFormat=IEEEFP), без сжатия, один Strip, плюс GeoTIFF-теги
 * ModelPixelScaleTag (33550) и ModelTiepointTag (33922). Этого
 * достаточно, чтобы файл открывался в QGIS/GDAL как float32 DEM.
 *
 * ЧЕСТНОЕ ограничение: CRS не прописывается — карта вымышленная,
 * сетка локальная метрическая (метры от левого верхнего угла), это не
 * WGS84 и не UTM. GeographicTypeGeoKey сознательно не пишем; реальный
 * географический режим — после приёмки MVP (ТЗ §21).
 *
 * readGeotiffFloat32 — читатель ровно этого формата (для round-trip
 * тестов), а не универсальный парсер TIFF.
 */

export class GeoTiffError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GeoTiffError";
  }
}

const TYPE_SHORT = 3;
const TYPE_LONG = 4;
const TYPE_DOUBLE = 12;

interface TiffEntry {
  tag: number;
  type: number;
  count: number;
  /** Значение (для SHORT/LONG count=1) или смещение данных. */
  value: number;
}

/**
 * Пишет float32 DEM в GeoTIFF. cellSizeKm — физический размер ячейки;
 * в тег уходит масштаб в МЕТРАХ (cellSizeKm × 1000). Детерминировано.
 */
export function writeGeotiffFloat32(
  dem: Float32Array,
  width: number,
  height: number,
  cellSizeKm: number,
): Uint8Array {
  const n = width * height;
  if (dem.length !== n || width <= 0 || height <= 0) {
    throw new GeoTiffError(`GeoTIFF: ожидается ${n} ячеек (${width}×${height})`);
  }
  const scaleM = cellSizeKm * 1000;

  const entries: TiffEntry[] = [
    { tag: 256, type: TYPE_LONG, count: 1, value: width }, // ImageWidth
    { tag: 257, type: TYPE_LONG, count: 1, value: height }, // ImageLength
    { tag: 258, type: TYPE_SHORT, count: 1, value: 32 }, // BitsPerSample
    { tag: 259, type: TYPE_SHORT, count: 1, value: 1 }, // Compression = none
    { tag: 262, type: TYPE_SHORT, count: 1, value: 1 }, // Photometric = BlackIsZero
    { tag: 273, type: TYPE_LONG, count: 1, value: 0 }, // StripOffsets — позже
    { tag: 277, type: TYPE_SHORT, count: 1, value: 1 }, // SamplesPerPixel
    { tag: 278, type: TYPE_LONG, count: 1, value: height }, // RowsPerStrip
    { tag: 279, type: TYPE_LONG, count: 1, value: n * 4 }, // StripByteCounts
    { tag: 339, type: TYPE_SHORT, count: 1, value: 3 }, // SampleFormat = IEEEFP
    { tag: 1025, type: TYPE_SHORT, count: 1, value: 1 }, // GTRasterType = PixelIsArea
    { tag: 33550, type: TYPE_DOUBLE, count: 3, value: 0 }, // ModelPixelScale — позже
    { tag: 33922, type: TYPE_DOUBLE, count: 6, value: 0 }, // ModelTiepoint — позже
  ];

  // Раскладка: header (8) + IFD (2 + 13×12 + 4 = 162) → 170,
  // выравнивание до 8 → 176; pixelScale 24 байта, tiepoint 48 байт, strip.
  const ifdOffset = 8;
  const scaleOffset = 176;
  const tiepointOffset = scaleOffset + 24;
  const stripOffset = tiepointOffset + 48;
  const total = stripOffset + n * 4;
  const bytes = new Uint8Array(total);
  const view = new DataView(bytes.buffer);

  // Header.
  bytes[0] = 0x49; // I
  bytes[1] = 0x49; // I
  view.setUint16(2, 42, true);
  view.setUint32(4, ifdOffset, true);

  // IFD.
  view.setUint16(ifdOffset, entries.length, true);
  entries.forEach((entry, idx) => {
    const at = ifdOffset + 2 + idx * 12;
    const value =
      entry.tag === 273 ? stripOffset : entry.tag === 33550 ? scaleOffset : entry.tag === 33922 ? tiepointOffset : entry.value;
    view.setUint16(at, entry.tag, true);
    view.setUint16(at + 2, entry.type, true);
    view.setUint32(at + 4, entry.count, true);
    if (entry.type === TYPE_SHORT && entry.count === 1 && entry.tag !== 273) {
      view.setUint16(at + 8, value, true);
      view.setUint16(at + 10, 0, true);
    } else {
      view.setUint32(at + 8, value, true);
    }
  });
  view.setUint32(ifdOffset + 2 + entries.length * 12, 0, true); // next IFD

  // GeoTIFF-теги: масштаб и привязка растра (0,0,0) → мира (0,0,0).
  view.setFloat64(scaleOffset, scaleM, true);
  view.setFloat64(scaleOffset + 8, scaleM, true);
  view.setFloat64(scaleOffset + 16, 0, true);
  const tie = [0, 0, 0, 0, 0, 0];
  tie.forEach((v, i) => view.setFloat64(tiepointOffset + i * 8, v, true));

  // Полоса float32 little-endian.
  for (let i = 0; i < n; i += 1) {
    view.setFloat32(stripOffset + i * 4, dem[i], true);
  }
  return bytes;
}

/** Читатель ровно формата writeGeotiffFloat32 (для тестов). */
export function readGeotiffFloat32(bytes: Uint8Array): {
  width: number;
  height: number;
  scaleM: number;
  dem: Float32Array;
} {
  if (bytes.length < 8 || bytes[0] !== 0x49 || bytes[1] !== 0x49) {
    throw new GeoTiffError("GeoTIFF: не little-endian TIFF");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint16(2, true) !== 42) throw new GeoTiffError("GeoTIFF: неверная метка формата");
  const ifdOffset = view.getUint32(4, true);
  const count = view.getUint16(ifdOffset, true);
  const tags = new Map<number, { type: number; value: number }>();
  for (let i = 0; i < count; i += 1) {
    const at = ifdOffset + 2 + i * 12;
    const tag = view.getUint16(at, true);
    const type = view.getUint16(at + 2, true);
    const value = type === TYPE_SHORT ? view.getUint16(at + 8, true) : view.getUint32(at + 8, true);
    tags.set(tag, { type, value });
  }
  const width = tags.get(256)?.value;
  const height = tags.get(257)?.value;
  const stripOffset = tags.get(273)?.value;
  const stripBytes = tags.get(279)?.value;
  if (!width || !height || stripOffset === undefined || stripBytes !== width * height * 4) {
    throw new GeoTiffError("GeoTIFF: неожиданная компоновка полосы");
  }
  if (tags.get(258)?.value !== 32 || tags.get(339)?.value !== 3) {
    throw new GeoTiffError("GeoTIFF: ожидается float32 (IEEEFP)");
  }
  const scaleOffset = tags.get(33550)?.value;
  if (scaleOffset === undefined) throw new GeoTiffError("GeoTIFF: нет ModelPixelScaleTag");
  const scaleM = view.getFloat64(scaleOffset, true);
  const dem = new Float32Array(width * height);
  for (let i = 0; i < dem.length; i += 1) {
    dem[i] = view.getFloat32(stripOffset + i * 4, true);
  }
  return { width, height, scaleM, dem };
}

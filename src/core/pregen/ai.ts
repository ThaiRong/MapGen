/**
 * Прегенерация (итерация 23): AI — PromptBuilder, провайдеры, композитинг.
 *
 * ТЗ §13–15: нейросеть — управляемый стилизатор, а не источник
 * картографических данных. Геометрия (вода, береговая линия, реки,
 * горизонтали, подписи, рамка) остаётся детерминированной; AI даёт
 * только текстуру и применяется в разрешённых масках с ограниченной
 * силой. Таймаут/отказ AI не уничтожает базовую карту.
 *
 * Офлайн-дисциплина: ядро не делает fetch само — LocalHTTPProvider
 * получает fetch/encodePng/decodePng инъекцией из UI-слоя, тесты
 * подставляют заглушки. Адрес — строго 127.0.0.1/localhost.
 * ExternalHTTPProvider сознательно НЕ реализован (ТЗ §14: только под
 * выбранный сервис, без выдумывания универсального внешнего API).
 */

import { fbm2 } from "../generation/noise";
import { hashSeed } from "../generation/rng";
import type { MapSpec } from "./types";
import type { DemStats } from "./terrain";
import type { HydrologyStats } from "./hydrology";

export const AI_ALGO_VERSION = "23.1";

export class AiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiError";
  }
}

/* ---------- Типы провайдеров (ТЗ §14) ---------- */

export interface ProviderCapabilities {
  imageToImage: boolean;
  controlImages: boolean;
  styleReference: boolean;
  seedSupport: boolean;
  negativePrompt: boolean;
  minSize: number;
  maxSize: number;
}

export interface AiImage {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface AIRequest {
  prompt: string;
  /** Формируется только если capabilities.negativePrompt (ТЗ §13). */
  negativePrompt?: string;
  seed: string;
  width: number;
  height: number;
  /** 0..1 — сила стилизации (denoising strength у local). */
  strength: number;
  /** Исходное изображение img2img — детерминированная базовая карта. */
  image: AiImage;
  /** Управляющие изображения (только если capabilities.controlImages). */
  controlImages?: (AiImage & { name: string })[];
  /**
   * Стилевые референсы из включённых паков (итерация 26) — только
   * если capabilities.styleReference; иначе пайплайн их не передаёт,
   * а validate отклоняет запрос (защита от нечестной передачи).
   */
  styleReferenceImages?: (AiImage & { name: string; packId: string })[];
}

export interface AIResult {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  /** Метаданные провайдера БЕЗ секретов и без самой картинки. */
  metadata: Record<string, unknown>;
  warnings: string[];
}

export interface AIProvider {
  capabilities(): ProviderCapabilities;
  validate(request: AIRequest): void;
  generate(request: AIRequest): Promise<AIResult>;
}

/* ---------- PromptBuilder (ТЗ §13) ---------- */

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** Округление до 5 % — доли из масок без ложной точности. */
const round5 = (share: number): number => Math.round(clamp01(share) * 20) * 5;

const reliefPhrase = (spec: MapSpec): string => {
  const ratio = spec.relief.mountainsHillsRatio;
  if (ratio > 0.6) return "rugged mountainous relief with sharp ridgelines";
  if (ratio > 0.3) return "rolling hilly relief with moderate slopes";
  return "gentle lowland plains with soft elevation changes";
};

/**
 * Промпт из валидированного MapSpec (ТЗ §13), а не из произвольной
 * строки. Детерминирован: те же параметры — тот же текст. Не содержит
 * ключей, путей, URL, числовых отметок высот и просьб рисовать текст.
 */
export function buildPrompt(spec: MapSpec, terrain: DemStats, hydrology?: HydrologyStats | null): string {
  const water = round5(terrain.waterShare);
  const forest = round5(spec.cover.forestShare);
  const parts: string[] = [
    "Modern topographic cartography texture",
    reliefPhrase(spec),
    `subtle hypsometric tinting and soft neutral hillshade, clean contemporary cartographic color palette`,
    `approximately ${water}% water and ${100 - water}% land by mask area, about ${forest}% of the land forested`,
  ];
  if (hydrology && hydrology.riversTotal > 0) {
    parts.push("a natural river drainage network carved into the terrain");
  }
  parts.push(
    "Preserve the coastline, water masks, drainage structure and major ridge placement provided by the control images",
    "Produce visual terrain treatment only: no text, no labels, no numbers, no legend, no scale bar, no logos, no decorative fantasy ornaments, no frame",
    "The result is a seamless full-size texture layer for deterministic cartographic compositing",
  );
  return parts.join(". ") + ".";
}

/** Negative prompt — только при поддержке провайдером (ТЗ §13). */
export function buildNegativePrompt(): string {
  return [
    "text",
    "labels",
    "numbers",
    "legend",
    "scale bar",
    "logos",
    "watermark",
    "frame",
    "border",
    "fantasy ornaments",
    "castles",
    "people",
    "animals",
    "blurry",
    "low quality",
  ].join(", ");
}

/* ---------- MockProvider (ТЗ §14: эталон offline MVP) ---------- */

/** Защита: style-референсы отклоняются, если провайдер их не поддерживает. */
function ensureStyleRefsSupported(request: AIRequest, caps: ProviderCapabilities): void {
  if (request.styleReferenceImages && request.styleReferenceImages.length > 0 && !caps.styleReference) {
    throw new AiError("Провайдер не поддерживает стилевой референс, изображения не могут быть переданы");
  }
}

/**
 * Средний цвет стилевых референсов: выборка с шагом (не более ~4096
 * сэмплов на изображение), детерминированно от содержимого.
 */
function averageStyleColor(images: (AiImage & { name: string; packId: string })[]): [number, number, number] {
  let r = 0;
  let g = 0;
  let b = 0;
  let count = 0;
  for (const img of images) {
    const n = img.width * img.height;
    const step = Math.max(1, Math.floor(n / 4096));
    for (let i = 0; i < n; i += step) {
      const o = i * 4;
      r += img.rgba[o];
      g += img.rgba[o + 1];
      b += img.rgba[o + 2];
      count += 1;
    }
  }
  if (count === 0) return [128, 128, 128];
  return [r / count, g / count, b / count];
}

/** Вес смешивания со средним цветом референсов (константа модуля). */
const STYLE_BLEND_WEIGHT = 0.1;

/**
 * MockProvider: детерминированная «стилизация» без модели — seeded
 * низкочастотная модуляция яркости и тона (fBm). Нужен для тестов и
 * offline-прогонов; результат предсказуем по seed.
 */
export class MockProvider implements AIProvider {
  capabilities(): ProviderCapabilities {
    return {
      imageToImage: true,
      controlImages: true,
      styleReference: true,
      seedSupport: true,
      negativePrompt: true,
      minSize: 16,
      maxSize: 8192,
    };
  }

  validate(request: AIRequest): void {
    const caps = this.capabilities();
    ensureStyleRefsSupported(request, caps);
    if (!request.prompt.trim()) throw new AiError("Промпт пуст");
    const side = Math.max(request.width, request.height);
    if (side < caps.minSize || side > caps.maxSize) {
      throw new AiError(`Размер ${request.width}×${request.height} вне диапазона ${caps.minSize}..${caps.maxSize}`);
    }
    if (request.image.rgba.length !== request.width * request.height * 4) {
      throw new AiError("Буфер исходного изображения не совпадает с размерами");
    }
  }

  generate(request: AIRequest): Promise<AIResult> {
    this.validate(request);
    const { width, height } = request;
    const n = width * height;
    const out = new Uint8ClampedArray(n * 4);
    const s1 = hashSeed(`${request.seed}:mock:luma`);
    const s2 = hashSeed(`${request.seed}:mock:hue`);
    const fx = 4 / Math.max(1, width);
    const fy = 4 / Math.max(1, height);
    // Стилевые референсы (ит.26): детерминированный сдвиг тона к
    // среднему цвету референсов; одинаковые изображения + seed →
    // побайтово тот же результат, другие изображения → другой.
    const styleRefs = request.styleReferenceImages ?? [];
    const appliedStyleRefs = styleRefs.map((img) => ({ packId: img.packId, name: img.name }));
    const tint = styleRefs.length > 0 ? averageStyleColor(styleRefs) : null;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const i = y * width + x;
        const o = i * 4;
        // Низкочастотная модуляция: яркость ±12 %, тёплый/холодный тон ±6 %.
        const luma = 1 + fbm2(x * fx * width, y * fy * height, s1, 3) * 0.12;
        const warm = fbm2(x * fx * width, y * fy * height, s2, 3) * 0.06;
        let ch0 = Math.min(255, Math.max(0, Math.round(request.image.rgba[o] * (luma + warm))));
        let ch1 = Math.min(255, Math.max(0, Math.round(request.image.rgba[o + 1] * luma)));
        let ch2 = Math.min(255, Math.max(0, Math.round(request.image.rgba[o + 2] * (luma - warm))));
        if (tint !== null) {
          ch0 = Math.round(ch0 * (1 - STYLE_BLEND_WEIGHT) + tint[0] * STYLE_BLEND_WEIGHT);
          ch1 = Math.round(ch1 * (1 - STYLE_BLEND_WEIGHT) + tint[1] * STYLE_BLEND_WEIGHT);
          ch2 = Math.round(ch2 * (1 - STYLE_BLEND_WEIGHT) + tint[2] * STYLE_BLEND_WEIGHT);
        }
        out[o] = ch0;
        out[o + 1] = ch1;
        out[o + 2] = ch2;
        out[o + 3] = 255;
      }
    }
    return Promise.resolve({
      rgba: out,
      width,
      height,
      metadata: { provider: "mock", model: null, algoVersion: AI_ALGO_VERSION, appliedStyleRefs },
      warnings: ["mock-провайдер: текстура сгенерирована детерминированно, без модели"],
    });
  }
}

/* ---------- LocalHTTPProvider (локальный сервер img2img) ---------- */

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export interface LocalHTTPOptions {
  /** Строго http(s)://127.0.0.1|localhost[:port] — иначе AiError. */
  host: string;
  fetchFn: FetchFn;
  /** RGBA → PNG dataUrl (canvas UI-слоя). */
  encodePng: (rgba: Uint8ClampedArray, width: number, height: number) => string;
  /** PNG dataUrl → RGBA (canvas UI-слоя). */
  decodePng: (dataUrl: string) => Promise<AiImage>;
  /** Сервер поддерживает управляющие изображения (ControlNet). */
  controlImages?: boolean;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 600_000;

function ensureLocalHost(host: string): string {
  const normalized = host.trim().replace(/\/+$/, "");
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(normalized)) {
    throw new AiError("Разрешён только локальный адрес провайдера: 127.0.0.1 или localhost");
  }
  return normalized;
}

const stripDataUrl = (dataUrl: string): string => {
  const comma = dataUrl.indexOf(",");
  return comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
};

/**
 * LocalHTTPProvider: img2img-совместимый API (A1111/Forge,
 * /sdapi/v1/img2img). Сетевых вызовов без инъецированного fetch нет;
 * управляющие изображения передаются только при поддержке сервером
 * (иначе — честное предупреждение, ТЗ §14).
 */
export class LocalHTTPProvider implements AIProvider {
  private readonly opts: LocalHTTPOptions;

  constructor(opts: LocalHTTPOptions) {
    this.opts = opts;
    ensureLocalHost(opts.host);
  }

  capabilities(): ProviderCapabilities {
    return {
      imageToImage: true,
      controlImages: this.opts.controlImages === true,
      styleReference: false,
      seedSupport: true,
      negativePrompt: true,
      minSize: 256,
      maxSize: 2048,
    };
  }

  validate(request: AIRequest): void {
    const caps = this.capabilities();
    ensureStyleRefsSupported(request, caps);
    if (!request.prompt.trim()) throw new AiError("Промпт пуст");
    const side = Math.max(request.width, request.height);
    if (side < caps.minSize || side > caps.maxSize) {
      throw new AiError(`Размер ${request.width}×${request.height} вне диапазона ${caps.minSize}..${caps.maxSize}`);
    }
    if (request.image.rgba.length !== request.width * request.height * 4) {
      throw new AiError("Буфер исходного изображения не совпадает с размерами");
    }
  }

  async generate(request: AIRequest): Promise<AIResult> {
    this.validate(request);
    const caps = this.capabilities();
    const warnings: string[] = [];
    const host = ensureLocalHost(this.opts.host);
    const body: Record<string, unknown> = {
      init_images: [stripDataUrl(this.opts.encodePng(request.image.rgba, request.width, request.height))],
      prompt: request.prompt,
      denoising_strength: clamp01(request.strength),
      seed: hashSeed(request.seed) % 2147483647,
      width: request.width,
      height: request.height,
      steps: 20,
    };
    if (request.negativePrompt) body.negative_prompt = request.negativePrompt;
    if (request.controlImages && request.controlImages.length > 0) {
      if (!caps.controlImages) {
        warnings.push("управляющие изображения не переданы: сервер их не поддерживает (ТЗ §14)");
      } else {
        body.alwayson_scripts = {
          controlnet: {
            args: request.controlImages.map((c) => ({
              input_image: stripDataUrl(this.opts.encodePng(c.rgba, c.width, c.height)),
              module: "none",
              model: "control_v11p_sd15_lineart",
              weight: 1,
            })),
          },
        };
      }
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    let response: Response;
    try {
      response = await this.opts.fetchFn(`${host}/sdapi/v1/img2img`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (error) {
      const reason = error instanceof Error && error.name === "AbortError" ? "таймаут" : "соединение недоступно";
      throw new AiError(`Локальный провайдер: ${reason}`);
    } finally {
      clearTimeout(timer);
    }
    if (!response.ok) throw new AiError(`Локальный провайдер: HTTP ${response.status}`);
    const parsed = (await response.json()) as { images?: string[]; info?: string };
    const first = parsed.images?.[0];
    if (!first) throw new AiError("Локальный провайдер: пустой ответ без изображения");
    const decoded = await this.opts.decodePng(`data:image/png;base64,${first}`);
    if (decoded.width !== request.width || decoded.height !== request.height) {
      throw new AiError(
        `Локальный провайдер: размер результата ${decoded.width}×${decoded.height} не совпадает с запрошенным ${request.width}×${request.height}`,
      );
    }
    let model: string | null = null;
    try {
      const info = JSON.parse(parsed.info ?? "{}") as { sd_model_name?: string };
      model = typeof info.sd_model_name === "string" ? info.sd_model_name : null;
    } catch {
      model = null;
    }
    return {
      rgba: decoded.rgba,
      width: decoded.width,
      height: decoded.height,
      metadata: { provider: "local", model, algoVersion: AI_ALGO_VERSION },
      warnings,
    };
  }
}

/* ---------- Композитинг (ТЗ §15) ---------- */

export interface CompositeStats {
  applied: boolean;
  strength: number;
  /** Пиксели, сохранённые из базы (вода + береговая линия). */
  maskedPixels: number;
  /** Пиксели с применённой AI-текстурой (суша). */
  blendedPixels: number;
}

/** Маска «вода + береговая линия»: побайтово сохраняется из базы. */
export function protectedMask(waterMask: Uint8Array, width: number, height: number): Uint8Array {
  const n = width * height;
  const out = new Uint8Array(n);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      if (waterMask[i] === 1) {
        out[i] = 1;
        continue;
      }
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          if (waterMask[ny * width + nx] === 1) out[i] = 1;
        }
      }
    }
  }
  return out;
}

/**
 * Композитинг AI-текстуры с базовой картой (ТЗ §15):
 * - размеры обязаны совпадать (иначе AiError — ресемпл не выполняем);
 * - вода и береговая линия побайтово из базы;
 * - суша: base×(1−strength) + ai×strength, strength ∈ 0..1.
 * Детерминированные слои (горизонтали, подписи, реки, рамка) повторно
 * наносятся вызывающим кодом через renderer.drawDeterministicOverlays.
 */
export function compositeAiTexture(
  base: Uint8ClampedArray,
  ai: Uint8ClampedArray,
  waterMask: Uint8Array,
  width: number,
  height: number,
  strength: number,
): { rgba: Uint8ClampedArray; stats: CompositeStats } {
  const n = width * height;
  if (base.length !== n * 4 || ai.length !== n * 4 || waterMask.length !== n) {
    throw new AiError(
      `Композитинг: размеры не совпадают (base ${base.length}, ai ${ai.length}, маска ${waterMask.length}, ожидается ${n * 4})`,
    );
  }
  const s = clamp01(strength);
  const protected_ = protectedMask(waterMask, width, height);
  const out = new Uint8ClampedArray(n * 4);
  let masked = 0;
  let blended = 0;
  for (let i = 0; i < n; i += 1) {
    const o = i * 4;
    if (protected_[i] === 1 || s === 0) {
      out[o] = base[o];
      out[o + 1] = base[o + 1];
      out[o + 2] = base[o + 2];
      out[o + 3] = 255;
      masked += 1;
    } else {
      out[o] = Math.round(base[o] * (1 - s) + ai[o] * s);
      out[o + 1] = Math.round(base[o + 1] * (1 - s) + ai[o + 1] * s);
      out[o + 2] = Math.round(base[o + 2] * (1 - s) + ai[o + 2] * s);
      out[o + 3] = 255;
      blended += 1;
    }
  }
  return { rgba: out, stats: { applied: true, strength: s, maskedPixels: masked, blendedPixels: blended } };
}

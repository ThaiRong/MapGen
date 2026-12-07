/**
 * Реализация ImageModelAdapter через локальный сервер с API, совместимым
 * с AUTOMATIC1111 Stable Diffusion webui (эндпоинты /sdapi/v1/options и
 * /sdapi/v1/txt2img). Подходит также для Forge и других локальных
 * серверов, повторяющих этот API. См. docs/LOCAL_IMAGE_MODEL.md.
 *
 * HTTP строго на 127.0.0.1/localhost, fetch инъецируем — тесты подставляют
 * заглушку. Никаких внешних сервисов: сервер и модель живут на машине
 * пользователя и работают без сети.
 */

import {
  ModelError,
  type GeneratedImage,
  type ImageModelAdapter,
  type ImageModelSettings,
} from "./adapter";

const TIMEOUT_MS = 30_000;
/** Генерация дольше: тяжёлая модель на CPU может рисовать минуты. */
const GENERATE_TIMEOUT_MS = 600_000;

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

interface SdOptionsResponse {
  sd_model_checkpoint?: string;
  [key: string]: unknown;
}

interface SdTxt2ImgResponse {
  images?: string[];
  parameters?: unknown;
  info?: string;
}

function ensureLocalHost(host: string): string {
  const normalized = host.trim().replace(/\/+$/, "");
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(normalized)) {
    throw new ModelError(
      "Разрешён только локальный адрес модели: 127.0.0.1 или localhost",
      "not-enabled",
    );
  }
  return normalized;
}

/** Промпт по умолчанию для подложек (нейтральная схема). */
const DEFAULT_SUFFIX =
  "top-down flat schematic map, black line drawing on white background, clean vector-like outlines, no shading, no text, no labels, high contrast";

/** Промпт детерминирован и нейтрален по стилю: стиль, суффикс, текст. */
function buildPrompt(userText: string, suffix: string, style?: string): string {
  return [style?.trim(), suffix, userText].filter((p): p is string => !!p && !!p.trim()).join(", ");
}

function roundSize(size: { width: number; height: number }): { width: number; height: number } {
  return {
    width: Math.max(256, Math.min(1024, Math.round(size.width / 8) * 8)),
    height: Math.max(256, Math.min(1024, Math.round(size.height / 8) * 8)),
  };
}

export class SdWebuiAdapter implements ImageModelAdapter {
  private readonly host: string;
  private readonly fetchFn: FetchFn;

  constructor(settings: ImageModelSettings, fetchFn: FetchFn = fetch.bind(window)) {
    this.host = ensureLocalHost(settings.host);
    this.fetchFn = fetchFn;
  }

  private async request<T>(path: string, init: RequestInit | undefined, timeoutMs: number): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await this.fetchFn(`${this.host}${path}`, {
        ...init,
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new ModelError(
          `Локальный сервер генерации вернул HTTP ${response.status}`,
          "unavailable",
        );
      }
      return (await response.json()) as T;
    } catch (e) {
      if (e instanceof ModelError) throw e;
      if (e instanceof DOMException && e.name === "AbortError") {
        throw new ModelError("Таймаут ответа локальной модели генерации", "timeout");
      }
      throw new ModelError(
        "Локальный сервер генерации изображений недоступен. Проверьте, что он запущен на 127.0.0.1 (см. docs/LOCAL_IMAGE_MODEL.md).",
        "unavailable",
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async check(): Promise<{ ok: boolean; info: string }> {
    try {
      const data = await this.request<SdOptionsResponse>("/sdapi/v1/options", undefined, TIMEOUT_MS);
      const model = typeof data.sd_model_checkpoint === "string" ? data.sd_model_checkpoint : "";
      return {
        ok: true,
        info: model ? `Сервер отвечает. Модель: ${model}` : "Сервер отвечает, модель загружена",
      };
    } catch (e) {
      return { ok: false, info: e instanceof Error ? e.message : "Сервер недоступен" };
    }
  }

  async generate(
    prompt: string,
    size: { width: number; height: number },
    opts?: import("./adapter").GenerateOptions,
  ): Promise<GeneratedImage> {
    if (!prompt.trim()) {
      throw new ModelError("Пустое описание для генерации", "invalid-response");
    }
    const { width, height } = roundSize(size);
    const data = await this.request<SdTxt2ImgResponse>(
      "/sdapi/v1/txt2img",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: buildPrompt(prompt, opts?.suffix?.trim() ? opts.suffix.trim() : DEFAULT_SUFFIX, opts?.style),
          negative_prompt: "text, letters, watermark, photorealistic, gradient",
          width,
          height,
          steps: 25,
          sampler_name: "Euler a",
          seed: typeof opts?.seed === "number" ? Math.round(opts.seed) : -1,
          save_images: false,
          do_not_save_images: true,
        }),
      },
      GENERATE_TIMEOUT_MS,
    );
    const b64 = data.images?.[0];
    if (typeof b64 !== "string" || !b64) {
      throw new ModelError("Сервер вернул пустой результат генерации", "invalid-response");
    }
    return { dataUrl: `data:image/png;base64,${b64}`, width, height };
  }

  async generateImg2Img(
    initImageBase64: string,
    prompt: string,
    size: { width: number; height: number },
    opts?: import("./adapter").GenerateOptions & { controlNet?: import("./adapter").ControlNetOptions },
  ): Promise<GeneratedImage> {
    if (!initImageBase64.trim()) {
      throw new ModelError("Пустой каркас для img2img", "invalid-response");
    }
    if (!prompt.trim()) {
      throw new ModelError("Пустое описание для генерации", "invalid-response");
    }
    const { width, height } = roundSize(size);
    const controlNet = opts?.controlNet;
    if (controlNet && !controlNet.model.trim()) {
      throw new ModelError(
        "ControlNet включён, но имя модели не задано — укажите его в настройках или отключите режим",
        "not-enabled",
      );
    }
    const payload: Record<string, unknown> = {
      init_images: [initImageBase64],
      prompt: buildPrompt(prompt, opts?.suffix?.trim() ? opts.suffix.trim() : DEFAULT_SUFFIX, opts?.style),
      negative_prompt: "text, letters, watermark",
      width,
      height,
      steps: 25,
      sampler_name: "Euler a",
      denoising_strength: 0.65,
      seed: typeof opts?.seed === "number" ? Math.round(opts.seed) : -1,
      save_images: false,
      do_not_save_images: true,
    };
    if (controlNet) {
      payload.alwayson_scripts = {
        ControlNet: {
          args: [
            {
              input_image: initImageBase64,
              module: controlNet.mode === "scribble" ? "scribble" : "lineart",
              model: controlNet.model.trim(),
              weight: Math.max(0, Math.min(2, controlNet.weight)),
            },
          ],
        },
      };
    }
    const data = await this.request<SdTxt2ImgResponse>(
      "/sdapi/v1/img2img",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      GENERATE_TIMEOUT_MS,
    );
    const b64 = data.images?.[0];
    if (typeof b64 !== "string" || !b64) {
      throw new ModelError("Сервер вернул пустой результат img2img", "invalid-response");
    }
    return { dataUrl: `data:image/png;base64,${b64}`, width, height };
  }
}

/** Фабрика адаптера из настроек (глобальный fetch, только локальный хост). */
export function createImageAdapter(settings: ImageModelSettings): ImageModelAdapter {
  return new SdWebuiAdapter(settings);
}

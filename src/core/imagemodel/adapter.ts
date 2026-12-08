/**
 * Адаптер локальной модели генерации изображений (вне пайплайна итераций,
 * добавлен по запросу пользователя).
 *
 * Изолирован от ядра и генераторов, как и текстовый адаптер итерации 6.
 * Модель не рисует карту и не создаёт сущности — она генерирует растровую
 * картинку, которую мастер может подложить под карту как подложку
 * (итерация 11) и обвести. Никакой семантики в проект не попадает.
 *
 * Единственное допустимое сетевое взаимодействие — локальный HTTP-сервер
 * генерации изображений (совместимый с AUTOMATIC1111 /sdapi) строго на
 * 127.0.0.1/localhost и только при явном включении пользователем.
 * По умолчанию выключено.
 */

import { ModelError } from "../model/adapter";

export { ModelError };

export interface ImageModelSettings {
  /** Выключено по умолчанию. */
  enabled: boolean;
  /** Адрес локального сервера. Только 127.0.0.1 / localhost. */
  host: string;
  /** Имя модели ControlNet на сервере (пусто — ControlNet недоступен). */
  controlNetModel?: string;
}

/** Сгенерированная картинка: data URL + размеры. */
export interface GeneratedImage {
  dataUrl: string;
  width: number;
  height: number;
}

/** Опции генерации (итерация 17.3): стиль и воспроизводимое зерно. */
export interface GenerateOptions {
  /** Технический суффикс промпта (переопределяет дефолт). */
  suffix?: string;
  /** Свободный текст стиля (например, имя LoRA с триггер-словом). */
  style?: string;
  /** Зерно: -1/undefined — случайное (серверное), иначе воспроизводимо. */
  seed?: number;
}

/** ControlNet (итерация 17.2): каркас «одевается» нейросетью. */
export interface ControlNetOptions {
  mode: "lineart" | "scribble";
  weight: number;
  /** Имя модели ControlNet на сервере (обязательно для режима). */
  model: string;
}

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

/** Контракт адаптера. Ядро и интерфейс видят лишь этот интерфейс. */
export interface ImageModelAdapter {
  /** Доступен ли локальный сервер и загружена ли в нём модель. */
  check(): Promise<{ ok: boolean; info: string }>;
  /** Генерация картинки по свободному описанию (txt2img). */
  generate(prompt: string, size: { width: number; height: number }, opts?: GenerateOptions): Promise<GeneratedImage>;
  /**
   * img2img по каркасу пользователя с опциональным ControlNet.
   * При ошибке сервера — ModelError (вызывающий решает про фолбэк).
   */
  generateImg2Img(
    initImageBase64: string,
    prompt: string,
    size: { width: number; height: number },
    opts?: GenerateOptions & { controlNet?: ControlNetOptions },
  ): Promise<GeneratedImage>;
}

export const DEFAULT_IMAGE_MODEL_SETTINGS: ImageModelSettings = {
  enabled: false,
  host: "http://127.0.0.1:7860",
};

/**
 * Безопасный дефолт хранилища: в браузере — localStorage, в Node
 * (смоук-тесты ядра) — заглушка. Дефолтный параметр вычисляется до
 * входа в функцию, поэтому прямое `= localStorage` роняет тесты
 * ReferenceError'ом — такой дефект был в итерации 17.
 */
function defaultReadStorage(): Pick<Storage, "getItem"> {
  return typeof localStorage === "undefined" ? { getItem: () => null } : localStorage;
}

function defaultWriteStorage(): Pick<Storage, "setItem"> {
  return typeof localStorage === "undefined" ? { setItem: () => undefined } : localStorage;
}

export function loadImageModelSettings(storage: Pick<Storage, "getItem"> = defaultReadStorage()): ImageModelSettings {
  try {
    const raw = storage.getItem("mapgen-image-model-settings");
    if (!raw) return { ...DEFAULT_IMAGE_MODEL_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<ImageModelSettings>;
    return {
      enabled: parsed.enabled === true,
      host: typeof parsed.host === "string" && parsed.host ? parsed.host : DEFAULT_IMAGE_MODEL_SETTINGS.host,
      controlNetModel: typeof parsed.controlNetModel === "string" ? parsed.controlNetModel : "",
    };
  } catch {
    return { ...DEFAULT_IMAGE_MODEL_SETTINGS };
  }
}

export function saveImageModelSettings(
  settings: ImageModelSettings,
  storage: Pick<Storage, "setItem"> = defaultWriteStorage(),
): void {
  try {
    storage.setItem("mapgen-image-model-settings", JSON.stringify(settings));
  } catch {
    // Хранилище недоступно — не критично.
  }
}

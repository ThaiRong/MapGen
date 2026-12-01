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
}

/** Сгенерированная картинка: data URL + размеры. */
export interface GeneratedImage {
  dataUrl: string;
  width: number;
  height: number;
}

/** Контракт адаптера. Ядро и интерфейс видят лишь этот интерфейс. */
export interface ImageModelAdapter {
  /** Доступен ли локальный сервер и загружена ли в нём модель. */
  check(): Promise<{ ok: boolean; info: string }>;
  /**
   * Генерация картинки по свободному описанию. suffix — редактируемый
   * технический суффикс промпта (нейтральный, без сеттинговых слов).
   */
  generate(
    prompt: string,
    size: { width: number; height: number },
    suffix?: string,
  ): Promise<GeneratedImage>;
}

export const DEFAULT_IMAGE_MODEL_SETTINGS: ImageModelSettings = {
  enabled: false,
  host: "http://127.0.0.1:7860",
};

export function loadImageModelSettings(storage: Pick<Storage, "getItem"> = localStorage): ImageModelSettings {
  try {
    const raw = storage.getItem("mapgen-image-model-settings");
    if (!raw) return { ...DEFAULT_IMAGE_MODEL_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<ImageModelSettings>;
    return {
      enabled: parsed.enabled === true,
      host: typeof parsed.host === "string" && parsed.host ? parsed.host : DEFAULT_IMAGE_MODEL_SETTINGS.host,
    };
  } catch {
    return { ...DEFAULT_IMAGE_MODEL_SETTINGS };
  }
}

export function saveImageModelSettings(
  settings: ImageModelSettings,
  storage: Pick<Storage, "setItem"> = localStorage,
): void {
  try {
    storage.setItem("mapgen-image-model-settings", JSON.stringify(settings));
  } catch {
    // Хранилище недоступно — не критично.
  }
}

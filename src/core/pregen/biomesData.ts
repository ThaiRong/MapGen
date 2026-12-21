/**
 * Прегенерация (итерация 18): предустановленные биомы.
 *
 * Это ДАННЫЕ, не код: плоский список числовых параметров. Движок
 * прегенерации не знает имён биомов и не ветвится по ним — читает
 * только числа из params. Пользователь может менять веса, создавать
 * кастомные биомы (копия записи с новым id) или отключить все —
 * «нейтральный режим» (спека без биомов).
 */

import type { BiomeEntry } from "./types";

/** Предустановленные биомы; кастомные добавляет пользователь в форме. */
export function defaultBiomes(): BiomeEntry[] {
  return [
    {
      id: "temperate-forest",
      name: "Умеренный лес",
      weight: 0.5,
      params: { forestShare: 0.7, dryShare: 0.05, reliefStrength: 0.4, moisture: 0.7 },
    },
    {
      id: "plains",
      name: "Равнины",
      weight: 0.3,
      params: { forestShare: 0.15, dryShare: 0.2, reliefStrength: 0.15, moisture: 0.5 },
    },
    {
      id: "highlands",
      name: "Нагорье",
      weight: 0.2,
      params: { forestShare: 0.25, dryShare: 0.15, reliefStrength: 0.85, moisture: 0.4 },
    },
    {
      id: "arid",
      name: "Сухие земли",
      weight: 0.15,
      params: { forestShare: 0.05, dryShare: 0.8, reliefStrength: 0.3, moisture: 0.15 },
    },
    {
      id: "wetlands",
      name: "Влажные низины",
      weight: 0.1,
      params: { forestShare: 0.4, dryShare: 0.0, reliefStrength: 0.1, moisture: 0.95 },
    },
  ];
}

/** Новый кастомный биом — копия нейтральных параметров с новым id. */
export function createCustomBiome(id: string, name: string): BiomeEntry {
  return {
    id,
    name,
    weight: 0.25,
    params: { forestShare: 0.3, dryShare: 0.2, reliefStrength: 0.4, moisture: 0.5 },
  };
}

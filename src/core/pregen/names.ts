/**
 * Прегенерация (итерация 28): детерминированный генератор названий
 * поселений из встроенных морфем-таблиц.
 *
 * СОЗНАТЕЛЬНОЕ УПРОЩЕНИЕ: словарь — единственный встроенный
 * (славянская фонотека: приставки/основы/суффиксы), настройка
 * словаря и языка пользователем НЕ реализована. Морфемы — данные,
 * а не код (по образцу biomesData.ts); совпадения с реальными
 * топонимами возможны и допустимы — это вымышленные названия.
 *
 * Детерминизм: названия зависят только от seed версии и порядка
 * размещения точек (createRng(`${seed}:names`)); повторы
 * отбраковываются тем же потоком — уникальность внутри карты
 * гарантирована и детерминирована. Никаких Math.random/Date.now.
 *
 * namesEnabled = false: модуль не вызывается, поведение итераций
 * 25–27 (name: null) сохраняется побайтово.
 */

import { createRng } from "../generation/rng";
import type { SettlementPoint } from "./settlements";

export const NAMES_ALGO_VERSION = "28.1";

/* ---------- Морфемы (данные, не код) ---------- */

/** Приставки-основы (оканчиваются на «о», стыкуются с основами). */
const PREFIXES: readonly string[] = [
  "Бело",
  "Вели",
  "Ново",
  "Черно",
  "Красно",
  "Тихо",
  "Сухо",
  "Речно",
  "Добро",
  "Светло",
  "Тёмно",
  "Высоко",
  "Глубоко",
  "Камено",
  "Лесо",
  "Злато",
];

/** Основы (стыкуются с приставкой и/или суффиксом). */
const STEMS: readonly string[] = [
  "Гор",
  "Бор",
  "Лес",
  "Пол",
  "Вод",
  "Камн",
  "Озер",
  "Реч",
  "Дол",
  "Луг",
  "Ключ",
  "Сад",
  "Холм",
  "Берег",
  "Звен",
  "Дубрав",
];

/** Городские суффиксы (после приставка+основа). */
const CITY_SUFFIXES: readonly string[] = ["град", "ск", "нск"];

/** Сельские суффиксы (после основы). */
const VILLAGE_SUFFIXES: readonly string[] = ["ино", "ово", "ево", "ное", "ье"];

/**
 * Одно название от потока случайности. Шаблоны:
 * 1. ПРИСТАВКА + ОСНОВА + городской суффикс («Новогорск»);
 * 2. ОСНОВА + сельский суффикс («Борино»);
 * 3. ПРИСТАВКА-форма + «е» («Тихое»).
 * Первая буква заглавная, остальные строчные.
 */
export function generateName(rng: () => number): string {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rng() * list.length)];
  const template = Math.floor(rng() * 3);
  let name: string;
  if (template === 0) {
    name = pick(PREFIXES) + pick(STEMS).toLowerCase() + pick(CITY_SUFFIXES);
  } else if (template === 1) {
    name = pick(STEMS) + pick(VILLAGE_SUFFIXES);
  } else {
    const prefix = pick(PREFIXES);
    name = prefix.endsWith("о") ? `${prefix.slice(0, -1)}е` : `${prefix}е`;
  }
  return name.charAt(0).toUpperCase() + name.slice(1).toLowerCase();
}

/**
 * Присваивает уникальные названия точкам поселений. Возвращает
 * НОВЫЙ массив (вход не мутируется); порядок точек сохраняется.
 * Повторы отбраковываются тем же потоком rng — детерминированно.
 */
export function nameSettlements(points: SettlementPoint[], seed: string): SettlementPoint[] {
  const rng = createRng(`${seed}:names`);
  const used = new Set<string>();
  return points.map((p) => {
    let name = generateName(rng);
    while (used.has(name)) name = generateName(rng);
    used.add(name);
    return { ...p, name };
  });
}

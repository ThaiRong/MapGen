/**
 * Реестр горячих клавиш (итерация 29, UI/UX P2.6): единый источник
 * для справки (диалог по F1 и меню «Проект») и документации.
 * Чистые функции — покрываются смоук-тестом ядра; DOM не нужен.
 * Обработчик клавиш — App.tsx; реестр описывает фактические
 * сочетания и не должен расходиться с обработчиком.
 */

export interface HotkeyEntry {
  /** Сочетание, как показывается пользователю: «Ctrl+Z», «V», «F1». */
  keys: string;
  /** Что делает. */
  action: string;
  /** Группа для справки. */
  context: "Общее" | "Инструменты" | "Навигация" | "Правка" | "Холст";
}

export const HOTKEYS: HotkeyEntry[] = [
  { keys: "F1", action: "Справка по горячим клавишам", context: "Общее" },
  { keys: "Ctrl+Z", action: "Отменить действие", context: "Общее" },
  { keys: "Ctrl+Shift+Z / Ctrl+Y", action: "Повторить действие", context: "Общее" },
  { keys: "Ctrl+S", action: "Сохранить проект", context: "Общее" },
  { keys: "Ctrl+C", action: "Копировать выбранный примитив", context: "Правка" },
  { keys: "Ctrl+V", action: "Вставить примитив из буфера", context: "Правка" },
  { keys: "Ctrl+D", action: "Дублировать выбранный примитив", context: "Правка" },
  { keys: "+ / −", action: "Размер шрифта выбранной подписи", context: "Правка" },
  { keys: "Ctrl+0", action: "Вписать карту в вид", context: "Навигация" },
  { keys: "Ctrl+1", action: "Масштаб вида 100%", context: "Навигация" },
  { keys: "V", action: "Инструмент «Выбор»", context: "Инструменты" },
  { keys: "T", action: "Инструмент «Точка»", context: "Инструменты" },
  { keys: "L", action: "Инструмент «Линия»", context: "Инструменты" },
  { keys: "A", action: "Инструмент «Область»", context: "Инструменты" },
  { keys: "P", action: "Инструмент «Перо»", context: "Инструменты" },
  { keys: "B", action: "Инструмент «Подпись»", context: "Инструменты" },
  { keys: "M", action: "Инструмент «Локация»", context: "Инструменты" },
  { keys: "F", action: "Инструмент «Туман»", context: "Инструменты" },
  { keys: "R", action: "Инструмент «Рулетка»", context: "Инструменты" },
  { keys: "G", action: "Инструмент «Поле боя»", context: "Инструменты" },
  { keys: "Enter", action: "Завершить черновик линии/области", context: "Холст" },
  { keys: "Esc", action: "Отменить черновик / очистить рулетку / снять выделение", context: "Холст" },
  { keys: "Delete / Backspace", action: "Удалить выбранное (примитивы, токен, маркер)", context: "Холст" },
  { keys: "Alt (с кистью тумана)", action: "Инвертировать режим: раскрыть ↔ скрыть", context: "Холст" },
];

/** Группировка реестра по разделам (порядок — как в реестре). */
export function hotkeysByContext(entries: HotkeyEntry[] = HOTKEYS): [string, HotkeyEntry[]][] {
  const order: string[] = [];
  const groups = new Map<string, HotkeyEntry[]>();
  for (const e of entries) {
    const list = groups.get(e.context);
    if (list) list.push(e);
    else {
      groups.set(e.context, [e]);
      order.push(e.context);
    }
  }
  return order.map((c) => [c, groups.get(c) ?? []]);
}

/**
 * Проверка реестра (смоук-тест): непустые поля и отсутствие
 * дублей сочетаний. Возвращает список проблем (пусто — реестр валиден).
 */
export function validateHotkeys(entries: HotkeyEntry[] = HOTKEYS): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  entries.forEach((e, i) => {
    if (!e.keys.trim()) problems.push(`запись #${i + 1}: пустое сочетание`);
    if (!e.action.trim()) problems.push(`запись #${i + 1}: пустое описание`);
    if (!e.context.trim()) problems.push(`запись #${i + 1}: пустой раздел`);
    const key = `${e.context}::${e.keys.toLowerCase()}`;
    if (seen.has(key)) problems.push(`дубль сочетания «${e.keys}» в разделе «${e.context}»`);
    seen.add(key);
  });
  return problems;
}

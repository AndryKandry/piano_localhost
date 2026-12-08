/**
 * Чистая геометрия режима «Лист» (PIANO-27): мелодия как многострочный
 * нотный лист — системы с переносом тактов, ноты СТОЯТ на своих местах
 * (семантика гитарной тетради, SPEC §4.13, на произвольной мелодии
 * библиотеки). БЕЗ канваса, времени и мутаций входа — проверяется в node
 * (scripts/smoke-sheet-layout.ts), как songstaff.ts и geometry.ts.
 *
 * Разбивка на такты: сетка долей метронома (metronomeTicks — четверти
 * темповой карты, смена BPM перезапускает доли), такт = numerator четвертей —
 * тактовые черты листа стоят там же, где тикает метроном и где черты
 * скользящего стана (staffBarlineXs). Ноты попадают в такт по startTimeSec;
 * x внутри такта пропорционален РЕАЛЬНОМУ времени (восьмые кучнее четвертей
 * автоматически — та же линейность, что у падающих колонок, ADR-004 п.2).
 *
 * Системы: по measuresPerSystem тактов (дефолт 4, как в тетради), перенос
 * только НА ГРАНИЦЕ такта — такт не рвётся между системами. Все координаты —
 * CSS-px: горизонталь считает layoutSheet, вертикальную схему (межлинейное,
 * y первой системы, шаг систем) даёт sheetVerticalScheme — её считает
 * рендер из размера канваса и диапазона мелодии.
 *
 * Текущая нота (sheetNotePhase/sheetNoteState): «прошедшая» — старт раньше
 * songTime (сыгранное — полные чернила), «текущая» — группа на текущем
 * моменте (accent по питчам ожидания плеера), остальное — «будущая» (dim
 * 0.6, прецедент тетради). В wait-mode время замерло НА гейте — текущая
 * группа стоит ровно на songTime; caller передаёт currentTimeSec = старт
 * первой ноты с временем > songTime − ε (клампинг позиции — забота плеера,
 * лист только рисует состояние по параметрам, SPEC §4.3).
 */
import { metronomeTicks } from "../player/scheduler";
import {
  BOTTOM_LINE_POS,
  STAFF_LINE_COUNT,
  THIN_BARLINE_THICKNESS_SPACES,
  TOP_LINE_POS,
} from "../notation/geometry";
import type { Melody, Note, TimeSignature } from "../core/types";

/** Тактов в системе (PIANO-27: как в тетради — 4 такта на строку). */
export const SHEET_MEASURES_PER_SYSTEM = 4;

/** Допуск на равенство времён (float-сетки тактов против времён нот). */
const EPS = 1e-6;

// --- Вертикальная схема окна (2 системы на канвасе) ---

/** Окно листа: сколько систем видно на канвасе (текущая + следующая). */
export const SHEET_WINDOW_SYSTEMS = 2;
/** Зазор между системами в межлинейных (гитарная тетрадь: SYSTEM_GAP_SPACES). */
const SYSTEM_GAP_SPACES = 2;
/** Над верхней линией: маркер позиции (1.7) + свечение — минимум, как в тетради. */
const ABOVE_SPACES_MIN = 2.5;
/** Под нижней линией минимум: как в гитарной тетради (E3 с добавочными). */
const BELOW_SPACES_MIN = 10;
/** Запас под добавочными самой низкой ноты (хвост штиля вниз, свечение). */
const BELOW_MARGIN_SPACES = 1.5;
/** Запас над самой высокой ноты (свечение подсветки над головкой). */
const ABOVE_MARGIN_SPACES = 2;
/** Границы межлинейного (CSS-px): тетрадь 9–18, лист ужмётся до 6 —
 *  диапазон произвольной мелодии шире, чем у уровней тетради. */
export const SHEET_STAFF_SPACE_MIN = 6;
export const SHEET_STAFF_SPACE_MAX = 18;

/** Вертикальная схема окна листа (CSS-px). */
export interface SheetVerticalScheme {
  /** Межлинейное расстояние стана. */
  staffSpace: number;
  /** y верхней линии ПЕРВОЙ системы (лист прижат к верху окна с запасом). */
  firstTopY: number;
  /** Шаг между системами (высота системы + зазор). */
  systemStep: number;
}

/**
 * Вертикальная схема окна из 2 систем под высоту канваса. Диапазон нот
 * мелодии (в позициях стана: pitchToStaffPos, НЕ пиксели) задаёт запас над
 * верхней линией (самая высокая нота + маркер) и под нижней (самая низкая +
 * добавочные линейки) — как в гитарной тетради, но от ПРОИЗВОЛЬНОГО диапазона:
 * чем шире мелодия, тем мельче межлинейное (минимум 6 — системы гарантированно
 * помещаются, ноты мелкие, но видны). Чистая функция.
 */
export function sheetVerticalScheme(heightPx: number, minPos: number, maxPos: number): SheetVerticalScheme {
  const above = Math.max(ABOVE_SPACES_MIN, (maxPos - TOP_LINE_POS) / 2 + ABOVE_MARGIN_SPACES);
  const below = Math.max(
    BELOW_SPACES_MIN,
    STAFF_LINE_COUNT - 1 + (BOTTOM_LINE_POS - minPos) / 2 + BELOW_MARGIN_SPACES,
  );
  const systemSpaces = above + (STAFF_LINE_COUNT - 1) + below;
  const totalSpaces = systemSpaces * SHEET_WINDOW_SYSTEMS + SYSTEM_GAP_SPACES;
  const ss = Math.max(SHEET_STAFF_SPACE_MIN, Math.min(SHEET_STAFF_SPACE_MAX, Math.floor(heightPx / totalSpaces)));
  const systemH = Math.round(ss * systemSpaces);
  const gap = Math.round(ss * SYSTEM_GAP_SPACES);
  const firstTopY = Math.max(0, Math.round((heightPx - (systemH * 2 + gap)) / 2)) + Math.round(ss * above);
  return { staffSpace: ss, firstTopY, systemStep: systemH + gap };
}

// --- Горизонтальная геометрия системы ---

/** Горизонтальные границы системы (CSS-px): одинаковы для всех систем листа. */
export interface SheetHorizontalGeometry {
  /** Поля канваса слева/справа. */
  margin: number;
  /** x начала зоны тактов (после поля и места под ключ). */
  contentLeft: number;
  /** Ширина зоны тактов. */
  usable: number;
}

/** Порог читаемости: уже — геометрии нет (лист не рисуется). */
const MIN_USABLE_SPACES = 4;

/**
 * Горизонтальная схема системы: поля, место под ключ (ss×2.8, как в тетради),
 * зона тактов. null — канвас слишком узок. Чистая функция, общая для
 * layoutSheet и SheetRenderer (ключ и размер рисует рендер на тех же x).
 */
export function sheetHorizontalGeometry(widthPx: number, staffSpace: number): SheetHorizontalGeometry | null {
  if (!(widthPx > 0) || !(staffSpace > 0)) return null;
  const margin = Math.round(staffSpace * 1.2);
  const contentLeft = margin + Math.round(staffSpace * 2.8);
  const usable = widthPx - margin - contentLeft;
  if (usable < staffSpace * MIN_USABLE_SPACES) return null;
  return { margin, contentLeft, usable };
}

// --- Результат раскладки ---

/** Слот ноты листа: где стоит головка и к какой системе относится. */
export interface SheetNoteSlot {
  /**
   * Индекс ноты в мелодии, отсортированной по startTimeSec. У Note нет id
   * (ADR-003 п.3), а индекс в сортировке — стабильная идентичность ноты
   * внутри кадра (задание называет это noteId).
   */
  readonly noteIndex: number;
  readonly pitch: number;
  readonly startTimeSec: number;
  /** x центра головки, CSS-px. */
  readonly x: number;
  /** Верхняя линия стана системы ноты, CSS-px. */
  readonly topY: number;
}

/** Система листа: строка стана с тактами и её вертикаль. */
export interface SheetSystemLayout {
  /** x тактовых черт — по одной на такт системы (конец каждого такта). */
  readonly barlineXs: readonly number[];
  /** Ноты системы в порядке времени (равные времена — в стабильном порядке). */
  readonly noteSlots: readonly SheetNoteSlot[];
  /** Верхняя линия стана системы, CSS-px. */
  readonly topY: number;
}

/** Раскладка всего листа. */
export interface SheetLayout {
  readonly systems: readonly SheetSystemLayout[];
  readonly systemsCount: number;
}

export interface SheetLayoutOpts {
  /** Ширина канваса, CSS-px. */
  readonly widthPx: number;
  /** Межлинейное расстояние (CSS-px) — от него все отступы. */
  readonly staffSpace: number;
  /** y верхней линии первой системы (дефолт 0). */
  readonly firstTopY?: number;
  /** Шаг между системами (дефолт 0 — все topY равны). */
  readonly systemStep?: number;
  /** Тактов в системе (дефолт SHEET_MEASURES_PER_SYSTEM). */
  readonly measuresPerSystem?: number;
  /** Размер такта; не задан — размер мелодии, у данных без него — 4/4. */
  readonly timeSignature?: TimeSignature;
}

/**
 * Начала тактов в секундах: сетка долей метронома, accent-тики — каждые
 * numerator-е четверти (смена BPM сдвигает сетку — та же арифметика, что у
 * тиков и черт скользящего стана). Пустой список — сетки нет (нулевая
 * длительность/битая карта): caller трактует всю мелодию как один такт.
 */
export function sheetBarStarts(
  tempoMap: Melody["tempoMap"],
  durationSec: number,
  timeSignature?: TimeSignature,
): number[] {
  return metronomeTicks(tempoMap, durationSec, timeSignature)
    .filter((tick) => tick.accent)
    .map((tick) => tick.timeSec);
}

/**
 * Раскладка листа: такты по сетке темповой карты → системы по measuresPerSystem
 * → x каждой ноты пропорционально времени внутри её такта. Чистая функция:
 * вход не мутируется, тот же вход — байтово тот же выход (смоук).
 * Пустая мелодия или слишком узкий канвас → 0 систем (рисовать нечего).
 */
export function layoutSheet(melody: Melody, opts: SheetLayoutOpts): SheetLayout {
  const geo = sheetHorizontalGeometry(opts.widthPx, opts.staffSpace);
  const notes = melody.notes;
  if (geo === null || notes.length === 0) return { systems: [], systemsCount: 0 };

  const mps =
    opts.measuresPerSystem !== undefined && Number.isInteger(opts.measuresPerSystem) && opts.measuresPerSystem > 0
      ? opts.measuresPerSystem
      : SHEET_MEASURES_PER_SYSTEM;
  const sig = opts.timeSignature ?? melody.timeSignature;

  // Ноты — в порядке времени (стабильная сортировка держит порядок аккорда).
  const sorted = [...notes].sort((a, b) => a.startTimeSec - b.startTimeSec);
  const barStarts = sheetBarStarts(melody.tempoMap, melody.durationSec, sig);
  // Сетки нет (битая карта при ненулевых нотах) — вся мелодия одним тактом.
  const bars: number[] = barStarts.length > 0 ? barStarts : [0];

  const firstTopY = opts.firstTopY ?? 0;
  const step = opts.systemStep ?? 0;
  const systemsCount = Math.ceil(bars.length / mps);
  const systems: SheetSystemLayout[] = [];

  let noteIdx = 0; // курсор по sorted — ноты уже по времени, такты тоже
  for (let sysIdx = 0; sysIdx < systemsCount; sysIdx += 1) {
    const firstBar = sysIdx * mps;
    const barsInSystem = Math.min(mps, bars.length - firstBar);
    const measureW = geo.usable / barsInSystem; // каждый такт своей системы — на всю ширину
    const topY = firstTopY + sysIdx * step;
    const barlineXs: number[] = [];
    const noteSlots: SheetNoteSlot[] = [];

    for (let local = 0; local < barsInSystem; local += 1) {
      const barIdx = firstBar + local;
      const barStart = bars[barIdx] ?? 0;
      const nextBar = barIdx + 1 < bars.length ? (bars[barIdx + 1] as number) : melody.durationSec;
      const barDur = Math.max(nextBar - barStart, EPS);
      const x0 = geo.contentLeft + local * measureW;
      // Размер — в начале каждой системы (как в тетради): такту он отводит место.
      const timeSigW = local === 0 ? opts.staffSpace * 2.2 : 0;
      const barlineX = x0 + measureW - (THIN_BARLINE_THICKNESS_SPACES * opts.staffSpace) / 2;
      const areaStart = x0 + opts.staffSpace * 0.4 + timeSigW + opts.staffSpace * 0.3;
      const areaWidth = Math.max(0, barlineX - opts.staffSpace * 0.2 - areaStart - opts.staffSpace * 0.3);
      barlineXs.push(barlineX);

      // Ноты такта: курсор идёт по времени, такты тоже — двойной цикл не нужен.
      // Такт забирает ноты с временем < начала следующего (граница такта
      // принадлежит НОВОМУ такту); последний такт забирает весь остаток —
      // ноты у конца мелодии не теряются даже на float-крае durationSec.
      // Ноты ДО первой черты (карта темпов начинается позже 0) — в первый
      // такт: timeInBar клампится, x у левого края такта.
      const isLastBar = barIdx + 1 >= bars.length;
      while (noteIdx < sorted.length) {
        const note = sorted[noteIdx];
        if (note === undefined) break;
        if (!isLastBar && note.startTimeSec >= barStart + barDur - EPS) break;
        const timeInBar = Math.max(0, note.startTimeSec - barStart);
        const ratio = Math.min(1, timeInBar / barDur);
        noteSlots.push({
          noteIndex: noteIdx,
          pitch: note.pitch,
          startTimeSec: note.startTimeSec,
          x: areaStart + ratio * areaWidth,
          topY,
        });
        noteIdx += 1;
      }
    }
    systems.push({ barlineXs, noteSlots, topY });
  }

  return { systems, systemsCount };
}

// --- Состояние ноты ( accent / чернила / dim ) ---

/** Фаза ноты листа относительно позиции песни. */
export type SheetNotePhase = "past" | "current" | "future";

/**
 * Фаза ноты: «past» — старт раньше songTime (сыграно); «current» — нота на
 * текущем моменте (currentTimeSec — старт первой ноты с временем
 * > songTime − ε: в wait-mode время замерло на гейте, группа стоит ровно на
 * нём); остальное — «future». Чистая функция — смоук проверяет без канваса.
 */
export function sheetNotePhase(startTimeSec: number, songTime: number, currentTimeSec: number | null): SheetNotePhase {
  if (startTimeSec < songTime - EPS) return "past";
  if (currentTimeSec !== null && Math.abs(startTimeSec - currentTimeSec) <= EPS) return "current";
  return "future";
}

/** Вид ноты на листе: accent+свечение или приглушение (несовместимы — GlyphDrawOptions). */
export interface SheetNoteState {
  readonly highlight: boolean;
  readonly dim: boolean;
}

/**
 * Вид ноты: сыгранные — полные чернила; текущая — accent, если её питч ждётся
 * (currentPitches — питчи ожидаемой группы плеера; аккорд подсвечивается
 * целиком, автопартия на том же моменте — без питча ожидания → dim);
 * будущие и непопадающие в ожидание — dim 0.6. globalDim — весь лист приглушён
 * (плеер не бежит): accent и маркер выключены. Чистая функция.
 */
export function sheetNoteState(
  startTimeSec: number,
  pitch: number,
  songTime: number,
  currentTimeSec: number | null,
  currentPitches: ReadonlySet<number> | undefined,
  globalDim: boolean,
): SheetNoteState {
  if (globalDim) return { highlight: false, dim: true };
  const phase = sheetNotePhase(startTimeSec, songTime, currentTimeSec);
  if (phase === "past") return { highlight: false, dim: false };
  const accent = phase === "current" && (currentPitches?.has(pitch) ?? false);
  return accent ? { highlight: true, dim: false } : { highlight: false, dim: true };
}

/** Первая нота сортировки со стартом > timeSec − ε (ее старт — «текущий момент»). */
export function firstNoteAfter(notes: readonly Note[], timeSec: number): Note | null {
  for (const note of notes) {
    if (note.startTimeSec > timeSec - EPS) return note;
  }
  return null;
}

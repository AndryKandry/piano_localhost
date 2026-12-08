/**
 * SheetRenderer — режим «Лист» (PIANO-27): мелодия как многострочный нотный
 * лист. На канвасе — ОКНО из 2 систем: система с текущей нотой (сверху) и
 * следующая. Ноты НЕ двигаются: страница листа скроллится МГНОВЕННЫМ скачком
 * при переходе текущей ноты в следующую систему (SPEC §4: ни одна анимация не
 * изображает музыкальное время) — это пересадка окна, не движение нот. Игрок
 * играет подряд в своём темпе: режим форсирует wait-mode плеера (main, как
 * «Стан (ждать)»), время стоит на гейте, подсветка ждёт нажатия.
 *
 * Вид ноты — состояние по параметрам кадра (sheet-layout.ts, чистые функции):
 * сыгранные — полные чернила; текущая — accent + свечение + маркер-тик над
 * станом (как гитарная тетрадь, SPEC §4.13); будущие — dim 0.6 (прецедент
 * тетради). dim=true в кадре — весь лист приглушён (плеер не бежит: до старта
 * и на паузе), accent и маркер выключены.
 *
 * Слой: main рисует на том же #noteCanvas ЛИБО notefield, ЛИБО songstaff,
 * ЛИБО этот рендер (настройка melodyDisplay) — один рендер на кадр, у каждого
 * свой Retina-буфер (ADR-004 п.4). Рисунок — существующий API «Азбуки»:
 * NotationRenderer внедряется конструктором (renderer.ts без правок,
 * ADR-007). Шрифт Bravura загружает main при первом кадре (ensureBravura);
 * до загрузки лист виден линиями, головки добегут.
 *
 * Раскладка — чистый sheet-layout.ts (кэш по мелодии и геометрии кадра).
 * Вертикаль каждой системы — от диапазона ВСЕЙ мелодии (sheetVerticalScheme):
 * добавочные линейки самых крайних нот гарантированно помещаются. Ключ и
 * размер — в начале каждой системы (drawStaff/drawTimeSignature), тактовые
 * черты — по сетке долей метронома.
 *
 * Упрощения v1 (бэклог): все головки четвертные со штилем (длительность
 * глифом не кодируется, как songstaff), знаков альтерации нет (нота пишется
 * на позиции своей натуральной буквы), пауз нет, аккордовые ряды и текст
 * песни — вне v1 (PIANO-27).
 */
import type { Melody, TimeSignature } from "../core/types";
import type { NotationRenderer } from "../notation/index";
import { pitchToStaffPos } from "../notation/geometry";
import {
  SHEET_MEASURES_PER_SYSTEM,
  layoutSheet,
  sheetHorizontalGeometry,
  sheetNoteState,
  sheetVerticalScheme,
  type SheetLayout,
  type SheetNoteSlot,
} from "./sheet-layout";

/** Допуск равенства времён — тот же, что в sheet-layout (граница такта/гейта). */
const EPS = 1e-6;

export interface SheetFrame {
  readonly melody: Melody;
  /** Позиция песни (Player.songTime() — плеер сам клампит к длительности). */
  readonly songTime: number;
  /**
   * Питчи ожидаемой группы (Player.expectedPitches): accent получают ноты
   * ТЕКУЩЕГО момента с этими питчами (аккорд целиком). pendingPlayablePitches
   * не подходит: это ВСЕ несыгранные питчи вперёд до конца — на листе они
   * подсветили бы половину будущих строк.
   */
  readonly currentPitches?: ReadonlySet<number>;
  /** Весь лист приглушён (плеер не бежит): без accent и маркера. */
  readonly dim?: boolean;
  /**
   * Верхняя система окна. Не задана — окно ведёт текущая нота: её система
   * прижимается к верху канваса (мгновенный скачок страницы при переносе).
   * Явное значение — ручная прокрутка (пиновка окна).
   */
  readonly viewport?: { readonly topSystemIndex?: number };
}

/**
 * Рендер листа на канвасе игрового поля. NotationRenderer «Азбуки» внедряется
 * снаружи; canvas — тот же элемент, что у NotationRenderer (getContext
 * возвращает ЕДИНЫЙ контекст, как у SongStaffRenderer).
 */
export class SheetRenderer {
  private readonly notation: NotationRenderer;
  /** Раскладка листа — кэш по мелодии и геометрии кадра (пересчёт на resize). */
  private cachedLayout: SheetLayout | null = null;
  private cacheKey: string | null = null;

  constructor(canvas: HTMLCanvasElement, notation: NotationRenderer) {
    // 2D-контекст уже проверил и держит NotationRenderer (тот же canvas —
    // getContext возвращает единый объект); свой буфер этому рендеру не нужен.
    if (canvas.getContext("2d") === null) throw new Error("Canvas 2D недоступен");
    this.notation = notation;
  }

  /** CSS-размер (тот же, что у NotationRenderer). */
  get size(): { width: number; height: number } {
    return this.notation.size;
  }

  /** Retina-буфер под CSS × devicePixelRatio (ADR-004 п.4) — каждый кадр. */
  resize(): boolean {
    return this.notation.resize();
  }

  /**
   * Сбросить кэш раскладки — после пересборки партий той же мелодии (диалог
   * сплита): id и число нот не меняются, а ноты новые.
   */
  resetMelodyCache(): void {
    this.cacheKey = null;
    this.cachedLayout = null;
  }

  /** Полный кадр листа: 2 системы окна + ноты в состоянии кадра + маркер. */
  draw(frame: SheetFrame): void {
    this.notation.resize();
    const { width, height } = this.notation.size;
    if (!(width > 0) || !(height > 0)) return;

    // Диапазон мелодии в позициях стана — вертикальный запас систем.
    let minPos = 4; // пустая мелодия — середина стана (рисовать всё равно нечего)
    let maxPos = 4;
    for (const note of frame.melody.notes) {
      const pos = pitchToStaffPos(note.pitch);
      if (pos < minPos) minPos = pos;
      if (pos > maxPos) maxPos = pos;
    }
    const scheme = sheetVerticalScheme(height, minPos, maxPos);
    const geo = sheetHorizontalGeometry(width, scheme.staffSpace);
    const layout = this.layoutFor(frame.melody, width, scheme);
    this.notation.setStaffGeometry(scheme.firstTopY, scheme.staffSpace);
    this.notation.clear();
    if (geo === null || layout.systemsCount === 0) return;

    const systems = layout.systems;
    const count = layout.systemsCount;
    const t = frame.songTime;

    // Текущая нота: первая со стартом позже songTime − ε (в wait-mode время
    // замерло на её гейте). Ни одной — всё сыграно, маркера нет.
    let target: SheetNoteSlot | null = null;
    let targetSystem = count - 1;
    for (let s = 0; s < count; s += 1) {
      const sys = systems[s];
      if (!sys) continue;
      const found = sys.noteSlots.find((slot) => slot.startTimeSec > t - EPS) ?? null;
      if (found) {
        target = found;
        targetSystem = s;
        break;
      }
    }
    const currentTimeSec = target === null ? null : target.startTimeSec;

    // Окно из 2 систем: текущая система прижата к верху; на последней системе
    // окно [предпоследняя, последняя] — на переходе в конец скачка нет.
    const pinned = frame.viewport?.topSystemIndex;
    const first =
      pinned !== undefined
        ? Math.min(Math.max(Math.floor(pinned), 0), count - 1)
        : count <= 2
          ? 0
          : Math.min(targetSystem, count - 2);
    const topSystem = systems[first];
    if (!topSystem) return;
    const offset = topSystem.topY - scheme.firstTopY;

    const margin = geo.margin;
    const ss = scheme.staffSpace;
    for (let k = first; k <= Math.min(first + 1, count - 1); k += 1) {
      const sys = systems[k];
      if (!sys) continue;
      const topY = sys.topY - offset;
      // Стан каждой системы: 5 линий + ключ (drawStaff) на всю ширину канваса.
      this.notation.drawStaff(margin, width - margin * 2, topY);
      this.drawTimeSignature(frame.melody.timeSignature, geo.contentLeft + ss * 0.8, topY);
      for (const barlineX of sys.barlineXs) this.notation.drawBarline(barlineX, topY);
      for (const slot of sys.noteSlots) {
        // v1: четвертная головка со штилем независимо от durationSec.
        const state = sheetNoteState(
          slot.startTimeSec,
          slot.pitch,
          t,
          currentTimeSec,
          frame.currentPitches,
          frame.dim === true,
        );
        this.notation.drawNote(slot.pitch, "quarter", slot.x, {
          topY,
          highlight: state.highlight,
          dim: state.dim,
        });
      }
    }

    // Маркер позиции над станом (accent, как в тетради) — над текущей нотой.
    if (frame.dim !== true && target !== null) {
      this.notation.drawPositionMarker(target.x, target.topY - offset);
    }
  }

  private drawTimeSignature(sig: TimeSignature, x: number, topY: number): void {
    // Цифры размера — глифы 0–9 (drawTimeSignature бросает RangeError вне 0–9).
    if (sig.numerator < 0 || sig.numerator > 9 || sig.denominator < 0 || sig.denominator > 9) return;
    this.notation.drawTimeSignature(sig.numerator, sig.denominator, x, topY);
  }

  /** Раскладка кадра — пересчёт только при смене мелодии или геометрии. */
  private layoutFor(melody: Melody, widthPx: number, scheme: { staffSpace: number; firstTopY: number; systemStep: number }): SheetLayout {
    const key = `${melody.id}|${melody.notes.length}|${widthPx}|${scheme.staffSpace}|${scheme.firstTopY}|${scheme.systemStep}`;
    if (this.cacheKey === key && this.cachedLayout !== null) return this.cachedLayout;
    const layout = layoutSheet(melody, {
      widthPx,
      staffSpace: scheme.staffSpace,
      firstTopY: scheme.firstTopY,
      systemStep: scheme.systemStep,
      measuresPerSystem: SHEET_MEASURES_PER_SYSTEM,
      timeSignature: melody.timeSignature,
    });
    this.cacheKey = key;
    this.cachedLayout = layout;
    return layout;
  }
}

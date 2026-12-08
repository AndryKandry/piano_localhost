/**
 * Smoke-проверка чистой раскладки режима «Лист» (PIANO-27) без браузера:
 * разбивка на такты по сетке долей метронома (tempoMap, смена BPM), попадание
 * нот в правильные такты (граница такта — новому такту), x пропорционален
 * времени внутри такта (восьмые кучнее автоматом), перенос систем по
 * 4 такта, вертикальная схема окна из 2 систем, фаза/вид ноты (чернила,
 * accent, dim). Чистота: вызов дважды — байтово одинаковый вывод, вход не
 * мутируется. Рендер (canvas/шрифт) в node не тестируется — нужен живой
 * браузер. Запуск: npm run smoke:sheet-layout.
 */
import {
  SHEET_MEASURES_PER_SYSTEM,
  SHEET_STAFF_SPACE_MAX,
  SHEET_STAFF_SPACE_MIN,
  firstNoteAfter,
  layoutSheet,
  sheetBarStarts,
  sheetHorizontalGeometry,
  sheetNotePhase,
  sheetNoteState,
  sheetVerticalScheme,
  type SheetLayoutOpts,
} from "../src/render/sheet-layout";
import type { Melody, Note, TempoChange } from "../src/core/types";

let checks = 0;
function assert(condition: boolean, message: string): void {
  checks += 1;
  if (!condition) throw new Error(`ПРОВАЛ: ${message}`);
}
function assertEqual<T>(actual: T, expected: T, message: string): void {
  assert(actual === expected, `${message} (ожидалось ${String(expected)}, получено ${String(actual)})`);
}
function assertApprox(actual: number, expected: number, message: string, eps = 1e-6): void {
  assert(Math.abs(actual - expected) < eps, `${message} (ожидалось ~${expected}, получено ${actual})`);
}

function note(pitch: number, startTimeSec: number, durationSec = 0.5): Note {
  return { pitch, startTimeSec, durationSec, handPart: "right", velocity: 90 };
}

function melody(notes: readonly Note[], overrides: Partial<Melody> = {}): Melody {
  const end = notes.reduce((max, n) => Math.max(max, n.startTimeSec + n.durationSec), 0);
  return {
    id: "smoke:sheet",
    title: "Smoke",
    composer: "Smoke",
    notes: [...notes],
    tempoMap: [{ timeSec: 0, bpm: 120 }],
    timeSignature: { numerator: 4, denominator: 4 },
    durationSec: end,
    ...overrides,
  };
}

const BPM120: TempoChange[] = [{ timeSec: 0, bpm: 120 }];

/** Геометрия по умолчанию: ширина 800, межлинейное 10 (числа проверены вручную). */
function layoutOpts(overrides: Partial<SheetLayoutOpts> = {}): SheetLayoutOpts {
  return {
    widthPx: 800,
    staffSpace: 10,
    firstTopY: 0,
    systemStep: 0,
    measuresPerSystem: SHEET_MEASURES_PER_SYSTEM,
    timeSignature: { numerator: 4, denominator: 4 },
    ...overrides,
  };
}

// Ручной расчёт горизонтальной геометрии (ss=10, width=800): margin 12,
// contentLeft 40, usable 748; такт из 4 = 187 px; у первого такта место под
// размер 22 px → areaStart 69, areaWidth 152.2; у остальных — 234/174.2.
const AREA_START_0 = 69;
const AREA_WIDTH_0 = 152.2;
const AREA_START_1 = 234;
const AREA_WIDTH_1 = 174.2;

// --- 1. Сетка тактов: темповая карта, смена BPM, размер из opts ---

function testBarStarts(): void {
  console.log("Сетка тактов:");
  assertEqual(sheetBarStarts(BPM120, 8).join(","), "0,2,4,6", "4/4 при 120 — такты по 2 с");
  assertEqual(sheetBarStarts([], 8).join(","), "0,2,4,6", "пустая карта — дефолт 120 BPM");
  // Смена BPM: счёт долей непрерывен от начала (как у метронома и черт
  // скользящего стана) — 3-й такт открывается на смене темпа (t=4) и длится
  // 4 доли по 1 с, следующая черта — t=8 за концом мелодии.
  const changing: TempoChange[] = [
    { timeSec: 0, bpm: 120 },
    { timeSec: 4, bpm: 60 },
  ];
  assertEqual(sheetBarStarts(changing, 8).join(","), "0,2,4", "смена BPM: такт пересекает смену темпа по счёту долей");
  // 3/4: такты по 1.5 с; размер можно передать явно (opts.timeSignature).
  assertEqual(sheetBarStarts(BPM120, 8, { numerator: 3, denominator: 4 }).join(","), "0,1.5,3,4.5,6,7.5", "3/4 — такты по 3 четверти");
  assertEqual(sheetBarStarts(BPM120, 0).length, 0, "нулевая длительность — сетки нет");
  console.log("  OK: метрономная сетка, смена BPM, 3/4, вырожденные входы");
}

// --- 2. Ноты в правильных тактах, x пропорционален времени ---

function testNotePlacement(): void {
  console.log("Ноты в тактах и x:");
  // 4 такта 4/4 при 120: ноты на границах и внутри тактов.
  const notes = [
    note(60, 0), // такт 0, ratio 0
    note(62, 1), // такт 0, ratio 0.5
    note(64, 2), // такт 1 (граница такта — НОВОМУ такту), ratio 0
    note(65, 3), // такт 1, ratio 0.5
  ];
  const layout = layoutSheet(melody(notes, { durationSec: 8 }), layoutOpts());
  assertEqual(layout.systemsCount, 1, "4 такта — одна система");
  const sys = layout.systems[0];
  assert(sys !== undefined, "система доступна");
  assertEqual(sys?.barlineXs.length, 4, "по черте на такт");
  assertEqual(sys?.noteSlots.length, 4, "все ноты расставлены");
  assertApprox(sys?.noteSlots[0]?.x ?? -1, AREA_START_0, "нота в начале такта — у левого края зоны");
  assertApprox(sys?.noteSlots[1]?.x ?? -1, AREA_START_0 + 0.5 * AREA_WIDTH_0, "x пропорционален времени внутри такта");
  assertApprox(sys?.noteSlots[2]?.x ?? -1, AREA_START_1, "нота на тактовой черте принадлежит НОВОМУ такту");
  assertApprox(sys?.noteSlots[3]?.x ?? -1, AREA_START_1 + 0.5 * AREA_WIDTH_1, "x второго такта — своя зона");

  // Восьмые кучнее: пара восьмых внутри такта ближе, чем пара четвертей.
  const eighths = [note(60, 0, 0.25), note(62, 0.25, 0.25), note(64, 2, 0.25), note(65, 3, 0.25)];
  const l8 = layoutSheet(melody(eighths, { durationSec: 8 }), layoutOpts());
  const s8 = l8.systems[0];
  const gap8 = (s8?.noteSlots[1]?.x ?? 0) - (s8?.noteSlots[0]?.x ?? 0);
  const gap4 = (s8?.noteSlots[3]?.x ?? 0) - (s8?.noteSlots[2]?.x ?? 0);
  assert(gap8 > 0 && gap8 * 2 < gap4, "восьмые кучнее четвертей ровно вдвое");

  // Нота перед первой чертой (карта темпов начинается позже 0) — в первый такт.
  const early = [note(60, 0.5)];
  const lEarly = layoutSheet(
    melody(early, { tempoMap: [{ timeSec: 1, bpm: 120 }], durationSec: 8 }),
    { ...layoutOpts(), timeSignature: undefined },
  );
  assertEqual(lEarly.systems[0]?.noteSlots.length, 1, "нота до первой черты не потеряна");
  assertApprox(lEarly.systems[0]?.noteSlots[0]?.x ?? -1, AREA_START_0, "нота до первой черты — у левого края");
  console.log("  OK: границы тактов, пропорция времени, восьмые кучнее, крайние ноты");
}

// --- 3. Перенос систем: по 4 такта, последняя система — остаток ---

function testSystemBreaks(): void {
  console.log("Перенос систем:");
  // 5 тактов (10 с 4/4 при 120) → система 1: такты 0–3, система 2: такт 4.
  const notes = [note(60, 0), note(62, 8.5)]; // такт 0 и такт 4
  const layout = layoutSheet(melody(notes, { durationSec: 10 }), {
    ...layoutOpts(),
    firstTopY: 50,
    systemStep: 100,
  });
  assertEqual(layout.systemsCount, 2, "5 тактов → 2 системы (4 + 1)");
  const s0 = layout.systems[0];
  const s1 = layout.systems[1];
  assertEqual(s0?.noteSlots.length, 1, "нота такта 0 — в первой системе");
  assertEqual(s1?.noteSlots.length, 1, "нота такта 4 — во второй системе");
  assertEqual(s1?.barlineXs.length, 1, "во второй системе один такт");
  assertApprox(s0?.topY ?? -1, 50, "topY первой системы = firstTopY");
  assertApprox(s1?.topY ?? -1, 150, "topY второй системы = firstTopY + systemStep");
  assertEqual(s0?.noteSlots[0]?.topY, 50, "у слота ноты — topY её системы");
  assertEqual(s1?.noteSlots[0]?.topY, 150, "у слота ноты второй системы — её topY");
  // Последняя система одна на всю ширину: такт шире, черта у правого края.
  assert((s1?.barlineXs[0] ?? 0) > (s0?.barlineXs[0] ?? 0), "такт последней системы шире");
  // 8 тактов → ровно 2 системы по 4; 9 тактов → 3 системы.
  const singleNote = (): Note[] => [note(60, 0)];
  assertEqual(layoutSheet(melody(singleNote(), { durationSec: 16 }), layoutOpts()).systemsCount, 2, "8 тактов → 2 системы");
  assertEqual(layoutSheet(melody(singleNote(), { durationSec: 18 }), layoutOpts()).systemsCount, 3, "9 тактов → 3 системы");
  // Такт не рвётся между системами: у системы из 4 тактов ровно 4 черты.
  assertEqual(layoutSheet(melody(singleNote(), { durationSec: 16 }), layoutOpts()).systems[1]?.barlineXs.length, 4, "перенос только на границе такта");
  console.log("  OK: 4 такта на систему, остаток в последней, topY по шагу");
}

// --- 4. Монотонность и границы: нота не вылезает за свою тактовую черту ---

function testMonotonic(): void {
  console.log("Монотонность x и границы черт:");
  // Мелодия с eighth-пульсацией на 3 такта + ноты у самых границ.
  const notes: Note[] = [];
  for (let i = 0; i < 24; i += 1) notes.push(note(60 + (i % 5), i * 0.25, 0.25));
  notes.push(note(72, 5.999999, 0.1)); // у float-края тактовой черты (ε относит к новому такту)
  notes.push(note(72, 6, 0.1)); // ровно на черте — новый такт
  const layout = layoutSheet(melody(notes, { durationSec: 8 }), layoutOpts());
  let prevX = -Infinity;
  let slots = 0;
  for (const sys of layout.systems) {
    let localBar = 0;
    for (const slot of sys.noteSlots) {
      assert(slot.x >= prevX, "x монотонен внутри системы (слоты по времени)");
      // слоты отсортированы по времени → такт определяется проходом по чертам
      while (localBar + 1 < sys.barlineXs.length && (sys.barlineXs[localBar] ?? 0) < slot.x) localBar += 1;
      const barline = sys.barlineXs[localBar] ?? 0;
      assert(slot.x <= barline, "нота не вылезает за тактовую черту своего такта");
      prevX = slot.x;
      slots += 1;
    }
    prevX = -Infinity; // новая система — x начинается заново
  }
  assertEqual(slots, notes.length, "все ноты расставлены ровно по одному разу");
  // noteIndex — позиция в сортировке по startTimeSec, строго возрастает.
  let prevIdx = -1;
  for (const sys of layout.systems) {
    for (const slot of sys.noteSlots) {
      assert(slot.noteIndex > prevIdx, "noteIndex возрастает — идентичность в сортировке");
      prevIdx = slot.noteIndex;
    }
  }
  console.log("  OK: монотонный x, границы тактов, каждая нота один раз");
}

// --- 5. Чистота: детерминизм, без мутаций ---

function testPurity(): void {
  console.log("Чистота раскладки:");
  const notes = [note(60, 0), note(62, 1.5), note(64, 2), note(65, 4.5), note(67, 6)];
  const mel = melody(notes, { durationSec: 8 });
  const snapshot = JSON.stringify(mel);
  const opts = layoutOpts({ firstTopY: 30, systemStep: 120 });
  const first = layoutSheet(mel, opts);
  assertEqual(JSON.stringify(layoutSheet(mel, opts)), JSON.stringify(first), "повтор — байтово тот же вывод");
  // Равное содержимое (глубокая копия, другой массив) — тот же вывод.
  const twin = melody(notes.map((n) => ({ ...n })), { durationSec: 8 });
  assertEqual(JSON.stringify(layoutSheet(twin, opts)), JSON.stringify(first), "равный вход — равный вывод");
  // Вход не мутируется (ни порядок нот, ни поля).
  assertEqual(JSON.stringify(mel), snapshot, "мелодия не изменена");
  // Отрисовка после «прокрутки» параметров — снова тот же вывод.
  void layoutSheet(mel, { ...opts, firstTopY: 0, systemStep: 0 });
  void layoutSheet(mel, { ...opts, widthPx: 1200, staffSpace: 14 });
  assertEqual(JSON.stringify(layoutSheet(mel, opts)), JSON.stringify(first), "геометрия не накапливается — вывод только от входа");
  console.log("  OK: без мутаций, побайтовый детерминизм");
}

// --- 6. Вырожденные входы ---

function testDegenerate(): void {
  console.log("Вырожденные входы:");
  assertEqual(layoutSheet(melody([]), layoutOpts([])).systemsCount, 0, "пустая мелодия — 0 систем");
  assertEqual(layoutSheet(melody([note(60, 0)]), { ...layoutOpts([note(60, 0)]), widthPx: 0 }).systemsCount, 0, "нулевая ширина — 0 систем");
  assertEqual(
    layoutSheet(melody([note(60, 0)]), { ...layoutOpts([note(60, 0)]), widthPx: 40 }).systemsCount,
    0,
    "канвас уже зоны тактов — 0 систем",
  );
  // Сетки нет (битая карта), ноты есть — вся мелодия одним тактом.
  const broken = layoutSheet(
    melody([note(60, 0), note(62, 1)], { tempoMap: [], durationSec: 2 }),
    layoutOpts(),
  );
  assertEqual(broken.systemsCount, 1, "битая карта — один такт, ноты не потеряны");
  assertEqual(broken.systems[0]?.barlineXs.length, 1, "битая карта — одна черта (конец)");
  assertEqual(sheetHorizontalGeometry(800, 10)?.usable, 748, "горизонталь: usable = ширина − поля − место под ключ");
  assertEqual(sheetHorizontalGeometry(0, 10), null, "горизонталь: нулевая ширина — null");
  console.log("  OK: пустая мелодия, узкий канвас, битая темповая карта");
}

// --- 7. Вертикальная схема окна из 2 систем ---

function testVerticalScheme(): void {
  console.log("Вертикальная схема:");
  // Обычный диапазон (E3…A5): межлинейное среднее, обе системы помещаются.
  const normal = sheetVerticalScheme(400, -7, 9);
  assert(normal.staffSpace >= SHEET_STAFF_SPACE_MIN && normal.staffSpace <= SHEET_STAFF_SPACE_MAX, "межлинейное в границах");
  assertEqual(normal.staffSpace, 11, "высота 400, диапазон тетради → межлинейное 11");
  const bottomStaff2 = normal.firstTopY + normal.systemStep + 4 * normal.staffSpace;
  assert(400 - bottomStaff2 >= 10 * normal.staffSpace - 1, "под нижним станом второй системы — запас на добавочные");
  // Широкий диапазон (C2…B6): межлинейное ужалось, системы по-прежнему помещаются.
  const wide = sheetVerticalScheme(400, -16, 11);
  assert(wide.staffSpace < normal.staffSpace, "шире диапазон — мельче межлинейное");
  const bottomWide = wide.firstTopY + wide.systemStep + 4 * wide.staffSpace;
  assert(400 - bottomWide >= 13.5 * wide.staffSpace - 1, "широкий диапазон: запас под станом растёт");
  // Крошечный канвас: кламп снизу (мелко, но не ноль).
  assertEqual(sheetVerticalScheme(40, -7, 9).staffSpace, SHEET_STAFF_SPACE_MIN, "крошечная высота — минимум межлинейного");
  // Огромная высота: кламп сверху (стан не растягивается бесконечно).
  assertEqual(sheetVerticalScheme(4000, -7, 9).staffSpace, SHEET_STAFF_SPACE_MAX, "огромная высота — максимум межлинейного");
  console.log("  OK: окно из 2 систем, диапазон мелодии задаёт запасы, клампы межлинейного");
}

// --- 8. Фаза и вид ноты: чернила / accent / dim ---

function testNoteState(): void {
  console.log("Фаза и вид ноты:");
  // songTime 10, текущий момент 10 (гейт wait-mode стоит на ноте).
  assertEqual(sheetNotePhase(10, 10, 10), "current", "нота на текущем моменте — current");
  assertEqual(sheetNotePhase(9.9, 10, 10), "past", "нота раньше позиции — past");
  assertEqual(sheetNotePhase(11, 10, 10), "future", "нота позже позиции — future");
  assertEqual(sheetNotePhase(10.1, 10, 10.1), "current", "текущий момент может быть позже songTime (переход)");
  assertEqual(sheetNotePhase(10, 10, null), "future", "без текущего момента (всё сыграно) — future для края");
  assertEqual(sheetNotePhase(9.9, 10, null), "past", "без текущего момента сыгранное — всё ещё past");
  assertEqual(firstNoteAfter([note(60, 9.9), note(62, 10.2)], 10)?.pitch, 62, "первая нота позже позиции — 10.2");

  const expected = new Set([62, 67]); // ожидаемая группа (аккорд)
  // Текущая нота с ожидаемым питчем — accent.
  assertEqual(JSON.stringify(sheetNoteState(10, 62, 10, 10, expected, false)), JSON.stringify({ highlight: true, dim: false }), "текущая ожидаемая — accent");
  // Аккордная соседка на том же моменте — accent.
  assertEqual(sheetNoteState(10, 67, 10, 10, expected, false).highlight, true, "аккордная соседка — accent");
  // Автопартия на том же моменте (питч не в ожидании) — dim.
  assertEqual(JSON.stringify(sheetNoteState(10, 55, 10, 10, expected, false)), JSON.stringify({ highlight: false, dim: true }), "автопартия на моменте — dim");
  // Тот же питч, но в будущем — dim (питч без момента не подсвечивает).
  assertEqual(sheetNoteState(12, 62, 10, 10, expected, false).highlight, false, "будущая нота с ожидаемым питчем — dim");
  // Сыгранная — полные чернила.
  assertEqual(JSON.stringify(sheetNoteState(9.9, 62, 10, 10, expected, false)), JSON.stringify({ highlight: false, dim: false }), "сыгранная — чернила");
  // Глобальное приглушение (плеер не бежит): всё dim, accent выключен.
  assertEqual(JSON.stringify(sheetNoteState(10, 62, 10, 10, expected, true)), JSON.stringify({ highlight: false, dim: true }), "глобальный dim — без accent");
  console.log("  OK: past/current/future, accent по питчам ожидания, dim и глобальный dim");
}

function main(): void {
  testBarStarts();
  testNotePlacement();
  testSystemBreaks();
  testMonotonic();
  testPurity();
  testDegenerate();
  testVerticalScheme();
  testNoteState();
  console.log(`SMOKE OK: ${checks} проверок пройдено`);
}

try {
  main();
} catch (error) {
  console.error("SMOKE FAIL:", error);
  throw error;
}

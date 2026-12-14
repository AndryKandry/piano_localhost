/**
 * Пресет «Оркестр» (PIANO-26) — слоёный тембр (GLOSSARY: Оркестр): одна нота
 * звучит НЕСКОЛЬКИМИ soundfont-инструментами одновременно — струнная основа,
 * медь, хор и литавры-акцент. Слои — те же SoundFontSource (audio/sfont.ts),
 * каждый со своим SfontSpec (gain/releaseSec); OrchestraSource агрегирует их
 * в один InstrumentSource: ноты и глушение — всем слоям разом, загрузка —
 * одним агрегированным состоянием для HUD (aggregateLoadState).
 *
 * Loop-данные банку не нужны (проверено curl-ом: loop.json 404 у всех четырёх
 * инструментов, как у string_ensemble_1 — см. sfont.ts): сустейн длинных нот
 * тянем долгим releaseSec слоя.
 */
import type { LoadState, PresetId } from "../core/types";
import type { InstrumentSource } from "./source";
import type { SfontLoadNotify, SfontSpec } from "./sfont";
import { SoundFontSource } from "./sfont";

/**
 * Слои оркестра, снизу вверх: струнные — основа и сустейн, медь — напор,
 * хор — «эпичность», литавры — акцент низа. Гейны — стартовый баланс
 * (PIANO-21): игрок сведёт по слуху, меняя gain слоя.
 */
export const ORCHESTRA_LAYERS: ReadonlyArray<SfontSpec> = [
  { instrument: "string_ensemble_1", releaseSec: 0.9, loadLoopData: false, gain: 0.8 },
  { instrument: "brass_section", releaseSec: 0.4, loadLoopData: false, gain: 0.55 },
  { instrument: "choir_aahs", releaseSec: 0.9, loadLoopData: false, gain: 0.5 },
  { instrument: "timpani", releaseSec: 0.5, loadLoopData: false, gain: 0.35 },
  // Рояль (запрос игрока 2026-12-01): acoustic_grand_piano из того же банка.
  { instrument: "acoustic_grand_piano", releaseSec: 0.9, loadLoopData: false, gain: 0.85 },
  // Расширение (запрос игрока 2026-12-01): плотность середины и фундамент.
  { instrument: "french_horn", releaseSec: 0.5, loadLoopData: false, gain: 0.45 },
  { instrument: "clarinet", releaseSec: 0.5, loadLoopData: false, gain: 0.4 },
  { instrument: "contrabass", releaseSec: 0.8, loadLoopData: false, gain: 0.4 },
  // Блеск атаки: арпа на головке ноты (короткий, только щипок).
  { instrument: "orchestral_harp", releaseSec: 0.15, loadLoopData: false, gain: 0.3 },
];

/** Состояние загрузки одного слоя: [LoadState, прогресс 0–1 или null]. */
export type LayerLoadState = [LoadState, number | null];

/**
 * Агрегация загрузки слоёв в одно состояние для HUD (чистая функция — покрыта
 * smoke-ui). Правило (решение PIANO-26):
 *  - «loading», пока грузится ХОТЬ ОДИН слой — HUD ждёт полное звучание;
 *    прогресс — доля завершённой работы по всем слоям: готовый/упавший слой
 *    считается 1, не начавший (idle) не считается вовсе, среднее делится на
 *    ВСЕ слои — поэтому монотонно растёт и не скачет назад, когда быстрый
 *    слой доложил о готовности;
 *  - «ready», когда все слои готовы ИЛИ загрузка завершилась и звучит хотя бы
 *    один (частичная деградация): пресет играбелен — ждать вечно упавший слой
 *    нельзя, HUD завис бы в «loading» при звучащем пресете; выпавший слой
 *    честно репортится в консоль (см. OrchestraSource);
 *  - «error», только когда НЕ ЗВУЧИТ НИ ОДИН слой — полный провал, как у
 *    одиночного пресета (sfont.ts).
 */
export function aggregateLoadState(states: ReadonlyArray<LayerLoadState>): LayerLoadState {
  let anyLoading = false;
  let anyReady = false;
  let allIdle = true;
  let doneSum = 0;
  let counted = 0;
  for (const [state, progress] of states) {
    if (state !== "idle") allIdle = false;
    if (state === "loading") {
      anyLoading = true;
      if (progress !== null) {
        doneSum += progress;
        counted += 1;
      }
    } else if (state === "ready") {
      anyReady = true;
      doneSum += 1; // завершённый слой — единица работы
      counted += 1;
    } else if (state === "error") {
      doneSum += 1; // упавший слой завершён — не тормозит прогресс-бар
      counted += 1;
    }
  }
  if (anyLoading) return ["loading", counted > 0 ? doneSum / states.length : null];
  if (allIdle) return ["idle", null];
  if (anyReady) return ["ready", 1];
  return ["error", null];
}

/**
 * Слоёный источник «Оркестр»: InstrumentSource над несколькими
 * SoundFontSource. Ноты (noteOn/noteOff/allOff/cancelScheduled) и dispose
 * делегируются всем слоям; загрузка слоёв агрегируется в один notify.
 */
export class OrchestraSource implements InstrumentSource {
  readonly presetId: PresetId = "orchestra";
  private readonly layers: SoundFontSource[];
  /** Состояние каждого слоя — слоты агрегата (индекс = слой). */
  private readonly slots: LayerLoadState[];

  constructor(ctx: AudioContext, notify: SfontLoadNotify, destination?: AudioNode) {
    this.slots = ORCHESTRA_LAYERS.map(() => ["idle", null] as LayerLoadState);
    this.layers = ORCHESTRA_LAYERS.map(
      (spec, index) =>
        new SoundFontSource(this.presetId, spec, ctx, (state, progress) => {
          this.slots[index] = [state, progress];
          if (state === "error") {
            // Честный отчёт о частичной деградации: слой выпал, пресет звучит
            // без него (HUD покажет «ready» — см. aggregateLoadState).
            console.warn(`Слой «${spec.instrument}» оркестра не загрузился — пресет звучит без него.`);
          }
          notify(...aggregateLoadState(this.slots));
        }, destination),
    );
  }

  get failed(): boolean {
    return this.layers.some((layer) => layer.failed);
  }

  whenReady(): Promise<void> {
    return Promise.all(this.layers.map((layer) => layer.whenReady())).then(() => undefined);
  }

  noteOn(pitch: number, velocity: number, timeSec: number): void {
    for (const layer of this.layers) layer.noteOn(pitch, velocity, timeSec);
  }

  noteOff(pitch: number, timeSec: number, fadeSec: number): void {
    for (const layer of this.layers) layer.noteOff(pitch, timeSec, fadeSec);
  }

  allOff(timeSec: number, fadeSec: number): void {
    for (const layer of this.layers) layer.allOff(timeSec, fadeSec);
  }

  cancelScheduled(fromSec: number): void {
    for (const layer of this.layers) layer.cancelScheduled(fromSec);
  }

  dispose(): void {
    for (const layer of this.layers) layer.dispose();
  }
}

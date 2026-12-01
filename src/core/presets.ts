/**
 * Пресеты (тембры) — общий список и русские имена (GLOSSARY: пресет (тембр),
 * SPEC §4.6). Единый источник для панели «Тембр», настроек и HUD.
 *
 * Порядок панели «Тембр»: клавишные/сэмпловые сверху (оркестр — слоёный
 * soundfont-пресет, после флейты), затем синтезаторные.
 * Полнота списка гарантируется типом Record<PresetId, string> у PRESET_NAMES.
 */
import type { PresetId } from "./types";

export const PRESET_ORDER: ReadonlyArray<PresetId> = [
  "piano",
  "epiano",
  "guitar",
  "eguitar",
  "strings",
  "flute",
  "orchestra",
  "organ",
  "synthLead",
  "bass",
  "drums",
];

/** Те же ids без порядка — валидация defaultPreset в настройках. */
export const PRESET_IDS: ReadonlyArray<PresetId> = PRESET_ORDER;

export const PRESET_NAMES: Record<PresetId, string> = {
  piano: "Фортепиано",
  epiano: "Электропиано",
  guitar: "Гитара",
  eguitar: "Электрогитара",
  strings: "Струнные",
  flute: "Флейта",
  orchestra: "Оркестр",
  organ: "Орган",
  synthLead: "Синт-лид",
  bass: "Бас",
  drums: "Драм-машина",
};

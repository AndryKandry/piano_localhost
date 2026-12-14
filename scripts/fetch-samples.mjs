/**
 * Зеркалирование сэмплов Splendid Grand Piano в public/samples/splendid/
 * (самохостинг: не зависим от smpldsnds.github.io — CORS/VPN/рейт-лимиты CDN).
 * Источник имён — LAYERS из smplr (тот же список, что строит загрузчик).
 * Запуск: node scripts/fetch-samples.mjs
 */
import { LAYERS } from "smplr";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const CDN = "https://smpldsnds.github.io/sfzinstruments-splendid-grand-piano/samples";
const OUT = path.join(process.cwd(), "public", "samples", "splendid");

await mkdir(OUT, { recursive: true });

const names = [...new Set(LAYERS.flatMap((layer) => layer.samples.map(([, name]) => name)))];
console.log(`сэмплов в LAYERS: ${names.length}`);

let downloaded = 0;
for (const name of names) {
  // На диске — RAW имя («PP D#0.ogg»): GitHub Pages декодирует %20/%23 в URL
  // и ищет файл по декодированному имени — encoded-имя на диске давало 404.
  const file = path.join(OUT, `${name}.ogg`);
  const response = await fetch(`${CDN}/${encodeURIComponent(name)}.ogg`);
  if (!response.ok) {
    console.error(`ПРОВАЛ ${name}: ${response.status}`);
    process.exit(1);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  await writeFile(file, bytes);
  downloaded += 1;
  if (downloaded % 40 === 0) console.log(`  ${downloaded}/${names.length}`);
}
console.log(`готово: ${downloaded} файлов в ${OUT}`);

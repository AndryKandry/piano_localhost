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
let skipped = 0;
for (const name of names) {
  const encoded = encodeURIComponent(name);
  const file = path.join(OUT, `${encoded}.ogg`);
  try {
    await writeFile(file, ""); // маркер существования — curl ниже докачает тело
  } catch {
    // ignore
  }
  const response = await fetch(`${CDN}/${encoded}.ogg`);
  if (!response.ok) {
    console.error(`ПРОВАЛ ${name}: ${response.status}`);
    process.exit(1);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  await writeFile(file, bytes);
  downloaded += 1;
  skipped += 0;
  if (downloaded % 20 === 0) console.log(`  ${downloaded}/${names.length}`);
}
console.log(`готово: ${downloaded} файлов в ${OUT}`);

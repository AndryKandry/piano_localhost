/**
 * Импорт MIDI по URL (PIANO-24): скачивание файла по ссылке и правила имён.
 *
 * CORS-ландшафт (проверено curl-ом 2026-12-01):
 *  - raw.githubusercontent.com отдаёт access-control-allow-origin: * — прямой
 *    fetch работает (тонны публичных midi-репозиториев на GitHub);
 *  - большинство midi-хостов (midifind и т.п.) CORS-заголовков не отдают —
 *    прямой fetch из браузера падает; фолбэк — публичный прокси
 *    api.allorigins.win/raw (corsproxy.io требует ключ — 401, не годится).
 */

/** Публичный прокси-фолбэк: отдаёт содержимое цели как свой ответ (с CORS). */
export function proxiedUrl(url: string): string {
  return `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`;
}

/** Имя файла из URL: последний сегмент пути, decoded, без query/hash. */
export function downloadNameFromUrl(url: string): string {
  const withoutQuery = url.split(/[?#]/, 1)[0] ?? url;
  const segments = withoutQuery.split("/").filter((segment) => segment !== "");
  const last = segments[segments.length - 1] ?? "download.mid";
  try {
    return decodeURIComponent(last) || "download.mid";
  } catch {
    // Кривой percent-encoding — используем сырой сегмент.
    return last || "download.mid";
  }
}

/** Строгая валидация: только https и корректный URL (ошибка — текст в тост). */
export function validateImportUrl(raw: string): string {
  const trimmed = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ImportErrorLike("Это не ссылка. Пример: https://example.com/song.mid");
  }
  if (parsed.protocol !== "https:") {
    throw new ImportErrorLike("Ссылка должна начинаться с https://");
  }
  if (!/\.(mid|MID|musicxml|xml)([?#]|$)/.test(parsed.pathname)) {
    // Не блокируем жёстко: некоторые хосты отдают файл без расширения —
    // сниффинг по байтам разберётся. Возврат url как есть.
  }
  return parsed.toString();
}

/** Локальный маркер ошибки ввода (import ошибки сети — другой слой). */
export class ImportErrorLike extends Error {}

/** Попытки скачивания по порядку: прямой fetch, затем прокси. */
export function downloadAttempts(url: string): ReadonlyArray<string> {
  return [url, proxiedUrl(url)];
}

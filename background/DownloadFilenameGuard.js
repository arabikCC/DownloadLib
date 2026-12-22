/**
 * DownloadLib background module
 * Preserves the requested filename of extension blob downloads in Chromium-based
 * browsers (including Yandex Browser), where competing extensions or browser
 * download handlers can otherwise drop the filename option and save files under
 * the blob URL UUID (Issue #45)
 * @module background/DownloadFilenameGuard
 * @license MIT
 * @author ivanvit
 * @version 1.1.2
 */

import { extensionApi } from '../core/BrowserApi.js';
import { createLogger } from '../core/ConsoleLogger.js';

const log = createLogger('DownloadFilenameGuard');

/** Сколько хранить ожидаемое имя файла до срабатывания onDeterminingFilename. */
export const PENDING_FILENAME_TTL_MS = 60 * 1000;

/** Карта blob-URL → { filename, conflictAction, timer } для активных сохранений расширения. */
const pending = new Map();

let installed = false;

/**
 * Удаляет запись об ожидаемом имени файла и снимает таймер очистки.
 * @param {string} url - blob-URL сохранённого файла.
 * @returns {void}
 */
function clearPending(url) {
    const entry = pending.get(url);
    if (!entry) return;
    clearTimeout(entry.timer);
    pending.delete(url);
}

/**
 * Регистрирует желаемое имя файла для blob-URL, который расширение собирается
 * передать в downloads.download(). Имя автоматически удаляется после
 * срабатывания onDeterminingFilename либо по таймауту PENDING_FILENAME_TTL_MS.
 * @param {string} url - blob-URL загружаемого файла.
 * @param {string} filename - Очищенное имя файла.
 * @param {'uniquify'|'overwrite'} [conflictAction='uniquify'] - Действие при совпадении имени.
 * @returns {{ok: boolean}} Результат регистрации.
 */
export function registerDownloadFilename(url, filename, conflictAction = 'uniquify') {
    if (typeof url !== 'string' || !url.startsWith('blob:') || typeof filename !== 'string' || !filename)
        return { ok: false };

    const safeAction = conflictAction === 'overwrite' ? 'overwrite' : 'uniquify';
    clearPending(url);
    const timer = setTimeout(() => pending.delete(url), PENDING_FILENAME_TTL_MS);
    pending.set(url, { filename, conflictAction: safeAction, timer });
    return { ok: true };
}

/**
 * Устанавливает единый слушатель downloads.onDeterminingFilename в фоне
 * (Chromium допускает только один слушатель на расширение). Для blob-URL,
 * зарегистрированных через registerDownloadFilename, принудительно передаёт
 * в suggest сохранённое имя файла; остальные загрузки пропускает без изменений.
 * @returns {boolean} true, если слушатель установлен.
 */
export function installDownloadFilenameGuard() {
    if (installed) return true;
    const event = extensionApi?.downloads?.onDeterminingFilename;
    if (!event?.addListener) {
        log.debug('downloads.onDeterminingFilename is not available');
        return false;
    }

    event.addListener((item, suggest) => {
        const url = item?.url;
        const entry = url ? pending.get(url) : null;
        if (!entry) {
            suggest();
            return;
        }
        clearPending(url);
        suggest({ filename: entry.filename, conflictAction: entry.conflictAction });
    });

    installed = true;
    log.debug('Download filename guard installed');
    return true;
}

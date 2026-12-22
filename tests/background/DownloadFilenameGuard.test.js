import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

describe('background/DownloadFilenameGuard', () => {
    beforeEach(() => {
        vi.resetModules();
        vi.useFakeTimers();
        vi.spyOn(console, 'log').mockImplementation(() => {});
        vi.spyOn(console, 'debug').mockImplementation(() => {});
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        delete globalThis.chrome;
        delete globalThis.browser;
    });

    it('Returns false when downloads.onDeterminingFilename is unavailable', async () => {
        globalThis.browser = { runtime: { id: 'ext' }, downloads: {} };
        const { installDownloadFilenameGuard } = await import('../../background/DownloadFilenameGuard.js');
        expect(installDownloadFilenameGuard()).toBe(false);
    });

    it('Installs once, suggests registered filename for matching blob URL and passes unrelated downloads through', async () => {
        let listener = null;
        const addListener = vi.fn(cb => { listener = cb; });
        globalThis.chrome = {
            runtime: { id: 'ext' },
            downloads: { onDeterminingFilename: { addListener } }
        };

        const {
            installDownloadFilenameGuard,
            registerDownloadFilename
        } = await import('../../background/DownloadFilenameGuard.js');

        expect(installDownloadFilenameGuard()).toBe(true);
        expect(installDownloadFilenameGuard()).toBe(true);
        expect(addListener).toHaveBeenCalledTimes(1);

        expect(registerDownloadFilename('blob:chrome-extension://ext/uuid-1', 'Re_Zero - Том 47.epub'))
            .toEqual({ ok: true });
        expect(registerDownloadFilename('blob:chrome-extension://ext/uuid-1', 'Updated.epub'))
            .toEqual({ ok: true });

        const suggestOwn = vi.fn();
        listener({ url: 'blob:chrome-extension://ext/uuid-1' }, suggestOwn);
        expect(suggestOwn).toHaveBeenCalledWith({ filename: 'Updated.epub', conflictAction: 'uniquify' });

        // Consumed once; a second event for the same URL or an unrelated download passes through
        const suggestAfter = vi.fn();
        listener({ url: 'blob:chrome-extension://ext/uuid-1' }, suggestAfter);
        expect(suggestAfter).toHaveBeenCalledWith();

        const suggestOther = vi.fn();
        listener({ url: 'https://example.com/file.zip' }, suggestOther);
        expect(suggestOther).toHaveBeenCalledWith();

        const suggestEmpty = vi.fn();
        listener(null, suggestEmpty);
        expect(suggestEmpty).toHaveBeenCalledWith();

        expect(registerDownloadFilename('blob:chrome-extension://ext/uuid-2', 'Manga.cbz', 'overwrite'))
            .toEqual({ ok: true });
        const suggestOverwrite = vi.fn();
        listener({ url: 'blob:chrome-extension://ext/uuid-2' }, suggestOverwrite);
        expect(suggestOverwrite).toHaveBeenCalledWith({ filename: 'Manga.cbz', conflictAction: 'overwrite' });

        expect(registerDownloadFilename('blob:chrome-extension://ext/uuid-3', 'Safe.cbz', 'prompt'))
            .toEqual({ ok: true });
        const suggestFallback = vi.fn();
        listener({ url: 'blob:chrome-extension://ext/uuid-3' }, suggestFallback);
        expect(suggestFallback).toHaveBeenCalledWith({ filename: 'Safe.cbz', conflictAction: 'uniquify' });
    });

    it('Rejects invalid or non-blob registrations and expires unused entries after TTL', async () => {
        let listener = null;
        globalThis.chrome = {
            runtime: { id: 'ext' },
            downloads: { onDeterminingFilename: { addListener: vi.fn(cb => { listener = cb; }) } }
        };

        const {
            installDownloadFilenameGuard,
            PENDING_FILENAME_TTL_MS,
            registerDownloadFilename
        } = await import('../../background/DownloadFilenameGuard.js');

        installDownloadFilenameGuard();

        expect(registerDownloadFilename(null, 'a.epub')).toEqual({ ok: false });
        expect(registerDownloadFilename('https://example.com/a.epub', 'a.epub')).toEqual({ ok: false });
        expect(registerDownloadFilename('blob:chrome-extension://ext/u', '')).toEqual({ ok: false });
        expect(registerDownloadFilename('blob:chrome-extension://ext/u', 123)).toEqual({ ok: false });

        expect(registerDownloadFilename('blob:chrome-extension://ext/stale', 'Stale.epub')).toEqual({ ok: true });
        vi.advanceTimersByTime(PENDING_FILENAME_TTL_MS);

        const suggest = vi.fn();
        listener({ url: 'blob:chrome-extension://ext/stale' }, suggest);
        expect(suggest).toHaveBeenCalledWith();
    });
});

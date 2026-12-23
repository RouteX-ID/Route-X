import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { api, setCsrfToken } from './client';
import { fetchAllPages, request } from './request';
import { catatIdentitasSesi } from '../lib/identitasSesi';

// Blacksmith PR h-black01#1 ronde 12 temuan 3 + sapuan
// rantai halaman lintas sesi.

function responsJson(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  setCsrfToken('token-uji');
});

afterEach(() => {
  catatIdentitasSesi(null);
  vi.unstubAllGlobals();
});

describe('dedup GET lintas sesi — ronde 12 temuan 3', () => {
  it('respons A tidak diserahkan ke halaman B (Egress + Perutean); sesi sama tetap dedup', async () => {
    for (const panggil of [
      () => api.egress.list(),
      () => api.routing.list(),
    ]) {
      catatIdentitasSesi('sesi-r12-a');
      const penahan: Array<(r: Response) => void> = [];
      fetchMock.mockImplementation(
        () =>
          new Promise<Response>((res) => {
            penahan.push(res);
          }),
      );
      const janjiA = panggil();
      catatIdentitasSesi(null);
      catatIdentitasSesi('sesi-r12-b');
      const janjiB = panggil();
      expect(penahan).toHaveLength(2);
      penahan[1](responsJson({ items: [{ id: 'milik-b' }] }));
      await expect(janjiB).resolves.toMatchObject({
        items: [{ id: 'milik-b' }],
      });
      penahan[0](responsJson({ items: [{ id: 'milik-a' }] }));
      await expect(janjiA).resolves.toMatchObject({
        items: [{ id: 'milik-a' }],
      });
      fetchMock.mockClear();
      catatIdentitasSesi(null);
    }

    // Kontrol: dua GET identik dalam sesi yang sama = satu fetch.
    catatIdentitasSesi('sesi-r12-a');
    let selesaikan!: (r: Response) => void;
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((res) => {
          selesaikan = res;
        }),
    );
    const satu = api.egress.list();
    const dua = api.egress.list();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    selesaikan(responsJson({ items: [{ id: 'bersama' }] }));
    await expect(satu).resolves.toMatchObject({ items: [{ id: 'bersama' }] });
    await expect(dua).resolves.toMatchObject({ items: [{ id: 'bersama' }] });
  });

  it('sapuan: rantai fetchAllPages berhenti saat sesi berganti antar halaman', async () => {
    catatIdentitasSesi('sesi-r12-a');
    let panggilan = 0;
    fetchMock.mockImplementation(() => {
      panggilan += 1;
      if (panggilan === 1) {
        return Promise.resolve(
          responsJson({ items: [{ id: 'hal-1-a' }], next_cursor: 'kursor-2' }),
        );
      }
      return Promise.resolve(responsJson({ items: [{ id: 'hal-2-b' }] }));
    });
    const janji = fetchAllPages<{ id: string }>((cursor) =>
      request(
        cursor
          ? `/api/providers?limit=1&cursor=${cursor}`
          : '/api/providers?limit=1',
      ),
    );
    // Ganti sesi sebelum halaman kedua diminta.
    await Promise.resolve();
    catatIdentitasSesi(null);
    catatIdentitasSesi('sesi-r12-b');
    await expect(janji).rejects.toMatchObject({ code: 'session_changed' });
    expect(panggilan).toBe(1);
  });
});

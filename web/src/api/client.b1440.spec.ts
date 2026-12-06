import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { api, setCsrfToken } from './client';

// B-1440/B-1442 (kontrak wrapper): users.listAll mengikuti rantai
// next_cursor lewat fetchAllPages seperti apiKeys.listAll, dan
// webhooks.getDeliveries meneruskan limit+cursor sebagai query serta
// mengembalikan next_cursor dari ListEnvelope backend.

function responsJson(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  setCsrfToken('token-awal');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('B-1440 users.listAll mengikuti kursor', () => {
  it('dua halaman tergabung dan kursor halaman pertama diteruskan sebagai query', async () => {
    fetchMock
      .mockResolvedValueOnce(responsJson(200, { items: [{ id: 'u1' }], next_cursor: 'c2' }))
      .mockResolvedValueOnce(responsJson(200, { items: [{ id: 'u2' }] }));
    const hasil = await api.users.listAll();
    expect(hasil.items).toHaveLength(2);
    expect(hasil.terpotong).toBeUndefined();
    const urlKedua = String(fetchMock.mock.calls[1][0]);
    expect(urlKedua).toContain('cursor=c2');
    expect(urlKedua).toContain('limit=200');
  });
});

describe('FE-38 budgets.listAll mengikuti kursor', () => {
  it('dua halaman tergabung; list() tanpa parameter tetap tanpa query', async () => {
    fetchMock
      .mockResolvedValueOnce(responsJson(200, { items: [{ id: 'b1' }], next_cursor: 'c2' }))
      .mockResolvedValueOnce(responsJson(200, { items: [{ id: 'b2' }] }));
    const hasil = await api.budgets.listAll();
    expect(hasil.items).toHaveLength(2);
    const urlPertama = String(fetchMock.mock.calls[0][0]);
    expect(urlPertama).toContain('/api/admin/gateway/budgets');
    expect(urlPertama).toContain('limit=200');
    const urlKedua = String(fetchMock.mock.calls[1][0]);
    expect(urlKedua).toContain('cursor=c2');

    fetchMock.mockClear();
    fetchMock.mockResolvedValue(responsJson(200, { items: [] }));
    await api.budgets.list();
    const urlPolos = String(fetchMock.mock.calls[0][0]);
    expect(urlPolos).toContain('/api/admin/gateway/budgets');
    expect(urlPolos).not.toContain('cursor=');
    expect(urlPolos).not.toContain('limit=');
  });
});

describe('B-1442 webhooks.getDeliveries berparameter paginasi', () => {
  it('tanpa parameter: query paginasi kosong, next_cursor terbawa', async () => {
    fetchMock.mockResolvedValue(responsJson(200, { items: [], next_cursor: 'c9' }));
    const hasil = await api.webhooks.getDeliveries('wh-1');
    expect(hasil.next_cursor).toBe('c9');
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('/automation/webhooks/wh-1/deliveries');
    expect(url).not.toContain('cursor=');
    expect(url).not.toContain('limit=');
  });

  it('dengan cursor: query cursor terkirim ke endpoint deliveries', async () => {
    fetchMock.mockResolvedValue(responsJson(200, { items: [] }));
    await api.webhooks.getDeliveries('wh-1', { cursor: 'kursor-x', limit: 50 });
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('/automation/webhooks/wh-1/deliveries');
    expect(url).toContain('cursor=kursor-x');
    expect(url).toContain('limit=50');
  });
});

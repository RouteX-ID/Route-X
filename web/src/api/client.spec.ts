import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { api, ApiError, setCsrfToken } from './client';

// Spec inti klien API (audit3 grup 13 — B-057): timeout, normalisasi error,
// pengecualian 401 berbasis pathname, pemulihan CSRF, dedup GET, dan
// penanda terpotong fetchAllPages.

function responsJson(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function responsTeks(status: number, body: string, contentType = 'text/html'): Response {
  return new Response(body, { status, headers: { 'Content-Type': contentType } });
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  setCsrfToken('token-awal');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('normalisasi error (V-FF-27)', () => {
  it('badan error HTML dari proxy menjadi ApiError generik berstatus asli, bukan teks mentah', async () => {
    fetchMock.mockResolvedValue(responsTeks(502, '<html><body>Bad Gateway</body></html>'));
    await expect(api.providers.list()).rejects.toMatchObject({
      status: 502,
      code: 'unknown_error',
      message: 'Terjadi kesalahan sistem.',
    });
  });

  it('envelope error JSON server dipertahankan kode dan pesannya', async () => {
    fetchMock.mockResolvedValue(
      responsJson(400, { error: { code: 'validasi_gagal', message: 'Nama wajib diisi' } })
    );
    await expect(api.providers.list()).rejects.toMatchObject({
      status: 400,
      code: 'validasi_gagal',
      message: 'Nama wajib diisi',
    });
  });

  it('respons sukses berbadan JSON cacat tetap kesalahan, bukan data karangan', async () => {
    fetchMock.mockResolvedValue(responsTeks(200, 'bukan json{', 'application/json'));
    await expect(api.providers.list()).rejects.toMatchObject({
      code: 'invalid_json_response',
    });
  });

  it('respons error berbadan JSON cacat melaporkan status aslinya', async () => {
    fetchMock.mockResolvedValue(responsTeks(500, 'bukan json{', 'application/json'));
    await expect(api.providers.list()).rejects.toMatchObject({
      status: 500,
      code: 'unknown_error',
    });
  });
});

describe('penanganan 401 (V-FF-26)', () => {
  it('401 dari endpoint biasa memancarkan routex:unauthorized', async () => {
    const pendengar = vi.fn();
    window.addEventListener('routex:unauthorized', pendengar);
    fetchMock.mockResolvedValue(responsJson(401, { error: { code: 'unauthorized', message: 'Sesi berakhir' } }));
    await expect(api.providers.list()).rejects.toMatchObject({ status: 401 });
    expect(pendengar).toHaveBeenCalledTimes(1);
    window.removeEventListener('routex:unauthorized', pendengar);
  });

  it('401 dari /api/auth/me sendiri TIDAK memancarkan event (anti loop logout)', async () => {
    const pendengar = vi.fn();
    window.addEventListener('routex:unauthorized', pendengar);
    fetchMock.mockResolvedValue(responsJson(401, { error: { code: 'unauthorized', message: 'Sesi berakhir' } }));
    await expect(api.auth.me()).rejects.toMatchObject({ status: 401 });
    expect(pendengar).not.toHaveBeenCalled();
    window.removeEventListener('routex:unauthorized', pendengar);
  });
});

describe('pemulihan CSRF (V-FF-31)', () => {
  it('403 csrf_invalid menyegarkan token dari /me lalu mengulang request satu kali', async () => {
    fetchMock
      .mockResolvedValueOnce(responsJson(403, { error: { code: 'csrf_invalid', message: 'Token CSRF tidak valid' } }))
      .mockResolvedValueOnce(responsJson(200, { csrf_token: 'token-baru' }))
      .mockResolvedValueOnce(responsJson(200, { id: 'p-1', name: 'penyedia' }));

    const hasil = await api.providers.create({ name: 'penyedia' });
    expect(hasil).toMatchObject({ id: 'p-1' });
    expect(fetchMock).toHaveBeenCalledTimes(3);

    const panggilanUlang = fetchMock.mock.calls[2];
    expect(panggilanUlang[0]).toBe('/api/admin/upstreams/providers');
    const headers = panggilanUlang[1].headers as Headers;
    expect(headers.get('X-CSRF-Token')).toBe('token-baru');
  });

  it('403 csrf_invalid kedua kalinya dilempar sebagai error (tanpa loop)', async () => {
    fetchMock
      .mockResolvedValueOnce(responsJson(403, { error: { code: 'csrf_invalid', message: 'Token CSRF tidak valid' } }))
      .mockResolvedValueOnce(responsJson(200, { csrf_token: 'token-baru' }))
      .mockResolvedValueOnce(responsJson(403, { error: { code: 'csrf_invalid', message: 'Token CSRF tidak valid' } }));

    await expect(api.providers.create({ name: 'penyedia' })).rejects.toMatchObject({
      status: 403,
      code: 'csrf_invalid',
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('403 berkode lain tidak memicu penyegaran token', async () => {
    fetchMock.mockResolvedValue(
      responsJson(403, { error: { code: 'forbidden', message: 'Tidak berhak' } })
    );
    await expect(api.providers.create({ name: 'penyedia' })).rejects.toMatchObject({
      status: 403,
      code: 'forbidden',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('dedup GET (V-FF-32)', () => {
  it('dua GET identik yang bersamaan berbagi satu fetch', async () => {
    let selesaikan: (r: Response) => void = () => {};
    fetchMock.mockImplementation(
      () => new Promise<Response>((resolve) => { selesaikan = resolve; })
    );
    const a = api.providers.list();
    const b = api.providers.list();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    selesaikan(responsJson(200, { items: [] }));
    await expect(a).resolves.toEqual({ items: [] });
    await expect(b).resolves.toEqual({ items: [] });

    // Sesudah selesai, panggilan berikutnya fetch lagi (bukan cache abadi).
    fetchMock.mockResolvedValue(responsJson(200, { items: [] }));
    await api.providers.list();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('review 6452445830: kuota sesi ber-signal identitas per muat tidak meminjam promise dedup GET identik', async () => {
    // Muat kuota epoch lama masih terbang; muat epoch baru
    // (signal identitas baru dari CredentialsTab) wajib fetch
    // jaringan sendiri — galat pra-reload tidak boleh muncul
    // lagi lewat promise dedup yang sama.
    const penyelesai: Array<(r: Response) => void> = [];
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          penyelesai.push(resolve);
        }),
    );
    const lama = api.providers.oauthSessionQuota(
      'prov-a',
      'sesi-1',
      false,
      new AbortController().signal,
    );
    const baru = api.providers.oauthSessionQuota(
      'prov-a',
      'sesi-1',
      false,
      new AbortController().signal,
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    penyelesai[0](responsJson(200, { status: 'galat_lama' }));
    penyelesai[1](responsJson(200, { status: 'ok' }));
    await expect(lama).resolves.toMatchObject({ status: 'galat_lama' });
    await expect(baru).resolves.toMatchObject({ status: 'ok' });
  });

  it('review 6467147286: /me preflight dan daftar kredensial cek konflik ber-signal tidak meminjam promise dedup lama', async () => {
    // Promise /me lama (tanpa signal, mis. refresh AuthContext
    // yang mulai sebelum sesi berganti di tab lain) masih
    // terbang; preflight sesi kerja tertunda ber-signal wajib
    // fetch sendiri agar identitas lama tidak meloloskan PUT
    // antrean di bawah cookie sesi pengganti. Pola sama untuk
    // bacaan assignment cek konflik (credentials.list
    // ber-signal) terhadap daftar tampilan yang sedang terbang.
    const penyelesai: Array<(r: Response) => void> = [];
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          penyelesai.push(resolve);
        }),
    );
    const meLama = api.auth.me();
    const mePreflight = api.auth.me(new AbortController().signal);
    const daftarTampil = api.credentials.list('prov-a');
    const daftarKonflik = api.credentials.list(
      'prov-a',
      new AbortController().signal,
    );
    expect(fetchMock).toHaveBeenCalledTimes(4);
    penyelesai[0](responsJson(200, { session_id: 'sesi-lama' }));
    penyelesai[1](responsJson(200, { session_id: 'sesi-baru' }));
    penyelesai[2](responsJson(200, { items: [{ id: 'cred-1', egress_pool_id: 'pool-a' }] }));
    penyelesai[3](responsJson(200, { items: [{ id: 'cred-1', egress_pool_id: 'pool-d' }] }));
    await expect(meLama).resolves.toMatchObject({ session_id: 'sesi-lama' });
    await expect(mePreflight).resolves.toMatchObject({ session_id: 'sesi-baru' });
    await expect(daftarTampil).resolves.toMatchObject({
      items: [{ egress_pool_id: 'pool-a' }],
    });
    await expect(daftarKonflik).resolves.toMatchObject({
      items: [{ egress_pool_id: 'pool-d' }],
    });
  });

  it('PR-8 ronde 5: GET pra-DELETE yang ditahan tidak dipakai ulang sesudah DELETE — refresh segar, respons lama dibaca ulang', async () => {
    let selesaikanGetLama: (r: Response) => void = () => {};
    let panggilanGet = 0;
    fetchMock.mockImplementation((url: string, init: RequestInit) => {
      if ((init.method || 'GET') === 'DELETE') {
        return Promise.resolve(responsJson(200, { status: 'ok' }));
      }
      panggilanGet += 1;
      if (panggilanGet === 1) {
        // GET pra-hapus ditahan: server sudah menangkap daftar lama.
        return new Promise<Response>((resolve) => { selesaikanGetLama = resolve; });
      }
      return Promise.resolve(responsJson(200, { items: [] }));
    });

    const getLama = api.webhooks.list();
    await api.webhooks.delete('wh-1');
    // Refresh pasca-hapus WAJIB fetch baru, bukan promise lama.
    const segar = await api.webhooks.list();
    expect(segar).toEqual({ items: [] });
    expect(panggilanGet).toBe(2);

    // GET lama akhirnya selesai membawa item terhapus: pemanggilnya
    // menerima bacaan segar, bukan respons pra-hapus.
    selesaikanGetLama(responsJson(200, { items: [{ id: 'wh-1' }] }));
    await expect(getLama).resolves.toEqual({ items: [] });
    expect(panggilanGet).toBe(3);
  });

  it('review 6449798751: PUT terapan tetapi respons hilang — GET dedup pra-mutasi tidak dipakai ulang bacaan pasca-galat', async () => {
    // GET daftar terbang sejak pra-mutasi. PUT egress terapan
    // di server tetapi responsnya hilang (fetch menolak):
    // generasiMutasi dulu tidak naik, jadi muat ulang daftar
    // sesudah galat itu memakai ulang promise GET pra-mutasi
    // dan daftarProvider menstempel data lama sebagai bacaan
    // baru. Mutasi gagal kini ikut dicatat terdampak.
    let selesaikanGetLama: (r: Response) => void = () => {};
    let panggilanGet = 0;
    fetchMock.mockImplementation((_url: string, init: RequestInit) => {
      if ((init.method || 'GET') === 'PUT') {
        return Promise.reject(new TypeError('respons hilang'));
      }
      panggilanGet += 1;
      if (panggilanGet === 1) {
        return new Promise<Response>((resolve) => { selesaikanGetLama = resolve; });
      }
      return Promise.resolve(
        responsJson(200, { items: [{ id: 'prov-a', egress_pool_id: 'pool-baru' }] }),
      );
    });

    const getLama = api.providers.list();
    await expect(
      api.providers.update('prov-a', { egress_pool_id: 'pool-baru' }),
    ).rejects.toMatchObject({ code: 'network_error' });
    // Bacaan pasca-galat WAJIB fetch segar, bukan dedup lama.
    const segar = await api.providers.list();
    expect(segar.items[0].egress_pool_id).toBe('pool-baru');
    expect(panggilanGet).toBe(2);

    // GET lama akhirnya selesai membawa egress lama:
    // pemanggilnya menerima bacaan segar, bukan pra-mutasi.
    selesaikanGetLama(
      responsJson(200, { items: [{ id: 'prov-a', egress_pool_id: '' }] }),
    );
    const hasilLama = await getLama;
    expect(hasilLama.items[0].egress_pool_id).toBe('pool-baru');
    expect(panggilanGet).toBe(3);
  });

  it('PR-8 ronde 6: Uji webhook lain selama refresh daftar tidak me-restart bacaan', async () => {
    let selesaikanGet: (r: Response) => void = () => {};
    let panggilanGet = 0;
    fetchMock.mockImplementation((url: string, init: RequestInit) => {
      if ((init.method || 'GET') === 'POST') {
        return Promise.resolve(responsJson(200, { status: 'ok', duration_ms: 1 }));
      }
      panggilanGet += 1;
      return new Promise<Response>((resolve) => { selesaikanGet = resolve; });
    });

    const daftar = api.webhooks.list();
    // Tombol Uji adalah POST, tetapi bukan mutasi daftar.
    await api.webhooks.test('wh-2');
    selesaikanGet(responsJson(200, { items: [{ id: 'wh-1' }] }));
    await expect(daftar).resolves.toEqual({ items: [{ id: 'wh-1' }] });
    expect(panggilanGet).toBe(1);
  });

  it('PR-8 ronde 6: mutasi domain lain tidak me-restart bacaan', async () => {
    let selesaikanGet: (r: Response) => void = () => {};
    let panggilanGet = 0;
    fetchMock.mockImplementation((_url: string, init: RequestInit) => {
      if ((init.method || 'GET') === 'DELETE') {
        return Promise.resolve(responsJson(200, { status: 'ok' }));
      }
      panggilanGet += 1;
      return new Promise<Response>((resolve) => { selesaikanGet = resolve; });
    });

    const daftar = api.webhooks.list();
    await api.providers.delete('prov-1');
    selesaikanGet(responsJson(200, { items: [{ id: 'wh-1' }] }));
    await expect(daftar).resolves.toEqual({ items: [{ id: 'wh-1' }] });
    expect(panggilanGet).toBe(1);
  });

  it('PR-8 ronde 6: mutasi koleksi lain dalam domain sama tidak me-restart bacaan', async () => {
    let selesaikanGet: (r: Response) => void = () => {};
    let panggilanGet = 0;
    fetchMock.mockImplementation((_url: string, init: RequestInit) => {
      if ((init.method || 'GET') === 'POST') {
        return Promise.resolve(responsJson(200, { id: 'budget-1' }));
      }
      panggilanGet += 1;
      return new Promise<Response>((resolve) => { selesaikanGet = resolve; });
    });

    const daftar = api.routing.list();
    await api.budgets.toggle('budget-1', false);
    selesaikanGet(responsJson(200, { items: [{ id: 'aturan-1' }] }));
    await expect(daftar).resolves.toEqual({ items: [{ id: 'aturan-1' }] });
    expect(panggilanGet).toBe(1);
  });

  it('PR-8 ronde 6: galat bacaan terdampak diteruskan tanpa bacaan ulang', async () => {
    let gagalkanGet: (r: Response) => void = () => {};
    let panggilanGet = 0;
    fetchMock.mockImplementation((_url: string, init: RequestInit) => {
      if ((init.method || 'GET') === 'DELETE') {
        return Promise.resolve(responsJson(200, { status: 'ok' }));
      }
      panggilanGet += 1;
      return new Promise<Response>((resolve) => { gagalkanGet = resolve; });
    });

    const daftar = api.webhooks.list();
    const penolakan = expect(daftar).rejects.toMatchObject({ status: 502 });
    await api.webhooks.delete('wh-1');
    gagalkanGet(responsJson(502, { error: { code: 'upstream', message: 'Bad gateway' } }));
    await penolakan;
    expect(panggilanGet).toBe(1);
  });

  it('PR-8 ronde 6: bacaan ulang dibatasi tenggat asli, mutasi berulang tidak memperpanjang', async () => {
    vi.useFakeTimers();
    const penahan: { selesaikan: (r: Response) => void; init: RequestInit }[] = [];
    let panggilanGet = 0;
    fetchMock.mockImplementation((_url: string, init: RequestInit) => {
      if ((init.method || 'GET') === 'DELETE') {
        return Promise.resolve(responsJson(200, { status: 'ok' }));
      }
      panggilanGet += 1;
      return new Promise<Response>((resolve, reject) => {
        penahan.push({ selesaikan: resolve, init });
        init.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted', 'AbortError'));
        });
      });
    });

    const daftar = api.webhooks.list();
    const penolakan = expect(daftar).rejects.toMatchObject({
      status: 0,
      code: 'request_timeout',
    });

    // t=20 dtk: hapus berhasil; t=25 dtk GET lama selesai basi →
    // bacaan ulang hanya punya sisa 5 dtk dari tenggat asli 30 dtk.
    await vi.advanceTimersByTimeAsync(20_000);
    await api.webhooks.delete('wh-1');
    await vi.advanceTimersByTimeAsync(5_000);
    penahan[0].selesaikan(responsJson(200, { items: [{ id: 'wh-1' }] }));
    await vi.advanceTimersByTimeAsync(0);
    expect(panggilanGet).toBe(2);

    // t=28 dtk: mutasi kedua; t=29 dtk bacaan ulang selesai basi →
    // bacaan ketiga hanya punya sisa 1 dtk, bukan timeout segar.
    await vi.advanceTimersByTimeAsync(3_000);
    await api.webhooks.delete('wh-2');
    await vi.advanceTimersByTimeAsync(1_000);
    penahan[1].selesaikan(responsJson(200, { items: [{ id: 'wh-2' }] }));
    await vi.advanceTimersByTimeAsync(0);
    expect(panggilanGet).toBe(3);

    // t=30 dtk: tenggat asli tercapai dan permintaan berakhir,
    // bukan menggantung sampai t=59 dtk.
    await vi.advanceTimersByTimeAsync(1_000);
    await penolakan;
    expect(panggilanGet).toBe(3);
  });

  it('PR-8 ronde 7: probe penyedia menulis health — daftar dan health pra-probe dibaca ulang', async () => {
    const penahan = new Map<string, (r: Response) => void>();
    const panggilanGet = new Map<string, number>();
    fetchMock.mockImplementation((url: string, init: RequestInit) => {
      if ((init.method || 'GET') === 'POST') {
        return Promise.resolve(responsJson(200, { status: 'healthy', latency_ms: 12 }));
      }
      const n = (panggilanGet.get(url) ?? 0) + 1;
      panggilanGet.set(url, n);
      if (n === 1) {
        return new Promise<Response>((resolve) => { penahan.set(url, resolve); });
      }
      return Promise.resolve(
        url.endsWith('/health')
          ? responsJson(200, { providers: [{ id: 'prov-1', name: 'P', status: 'healthy' }] })
          : responsJson(200, { items: [{ id: 'prov-1', last_health_status: 'healthy' }] }),
      );
    });

    const daftar = api.providers.list();
    const health = api.observability.health();
    await api.providers.probe('prov-1');
    // Bacaan pra-probe selesai membawa health lama: keduanya wajib
    // dibaca ulang, bukan diserahkan apa adanya.
    penahan.get('/api/admin/upstreams/providers')?.(
      responsJson(200, { items: [{ id: 'prov-1', last_health_status: 'unhealthy' }] }),
    );
    penahan.get('/api/admin/observability/health')?.(
      responsJson(200, { providers: [{ id: 'prov-1', name: 'P', status: 'unhealthy' }] }),
    );
    await expect(daftar).resolves.toEqual({ items: [{ id: 'prov-1', last_health_status: 'healthy' }] });
    await expect(health).resolves.toEqual({
      providers: [{ id: 'prov-1', name: 'P', status: 'healthy' }],
    });
    expect(panggilanGet.get('/api/admin/upstreams/providers')).toBe(2);
    expect(panggilanGet.get('/api/admin/observability/health')).toBe(2);
  });

  it('PR-8 ronde 8: probe egress menulis health pool — daftar pra-probe dibaca ulang', async () => {
    let selesaikanGet: (r: Response) => void = () => {};
    let panggilanGet = 0;
    fetchMock.mockImplementation((_url: string, init: RequestInit) => {
      if ((init.method || 'GET') === 'POST') {
        return Promise.resolve(responsJson(200, { status: 'healthy', success: true }));
      }
      panggilanGet += 1;
      if (panggilanGet === 1) {
        return new Promise<Response>((resolve) => { selesaikanGet = resolve; });
      }
      return Promise.resolve(
        responsJson(200, { items: [{ id: 'pool-b', last_health_status: 'healthy' }] }),
      );
    });

    const daftar = api.egress.list();
    await api.egress.test('pool-b');
    // Bacaan pra-probe selesai membawa health lama: wajib dibaca
    // ulang, bukan diserahkan apa adanya.
    selesaikanGet(responsJson(200, { items: [{ id: 'pool-b', last_health_status: 'unhealthy' }] }));
    await expect(daftar).resolves.toEqual({
      items: [{ id: 'pool-b', last_health_status: 'healthy' }],
    });
    expect(panggilanGet).toBe(2);
  });

  it('PR-8 ronde 8: ping webhook hanya menulis audit — audit dibaca ulang, deliveries tidak', async () => {
    const penahan = new Map<string, (r: Response) => void>();
    const panggilanGet = new Map<string, number>();
    fetchMock.mockImplementation((url: string, init: RequestInit) => {
      if ((init.method || 'GET') === 'POST') {
        return Promise.resolve(responsJson(200, { status: 'ok', status_code: 200 }));
      }
      const n = (panggilanGet.get(url) ?? 0) + 1;
      panggilanGet.set(url, n);
      if (n === 1) {
        return new Promise<Response>((resolve) => { penahan.set(url, resolve); });
      }
      return Promise.resolve(
        responsJson(200, { items: [{ id: 'audit-1', action: 'test_ping' }] }),
      );
    });

    const audit = api.system.auditLogs();
    const riwayat = api.webhooks.getDeliveries('wh-1');
    await api.webhooks.test('wh-1');
    penahan.get('/api/admin/system/audit-logs?')?.(responsJson(200, { items: [] }));
    penahan.get('/api/admin/automation/webhooks/wh-1/deliveries?')?.(
      responsJson(200, { items: [{ id: 'del-1' }] }),
    );
    await expect(audit).resolves.toEqual({
      items: [{ id: 'audit-1', action: 'test_ping' }],
    });
    await expect(riwayat).resolves.toEqual({ items: [{ id: 'del-1' }] });
    expect(panggilanGet.get('/api/admin/system/audit-logs?')).toBe(2);
    expect(panggilanGet.get('/api/admin/automation/webhooks/wh-1/deliveries?')).toBe(1);
  });

  it('PR-8 ronde 7: DELETE pengaturan bernama test adalah tulisan asli, bukan uji', async () => {
    let selesaikanGet: (r: Response) => void = () => {};
    let panggilanGet = 0;
    fetchMock.mockImplementation((_url: string, init: RequestInit) => {
      if ((init.method || 'GET') === 'DELETE') {
        return Promise.resolve(responsJson(200, { status: 'ok' }));
      }
      panggilanGet += 1;
      if (panggilanGet === 1) {
        return new Promise<Response>((resolve) => { selesaikanGet = resolve; });
      }
      return Promise.resolve(responsJson(200, { items: [] }));
    });

    const daftar = api.system.settings();
    await api.system.deleteSetting('test');
    selesaikanGet(responsJson(200, { items: [{ key: 'test', value: 1 }] }));
    await expect(daftar).resolves.toEqual({ items: [] });
    expect(panggilanGet).toBe(2);
  });

  it('PR-8 ronde 9: bacaan ulang sisa pendek tidak menggusur entri segar, pesan tetap 30 detik', async () => {
    vi.useFakeTimers();
    const penahan: ((r: Response) => void)[] = [];
    let panggilanGet = 0;
    fetchMock.mockImplementation((_url: string, init: RequestInit) => {
      if ((init.method || 'GET') === 'DELETE') {
        return Promise.resolve(responsJson(200, { status: 'ok' }));
      }
      panggilanGet += 1;
      return new Promise<Response>((resolve, reject) => {
        penahan.push(resolve);
        init.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted', 'AbortError'));
        });
      });
    });

    // Pemanggil 1 t=0 (tenggat 30 dtk); t=20 dtk DELETE berhasil;
    // pemanggil 2 segar mulai bacaan baru (tenggat 50 dtk).
    const pemanggil1 = api.webhooks.list();
    const penolakan1 = expect(pemanggil1).rejects.toMatchObject({
      status: 0,
      code: 'request_timeout',
      message: 'Permintaan ke server melewati batas waktu 30 detik. Server mungkin sibuk — coba lagi.',
    });
    await vi.advanceTimersByTimeAsync(20_000);
    await api.webhooks.delete('wh-1');
    const pemanggil2 = api.webhooks.list();
    expect(panggilanGet).toBe(2);

    // t=29,6 dtk bacaan lama selesai basi: bacaan ulang internal
    // hanya bersisa 400 ms dan tidak boleh menggusur entri segar.
    await vi.advanceTimersByTimeAsync(9_600);
    penahan[0](responsJson(200, { items: [{ id: 'wh-1' }] }));
    await vi.advanceTimersByTimeAsync(0);
    expect(panggilanGet).toBe(3);

    // Pemanggil 3 segar mendompleng entri pemanggil 2, bukan
    // bacaan ulang sisa pendek: tidak ada fetch baru dan ia tidak
    // ikut mati saat tenggat asli pemanggil 1 tercapai.
    await vi.advanceTimersByTimeAsync(100);
    const pemanggil3 = api.webhooks.list();
    expect(panggilanGet).toBe(3);
    await vi.advanceTimersByTimeAsync(400);
    await penolakan1;

    penahan[1](responsJson(200, { items: [] }));
    await expect(pemanggil2).resolves.toEqual({ items: [] });
    await expect(pemanggil3).resolves.toEqual({ items: [] });
    expect(panggilanGet).toBe(3);
  });

  it('PR-8 ronde 9: badan macet pada bacaan ulang sisa pendek tetap berlabel 30 detik', async () => {
    vi.useFakeTimers();
    let selesaikanGet: (r: Response) => void = () => {};
    let panggilanGet = 0;
    fetchMock.mockImplementation((_url: string, init: RequestInit) => {
      if ((init.method || 'GET') === 'DELETE') {
        return Promise.resolve(responsJson(200, { status: 'ok' }));
      }
      panggilanGet += 1;
      if (panggilanGet === 1) {
        return new Promise<Response>((resolve) => { selesaikanGet = resolve; });
      }
      // Bacaan ulang: header tiba, badan JSON macet sampai abort.
      const res = {
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: () =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => {
              reject(new DOMException('The operation was aborted', 'AbortError'));
            });
          }),
      };
      return Promise.resolve(res as Response);
    });

    const daftar = api.webhooks.list();
    const penolakan = expect(daftar).rejects.toMatchObject({
      status: 0,
      code: 'request_timeout',
      message: 'Permintaan ke server melewati batas waktu 30 detik. Server mungkin sibuk — coba lagi.',
    });
    await vi.advanceTimersByTimeAsync(20_000);
    await api.webhooks.delete('wh-1');
    await vi.advanceTimersByTimeAsync(9_600);
    selesaikanGet(responsJson(200, { items: [{ id: 'wh-1' }] }));
    await vi.advanceTimersByTimeAsync(0);
    expect(panggilanGet).toBe(2);
    await vi.advanceTimersByTimeAsync(400);
    await penolakan;
  });

  it('PR-8 ronde 9: uji model menulis baris requests — daftar requests pra-uji dibaca ulang', async () => {
    const penahan = new Map<string, (r: Response) => void>();
    const panggilanGet = new Map<string, number>();
    fetchMock.mockImplementation((url: string, init: RequestInit) => {
      if ((init.method || 'GET') === 'POST') {
        return Promise.resolve(responsJson(200, { status: 'success', latency_ms: 5 }));
      }
      const n = (panggilanGet.get(url) ?? 0) + 1;
      panggilanGet.set(url, n);
      if (n === 1) {
        return new Promise<Response>((resolve) => { penahan.set(url, resolve); });
      }
      return Promise.resolve(responsJson(200, { items: [{ id: 'req-baru' }] }));
    });

    const permintaan = api.requests.list({});
    const penyedia = api.providers.list();
    await api.providers.testModel('prov-1', 'model-x');
    for (const [url, selesaikan] of penahan) {
      selesaikan(
        url.startsWith('/api/admin/requests')
          ? responsJson(200, { items: [{ id: 'req-lama' }] })
          : responsJson(200, { items: [{ id: 'prov-1' }] }),
      );
    }
    await expect(permintaan).resolves.toEqual({ items: [{ id: 'req-baru' }] });
    await expect(penyedia).resolves.toEqual({ items: [{ id: 'prov-1' }] });
    const urlRequests = [...panggilanGet.keys()].find((u) => u.startsWith('/api/admin/requests'));
    expect(panggilanGet.get(urlRequests as string)).toBe(2);
    expect(panggilanGet.get('/api/admin/upstreams/providers')).toBe(1);
  });

  it('review 6453683757: tulis provider lain ditolak tidak me-replay kuota refresh=true, daftar biasa tetap dibaca ulang', async () => {
    // Kuota refresh=true berkerja ke upstream: replay otomatis
    // oleh mekanisme mutasi gagal menghabiskan panggilan
    // upstream kedua walau tulis provider lain ditolak tanpa
    // mengubah state. Bacaan koleksi biasa pada jendela yang
    // sama tetap dibaca ulang (perlindungan review 6449798751).
    let selesaikanKuota: (r: Response) => void = () => {};
    let selesaikanDaftar: (r: Response) => void = () => {};
    let panggilanKuota = 0;
    let panggilanDaftar = 0;
    fetchMock.mockImplementation((url: string, init: RequestInit) => {
      if ((init.method || 'GET') === 'PUT') {
        return Promise.resolve(
          responsJson(400, {
            error: { code: 'validasi_gagal', message: 'ditolak' },
          }),
        );
      }
      if (url.includes('/quota')) {
        panggilanKuota += 1;
        return new Promise<Response>((resolve) => {
          selesaikanKuota = resolve;
        });
      }
      panggilanDaftar += 1;
      if (panggilanDaftar === 1) {
        return new Promise<Response>((resolve) => {
          selesaikanDaftar = resolve;
        });
      }
      return Promise.resolve(
        responsJson(200, { items: [{ id: 'prov-a' }, { id: 'prov-b' }] }),
      );
    });

    const kuota = api.providers.oauthSessionQuota(
      'prov-a',
      'sesi-1',
      true,
      new AbortController().signal,
    );
    const daftar = api.providers.list();
    await expect(
      api.providers.update('prov-b', { name: 'ditolak' }),
    ).rejects.toMatchObject({ status: 400 });

    selesaikanKuota(responsJson(200, { status: 'ok', groups: [] }));
    selesaikanDaftar(responsJson(200, { items: [{ id: 'prov-a' }] }));
    await expect(kuota).resolves.toMatchObject({ status: 'ok' });
    // Daftar pra-mutasi dibaca ulang; kuota tidak di-replay.
    await expect(daftar).resolves.toEqual({
      items: [{ id: 'prov-a' }, { id: 'prov-b' }],
    });
    expect(panggilanKuota).toBe(1);
    expect(panggilanDaftar).toBe(2);
  });

  it('review 6454452066: mutasi sukses me-replay kuota kedua varian; mutasi gagal tidak me-replay refresh=false', async () => {
    // State terbukti berubah oleh mutasi sukses: kuota
    // pra-mutasi dibaca ulang sekali pada kedua varian.
    // Review 6454452066: refresh=false pun bisa memanggil
    // upstream (cache kosong, hasil gagal tak tersimpan),
    // jadi mutasi gagal tidak me-replay varian itu juga —
    // sama seperti refresh=true (review 6453683757).
    const penahanKuota: Array<(r: Response) => void> = [];
    let putSukses = true;
    fetchMock.mockImplementation((url: string, init: RequestInit) => {
      if ((init.method || 'GET') === 'PUT') {
        return Promise.resolve(
          putSukses
            ? responsJson(200, { id: 'prov-b' })
            : responsJson(400, {
                error: { code: 'validasi_gagal', message: 'ditolak' },
              }),
        );
      }
      return new Promise<Response>((resolve) => {
        penahanKuota.push(resolve);
      });
    });

    const kuotaRefresh = api.providers.oauthSessionQuota(
      'prov-a',
      'sesi-1',
      true,
      new AbortController().signal,
    );
    await api.providers.update('prov-b', { name: 'baru' });
    penahanKuota[0](responsJson(200, { status: 'lama', groups: [] }));
    await vi.waitFor(() => expect(penahanKuota).toHaveLength(2));
    penahanKuota[1](responsJson(200, { status: 'baru', groups: [] }));
    await expect(kuotaRefresh).resolves.toMatchObject({ status: 'baru' });

    putSukses = false;
    const kuotaCache = api.providers.oauthSessionQuota(
      'prov-a',
      'sesi-1',
      false,
      new AbortController().signal,
    );
    await expect(
      api.providers.update('prov-b', { name: 'ditolak' }),
    ).rejects.toMatchObject({ status: 400 });
    penahanKuota[2](responsJson(200, { status: 'lama', groups: [] }));
    // Tanpa replay otomatis: hasil asal diteruskan, tidak ada
    // panggilan kuota kedua untuk mutasi yang ditolak itu.
    await expect(kuotaCache).resolves.toMatchObject({ status: 'lama' });
    expect(penahanKuota).toHaveLength(3);

    // Mutasi sukses tetap me-replay refresh=false sekali.
    putSukses = true;
    const kuotaCacheSukses = api.providers.oauthSessionQuota(
      'prov-a',
      'sesi-1',
      false,
      new AbortController().signal,
    );
    await api.providers.update('prov-b', { name: 'baru' });
    penahanKuota[3](responsJson(200, { status: 'lama', groups: [] }));
    await vi.waitFor(() => expect(penahanKuota).toHaveLength(5));
    penahanKuota[4](responsJson(200, { status: 'baru', groups: [] }));
    await expect(kuotaCacheSukses).resolves.toMatchObject({
      status: 'baru',
    });
  });

  it('review 6454452066: dedup kuota refresh=false pra-mutasi gagal tidak dipakai ulang, tanpa replay otomatis', async () => {
    // Sapuan jalur dedup (tanpa signal) untuk varian
    // refresh=false: pemanggil eksplisit baru sesudah mutasi
    // gagal fetch sendiri, pemanggil lama tidak di-replay —
    // total tepat dua fetch untuk dua pemanggil.
    const penahanKuota: Array<(r: Response) => void> = [];
    fetchMock.mockImplementation((_url: string, init: RequestInit) => {
      if ((init.method || 'GET') === 'PUT') {
        return Promise.reject(new TypeError('respons hilang'));
      }
      return new Promise<Response>((resolve) => {
        penahanKuota.push(resolve);
      });
    });

    const lama = api.providers.oauthSessionQuota('prov-a', 'sesi-1', false);
    await expect(
      api.providers.update('prov-b', { name: 'baru' }),
    ).rejects.toMatchObject({ code: 'network_error' });
    const baru = api.providers.oauthSessionQuota('prov-a', 'sesi-1', false);
    expect(penahanKuota).toHaveLength(2);

    penahanKuota[0](responsJson(200, { status: 'lama', groups: [] }));
    penahanKuota[1](responsJson(200, { status: 'baru', groups: [] }));
    await expect(lama).resolves.toMatchObject({ status: 'lama' });
    await expect(baru).resolves.toMatchObject({ status: 'baru' });
    expect(penahanKuota).toHaveLength(2);
  });

  it('review 6453683757: dedup kuota pra-mutasi gagal tidak dipakai ulang pemanggil berikutnya, tanpa replay otomatis', async () => {
    // Perlindungan dedup ronde sebelumnya dipertahankan:
    // pemanggil eksplisit baru sesudah mutasi gagal fetch
    // sendiri (tidak meminjam promise pra-mutasi), sedangkan
    // pemanggil lama tidak di-replay otomatis — total tepat
    // dua fetch untuk dua pemanggil.
    const penahanKuota: Array<(r: Response) => void> = [];
    fetchMock.mockImplementation((_url: string, init: RequestInit) => {
      if ((init.method || 'GET') === 'PUT') {
        return Promise.reject(new TypeError('respons hilang'));
      }
      return new Promise<Response>((resolve) => {
        penahanKuota.push(resolve);
      });
    });

    const lama = api.providers.oauthSessionQuota('prov-a', 'sesi-1', true);
    await expect(
      api.providers.update('prov-b', { name: 'baru' }),
    ).rejects.toMatchObject({ code: 'network_error' });
    const baru = api.providers.oauthSessionQuota('prov-a', 'sesi-1', true);
    expect(penahanKuota).toHaveLength(2);

    penahanKuota[0](responsJson(200, { status: 'lama', groups: [] }));
    penahanKuota[1](responsJson(200, { status: 'baru', groups: [] }));
    await expect(lama).resolves.toMatchObject({ status: 'lama' });
    await expect(baru).resolves.toMatchObject({ status: 'baru' });
    expect(penahanKuota).toHaveLength(2);
  });
});

describe('timeout (V-FF-23)', () => {
  it('fetch yang menggantung dibatalkan pada tenggat dan menjadi request_timeout', async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation((_url: string, init: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted', 'AbortError'));
        });
      });
    });
    const janji = api.providers.list();
    const penolakan = expect(janji).rejects.toMatchObject({
      status: 0,
      code: 'request_timeout',
    });
    await vi.advanceTimersByTimeAsync(30_000);
    await penolakan;
  });

  it('PR-8 ronde 7: header tiba tetapi badan macet tetap dibatalkan pada tenggat', async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation((_url: string, init: RequestInit) => {
      // Header langsung tiba; badan JSON tidak pernah selesai
      // sampai signal tenggat membatalkannya.
      const res = {
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: () =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => {
              reject(new DOMException('The operation was aborted', 'AbortError'));
            });
          }),
      };
      return Promise.resolve(res as Response);
    });
    const janji = api.providers.list();
    const penolakan = expect(janji).rejects.toMatchObject({
      status: 0,
      code: 'request_timeout',
    });
    await vi.advanceTimersByTimeAsync(30_000);
    await penolakan;
  });
});

describe('fetchAllPages (V-FF-28)', () => {
  it('kursor yang berputar menghentikan penarikan dengan penanda terpotong', async () => {
    const peringatan = vi.spyOn(console, 'warn').mockImplementation(() => {});
    fetchMock.mockImplementation(() =>
      Promise.resolve(responsJson(200, { items: [{ id: 'x' }], next_cursor: 'kursor-sama' }))
    );
    const hasil = await api.providers.listAll();
    expect(hasil.terpotong).toBe(true);
    expect(hasil.items).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(peringatan).toHaveBeenCalled();
    peringatan.mockRestore();
  });

  it('rantai kursor normal selesai tanpa penanda terpotong', async () => {
    fetchMock
      .mockResolvedValueOnce(responsJson(200, { items: [{ id: '1' }], next_cursor: 'c2' }))
      .mockResolvedValueOnce(responsJson(200, { items: [{ id: '2' }] }));
    const hasil = await api.providers.listAll();
    expect(hasil.terpotong).toBeUndefined();
    expect(hasil.items).toHaveLength(2);
  });
});

describe('ApiError tetap terbawa untuk kegagalan jaringan', () => {
  it('fetch menolak menjadi network_error', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(api.providers.list()).rejects.toBeInstanceOf(ApiError);
    await expect(api.providers.list()).rejects.toMatchObject({ code: 'network_error' });
  });
});

describe('kontrak metode rute (B-223)', () => {
  it('setProviders memakai POST — satu-satunya metode yang didaftarkan backend untuk rute providers aturan', async () => {
    fetchMock.mockResolvedValue(responsJson(200, { id: 'aturan-1' }));
    await api.routing.setProviders('aturan-1', {
      provider_ids: ['prov-1', 'prov-2'],
      weights: { 'prov-1': 70, 'prov-2': 30 },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/api/admin/gateway/routing-rules/aturan-1/providers');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      provider_ids: ['prov-1', 'prov-2'],
      weights: { 'prov-1': 70, 'prov-2': 30 },
    });
  });
});

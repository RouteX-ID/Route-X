import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { Webhooks } from './Webhooks';
import { ToastProvider } from '../context/ToastContext';
import type { Webhook, WebhookDelivery } from '../types';

// B-452: muatan ULANG riwayat pengiriman yang gagal tidak boleh
// meninggalkan daftar basi tanpa penanda — banner kesegaran wajib
// tampil di atas daftar lama.

const WH: Webhook = {
  id: 'wh-1',
  name: 'Webhook Uji',
  url: 'https://example.com/hook',
  events: ['*'],
  masked_hint: '****abcd',
  enabled: true,
  max_retries: 3,
  timeout_ms: 5000,
  consecutive_failures: 0,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

const DELIVERY: WebhookDelivery = {
  id: 1,
  webhook_id: 'wh-1',
  event: 'request.completed',
  status: 'delivered',
  attempt_count: 1,
  next_attempt_at: new Date().toISOString(),
  response_status_code: 200,
  created_at: new Date().toISOString(),
};

const mockList = vi.fn(async () => ({ items: [WH] as Webhook[] }));
const mockDeliveries = vi.fn();
const mockTest = vi.fn(async (_id: string) => ({ status: 'success', duration_ms: 12 }));
const mockToggle = vi.fn(async (_id: string, _enabled: boolean) => ({}));
const mockDelete = vi.fn(async (_id: string) => ({}));

vi.mock('../api/client', () => ({
  // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
  // binding yang hilang di factory mock melempar saat diakses kode bersama.
  ApiError: class ApiError extends Error {
    status: number;
    code: string;
    constructor(status: number, code: string, message: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  },
  setCsrfToken: vi.fn(),
  getCsrfToken: vi.fn(() => ''),
  api: {
    webhooks: {
      list: () => mockList(),
      getDeliveries: (id: string) => mockDeliveries(id),
      test: (id: string) => mockTest(id),
      create: async () => ({}),
      toggle: (id: string, enabled: boolean) => mockToggle(id, enabled),
      delete: (id: string) => mockDelete(id),
      getDelivery: async () => DELIVERY,
    },
  },
}));

describe('Webhooks — muatan ulang riwayat gagal (B-452)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [WH] });
    mockTest.mockResolvedValue({ status: 'success', duration_ms: 12 });
  });

  it('daftar lama tetap tampil DENGAN penanda basi sesudah muatan ulang gagal', async () => {
    mockDeliveries
      .mockResolvedValueOnce({ items: [DELIVERY] })
      .mockRejectedValueOnce(new Error('jaringan putus'));
    render(
      <ToastProvider>
        <Webhooks />
      </ToastProvider>
    );

    // Buka drawer riwayat lewat kartu webhook.
    fireEvent.click(await screen.findByRole('button', { name: /Riwayat pengiriman webhook/ })); // B-1901 tombol eksplisit
    expect(await screen.findByText('request.completed')).toBeInTheDocument();
    expect(screen.queryByText(/mungkin basi/)).toBeNull();

    // Picu muatan ulang lewat tombol Test pada kartu yang sama.
    fireEvent.click(screen.getByRole('button', { name: /^uji$/i }));

    expect(await screen.findByText(/Riwayat di bawah mungkin basi/)).toBeInTheDocument();
    // Daftar lama masih ada — kini berpenanda, bukan seolah terkini.
    expect(screen.getByText('request.completed')).toBeInTheDocument();
  });
});

describe('Webhooks — pola baku galat halaman (B04)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTest.mockResolvedValue({ status: 'success', duration_ms: 12 });
  });

  it('galat awal: PageHeader + QueryError sebaris tetap tampil, tanpa klaim kosong', async () => {
    mockList.mockRejectedValueOnce(new Error('server webhook tidak terjangkau'));
    render(
      <ToastProvider>
        <Webhooks />
      </ToastProvider>
    );
    expect(await screen.findByText('Data gagal dimuat')).toBeInTheDocument();
    expect(screen.getByText(/server webhook tidak terjangkau/)).toBeInTheDocument();
    // Kepala halaman tidak ikut hilang (bukan layar-penuh galat).
    expect(screen.getByRole('button', { name: /Buat Webhook/ })).toBeInTheDocument();
    expect(screen.getByText('Daftar webhook belum dapat dimuat.')).toBeInTheDocument();
    expect(screen.queryByText('Belum Ada Webhook Terkonfigurasi')).toBeNull();
  });

  it('muat ulang gagal: daftar lama tetap tampil dengan penanda data terakhir', async () => {
    mockList
      .mockResolvedValueOnce({ items: [WH] })
      .mockRejectedValueOnce(new Error('jaringan putus'));
    render(
      <ToastProvider>
        <Webhooks />
      </ToastProvider>
    );
    expect(await screen.findByText('Webhook Uji')).toBeInTheDocument();
    // Toggle memicu loadWebhooks ulang — kali ini gagal.
    fireEvent.click(
      screen.getByRole('button', { name: 'Webhook Webhook Uji' })
    );
    expect(
      await screen.findByText(/data terakhir yang berhasil dimuat/)
    ).toBeInTheDocument();
    expect(screen.getByText('Data gagal dimuat')).toBeInTheDocument();
    // Daftar lama tidak di-unmount.
    expect(screen.getByText('Webhook Uji')).toBeInTheDocument();
  });
});

// B-831: judul grup langganan event pada formulir buat webhook
// adalah judul grup centang, bukan <label> satu kontrol — dirender
// sebagai <span> berkelas identik (preseden MR-4).
// B-869: teksnya kini "Langganan Peristiwa" (Indonesia-primer).
describe('Webhooks — judul grup Langganan Peristiwa (B-831, B-869)', () => {
  it('judul grup dirender sebagai SPAN, bukan LABEL', async () => {
    render(
      <ToastProvider>
        <Webhooks />
      </ToastProvider>
    );
    fireEvent.click(await screen.findByRole('button', { name: /Buat Webhook/ }));
    const judul = await screen.findByText('Langganan Peristiwa');
    expect(judul.tagName).toBe('SPAN');
  });
});

// B-819: ikon Plus pada tombol primer keadaan-kosong tidak boleh
// membawa text-black (terbukti dari render: ikon hitam di atas biru);
// ikon mewarisi text-white tombol.
describe('Webhooks — ikon tombol keadaan kosong (B-819)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [] });
    mockTest.mockResolvedValue({ status: 'success', duration_ms: 12 });
  });

  it('ikon pada "Buat Webhook Pertama" tanpa text-black dan tombol ber-text-white', async () => {
    render(
      <ToastProvider>
        <Webhooks />
      </ToastProvider>
    );
    const tombol = await screen.findByRole('button', { name: 'Buat Webhook Pertama' });
    expect(tombol.className).toContain('text-white');
    const svg = tombol.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg!.getAttribute('class') ?? '').not.toContain('text-black');
  });
});

// B-861 (Putaran Bersih UI/UX #5): tombol alih secret formulir webhook
// adalah satu dari tiga sakelar rahasia teks yang membuang garis
// fokus tanpa pengganti (focus:outline-none telanjang) — satu-satunya
// kelas tombol yang tak terjangkau keyboard secara terlihat. Pola
// saudara sefungsi (Login/ChangePassword): cincin focus-visible.
// B-878 (Putaran Bersih UI/UX #7): baris webhook adalah satu-satunya
// pemanggil openWebhookDeliveries tetapi dulu div onClick polos —
// tak terjangkau keyboard. Pola RequestTableRow: role button +
// tabIndex 0 + aria-label + Enter/Spasi dengan PENJAGA TARGET
// (e.target === e.currentTarget) agar tombol bersarang (toggle,
// Test, Hapus) tidak ikut memicu baris.
describe('Webhooks — riwayat via tombol eksplisit (B-1901, supersesi B-878)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [WH] });
    mockDeliveries.mockResolvedValue({ items: [] });
    mockTest.mockResolvedValue({ status: 'success', duration_ms: 12 });
  });

  it('kartu bukan role=button bersarang; tombol Riwayat membuka riwayat', async () => {
    render(
      <ToastProvider>
        <Webhooks />
      </ToastProvider>
    );
    const tombol = await screen.findByRole('button', { name: /Riwayat pengiriman webhook/ });
    // Kartu induk tidak interaktif (nested-interactive B-1901).
    expect(tombol.closest('[role="button"]')).toBeNull();
    fireEvent.click(tombol);
    expect(mockDeliveries).toHaveBeenCalledWith('wh-1');
    expect(await screen.findByText('Pengiriman Webhook')).toBeInTheDocument();
  });

  it('B-1701: kartu adalah panel samar per entitas', async () => {
    render(
      <ToastProvider>
        <Webhooks />
      </ToastProvider>
    );
    const tombol = await screen.findByRole('button', { name: /Riwayat pengiriman webhook/ });
    const kartu = tombol.closest('.rounded-xl');
    expect(kartu?.className).toContain('bg-bg-surface-1/40');
    expect(kartu?.className).toContain('border-border/60');
    expect(kartu?.className).toContain('p-3');
    expect(kartu?.className).toContain('sm:p-5');
    expect(kartu?.parentElement?.className).toContain('space-y-4');
  });
});

// B-1703: sakelar kartu webhook terukur 36×36px di ponsel 390px
// (Verifikasi Live PR #29, dikonfirmasi ulang PR #31) — lantai
// DS-10 Opsi A 44px berlaku untuk kontrol utama. Pola korpus:
// min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px]
// (tombol ikon CredentialsTab; Button sm: min-h-[44px]
// sm:min-h-[30px]). jsdom tidak menghitung gaya Tailwind, jadi
// bukti berupa kelas yang dirender (preseden B-819).
describe('Webhooks — sakelar kartu 44px di ponsel (B-1703)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [WH] });
    mockTest.mockResolvedValue({ status: 'success', duration_ms: 12 });
  });

  it('sakelar punya lantai sentuh 44px di ponsel, 36px tetap di desktop', async () => {
    render(
      <ToastProvider>
        <Webhooks />
      </ToastProvider>
    );
    const toggle = await screen.findByRole('button', {
      name: 'Webhook Webhook Uji',
    });
    // PR-8 ronde 2 (Blacksmith P3): label stabil, keadaan lewat
    // aria-pressed — bukan label aksi yang berubah.
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    const kelas = toggle.className.split(/\s+/);
    // Lantai 44px di ponsel (tanpa prefiks sm:).
    expect(kelas).toContain('min-h-[44px]');
    expect(kelas).toContain('min-w-[44px]');
    // Ukuran desktop tidak berubah: 36px di balik sm:.
    expect(kelas).toContain('sm:min-h-[36px]');
    expect(kelas).toContain('sm:min-w-[36px]');
    // Tidak ada lagi lantai 36px tanpa prefiks (keadaan lama).
    expect(kelas).not.toContain('min-h-[36px]');
    expect(kelas).not.toContain('min-w-[36px]');
  });

  // Neon ronde 1 PR #34: kepala kartu tanpa gap + pembungkus sakelar
  // tanpa shrink-0 — setelah sakelar melebar 8px di ponsel, teks/URL
  // panjang kolom kiri dapat menempel 0px ke tepi sakelar.
  it('kepala kartu punya celah dan pembungkus sakelar tidak menyusut', async () => {
    render(
      <ToastProvider>
        <Webhooks />
      </ToastProvider>
    );
    const toggle = await screen.findByRole('button', {
      name: 'Webhook Webhook Uji',
    });
    const pembungkus = toggle.parentElement;
    expect(pembungkus?.className.split(/\s+/)).toContain('shrink-0');
    const kepala = pembungkus?.parentElement;
    expect(kepala?.className.split(/\s+/)).toContain('gap-2');
  });
});

describe('Webhooks — judul detail pengiriman Indonesia-primer (B-883)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [WH] });
    mockDeliveries.mockResolvedValue({ items: [DELIVERY] });
  });

  it('modal detail pengiriman memakai judul "Respons / Galat"', async () => {
    render(
      <ToastProvider>
        <Webhooks />
      </ToastProvider>
    );
    fireEvent.click(await screen.findByRole('button', { name: /Riwayat pengiriman webhook/ })); // B-1901 tombol eksplisit
    const tombolDetail = await screen.findByRole('button', {
      name: 'Lihat detail pengiriman request.completed',
    });
    fireEvent.click(tombolDetail);
    expect(
      await screen.findByRole('heading', { name: 'Respons / Galat' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Response / Error' })).not.toBeInTheDocument();
  });
});

describe('Webhooks — fokus terlihat sakelar secret (B-861)', () => {
  it('tombol alih secret membawa cincin focus-visible pola saudara', async () => {
    render(
      <ToastProvider>
        <Webhooks />
      </ToastProvider>
    );
    fireEvent.click(await screen.findByRole('button', { name: /Buat Webhook/ }));
    const tombol = await screen.findByRole('button', { name: 'Tampilkan rahasia webhook' });
    expect(tombol).toHaveClass('focus-visible:ring-2', 'focus-visible:ring-accent');
  });
});

// B-1697 (sapuan polesan, menggantikan P46): placeholder field secret
// dulu menyebut nama header "X-RouteX-Signature" — nama header dipakai
// sebagai petunjuk nilai rahasia, menyesatkan operator yang mengetik
// secret (ia bisa mengetik nama header itu sebagai secret). Kini
// placeholder memberi contoh nilai secret itu sendiri (awalan whsec_,
// pola server, konvensi penanda GANTI_... — bukan nilai siap pakai).
// Nama header tetap terkunci di backend (Grup 7–9) dan
// tidak lagi tampil di UI webhook.
describe('Webhooks — placeholder secret memberi contoh nilai, bukan nama header (B-1697)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [WH] });
  });

  it('placeholder wh-secret memuat contoh nilai whsec_ berpenanda GANTI_, bukan nama header', async () => {
    render(
      <ToastProvider>
        <Webhooks />
      </ToastProvider>
    );

    fireEvent.click(await screen.findByRole('button', { name: /Buat Webhook/ }));

    const input = await screen.findByLabelText(/^Rahasia/);
    const placeholder = input.getAttribute('placeholder') ?? '';
    expect(placeholder).toContain('whsec_');
    expect(placeholder).toContain('GANTI_');
    expect(placeholder).not.toContain('X-RouteX-Signature');
    expect(placeholder).not.toContain('X-Webhook-Signature');
    expect(document.body.textContent ?? '').not.toContain('X-Webhook-Signature');
    expect(document.body.textContent ?? '').not.toContain('X-RouteX-Signature');
  });
});

// B-1696 (sapuan polesan): placeholder Nama dulu dikode keras
// "Contoh: Peringatan Slack" untuk semua kind — menyesatkan saat kind
// lain dipilih. Kini contoh nama mengikuti kind terpilih, sejajar pola
// placeholder URL per-kind di formulir yang sama.
describe('Webhooks — placeholder Nama mengikuti kind terpilih (B-1696)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [WH] });
  });

  it('tiap kind memakai contoh namanya sendiri', async () => {
    render(
      <ToastProvider>
        <Webhooks />
      </ToastProvider>
    );

    fireEvent.click(await screen.findByRole('button', { name: /Buat Webhook/ }));
    const nama = await screen.findByLabelText(/^Nama/);

    // Bawaan kind Umum.
    expect(nama.getAttribute('placeholder')).toBe('Contoh: Peringatan Umum');

    fireEvent.click(screen.getByRole('radio', { name: 'Pilih tujuan Discord' }));
    expect(nama.getAttribute('placeholder')).toBe('Contoh: Peringatan Discord');

    fireEvent.click(screen.getByRole('radio', { name: 'Pilih tujuan Telegram' }));
    expect(nama.getAttribute('placeholder')).toBe('Contoh: Peringatan Telegram');

    fireEvent.click(screen.getByRole('radio', { name: 'Pilih tujuan Slack' }));
    expect(nama.getAttribute('placeholder')).toBe('Contoh: Peringatan Slack');
  });
});

// B-908 (Putaran Bersih UI/UX #12): label "Rahasia *" berasterisk dan
// validasi menolak secret kosong, tetapi input wh-secret tanpa
// `required` — sementara dua saudara seformulirnya (wh-name, wh-url)
// sama-sama ber-required. Kanal programatik wajib menyamai penanda
// visual + validasinya agar teknologi bantu membaca kewajiban yang
// sama.
describe('Webhooks — input secret wajib ber-required (B-908)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [WH] });
  });

  it('wh-secret ber-required menyamai wh-name dan wh-url', async () => {
    render(
      <ToastProvider>
        <Webhooks />
      </ToastProvider>
    );

    fireEvent.click(await screen.findByRole('button', { name: /Buat Webhook/ }));

    expect(await screen.findByLabelText(/^Rahasia/)).toBeRequired();
    expect(screen.getByLabelText(/^Nama/)).toBeRequired();
    expect(screen.getByLabelText(/^URL Endpoint/)).toBeRequired();
  });
});

// B-942 (Putaran Bersih UI/UX #16): validasi nama/URL/secret form buat
// webhook wajib tampil sebagai galat inline GalatField terasosiasi ke
// field-nya (pola B-812) — bukan toast saja. Pesan persis pesan toast lama.
describe('Webhooks — galat inline form buat webhook (B-942)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [WH] });
  });

  it('nama kosong → galat inline terhubung ke wh-name; URL tidak valid → wh-url; secret kosong → wh-secret', async () => {
    render(
      <ToastProvider>
        <Webhooks />
      </ToastProvider>
    );

    fireEvent.click(await screen.findByRole('button', { name: /Buat Webhook/ }));
    const nama = await screen.findByLabelText(/^Nama/);
    const url = screen.getByLabelText(/^URL Endpoint/);
    const secret = screen.getByLabelText(/^Rahasia/);

    // Nama kosong.
    fireEvent.click(screen.getByRole('button', { name: /Simpan Webhook/ }));
    const galatNama = await screen.findByText('Nama webhook wajib diisi.');
    expect(galatNama.id).toBe('wh-name-galat');
    expect(galatNama).toHaveAttribute('role', 'alert');
    expect(nama).toHaveAttribute('aria-invalid', 'true');
    expect(nama.getAttribute('aria-describedby')).toContain('wh-name-galat');

    // URL tidak valid.
    fireEvent.change(nama, { target: { value: 'Hook Uji' } });
    fireEvent.change(url, { target: { value: 'bukan-url' } });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Webhook/ }));
    const galatUrl = await screen.findByText('URL webhook tidak valid.');
    expect(galatUrl.id).toBe('wh-url-galat');
    expect(galatUrl).toHaveAttribute('role', 'alert');
    expect(url).toHaveAttribute('aria-invalid', 'true');
    expect(url.getAttribute('aria-describedby')).toContain('wh-url-galat');

    // Secret kosong.
    fireEvent.change(url, { target: { value: 'https://example.com/hook' } });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Webhook/ }));
    const galatSecret = await screen.findByText(
      'Rahasia wajib diisi: payload webhook selalu ditandatangani dengan rahasia ini.'
    );
    expect(galatSecret.id).toBe('wh-secret-galat');
    expect(galatSecret).toHaveAttribute('role', 'alert');
    expect(secret).toHaveAttribute('aria-invalid', 'true');
    expect(secret.getAttribute('aria-describedby')).toContain('wh-secret-galat');
  });
});

// B-1673 (putaran review PR #21 butir 4): gerbang CTA header pola
// B-1665 — kosong: hanya "Buat Webhook Pertama"; berisi: header
// "Buat Webhook" tampil.
describe('Webhooks — CTA tunggal pola B-1665 (B-1673)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTest.mockResolvedValue({ status: 'success', duration_ms: 12 });
  });

  it('daftar kosong: header tanpa "Buat Webhook", EmptyState dengan "Buat Webhook Pertama"', async () => {
    mockList.mockResolvedValue({ items: [] });
    render(
      <ToastProvider>
        <Webhooks />
      </ToastProvider>
    );
    expect(
      await screen.findByRole('button', { name: 'Buat Webhook Pertama' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Buat Webhook' })).toBeNull();
  });

  it('daftar berisi: tombol header "Buat Webhook" tampil', async () => {
    mockList.mockResolvedValue({ items: [WH] });
    render(
      <ToastProvider>
        <Webhooks />
      </ToastProvider>
    );
    expect(
      await screen.findByRole('button', { name: 'Buat Webhook' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Buat Webhook Pertama' })).toBeNull();
  });
});

// B-1700: bila langganan event `*` aktif, kartu webhook hanya
// menampilkan chip `*` — chip event individual yang redundan
// disembunyikan. Tanpa `*`, semua chip tampil seperti biasa.
describe('Webhooks — chip event kartu saat `*` aktif (B-1700)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTest.mockResolvedValue({ status: 'success', duration_ms: 12 });
  });

  const renderDaftar = async (items: Webhook[]) => {
    mockList.mockResolvedValue({ items });
    render(
      <ToastProvider>
        <Webhooks />
      </ToastProvider>
    );
    await screen.findByText('Webhook Uji');
  };

  it('`*` + event individual: hanya SATU chip `*`, chip individual hilang', async () => {
    await renderDaftar([
      { ...WH, events: ['*', 'request.completed', 'request.failed'] },
    ]);
    expect(screen.getAllByText('*')).toHaveLength(1);
    expect(screen.queryByText('request.completed')).toBeNull();
    expect(screen.queryByText('request.failed')).toBeNull();
  });

  it('hanya `*`: SATU chip `*`', async () => {
    await renderDaftar([{ ...WH, events: ['*'] }]);
    expect(screen.getAllByText('*')).toHaveLength(1);
  });

  it('tanpa `*`: semua chip event individual tampil', async () => {
    await renderDaftar([
      { ...WH, events: ['request.completed', 'request.failed'] },
    ]);
    expect(screen.queryByText('*')).toBeNull();
    expect(screen.getByText('request.completed')).toBeInTheDocument();
    expect(screen.getByText('request.failed')).toBeInTheDocument();
  });

  it('tanpa langganan: teks "Semua Peristiwa", tanpa chip', async () => {
    await renderDaftar([{ ...WH, events: [] }]);
    expect(screen.getByText('Semua Peristiwa')).toBeInTheDocument();
    expect(screen.queryByText('*')).toBeNull();
  });
});

// PR-8 ronde 3 (sensus pola Users): refresh sesudah toggle
// tertunda — Ubah dari baris basi menyalin formulir pra-simpan
// (payload utuh membatalkan simpan pertama) dan toggle kedua
// atas enabled lama membatalkan toggle pertama.
describe('Webhooks — kunci refresh sesudah toggle (PR-8 ronde 3)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [WH] });
    mockToggle.mockResolvedValue({});
  });

  it('respons daftar tertunda → Ubah + toggle nonaktif, klik ditolak, lepas sesudah refresh', async () => {
    render(
      <ToastProvider>
        <Webhooks />
      </ToastProvider>,
    );
    const tombolToggle = await screen.findByRole('button', { name: 'Webhook Webhook Uji' });
    expect(screen.getByRole('button', { name: 'Ubah' })).not.toBeDisabled();

    let selesaikan!: (v: { items: Webhook[] }) => void;
    mockList.mockImplementationOnce(
      () => new Promise<{ items: Webhook[] }>((r) => { selesaikan = r; }),
    );
    fireEvent.click(tombolToggle);
    await vi.waitFor(() => expect(mockToggle).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Ubah' })).toBeDisabled());
    expect(screen.getByRole('button', { name: 'Webhook Webhook Uji' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Ubah' }));
    fireEvent.click(screen.getByRole('button', { name: 'Webhook Webhook Uji' }));
    expect(screen.queryByText('Ubah Webhook')).toBeNull();
    expect(mockToggle).toHaveBeenCalledTimes(1);

    selesaikan({ items: [{ ...WH, enabled: false }] });
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Ubah' })).not.toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: 'Ubah' }));
    expect(await screen.findByText('Ubah Webhook')).toBeInTheDocument();
  });
});

// PR8-R4-1 (Neon ronde 4): sesudah DELETE pertama selesai
// kunci per-item lepas sementara refresh daftar tertunda —
// Hapus atas kartu basi yang sama menerbitkan DELETE kedua.
describe('Webhooks — kunci refresh sesudah hapus (PR8-R4-1)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockToggle.mockResolvedValue({});
    mockDelete.mockResolvedValue({});
  });

  it('respons daftar tertunda sesudah DELETE → Hapus nonaktif, klik kedua ditolak, DELETE tepat 1x, lepas sesudah refresh', async () => {
    const WH2: Webhook = { ...WH, id: 'wh-2', name: 'Webhook Kedua' };
    mockList.mockResolvedValue({ items: [WH, WH2] });
    render(
      <ToastProvider>
        <Webhooks />
      </ToastProvider>,
    );
    const tombolHapus = await screen.findAllByRole('button', { name: 'Hapus' });
    expect(tombolHapus).toHaveLength(2);
    expect(tombolHapus[0]).not.toBeDisabled();

    let selesaikan!: (v: { items: Webhook[] }) => void;
    mockList.mockImplementationOnce(
      () => new Promise<{ items: Webhook[] }>((r) => { selesaikan = r; }),
    );
    fireEvent.click(tombolHapus[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Ya, Hapus' }));
    await vi.waitFor(() => expect(mockDelete).toHaveBeenCalledTimes(1));
    expect(mockDelete).toHaveBeenCalledWith('wh-1');

    // Refresh tertunda: kartu basi masih tampil, Hapus terkunci.
    await vi.waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Hapus' })[0]).toBeDisabled(),
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Hapus' })[0]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Hapus' })[1]);
    expect(screen.queryByRole('button', { name: 'Ya, Hapus' })).toBeNull();
    expect(mockDelete).toHaveBeenCalledTimes(1);

    selesaikan({ items: [WH2] });
    await vi.waitFor(() =>
      expect(screen.getByRole('button', { name: 'Hapus' })).not.toBeDisabled(),
    );
    expect(screen.queryByText('Webhook Uji')).toBeNull();
    expect(mockDelete).toHaveBeenCalledTimes(1);
  });

  it('PR-8 ronde 5: respons muatan lebih lama yang selesai sesudah muatan terbaru diabaikan — webhook terhapus tidak muncul lagi', async () => {
    const WH2: Webhook = { ...WH, id: 'wh-2', name: 'Webhook Kedua' };
    mockList.mockResolvedValue({ items: [WH, WH2] });
    render(
      <ToastProvider>
        <Webhooks />
      </ToastProvider>,
    );
    expect(await screen.findAllByRole('button', { name: 'Hapus' })).toHaveLength(2);

    // Toggle webhook kedua tertunda di server.
    let selesaikanToggle!: (v: Record<string, never>) => void;
    mockToggle.mockImplementationOnce(
      () => new Promise<Record<string, never>>((r) => { selesaikanToggle = r; }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Webhook Webhook Kedua' }));
    await vi.waitFor(() => expect(mockToggle).toHaveBeenCalledTimes(1));

    // Hapus webhook pertama; refresh pasca-hapus (muatan lama)
    // ditahan membawa daftar pra-hapus.
    let selesaikanMuatLama!: (v: { items: Webhook[] }) => void;
    mockList.mockImplementationOnce(
      () => new Promise<{ items: Webhook[] }>((r) => { selesaikanMuatLama = r; }),
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Hapus' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Ya, Hapus' }));
    await vi.waitFor(() => expect(mockDelete).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(mockList).toHaveBeenCalledTimes(2));

    // Toggle selesai → refresh-nya (muatan terbaru) segar tanpa wh-1.
    mockList.mockResolvedValueOnce({ items: [{ ...WH2, enabled: false }] });
    await act(async () => { selesaikanToggle({}); });
    await vi.waitFor(() => expect(screen.queryByText('Webhook Uji')).toBeNull());

    // Muatan lama akhirnya selesai membawa wh-1 lagi: diabaikan.
    await act(async () => { selesaikanMuatLama({ items: [WH, WH2] }); });
    expect(screen.queryByText('Webhook Uji')).toBeNull();
    expect(screen.getByText('Webhook Kedua')).toBeInTheDocument();
    expect(mockDelete).toHaveBeenCalledTimes(1);
  });
});

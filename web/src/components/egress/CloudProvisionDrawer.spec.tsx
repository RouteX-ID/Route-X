import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { CloudProvisionDrawer } from './CloudProvisionDrawer';
import { api } from '../../api/client';
import type { EgressPool } from '../../types';

vi.mock('../../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../../test/mock-bersama');
  return { useToast: buatUseToastMock() };
});

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../../test/mock-bersama');
  return { FocusTrap: Passthrough, default: Passthrough };
});

vi.mock('../../api/client', () => ({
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
    egress: {
      provisionCloudflare: vi.fn(),
      provisionDeno: vi.fn(),
    },
  },
}));

// B-840 (lanjutan pola GalatField B-812): banner galat drawer ini kini
// komponen GalatField ber-id, dan field penyebab galat validasi
// (Account ID / API Token / Deno Token) membawanya lewat
// aria-invalid + aria-describedby. Kirim formulir lewat fireEvent.submit
// agar handler validasi komponen yang berjalan (bukan validasi native).

const renderDrawer = () =>
  render(<CloudProvisionDrawer isOpen onClose={vi.fn()} onSuccess={vi.fn()} />);

const formAktif = (): HTMLFormElement => {
  const form = document.querySelector('form');
  if (!form) throw new Error('formulir tidak ditemukan');
  return form as HTMLFormElement;
};

const fieldById = (id: string): HTMLElement => {
  const elemen = document.getElementById(id);
  if (!elemen) throw new Error(`field #${id} tidak ditemukan`);
  return elemen;
};

describe('CloudProvisionDrawer — banner galat terhubung ke field (B-840)', () => {
  it('Account ID kosong: banner ber-id dirujuk field cf-account-id', () => {
    renderDrawer();
    fireEvent.submit(formAktif());
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Cloudflare Account ID wajib diisi.');
    expect(alert.id).not.toBe('');
    const field = fieldById('cf-account-id');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAttribute('aria-describedby', alert.id);
  });

  it('API Token kosong: rujukan pindah ke field cf-api-token saja', () => {
    renderDrawer();
    fireEvent.change(fieldById('cf-account-id'), { target: { value: 'akun-123' } });
    fireEvent.submit(formAktif());
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Cloudflare API Token wajib diisi.');
    expect(fieldById('cf-api-token')).toHaveAttribute('aria-invalid', 'true');
    expect(fieldById('cf-api-token')).toHaveAttribute('aria-describedby', alert.id);
    expect(fieldById('cf-account-id')).not.toHaveAttribute('aria-describedby');
  });

  it('tab Deno: token kosong dirujuk field deno-token', () => {
    renderDrawer();
    fireEvent.click(screen.getByRole('tab', { name: /Deno Deploy Relay/ }));
    fireEvent.submit(formAktif());
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Deno Deploy Access Token wajib diisi.');
    expect(fieldById('deno-token')).toHaveAttribute('aria-invalid', 'true');
    expect(fieldById('deno-token')).toHaveAttribute('aria-describedby', alert.id);
  });
});

// B-847 — kedua formulir drawer ini sebelumnya satu-satunya formulir
// tanpa noValidate (15 formulir lain memakainya, termasuk saudara
// kandung CreateEgressDrawer): field kredensialnya `required`, sehingga
// pada jalur klik/Enter sungguhan validasi native peramban menghentikan
// kirim kosong SEBELUM handler berjalan dan pesan validasi rancangan
// (yang terhubung ke field oleh B-840) tidak pernah tampil — spec
// B-840 di atas lolos hanya karena fireEvent.submit adalah jalur
// programatik yang melewati validasi native. Spec ini memakai jalur
// klik pada tombol submit: jsdom menerapkan validasi interaktif pada
// klik tombol submit, jadi tanpa noValidate banner tidak akan muncul
// (merah di basis), dengan noValidate handler yang berjalan.
describe('CloudProvisionDrawer — judul drawer Indonesia-primer (B-881)', () => {
  it('judul drawer berbunyi "Sebarkan Otomatis Relay Proksi Cloud"', () => {
    renderDrawer();
    expect(screen.getByText('Sebarkan Otomatis Relay Proksi Cloud')).toBeInTheDocument();
    expect(screen.queryByText('Auto-Deploy Cloud Proxy Relay')).not.toBeInTheDocument();
  });
});

describe('CloudProvisionDrawer — validasi rancangan tampil pada jalur klik sungguhan (B-847)', () => {
  it('Cloudflare: formulir ber-noValidate; klik submit kosong menampilkan pesan rancangan', () => {
    renderDrawer();
    expect(formAktif().noValidate).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Sebarkan & Hubungkan Cloudflare Otomatis/ }));
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Cloudflare Account ID wajib diisi.');
    const field = fieldById('cf-account-id');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAttribute('aria-describedby', alert.id);
  });

  it('Deno: formulir ber-noValidate; klik submit kosong menampilkan pesan rancangan', () => {
    renderDrawer();
    fireEvent.click(screen.getByRole('tab', { name: /Deno Deploy Relay/ }));
    expect(formAktif().noValidate).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Sebarkan & Hubungkan Deno Otomatis/ }));
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Deno Deploy Access Token wajib diisi.');
    const field = fieldById('deno-token');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAttribute('aria-describedby', alert.id);
  });
});

// B-842 — perwakilan kedua kelompok 19 formulir tanpa penjaga handler:
// geometri tombol submit DI DALAM formulir (Button bersama, isLoading)
// — pasangan geometri footer-terasosiasi pada CreateEgressDrawer.spec.
// Konstruksi yang sama mengunci kirim ganda: selama pending tombol
// nonaktif, sehingga klik ulang tidak beraktivasi dan implicit
// submission (Enter) menuju tombol default yang nonaktif tidak
// mengirim formulir (HTML Standard §4.10.22.2 — lihat kepala
// CreateEgressDrawer.spec.tsx). Varian tombol polos `disabled={...}`
// (CredentialsTab, formulir buat setting Settings) berdiri di atas
// aturan HTML yang sama untuk tombol nonaktif.
describe('CloudProvisionDrawer — kirim ganda mustahil selama pending (B-842)', () => {
  it('submit pertama = 1 panggilan; klik-saat-nonaktif + Enter selama pending tetap 1; sukses tepat sekali', async () => {
    type HasilProvision = {
      pool: EgressPool;
      provider_type: string;
      target_url: string;
      already_exist?: boolean;
    };
    let selesaikan!: (value: HasilProvision) => void;
    const janjiTertunda = new Promise<HasilProvision>((res) => {
      selesaikan = res;
    });
    vi.mocked(api.egress.provisionCloudflare).mockReturnValue(janjiTertunda);
    const onSuccess = vi.fn();
    render(<CloudProvisionDrawer isOpen onClose={vi.fn()} onSuccess={onSuccess} />);

    // Tombol ditangkap sebelum submit: selama loading labelnya berganti
    // menjadi pesan progres, jadi kueri nama sesudah submit akan meleset.
    const tombol = screen.getByRole('button', { name: /Sebarkan & Hubungkan Cloudflare Otomatis/ });
    fireEvent.change(fieldById('cf-account-id'), { target: { value: 'akun-123' } });
    fireEvent.change(fieldById('cf-api-token'), { target: { value: 'token-123' } });
    fireEvent.submit(formAktif());
    expect(api.egress.provisionCloudflare).toHaveBeenCalledTimes(1);

    expect(tombol).toBeDisabled();

    fireEvent.click(tombol);
    expect(api.egress.provisionCloudflare).toHaveBeenCalledTimes(1);

    const fieldToken = fieldById('cf-api-token');
    fireEvent.keyDown(fieldToken, { key: 'Enter' });
    fireEvent.keyPress(fieldToken, { key: 'Enter' });
    fireEvent.keyUp(fieldToken, { key: 'Enter' });
    expect(api.egress.provisionCloudflare).toHaveBeenCalledTimes(1);

    await act(async () => {
      selesaikan({
        pool: {} as EgressPool,
        provider_type: 'cloudflare-ai-gateway',
        target_url: 'https://gateway.ai.cloudflare.com/v1/akun-123/gateway',
      });
    });
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(api.egress.provisionCloudflare).toHaveBeenCalledTimes(1);
  });
});

// B-857 (Putaran Bersih UI/UX #5): dua tombol sakelar mata drawer ini
// (token Cloudflare & token Deno) adalah dua-satunya dari 51 tombol
// ikon-saja yang tanpa nama aksesibel — seluruh berkas sebelumnya
// berisi 0 aria-label, melawan 12 situs saudara kelas mata yang
// ber-aria-label dinamis mengikuti state. Ikonnya pun kini aria-hidden.
describe('CloudProvisionDrawer — sakelar mata bernama aksesibel (B-857)', () => {
  it('token Cloudflare: tombol bernama dinamis dan ikon aria-hidden', () => {
    renderDrawer();
    const tombol = screen.getByRole('button', { name: 'Tampilkan token API Cloudflare' });
    expect(tombol.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    fireEvent.click(tombol);
    expect(
      screen.getByRole('button', { name: 'Sembunyikan token API Cloudflare' }),
    ).toBeInTheDocument();
    expect(fieldById('cf-api-token')).toHaveAttribute('type', 'text');
  });

  it('token Deno: tombol bernama dinamis dan ikon aria-hidden', () => {
    renderDrawer();
    fireEvent.click(screen.getByRole('tab', { name: /Deno Deploy Relay/ }));
    const tombol = screen.getByRole('button', { name: 'Tampilkan token Deno' });
    expect(tombol.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    fireEvent.click(tombol);
    expect(screen.getByRole('button', { name: 'Sembunyikan token Deno' })).toBeInTheDocument();
    expect(fieldById('deno-token')).toHaveAttribute('type', 'text');
  });
});

describe('CloudProvisionDrawer — judul URL hasil bukan label ke <code> (B-940)', () => {
  it('tampilan sukses: "URL Endpoint Proksi:" adalah <span>, bukan <label htmlFor> ke elemen code bukan-labelable', async () => {
    vi.mocked(api.egress.provisionCloudflare).mockResolvedValue({
      pool: { name: 'Pool Uji' } as EgressPool,
      provider_type: 'cloudflare-ai-gateway',
      target_url: 'https://gateway.contoh/v1',
    });
    renderDrawer();
    fireEvent.change(fieldById('cf-account-id'), { target: { value: 'akun-123' } });
    fireEvent.change(fieldById('cf-api-token'), { target: { value: 'token-123' } });
    fireEvent.submit(formAktif());
    const judul = await screen.findByText('URL Endpoint Proksi:');
    expect(judul.tagName).not.toBe('LABEL');
    expect(judul.tagName).toBe('SPAN');
    expect(document.querySelector('label[for="cloud-success-url"]')).toBeNull();
    expect(fieldById('cloud-success-url').tagName).toBe('CODE');
    vi.mocked(api.egress.provisionCloudflare).mockClear();
  });
});

// B-1876: tab drawer Cloud pola tablist baku repo — role=tab +
// aria-selected berganti + tabpanel terhubung id timbal-balik.
describe('CloudProvisionDrawer — tablist penyedia relay (B-1876)', () => {
  it('kedua tab ber-role tab, aria-selected berganti, panel terhubung', () => {
    renderDrawer();
    const tabCf = screen.getByRole('tab', { name: /Cloudflare AI Gateway/ });
    const tabDeno = screen.getByRole('tab', { name: /Deno Deploy Relay/ });
    expect(screen.getByRole('tablist', { name: 'Penyedia Relay Cloud' })).toBeInTheDocument();
    expect(tabCf).toHaveAttribute('aria-selected', 'true');
    expect(tabDeno).toHaveAttribute('aria-selected', 'false');
    expect(tabCf).toHaveAttribute('aria-controls', 'cloud-tabpanel-cloudflare');
    const panelCf = screen.getByRole('tabpanel');
    expect(panelCf).toHaveAttribute('id', 'cloud-tabpanel-cloudflare');
    expect(panelCf).toHaveAttribute('aria-labelledby', 'cloud-tab-cloudflare');
    fireEvent.click(tabDeno);
    expect(tabDeno).toHaveAttribute('aria-selected', 'true');
    expect(tabCf).toHaveAttribute('aria-selected', 'false');
    const panelDeno = screen.getByRole('tabpanel');
    expect(panelDeno).toHaveAttribute('id', 'cloud-tabpanel-deno');
    expect(panelDeno).toHaveAttribute('aria-labelledby', 'cloud-tab-deno');
  });
});

// Blacksmith #168 ronde 2 temuan 6: kalimat instruksi sukses utuh
// hasil render (bukan potongan sumber/kamus terpisah), dua bahasa.
describe('CloudProvisionDrawer — instruksi langkah selanjutnya utuh (PR-I4)', () => {
  const jalankanSukses = async () => {
    vi.mocked(api.egress.provisionCloudflare).mockResolvedValue({
      pool: { name: 'Pool Uji' } as EgressPool,
      provider_type: 'cloudflare-ai-gateway',
      target_url: 'https://gateway.contoh/v1',
    });
    renderDrawer();
    fireEvent.change(fieldById('cf-account-id'), { target: { value: 'akun-123' } });
    fireEvent.change(fieldById('cf-api-token'), { target: { value: 'token-123' } });
    fireEvent.submit(formAktif());
  };

  it('Indonesia: kalimat lengkap dengan nama pool pada kolom Jalur Egress Keluar', async () => {
    await jalankanSukses();
    const judul = await screen.findByText('Langkah Selanjutnya:');
    expect(judul.nextElementSibling).toHaveTextContent(
      'Buka menu Penyedia, ubah penyedia yang Anda inginkan (misal OpenAI atau Anthropic), lalu pilih Pool Uji pada kolom Jalur Egress Keluar.',
    );
    vi.mocked(api.egress.provisionCloudflare).mockClear();
  });

  it('Inggris: Open Providers + Outbound Egress Route', async () => {
    const { aturBahasaAktif } = await import('../../lib/bahasa/inti');
    aturBahasaAktif('en');
    try {
      await jalankanSukses();
      const judul = await screen.findByText('Next Steps:');
      expect(judul.nextElementSibling).toHaveTextContent(
        'Open Providers, edit the provider you want (for example OpenAI or Anthropic), then select Pool Uji in the Outbound Egress Route field.',
      );
    } finally {
      aturBahasaAktif('id');
      vi.mocked(api.egress.provisionCloudflare).mockClear();
    }
  });
});

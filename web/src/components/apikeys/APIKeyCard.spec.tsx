import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { APIKeyCard } from './APIKeyCard';
import { ToastProvider } from '../../context/ToastContext';
import type { APIKey } from '../../types';

const buatKunci = (overrides: Partial<APIKey>): APIKey => ({
  id: 'key-1',
  name: 'Kunci Uji',
  masked_key: 'sk-••••1234',
  scopes: [],
  allowed_models: [],
  allowed_providers: [],
  enabled: true,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  ...overrides,
});

describe('APIKeyCard (audit3 B-007 heading-order)', () => {
  it('nama kunci memakai <h3>, bukan <h4>', () => {
    const { container } = render(
      <ToastProvider>
        <APIKeyCard
          apiKey={buatKunci({})}
          onOpenAllowed={vi.fn()}
          onRotate={vi.fn()}
          onToggleEnabled={vi.fn()}
          onDelete={vi.fn()}
        />
      </ToastProvider>
    );
    const judul = screen.getByRole('heading', { name: 'Kunci Uji' });
    expect(judul.tagName).toBe('H3');
    expect(container.querySelector('h4')).toBeNull();
  });
});

describe('APIKeyCard (B-080 siklus hidup: aktif/nonaktif + hapus)', () => {
  const renderKartu = (apiKey: APIKey, props?: Partial<React.ComponentProps<typeof APIKeyCard>>) =>
    render(
      <ToastProvider>
        <APIKeyCard
          apiKey={apiKey}
          onOpenAllowed={vi.fn()}
          onRotate={vi.fn()}
          onToggleEnabled={vi.fn()}
          onDelete={vi.fn()}
          {...props}
        />
      </ToastProvider>
    );

  it('kunci aktif menampilkan Nonaktifkan, dan tidak ada lagi tombol Cabut', () => {
    renderKartu(buatKunci({ enabled: true }));
    fireEvent.click(screen.getByRole('button', { name: /^Detail kunci/ }));
    expect(screen.getByRole('button', { name: /Nonaktifkan kunci API/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Cabut/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Hapus kunci API/ })).toBeTruthy();
  });

  it('kunci nonaktif menampilkan Aktifkan', () => {
    renderKartu(buatKunci({ enabled: false }));
    fireEvent.click(screen.getByRole('button', { name: /^Detail kunci/ }));
    expect(screen.getByRole('button', { name: /Aktifkan kunci API/ })).toBeTruthy();
  });

  // B-892 (Putaran Bersih UI/UX #8): label metrik dan teks tombol
  // scope memakai rumusan Indonesia "Cakupan yang Diizinkan";
  // string lama "Allowed Scope" tidak boleh kembali sebagai teks
  // terlihat (aria-label tombol "Konfigurasi scope model untuk …"
  // adalah rumusan Indonesia yang sah — B-1166 (Putaran #23)
  // mengubah "scope" menjadi "cakupan" di aria-label itu).
  it('label cakupan berbunyi "Cakupan yang Diizinkan", bukan "Allowed Scope" (B-892)', () => {
    renderKartu(buatKunci({}));
    fireEvent.click(screen.getByRole('button', { name: /^Detail kunci/ }));
    expect(screen.getAllByText('Cakupan yang Diizinkan')).toHaveLength(1);
    expect(screen.queryByText('Allowed Scope')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Konfigurasi cakupan model untuk/ }),
    ).toBeInTheDocument();
  });

  it('klik Nonaktifkan dan Hapus meneruskan kunci ke handler halaman', () => {
    const onToggleEnabled = vi.fn();
    const onDelete = vi.fn();
    const kunci = buatKunci({ enabled: true });
    renderKartu(kunci, { onToggleEnabled, onDelete });
    fireEvent.click(screen.getByRole('button', { name: /^Detail kunci/ }));

    fireEvent.click(screen.getByRole('button', { name: /Nonaktifkan kunci API/ }));
    expect(onToggleEnabled).toHaveBeenCalledWith(kunci);

    fireEvent.click(screen.getByRole('button', { name: /Hapus kunci API/ }));
    expect(onDelete).toHaveBeenCalledWith(kunci);
  });
});

// B-925: lencana kedaluwarsa dinilai ulang terhadap waktu kini —
// kunci yang melewati batas kedaluwarsa dalam sesi panjang berubah
// dari "Sisa N hari" menjadi "Kedaluwarsa" tanpa render ulang luar.
describe('APIKeyCard — lencana kedaluwarsa mengikuti waktu (B-925)', () => {
  it('melewati batas kedaluwarsa: Sisa 2 hari berubah menjadi Kedaluwarsa', () => {
    vi.useFakeTimers();
    try {
      const dasar = new Date('2026-11-12T00:00:00Z').getTime();
      vi.setSystemTime(dasar);
      const renderKartu = (apiKey: APIKey) =>
        render(
          <ToastProvider>
            <APIKeyCard
              apiKey={apiKey}
              onOpenAllowed={vi.fn()}
              onRotate={vi.fn()}
              onToggleEnabled={vi.fn()}
              onDelete={vi.fn()}
            />
          </ToastProvider>,
        );
      renderKartu(buatKunci({ expires_at: new Date(dasar + 36 * 3600_000).toISOString() }));
      expect(screen.getByText('Sisa 2 hari')).toBeInTheDocument();
      act(() => { vi.advanceTimersByTime(37 * 3600_000); });
      expect(screen.getByText('Kedaluwarsa')).toBeInTheDocument();
      expect(screen.queryByText('Sisa 2 hari')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('APIKeyCard (B-1601 kejujuran lencana lingkungan)', () => {
  const renderKartu = (apiKey: APIKey) =>
    render(
      <ToastProvider>
        <APIKeyCard
          apiKey={apiKey}
          onOpenAllowed={vi.fn()}
          onRotate={vi.fn()}
          onToggleEnabled={vi.fn()}
          onDelete={vi.fn()}
        />
      </ToastProvider>
    );

  it('kunci sk_test_ berlabel PENGUJIAN, bukan PRODUKSI', () => {
    renderKartu(buatKunci({ prefix: 'sk_test_', masked_key: 'sk_test_****1234' }));
    fireEvent.click(screen.getByRole('button', { name: /^Detail kunci/ }));
    expect(screen.getByText('PENGUJIAN')).toBeInTheDocument();
    expect(screen.queryByText('PRODUKSI')).toBeNull();
  });

  it('kunci sk_live_ berlabel PRODUKSI, bukan PENGUJIAN', () => {
    renderKartu(buatKunci({ prefix: 'sk_live_', masked_key: 'sk_live_****1234' }));
    fireEvent.click(screen.getByRole('button', { name: /^Detail kunci/ }));
    expect(screen.getByText('PRODUKSI')).toBeInTheDocument();
    expect(screen.queryByText('PENGUJIAN')).toBeNull();
  });

  it('kunci tanpa prefix tidak berlabel lingkungan apa pun', () => {
    renderKartu(buatKunci({}));
    fireEvent.click(screen.getByRole('button', { name: /^Detail kunci/ }));
    expect(screen.queryByText('PRODUKSI')).toBeNull();
    expect(screen.queryByText('PENGUJIAN')).toBeNull();
  });
});

describe('APIKeyCard (FE-17: kunci dicabut sadar status)', () => {
  const renderKartu = (apiKey: APIKey) =>
    render(
      <ToastProvider>
        <APIKeyCard
          apiKey={apiKey}
          onOpenAllowed={vi.fn()}
          onRotate={vi.fn()}
          onToggleEnabled={vi.fn()}
          onDelete={vi.fn()}
        />
      </ToastProvider>
    );

  it('status revoked: lencana "Dicabut", tanpa Aktifkan/Rotasi, Hapus tetap ada', () => {
    renderKartu(buatKunci({ enabled: false, status: 'revoked', revoked_at: '2026-12-01T00:00:00Z' }));
    fireEvent.click(screen.getByRole('button', { name: /^Detail kunci/ }));
    expect(screen.getByText('Dicabut')).toBeInTheDocument();
    expect(screen.queryByText('Nonaktif')).toBeNull();
    expect(screen.queryByRole('button', { name: /Aktifkan kunci API/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Nonaktifkan kunci API/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Rotasi kunci API/ })).toBeNull();
    // Ronde 4 PR #59 (temuan Neon DELTA): nama aksesibel tombol
    // Cakupan adalah aria-label-nya ("Konfigurasi cakupan model ..."),
    // BUKAN teks anaknya — mencocokkan /Cakupan yang Diizinkan/
    // selalu mengembalikan null (asersi kosong). Kunci asersi pada
    // nama aksesibel yang sebenarnya.
    expect(screen.queryByRole('button', { name: /Konfigurasi cakupan model/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Hapus kunci API/ })).toBeTruthy();
  });

  it('revoked_at saja (tanpa status) juga dikenali sebagai dicabut', () => {
    renderKartu(buatKunci({ enabled: false, revoked_at: '2026-12-01T00:00:00Z' }));
    fireEvent.click(screen.getByRole('button', { name: /^Detail kunci/ }));
    expect(screen.getByText('Dicabut')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Rotasi kunci API/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Konfigurasi cakupan model/ })).toBeNull();
  });

  it('kunci nonaktif biasa tetap menawarkan Aktifkan & Rotasi', () => {
    renderKartu(buatKunci({ enabled: false, status: 'disabled' }));
    fireEvent.click(screen.getByRole('button', { name: /^Detail kunci/ }));
    expect(screen.queryByText('Dicabut')).toBeNull();
    expect(screen.getByRole('button', { name: /Aktifkan kunci API/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Rotasi kunci API/ })).toBeTruthy();
    // Kontrol positif pasangan asersi negatif di atas: tombol cakupan
    // tetap hadir pada kunci hidup (nonaktif biasa).
    expect(screen.getByRole('button', { name: /Konfigurasi cakupan model/ })).toBeInTheDocument();
  });
});

// Ronde 2 PR #61 (temuan Neon #3 + UI): RPS tidak boleh hilang dari
// kartu, dan lencana waktu kunci kedaluwarsa membawa tanggalnya
// (bukan pil "Kedaluwarsa" kedua yang menduplikasi lencana status).
describe('APIKeyCard — ronde 2 PR #61: RPS + lencana kedaluwarsa bertanggal', () => {
  const renderKartu = (apiKey: APIKey) =>
    render(
      <ToastProvider>
        <APIKeyCard
apiKey={apiKey}
          onOpenAllowed={vi.fn()}
          onRotate={vi.fn()}
          onToggleEnabled={vi.fn()}
          onDelete={vi.fn()}
        />
      </ToastProvider>,
    );

  it('batas RPS tampil di baris Batas Kuota; RPM/TPM tetap di baris Laju', () => {
    renderKartu(buatKunci({ rate_limit_rps: 10, rate_limit_rpm: 60, rate_limit_tpm: 1000 }));
    fireEvent.click(screen.getByRole('button', { name: /^Detail kunci/ }));
    expect(screen.getByText('Batas Kuota')).toBeInTheDocument();
    expect(screen.getByText(/RPS 10/)).toBeInTheDocument();
    expect(screen.getByText(/60 RPM/)).toBeInTheDocument();
  });

  it('kunci kedaluwarsa: lencana status "Kedaluwarsa" tepat satu + lencana waktu bertanggal', () => {
    renderKartu(
      buatKunci({ expires_at: '2026-01-05T00:00:00Z', created_at: '2026-01-01T00:00:00Z' }),
    );
    fireEvent.click(screen.getByRole('button', { name: /^Detail kunci/ }));
    expect(screen.getAllByText('Kedaluwarsa')).toHaveLength(1);
    expect(screen.getAllByText(/Kedaluwarsa sejak/).length).toBeGreaterThan(0);
  });
});

// Tahap 4 refaktor UI/UX (grup Akses).
describe('APIKeyCard — baris ringkas + drawer Detail (tahap 4)', () => {
  const renderKartu = (apiKey: APIKey, props?: Partial<React.ComponentProps<typeof APIKeyCard>>) =>
    render(
      <ToastProvider>
        <APIKeyCard
          apiKey={apiKey}
          onOpenAllowed={vi.fn()}
          onRotate={vi.fn()}
          onToggleEnabled={vi.fn()}
          onDelete={vi.fn()}
          {...props}
        />
      </ToastProvider>,
    );
  const bukaDetail = () => fireEvent.click(screen.getByRole('button', { name: /^Detail kunci/ }));

  it('baris hanya membawa Salin dan Detail; aksi tulis baru ada sesudah detail dibuka', () => {
    renderKartu(buatKunci({ enabled: true }));
    expect(screen.getAllByRole('button')).toHaveLength(2);
    bukaDetail();
    expect(screen.getByRole('button', { name: /Hapus kunci API/ })).toBeInTheDocument();
  });

  it('batas 0 berarti tidak terpasang: tampil ∞, bukan "0 RPM"', () => {
    renderKartu(buatKunci({ rate_limit_rpm: 0, rate_limit_tpm: 250000 }));
    bukaDetail();
    expect(screen.getByText('∞ RPM / 250.000 TPM')).toBeInTheDocument();
  });

  it('anggaran terlampaui tampil jujur di atas 100%; batang berhenti di 100', () => {
    renderKartu(buatKunci({}), {
      budget: { spentUsd: 25, limitUsd: 10, periodLabel: 'Bulanan', thresholdPct: 80 },
    });
    expect(screen.getByText(/\(250%\)/)).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
  });

  it('daftar basi: aksi tulis terkunci', () => {
    renderKartu(buatKunci({ enabled: true }), { aksiTerkunci: true });
    bukaDetail();
    for (const nama of [/Nonaktifkan kunci API/, /Rotasi kunci API/, /Hapus kunci API/]) {
      expect(screen.getByRole('button', { name: nama })).toBeDisabled();
    }
  });

  it('membuka cakupan menutup drawer Detail lebih dulu', () => {
    const onOpenAllowed = vi.fn();
    renderKartu(buatKunci({ enabled: true }), { onOpenAllowed });
    bukaDetail();
    fireEvent.click(screen.getByRole('button', { name: /Konfigurasi cakupan/ }));
    expect(onOpenAllowed).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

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
    expect(screen.getByRole('button', { name: /Nonaktifkan kunci API/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Cabut/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Hapus kunci API/ })).toBeTruthy();
  });

  it('kunci nonaktif menampilkan Aktifkan', () => {
    renderKartu(buatKunci({ enabled: false }));
    expect(screen.getByRole('button', { name: /Aktifkan kunci API/ })).toBeTruthy();
  });

  // B-892 (Putaran Bersih UI/UX #8): label metrik dan teks tombol
  // scope memakai rumusan Indonesia "Cakupan yang Diizinkan";
  // string lama "Allowed Scope" tidak boleh kembali sebagai teks
  // terlihat (aria-label tombol "Konfigurasi scope model untuk …"
  // adalah rumusan Indonesia yang sah — B-1166 (Putaran #23)
  // mengubah "scope" menjadi "cakupan" di aria-label itu).
  it('label dan tombol scope berbunyi "Cakupan yang Diizinkan", bukan "Allowed Scope" (B-892)', () => {
    renderKartu(buatKunci({}));
    expect(screen.getAllByText('Cakupan yang Diizinkan')).toHaveLength(2);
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
    expect(screen.getByText('PENGUJIAN')).toBeInTheDocument();
    expect(screen.queryByText('PRODUKSI')).toBeNull();
  });

  it('kunci sk_live_ berlabel PRODUKSI, bukan PENGUJIAN', () => {
    renderKartu(buatKunci({ prefix: 'sk_live_', masked_key: 'sk_live_****1234' }));
    expect(screen.getByText('PRODUKSI')).toBeInTheDocument();
    expect(screen.queryByText('PENGUJIAN')).toBeNull();
  });

  it('kunci tanpa prefix tidak berlabel lingkungan apa pun', () => {
    renderKartu(buatKunci({}));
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
    expect(screen.getByText('Dicabut')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Rotasi kunci API/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Konfigurasi cakupan model/ })).toBeNull();
  });

  it('kunci nonaktif biasa tetap menawarkan Aktifkan & Rotasi', () => {
    renderKartu(buatKunci({ enabled: false, status: 'disabled' }));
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
    expect(screen.getByText('Batas Kuota')).toBeInTheDocument();
    expect(screen.getByText(/RPS 10/)).toBeInTheDocument();
    expect(screen.getByText(/60 RPM/)).toBeInTheDocument();
  });

  it('kunci kedaluwarsa: lencana status "Kedaluwarsa" tepat satu + lencana waktu bertanggal', () => {
    renderKartu(
      buatKunci({ expires_at: '2026-01-05T00:00:00Z', created_at: '2026-01-01T00:00:00Z' }),
    );
    expect(screen.getAllByText('Kedaluwarsa')).toHaveLength(1);
    expect(screen.getByText(/Kedaluwarsa sejak/)).toBeInTheDocument();
  });
});

// B-1801 (sapuan backlog): tombol Paket Penyiapan membungkus 2 baris
// di ponsel — label satu baris penuh.
describe('APIKeyCard — tombol Paket Penyiapan satu baris (B-1801)', () => {
  it('tombol "Paket Penyiapan" memakai whitespace-nowrap', () => {
    render(
      <ToastProvider>
        <APIKeyCard
          apiKey={buatKunci({ enabled: true })}
          onOpenAllowed={vi.fn()}
          onRotate={vi.fn()}
          onToggleEnabled={vi.fn()}
          onDelete={vi.fn()}
          onPaketPenyiapan={vi.fn()}
        />
      </ToastProvider>
    );
    expect(screen.getByRole('button', { name: /Paket penyiapan/ })).toHaveClass(
      'whitespace-nowrap'
    );
  });
});

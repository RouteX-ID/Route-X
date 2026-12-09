import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CreateRateLimitDrawer } from './CreateRateLimitDrawer';
import type { APIKey } from '../../types';

// B-1235: drawer kini memakai useToast (confirmModal penjaga
// tutup) — spec ini merender tanpa ToastProvider, jadi konteks
// toast di-mock seperti CreateBudgetDrawer.spec.
vi.mock('../../context/ToastContext', () => ({
  useToast: () => ({
    toast: { success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() },
    confirmModal: vi.fn(async () => true),
  }),
}));

// B-904 (Putaran Bersih UI/UX #11): kedua Select wajib drawer ini
// — Cakupan Pembatasan dan Target Kunci API — sebelumnya
// hanya ditandai asterisk yang DIBAKAR ke string label tanpa
// prop required, sehingga pemicu primitif merender
// aria-required={false}. Pola benar P2 (CreateRuleDrawer /
// EditRuleDrawer): label polos + prop required.
const KUNCI_UJI = [
  {
    id: 'key-uji-1',
    name: 'Kunci Uji',
    masked_key: 'sk-****9999',
    scopes: [],
    allowed_models: [],
    allowed_providers: [],
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
] as unknown as APIKey[];

describe('CreateRateLimitDrawer — Select wajib ber-required (B-904)', () => {
  it('Select Cakupan Pembatasan dan Target Kunci API: pemicu ber-aria-required=true', () => {
    render(
      <CreateRateLimitDrawer
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        apiKeys={KUNCI_UJI}
      />,
    );
    expect(screen.getByLabelText(/Cakupan Pembatasan/)).toHaveAttribute(
      'aria-required',
      'true',
    );
    expect(screen.getByLabelText(/Target Kunci API/)).toHaveAttribute(
      'aria-required',
      'true',
    );
  });
});


// B-948 (Putaran Bersih UI/UX #16): validasi induk Budgets.tsx wajib
// tampil sebagai galat inline terasosiasi di dalam drawer — sebelumnya
// hanya toast. Satu sumber validasi di induk: onSubmit mengembalikan
// deskriptor {field, pesan} (toast induk tetap terpicu, dikunci
// Budgets.b848.spec); pesan lintas-field "isi minimal satu batas"
// menempel ke grup RPM/TPM/RPS mengikuti pola pasangan
// CreateAPIKeyDrawer (B-812). Pesan persis pesan toast induk.
describe('CreateRateLimitDrawer — galat inline dari deskriptor induk (B-948)', () => {
  it('field batas → galat grup terhubung ke RPM, TPM, dan RPS', async () => {
    const onSubmit = vi.fn(async () => ({
      field: 'batas' as const,
      pesan: 'Isi minimal satu batas (RPM/TPM/RPS) lebih dari 0.',
    }));
    render(
      <CreateRateLimitDrawer
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={onSubmit}
        apiKeys={KUNCI_UJI}
        initialValues={{ scope: 'global' }}
      />,
    );
    const rpm = screen.getByLabelText(/Permintaan \/ Menit/);
    const tpm = screen.getByLabelText(/Token \/ Menit/);
    const rps = screen.getByLabelText(/Permintaan \/ Detik/);
    fireEvent.click(screen.getByRole('button', { name: /Simpan Batas Laju/ }));
    const galat = await screen.findByText('Isi minimal satu batas (RPM/TPM/RPS) lebih dari 0.');
    expect(galat.id).toBe('rate-limit-batas-galat');
    expect(galat).toHaveAttribute('role', 'alert');
    for (const field of [rpm, tpm, rps]) {
      expect(field).toHaveAttribute('aria-invalid', 'true');
      expect(field.getAttribute('aria-describedby')).toContain('rate-limit-batas-galat');
    }
    expect(onSubmit).toHaveBeenCalled();
  });

  it('field target → galat pada Select target (pola error Select B-926)', async () => {
    const onSubmit = vi.fn(async () => ({
      field: 'target' as const,
      pesan: 'Pilih atau masukkan target cakupan.',
    }));
    render(
      <CreateRateLimitDrawer
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={onSubmit}
        apiKeys={KUNCI_UJI}
      />,
    );
    const target = screen.getByLabelText(/Target Kunci API/);
    fireEvent.click(screen.getByRole('button', { name: /Simpan Batas Laju/ }));
    const galat = await screen.findByText('Pilih atau masukkan target cakupan.');
    expect(target).toHaveAttribute('aria-invalid', 'true');
    expect(target.getAttribute('aria-describedby')).toContain(galat.id);
    expect(onSubmit).toHaveBeenCalled();
  });
});

// B-1716: panel preset di drawer ini memakai p-4 (16px), menyimpang
// dari skala panel yang berlaku — ponsel 12px (p-3), desktop 20px
// (sm:p-5) — mengikuti pola Card / ProviderCard.tsx:89. Skala itu
// dikunci di sini: kelas padding panel preset harus p-3 sm:p-5.
// Temuan Neon ronde 2 PR #36 (di luar lingkup B-1706).
describe('CreateRateLimitDrawer — panel preset mengikuti skala panel p-3 sm:p-5 (B-1716)', () => {
  it('panel preset memakai p-3 sm:p-5, bukan p-4', () => {
    render(
      <CreateRateLimitDrawer
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        apiKeys={KUNCI_UJI}
      />,
    );
    const label = screen.getByText('Preset 1-Klik Kecepatan & Pembatasan');
    const panel = label.closest('div');
    expect(panel).not.toBeNull();
    const kelas = (panel as HTMLElement).className.split(/\s+/);
    expect(kelas).toContain('p-3');
    expect(kelas).toContain('sm:p-5');
    expect(kelas).not.toContain('p-4');
  });

  // Disposisi Neon ronde 2 PR #36: grid 4 kolom di drawer 372px
  // menjepit tombol preset — sublabel "Pelindung Lonjakan"
  // membungkus 2 baris dan "120 RPM" terjepit di desktop.
  // Pelajaran ronde 1 PR #36 (B-1706): grid kini 2 kolom di semua
  // lebar supaya tiap tombol lega.
  it('grid preset memakai grid-cols-2 di semua lebar, bukan sm:grid-cols-4', () => {
    render(
      <CreateRateLimitDrawer
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        apiKeys={KUNCI_UJI}
      />,
    );
    const label = screen.getByText('Preset 1-Klik Kecepatan & Pembatasan');
    const panel = label.closest('div');
    expect(panel).not.toBeNull();
    const grid = (panel as HTMLElement).querySelector('div.grid');
    expect(grid).not.toBeNull();
    const kelas = (grid as HTMLElement).className.split(/\s+/);
    expect(kelas).toContain('grid-cols-2');
    expect(kelas).not.toContain('sm:grid-cols-4');
  });

  // Disposisi Neon ronde 1 PR #37: perubahan space-y-2.5 → space-y-2
  // di panel preset belum dikunci — penjaga umum b1677 hanya
  // melarang token -3.5, jadi regresi ke space-y-2.5 bisa lolos
  // tanpa terdeteksi. Mengikuti pola uji ke-3 saudara kandungnya
  // CreateBudgetDrawer.spec.tsx:74-90 (PR #36).
  it('panel preset memakai space-y-2 skala 4px, bukan space-y-2.5', () => {
    render(
      <CreateRateLimitDrawer
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        apiKeys={KUNCI_UJI}
      />,
    );
    const label = screen.getByText('Preset 1-Klik Kecepatan & Pembatasan');
    const panel = label.closest('div');
    expect(panel).not.toBeNull();
    const kelas = (panel as HTMLElement).className.split(/\s+/);
    expect(kelas).toContain('space-y-2');
    expect(kelas).not.toContain('space-y-2.5');
  });
});

// B-1846: RPM/TPM/RPS kini lewat InputBilangan (pola B-1843) —
// type="text" + inputMode="numeric" + validasi JS; ketikan tak sah
// ("1.5") menampilkan galat per-field seketika dan menahan submit
// lewat saluran FE-21, bukan diam-diam menjadi 0 (parseInt || 0).
describe('CreateRateLimitDrawer — RPM/TPM/RPS InputBilangan (B-1846)', () => {
  const renderDrawer = (onSubmit = vi.fn(async () => undefined)) => {
    render(
      <CreateRateLimitDrawer
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={onSubmit}
        apiKeys={KUNCI_UJI}
        initialValues={{ scope: 'global' }}
      />,
    );
    return onSubmit;
  };

  it('ketiga field memakai type="text" + inputMode="numeric"', () => {
    renderDrawer();
    for (const label of [/Permintaan \/ Menit/, /Token \/ Menit/, /Permintaan \/ Detik/]) {
      const field = screen.getByLabelText(label) as HTMLInputElement;
      expect(field.type).toBe('text');
      expect(field.getAttribute('inputmode')).toBe('numeric');
    }
  });

  it('RPM pecahan → galat per-field, submit ditahan, onSubmit tidak dipanggil', async () => {
    const onSubmit = renderDrawer();
    fireEvent.change(screen.getByLabelText(/Permintaan \/ Menit/), { target: { value: '1.5' } });
    await screen.findByText('Masukkan bilangan bulat yang sah (tanpa desimal).');
    fireEvent.click(screen.getByRole('button', { name: /Simpan Batas Laju/ }));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('nilai sah diteruskan sebagai bilangan ke onSubmit', async () => {
    const onSubmit = renderDrawer();
    fireEvent.change(screen.getByLabelText(/Permintaan \/ Menit/), { target: { value: '120' } });
    fireEvent.change(screen.getByLabelText(/Token \/ Menit/), { target: { value: '250000' } });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Batas Laju/ }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ requests_per_minute: 120, tokens_per_minute: 250000 }),
    );
  });

  // Disposisi Neon ronde 1 PR #81 (temuan 1): preset "60 RPM" sama
  // dengan nilai sah terakhir (60) — tanpa key={presetRev}, teks tak
  // sah ("1.5") dan galatnya bertahan sesudah preset diklik.
  it('preset "60 RPM" sesudah RPM tak sah → nilai kembali "60", galat hilang, submit jalan', async () => {
    const onSubmit = renderDrawer();
    fireEvent.change(screen.getByLabelText(/Permintaan \/ Menit/), { target: { value: '1.5' } });
    await screen.findByText('Masukkan bilangan bulat yang sah (tanpa desimal).');
    fireEvent.click(screen.getByRole('button', { name: /60 RPM/ }));
    // key={presetRev} me-remount InputBilangan: node lama terlepas,
    // ambil ulang node input sesudah preset.
    const rpmSesudah = screen.getByLabelText(/Permintaan \/ Menit/) as HTMLInputElement;
    expect(rpmSesudah.value).toBe('60');
    expect(screen.queryByText('Masukkan bilangan bulat yang sah (tanpa desimal).')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Simpan Batas Laju/ }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ requests_per_minute: 60 }),
    );
  });

  // Disposisi Neon ronde 1 PR #81 (temuan 4): 0 berarti dimensi itu
  // tanpa batas — petunjuk wajib tampil di bawah ketiga field.
  it('ketiga field menampilkan petunjuk "0 = Tanpa Batas"', () => {
    renderDrawer();
    expect(screen.getAllByText('0 = Tanpa Batas')).toHaveLength(3);
  });
});

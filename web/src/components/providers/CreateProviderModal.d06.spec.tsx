import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import { aturBahasaAktif } from '../../lib/bahasa/inti';
import { CreateProviderModal } from './CreateProviderModal';
import { KNOWN_PROVIDERS } from './ProviderIcons';
import type { api as ApiClient } from '../../api/client';
import type { EgressPool } from '../../types';

// D06 (zip kedua Astra): alur maks lima langkah — preset,
// sambungkan, model, verifikasi, ringkasan — di modal yang ada,
// tanpa wizard menyeluruh. Simpan tetap tersedia, draf tidak
// hilang saat kembali, galat dekat isian, forward proxy (egress)
// terpisah dari BaseURL, kredensial tidak tampil di ringkasan.

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../../test/mock-bersama');
  return { default: Passthrough };
});

const mockConfirm = vi.fn(async () => true);
vi.mock('../../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../../test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ confirmModal: mockConfirm })) };
});

function renderModal(tambahan: Partial<React.ComponentProps<typeof CreateProviderModal>> = {}) {
  const toast = { success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() };
  const hasil = render(
    <CreateProviderModal
      isOpen={true}
      onClose={vi.fn()}
      selectedPreset={null}
      providers={[]}
      egressPools={[]}
      loadData={vi.fn(async () => undefined)}
      handleOpenDrawer={vi.fn()}
      toast={toast}
      api={{} as unknown as typeof ApiClient}
      {...tambahan}
    />,
  );
  return { ...hasil, toast };
}

afterEach(() => {
  aturBahasaAktif('id');
  mockConfirm.mockReset();
  mockConfirm.mockResolvedValue(true);
});

describe('CreateProviderModal — alur lima langkah D06', () => {
  it('lima langkah tampil berurutan; Lanjut/Kembali memindah penanda aktif tanpa membuang draf', () => {
    renderModal();
    const namaLangkah = ['Preset', 'Sambungkan', 'Model', 'Verifikasi', 'Ringkasan'];
    const tombol = namaLangkah.map((n) =>
      screen.getByRole('button', { name: new RegExp(`Langkah \\d dari 5: ${n}`) }),
    );
    expect(tombol).toHaveLength(5);
    expect(tombol[0]).toHaveAttribute('aria-current', 'step');

    fireEvent.change(screen.getByLabelText(/ID Unik/), { target: { value: 'draf-saya' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lanjut' }));
    expect(tombol[1]).toHaveAttribute('aria-current', 'step');
    fireEvent.click(tombol[4]);
    expect(tombol[4]).toHaveAttribute('aria-current', 'step');
    fireEvent.click(screen.getByRole('button', { name: 'Kembali' }));
    expect(tombol[3]).toHaveAttribute('aria-current', 'step');
    // Draf utuh sesudah maju-mundur.
    expect(screen.getByLabelText(/ID Unik/)).toHaveValue('draf-saya');
  });

  it('ringkasan memisahkan BaseURL dari proksi egress dan tidak menampilkan nilai kredensial', async () => {
    const pool = { id: 'pool-sg', name: 'Pool SG', kind: 'socks5', region: 'sg' } as unknown as EgressPool;
    renderModal({ egressPools: [pool] });
    fireEvent.change(screen.getByLabelText(/ID Unik/), { target: { value: 'manual-uji' } });
    fireEvent.change(screen.getByLabelText(/Nama Tampilan/), { target: { value: 'Manual Uji' } });
    fireEvent.change(screen.getByLabelText(/URL Dasar/), {
      target: { value: 'https://api.contoh.test/v1' },
    });
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-rahasia-d06' },
    });
    fireEvent.click(screen.getByLabelText(/Jalur Keluar \(Proksi Egress\) Opsional/));
    fireEvent.click(await screen.findByRole('option', { name: /Pool SG \(SOCKS5\)/ }));

    const ringkasan = screen.getByRole('region', { name: /Langkah 5 dari 5: Ringkasan/ });
    expect(within(ringkasan).getByText('https://api.contoh.test/v1')).toBeInTheDocument();
    expect(within(ringkasan).getByText(/Pool SG/)).toBeInTheDocument();
    expect(within(ringkasan).getByText(/Kredensial terisi/)).toBeInTheDocument();
    expect(ringkasan.textContent).not.toContain('sk-rahasia-d06');
    // Belum teruji dibedakan dari terkonfigurasi.
    expect(within(ringkasan).getByText(/Belum teruji/)).toBeInTheDocument();
  });

  it('gagal validasi → galat dekat isian dan langkah aktif kembali ke Sambungkan', async () => {
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: /Langkah 5 dari 5: Ringkasan/ }));
    fireEvent.change(screen.getByLabelText(/ID Unik/), { target: { value: '' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    });
    const galat = await screen.findByText(/Nama teknis provider wajib diisi/);
    expect(galat).toBeInTheDocument();
    expect(screen.getByLabelText(/ID Unik/)).toHaveAttribute('aria-invalid', 'true');
    expect(
      screen.getByRole('button', { name: /Langkah 2 dari 5: Sambungkan/ }),
    ).toHaveAttribute('aria-current', 'step');
  });

  it('alur manual penuh: simpan mengirim BaseURL dan egress_pool_id terpisah, model disinkronkan', async () => {
    const pool = { id: 'pool-sg', name: 'Pool SG', kind: 'socks5', region: 'sg' } as unknown as EgressPool;
    const api = {
      providers: {
        create: vi.fn(async () => ({ id: 'prov-1', name: 'manual-uji', display_name: 'Manual Uji' })),
        oauthExchange: vi.fn(async () => ({ account_email: 'uji@example.com' })),
        syncModels: vi.fn(async () => ({ count: 3 })),
      },
      credentials: { create: vi.fn(async () => ({})) },
    };
    const onClose = vi.fn();
    renderModal({ egressPools: [pool], api: api as unknown as typeof ApiClient, onClose });
    fireEvent.change(screen.getByLabelText(/ID Unik/), { target: { value: 'manual-uji' } });
    fireEvent.change(screen.getByLabelText(/Nama Tampilan/), { target: { value: 'Manual Uji' } });
    fireEvent.change(screen.getByLabelText(/URL Dasar/), {
      target: { value: 'https://api.contoh.test/v1' },
    });
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-rahasia-d06' },
    });
    fireEvent.click(screen.getByLabelText(/Jalur Keluar \(Proksi Egress\) Opsional/));
    fireEvent.click(await screen.findByRole('option', { name: /Pool SG \(SOCKS5\)/ }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    });
    expect(api.providers.create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'manual-uji',
        base_url: 'https://api.contoh.test/v1',
        egress_pool_id: 'pool-sg',
      }),
    );
    expect(api.credentials.create).toHaveBeenCalled();
    expect(api.providers.syncModels).toHaveBeenCalledWith('prov-1');
    expect(onClose).toHaveBeenCalled();
  });

  it('alur preset: ringkasan menyebut preset dan batal kotor melewati penjaga draf', async () => {
    const onClose = vi.fn();
    renderModal({ selectedPreset: KNOWN_PROVIDERS[0], onClose });
    const ringkasan = screen.getByRole('region', { name: /Langkah 5 dari 5: Ringkasan/ });
    expect(within(ringkasan).getAllByText(/OpenAI/).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-preset-d06' },
    });
    expect(ringkasan.textContent).not.toContain('sk-preset-d06');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Batal' }));
    });
    expect(mockConfirm).toHaveBeenCalled();
  });

  it('bahasa Inggris: label langkah ikut kamus en', () => {
    aturBahasaAktif('en');
    renderModal();
    for (const n of ['Preset', 'Connect', 'Models', 'Verify', 'Summary']) {
      expect(
        screen.getByRole('button', { name: new RegExp(`Step \\d of 5: ${n}`) }),
      ).toBeInTheDocument();
    }
  });
});

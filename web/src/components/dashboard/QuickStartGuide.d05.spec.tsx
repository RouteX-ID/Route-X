import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QuickStartGuide } from './QuickStartGuide';
import { ToastProvider } from '../../context/ToastContext';
import { aturBahasaAktif } from '../../lib/bahasa/inti';
import { barisBuktiRespons } from './quickstartStatus';
import type { RequestLog } from '../../types';

// D05 (zip kedua Astra): setup selesai DIPISAH dari bukti respons
// pertama berhasil; satu langkah berikutnya disorot; uji inferensi
// hanya pilihan eksplisit pengguna dengan syarat/biaya di muka dan
// TIDAK PERNAH berjalan otomatis saat panduan dirender.

const renderPanduan = (status: {
  penyediaAktif: boolean | null;
  modelSiap: boolean | null;
  aksesClient: boolean | null;
  buktiResponsPertama: boolean | null;
}) =>
  render(
    <ToastProvider>
      <QuickStartGuide
        onNavigate={vi.fn()}
        collapsed={false}
        onToggleCollapse={vi.fn()}
        status={status}
        modelUji="model-nyata-1"
      />
    </ToastProvider>,
  );

afterEach(() => aturBahasaAktif('id'));

describe('QuickStartGuide D05 — setup vs bukti respons pertama', () => {
  it('setup selesai tanpa bukti: keduanya dinyatakan terpisah, langkah uji yang disorot', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    try {
      renderPanduan({
        penyediaAktif: true,
        modelSiap: true,
        aksesClient: true,
        buktiResponsPertama: false,
      });
      expect(screen.getByText('Setup selesai')).toBeInTheDocument();
      expect(screen.getByText('Respons pertama belum tercatat')).toBeInTheDocument();
      const sorotan = document.querySelectorAll('[aria-current="step"]');
      expect(sorotan).toHaveLength(1);
      expect(sorotan[0].textContent).toContain('Sambungkan Alat lalu Uji');
      // Syarat + biaya dinyatakan SEBELUM pengguna menjalankan uji.
      expect(screen.getByText(/kuota penyedia Anda/)).toBeInTheDocument();
      expect(screen.getByText(/tidak menjalankan uji ini secara otomatis/)).toBeInTheDocument();
      // Cuplikan memakai model nyata dari katalog, bukan karangan.
      expect(document.querySelector('pre')?.textContent).toContain('model-nyata-1');
      // Nol inferensi otomatis: render tidak memanggil fetch apa pun.
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('bukti tercatat: dinyatakan tercatat dan tidak ada langkah berikutnya', () => {
    renderPanduan({
      penyediaAktif: true,
      modelSiap: true,
      aksesClient: true,
      buktiResponsPertama: true,
    });
    expect(screen.getByText('Setup selesai')).toBeInTheDocument();
    expect(screen.getByText('Respons pertama tercatat')).toBeInTheDocument();
    expect(document.querySelectorAll('[aria-current="step"]')).toHaveLength(0);
  });

  it('sumber bukti gagal: belum terukur, BUKAN belum tercatat', () => {
    renderPanduan({
      penyediaAktif: true,
      modelSiap: true,
      aksesClient: true,
      buktiResponsPertama: null,
    });
    expect(screen.getByText('Respons pertama belum terukur')).toBeInTheDocument();
    expect(screen.queryByText('Respons pertama belum tercatat')).not.toBeInTheDocument();
  });

  it('penyedia belum ada: hanya langkah penyedia yang disorot', () => {
    renderPanduan({
      penyediaAktif: false,
      modelSiap: false,
      aksesClient: false,
      buktiResponsPertama: false,
    });
    expect(screen.getByText('Setup belum selesai')).toBeInTheDocument();
    const sorotan = document.querySelectorAll('[aria-current="step"]');
    expect(sorotan).toHaveLength(1);
    expect(sorotan[0].textContent).toContain('Tambah Penyedia Upstream');
  });

  it('model belum siap sesudah penyedia: langkah model yang disorot', () => {
    renderPanduan({
      penyediaAktif: true,
      modelSiap: false,
      aksesClient: true,
      buktiResponsPertama: false,
    });
    const sorotan = document.querySelectorAll('[aria-current="step"]');
    expect(sorotan).toHaveLength(1);
    expect(sorotan[0].textContent).toContain('Pastikan Model Tersedia');
  });

  it('render en: status setup dan bukti tampil Inggris', () => {
    aturBahasaAktif('en');
    renderPanduan({
      penyediaAktif: true,
      modelSiap: true,
      aksesClient: true,
      buktiResponsPertama: false,
    });
    expect(screen.getByText('Setup complete')).toBeInTheDocument();
    expect(screen.getByText('First response not recorded yet')).toBeInTheDocument();
    expect(screen.getByText(/provider quota/)).toBeInTheDocument();
  });
});

describe('barisBuktiRespons — definisi bukti D05', () => {
  const baris = (timpah: Partial<RequestLog>): RequestLog => ({
    id: 'r1',
    request_id: 'r1',
    api_key_id: 'k1',
    endpoint: '/v1/chat/completions',
    status_code: 200,
    duration_ms: 10,
    prompt_tokens: 1,
    completion_tokens: 1,
    total_tokens: 2,
    cost_usd: '0',
    client_ip: '127.0.0.1',
    is_stream: false,
    created_at: '2026-12-18T00:00:00Z',
    ...timpah,
  });

  it('inferensi klien sukses adalah bukti', () => {
    expect(barisBuktiRespons(baris({}))).toBe(true);
    expect(barisBuktiRespons(baris({ endpoint: '/v1/messages' }))).toBe(true);
    expect(barisBuktiRespons(baris({ endpoint: '/v1/embeddings' }))).toBe(true);
  });

  it('diagnostik uji-model admin bukan bukti', () => {
    expect(
      barisBuktiRespons(
        baris({
          api_key_id: undefined,
          endpoint: '/api/admin/upstreams/providers/{id}/test-model',
        }),
      ),
    ).toBe(false);
  });

  it('count_tokens dan stream 200 terputus bukan bukti', () => {
    expect(barisBuktiRespons(baris({ endpoint: '/v1/messages/count_tokens' }))).toBe(false);
    expect(barisBuktiRespons(baris({ error_type: 'stream_error' }))).toBe(false);
    expect(barisBuktiRespons(baris({ status_code: 502 }))).toBe(false);
  });
});

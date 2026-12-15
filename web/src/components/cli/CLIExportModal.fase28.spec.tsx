import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { CLIExportModal } from './CLIExportModal';
import { ApiError } from '../../api/client';
import { aturBahasaAktif } from '../../lib/bahasa/inti';

// Spec pengunci B-618: bila `exportScript()` GAGAL, tombol "Salin
// Skrip" dinonaktifkan (+ QueryError + "Coba Lagi") sehingga payload
// yang diketahui gagal (header kunci API + baris kegagalan) tidak
// tersalin. Kontrol negatif: saat masih memuat, modalRenderedScript
// adalah '' dan klik Salin memanggil onCopy('') — perilaku itu
// ditolak induk (CLIIntegrations.handleCopy) dan dipertahankan apa
// adanya di sini.

const exportScriptMock = vi.fn();

vi.mock('../../api/client', () => ({
  // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
  // binding yang hilang di factory mock melempar saat diakses kode bersama.
  ApiError: class ApiError extends Error {
    status: number;
    code: string;
    param?: string;
    kunciPesan?: string;
    nilaiPesan?: Record<string, string | number>;
    constructor(
      status: number,
      code: string,
      message: string,
      param?: string,
      kunciPesan?: string,
      nilaiPesan?: Record<string, string | number>,
    ) {
      super(message);
      this.status = status;
      this.code = code;
      this.param = param;
      this.kunciPesan = kunciPesan;
      this.nilaiPesan = nilaiPesan;
    }
  },
  setCsrfToken: vi.fn(),
  getCsrfToken: vi.fn(() => ''),
  api: {
    cli: {
      exportScript: (...a: unknown[]) => exportScriptMock(...a),
    },
  },
}));

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../../test/mock-bersama');
  return { default: Passthrough };
});

const ISI_SKRIP = '#!/usr/bin/env bash\nexport ROUTEX_GATEWAY="http://localhost:8080/v1"';
const onCopyMock = vi.fn();

function renderModal() {
  return render(
    <CLIExportModal
      isOpen
      onClose={() => {}}
      userApiKey="sk_live_UJI"
      copiedKey={null}
      onCopy={onCopyMock}
    />,
  );
}

function tombolSalin() {
  return screen.getByRole('button', { name: 'Salin Skrip' });
}

beforeEach(() => {
  vi.clearAllMocks();
  exportScriptMock.mockReset();
});

afterEach(() => {
  act(() => aturBahasaAktif('id'));
  localStorage.removeItem('routex_bahasa');
});

describe('CLIExportModal — tombol Salin saat exportScript gagal (B-618)', () => {
  it('exportScript reject → QueryError + "Coba Lagi" tampil, tombol Salin DISABLED, klik tidak menyalin', async () => {
    exportScriptMock.mockRejectedValue(new Error('berkas hilang'));
    renderModal();

    expect(await screen.findByText(/Gagal memuat skrip ekspor: berkas hilang/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Coba Lagi' })).toBeInTheDocument();

    const salin = tombolSalin();
    expect(salin).toBeDisabled();
    fireEvent.click(salin);
    expect(onCopyMock).not.toHaveBeenCalled();
  });

  it('Blacksmith ronde 3 PR #170: kedua pesan gagal ikut saklar bahasa, Salin tetap disabled', async () => {
    // Galat frontend berkunci: judul QueryError DAN baris pratinjau
    // wajib berubah penuh sesudah saklar — baris pratinjau dulu
    // dibekukan sebagai isi skrip bahasa lama.
    exportScriptMock.mockRejectedValue(
      new ApiError(
        0,
        'network',
        'Tidak dapat menghubungi server Route-X. Periksa koneksi jaringan.',
        undefined,
        'umum.tidakDapatMenghubungiServer',
      ),
    );
    renderModal();

    expect(
      await screen.findByText(
        /Gagal memuat skrip ekspor: Tidak dapat menghubungi server Route-X\. Periksa koneksi jaringan\./,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /# Gagal memuat berkas: Tidak dapat menghubungi server Route-X\. Periksa koneksi jaringan\./,
      ),
    ).toBeInTheDocument();
    expect(tombolSalin()).toBeDisabled();

    act(() => aturBahasaAktif('en'));

    expect(
      screen.getByText(
        /Failed to load export script: Cannot reach the Route-X server\. Check your network connection\./,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /# Failed to load file: Cannot reach the Route-X server\. Check your network connection\./,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Tidak dapat menghubungi/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Gagal memuat berkas/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy Script' })).toBeDisabled();
  });

  it('klik "Coba Lagi" sesudah gagal → fetch diulang dan tombol Salin aktif kembali', async () => {
    exportScriptMock
      .mockRejectedValueOnce(new Error('berkas hilang'))
      .mockResolvedValueOnce({ content: ISI_SKRIP });
    renderModal();

    expect(await screen.findByText(/Gagal memuat skrip ekspor: berkas hilang/)).toBeInTheDocument();
    expect(tombolSalin()).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Coba Lagi' }));
    expect(await screen.findByText(/ROUTEX_GATEWAY/)).toBeInTheDocument();
    expect(screen.queryByText(/Gagal memuat skrip ekspor/)).not.toBeInTheDocument();
    expect(tombolSalin()).not.toBeDisabled();
  });

  it('kontrol sukses: exportScript OK → Salin aktif dan menyalin skrip lengkap (header kunci + isi)', async () => {
    exportScriptMock.mockResolvedValue({ content: ISI_SKRIP });
    renderModal();

    expect(await screen.findByText(/ROUTEX_GATEWAY/)).toBeInTheDocument();
    fireEvent.click(tombolSalin());
    expect(onCopyMock).toHaveBeenCalledTimes(1);
    const teks = onCopyMock.mock.calls[0][0] as string;
    expect(teks).toContain("export OPENAI_API_KEY='sk_live_UJI'");
    expect(teks).toContain('ROUTEX_GATEWAY');
    expect(teks).not.toContain('Gagal memuat berkas');
  });

  it('kontrol negatif (dipertahankan): saat masih memuat, klik Salin memanggil onCopy("") — ditolak induk', async () => {
    exportScriptMock.mockImplementation(() => new Promise(() => {}));
    renderModal();

    expect(await screen.findByText('Memuat skrip…')).toBeInTheDocument();
    fireEvent.click(tombolSalin());
    expect(onCopyMock).toHaveBeenCalledTimes(1);
    expect(onCopyMock).toHaveBeenCalledWith('', 'modal-full-script');
  });
});

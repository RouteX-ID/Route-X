import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { CLIExportModal } from './CLIExportModal';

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
    constructor(status: number, code: string, message: string) {
      super(message);
      this.status = status;
      this.code = code;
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

vi.mock('focus-trap-react', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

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

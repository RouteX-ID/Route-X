import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RestoreConfirmModal } from './RestoreConfirmModal';

// B-871: nama berkas pada modal konfirmasi pemulihan terpotong
// secara visual (truncate) — nama penuh wajib terbaca lewat title,
// karena mengonfirmasi pemulihan dari berkas yang salah adalah
// risiko yang nyata, bukan sekadar soal tampilan.
describe('RestoreConfirmModal — nama berkas penuh (B-871)', () => {
  it('nama berkas yang terpotong membawa title berisi nama penuh', () => {
    const nama = 'backup-routex-prod-2026-11-12-020000-dump-penuh.sql.gz';
    const berkas = new File(['isi'], nama, { type: 'application/gzip' });
    render(
      <RestoreConfirmModal
        isOpen
        isRestoring={false}
        selectedBackupFile={berkas}
        onClose={vi.fn()}
        onConfirmRestore={vi.fn()}
      />,
    );
    expect(screen.getByText(nama)).toHaveAttribute('title', nama);
  });
});

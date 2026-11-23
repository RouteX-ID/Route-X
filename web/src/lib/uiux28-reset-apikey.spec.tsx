import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CreateAPIKeyDrawer } from '../components/apikeys/CreateAPIKeyDrawer';

// Putaran Bersih UI/UX #28 — B-1242: CreateAPIKeyDrawer TIDAK
// ter-reset sesudah simpan sukses. Reset field hanya ada di
// handleResetAndClose (jalur tutup berpenjaga B-1235: Batal/X;
// jalur Esc dibuang oleh B-1522).
// Jalur sukses berbeda: handleSubmit meng-await onSubmit induk, lalu
// induk (pages/APIKeys handleCreateSubmit) menutup LANGSUNG via
// setIsCreateOpen(false) — drawer tertutup tanpa reset, sehingga
// dibuka lagi nama/field basi masih tampil.
//
// Harness di bawah meniru pola induk APIKeys PERSIS: onSubmit yang
// resolve diikuti setIsOpen(false) langsung oleh induk (bukan lewat
// handleResetAndClose drawer); onSubmit yang reject membuat induk
// tidak menutup (drawer tetap terbuka).
//
// Syarat perilaku yang dikunci:
// (a) POSITIF: submit sukses -> induk menutup -> buka lagi -> form
//     BERSIH (nama '', RPM '120', TPM '100000', anggaran '',
//     preset 'never', hari kustom 30).
// (b) NEGATIF: submit gagal (onSubmit reject) -> drawer tetap
//     terbuka dan draf BERTAHAN (tidak ikut ter-reset).
// (c) NEGATIF-penjaga B-1235 TIDAK diduplikasi di sini — perilaku
//     tutup biasa saat kotor lewat confirm sudah terkunci di
//     lib/uiux27-penjaga-tutup.spec.tsx (describe B-1235 —
//     CreateAPIKeyDrawer) dan dijalankan bersama spec ini.
// Perpustakaan asli — FocusTrap nyata (tanpa mock), pola probe
// Lane 3 Sensus #28 (PR-B).

const mockConfirm = vi.fn(async (_opsi: { title: string }) => false);

vi.mock('../context/ToastContext', () => ({
  useToast: () => ({
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
    confirmModal: (o: unknown) => mockConfirm(o as { title: string }),
  }),
}));

type FormDataKunci = {
  name: string;
  rpm_limit: number;
  tpm_limit: number;
  monthlyBudgetUsd: string;
  expiresAt?: string;
};

// Harness induk: pola APIKeys.handleCreateSubmit — sukses menutup
// langsung, gagal (reject) tidak menutup.
function HarnessInduk({ onSubmit }: { onSubmit: (fd: FormDataKunci) => Promise<void> }) {
  const [isOpen, setIsOpen] = React.useState(true);
  return (
    <>
      <CreateAPIKeyDrawer
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        onSubmit={async (fd) => {
          await onSubmit(fd);
          setIsOpen(false);
        }}
      />
      {!isOpen && (
        <button type="button" onClick={() => setIsOpen(true)}>
          Buka Lagi Uji
        </button>
      )}
    </>
  );
}

const isiFormKotor = () => {
  fireEvent.change(document.getElementById('api-key-name-drawer') as HTMLInputElement, {
    target: { value: 'Kunci Basi UIUX28' },
  });
  fireEvent.change(document.getElementById('key-rpm') as HTMLInputElement, {
    target: { value: '999' },
  });
  fireEvent.change(document.getElementById('key-tpm') as HTMLInputElement, {
    target: { value: '555000' },
  });
  fireEvent.change(document.getElementById('monthly-budget-usd') as HTMLInputElement, {
    target: { value: '50.00' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Kustom' }));
  fireEvent.change(screen.getByLabelText(/Hari kedaluwarsa kustom/), {
    target: { value: '45' },
  });
};

beforeEach(() => {
  mockConfirm.mockClear();
  mockConfirm.mockResolvedValue(false);
});

describe('B-1242 — CreateAPIKeyDrawer reset sesudah simpan sukses', () => {
  it('(a) submit sukses -> induk menutup langsung -> buka lagi: form bersih bawaan', async () => {
    const onSubmit = vi.fn(async (_fd: FormDataKunci) => undefined);
    render(<HarnessInduk onSubmit={onSubmit} />);
    isiFormKotor();
    fireEvent.submit(document.getElementById('create-api-key-form')!);
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    // Induk menutup langsung (tombol buka-lagi harness tampil).
    const bukaLagi = await screen.findByRole('button', { name: 'Buka Lagi Uji' });
    fireEvent.click(bukaLagi);
    // Form harus kembali ke keadaan awal kosong/bawaan.
    expect(
      (document.getElementById('api-key-name-drawer') as HTMLInputElement).value,
    ).toBe('');
    expect((document.getElementById('key-rpm') as HTMLInputElement).value).toBe('120');
    expect((document.getElementById('key-tpm') as HTMLInputElement).value).toBe('100000');
    expect(
      (document.getElementById('monthly-budget-usd') as HTMLInputElement).value,
    ).toBe('');
    expect(screen.getByRole('button', { name: 'Selamanya' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Kustom' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    // Hari kustom kembali 30: pilih preset Kustom, nilai yang tampil
    // harus bawaan 30, bukan 45 yang diketik sebelum submit.
    fireEvent.click(screen.getByRole('button', { name: 'Kustom' }));
    expect(
      (screen.getByLabelText(/Hari kedaluwarsa kustom/) as HTMLInputElement).value,
    ).toBe('30');
  });

  it('(b) submit gagal (onSubmit reject) -> drawer tetap terbuka, draf bertahan', async () => {
    const onSubmit = vi.fn(async (_fd: FormDataKunci): Promise<void> => {
      throw new Error('server menolak pembuatan kunci');
    });
    render(<HarnessInduk onSubmit={onSubmit} />);
    isiFormKotor();
    fireEvent.submit(document.getElementById('create-api-key-form')!);
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    // Beri kesempatan siklus submit selesai; drawer tidak ditutup
    // induk dan tidak ada reset yang membuang draf.
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Buka Lagi Uji' })).toBeNull();
      expect(
        (document.getElementById('api-key-name-drawer') as HTMLInputElement).value,
      ).toBe('Kunci Basi UIUX28');
    });
    expect((document.getElementById('key-rpm') as HTMLInputElement).value).toBe('999');
    expect((document.getElementById('key-tpm') as HTMLInputElement).value).toBe('555000');
    expect(
      (document.getElementById('monthly-budget-usd') as HTMLInputElement).value,
    ).toBe('50.00');
  });
});

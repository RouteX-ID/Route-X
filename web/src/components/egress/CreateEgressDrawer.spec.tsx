import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { CreateEgressDrawer } from './CreateEgressDrawer';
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
      create: vi.fn(),
    },
  },
}));

// B-842 — vonis HIJAU OLEH KONSTRUKSI untuk 19 formulir tanpa penjaga
// handler eksplisit: selama request pertama berjalan (pending), tombol
// submit nonaktif, dan tidak ada gestur pengguna yang dapat memicu
// submit kedua:
//   1. Klik pada tombol `disabled` tidak menjalankan aktivasi apa pun
//      (tombol nonaktif tidak dapat diaktifkan pengguna).
//   2. Implicit submission (Enter di field) menurut HTML Standard
//      §4.10.22.2 menembakkan klik ke tombol default formulir HANYA bila
//      tombol itu "has activation behavior and is not disabled" —
//      tombol default yang nonaktif ⇒ formulir tidak terkirim.
// Spec ini PERWAKILAN kelompok itu (keadaan pending lokal + Button
// bersama `disabled || isLoading` + tombol submit terasosiasi `form=`):
// ia mengunci konstruksinya — bila suatu saat tombol berhenti nonaktif
// selama pending, test ini yang pertama merah.

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

const buatDeferred = <T,>(): Deferred<T> => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

describe('CreateEgressDrawer — kirim ganda mustahil selama pending (B-842)', () => {
  it('klik pertama = 1 panggilan; klik-saat-nonaktif + Enter selama pending tetap 1; sukses tepat sekali', async () => {
    const tertunda = buatDeferred<EgressPool>();
    vi.mocked(api.egress.create).mockReturnValue(tertunda.promise);
    const onSuccess = vi.fn();
    render(<CreateEgressDrawer isOpen onClose={vi.fn()} onSuccess={onSuccess} />);

    // B-1019: field wajib kini divalidasi klien — isi sah lebih dulu
    // agar submit benar-benar mencapai API (uji B-842 adalah tentang
    // submit SAH yang tertunda, bukan submit kosong).
    fireEvent.change(document.getElementById('create-egress-name') as HTMLInputElement, {
      target: { value: 'pool-uji' },
    });
    fireEvent.change(document.getElementById('create-egress-proxy-url') as HTMLInputElement, {
      target: { value: 'socks5://user:pass@host:1080' },
    });

    const tombol = screen.getByRole('button', { name: /Simpan Pool Egress/ });
    fireEvent.click(tombol);
    expect(api.egress.create).toHaveBeenCalledTimes(1);

    // Selama pending tombol submit nonaktif — inilah penjaga konstruksinya.
    expect(tombol).toBeDisabled();

    // Klik kedua pada tombol nonaktif: tidak ada aktivasi, tidak ada submit.
    fireEvent.click(tombol);
    expect(api.egress.create).toHaveBeenCalledTimes(1);

    // Enter pada field teks selama pending: implicit submission menuju
    // tombol default yang nonaktif ⇒ tidak terkirim (ruang lingkup jsdom:
    // jsdom tidak mengimplementasikan implicit submission sama sekali,
    // jadi bagian ini pengunci regresi perilaku, sedangkan bukti
    // normatifnya adalah kutipan HTML Standard di kepala berkas ini).
    const fieldNama = document.getElementById('create-egress-name');
    if (!fieldNama) throw new Error('field nama pool tidak ditemukan');
    fireEvent.keyDown(fieldNama, { key: 'Enter' });
    fireEvent.keyPress(fieldNama, { key: 'Enter' });
    fireEvent.keyUp(fieldNama, { key: 'Enter' });
    expect(api.egress.create).toHaveBeenCalledTimes(1);

    // Selesaikan request: jalur sukses berjalan tepat satu kali.
    await act(async () => {
      tertunda.resolve({} as EgressPool);
    });
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(api.egress.create).toHaveBeenCalledTimes(1);
  });
});

describe('CreateEgressDrawer — fokus terlihat sakelar URL proxy (B-861)', () => {
  it('tombol Tampilkan/Sembunyikan membawa cincin focus-visible pola saudara', () => {
    render(<CreateEgressDrawer isOpen onClose={vi.fn()} onSuccess={vi.fn()} />);
    const tombol = screen.getByRole('button', { name: 'Tampilkan' });
    expect(tombol).toHaveClass('focus-visible:ring-2', 'focus-visible:ring-accent');
  });
});

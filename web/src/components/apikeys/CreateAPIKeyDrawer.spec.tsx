import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CreateAPIKeyDrawer } from './CreateAPIKeyDrawer';

// Spec komponen pemakai Drawer: focus-trap-react di-mock seperti spec
// drawer pemakai lainnya (perilaku trap primitif dikunci Drawer.spec
// dengan trap asli). Yang dikunci di sini adalah kabel aksesibilitas
// formulirnya.
vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../../test/mock-bersama');
  return { default: Passthrough };
});

vi.mock('../../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../../test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ confirmModal: vi.fn() })) };
});

// B-1846: RPM/TPM kini lewat InputBilangan (pola B-1843) — galat
// pasangan 'key-batas-galat' (B-812) diganti galat per-field seketika
// + submit ditahan saluran FE-21. Pecahan tidak lagi sampai ke
// validasi submit: ia ditolak saat mengetik dengan pesan yang jujur.
describe('CreateAPIKeyDrawer (B-1846)', () => {
  it('B-1846: RPM pecahan → galat per-field seketika, submit ditahan, onSubmit tidak dipanggil', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<CreateAPIKeyDrawer isOpen onClose={vi.fn()} onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText(/Nama Kunci Klien/), { target: { value: 'Kunci Uji' } });
    const rpm = screen.getByLabelText(/Batas Permintaan \(RPM\)/);
    fireEvent.change(rpm, { target: { value: '1.5' } });
    const pesan = await screen.findByText('Masukkan bilangan bulat yang sah (tanpa desimal).');
    expect(pesan).toHaveAttribute('role', 'alert');
    expect(rpm).toHaveAttribute('aria-invalid', 'true');
    fireEvent.click(screen.getByRole('button', { name: /Hasilkan Kunci API/ }));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('B-1846: RPM/TPM sah diteruskan sebagai bilangan ke onSubmit', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<CreateAPIKeyDrawer isOpen onClose={vi.fn()} onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText(/Nama Kunci Klien/), { target: { value: 'Kunci Uji' } });
    fireEvent.change(screen.getByLabelText(/Batas Permintaan \(RPM\)/), { target: { value: '200' } });
    fireEvent.change(screen.getByLabelText(/Batas Token \(TPM\)/), { target: { value: '5000' } });
    fireEvent.click(screen.getByRole('button', { name: /Hasilkan Kunci API/ }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ rpm_limit: 200, tpm_limit: 5000 }),
    );
  });

  it('B-1846: RPM/TPM memakai type="text" + inputMode="numeric" (pola B-1843)', () => {
    render(<CreateAPIKeyDrawer isOpen onClose={vi.fn()} onSubmit={vi.fn().mockResolvedValue(undefined)} />);
    for (const label of [/Batas Permintaan \(RPM\)/, /Batas Token \(TPM\)/]) {
      const field = screen.getByLabelText(label) as HTMLInputElement;
      expect(field.type).toBe('text');
      expect(field.getAttribute('inputmode')).toBe('numeric');
    }
  });
});

// B-831: judul grup Masa Berlaku bukan <label> lagi.
describe('CreateAPIKeyDrawer (B-831)', () => {
  it('B-831: judul grup Masa Berlaku dirender sebagai span, bukan label', () => {
    render(<CreateAPIKeyDrawer isOpen onClose={vi.fn()} onSubmit={vi.fn().mockResolvedValue(undefined)} />);
    // Q-11: parentetikal Inggris "(Expiration Badge)" dibuang dari
    // judul grup — teksnya kini "Masa Berlaku Kunci" saja; asersi
    // B-831 (span, bukan label) tidak berubah.
    const judul = screen.getByText('Masa Berlaku Kunci');
    expect(judul.tagName).toBe('SPAN');
  });
});

// B-917: preset kedaluwarsa adalah kelompok pilihan bersegmen — keadaan
// aktif wajib terumumkan lewat aria-pressed, bukan warna saja.
describe('CreateAPIKeyDrawer — aria-pressed preset (B-917)', () => {
  it('preset aktif ber-aria-pressed true, lainnya false; klik memindahkan keadaan', () => {
    render(<CreateAPIKeyDrawer isOpen onClose={vi.fn()} onSubmit={vi.fn().mockResolvedValue(undefined)} />);
    const selamanya = screen.getByRole('button', { name: 'Selamanya' });
    const tigaPuluh = screen.getByRole('button', { name: '30 Hari' });
    expect(selamanya).toHaveAttribute('aria-pressed', 'true');
    expect(tigaPuluh).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(tigaPuluh);
    expect(tigaPuluh).toHaveAttribute('aria-pressed', 'true');
    expect(selamanya).toHaveAttribute('aria-pressed', 'false');
  });
});

// B-944 (Putaran Bersih UI/UX #16): nama + anggaran seformulir RPM/TPM
// wajib berkabel GalatField yang sama — sebelumnya hanya toast, sementara
// pasangan RPM/TPM sudah inline (B-812). Pesan persis pesan toast lama.
describe('CreateAPIKeyDrawer — galat inline nama + anggaran (B-944)', () => {
  it('nama kosong → galat terhubung ke field nama', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<CreateAPIKeyDrawer isOpen onClose={vi.fn()} onSubmit={onSubmit} />);
    const nama = screen.getByLabelText(/Nama Kunci Klien/);
    fireEvent.click(screen.getByRole('button', { name: /Hasilkan Kunci API/ }));
    const pesan = await screen.findByText('Nama kunci wajib diisi.');
    expect(pesan.id).toBe('api-key-name-galat');
    expect(pesan).toHaveAttribute('role', 'alert');
    expect(nama).toHaveAttribute('aria-invalid', 'true');
    expect(nama.getAttribute('aria-describedby')).toContain('api-key-name-galat');
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('anggaran tidak valid → galat terhubung ke field anggaran', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<CreateAPIKeyDrawer isOpen onClose={vi.fn()} onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText(/Nama Kunci Klien/), { target: { value: 'Kunci Uji' } });
    const anggaran = screen.getByLabelText(/Batas Anggaran Bulanan/);
    fireEvent.change(anggaran, { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: /Hasilkan Kunci API/ }));
    const pesan = await screen.findByText(/Format jumlah tidak valid/);
    expect(pesan.id).toBe('key-anggaran-galat');
    expect(pesan).toHaveAttribute('role', 'alert');
    expect(anggaran).toHaveAttribute('aria-invalid', 'true');
    expect(anggaran.getAttribute('aria-describedby')).toContain('key-anggaran-galat');
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('CreateAPIKeyDrawer (B-1601 kejujuran awalan kunci)', () => {
  it('teks drawer menyebut sk_test_ dan tidak mengklaim sk_live_', () => {
    render(
      <CreateAPIKeyDrawer isOpen onClose={vi.fn()} onSubmit={vi.fn()} />
    );
    // W-01 (Polesan #9): Drawer dirender lewat portal ke document.body,
    // jadi teks drawer dibaca dari body, bukan wadah render.
    expect(document.body.textContent).toContain('sk_test_');
    expect(document.body.textContent).not.toContain('sk_live_');
  });
});

// B-1805 (sapuan backlog): saluran validitas FE-21 di konsumen
// CreateAPIKeyDrawer — hari kedaluwarsa kustom tak sah menahan submit.
describe('CreateAPIKeyDrawer — saluran validitas hari kedaluwarsa (B-1805)', () => {
  it('hari kustom dikosongkan → submit tertahan; diperbaiki → submit jalan', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<CreateAPIKeyDrawer isOpen onClose={vi.fn()} onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText(/Nama Kunci Klien/), { target: { value: 'Kunci Uji' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kustom' }));
    const hari = screen.getByLabelText('Hari kedaluwarsa kustom');
    fireEvent.change(hari, { target: { value: '' } });
    expect(hari).toHaveAttribute('aria-invalid', 'true');
    fireEvent.click(screen.getByRole('button', { name: /Hasilkan Kunci API/ }));
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.change(hari, { target: { value: '45' } });
    fireEvent.click(screen.getByRole('button', { name: /Hasilkan Kunci API/ }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0].expiresAt).toBeDefined();
  });
});

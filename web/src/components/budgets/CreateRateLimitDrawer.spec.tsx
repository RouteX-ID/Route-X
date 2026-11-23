import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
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
    const rpm = screen.getByLabelText(/Req \/ Menit/);
    const tpm = screen.getByLabelText(/Token \/ Menit/);
    const rps = screen.getByLabelText(/Req \/ Detik/);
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

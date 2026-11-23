import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { CreateRuleDrawer } from './CreateRuleDrawer';

// B-858 (Putaran Bersih UI/UX #5): pemicu "Pengaturan Lanjutan" adalah
// pemicu lipat — konvensi proyek (InfoBanner dan lima pemicu patuh
// lain) menuntut aria-expanded terikat state agar keadaan terbuka
// terumumkan ke teknologi bantu. Pola mock mengikuti EditRuleDrawer.spec.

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
    routing: {
      create: vi.fn(async () => ({ id: 'rule-uji' })),
    },
  },
}));

vi.mock('../../context/ToastContext', () => ({
  useToast: () => ({
    toast: { success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() },
    showToast: vi.fn(),
    confirmModal: vi.fn(async () => true),
  }),
}));

vi.mock('focus-trap-react', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

describe('CreateRuleDrawer — disclosure Pengaturan Lanjutan (B-858)', () => {
  it('pemicu membawa aria-expanded yang mengikuti state buka/tutup', () => {
    render(
      <CreateRuleDrawer
        isOpen
        onClose={vi.fn()}
        models={[]}
        providers={[]}
        onSuccess={vi.fn()}
      />,
    );
    const pemicu = screen.getByRole('button', { name: /Pengaturan Lanjutan/ });
    expect(pemicu).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(pemicu);
    expect(pemicu).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(pemicu);
    expect(pemicu).toHaveAttribute('aria-expanded', 'false');
  });
});

// B-926: validasi kirim drawer tidak boleh toast-saja — galat model dan
// galat pemetaan provider terhubung ke Select-nya (aria-invalid +
// aria-describedby ke pesan, pola Select/B-812).
describe('CreateRuleDrawer — galat inline terhubung field (B-926)', () => {
  it('kirim tanpa model: Select Target Model ber-aria-invalid + pesan terhubung', async () => {
    render(
      <CreateRuleDrawer isOpen onClose={vi.fn()} models={[]} providers={[]} onSuccess={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Buat Aturan|Simpan/ }));
    const pemicu = await screen.findByLabelText(/Target Model/);
    expect(pemicu).toHaveAttribute('aria-invalid', 'true');
    const terhubung = pemicu.getAttribute('aria-describedby');
    expect(terhubung).toBeTruthy();
    expect(document.getElementById(terhubung as string)?.textContent).toMatch(/model/i);
  });
});

// B-926 (jalur kedua): provider yang tidak memetakan model target
// ditolak server — galatnya terhubung ke Select Target Provider.
describe('CreateRuleDrawer — galat pemetaan provider terhubung field (B-926)', () => {
  it('provider tak-pemeta menandai Select provider ber-aria-invalid + pesan terhubung', async () => {
    const modelTanpaProv = {
      id: 'm-x', model_id: 'gpt-x', display_name: 'GPT X', capabilities: [],
      enabled: true, routing_priority: 0, created_at: '', updated_at: '',
      providers: [],
    };
    const prov = {
      id: 'p-x', name: 'prov-x', display_name: 'Provider X', kind: 'openai',
      base_url: 'https://x.test', enabled: true, priority: 1, weight: 1,
      timeout_ms: 10000, max_retries: 2, consecutive_failures: 0, created_at: '', updated_at: '',
    };
    render(
      <CreateRuleDrawer
        isOpen
        onClose={vi.fn()}
        models={[modelTanpaProv as never]}
        providers={[prov as never]}
        onSuccess={vi.fn()}
      />,
    );
    // Pilih model.
    fireEvent.click(screen.getByLabelText(/Target Model/));
    fireEvent.click(await screen.findByRole('option', { name: /GPT X/ }));
    // Pilih provider yang tidak memetakan model itu.
    fireEvent.click(screen.getByLabelText(/Target Provider/));
    fireEvent.click(await screen.findByRole('option', { name: /Provider X/ }));
    fireEvent.click(screen.getByRole('button', { name: /Simpan Aturan/ }));
    const pemicu = await screen.findByLabelText(/Target Provider/);
    expect(pemicu).toHaveAttribute('aria-invalid', 'true');
    const terhubung = pemicu.getAttribute('aria-describedby');
    expect(terhubung).toBeTruthy();
    expect(document.getElementById(terhubung as string)?.textContent).toMatch(/tidak memetakan model/i);
  });
});

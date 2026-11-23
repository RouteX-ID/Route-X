import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { EditRuleDrawer } from '../components/routing/EditRuleDrawer';
import { adaPerubahanBelumTersimpan } from './penjagaNavigasi';
import type { Model, Provider, RoutingRule } from '../types';

// Putaran Bersih UI/UX #28 — B-1241: EditRuleDrawer SELALU kotor
// sejak dibuka. Efek inisialisasi [rule, isOpen, models] memasang
// penanda init (ref) di akhir efeknya, dan efek penangkap potret
// (tanpa dependensi) berjalan dalam PASS EFEK YANG SAMA dengan
// closure dari render pra-inisialisasi — potret yang tertangkap
// adalah keadaan SEBELUM inisialisasi, sehingga render berikutnya
// (nilai terinisialisasi) selalu berbeda dan formKotor=true tanpa
// edit apa pun. Akibatnya klik Batal memicu dialog buang dan
// registrasi useDaftarkanPemeriksaKotor mewarisi kekotoran semu
// ke penjaga navigasi global.
//
// Spec ini mengunci perilaku sehat:
// (a) NEGATIF: buka drawer, inisialisasi selesai -> registri
//     bersih, Batal menutup langsung tanpa confirm.
// (b) POSITIF: edit nyata -> registri kotor, Batal memicu
//     confirm 1x.
// (c) Buka aturan LAIN sesudahnya -> kembali bersih (potret
//     per aturan yang dibuka).
// Pustaka asli; mock hanya useToast/confirmModal + api/client
// seperti probe Lane 3 Sensus #28; registri penjagaNavigasi ASLI.
// MERAH di basis b6bd8e3d, HIJAU sesudah perbaikan.

const mockConfirm = vi.fn(async (_opsi: { title: string }) => false);

vi.mock('../context/ToastContext', () => ({
  useToast: () => ({
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
    confirmModal: (o: unknown) => mockConfirm(o as { title: string }),
  }),
}));

vi.mock('../api/client', () => ({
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
    models: {
      pricingHistory: vi.fn(async () => ({ items: [] })),
      pricingReference: vi.fn(async () => ({ available: false })),
    },
    routing: {
      update: vi.fn(async () => ({})),
    },
  },
}));

const MODEL = {
  id: 'model-1',
  model_id: 'intern-s2',
  display_name: 'Intern S2',
  family: 'InternLM',
  providers: [],
} as unknown as Model;

const buatRule = (id: string, name: string): RoutingRule =>
  ({
    id,
    name,
    description: 'deskripsi biasa',
    priority: 100,
    strategy: 'priority',
    max_attempts: 3,
    backoff_ms: 200,
    failure_threshold: 5,
    open_duration_ms: 30000,
    half_open_probes: 2,
    match_model_id: 'model-1',
    providers: [],
    virtual_alias: '',
  }) as unknown as RoutingRule;

const RULE = buatRule('rule-1', 'Aturan Uji Lane3');
const RULE_LAIN = buatRule('rule-2', 'Aturan Lain Kedua');

beforeEach(() => {
  mockConfirm.mockClear();
  mockConfirm.mockResolvedValue(false);
});

describe('B-1241 — potret EditRuleDrawer sesudah inisialisasi', () => {
  it('(a) tanpa edit: registri bersih dan Batal menutup tanpa dialog', async () => {
    const onClose = vi.fn();
    render(
      <EditRuleDrawer
        isOpen
        onClose={onClose}
        rule={RULE}
        models={[MODEL]}
        providers={[] as Provider[]}
        onSuccess={vi.fn()}
      />,
    );
    // Tunggu inisialisasi selesai: field nama memuat nama aturan.
    await waitFor(() =>
      expect((document.getElementById('edit-rule-nama') as HTMLInputElement)?.value).toBe(
        'Aturan Uji Lane3',
      ),
    );
    // Beri kesempatan efek penangkap potret berjalan.
    await waitFor(() => expect(adaPerubahanBelumTersimpan()).toBe(false));
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Batal' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it('(b) edit nyata: registri kotor dan Batal memicu confirm 1x', async () => {
    const onClose = vi.fn();
    render(
      <EditRuleDrawer
        isOpen
        onClose={onClose}
        rule={RULE}
        models={[MODEL]}
        providers={[] as Provider[]}
        onSuccess={vi.fn()}
      />,
    );
    await waitFor(() =>
      expect((document.getElementById('edit-rule-nama') as HTMLInputElement)?.value).toBe(
        'Aturan Uji Lane3',
      ),
    );
    await waitFor(() => expect(adaPerubahanBelumTersimpan()).toBe(false));
    fireEvent.change(document.getElementById('edit-rule-nama') as HTMLInputElement, {
      target: { value: 'Aturan Uji Diubah' },
    });
    await waitFor(() => expect(adaPerubahanBelumTersimpan()).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: 'Batal' }));
    await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
    // Confirm menolak buang (false) -> drawer tidak ditutup.
    expect(onClose).not.toHaveBeenCalled();
  });

  it('(c) buka aturan lain sesudahnya: kembali bersih (potret per-buka)', async () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <EditRuleDrawer
        isOpen
        onClose={onClose}
        rule={RULE}
        models={[MODEL]}
        providers={[] as Provider[]}
        onSuccess={vi.fn()}
      />,
    );
    await waitFor(() =>
      expect((document.getElementById('edit-rule-nama') as HTMLInputElement)?.value).toBe(
        'Aturan Uji Lane3',
      ),
    );
    await waitFor(() => expect(adaPerubahanBelumTersimpan()).toBe(false));
    // Edit nyata pada aturan pertama agar potret lama terbukti
    // tidak bocor ke pembukaan berikutnya.
    fireEvent.change(document.getElementById('edit-rule-nama') as HTMLInputElement, {
      target: { value: 'Aturan Uji Diubah' },
    });
    await waitFor(() => expect(adaPerubahanBelumTersimpan()).toBe(true));
    // Tutup, lalu buka aturan lain.
    rerender(
      <EditRuleDrawer
        isOpen={false}
        onClose={onClose}
        rule={RULE_LAIN}
        models={[MODEL]}
        providers={[] as Provider[]}
        onSuccess={vi.fn()}
      />,
    );
    rerender(
      <EditRuleDrawer
        isOpen
        onClose={onClose}
        rule={RULE_LAIN}
        models={[MODEL]}
        providers={[] as Provider[]}
        onSuccess={vi.fn()}
      />,
    );
    await waitFor(() =>
      expect((document.getElementById('edit-rule-nama') as HTMLInputElement)?.value).toBe(
        'Aturan Lain Kedua',
      ),
    );
    await waitFor(() => expect(adaPerubahanBelumTersimpan()).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Batal' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(mockConfirm).not.toHaveBeenCalled();
  });
});

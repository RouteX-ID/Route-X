import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CreateRuleDrawer } from './CreateRuleDrawer';
import { api } from '../../api/client';

// B-858 (Putaran Bersih UI/UX #5): pemicu "Pengaturan Lanjutan" adalah
// pemicu lipat — konvensi proyek (InfoBanner dan lima pemicu patuh
// lain) menuntut aria-expanded terikat state agar keadaan terbuka
// terumumkan ke teknologi bantu. Pola mock mengikuti EditRuleDrawer.spec.

vi.mock('../../api/client', async () => {
  const { ApiErrorMock } = await import('../../test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      routing: {
        create: vi.fn(async () => ({ id: 'rule-uji' })),
      },
    },
  };
});

vi.mock('../../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../../test/mock-bersama');
  return { useToast: buatUseToastMock() };
});

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../../test/mock-bersama');
  return { default: Passthrough };
});

describe('CreateRuleDrawer — disclosure Pengaturan Lanjutan (B-858)', () => {
  it('pemicu membawa aria-expanded yang mengikuti state buka/tutup', () => {
    render(
      <CreateRuleDrawer
        isOpen
        onClose={vi.fn()}
        models={[]}
        providers={[]}
        onReconcile={vi.fn()}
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
      <CreateRuleDrawer isOpen onClose={vi.fn()} models={[]} providers={[]} onReconcile={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Buat Aturan|Simpan/ }));
    const pemicu = await screen.findByLabelText(/Target Model/);
    expect(pemicu).toHaveAttribute('aria-invalid', 'true');
    const terhubung = pemicu.getAttribute('aria-describedby');
    expect(terhubung).toBeTruthy();
    expect(document.getElementById(terhubung as string)?.textContent).toMatch(/model/i);
  });
});

// FE-21 (issue #49): teks angka tak sah di kolom InputBilangan
// (attempts Combo maupun field Pengaturan Lanjutan) WAJIB menahan
// submit — sebelum perbaikan, submit tetap memanggil API dengan
// nilai lama selagi kolom menampilkan galat.
describe('CreateRuleDrawer — submit tertahan saat kolom angka tak sah (FE-21)', () => {
  const MODELS = [
    {
      id: 'm-1', model_id: 'gpt-5', display_name: 'GPT-5', capabilities: [],
      enabled: true, routing_priority: 0, created_at: '', updated_at: '', providers: [],
    },
    {
      id: 'm-2', model_id: 'gemini-2-5-pro', display_name: 'Gemini 2.5 Pro', capabilities: [],
      enabled: true, routing_priority: 0, created_at: '', updated_at: '', providers: [],
    },
  ];

  beforeEach(() => {
    vi.mocked(api.routing.create).mockClear();
  });

  const isiComboSah = async () => {
    fireEvent.click(screen.getByRole('button', { name: /Failover & Kaskade Combo/ }));
    fireEvent.click(screen.getByLabelText('Tambah Model'));
    fireEvent.click(screen.getByLabelText('Model urutan 1'));
    fireEvent.click(await screen.findByRole('option', { name: /GPT-5/ }));
    fireEvent.click(screen.getByLabelText('Tambah Model'));
    fireEvent.click(screen.getByLabelText('Model urutan 2'));
    fireEvent.click(await screen.findByRole('option', { name: /Gemini 2.5 Pro/ }));
  };

  it('attempts Combo dikosongkan → Simpan TIDAK memanggil API', async () => {
    render(
      <CreateRuleDrawer
        isOpen
        onClose={vi.fn()}
        models={MODELS as never}
        providers={[]}
        onReconcile={vi.fn()}
      />,
    );
    await isiComboSah();
    fireEvent.change(screen.getByLabelText('Anggaran Percobaan'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Aturan/ }));
    await waitFor(() => {
      expect(screen.getByLabelText('Anggaran Percobaan')).toHaveAttribute('aria-invalid', 'true');
    });
    expect(api.routing.create).not.toHaveBeenCalled();
  });

  it('attempts Combo sah → Simpan memanggil API (kontrol positif)', async () => {
    render(
      <CreateRuleDrawer
        isOpen
        onClose={vi.fn()}
        models={MODELS as never}
        providers={[]}
        onReconcile={vi.fn()}
      />,
    );
    await isiComboSah();
    fireEvent.click(screen.getByRole('button', { name: /Simpan Aturan/ }));
    await waitFor(() => {
      expect(api.routing.create).toHaveBeenCalledTimes(1);
    });
  });

  it('field Lanjutan "Maksimal Percobaan" dikosongkan → Simpan TIDAK memanggil API', async () => {
    render(
      <CreateRuleDrawer
        isOpen
        onClose={vi.fn()}
        models={MODELS as never}
        providers={[]}
        onReconcile={vi.fn()}
      />,
    );
    // Pilih model target agar jalur model_only sah selain kolom ini.
    fireEvent.click(screen.getByLabelText(/Target Model/));
    fireEvent.click(await screen.findByRole('option', { name: /GPT-5/ }));
    fireEvent.click(screen.getByRole('button', { name: /Pengaturan Lanjutan/ }));
    fireEvent.change(screen.getByLabelText('Maksimal Percobaan'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Aturan/ }));
    expect(api.routing.create).not.toHaveBeenCalled();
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
        onReconcile={vi.fn()}
      />,
    );
    // Pilih model.
    fireEvent.click(screen.getByLabelText(/Target Model/));
    fireEvent.click(await screen.findByRole('option', { name: /GPT X/ }));
    // Pilih provider yang tidak memetakan model itu.
    fireEvent.click(screen.getByLabelText(/Target Penyedia/));
    fireEvent.click(await screen.findByRole('option', { name: /Provider X/ }));
    fireEvent.click(screen.getByRole('button', { name: /Simpan Aturan/ }));
    const pemicu = await screen.findByLabelText(/Target Penyedia/);
    expect(pemicu).toHaveAttribute('aria-invalid', 'true');
    const terhubung = pemicu.getAttribute('aria-describedby');
    expect(terhubung).toBeTruthy();
    expect(document.getElementById(terhubung as string)?.textContent).toMatch(/tidak memetakan model/i);
  });
});

// Ronde 6 temuan 2+4: penyelesaian Buat Aturan lama
// tidak mengosongkan draf drawer berikutnya dan
// indikator simpan sesi baru tidak terkunci warisan.
describe('CreateRuleDrawer — draf baru vs penyelesaian lama (ronde 6)', () => {
  it('selesai A sesudah B terisi: draf B utuh, B tidak tertutup, tombol B aktif', async () => {
    let selesaikan!: (v: never) => void;
    vi.mocked(api.routing.create).mockImplementationOnce(
      () => new Promise((res) => { selesaikan = res as (v: never) => void; }),
    );
    const onClose = vi.fn();
    const onReconcile = vi.fn();
    const models = [{
      id: 'm-1', model_id: 'gpt-5', display_name: 'GPT-5', capabilities: [],
      enabled: true, routing_priority: 0, created_at: '', updated_at: '', providers: [],
    }];
    const props = { onClose, models: models as never, providers: [], onReconcile };
    const { rerender } = render(<CreateRuleDrawer isOpen {...props} />);
    fireEvent.change(screen.getByLabelText(/Nama Aturan/), { target: { value: 'aturan-a' } });
    fireEvent.click(screen.getByLabelText(/Target Model/));
    fireEvent.click(await screen.findByRole('option', { name: /GPT-5/ }));
    fireEvent.click(screen.getByRole('button', { name: /Simpan Aturan/ }));
    expect(api.routing.create).toHaveBeenCalledTimes(1);

    rerender(<CreateRuleDrawer isOpen={false} {...props} />);
    rerender(<CreateRuleDrawer isOpen {...props} />);
    fireEvent.change(screen.getByLabelText(/Nama Aturan/), { target: { value: 'draf-b' } });
    expect(screen.getByRole('button', { name: /Simpan Aturan/ })).not.toBeDisabled();

    const { act } = await import('@testing-library/react');
    await act(async () => { selesaikan({ id: 'r-a' } as never); });
    expect(screen.getByLabelText(/Nama Aturan/)).toHaveValue('draf-b');
    expect(onClose).not.toHaveBeenCalled();
    expect(onReconcile).toHaveBeenCalledTimes(1);
  });
});

// Blacksmith PR h-black01#1 ronde 8 temuan 7+10 (sapuan).
describe('CreateRuleDrawer — rekonsiliasi galat + dedup dijelaskan (ronde 8)', () => {
  const modelsR8 = [{
    id: 'm-1', model_id: 'gpt-5', display_name: 'GPT-5', capabilities: [],
    enabled: true, routing_priority: 0, created_at: '', updated_at: '', providers: [],
  }];
  const isiSah = async (nama: string) => {
    fireEvent.change(screen.getByLabelText(/Nama Aturan/), {
      target: { value: nama },
    });
    fireEvent.click(screen.getByLabelText(/Target Model/));
    fireEvent.click(await screen.findByRole('option', { name: /GPT-5/ }));
  };

  beforeEach(() => {
    vi.mocked(api.routing.create).mockClear();
    vi.mocked(api.routing.create).mockResolvedValue({ id: 'rule-uji' } as never);
  });

  it('temuan 7: create menolak — onReconcile tepat sekali, drawer tidak ditutup sebagai sukses', async () => {
    vi.mocked(api.routing.create).mockRejectedValueOnce(
      new Error('respons hilang'),
    );
    const onClose = vi.fn();
    const onReconcile = vi.fn();
    render(
      <CreateRuleDrawer
        isOpen
        onClose={onClose}
        models={modelsR8 as never}
        providers={[]}
        onReconcile={onReconcile}
      />,
    );
    await isiSah('aturan-r8-galat');
    fireEvent.click(screen.getByRole('button', { name: /Simpan Aturan/ }));
    await waitFor(() => expect(onReconcile).toHaveBeenCalledTimes(1));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/Nama Aturan/)).toHaveValue('aturan-r8-galat');
  });

  it('temuan 10: submit identik kedua selagi POST pertama berjalan — ditolak dengan penjelasan, tanpa POST/rekonsiliasi kedua', async () => {
    let selesaikan!: (v: never) => void;
    vi.mocked(api.routing.create).mockImplementationOnce(
      () => new Promise((res) => { selesaikan = res as (v: never) => void; }),
    );
    const onReconcile = vi.fn();
    const props = {
      onClose: vi.fn(),
      models: modelsR8 as never,
      providers: [],
      onReconcile,
    };
    const { rerender } = render(<CreateRuleDrawer isOpen {...props} />);
    await isiSah('aturan-r8-dedup');
    fireEvent.click(screen.getByRole('button', { name: /Simpan Aturan/ }));
    expect(api.routing.create).toHaveBeenCalledTimes(1);
    // Batal + buka lagi, isi payload identik, submit lagi.
    rerender(<CreateRuleDrawer isOpen={false} {...props} />);
    rerender(<CreateRuleDrawer isOpen {...props} />);
    await isiSah('aturan-r8-dedup');
    fireEvent.click(screen.getByRole('button', { name: /Simpan Aturan/ }));
    expect(api.routing.create).toHaveBeenCalledTimes(1);
    expect(onReconcile).not.toHaveBeenCalled();
    const { act } = await import('@testing-library/react');
    await act(async () => { selesaikan({ id: 'r-r8' } as never); });
    expect(onReconcile).toHaveBeenCalledTimes(1);
  });
});

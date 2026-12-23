import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { EditRuleDrawer } from './EditRuleDrawer';
import type { Model, Provider, RoutingRule } from '../../types';

// Regresi audit3 V-FF-01 + V-FF-10:
// - V-FF-01: menyimpan edit aturan model_only yang terikat ke >= 2 provider
//   menghapus seluruh ikatannya (payload lama selalu provider_ids: [] dan
//   weights: {}), karena pilihan tunggal drawer tidak bisa menampilkan
//   ikatan multi-provider dan inisialisasinya menjadi ''.
// - V-FF-10: max_attempts selalu ditimpa 1 walau field-nya diisi lain.

const payloadStore = {
  update: null as Record<string, unknown> | null,
};

// Ronde 8 temuan 7: update dapat dikendalikan per uji
// (galat transport) tanpa mengubah perilaku bawaan.
const mockUpdate = vi.fn(
  async (_id: string, data: Record<string, unknown>) => {
    payloadStore.update = data;
    return { id: _id };
  },
);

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
        update: (id: string, data: Record<string, unknown>) =>
          mockUpdate(id, data),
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

const MODEL: Model = {
  id: 'm-1',
  model_id: 'gpt-uji',
  display_name: 'GPT Uji',
  capabilities: [],
  enabled: true,
  routing_priority: 0,
  created_at: '',
  updated_at: '',
  providers: [
    {
      provider_id: 'prov-a',
      provider_name: 'Provider A',
      display_name: 'Provider A',
      upstream_model_name: 'gpt-uji-a',
    },
  ],
};

const PROVIDERS: Provider[] = [
  {
    id: 'prov-a', name: 'provider-a', display_name: 'Provider A', kind: 'openai',
    base_url: 'https://a.test', enabled: true, priority: 1, weight: 1,
    timeout_ms: 10000, max_retries: 2, consecutive_failures: 0, created_at: '', updated_at: '',
  },
  {
    id: 'prov-b', name: 'provider-b', display_name: 'Provider B', kind: 'openai',
    base_url: 'https://b.test', enabled: true, priority: 2, weight: 1,
    timeout_ms: 10000, max_retries: 2, consecutive_failures: 0, created_at: '', updated_at: '',
  },
];

const RULE: RoutingRule = {
  id: 'r-1',
  name: 'aturan-multi',
  description: '[model_only] aturan uji',
  priority: 100,
  match_model_id: 'm-1',
  match_capabilities: [],
  strategy: 'priority',
  max_attempts: 4,
  backoff_ms: 200,
  failure_threshold: 5,
  open_duration_ms: 30000,
  half_open_probes: 2,
  enabled: true,
  created_at: '',
  updated_at: '',
  providers: [
    { provider_id: 'prov-a', position: 0, weight: 5 },
    { provider_id: 'prov-b', position: 1, weight: 7 },
  ],
};

describe('EditRuleDrawer — ikatan provider & max_attempts (V-FF-01/V-FF-10)', () => {
  beforeEach(() => {
    payloadStore.update = null;
  });

  it('edit nama saja mempertahankan ikatan multi-provider, bobot, dan max_attempts', async () => {
    render(
      <EditRuleDrawer
        isOpen={true}
        onClose={vi.fn()}
        rule={RULE}
        models={[MODEL]}
        providers={PROVIDERS}
        onReconcile={vi.fn()}
      />
    );

    const nama = await screen.findByDisplayValue('aturan-multi');
    fireEvent.change(nama, { target: { value: 'aturan-multi-baru' } });

    fireEvent.click(screen.getByRole('button', { name: /simpan perubahan/i }));

    await waitFor(() => {
      expect(payloadStore.update).not.toBeNull();
    });
    expect(payloadStore.update).toMatchObject({
      name: 'aturan-multi-baru',
      provider_ids: ['prov-a', 'prov-b'],
      weights: { 'prov-a': 5, 'prov-b': 7 },
      max_attempts: 4,
    });
  });
});

describe('EditRuleDrawer — penjaga simpan saat sumber gagal (B-490)', () => {
  beforeEach(() => {
    payloadStore.update = null;
  });

  it('sumberGagal terisi → tombol simpan nonaktif dan banner tampil', async () => {
    render(
      <EditRuleDrawer
        isOpen={true}
        onClose={vi.fn()}
        rule={RULE}
        models={[]}
        providers={[]}
        onReconcile={vi.fn()}
        sumberGagal="model (jaringan putus)"
      />
    );

    expect(
      await screen.findByText(/Daftar gagal dimuat: model \(jaringan putus\)/)
    ).toBeInTheDocument();
    const simpan = screen.getByRole('button', { name: /simpan perubahan/i });
    expect(simpan).toBeDisabled();
    expect(payloadStore.update).toBeNull();
  });

  it('tanpa sumberGagal → tombol simpan aktif', async () => {
    render(
      <EditRuleDrawer
        isOpen={true}
        onClose={vi.fn()}
        rule={RULE}
        models={[MODEL]}
        providers={PROVIDERS}
        onReconcile={vi.fn()}
        sumberGagal={null}
      />
    );
    const simpan = await screen.findByRole('button', { name: /simpan perubahan/i });
    expect(simpan).not.toBeDisabled();
  });
});

describe('EditRuleDrawer — disclosure Pengaturan Lanjutan (B-858)', () => {
  it('pemicu membawa aria-expanded yang mengikuti state buka/tutup', () => {
    render(
      <EditRuleDrawer
        isOpen={true}
        onClose={vi.fn()}
        rule={RULE}
        models={[MODEL]}
        providers={PROVIDERS}
        onReconcile={vi.fn()}
      />
    );
    const pemicu = screen.getByRole('button', { name: /Pengaturan Lanjutan/ });
    expect(pemicu).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(pemicu);
    expect(pemicu).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(pemicu);
    expect(pemicu).toHaveAttribute('aria-expanded', 'false');
  });
});

// FE-21 (issue #49): teks angka tak sah (attempts Combo maupun
// field Pengaturan Lanjutan) WAJIB menahan simpan — sebelum
// perbaikan, simpan tetap memanggil API dengan nilai lama selagi
// kolom menampilkan galat.
describe('EditRuleDrawer — simpan tertahan saat kolom angka tak sah (FE-21)', () => {
  const MODEL2: Model = {
    ...MODEL,
    id: 'm-2',
    model_id: 'gpt-uji-2',
    display_name: 'GPT Uji 2',
    providers: [],
  };

  const RULE_COMBO: RoutingRule = {
    ...RULE,
    id: 'r-2',
    name: 'aturan-combo',
    description: 'Combo uji',
    match_model_id: 'm-1',
    pipeline: { strategy: 'priority', attempts: 3, models: ['gpt-uji', 'gpt-uji-2'] },
    providers: [],
  };

  beforeEach(() => {
    payloadStore.update = null;
  });

  it('attempts Combo dikosongkan → Simpan TIDAK memanggil API', async () => {
    render(
      <EditRuleDrawer
        isOpen={true}
        onClose={vi.fn()}
        rule={RULE_COMBO}
        models={[MODEL, MODEL2]}
        providers={PROVIDERS}
        onReconcile={vi.fn()}
      />
    );
    const attempts = await screen.findByLabelText('Anggaran Percobaan');
    fireEvent.change(attempts, { target: { value: '' } });
    await waitFor(() => {
      expect(screen.getByLabelText('Anggaran Percobaan')).toHaveAttribute('aria-invalid', 'true');
    });
    fireEvent.click(screen.getByRole('button', { name: /simpan perubahan/i }));
    expect(payloadStore.update).toBeNull();
  });

  it('attempts Combo sah → Simpan memanggil API (kontrol positif RULE_COMBO)', async () => {
    render(
      <EditRuleDrawer
        isOpen={true}
        onClose={vi.fn()}
        rule={RULE_COMBO}
        models={[MODEL, MODEL2]}
        providers={PROVIDERS}
        onReconcile={vi.fn()}
      />
    );
    await screen.findByLabelText('Anggaran Percobaan');
    fireEvent.click(screen.getByRole('button', { name: /simpan perubahan/i }));
    await waitFor(() => {
      expect(payloadStore.update).not.toBeNull();
    });
  });

  it('kolom tak sah lalu diperbaiki → Simpan memanggil API', async () => {
    render(
      <EditRuleDrawer
        isOpen={true}
        onClose={vi.fn()}
        rule={RULE}
        models={[MODEL]}
        providers={PROVIDERS}
        onReconcile={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Pengaturan Lanjutan/ }));
    const field = await screen.findByLabelText('Maksimal Percobaan');
    fireEvent.change(field, { target: { value: '' } });
    await waitFor(() => {
      expect(screen.getByLabelText('Maksimal Percobaan')).toHaveAttribute('aria-invalid', 'true');
    });
    fireEvent.click(screen.getByRole('button', { name: /simpan perubahan/i }));
    expect(payloadStore.update).toBeNull();
    fireEvent.change(screen.getByLabelText('Maksimal Percobaan'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: /simpan perubahan/i }));
    await waitFor(() => {
      expect(payloadStore.update).not.toBeNull();
    });
  });

  it('kolom tak sah lalu lipatan ditutup → penahanan dilepas, Simpan memanggil API', async () => {
    render(
      <EditRuleDrawer
        isOpen={true}
        onClose={vi.fn()}
        rule={RULE}
        models={[MODEL]}
        providers={PROVIDERS}
        onReconcile={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Pengaturan Lanjutan/ }));
    fireEvent.change(await screen.findByLabelText('Maksimal Percobaan'), {
      target: { value: '' },
    });
    await waitFor(() => {
      expect(screen.getByLabelText('Maksimal Percobaan')).toHaveAttribute('aria-invalid', 'true');
    });
    // Menutup lipatan melepas InputBilangan — cleanup-nya
    // melaporkan sah, jadi simpan tidak terjebak terblokir.
    fireEvent.click(screen.getByRole('button', { name: /Pengaturan Lanjutan/ }));
    fireEvent.click(screen.getByRole('button', { name: /simpan perubahan/i }));
    await waitFor(() => {
      expect(payloadStore.update).not.toBeNull();
    });
  });

  it('attempts Combo tak sah lalu mode diganti → penahanan dilepas, Simpan memanggil API', async () => {
    render(
      <EditRuleDrawer
        isOpen={true}
        onClose={vi.fn()}
        rule={RULE_COMBO}
        models={[MODEL, MODEL2]}
        providers={PROVIDERS}
        onReconcile={vi.fn()}
      />
    );
    const attempts = await screen.findByLabelText('Anggaran Percobaan');
    fireEvent.change(attempts, { target: { value: '' } });
    await waitFor(() => {
      expect(screen.getByLabelText('Anggaran Percobaan')).toHaveAttribute('aria-invalid', 'true');
    });
    // Beralih ke Mode Saja melepas ComboBuilder — cleanup-nya
    // melaporkan sah, jadi simpan tidak terjebak terblokir.
    fireEvent.click(screen.getByRole('button', { name: /Model Saja/ }));
    fireEvent.click(screen.getByRole('button', { name: /simpan perubahan/i }));
    await waitFor(() => {
      expect(payloadStore.update).not.toBeNull();
    });
  });

  it('field Lanjutan "Maksimal Percobaan" dikosongkan → Simpan TIDAK memanggil API', async () => {
    render(
      <EditRuleDrawer
        isOpen={true}
        onClose={vi.fn()}
        rule={RULE}
        models={[MODEL]}
        providers={PROVIDERS}
        onReconcile={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Pengaturan Lanjutan/ }));
    fireEvent.change(await screen.findByLabelText('Maksimal Percobaan'), {
      target: { value: '' },
    });
    fireEvent.click(screen.getByRole('button', { name: /simpan perubahan/i }));
    expect(payloadStore.update).toBeNull();
  });
});

// B-926: sama seperti CreateRuleDrawer — galat model terhubung ke
// Select Target Model, bukan toast-saja.
describe('EditRuleDrawer — galat inline terhubung field (B-926)', () => {
  it('aturan tanpa model: kirim menandai Select Target Model ber-aria-invalid + pesan terhubung', async () => {
    render(
      <EditRuleDrawer
        isOpen={true}
        onClose={vi.fn()}
        rule={{ ...RULE, match_model_id: '' }}
        models={[MODEL]}
        providers={PROVIDERS}
        onReconcile={vi.fn()}
      />,
    );
    fireEvent.click(await screen.findByRole('button', { name: /simpan perubahan/i }));
    const pemicu = await screen.findByLabelText(/Target Model/);
    expect(pemicu).toHaveAttribute('aria-invalid', 'true');
    const terhubung = pemicu.getAttribute('aria-describedby');
    expect(terhubung).toBeTruthy();
    expect(document.getElementById(terhubung as string)?.textContent).toMatch(/model/i);
  });
});

// Blacksmith #168 ronde 2 temuan 1: deskripsi otomatis tidak boleh
// menunjukkan target lama sesudah model/penyedia diganti; aturan
// dua penyedia dikenali drawer sama seperti kartu.
describe('EditRuleDrawer — deskripsi otomatis mengikuti target baru (PR-I4)', () => {
  beforeEach(() => {
    payloadStore.update = null;
  });

  it('ganti penyedia tanpa menyunting deskripsi → deskripsi dibangun ulang', async () => {
    const model: Model = {
      ...MODEL,
      providers: [
        ...(MODEL.providers ?? []),
        {
          provider_id: 'prov-b',
          provider_name: 'Provider B',
          display_name: 'Provider B',
          upstream_model_name: 'gpt-uji-b',
        },
      ],
    };
    const rule: RoutingRule = {
      ...RULE,
      description: '[model_only] Terusan 1:1 langsung ke model gpt-uji via provider-a',
    };
    render(
      <EditRuleDrawer
        isOpen={true}
        onClose={vi.fn()}
        rule={rule}
        models={[model]}
        providers={PROVIDERS}
        onReconcile={vi.fn()}
      />,
    );
    await screen.findByDisplayValue('aturan-multi');
    fireEvent.click(screen.getByRole('button', { name: /target penyedia/i }));
    fireEvent.click(await screen.findByRole('option', { name: /Provider B/ }));
    fireEvent.click(screen.getByRole('button', { name: /simpan perubahan/i }));
    await waitFor(() => {
      expect(payloadStore.update).not.toBeNull();
    });
    expect(payloadStore.update).toMatchObject({
      description: '[model_only] Terusan 1:1 langsung ke model gpt-uji via provider-b',
      provider_ids: ['prov-b'],
    });
  });
});

// Blacksmith #168 ronde 3: deskripsi otomatis tanpa via tidak
// menempelkan penyedia pertama; konversi ke Combo tidak
// mempertahankan deskripsi 1:1 lama.
describe('EditRuleDrawer — deskripsi otomatis ronde 3 (PR-I4)', () => {
  beforeEach(() => {
    payloadStore.update = null;
  });

  it.each([
    ['prov-a', 'prov-b'],
    ['prov-b', 'prov-a'],
  ])(
    'ubah nama saja, urutan penyedia %s/%s: deskripsi tetap tanpa via, ikatan utuh',
    async (pertama, kedua) => {
      const rule: RoutingRule = {
        ...RULE,
        description: '[model_only] Terusan 1:1 langsung ke model gpt-uji',
        providers: [
          { provider_id: pertama, position: 0, weight: 5 },
          { provider_id: kedua, position: 1, weight: 7 },
        ],
      };
      render(
        <EditRuleDrawer
          isOpen={true}
          onClose={vi.fn()}
          rule={rule}
          models={[MODEL]}
          providers={PROVIDERS}
          onReconcile={vi.fn()}
        />,
      );
      const nama = await screen.findByDisplayValue('aturan-multi');
      fireEvent.change(nama, { target: { value: 'aturan-multi-baru' } });
      fireEvent.click(screen.getByRole('button', { name: /simpan perubahan/i }));
      await waitFor(() => {
        expect(payloadStore.update).not.toBeNull();
      });
      expect(payloadStore.update).toMatchObject({
        description: '[model_only] Terusan 1:1 langsung ke model gpt-uji',
        provider_ids: [pertama, kedua],
      });
    },
  );

  it('konversi Model Saja otomatis ke Combo: deskripsi combo baru, provider_ids kosong', async () => {
    const modelLain: Model = {
      ...MODEL,
      id: 'm-2',
      model_id: 'gpt-lain',
      display_name: 'GPT Lain',
    };
    const rule: RoutingRule = {
      ...RULE,
      description: '[model_only] Terusan 1:1 langsung ke model gpt-uji via provider-a',
      providers: [{ provider_id: 'prov-a', position: 0, weight: 5 }],
    };
    render(
      <EditRuleDrawer
        isOpen={true}
        onClose={vi.fn()}
        rule={rule}
        models={[MODEL, modelLain]}
        providers={PROVIDERS}
        onReconcile={vi.fn()}
      />,
    );
    await screen.findByDisplayValue('aturan-multi');
    fireEvent.click(screen.getByRole('button', { name: /Failover & Kaskade Combo/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Tambah Model' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tambah Model' }));
    fireEvent.click(screen.getByRole('button', { name: /Model urutan 1/ }));
    fireEvent.click(await screen.findByRole('option', { name: /GPT Uji/ }));
    fireEvent.click(screen.getByRole('button', { name: /Model urutan 2/ }));
    fireEvent.click(await screen.findByRole('option', { name: /GPT Lain/ }));
    fireEvent.click(screen.getByRole('button', { name: /simpan perubahan/i }));
    await waitFor(() => {
      expect(payloadStore.update).not.toBeNull();
    });
    expect(payloadStore.update).toMatchObject({ provider_ids: [] });
    expect(String(payloadStore.update?.description)).not.toContain('provider-a');
    expect(String(payloadStore.update?.description)).toContain('Combo');
  });
});

// Ronde 6 temuan 3: array models baru (reload sesudah
// hapus penyedia) tidak menginisialisasi ulang draf.
describe('EditRuleDrawer — draf vs reload models (ronde 6)', () => {
  it('models array baru isi identik: draf nama bertahan', async () => {
    const props = {
      isOpen: true, onClose: vi.fn(), rule: RULE, providers: PROVIDERS,
      onReconcile: vi.fn(),
    };
    const { rerender } = render(<EditRuleDrawer {...props} models={[MODEL]} />);
    const nama = await screen.findByDisplayValue('aturan-multi');
    fireEvent.change(nama, { target: { value: 'draf-operator' } });
    rerender(<EditRuleDrawer {...props} models={[{ ...MODEL }]} />);
    expect(screen.getByDisplayValue('draf-operator')).toBeInTheDocument();
  });
});

// Blacksmith PR h-black01#1 ronde 8 temuan 7.
describe('EditRuleDrawer — rekonsiliasi galat transport (ronde 8)', () => {
  it('temuan 7: update menolak (respons hilang) — onReconcile tepat sekali, drawer tidak ditutup, draf utuh', async () => {
    mockUpdate.mockClear();
    mockUpdate.mockRejectedValueOnce(new Error('respons hilang'));
    const onClose = vi.fn();
    const onReconcile = vi.fn();
    render(
      <EditRuleDrawer
        isOpen={true}
        onClose={onClose}
        rule={RULE}
        models={[MODEL]}
        providers={PROVIDERS}
        onReconcile={onReconcile}
      />,
    );
    const nama = await screen.findByDisplayValue('aturan-multi');
    fireEvent.change(nama, { target: { value: 'aturan-r8' } });
    fireEvent.click(screen.getByRole('button', { name: /simpan perubahan/i }));
    await waitFor(() => expect(onReconcile).toHaveBeenCalledTimes(1));
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('aturan-r8')).toBeInTheDocument();
  });
});


// Blacksmith Homebody-z ronde 13 temuan 8.
describe('EditRuleDrawer — deskripsi otomatis penyedia terhapus (ronde 13)', () => {
  beforeEach(() => { payloadStore.update = null; });

  it('penyedia rujukan deskripsi dihapus selagi drawer terbuka: deskripsi dibangun ulang, ikatan+bobot lain utuh', async () => {
    const rule: RoutingRule = {
      ...RULE,
      description: '[model_only] Terusan 1:1 langsung ke model gpt-uji via provider-a',
    };
    render(
      <EditRuleDrawer isOpen onClose={vi.fn()} rule={rule}
        models={[MODEL]} providers={PROVIDERS} onReconcile={vi.fn()} />,
    );
    await screen.findByDisplayValue('aturan-multi');
    const { umumkanEntitasTerhapus } = await import('../../lib/entitasTerhapus');
    const { identitasSesiKini } = await import('../../lib/identitasSesi');
    const { act } = await import('@testing-library/react');
    act(() => {
      umumkanEntitasTerhapus('penyedia', 'prov-a', identitasSesiKini());
    });
    fireEvent.click(screen.getByRole('button', { name: /simpan perubahan/i }));
    await waitFor(() => expect(payloadStore.update).not.toBeNull());
    expect(payloadStore.update).toMatchObject({
      description: '[model_only] Terusan 1:1 langsung ke model gpt-uji',
      provider_ids: ['prov-b'],
      weights: { 'prov-b': 7 },
    });
  });

  it('deskripsi kustom menyebut penyedia terhapus tidak ditimpa', async () => {
    const rule: RoutingRule = {
      ...RULE,
      description: '[model_only] catatan operator soal provider-a',
    };
    render(
      <EditRuleDrawer isOpen onClose={vi.fn()} rule={rule}
        models={[MODEL]} providers={PROVIDERS} onReconcile={vi.fn()} />,
    );
    await screen.findByDisplayValue('aturan-multi');
    const { umumkanEntitasTerhapus } = await import('../../lib/entitasTerhapus');
    const { identitasSesiKini } = await import('../../lib/identitasSesi');
    const { act } = await import('@testing-library/react');
    act(() => {
      umumkanEntitasTerhapus('penyedia', 'prov-a', identitasSesiKini());
    });
    fireEvent.click(screen.getByRole('button', { name: /simpan perubahan/i }));
    await waitFor(() => expect(payloadStore.update).not.toBeNull());
    expect(payloadStore.update).toMatchObject({
      description: '[model_only] catatan operator soal provider-a',
      provider_ids: ['prov-b'],
    });
  });
});

// Blacksmith Homebody-z ronde 14 temuan 9.
describe('EditRuleDrawer — deskripsi otomatis penyedia terhapus sebelum drawer dibuka (ronde 14)', () => {
  beforeEach(() => { payloadStore.update = null; });

  it('hapus sebelum drawer dibuka: deskripsi dibangun ulang, bobot B utuh', async () => {
    const { catatPenyediaTerhapusDeskripsi } = await import('./types');
    const { identitasSesiKini } = await import('../../lib/identitasSesi');
    catatPenyediaTerhapusDeskripsi(identitasSesiKini(), 'prov-a', 'provider-a');
    const rule: RoutingRule = {
      ...RULE,
      description: '[model_only] Terusan 1:1 langsung ke model gpt-uji via provider-a',
      providers: [{ provider_id: 'prov-b', position: 0, weight: 7 }],
    };
    render(
      <EditRuleDrawer isOpen onClose={vi.fn()} rule={rule}
        models={[MODEL]} providers={[PROVIDERS[1]]} onReconcile={vi.fn()} />,
    );
    await screen.findByDisplayValue('aturan-multi');
    fireEvent.click(screen.getByRole('button', { name: /simpan perubahan/i }));
    await waitFor(() => expect(payloadStore.update).not.toBeNull());
    expect(payloadStore.update).toMatchObject({
      description: '[model_only] Terusan 1:1 langsung ke model gpt-uji',
      provider_ids: ['prov-b'],
      weights: { 'prov-b': 7 },
    });
  });
});

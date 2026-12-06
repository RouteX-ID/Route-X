import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ComboBuilder } from './ComboBuilder';
import {
  pipelineKosong,
  ATTEMPTS_MIN,
  MODELS_MAX,
  type ComboPipeline,
} from '../../lib/rulePipeline';
import type { Model } from '../../types';

const buatModel = (model_id: string, display_name: string): Model => ({
  id: `uuid-${model_id}`,
  model_id,
  display_name,
  capabilities: [],
  enabled: true,
  routing_priority: 0,
  created_at: '',
  updated_at: '',
});

const MODELS = [
  buatModel('gpt-5', 'GPT-5'),
  buatModel('gemini-2-5-pro', 'Gemini 2.5 Pro'),
  buatModel('claude-haiku-4-5', 'Claude Haiku 4.5'),
];

const bukaPilihan = async (label: string) => {
  fireEvent.click(screen.getByLabelText(label));
};

describe('ComboBuilder render dasar', () => {
  it('menampilkan label strategi dan opsi default priority', () => {
    render(
      <ComboBuilder
        value={pipelineKosong()}
        onChange={() => {}}
        alias=""
        onAliasChange={() => {}}
        models={MODELS}
      />,
    );
    expect(screen.getByLabelText('Strategi')).toBeInTheDocument();
    // Ronde 8 PR #53 (temuan UI-3 Neon ronde 4): "provider" -> "penyedia"
    // mengikuti pemadanan Provider -> Penyedia di PR ini.
    expect(screen.getByText('Urutkan kandidat gabungan per prioritas penyedia.')).toBeInTheDocument();
  });

  it('menampilkan hint "Belum ada model" untuk resep kosong', () => {
    render(
      <ComboBuilder
        value={pipelineKosong()}
        onChange={() => {}}
        alias=""
        onAliasChange={() => {}}
        models={MODELS}
      />,
    );
    expect(screen.getByText(/Belum ada model/)).toBeInTheDocument();
  });
});

describe('ComboBuilder interaksi', () => {
  it('ganti strategi memanggil onChange dengan strategi baru', async () => {
    const onChange = vi.fn();
    render(
      <ComboBuilder
        value={pipelineKosong()}
        onChange={onChange}
        alias=""
        onAliasChange={() => {}}
        models={MODELS}
      />,
    );
    await bukaPilihan('Strategi');
    fireEvent.click(screen.getByRole('option', { name: /Round Robin/ }));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ strategy: 'round_robin' }),
    );
  });

  it('tambah model memanggil onChange dengan entri kosong baru', () => {
    const onChange = vi.fn();
    render(
      <ComboBuilder
        value={pipelineKosong()}
        onChange={onChange}
        alias=""
        onAliasChange={() => {}}
        models={MODELS}
      />,
    );
    fireEvent.click(screen.getByLabelText('Tambah Model'));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ models: [''] }));
  });

  it('hapus model memanggil onChange tanpa entri itu', () => {
    const onChange = vi.fn();
    const value: ComboPipeline = { strategy: 'priority', attempts: ATTEMPTS_MIN, models: ['gpt-5'] };
    render(
      <ComboBuilder value={value} onChange={onChange} alias="" onAliasChange={() => {}} models={MODELS} />,
    );
    fireEvent.click(screen.getByLabelText('Hapus model urutan 1'));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ models: [] }));
  });

  it('tombol tambah disabled saat sudah 8 model (MODELS_MAX)', () => {
    const value: ComboPipeline = {
      strategy: 'priority',
      attempts: ATTEMPTS_MIN,
      models: Array.from({ length: MODELS_MAX }, (_, i) => `model-${i}`),
    };
    render(
      <ComboBuilder value={value} onChange={() => {}} alias="" onAliasChange={() => {}} models={MODELS} />,
    );
    expect(screen.getByLabelText('Tambah Model')).toBeDisabled();
  });

  it('model sudah dipilih di entri lain tidak bisa dipilih lagi (onChange tidak dipanggil)', async () => {
    const onChange = vi.fn();
    const value: ComboPipeline = {
      strategy: 'priority',
      attempts: ATTEMPTS_MIN,
      models: ['gpt-5', ''],
    };
    render(
      <ComboBuilder value={value} onChange={onChange} alias="" onAliasChange={() => {}} models={MODELS} />,
    );
    // Entri 2: pilih 'gpt-5' yang sudah dipakai entri 1 — harus disabled.
    await bukaPilihan('Model urutan 2');
    fireEvent.click(screen.getByRole('option', { name: /GPT-5/ }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('memilih model di entri kosong memanggil onChange', async () => {
    const onChange = vi.fn();
    const value: ComboPipeline = {
      strategy: 'priority',
      attempts: ATTEMPTS_MIN,
      models: ['gpt-5', ''],
    };
    render(
      <ComboBuilder value={value} onChange={onChange} alias="" onAliasChange={() => {}} models={MODELS} />,
    );
    await bukaPilihan('Model urutan 2');
    fireEvent.click(screen.getByRole('option', { name: /Gemini 2.5 Pro/ }));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ models: ['gpt-5', 'gemini-2-5-pro'] }),
    );
  });

  it('ubah attempts memanggil onChange dengan angka baru', () => {
    const onChange = vi.fn();
    const value: ComboPipeline = { strategy: 'priority', attempts: ATTEMPTS_MIN, models: ['gpt-5'] };
    render(
      <ComboBuilder value={value} onChange={onChange} alias="" onAliasChange={() => {}} models={MODELS} />,
    );
    fireEvent.change(screen.getByLabelText('Anggaran Percobaan'), { target: { value: '5' } });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ attempts: 5 }));
  });

  // FE-21 (issue #49): validitas kolom attempts diteruskan ke
  // induk lewat onAttemptsValidityChange agar drawer bisa menahan
  // submit selama teks attempts tak sah.
  it('FE-21: onAttemptsValidityChange mengikuti kesahihan teks attempts', () => {
    const onAttemptsValidityChange = vi.fn();
    const value: ComboPipeline = { strategy: 'priority', attempts: 3, models: ['gpt-5'] };
    render(
      <ComboBuilder
        value={value}
        onChange={() => {}}
        alias=""
        onAliasChange={() => {}}
        models={MODELS}
        onAttemptsValidityChange={onAttemptsValidityChange}
      />,
    );
    expect(onAttemptsValidityChange).toHaveBeenLastCalledWith(true);
    fireEvent.change(screen.getByLabelText('Anggaran Percobaan'), { target: { value: '' } });
    expect(onAttemptsValidityChange).toHaveBeenLastCalledWith(false);
    fireEvent.change(screen.getByLabelText('Anggaran Percobaan'), { target: { value: '4' } });
    expect(onAttemptsValidityChange).toHaveBeenLastCalledWith(true);
  });

  it('ubah alias memanggil onAliasChange', () => {
    const onAliasChange = vi.fn();
    render(
      <ComboBuilder
        value={pipelineKosong()}
        onChange={() => {}}
        alias=""
        onAliasChange={onAliasChange}
        models={MODELS}
      />,
    );
    // Ronde 8 PR #53 (temuan UI-3 Neon ronde 4): label dipadankan ke
    // "Endpoint Virtual (Alias)" mengikuti pemadanan Provider -> Penyedia.
    fireEvent.change(screen.getByLabelText('Endpoint Virtual (Alias)'), {
      target: { value: 'murah-cerdas' },
    });
    expect(onAliasChange).toHaveBeenCalledWith('murah-cerdas');
  });
});

describe('ComboBuilder validasi', () => {
  it('menampilkan error inline untuk resep tanpa model + alias yatim', () => {
    render(
      <ComboBuilder
        value={pipelineKosong()}
        onChange={() => {}}
        alias="murah-cerdas"
        onAliasChange={() => {}}
        models={MODELS}
      />,
    );
    const alert = screen.getByTestId('combo-builder-errors');
    expect(alert).toBeInTheDocument();
    expect(alert.textContent).toContain('minimal');
  });

  it('tidak menampilkan error untuk resep sah tanpa alias', () => {
    // FE-06 (issue #49): resep sah kini minimal 2 model.
    const value: ComboPipeline = { strategy: 'priority', attempts: 3, models: ['gpt-5', 'gemini-2-5-pro'] };
    render(
      <ComboBuilder value={value} onChange={() => {}} alias="" onAliasChange={() => {}} models={MODELS} />,
    );
    expect(screen.queryByTestId('combo-builder-errors')).not.toBeInTheDocument();
  });

  it('mengutamakan errors dari prop ketika diberikan induk', () => {
    render(
      <ComboBuilder
        value={{ strategy: 'priority', attempts: 3, models: ['gpt-5'] }}
        onChange={() => {}}
        alias=""
        onAliasChange={() => {}}
        models={MODELS}
        errors={['Error final dari induk']}
      />,
    );
    const alert = screen.getByTestId('combo-builder-errors');
    expect(alert.textContent).toContain('Error final dari induk');
  });
});

describe('ComboBuilder — blok galat terhubung ke field (B-840)', () => {
  it('blok galat ber-id dan dirujuk aria-describedby semua field pembangun', () => {
    render(
      <ComboBuilder
        value={{ strategy: 'priority', attempts: 3, models: ['gpt-5'] }}
        onChange={() => {}}
        alias=""
        onAliasChange={() => {}}
        models={MODELS}
        errors={['Error final dari induk']}
      />,
    );
    const alert = screen.getByTestId('combo-builder-errors');
    expect(alert.id).not.toBe('');
    expect(alert).toHaveAttribute('role', 'alert');

    // Field bawaan (input) membawa aria-invalid + rujukan ke blok
    const attempts = screen.getByLabelText(/Anggaran Percobaan/);
    expect(attempts).toHaveAttribute('aria-invalid', 'true');
    expect(attempts).toHaveAttribute('aria-describedby', alert.id);
    const aliasInput = screen.getByLabelText(/Endpoint Virtual/);
    expect(aliasInput).toHaveAttribute('aria-invalid', 'true');
    expect(aliasInput).toHaveAttribute('aria-describedby', alert.id);

    // Select strategi dan Select model merujuk blok yang sama
    expect(screen.getByLabelText('Strategi')).toHaveAttribute('aria-describedby', alert.id);
    expect(screen.getByLabelText('Model urutan 1')).toHaveAttribute('aria-describedby', alert.id);
  });

  it('tanpa galat, field tidak merujuk blok mana pun', () => {
    render(
      <ComboBuilder
        value={{ strategy: 'priority', attempts: 3, models: ['gpt-5', 'gemini-2-5-pro'] }}
        onChange={() => {}}
        alias=""
        onAliasChange={() => {}}
        models={MODELS}
      />
    );
    expect(screen.queryByTestId('combo-builder-errors')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Anggaran Percobaan/)).not.toHaveAttribute('aria-describedby');
    expect(screen.getByLabelText('Strategi')).not.toHaveAttribute('aria-describedby');
  });
});

describe('ComboBuilder — batang dan label satu sumber (B-652)', () => {
  const denganModels = (models: string[]): ComboPipeline => ({
    ...pipelineKosong(),
    strategy: 'round_robin',
    models,
  });

  it('slot kosong: lebar segmen mengikuti model valid yang sama dengan label', () => {
    const { container } = render(
      <ComboBuilder
        value={denganModels(['gpt-5', ''])}
        onChange={() => {}}
        alias=""
        onAliasChange={() => {}}
        models={MODELS}
      />,
    );
    // Label: 1 model valid → ~100,0% per model.
    expect(screen.getByText('~100,0% per model')).toBeInTheDocument();
    // Batang: segmen slot terisi 100%, segmen slot kosong 0% — bukan
    // 50%/50% seperti perilaku lama (100 / jumlah semua slot).
    const segmen = container.querySelectorAll<HTMLElement>('.h-2 > div');
    expect(segmen).toHaveLength(2);
    expect(segmen[0].style.width).toBe('100%');
    expect(segmen[1].style.width).toBe('0%');
  });

  it('semua slot kosong: tidak ada klaim persen definitif', () => {
    render(
      <ComboBuilder
        value={denganModels(['', ''])}
        onChange={() => {}}
        alias=""
        onAliasChange={() => {}}
        models={MODELS}
      />,
    );
    // Perilaku lama menampilkan "~0% per model" — keadaan belum
    // terkonfigurasi dirender sebagai nilai terukur.
    expect(screen.queryByText(/~\d+(\.\d+)?% per model/)).not.toBeInTheDocument();
    expect(screen.getByText(/belum ada model terpilih/i)).toBeInTheDocument();
  });
});

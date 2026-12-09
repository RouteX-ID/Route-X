import { describe, it, expect } from 'vitest';
import { getRuleMode } from './types';
import type { RoutingRule } from '../../types';

// Pengunci regresi (Putaran Bersih #41): getRuleMode membaca LABEL_STRATEGI[pipeline.strategy].label
// TANPA penjaga. parsePipeline (lib/rulePipeline) sengaja TIDAK
// memvalidasi strategi — kontraknya: "tidak pernah melempar, agar
// tabel aturan tetap merender saat ada data produksi yang bentuknya
// tidak terduga". Strategi jsonb di luar 4 strategi combo + 'weighted'
// (data warisan/cacat) membuat LABEL_STRATEGI[...] undefined dan
// .label melempar TypeError — kartu aturan crash, bukan tampil.
const buatRule = (overrides: Record<string, unknown>): RoutingRule =>
  ({
    id: 'r1',
    name: 'Aturan Uji',
    description: '',
    match_model_id: 'm1',
    strategy: 'priority',
    max_attempts: 3,
    backoff_ms: 0,
    priority: 1,
    enabled: true,
    providers: [],
    ...overrides,
  }) as unknown as RoutingRule;

describe('B-1500 getRuleMode × strategi pipeline tak dikenal', () => {
  it('KONTROL: strategi priority yang sah terbaca sebagai combo', () => {
    const info = getRuleMode(
      buatRule({ pipeline: { strategy: 'priority', attempts: 4, models: ['a', 'b'] } }),
      [],
    );
    expect(info.mode).toBe('combo_routing');
    expect(info.detail).toContain('Prioritas');
  });

  it('KONTROL: aturan tanpa pipeline terbaca sebagai routing/model_only', () => {
    const info = getRuleMode(buatRule({ pipeline: null, max_attempts: 1 }), []);
    expect(info.mode).toBe('model_only');
  });

  it('strategi pipeline warisan tak dikenal TIDAK melempar', () => {
    const panggil = () =>
      getRuleMode(
        buatRule({ pipeline: { strategy: 'random_legacy', attempts: 4, models: ['a', 'b'] } }),
        [],
      );
    expect(panggil).not.toThrow();
    expect(panggil().mode).toBe('combo_routing');
  });

  it('B-1837 (runtime, disposisi Neon ronde 1 PR #84): detail combo ber-alias memakai "Endpoint Virtual:"', () => {
    const info = getRuleMode(
      buatRule({
        pipeline: { strategy: 'priority', attempts: 4, models: ['a', 'b'] },
        virtual_alias: 'ep-virtual-uji',
      }),
      [],
    );
    expect(info.mode).toBe('combo_routing');
    expect(info.detail).toBe('Endpoint Virtual: ep-virtual-uji · 2 model');
    expect(info.detail).not.toContain('Virtual Endpoint:');
  });
});

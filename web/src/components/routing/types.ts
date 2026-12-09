import type { RoutingRule, Model } from '../../types';
import {
  LABEL_STRATEGI,
  modeAturan,
  parsePipeline,
  parsePipelineDariTag,
} from '../../lib/rulePipeline';

export interface RuleModeInfo {
  mode: 'model_only' | 'combo_routing' | 'routing';
  label: string;
  badgeVariant: 'info' | 'lime' | 'warn';
  detail: string;
  alias?: string | null;
  pipelineCount?: number;
}

// B-1108 (Putaran #22): deskripsi auto aturan Model Saja.
// Generator lama menulis 'Direct 1:1 passthrough ke model …'; generator
// baru memakai padanan Indonesia di bawah (akhiran 'via <provider>'
// dipertahankan). Aturan lama yang sudah tersimpan TIDAK dimigrasi:
// EditRuleDrawer menerjemahkan teks lama saat baca lewat
// normalisasiDeskripsiAutoModelOnly, dan RuleCard menyembunyikan kedua
// bentuknya (awalan lama + baru).
const DESKRIPSI_AUTO_MODEL_ONLY_LAMA = 'Direct 1:1 passthrough ke model ';
const DESKRIPSI_AUTO_MODEL_ONLY = 'Terusan 1:1 langsung ke model ';

export const bangunDeskripsiAutoModelOnly = (
  modelName: string,
  providerName?: string,
): string =>
  `${DESKRIPSI_AUTO_MODEL_ONLY}${modelName}${providerName ? ` via ${providerName}` : ''}`;

export const normalisasiDeskripsiAutoModelOnly = (deskripsi: string): string =>
  deskripsi.startsWith(DESKRIPSI_AUTO_MODEL_ONLY_LAMA)
    ? DESKRIPSI_AUTO_MODEL_ONLY + deskripsi.slice(DESKRIPSI_AUTO_MODEL_ONLY_LAMA.length)
    : deskripsi;

export const getRuleMode = (r: RoutingRule, models: Model[]): RuleModeInfo => {
  // Sumber kebenaran mode adalah kolom pipeline (migrasi 0014), BUKAN max_attempts.
  // Memakai max_attempts adalah bug K2: aturan combo dengan anggaran 1 salah dibaca
  // model_only, lalu simpan berikutnya menghapus provider_ids/weights aturan tersebut.
  // Tag [combo:...] di description adalah cadangan untuk aturan produksi lama
  // (mis. raute-x) yang belum dikonversi ke kolom jsonb.
  // B-1083: label badge berbahasa Indonesia mengikuti kosakata
  // B-1057 (pemilih mode CreateRuleDrawer/EditRuleDrawer) dan
  // CLIToolCard.modeLabels untuk mode routing — satu mode, satu
  // label di semua permukaan. `detail` adalah data internal (tidak
  // dirender ke pengguna mana pun; konsumen getRuleMode hanya memakai
  // .mode/.label/.alias), tetapi labelnya tetap berbahasa Indonesia
  // selaras B-1837. `detail` mode model_only ('Direct 1:1
  // Passthrough') adalah label teknis internal yang dipertahankan
  // apa adanya (disposisi Neon ronde 1 PR #84).
  if (modeAturan(r) === 'combo') {
    const modelUtama = models.find((m) => m.id === r.match_model_id);
    const pipeline = parsePipeline(r) ?? parsePipelineDariTag(r.description, modelUtama?.model_id);
    const aliasTag = (r.description || '').match(/\[combo:alias=([^\]]+)\]/);
    const alias = r.virtual_alias ?? (aliasTag ? aliasTag[1] : null);
    const jumlah = pipeline?.models.length ?? 1;
    return {
      mode: 'combo_routing',
      label: 'Failover & Kaskade Combo',
      badgeVariant: 'lime',
      // B-1500: strategi jsonb di luar peta label (data warisan/cacat)
      // tidak boleh melempar — parsePipeline berkontrak tidak pernah
      // melempar agar tabel tetap merender, jadi label tak dikenal
      // jatuh ke label combo umum yang sama dengan jalur pipeline null.
      // B-1837: selaras label RuleCard "Endpoint Virtual:"
      // (penjaga B-1812).
      detail: alias
        ? `Endpoint Virtual: ${alias} · ${jumlah} model`
        : `${jumlah} model · ${pipeline ? (LABEL_STRATEGI[pipeline.strategy]?.label ?? 'Combo') : 'Combo'}`,
      alias,
      pipelineCount: jumlah,
    };
  }
  if (r.max_attempts === 1 || (r.description || '').includes('[model_only]')) {
    return { mode: 'model_only', label: 'Model Saja', badgeVariant: 'info', detail: 'Direct 1:1 Passthrough' };
  }
  return { mode: 'routing', label: 'Perutean Cerdas', badgeVariant: 'warn', detail: `${r.max_attempts} percobaan failover` };
};

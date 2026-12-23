import type { RoutingRule, Model } from '../../types';
import {
  LABEL_STRATEGI,
  modeAturan,
  parsePipeline,
  parsePipelineDariTag,
} from '../../lib/rulePipeline';
import { t } from '../../lib/bahasa/inti';
import { kamusId } from '../../lib/bahasa/kamus-id';
import { kamusEn } from '../../lib/bahasa/kamus-en';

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
// PR-I4: deskripsi auto mengikuti bahasa aktif saat dibuat
// (sejajar nama bawaan kredensial); awalan kedua bahasa +
// bentuk lama dikenali saat baca dan dinormalisasi ke bahasa
// aktif. Awalan diturunkan dari kamus agar tidak ada salinan
// literal kedua yang bisa menyimpang.
const TEMPLATE_AUTO_MODEL_ONLY = [
  `${DESKRIPSI_AUTO_MODEL_ONLY_LAMA}{model}`,
  kamusId['perutean.deskripsiAutoModelOnly'],
  kamusEn['perutean.deskripsiAutoModelOnly'],
];
const TEMPLATE_AUTO_MODEL_ONLY_PENYEDIA = [
  `${DESKRIPSI_AUTO_MODEL_ONLY_LAMA}{model} via {penyedia}`,
  kamusId['perutean.deskripsiAutoModelOnlyPenyedia'],
  kamusEn['perutean.deskripsiAutoModelOnlyPenyedia'],
];

const isiTemplate = (template: string, model: string, penyedia?: string): string =>
  template.replace(/\{(model|penyedia)\}/g, (_asal, nama: string) =>
    nama === 'model' ? model : (penyedia ?? ''),
  );

export const bangunDeskripsiAutoModelOnly = (
  modelName: string,
  providerName?: string,
): string =>
  providerName
    ? t('perutean.deskripsiAutoModelOnlyPenyedia', { model: modelName, penyedia: providerName })
    : t('perutean.deskripsiAutoModelOnly', { model: modelName });

/**
 * Deskripsi dianggap auto HANYA bila cocok persis dengan bentuk
 * hasil generator (lama/Indonesia/Inggris) untuk model (+penyedia)
 * aturan ini. Catatan kustom operator yang kebetulan berawalan
 * sama tidak boleh ditulis ulang senyap (temuan Blacksmith PR
 * #168 ronde 1).
 */
export const adalahDeskripsiAutoModelOnly = (
  deskripsi: string,
  modelName?: string,
  providerName?: string,
): boolean => {
  if (!modelName) return false;
  if (TEMPLATE_AUTO_MODEL_ONLY.some((tpl) => deskripsi === isiTemplate(tpl, modelName))) {
    return true;
  }
  return providerName
    ? TEMPLATE_AUTO_MODEL_ONLY_PENYEDIA.some(
        (tpl) => deskripsi === isiTemplate(tpl, modelName, providerName),
      )
    : false;
};

export const normalisasiDeskripsiAutoModelOnly = (
  deskripsi: string,
  modelName?: string,
  providerName?: string,
): string =>
  modelName && adalahDeskripsiAutoModelOnly(deskripsi, modelName, providerName)
    ? bangunDeskripsiAutoModelOnly(modelName, providerName)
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
      label: t('perutean.modeCombo'),
      badgeVariant: 'lime',
      // B-1500: strategi jsonb di luar peta label (data warisan/cacat)
      // tidak boleh melempar — parsePipeline berkontrak tidak pernah
      // melempar agar tabel tetap merender, jadi label tak dikenal
      // jatuh ke label combo umum yang sama dengan jalur pipeline null.
      // B-1837: selaras label RuleCard "Endpoint Virtual:"
      // (penjaga B-1812).
      detail: alias
        ? t('perutean.detailEndpointVirtual', { alias, jumlah })
        : t('perutean.detailJumlahModel', {
            jumlah,
            strategi: pipeline
              ? LABEL_STRATEGI[pipeline.strategy]
                ? t(LABEL_STRATEGI[pipeline.strategy].label)
                : 'Combo'
              : 'Combo',
          }),
      alias,
      pipelineCount: jumlah,
    };
  }
  if (r.max_attempts === 1 || (r.description || '').includes('[model_only]')) {
    return { mode: 'model_only', label: t('perutean.modeModelSaja'), badgeVariant: 'info', detail: 'Direct 1:1 Passthrough' };
  }
  return { mode: 'routing', label: t('perutean.modePeruteanCerdas'), badgeVariant: 'warn', detail: t('perutean.detailPercobaanFailover', { jumlah: r.max_attempts }) };
};

// Ronde 14 temuan 9: identitas+nama penyedia yang
// DELETE-nya terkonfirmasi, tingkat modul per sesi —
// deskripsi otomatis aturan yang menyebutnya dapat
// direkonsiliasi saat drawer dibuka SESUDAH penghapusan
// (daftar/ikatan sudah disaring, nama lama hilang).
const penyediaTerhapusDeskripsi = new Map<string, string>();

export function catatPenyediaTerhapusDeskripsi(
  sesi: string | null,
  providerId: string,
  nama: string,
): void {
  if (nama) {
    penyediaTerhapusDeskripsi.set(JSON.stringify([sesi, providerId]), nama);
  }
}

export function daftarPenyediaTerhapusDeskripsi(
  sesi: string | null,
): Array<{ id: string; nama: string }> {
  const hasil: Array<{ id: string; nama: string }> = [];
  for (const [kunci, nama] of penyediaTerhapusDeskripsi) {
    const [sesiKunci, id] = JSON.parse(kunci) as [string | null, string];
    if (sesiKunci === sesi) hasil.push({ id, nama });
  }
  return hasil;
}

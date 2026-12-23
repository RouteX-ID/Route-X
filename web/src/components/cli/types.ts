import type { CLITool, Model, RoutingRule } from '../../types';
import { LABEL_STRATEGI, parsePipeline } from '../../lib/rulePipeline';
import { t, type NilaiInterpolasi } from '../../lib/bahasa/inti';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';

export interface ToolConfig {
  mode: 'model_only' | 'routing' | 'combo';
  target: string;
  apiKey: string;
}

export interface DiagStatus {
  testing: boolean;
  latency?: number;
  ok?: boolean;
  // Pesan diagnostik frontend disimpan sebagai kunci (sukses
  // dirender dari latency) agar ikut saklar bahasa; message hanya
  // untuk teks galat mentah hulu apa adanya (Blacksmith ronde 1
  // PR #170 temuan 5).
  kunci?: KunciBahasa;
  // Nilai interpolasi untuk kunci di atas (mis. status HTTP pada
  // cli.ujiResponsTidakSah, B-1932).
  nilai?: NilaiInterpolasi;
  message?: string;
  // Status HTTP sebenarnya dari respons uji yang sah (B-1932) —
  // label sukses tidak lagi mengarang "200 OK".
  status?: number;
}

export interface ComboOption {
  value: string;
  label: string;
  description: string;
}

// Label strategi mengikuti bahasa aktif; strategi tak dikenal tampil
// mentah apa adanya.
export const labelStrategiRute = (strategi: string): string => {
  if (strategi === 'capability') return t('perutean.strategiKemampuan');
  return Object.prototype.hasOwnProperty.call(LABEL_STRATEGI, strategi)
    ? t(LABEL_STRATEGI[strategi as keyof typeof LABEL_STRATEGI].label)
    : strategi;
};

export const extractDynamicComboOptions = (rules: RoutingRule[]): ComboOption[] => {
  const comboRules = rules.filter((r) => {
    if (parsePipeline(r) !== null) return true;
    if (r.virtual_alias && r.virtual_alias.trim() !== '') return true;
    return (r.description || '').includes('[combo:');
  });
  if (comboRules.length === 0) {
    return [];
  }
  return comboRules.map((r) => {
    const pipe = parsePipeline(r);
    const tagMatch = (r.description || '').match(/\[combo:alias=([^\]]+)\]/);
    const alias =
      (r.virtual_alias && r.virtual_alias.trim()) ||
      (tagMatch ? tagMatch[1].trim() : r.name);

    let description = t('cli.deskripsiComboKaskade');
    if (pipe && pipe.models && pipe.models.length > 0) {
      description = `Combo (${labelStrategiRute(pipe.strategy)}): ${pipe.models.join(' -> ')}`;
    } else {
      const cleanDesc = (r.description || '')
        .replace(/\[combo:[^\]]+\]/g, '')
        .replace(/\[routing\]/g, '')
        .trim();
      if (cleanDesc) {
        description = cleanDesc;
      }
    }

    return {
      value: alias,
      label: `${r.name} (${alias})`,
      description,
    };
  });
};

export const getToolCompleteSnippet = (
  tool: CLITool,
  config: ToolConfig | undefined,
  models: Model[],
  userApiKey: string,
  publicBaseURL: string,
): string => {
  // Tool yang tidak dapat diarahkan ke gateway tidak punya snippet:
  // merakit ekspor env untuknya akan mengesankan dukungan yang tidak
  // ada (kejujuran katalog B-130/B-131/B-134/B-135/B-136).
  if (tool.gateway_supported === false) {
    return '';
  }
  // Tool tanpa permukaan env sama sekali (env_vars kosong DAN tanpa
  // nama var kunci sendiri — opencode/crush/cline) juga tidak punya
  // snippet: satu-satunya baris yang bisa dirakit adalah fallback
  // OPENAI_API_KEY di langkah 3, yang tidak dibaca tool itu untuk
  // konfigurasi Route-X (B-1586; jalur mereka adalah berkas lewat
  // Terapkan ke CLI). Tool ber-env_vars kosong tetapi bernama var
  // kunci sendiri (codex/grok-build/hermes) tetap mendapat snippet
  // var kuncinya yang asli.
  if (Object.keys(tool.env_vars || {}).length === 0 && !tool.env_var_api_key) {
    return '';
  }
  const target = config?.target || tool.active_target || models[0]?.model_id || '';
  // Claude Code dan Goose membaca base URL TANPA sufiks /v1 (B-097/B-099:
  // goose menambahkan v1/chat/completions sendiri ke OPENAI_HOST).
  const tanpaV1 = tool.id === 'claude' || tool.id === 'goose';
  const gwURL = tanpaV1 ? publicBaseURL : `${publicBaseURL}/v1`;
  const key = config?.apiKey || userApiKey || t('cli.placeholderKunciApiRoutex');
  // Aider menuntut prefiks provider LiteLLM pada nama model (B-098).
  const targetTampil =
    tool.id === 'aider' && target && !target.startsWith('openai/')
      ? `openai/${target}`
      : target;

  const lines: string[] = [];

  // 1. Base URL
  for (const [k] of Object.entries(tool.env_vars || {})) {
    if (
      k.includes('BASE') ||
      k.includes('HOST') ||
      k.includes('ENDPOINT') ||
      k.includes('PATH')
    ) {
      lines.push(`export ${k}='${gwURL}'`);
    }
  }
  // Goose juga wajib tahu provider-nya (B-099).
  if (tool.id === 'goose') {
    lines.push(`export GOOSE_PROVIDER='openai'`);
  }

  // 2. Target Model / Rule
  for (const [k] of Object.entries(tool.env_vars || {})) {
    if (k.includes('MODEL') || k.includes('DEFAULT')) {
      lines.push(`export ${k}='${targetTampil}'`);
    }
  }

  // 3. API Key
  const keyVar = tool.env_var_api_key || 'OPENAI_API_KEY';
  lines.push(`export ${keyVar}='${key}'`);

  return lines.join('\n');
};

/** B-1666: peta label kategori CLI — satu sumber untuk toolbar filter
 * dan kartu alat. Nilai mentah `tool.category` dari API tidak berubah;
 * hanya label tampil yang dipetakan. */
const LABEL_KATEGORI_CLI: Record<string, KunciBahasa> = {
  'Coding Agent': 'cli.kategoriAgenKoding',
  'Developer Agent': 'cli.kategoriAgenPengembang',
  'Terminal Assistant': 'cli.kategoriAsistenTerminal',
  'Local LLM': 'cli.kategoriLlmLokal',
  'Git Automation': 'cli.kategoriOtomasiGit',
  'Workflow & Prompts': 'cli.kategoriAlurKerjaPrompt',
  'DevOps & SRE': 'cli.kategoriDevopsSre',
};

export function labelKategoriCli(kategori: string): string {
  // PR-I5: label kategori ikut bahasa aktif; kategori tak dikenal
  // tampil mentah apa adanya (kejujuran katalog).
  return Object.prototype.hasOwnProperty.call(LABEL_KATEGORI_CLI, kategori)
    ? t(LABEL_KATEGORI_CLI[kategori])
    : kategori;
}

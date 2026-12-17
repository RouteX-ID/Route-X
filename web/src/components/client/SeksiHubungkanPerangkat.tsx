import React from 'react';
import { KeyRound, Copy, Check, ExternalLink, ShieldAlert, FileCode } from 'lucide-react';
import { Button } from '../common/Button';
import { Checkbox } from '../common/Checkbox';
import { Select } from '../common/Select';
import { formatTanggal } from '../../lib/formatWaktu';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { getToolCompleteSnippet } from '../cli/types';
import type { APIKey, CLITool, Model } from '../../types';

// B-1904 R7 Client tahap 3: wizard hubungkan perangkat (kunci khusus
// + paket penyiapan) diekstrak dari pages/Client.tsx — JSX utuh,
// state dan handler tetap milik induk lewat props eksplisit.

export interface KunciTerpilih {
  id: string;
  name: string;
  raw: string;
}

export interface SeksiHubungkanPerangkatProps {
  modeKunci: 'baru' | 'lama';
  setModeKunci: (v: 'baru' | 'lama') => void;
  namaPerangkat: string;
  setNamaPerangkat: (v: string) => void;
  membuatKunci: boolean;
  handleBuatKunci: () => Promise<void>;
  tambahModelsRead: boolean;
  setTambahModelsRead: (v: boolean) => void;
  idPilihKunciLama: string;
  idKunciLama: string;
  pilihKunciLama: (id: string) => void;
  kunciAktif: APIKey[];
  kunciTerpilih: KunciTerpilih | null;
  tempelRaw: string;
  ubahTempelRaw: (v: string) => void;
  setIsExportModalOpen: (v: boolean) => void;
  perintahSatuBaris: string;
  handleCopy: (text: string, key: string) => Promise<void>;
  copiedKey: string | null;
  publicBaseURL: string;
  toolsLoading: boolean;
  tools: CLITool[];
  models: Model[];
  rawDipakai: string;
}

export const SeksiHubungkanPerangkat: React.FC<SeksiHubungkanPerangkatProps> = ({
  modeKunci,
  setModeKunci,
  namaPerangkat,
  setNamaPerangkat,
  membuatKunci,
  handleBuatKunci,
  tambahModelsRead,
  setTambahModelsRead,
  idPilihKunciLama,
  idKunciLama,
  pilihKunciLama,
  kunciAktif,
  kunciTerpilih,
  tempelRaw,
  ubahTempelRaw,
  setIsExportModalOpen,
  perintahSatuBaris,
  handleCopy,
  copiedKey,
  publicBaseURL,
  toolsLoading,
  tools,
  models,
  rawDipakai,
}) => {
  const { t } = useBahasa();
  // Lipatan wizard "Hubungkan Perangkat Baru" (B-1640): alur
  // B-1639 utuh: kunci khusus perangkat + peringatan + paket
  // setup, kini hanya tampil saat dibuka.
  return (
    <div id="wizard-klien" className="space-y-6 scroll-mt-20">
      {/* Seksi kunci khusus perangkat + peringatan */}
      <section className="bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5 space-y-4">
        <h2 className="text-sm font-semibold text-text-primary flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-accent-text" aria-hidden="true" />
          {t('client.kunciKhususPerangkat')}
        </h2>

        <div
          role="alert"
          className="text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-xl p-3 sm:p-5 flex items-start gap-2"
        >
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span className="space-y-1">
            <span className="block">
              {t('client.peringatanKunciTersalin')}
              <strong>{t('client.tersalinKeMesinLain')}</strong>
              {t('client.peringatanKunciTersalin2')}
            </span>
            <span className="block">
              {t('client.bilaKunciBocor')}
              {/* B-1673: target sentuh kelas permukaan data
                  >= 28px (DS-10 A) — dulu tautan sebaris 16px.
                  Konsolidasi Client: tujuannya kini daftar di
                  halaman ini sendiri (menu Kunci API dilebur). */}
              <button
                type="button"
                className="underline font-semibold text-amber-200 hover:text-amber-100 inline-flex items-center min-h-[28px] px-1 -my-1 align-middle"
                onClick={() => {
                  document
                    .getElementById('daftar-klien')
                    ?.scrollIntoView({ behavior: 'smooth' });
                }}
              >
                {t('client.daftarKlienDiBawah')}
              </button>
              .
            </span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={modeKunci === 'baru'}
            onClick={() => setModeKunci('baru')}
            className={`text-xs px-3 min-h-[44px] sm:min-h-[36px] rounded-lg font-medium border transition-all ${
              modeKunci === 'baru'
                ? 'bg-accent text-white font-bold border-accent'
                : 'bg-bg-surface-2 text-text-muted border-border hover:text-white'
            }`}
          >
            {t('client.buatKunciBaruDisarankan')}
          </button>
          <button
            type="button"
            aria-pressed={modeKunci === 'lama'}
            onClick={() => setModeKunci('lama')}
            className={`text-xs px-3 min-h-[44px] sm:min-h-[36px] rounded-lg font-medium border transition-all ${
              modeKunci === 'lama'
                ? 'bg-accent text-white font-bold border-accent'
                : 'bg-bg-surface-2 text-text-muted border-border hover:text-white'
            }`}
          >
            {t('client.pakaiKunciSudahAda')}
          </button>
        </div>

        {modeKunci === 'baru' ? (
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
              <label className="flex-1 space-y-1">
                <span className="text-xs text-text-muted">{t('client.labelPerangkat')}</span>
                <input
                  type="text"
                  value={namaPerangkat}
                  onChange={(e) => setNamaPerangkat(e.target.value)}
                  placeholder={t('client.labelPerangkatPlaceholder')}
                  autoComplete="off"
                  className="w-full bg-bg-surface-2 border border-border rounded-md px-3 py-2 min-h-[44px] sm:min-h-[38px] text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
                />
              </label>
              <Button
                variant="primary"
                onClick={() => void handleBuatKunci()}
                disabled={membuatKunci || !namaPerangkat.trim()}
                className="gap-1.5"
              >
                <KeyRound className="w-3.5 h-3.5" />
                {membuatKunci ? t('client.membuat') : t('client.buatKunciPerangkat')}
              </Button>
            </div>
            <Checkbox
              checked={tambahModelsRead}
              onChange={(e) => setTambahModelsRead(e.target.checked)}
              label={
                <span className="text-xs text-text-secondary">
                  {t('client.tambahCakupanModelsRead')}
                  <code>models:read</code>
                  {t('client.tambahCakupanModelsRead2')}
                  <code>inference</code>
                  {t('client.tambahCakupanModelsRead3')}
                </span>
              }
            />
            <p className="text-label text-text-muted">
              {t('client.kunciBaruKhususPerangkat')}
              <code>inference</code>
              {t('client.kunciBaruKhususPerangkat2')}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-label text-text-muted">
              {t('client.memakaiKunciLamaEksplisit')}
            </p>
            <div className="block space-y-1">
              <label htmlFor={idPilihKunciLama} className="block text-xs text-text-muted">
                {t('client.kunciDapatDipakaiKlien')}
              </label>
              {/* B-1649: Select kustom proyek menggantikan elemen
                  select native (render bawaan browser dilarang).
                  B-1654(a,c): label terasosiasi htmlFor + placeholder
                  deskriptif agar judul bottom sheet ponsel bermakna. */}
              <Select
                id={idPilihKunciLama}
                value={idKunciLama}
                onChange={pilihKunciLama}
                placeholder={t('client.pilihKunciDapatDipakaiKlien')}
                aria-label={t('client.kunciDapatDipakaiKlien')}
                options={[
                  { value: '', label: t('client.pilihKunciAktif') },
                  ...kunciAktif.map((k) => ({
                    value: k.id,
                    label: `${k.name} (${k.masked_key})`,
                    description: t('client.terakhirDipakai', {
                      waktu: k.last_used_at ? formatTanggal(k.last_used_at) : t('client.belumPernah'),
                    }),
                  })),
                ]}
              />
            </div>
            {kunciTerpilih && modeKunci === 'lama' && (
              <label className="block space-y-1">
                <span className="text-xs text-text-muted">
                  {t('client.nilaiMentahKunciLabel', { nama: kunciTerpilih.name })}
                </span>
                <input
                  type="password"
                  value={tempelRaw}
                  autoComplete="off"
                  onChange={(e) => ubahTempelRaw(e.target.value)}
                  placeholder="sk_..."
                  className="w-full bg-bg-surface-2 border border-border rounded-md px-3 py-2 min-h-[44px] sm:min-h-[38px] text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none font-mono"
                />
              </label>
            )}
            {/* Konsolidasi Client: tombol "Kelola & cabut kunci
                di Kunci API" dihapus — kelola & cabut kini ada di
                kartu daftar pada halaman ini sendiri. */}
          </div>
        )}

        {kunciTerpilih && (
          <p role="status" className="text-xs text-text-secondary">
            {t('client.kunciTerpilihPaket')}
            <strong>{kunciTerpilih.name}</strong>
            {kunciTerpilih.raw
              ? t('client.nilaiMentahSiapDisalin')
              : t('client.nilaiMentahBelumDiisi', { penanda: t('cli.placeholderKunciApiRoutex') })}
          </p>
        )}
      </section>

      {/* Seksi paket penyiapan — hanya sesudah kunci dipilih/dibuat */}
      {kunciTerpilih && (
        <section className="bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-text-primary flex items-center gap-2 min-w-0">
              <FileCode className="w-4 h-4 shrink-0 text-accent-text" aria-hidden="true" />
              {t('client.paketPenyiapanUntuk', { nama: kunciTerpilih.name })}
            </h2>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setIsExportModalOpen(true)}
              className="text-xs gap-1 whitespace-nowrap shrink-0 text-text-muted hover:text-white"
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              {t('client.lihatSkripPenuh')}
            </Button>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider">
              {t('client.eksporCepatTerminalLaptop')}
            </h3>
            <p className="text-xs text-text-secondary">
              {t('client.jalankanPerintahTerminal')}
            </p>
            <div className="flex items-start gap-2 bg-bg-surface-2 border border-border p-2 rounded-lg">
              <pre className="text-label font-mono text-accent-text flex-1 overflow-x-auto whitespace-pre leading-relaxed select-all m-0">
                {perintahSatuBaris}
              </pre>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs gap-1 text-text-muted hover:text-white"
                onClick={() => void handleCopy(perintahSatuBaris, 'laptop-snippet')}
              >
                {copiedKey === 'laptop-snippet' ? (
                  <Check className="w-3.5 h-3.5 text-accent-text" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedKey === 'laptop-snippet' ? t('client.tersalin') : t('client.salin')}
              </Button>
            </div>
            {/* P1 Codex (temuan peninjau PR #55, 6 Des 2026):
                Codex TIDAK membaca variabel OPENAI_API_BASE —
                endpoint-nya diatur lewat config.toml (openai_base_url
                atau [model_providers.<id>] base_url + env_key).
                Tanpa konfigurasi itu, kunci yang diekspor di atas
                terkirim ke endpoint bawaan OpenAI. Peringatan ini
                tampil di samping perintahnya, bukan di dokumentasi
                terpisah, supaya tidak terlewat saat menyalin.
                Ronde 2: mendefinisikan [model_providers.routex]
                saja TIDAK mengaktifkannya — kunci akar
                model_provider = "routex" wajib disetel, beserta
                wire_api = "responses" (satu-satunya wire API yang
                didukung Codex; tools.go:126-129, manager.go:3360).
                Istilah "provider" diganti "penyedia" mengikuti
                kosakata proyek. */}
            <p className="text-label leading-relaxed text-amber-300/90">
              {t('client.peringatanCodex')}
              <code className="font-mono">OPENAI_API_BASE</code>
              {t('client.peringatanCodex2')}
              <code className="font-mono">~/.codex/config.toml</code>
              {t('client.peringatanCodex3')}
              <code className="font-mono">model_provider = &quot;routex&quot;</code>
              {t('client.peringatanCodex4')}
              <code className="font-mono">[model_providers.routex]</code>
              {t('client.peringatanCodex5')}
              <code className="font-mono">base_url</code>
              {t('client.peringatanCodex6')}
              {publicBaseURL}/v1
              {t('client.peringatanCodex7')}
              <code className="font-mono">env_key = &quot;OPENAI_API_KEY&quot;</code>
              {t('client.peringatanCodex8')}
              <code className="font-mono">wire_api = &quot;responses&quot;</code>
              {t('client.peringatanCodex9')}
            </p>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider">
              {t('client.cuplikanPerPerkakas')}
            </h3>
            {toolsLoading && <p className="text-xs text-text-muted">{t('client.memuatKatalogPerkakas')}</p>}
            {!toolsLoading && tools.length === 0 && (
              <p className="text-xs text-text-muted">
                {t('client.katalogPerkakasTidakTermuat')}
              </p>
            )}
            <div className="divide-y divide-border/60">
              {tools.map((tool) => {
                const snippet = getToolCompleteSnippet(
                  tool,
                  {
                    mode: 'model_only',
                    target: models[0]?.model_id || tool.active_target || '',
                    apiKey: rawDipakai,
                  },
                  models,
                  rawDipakai,
                  publicBaseURL,
                );
                return (
                  <div key={tool.id} className="py-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-semibold text-text-primary">{tool.name}</h4>
                      {snippet && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-xs gap-1 text-text-muted hover:text-white"
                          onClick={() => void handleCopy(snippet, `snippet-${tool.id}`)}
                        >
                          {copiedKey === `snippet-${tool.id}` ? (
                            <Check className="w-3.5 h-3.5 text-accent-text" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          {copiedKey === `snippet-${tool.id}` ? t('client.tersalin') : t('client.salinCuplikan')}
                        </Button>
                      )}
                    </div>
                    {snippet ? (
                      <>
                        <code className="block text-label font-mono text-accent-text whitespace-nowrap overflow-x-auto select-all">
                          {snippet.split('\n')[0]}
                        </code>
                        {/* Ronde 2 PR #55 temuan #2: perkakas tanpa
                            permukaan env (env_vars kosong) tetapi
                            dengan var kunci sendiri — codex,
                            grok-build — hanya mengekspor kuncinya;
                            endpoint-nya hidup di berkas konfigurasi
                            perkakas. Tanpa catatan ini, pengguna
                            menyalin satu baris kunci dan mengira
                            perkakas sudah terarah ke gateway,
                            padahal kunci itu terkirim ke endpoint
                            bawaan perkakas. */}
                        {Object.keys(tool.env_vars || {}).length === 0 && tool.env_var_api_key && (
                          <p className="text-label leading-relaxed text-amber-300/90">
                            {t('client.perkakasBerkasKonfigurasi')}
                            {publicBaseURL}/v1
                            {t('client.perkakasBerkasKonfigurasi2')}
                          </p>
                        )}
                      </>
                    ) : (
                      <p className="text-label text-text-muted">
                        {t('client.perkakasTanpaVariabelLingkungan')}
                        {publicBaseURL}/v1
                        {t('client.perkakasTanpaVariabelLingkungan2')}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}
    </div>
  );
};

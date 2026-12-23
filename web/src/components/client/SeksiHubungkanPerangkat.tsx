import React, { useState } from 'react';
import { KeyRound, Copy, Check, ExternalLink, ShieldAlert } from 'lucide-react';
import { Button } from '../common/Button';
import { Checkbox } from '../common/Checkbox';
import { Drawer } from '../common/Drawer';
import { kelasSegmen, kelasTrekSegmen } from '../common/kelasSegmen';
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
  isOpen: boolean;
  onClose: () => void;
  modeKunci: 'baru' | 'lama';
  gantiModeKunci: (v: 'baru' | 'lama') => void;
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
  isOpen,
  onClose,
  modeKunci,
  gantiModeKunci,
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
  // Satu cuplikan sekaligus: seluruh katalog perkakas dulu dirender
  // berderet. Pilihan yang hilang dari katalog jatuh ke perkakas pertama.
  const [idPerkakas, setIdPerkakas] = useState('');
  const perkakas = tools.find((x) => x.id === idPerkakas) ?? tools[0] ?? null;
  const cuplikanPerkakas = perkakas
    ? getToolCompleteSnippet(
        perkakas,
        {
          mode: 'model_only',
          target: models[0]?.model_id || perkakas.active_target || '',
          apiKey: rawDipakai,
        },
        models,
        rawDipakai,
        publicBaseURL,
      )
    : null;
  const tombolSalin = (teks: string, kunci: string, label: string) => (
    <Button
      variant="ghost"
      size="sm"
      className="shrink-0"
      onClick={() => void handleCopy(teks, kunci)}
      icon={
        copiedKey === kunci ? (
          <Check className="w-3.5 h-3.5 text-emerald-400" />
        ) : (
          <Copy className="w-3.5 h-3.5" />
        )
      }
    >
      {copiedKey === kunci ? t('client.tersalin') : label}
    </Button>
  );
  const LANGKAH = [
    { id: 'baru', label: t('client.buatKunciBaruDisarankan') },
    { id: 'lama', label: t('client.pakaiKunciSudahAda') },
  ] as const;

  // Alur "Hubungkan Perangkat Baru" (B-1639/B-1640): kunci khusus
  // perangkat + peringatan + paket penyiapan. Tahap 4: hidup di drawer,
  // jadi daftar kunci tidak lagi terdorong ke bawah.
  return (
    <Drawer
      isOpen={isOpen}
      // Selama kunci dibuat drawer tidak ditutup: nilai mentahnya hanya
      // tampil sekali, di sini.
      onClose={() => {
        if (!membuatKunci) onClose();
      }}
      title={t('client.hubungkanPerangkatBaru')}
      lebar="lebar"
    >
      <section className="space-y-4">
        <h3 className="text-sm font-semibold text-text-primary">{t('client.kunciKhususPerangkat')}</h3>

        <div
          role="note"
          className="text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-lg p-3 flex items-start gap-2"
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
              {t('client.daftarKlien')}.
            </span>
          </span>
        </div>

        <div className={`${kelasTrekSegmen} flex-wrap w-fit`} role="group" aria-label={t('client.kunciKhususPerangkat')}>
          {LANGKAH.map((l) => (
            <button
              key={l.id}
              type="button"
              aria-pressed={modeKunci === l.id}
              onClick={() => gantiModeKunci(l.id)}
              className={kelasSegmen(modeKunci === l.id, 'min-h-[44px] sm:pointer-fine:min-h-[30px]')}
            >
              {l.label}
            </button>
          ))}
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
                  className="w-full bg-bg-surface-2 border border-border rounded-md px-3 py-2 min-h-[44px] sm:pointer-fine:min-h-[38px] text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
                />
              </label>
              <Button
                variant="primary"
                onClick={() => void handleBuatKunci()}
                disabled={membuatKunci || !namaPerangkat.trim()}
                icon={<KeyRound className="w-3.5 h-3.5" />}
              >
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
                  className="w-full bg-bg-surface-2 border border-border rounded-md px-3 py-2 min-h-[44px] sm:pointer-fine:min-h-[38px] text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none font-mono"
                />
              </label>
            )}
            {/* Konsolidasi Client: tombol "Kelola & cabut kunci
                di Kunci API" dihapus — kelola & cabut kini ada di
                kartu daftar pada halaman ini sendiri. */}
          </div>
        )}

        {kunciTerpilih && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p role="status" className="text-xs text-text-secondary min-w-0">
              {t('client.kunciTerpilihPaket')}
              <strong>{kunciTerpilih.name}</strong>
              {kunciTerpilih.raw
                ? t('client.nilaiMentahSiapDisalin')
                : t('client.nilaiMentahBelumDiisi', { penanda: t('cli.placeholderKunciApiRoutex') })}
            </p>
            {kunciTerpilih.raw && tombolSalin(kunciTerpilih.raw, 'kunci-mentah', t('client.salinKunci'))}
          </div>
        )}
      </section>

      {/* Paket penyiapan — hanya sesudah kunci dipilih/dibuat */}
      {kunciTerpilih && (
        <section className="space-y-4 border-t border-border/60 pt-4 sm:pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-text-primary min-w-0 break-words">
              {t('client.paketPenyiapanUntuk', { nama: kunciTerpilih.name })}
            </h3>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setIsExportModalOpen(true)}
              icon={<ExternalLink className="w-3.5 h-3.5" />}
              className="shrink-0"
            >
              {t('client.lihatSkripPenuh')}
            </Button>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-label font-medium text-text-muted uppercase tracking-wider">
                {t('client.eksporCepatTerminalLaptop')}
              </h4>
              {tombolSalin(perintahSatuBaris, 'laptop-snippet', t('client.salin'))}
            </div>
            <p className="text-xs text-text-secondary">{t('client.jalankanPerintahTerminal')}</p>
            <pre className="text-label font-mono text-text-primary bg-bg-surface-2 rounded-lg p-3 overflow-x-auto whitespace-pre leading-relaxed select-all m-0">
              {perintahSatuBaris}
            </pre>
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
            <h4 className="text-label font-medium text-text-muted uppercase tracking-wider">
              {t('client.cuplikanPerPerkakas')}
            </h4>
            {toolsLoading && <p className="text-xs text-text-muted">{t('client.memuatKatalogPerkakas')}</p>}
            {!toolsLoading && !perkakas && (
              <p className="text-xs text-text-muted">{t('client.katalogPerkakasTidakTermuat')}</p>
            )}
            {perkakas && (
              <>
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <Select
                      value={perkakas.id}
                      onChange={setIdPerkakas}
                      searchable={tools.length > 8}
                      aria-label={t('client.pilihPerkakasAria')}
                      options={tools.map((x) => ({ value: x.id, label: x.name }))}
                    />
                  </div>
                  {cuplikanPerkakas &&
                    tombolSalin(cuplikanPerkakas, `snippet-${perkakas.id}`, t('client.salinCuplikan'))}
                </div>
                {cuplikanPerkakas ? (
                  <>
                    <pre className="text-label font-mono text-text-primary bg-bg-surface-2 rounded-lg p-3 overflow-x-auto whitespace-pre leading-relaxed select-all m-0">
                      {cuplikanPerkakas}
                    </pre>
                    {/* Ronde 2 PR #55 temuan #2: perkakas tanpa
                        permukaan env tetapi dengan var kunci sendiri
                        (codex, grok-build) hanya mengekspor kuncinya;
                        endpoint-nya hidup di berkas konfigurasi. Tanpa
                        catatan ini kunci terkirim ke endpoint bawaan
                        perkakas. */}
                    {Object.keys(perkakas.env_vars || {}).length === 0 && perkakas.env_var_api_key && (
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
              </>
            )}
          </div>
        </section>
      )}
    </Drawer>
  );
};

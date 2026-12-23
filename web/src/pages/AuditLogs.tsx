import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import type { AuditLogEntry } from '../types';
import { getErrorMessage } from '../utils/error';
import {
  DataTableShell,
  kelasBarisPadat,
  kelasSelIsiPadat,
  kelasSelKepalaPadat,
} from '../components/common/DataTableShell';
import { kelasSegmen, kelasTrekSegmen } from '../components/common/kelasSegmen';
import { Button } from '../components/common/Button';
import { PageHeader } from '../components/common/PageHeader';
import { QueryError } from '../components/common/QueryError';
import { PenandaDataTerakhir } from '../components/common/PenandaDataTerakhir';
import { Skeleton } from '../components/common/Skeleton';
import { keadaanMuat } from '../lib/keadaanMuat';
import { formatTanggalWaktu } from '../lib/formatWaktu';
import { labelPeran, labelAksiAudit, labelSumberDayaAudit } from '../lib/labelStatus';
import { Drawer } from '../components/common/Drawer';
import { ChevronRight, RefreshCw, ScrollText, Search } from 'lucide-react';
import { useBahasa } from '../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../lib/bahasa/kamus-id';

// Halaman Log Audit (B-108): endpoint GET /api/admin/system/audit-logs dan
// klien `api.system.auditLogs` sudah lama ada, tetapi tidak ada UI yang
// mengonsumsinya — jejak audit hanya bisa dibaca lewat API mentah.
//
// Filter yang ditawarkan persis yang didukung handler-nya: `action`
// (kecocokan persis), `resource_type` (kecocokan persis),
// `actor_user_id` (UUID pelaku, kecocokan persis — dihubungkan handler
// pada B-139), dan rentang waktu (`window` atau `from` eksplisit).

type JendelaAudit = '24h' | '7d' | '30d' | 'semua';

const PILIHAN_JENDELA: Array<{ nilai: JendelaAudit; labelKunci: KunciBahasa }> = [
  { nilai: '24h', labelKunci: 'audit.jendela24Jam' },
  { nilai: '7d', labelKunci: 'audit.jendela7Hari' },
  { nilai: '30d', labelKunci: 'audit.jendela30Hari' },
  { nilai: 'semua', labelKunci: 'audit.jendelaSemuaWaktu' },
];

// Awal rentang untuk pilihan "Semua Waktu": dikirim sebagai from eksplisit
// agar backend tidak diam-diam memakai bawaan 24 jamnya (pola yang sama
// dengan halaman Permintaan).
const AWAL_SEMUA_WAKTU = '1970-01-01T00:00:00Z';

// P-01: format waktu kini dari formatter terpusat id-ID 24 jam
// (lib/formatWaktu) — sebelumnya locale bawaan peramban (en-US).
const formatWaktu = formatTanggalWaktu;

export const AuditLogs: React.FC = () => {
  const { t, tJamak } = useBahasa();
  const labelAktor = (e: AuditLogEntry): string =>
    e.actor_email || e.actor_user_id || t('audit.aktorSistem');
  const [entries, setEntries] = useState<AuditLogEntry[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [jendela, setJendela] = useState<JendelaAudit>('24h');
  const [aksi, setAksi] = useState('');
  const [jenisSumberDaya, setJenisSumberDaya] = useState('');
  const [aktor, setAktor] = useState('');
  // FE-35: filter yang SUDAH diterapkan — satu-satunya yang dibaca
  // loadEntries. State aksi/jenisSumberDaya/aktor di atas adalah draf
  // input; tanpa pemisahan ini "Muat Lebih Banyak" mencampur draf
  // belum diterapkan dengan nextCursor milik filter lama.
  const [filterTerapan, setFilterTerapan] = useState({ aksi: '', jenisSumberDaya: '', aktor: '' });
  // Konteks halaman yang SEDANG tampil: snapshot filter + jendela dari
  // muatan pertama yang SUKSES terakhir. "Muat Lebih Banyak" wajib
  // memakai snapshot ini — bukan filterTerapan — karena filterTerapan
  // sudah berganti begitu Terapkan ditekan, walau muatannya gagal;
  // mencampur nextCursor lama dengan filter baru mengotori daftar
  // (tinjauan Neon PR #80).
  const [konteksHalaman, setKonteksHalaman] = useState<{ aksi: string; jenisSumberDaya: string; aktor: string; jendela: JendelaAudit }>({
    aksi: '',
    jenisSumberDaya: '',
    aktor: '',
    jendela: '24h',
  });
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<{ galat: unknown } | null>(null);
  const [selected, setSelected] = useState<AuditLogEntry | null>(null);

  // Penjaga race daftar: abaikan respons basi bila filter sudah berganti.
  const listReqRef = useRef(0);

  const loadEntries = async (cursor?: string, filter = filterTerapan, jendelaPakai = jendela) => {
    const reqId = ++listReqRef.current;
    if (cursor) setIsLoadingMore(true);
    else setIsLoading(true);
    try {
      const params: Record<string, string> = {};
      // R-08 (Polesan #3): ukuran muat disamakan dengan Permintaan
      // (25 per muat) — sebelumnya halaman ini memakai bawaan
      // server 50 sehingga pola muat antarpermukaan tak seragam.
      // Endpoint sudah menghormati parameter limit.
      params.limit = '25';
      if (cursor) params.cursor = cursor;
      if (jendelaPakai === 'semua') params.from = AWAL_SEMUA_WAKTU;
      else params.window = jendelaPakai;
      if (filter.aksi.trim()) params.action = filter.aksi.trim();
      if (filter.jenisSumberDaya.trim()) params.resource_type = filter.jenisSumberDaya.trim();
      if (filter.aktor.trim()) params.actor_user_id = filter.aktor.trim();

      const res = await api.system.auditLogs(params);
      if (listReqRef.current !== reqId) return;
      if (cursor) {
        setEntries((prev) => [...prev, ...(res.items || [])]);
      } else {
        setEntries(res.items || []);
        // Daftar + cursor baru kini milik konteks ini — catat sebagai
        // konteks halaman tampil untuk muatan lanjutan berikutnya.
        setKonteksHalaman({ ...filter, jendela: jendelaPakai });
      }
      setNextCursor(res.next_cursor);
      setLoadError(null);
    } catch (err: unknown) {
      if (listReqRef.current !== reqId) return;
      setLoadError({ galat: err });
    } finally {
      if (listReqRef.current === reqId) {
        setIsLoading(false);
        setIsLoadingMore(false);
      }
    }
  };

  // Muat ulang dari halaman pertama setiap kali jendela berubah; filter
  // teks diterapkan lewat tombol Terapkan Filter / Enter (bukan per ketik)
  // karena keduanya kecocokan persis di backend.
  useEffect(() => {
    void loadEntries();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jendela]);

  const terapkanFilter = () => {
    // FE-35: bekukan draf menjadi filter terapan, lalu muat dengan
    // salinan itu — halaman lanjutan sesudahnya mengikuti filter ini,
    // bukan draf yang mungkin sudah berubah lagi.
    const f = { aksi, jenisSumberDaya, aktor };
    setFilterTerapan(f);
    void loadEntries(undefined, f);
  };

  const gagalKosong =
    keadaanMuat({ memuat: isLoading, gagal: loadError != null, jumlah: entries.length }) === 'gagal';

  // Nilai mentah enum tetap ditampilkan di samping labelnya bila
  // berbeda: filter di atas mencocokkan nilai mentah itu persis (Q-10).
  const mentahBilaBeda = (label: string, mentah: string) => (label !== mentah ? mentah : null);

  return (
    <div className="space-y-4">
      <PageHeader description={t('audit.deskripsi')} />

      {/* B04: pola baku galat — QueryError sebaris + penanda data
          terakhir; daftar lama TIDAK di-unmount saat muat-ulang
          gagal (samakan Requests). */}
      {loadError && (
        <QueryError message={getErrorMessage(loadError.galat, t('audit.gagalMemuat'))} onRetry={() => void loadEntries()} />
      )}
      {loadError != null && entries.length > 0 && <PenandaDataTerakhir />}

      {/* B-1006: pengumum live sopan JUMLAH hasil filter log audit
          — pola B-970 di Requests: role="status" +
          aria-live="polite" sr-only; daftarnya sendiri bukan live
          region agar tidak bising. */}
      <span role="status" aria-live="polite" className="sr-only">
        {isLoading
          ? t('audit.memuatHasil')
          : tJamak('audit.ditampilkanSatu', 'audit.ditampilkanLain', entries.length)}
      </span>

      {/* B-1631 (arahan Arpay): SATU box samar membungkus KESELURUHAN
          hasil log. Tahap 5 refaktor UI/UX: baris perkakas (rentang,
          filter, Segarkan) menjadi kepala panel yang sama, seperti
          halaman Permintaan. */}
      <div className="bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5">
        <div className="pb-3 mb-1 border-b border-border/60 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div role="group" aria-label={t('audit.pilihRentangAria')} className={`${kelasTrekSegmen} flex-wrap w-fit`}>
              {PILIHAN_JENDELA.map((p) => (
                <button
                  key={p.nilai}
                  type="button"
                  onClick={() => setJendela(p.nilai)}
                  aria-pressed={jendela === p.nilai}
                  className={kelasSegmen(jendela === p.nilai, 'min-h-[44px] sm:min-h-[28px]')}
                >
                  {t(p.labelKunci)}
                </button>
              ))}
            </div>
            <Button
              variant="secondary"
              size="sm"
              className="min-h-[44px] sm:min-h-[36px]"
              onClick={() => void loadEntries()}
              isLoading={isLoading}
              icon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
            >
              {t('umum.segarkan')}
            </Button>
          </div>

          {/* Kecocokan persis aksi, jenis sumber daya, dan aktor. */}
          <form
            className="flex flex-col lg:flex-row gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              terapkanFilter();
            }}
          >
            <label className="flex-1 min-w-0">
              <span className="sr-only">{t('audit.filterAksi')}</span>
              <input
                type="text"
                value={aksi}
                onChange={(e) => setAksi(e.target.value)}
                placeholder={t('audit.contohAksi')}
                className="input-ringkas min-h-[44px] sm:min-h-[34px] w-full bg-bg-surface-1 border border-border rounded-md px-3 py-1.5 sm:py-2 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
              />
            </label>
            <label className="flex-1 min-w-0">
              <span className="sr-only">{t('audit.filterSumberDaya')}</span>
              <input
                type="text"
                value={jenisSumberDaya}
                onChange={(e) => setJenisSumberDaya(e.target.value)}
                placeholder={t('audit.contohSumberDaya')}
                className="input-ringkas min-h-[44px] sm:min-h-[34px] w-full bg-bg-surface-1 border border-border rounded-md px-3 py-1.5 sm:py-2 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
              />
            </label>
            <label className="flex-1 min-w-0">
              <span className="sr-only">{t('audit.filterAktor')}</span>
              <input
                type="text"
                value={aktor}
                onChange={(e) => setAktor(e.target.value)}
                placeholder={t('audit.placeholderUuid')}
                className="input-ringkas min-h-[44px] sm:min-h-[34px] w-full bg-bg-surface-1 border border-border rounded-md px-3 py-1.5 sm:py-2 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
              />
            </label>
            <Button
              variant="secondary"
              size="sm"
              type="submit"
              icon={<Search className="w-3.5 h-3.5" aria-hidden="true" />}
              className="min-h-[44px] sm:min-h-[36px]"
            >
              {t('audit.terapkanFilter')}
            </Button>
          </form>
        </div>

        {entries.length > 0 ? (
          <>
            {/* Tabel dari sm ke atas; di bawah itu daftar ponsel.
                Tahap 5: SATU baris teks per entri (dulu sampai tiga
                tumpuk); peran, ID sumber daya, dan metadata lengkap
                tinggal di drawer detail. */}
            <DataTableShell testId="tabel-log-audit" className="hidden sm:block">
              <thead>
                <tr className="border-b border-border/60">
                  <th scope="col" className={kelasSelKepalaPadat}>{t('audit.kolomWaktu')}</th>
                  <th scope="col" className={kelasSelKepalaPadat}>{t('audit.kolomAktor')}</th>
                  <th scope="col" className={kelasSelKepalaPadat}>{t('audit.kolomAksi')}</th>
                  <th scope="col" className={kelasSelKepalaPadat}>{t('audit.kolomSumberDaya')}</th>
                  <th scope="col" className={`${kelasSelKepalaPadat} hidden lg:table-cell`}>IP</th>
                  <th scope="col" className={kelasSelKepalaPadat}>
                    <span className="sr-only">{t('umum.detail')}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {entries.map((e) => {
                  const labelAksi = labelAksiAudit(e.action);
                  const labelSumberDaya = labelSumberDayaAudit(e.resource_type);
                  const aksiMentah = mentahBilaBeda(labelAksi, e.action);
                  const sumberDayaMentah = mentahBilaBeda(labelSumberDaya, e.resource_type);
                  return (
                    // Baris tetap baris (tanpa role/tabIndex pada tr, pola
                    // RequestTableRow): tombol asli ada di sel aksi, klik
                    // baris hanya peningkatan untuk tetikus.
                    <tr key={e.id} onClick={() => setSelected(e)} className={`${kelasBarisPadat} group`}>
                      <td className={`${kelasSelIsiPadat} whitespace-nowrap tabular-nums text-text-muted`}>
                        {formatWaktu(e.occurred_at)}
                      </td>
                      <td className={`${kelasSelIsiPadat} max-w-[240px]`}>
                        <span className="flex items-baseline gap-2 min-w-0">
                          <span className="truncate text-text-primary" title={labelAktor(e)}>{labelAktor(e)}</span>
                          {e.actor_role && (
                            <span className="hidden xl:inline shrink-0 text-label text-text-muted">{labelPeran(e.actor_role)}</span>
                          )}
                        </span>
                      </td>
                      <td className={`${kelasSelIsiPadat} whitespace-nowrap`}>
                        <span className="font-medium text-text-primary">{labelAksi}</span>
                        {aksiMentah && (
                          <span className="ml-2 text-label text-text-muted font-mono">{aksiMentah}</span>
                        )}
                      </td>
                      <td className={`${kelasSelIsiPadat} whitespace-nowrap`}>
                        <span className="text-text-secondary">{labelSumberDaya}</span>
                        {sumberDayaMentah && (
                          <span className="hidden lg:inline ml-2 text-label text-text-muted font-mono">{sumberDayaMentah}</span>
                        )}
                      </td>
                      <td className={`${kelasSelIsiPadat} whitespace-nowrap font-mono text-text-muted hidden lg:table-cell`}>
                        {e.ip || '—'}
                      </td>
                      <td className={`${kelasSelIsiPadat} sm:pointer-fine:py-0.5 text-right whitespace-nowrap`}>
                        {/* W3-14: detail tercapai keyboard lewat tombol asli. */}
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            setSelected(e);
                          }}
                          aria-label={t('audit.lihatDetailAria', { aksi: e.action })}
                          className="rounded text-left min-h-[44px] sm:pointer-fine:min-h-[28px] min-w-[28px] inline-flex items-center gap-0.5 px-1 text-text-muted group-hover:text-text-primary transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                        >
                          {t('umum.detail')}
                          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </DataTableShell>

            {/* B07: padanan ponsel <sm — aksi + waktu di baris pertama,
                aktor/sumber daya/IP sebagai meta di bawahnya. */}
            <div className="sm:hidden divide-y divide-border/60">
              {entries.map((e) => (
                <div key={e.id} className="py-3 space-y-1">
                  <div className="flex items-baseline justify-between gap-2">
                    {/* B-1680 butir 2: chip aksi baris membawa lantai
                        lebar sentuh sendiri — sebelumnya min-w-0 sehingga
                        chip "Uji" hanya 15px lebarnya di ponsel.
                        B-1863: area sentuh vertikal kartu ponsel naik ke
                        44px; -my-3 mengimbangi sebagian (44 − 24 = 20px
                        tata letak baris) — dibatasi -my-3 (12px) agar
                        tidak menembus padding kartu py-3 (ronde 1 Neon:
                        kompensasi lama menonjol 2px di atas kartu dan menimpa
                        kartu sebelumnya). min-w-[44px] agar label pendek
                        seperti "Masuk" tetap 44px lebarnya. */}
                    <button
                      type="button"
                      onClick={() => setSelected(e)}
                      aria-label={t('audit.lihatDetailAria', { aksi: e.action })}
                      className="py-1.5 -my-3 min-h-[44px] min-w-[44px] inline-flex items-center text-xs font-semibold text-text-primary hover:underline underline-offset-2 cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent rounded text-left"
                    >
                      {/* B-1667: elipsis wajib pada span anak — text-overflow
                          tidak bekerja pada teks langsung flex container. */}
                      <span className="truncate">{labelAksiAudit(e.action)}</span>
                    </button>
                    <span className="text-label text-text-muted whitespace-nowrap shrink-0">
                      {formatWaktu(e.occurred_at)}
                    </span>
                  </div>
                  <p className="text-label text-text-secondary truncate">
                    {labelAktor(e)}
                    {e.actor_role ? ` · ${labelPeran(e.actor_role)}` : ''} · {labelSumberDayaAudit(e.resource_type)}
                    {e.resource_id ? ` · ${e.resource_id}` : ''}
                  </p>
                  <p className="text-label text-text-muted font-mono">IP {e.ip || '—'}</p>
                </div>
              ))}
            </div>

            {nextCursor && (
              <div className="pt-3 border-t border-border/60 flex justify-center">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    void loadEntries(
                      nextCursor,
                      {
                        aksi: konteksHalaman.aksi,
                        jenisSumberDaya: konteksHalaman.jenisSumberDaya,
                        aktor: konteksHalaman.aktor,
                      },
                      konteksHalaman.jendela,
                    )
                  }
                  isLoading={isLoadingMore}
                >
                  {t('audit.muatLebihBanyak')}
                </Button>
              </div>
            )}
          </>
        ) : isLoading ? (
          // W3-13/B06: skeleton baris tabel, bukan teks polos.
          <div className="animate-pulse divide-y divide-border/60" role="status" aria-label={t('audit.memuatLogAria')}>
            {[...Array(4)].map((_, i) => (
              <div key={i} className="flex items-center gap-4 py-2.5">
                <Skeleton className="h-3.5 w-24 shrink-0" />
                <Skeleton className="h-3.5 flex-1" />
                <Skeleton className="h-3.5 w-20 shrink-0" />
                <Skeleton className="h-3.5 w-16 shrink-0 hidden sm:block" />
              </div>
            ))}
          </div>
        ) : (
          // Gagal ≠ kosong: daftar yang gagal dimuat belum terukur.
          <div className="py-12 px-4 text-center space-y-3">
            <ScrollText className="w-8 h-8 mx-auto text-text-muted/40" aria-hidden="true" />
            {/* B-865: judul blok keadaan = h3, sejajar judul keadaan Egress. */}
            <h3 className="text-sm font-semibold text-text-primary">
              {gagalKosong ? t('audit.belumDapatDimuatJudul') : t('audit.belumAdaJudul')}
            </h3>
            <p className="text-xs text-text-muted max-w-sm mx-auto">
              {gagalKosong ? t('audit.belumTerukur') : t('audit.belumAdaDeskripsi')}
            </p>
          </div>
        )}
      </div>

      {/* Detail satu catatan: metadata lengkap lewat drawer (Calm Console) */}
      <Drawer
        isOpen={selected !== null}
        onClose={() => setSelected(null)}
        title={t('audit.detailJudul')}
        subtitle={selected ? formatWaktu(selected.occurred_at) : undefined}
        lebar="standar"
      >
        {selected && (
          <dl className="space-y-3 text-xs">
            <div>
              <dt className="text-text-muted font-mono text-label uppercase tracking-wide">{t('audit.kolomAksi')}</dt>
              <dd className="mt-0.5 text-text-primary break-all">
                {labelAksiAudit(selected.action)}
                {labelAksiAudit(selected.action) !== selected.action && (
                  <span className="block font-mono text-label text-text-muted">{selected.action}</span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-text-muted font-mono text-label uppercase tracking-wide">{t('audit.kolomAktor')}</dt>
              <dd className="mt-0.5 text-text-primary break-all">
                {labelAktor(selected)}
                {selected.actor_role ? ` · ${labelPeran(selected.actor_role)}` : ''}
              </dd>
            </div>
            <div>
              <dt className="text-text-muted font-mono text-label uppercase tracking-wide">{t('audit.kolomSumberDaya')}</dt>
              <dd className="mt-0.5 text-text-primary break-all">
                {labelSumberDayaAudit(selected.resource_type)}
                {labelSumberDayaAudit(selected.resource_type) !== selected.resource_type && (
                  <span className="font-mono text-label text-text-muted"> ({selected.resource_type})</span>
                )}
                {selected.resource_id ? ` · ${selected.resource_id}` : ''}
              </dd>
            </div>
            {selected.ip && (
              <div>
                <dt className="text-text-muted font-mono text-label uppercase tracking-wide">{t('audit.alamatIp')}</dt>
                <dd className="mt-0.5 font-mono text-text-primary">{selected.ip}</dd>
              </div>
            )}
            {selected.request_id && (
              <div>
                <dt className="text-text-muted font-mono text-label uppercase tracking-wide">{t('audit.idPermintaan')}</dt>
                <dd className="mt-0.5 font-mono text-text-primary break-all">{selected.request_id}</dd>
              </div>
            )}
            {selected.user_agent && (
              <div>
                <dt className="text-text-muted font-mono text-label uppercase tracking-wide">{t('audit.agenPengguna')}</dt>
                <dd className="mt-0.5 text-text-secondary break-all">{selected.user_agent}</dd>
              </div>
            )}
            {selected.metadata && Object.keys(selected.metadata).length > 0 && (
              <div>
                <dt className="text-text-muted font-mono text-label uppercase tracking-wide">{t('audit.metadata')}</dt>
                <dd className="mt-0.5">
                  <pre className="bg-bg-surface-2/60 border border-border/60 rounded-md p-3 font-mono text-label text-text-secondary overflow-x-auto whitespace-pre-wrap break-all">
                    {JSON.stringify(selected.metadata, null, 2)}
                  </pre>
                </dd>
              </div>
            )}
          </dl>
        )}
      </Drawer>
    </div>
  );
};

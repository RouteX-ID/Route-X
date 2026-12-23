import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import { DollarSign } from 'lucide-react';
import type { Price, Provider, ProviderModel, ReferencePrice } from '../../types';
import { api } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../utils/error';
import { formatUSD } from '../../utils/money';
import { useDaftarkanPemeriksaKotor } from '../../lib/useDaftarkanPemeriksaKotor';
import { useEntitasTerhapus } from '../../lib/entitasTerhapus';
import { useGenerasiLapisan } from '../../lib/useGenerasiLapisan';
import { identitasSesiKini, useIdentitasSesi } from '../../lib/identitasSesi';
import {
  kunciPendingOperasi,
  pendingOperasiBerjalan,
  usePendingOperasiModul,
} from '../../lib/pendingOperasiModul';
import { Drawer } from '../common/Drawer';
import { Button } from '../common/Button';
import { GalatField } from '../common/GalatField';
import { QueryError } from '../common/QueryError';
import { localeAktif } from '../../lib/bahasa/inti';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';

// hargaEfektifSekarang memilih baris harga yang sedang menagih dari riwayat
// yang dikembalikan GET .../pricing/history, memakai predikat yang sama
// dengan PricingRepo.Current di backend (internal/database/repo/upstream/
// pricing.go): effective_from <= sekarang DAN (effective_to kosong ATAU
// effective_to > sekarang); bila beberapa baris memenuhi, yang
// effective_from-nya paling baru yang menang. Baris yang hanya "terbuka"
// (effective_to kosong) tetapi effective_from-nya masih di masa depan BUKAN
// harga efektif — backend pun tidak menagihnya.
export function hargaEfektifSekarang(items: Price[], sekarang: Date = new Date()): Price | undefined {
  const t = sekarang.getTime();
  let terpilih: Price | undefined;
  for (const p of items) {
    const dari = new Date(p.effective_from).getTime();
    if (Number.isNaN(dari) || dari > t) continue;
    if (p.effective_to) {
      const sampai = new Date(p.effective_to).getTime();
      if (!Number.isNaN(sampai) && sampai <= t) continue;
    }
    if (!terpilih || dari > new Date(terpilih.effective_from).getTime()) terpilih = p;
  }
  return terpilih;
}

function formatTanggal(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(localeAktif());
}

// FE-19 (PR-F6): placeholder menganjurkan koma desimal id-ID
// ("mis. 0,25") tetapi ParseUSD backend hanya menerima titik — koma
// mentah ditolak 400. Normalisasi SATU koma desimal → titik sebelum
// kirim; nilai dengan titik+koma ("1.000,25") atau koma ganda dibiarkan
// apa adanya agar backend menolaknya secara jujur.
export function normalisasiDesimal(nilai: string): string {
  const t = nilai.trim();
  return /^\d+,\d+$/.test(t) ? t.replace(',', '.') : t;
}

function BarisHarga({ label, nilai }: { label: string; nilai?: string | null }) {
  const { t } = useBahasa();
  return (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <span className="text-xs text-text-secondary">{label}</span>
      <span className="font-mono text-xs text-text-primary">
        {/* formatUSD 6 digit pecahan: kolom harga numeric(14,6), jadi tidak
            ada presisi tersimpan yang terpotong oleh tampilan. */}
        {nilai === undefined || nilai === null || nilai === '' ? t('penyedia.ikutiInput') : t('penyedia.hargaPerToken', { harga: formatUSD(nilai, 6) })}
      </span>
    </div>
  );
}

export interface PricingDrawerProps {
  mapping: ProviderModel | null;
  provider: Provider | null;
  onClose: () => void;
  // Refaktor UI/UX Des 2026: drawer ini punya DUA pintu masuk —
  // tab Model di laci Penyedia (konteks satu penyedia) dan katalog
  // Model & Harga (semua penyedia). Sapuan ronde 3 temuan 5:
  // tidak ada callback penyegaran halaman — drawer ini
  // menyegarkan kunci ['hargaPemetaan', id] sendiri
  // (cancel + invalidate terarah) dan sel harga katalog
  // membaca kunci yang sama; callback halaman atas kunci
  // itu adalah jalur kedua yang saling membatalkan.
}

// PricingDrawer menampilkan, untuk SATU pemetaan provider–model:
//   1. harga EFEKTIF yang sedang menagih (diturunkan dari riwayat harga),
//   2. harga ACUAN katalog bawaan untuk pemetaan itu (endpoint reference),
//   3. formulir pasang harga manual (endpoint tulis POST pricing), dan
//   4. riwayat harga.
// Ketiganya sengaja TIDAK dicampur: harga acuan hanyalah tawaran awal dari
// katalog dan tidak pernah menagih; yang menagih adalah harga efektif.
// Endpoint reference di sini bersifat per-pemetaan; katalog acuan global
// (B-090) kini tampil di halaman Model & Harga (DrawerKatalogAcuan),
// bukan di drawer satu pemetaan ini.
export const PricingDrawer: React.FC<PricingDrawerProps> = ({ mapping, provider, onClose }) => {
  const { t } = useBahasa();
  // Opsional: uji unit tanpa QueryClientProvider tetap sah.
  const queryClient = useContext(QueryClientContext);
  const { toast } = useToast();
  const [riwayat, setRiwayat] = useState<Price[]>([]);
  const [acuan, setAcuan] = useState<ReferencePrice | null>(null);
  const [memuat, setMemuat] = useState(false);
  // Ronde 8 temuan 4: status penyegaran data server
  // terpisah dari status formulir — muat ulang sesudah
  // simpan (atau buka ulang pemetaan sama) mempertahankan
  // formulir + fokus + draf penerus, tetapi panel tidak
  // menyatakan harga lama/tanpa-biaya sebagai harga
  // efektif kini selagi GET konfirmasi tertahan.
  const [memuatRiwayat, setMemuatRiwayat] = useState(false);
  // Galat disimpan sebagai kunci kamus (fallback klien) atau teks
  // mentah server — dirakit saat render agar ikut saklar bahasa.
  const [galat, setGalat] = useState<{ kunci: KunciBahasa } | { teks: string } | null>(null);
  const [input, setInput] = useState('');
  const [output, setOutput] = useState('');
  const [cached, setCached] = useState('');
  const [menyimpan, setMenyimpan] = useState(false);
  const [galatForm, setGalatForm] = useState<{ kunci: KunciBahasa } | { teks: string } | null>(null);
  // B-812: penanda bahwa galatForm saat ini berasal dari validasi klien
  // (field input/output memang salah) — hanya keadaan ini yang memberi
  // aria-invalid pada kedua field; galat API tetap terhubung lewat
  // aria-describedby tanpa menandai field sebagai tidak valid.
  const [galatValidasiHarga, setGalatValidasiHarga] = useState(false);

  const mappingId = mapping?.id;

  // B-486 (sapuan penjaga urutan): token urutan muat — berpindah
  // pemetaan dengan cepat dulu membuat respons pemetaan lama yang
  // tiba terakhir menimpa riwayat/acuan pemetaan yang sedang
  // dibuka, dan tombol "pakai acuan" lalu mengisi formulir harga
  // MILIK pemetaan lain ke pemetaan ini.
  const muatReqRef = useRef(0);
  const muatRef = useRef<() => Promise<void>>(async () => {});
  const mappingIdRef = useRef<string | undefined>(undefined);
  mappingIdRef.current = mappingId;
  // Sapuan review Blacksmith PR h-black01#1 ronde 5
  // temuan 4: generasi sesi lapisan — penyelesaian simpan
  // lama tidak menutup lapisan berikutnya dan finally-nya
  // tidak mematikan indikator sesi baru; toast +
  // rekonsiliasi mutasi terkirim tetap berjalan.
  const generasiLapisan = useGenerasiLapisan(mapping != null, mappingId, () =>
    setMenyimpan(false),
  );
  // Ronde 6 temuan 2+6: dedup simpan harga pemetaan
  // yang sama + penjaga DELETE penyedia/pemetaan di
  // pemilik mutasi (pintu katalog maupun tab Model).
  // Hook sebelum early return mapping null di bawah.
  const pendingOperasi = usePendingOperasiModul();
  const sesiKini = useIdentitasSesi();
  const kunciHapusHarga = mapping
    ? [
        kunciPendingOperasi('hapusPenyedia', sesiKini, mapping.provider_id),
        kunciPendingOperasi(
          'hapusPemetaan',
          sesiKini,
          mapping.provider_id,
          mapping.id,
        ),
      ]
    : [];
  const targetHargaSedangDihapus = kunciHapusHarga.some((k) =>
    pendingOperasi.kunci.has(k),
  );
  const kunciSimpanHarga = mapping
    ? kunciPendingOperasi(
        'simpanHarga',
        sesiKini,
        mapping.provider_id,
        mapping.id,
      )
    : null;
  const simpanHargaBerjalan =
    kunciSimpanHarga !== null &&
    pendingOperasi.kunci.has(kunciSimpanHarga);
  // Ronde 7 temuan 8: drawer yang dibuka ulang (instance
  // sama maupun pintu lain hasil remount) selagi POST
  // harga pemetaan ini tertahan memuat riwayat lama;
  // penyelesaian POST itu dulu melewati muat() karena
  // generasi berganti, jadi Harga efektif tetap lama
  // walau katalog tersegar. Transisi kunci simpanHarga
  // pemetaan yang sedang terbuka dari berjalan ke
  // selesai memuat ulang riwayat drawer aktif ini —
  // draf baru tidak disentuh muat(). Simpan milik
  // instance+sesi ini sendiri dikecualikan (jalur
  // simpan-nya sudah memuat ulang); penanda itu
  // dibersihkan tiap pemetaan berganti/tertutup agar
  // pembukaan ulang tidak ikut terkecuali.
  const simpanSendiriRef = useRef(false);
  const simpanHargaSebelumnyaRef = useRef(false);
  useEffect(() => {
    simpanSendiriRef.current = false;
    simpanHargaSebelumnyaRef.current = false;
  }, [mappingId]);
  useEffect(() => {
    const sebelumnya = simpanHargaSebelumnyaRef.current;
    simpanHargaSebelumnyaRef.current = simpanHargaBerjalan;
    if (sebelumnya && !simpanHargaBerjalan && mappingId) {
      if (simpanSendiriRef.current) {
        simpanSendiriRef.current = false;
        return;
      }
      void muatRef.current();
    }
  }, [simpanHargaBerjalan, mappingId]);

  // Sapuan ronde 3 temuan 4: DELETE pemetaan yang
  // terkonfirmasi sukses (dari instance halaman lama
  // sesudah remount pun) menutup drawer harga pemetaan
  // itu — snapshot-nya tidak lagi bisa dipasangi harga.
  useEntitasTerhapus('pemetaanModel', (id) => {
    if (mappingIdRef.current === id) {
      generasiLapisan.batalkan();
      onClose();
    }
  });
  // Review Blacksmith PR h-black01#1 ronde 4 temuan 2:
  // DELETE penyedia induk meng-cascade pemetaan ini —
  // drawer harga pemetaan penyedia terhapus ikut
  // tertutup di pintu katalog maupun tab Model; drawer
  // pemetaan penyedia lain tidak ikut tertutup.
  useEntitasTerhapus('penyedia', (id) => {
    if (mapping?.provider_id === id) {
      generasiLapisan.batalkan();
      onClose();
    }
  });

  // Ronde 7: muat ULANG (konfirmasi simpan/drawer
  // dibuka ulang) tidak mengosongkan tampilan —
  // form+draf tetap tampil, fokus tidak hilang;
  // indikator memuat hanya muat pertama pemetaan ini.
  const pernahMuatRef = useRef<string | undefined>(undefined);
  const muat = useCallback(async () => {
    if (!mappingId) return;
    // Sapuan ronde 11 temuan 6: riwayat/acuan yang
    // dimuat sesi lama tidak mendarat di drawer sesi
    // pengganti untuk pemetaan yang sama.
    const sesiAsalMuat = identitasSesiKini();
    const reqId = ++muatReqRef.current;
    setMemuatRiwayat(true);
    if (pernahMuatRef.current !== mappingId) setMemuat(true);
    setGalat(null);
    try {
      const [hist, ref] = await Promise.all([
        api.models.pricingHistory(mappingId),
        api.models.pricingReference(mappingId),
      ]);
      if (muatReqRef.current !== reqId || mappingIdRef.current !== mappingId) return;
      if (identitasSesiKini() !== sesiAsalMuat) return;
      pernahMuatRef.current = mappingId;
      setRiwayat(hist.items ?? []);
      setAcuan(ref);
    } catch (err) {
      if (muatReqRef.current !== reqId) return;
      if (identitasSesiKini() !== sesiAsalMuat) return;
      const pesanGalat = getErrorMessage(err, '');
      setGalat(pesanGalat ? { teks: pesanGalat } : { kunci: 'penyedia.gagalMuatHarga' });
    } finally {
      if (muatReqRef.current === reqId) {
        setMemuat(false);
        setMemuatRiwayat(false);
      }
    }
  }, [mappingId]);

  muatRef.current = muat;
  useEffect(() => {
    if (mappingId) void muat();
  }, [mappingId, muat]);

  // Ronde 11 temuan 6: identitas berganti selagi drawer
  // terbuka — generasi lama dibatalkan, draf/hasil/
  // indikator sesi lama dibersihkan, penanda transisi
  // kunci simpan direset (hilangnya kunci A bukan
  // selesainya simpan di B), lalu riwayat dimuat ulang
  // sebagai sesi baru. Refresh sesi sama tidak memicu.
  const sesiSebelumnyaRef = useRef(sesiKini);
  useEffect(() => {
    if (sesiSebelumnyaRef.current === sesiKini) return;
    sesiSebelumnyaRef.current = sesiKini;
    generasiLapisan.batalkan();
    muatReqRef.current += 1;
    pernahMuatRef.current = undefined;
    simpanSendiriRef.current = false;
    simpanHargaSebelumnyaRef.current = false;
    setRiwayat([]);
    setAcuan(null);
    setGalat(null);
    setInput('');
    setOutput('');
    setCached('');
    setGalatForm(null);
    setGalatValidasiHarga(false);
    setMenyimpan(false);
    setMemuat(false);
    setMemuatRiwayat(false);
    if (mappingId) void muatRef.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sesiKini]);

  // B-1238 (Putaran Bersih UI/UX #27): field harga TIDAK boleh
  // bertahan lintas pemetaan — isian harga adalah pekerjaan untuk
  // SATU pemetaan; berpindah pemetaan wajib mengosongkannya (dan
  // galat form terkait), kalau tidak operator dapat memasang harga
  // yang diketik untuk pemetaan A ke pemetaan B tanpa sadar. Efek
  // terpisah yang HANYA bergantung pada mappingId dan tidak
  // menyentuh logika muat / token urutan muatReqRef (B-486).
  useEffect(() => {
    setInput('');
    setOutput('');
    setCached('');
    setGalatForm(null);
    setGalatValidasiHarga(false);
  }, [mappingId]);

  // B-1234 (Putaran Bersih UI/UX #27): daftarkan kekotoran formulir
  // harga ke penjaga navigasi global selama drawer terbuka. Field
  // harga hanya terisi lewat ketikan operator atau tombol
  // pakai-acuan — keduanya pekerjaan yang belum tersimpan.
  useDaftarkanPemeriksaKotor(
    mapping != null,
    input !== '' || output !== '' || cached !== '',
  );

  if (!mapping) return null;

  const efektif = hargaEfektifSekarang(riwayat);

  const pakaiAcuan = () => {
    if (!acuan?.available || memuatRiwayat) return;
    setInput(acuan.input_per_1m_usd ?? '');
    setOutput(acuan.output_per_1m_usd ?? '');
    setCached(acuan.cached_input_per_1m_usd ?? '');
    setGalatForm(null);
    setGalatValidasiHarga(false);
  };

  const simpan = async (e: React.FormEvent) => {
    e.preventDefault();
    // B-1044 (Putaran #19): penjaga lapis 1 — submit kedua saat
    // setPrice pertama masih berjalan tidak boleh memasang harga lagi.
    if (menyimpan || simpanHargaBerjalan) return;
    if (kunciHapusHarga.some((k) => pendingOperasiBerjalan(k))) return;
    if (!input.trim() || !output.trim()) {
      setGalatForm({ kunci: 'penyedia.hargaWajib' });
      setGalatValidasiHarga(true);
      return;
    }
    // Ronde 11 temuan 6: sesi asal ditangkap sekali
    // sebelum kunci diambil; penyelesaian (toast,
    // invalidasi, muat ulang, galat) hanya untuk sesi
    // itu — kunci asal tetap dilepas finally POST.
    const sesiAsalSimpan = identitasSesiKini();
    const sesiSama = () => identitasSesiKini() === sesiAsalSimpan;
    const kunciSimpan = kunciPendingOperasi(
      'simpanHarga',
      sesiAsalSimpan,
      mapping.provider_id,
      mapping.id,
    );
    if (!pendingOperasi.mulai(kunciSimpan)) return;
    simpanSendiriRef.current = true;
    setMenyimpan(true);
    const generasi = generasiLapisan.tangkap();
    setGalatForm(null);
    setGalatValidasiHarga(false);
    try {
      // Ronde 7 temuan 1: kunci dedup dilepas tepat
      // satu kali di finally POST-nya sendiri —
      // penyelesaian lama tidak melepas kunci simpan
      // harga penerus selagi muat konfirmasi tertahan.
      try {
        await api.models.setPrice(mapping.id, {
          // FE-19: normalisasi koma desimal → titik (lihat
          // normalisasiDesimal) sebelum kirim ke ParseUSD.
          input_per_1m_usd: normalisasiDesimal(input),
          output_per_1m_usd: normalisasiDesimal(output),
          // Kosong SENGAJA tidak dikirim sebagai "0": backend menafsirkan
          // cached yang absen/kosong sebagai "ikuti harga input".
          ...(cached.trim() ? { cached_input_per_1m_usd: normalisasiDesimal(cached) } : {}),
        });
      } finally {
        pendingOperasi.selesai(kunciSimpan);
      }
      if (!sesiSama()) return;
      toast.success(t('penyedia.hargaDiperbaruiPesan', { nama: mapping.upstream_model_name }), t('penyedia.hargaDiperbarui'));
      const masihSama =
        generasiLapisan.masihAktif(generasi) &&
        mappingIdRef.current === mapping.id;
      if (masihSama) {
        setInput('');
        setOutput('');
        setCached('');
      }
      // Kedua pintu masuk drawer menyegarkan katalog Model
      // & Harga lewat kunci harga pemetaan ini saja.
      void queryClient
        ?.cancelQueries({ queryKey: ['hargaPemetaan', mapping.id] })
        .then(() => {
          if (sesiSama()) {
            return queryClient.invalidateQueries({ queryKey: ['hargaPemetaan', mapping.id] });
          }
          return undefined;
        });
      // Ronde 7 temuan 8: rekonsiliasi data server
      // terpisah dari kepemilikan draf — drawer yang
      // dibuka ulang untuk pemetaan yang sama tetap
      // memuat riwayat terbaru walau generasinya
      // berganti; draf sesi baru hanya dibersihkan
      // cabang masihSama di atas.
      if (mappingIdRef.current === mapping.id && sesiSama()) await muat();
    } catch (err) {
      // Ronde 11 temuan 6: galat sesi lama tidak
      // menggalatkan/menyegarkan sesi pengganti.
      if (!sesiSama()) return;
      if (
        generasiLapisan.masihAktif(generasi) &&
        mappingIdRef.current === mapping.id
      ) {
        const pesanGalat = getErrorMessage(err, '');
        setGalatForm(pesanGalat ? { teks: pesanGalat } : { kunci: 'penyedia.gagalPasangHarga' });
      }
      // Sapuan review 6447791558: pasang harga yang gagal bisa
      // terapan di server — katalog + riwayat harga dimuat
      // ulang membaca harga sebenarnya. Sapuan temuan 4
      // Blacksmith PR h-black01#1 ronde 1: batalkan dulu
      // bacaan harga terbang seperti jalur sukses di atas —
      // invalidasi saja memakai ulang promise pra-simpan itu
      // dan harga lama tampil sebagai harga kini.
      void queryClient
        ?.cancelQueries({ queryKey: ['hargaPemetaan', mapping.id] })
        .then(() => {
          if (sesiSama()) {
            return queryClient.invalidateQueries({ queryKey: ['hargaPemetaan', mapping.id] });
          }
          return undefined;
        });
      if (mappingIdRef.current === mapping.id && sesiSama()) await muat();
    } finally {
      if (generasiLapisan.masihAktif(generasi)) setMenyimpan(false);
    }
  };

  const inputKelas =
    'w-full px-2.5 py-1.5 min-h-[44px] sm:min-h-[38px] text-xs bg-bg-surface-2 border border-border rounded-lg text-text-primary font-mono placeholder:text-text-muted outline-none focus:border-accent';

  return (
    <Drawer
      isOpen={!!mapping}
      onClose={onClose}
      title={
        /* O-01 (Polesan #9): atribut title memuat nama model penuh
           agar tetap terbaca saat judul ter-elipsis oleh truncate
           pada lebar kecil. */
        <span className="inline-flex items-center gap-2" title={t('penyedia.hargaJudul', { nama: mapping.upstream_model_name })}>
          <DollarSign className="w-4 h-4 text-accent-text" aria-hidden="true" />
          {t('penyedia.hargaJudul', { nama: mapping.upstream_model_name })}
        </span>
      }
      subtitle={
        provider
          ? t('penyedia.subjudulPemetaan', { nama: provider.display_name || provider.name })
          : t('penyedia.subjudulHarga')
      }
    >
      {memuat ? (
        <p className="text-xs text-text-secondary py-4">{t('penyedia.memuatHarga')}</p>
      ) : galat ? (
        <QueryError message={'kunci' in galat ? t(galat.kunci) : galat.teks} onRetry={() => void muat()} />
      ) : (
        <div className="space-y-6">
          {/* Harga efektif — satu-satunya yang menagih request. */}
          <section aria-label={t('penyedia.hargaEfektifAria')}>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">{t('penyedia.hargaEfektifJudul')}</h3>
            {memuatRiwayat ? (
              <p role="status" className="text-xs text-text-secondary mt-1.5">
                {t('penyedia.memuatHarga')}
              </p>
            ) : efektif ? (
              <div className="mt-1.5">
                <BarisHarga label={t('penyedia.labelInput')} nilai={efektif.input_per_1m_usd} />
                <BarisHarga label={t('penyedia.labelOutput')} nilai={efektif.output_per_1m_usd} />
                <BarisHarga label={t('penyedia.labelInputCache')} nilai={efektif.cached_input_per_1m_usd} />
                <BarisHarga label={t('penyedia.labelReasoning')} nilai={efektif.reasoning_per_1m_usd} />
                <p className="text-label text-text-muted mt-1.5">
                  {t('penyedia.berlakuSejak', { tanggal: formatTanggal(efektif.effective_from), sumber: efektif.source || t('penyedia.sumberManual') })}
                </p>
              </div>
            ) : (
              <p className="text-xs text-text-secondary mt-1.5">
                {t('penyedia.belumAdaHargaAwal')}{' '}
                <span className="text-amber-300">{t('penyedia.tanpaBiaya')}</span> {t('penyedia.belumAdaHargaAkhir')}
              </p>
            )}
          </section>

          {/* Harga acuan katalog — tawaran awal, BUKAN harga efektif. */}
          <section aria-label={t('penyedia.hargaAcuan')}>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">{t('penyedia.hargaAcuan')}</h3>
            {memuatRiwayat ? (
              <p role="status" className="text-xs text-text-secondary mt-1.5">
                {t('penyedia.memuatHarga')}
              </p>
            ) : acuan?.available ? (
              <div className="mt-1.5">
                <BarisHarga label={t('penyedia.labelInput')} nilai={acuan.input_per_1m_usd} />
                <BarisHarga label={t('penyedia.labelOutput')} nilai={acuan.output_per_1m_usd} />
                <BarisHarga label={t('penyedia.labelInputCache')} nilai={acuan.cached_input_per_1m_usd} />
                <p className="text-label text-text-muted mt-1.5">
                  {t('penyedia.sumberAcuan', { sumber: acuan.source || '—', tanggal: acuan.fetched_on || '—' })}
                </p>
                <div className="mt-2">
                  <Button variant="secondary" size="sm" onClick={pakaiAcuan} disabled={menyimpan || memuatRiwayat}>
                    {t('penyedia.pakaiHargaAcuan')}
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-xs text-text-secondary mt-1.5">
                {t('penyedia.acuanTidakAdaAwal')}{' '}
                {acuan ? `${acuan.upstream_model}` : t('penyedia.pemetaanIni')}{t('penyedia.acuanTidakAdaAkhir')}
              </p>
            )}
          </section>

          {/* Pasang harga manual — endpoint tulis POST pricing (models:write). */}
          <section aria-label={t('penyedia.pasangHargaBaru')}>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">{t('penyedia.pasangHargaBaru')}</h3>
            {/* B-905: harga input/output sungguh wajib — penanda
                pola dominan formulir (P1): asterisk pada label +
                required natif pada kolom, di dalam form noValidate
                agar validasi tetap milik handler aplikasi (pesan
                GalatField B-812), bukan gelembung native. */}
            <form noValidate onSubmit={simpan} className="mt-2">
              {/* Ronde 7 temuan 7 (sapuan): draf harga beku
                  selama simpan sesi drawer ini. */}
              <fieldset disabled={menyimpan} className="min-w-0 border-0 p-0 m-0 space-y-2.5">
              <div>
                <label htmlFor="harga-input" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1">
                  {t('penyedia.labelHargaInput')}
                </label>
                <input
                  id="harga-input"
                  type="text"
                  inputMode="decimal"
                  required
                  value={input}
                  onChange={(e) => { setInput(e.target.value); if (galatValidasiHarga) { setGalatForm(null); setGalatValidasiHarga(false); } }}
                  aria-invalid={galatValidasiHarga ? true : undefined}
                  aria-describedby={galatForm ? 'harga-form-galat' : undefined}
                  placeholder={t('penyedia.contohHargaInput')}
                  className={inputKelas}
                />
              </div>
              <div>
                <label htmlFor="harga-output" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1">
                  {t('penyedia.labelHargaOutput')}
                </label>
                <input
                  id="harga-output"
                  type="text"
                  inputMode="decimal"
                  required
                  value={output}
                  onChange={(e) => { setOutput(e.target.value); if (galatValidasiHarga) { setGalatForm(null); setGalatValidasiHarga(false); } }}
                  aria-invalid={galatValidasiHarga ? true : undefined}
                  aria-describedby={galatForm ? 'harga-form-galat' : undefined}
                  placeholder={t('penyedia.contohHargaOutput')}
                  className={inputKelas}
                />
              </div>
              <div>
                <label htmlFor="harga-cached" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1">
                  {t('penyedia.labelHargaCache')}
                </label>
                <input
                  id="harga-cached"
                  type="text"
                  inputMode="decimal"
                  value={cached}
                  onChange={(e) => setCached(e.target.value)}
                  placeholder={t('penyedia.contohHargaCache')}
                  className={inputKelas}
                />
              </div>
              {/* B-812: pesan galat formulir harga dirender GalatField
                  ber-id 'harga-form-galat'; field input/output merujuknya
                  lewat aria-describedby selama pesan tampil, dan membawa
                  aria-invalid khusus pada galat validasi klien (bukan
                  pada galat API — field-nya tidak salah). */}
              {galatForm && (
                <GalatField id="harga-form-galat" className="text-xs text-rose-300">
                  {'kunci' in galatForm ? t(galatForm.kunci) : galatForm.teks}
                </GalatField>
              )}
              <Button type="submit" variant="primary" size="sm" isLoading={menyimpan || simpanHargaBerjalan} disabled={targetHargaSedangDihapus}>
                {t('penyedia.pasangHarga')}
              </Button>
              <p className="text-label text-text-muted">
                {t('penyedia.hargaBaruCatatan')}
              </p>
              </fieldset>
            </form>
          </section>

          {/* Riwayat harga dari endpoint history. */}
          <section aria-label={t('penyedia.riwayatHarga')}>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">{t('penyedia.riwayatHarga')}</h3>
            {memuatRiwayat ? (
              <p role="status" className="text-xs text-text-secondary mt-1.5">
                {t('penyedia.memuatHarga')}
              </p>
            ) : riwayat.length > 0 ? (
              <ul className="mt-1.5 divide-y divide-border">
                {riwayat.map((p) => (
                  <li key={p.id} className="py-2">
                    <p className="font-mono text-xs text-text-primary">
                      {t('penyedia.riwayatHargaBaris', { input: formatUSD(p.input_per_1m_usd, 6), output: formatUSD(p.output_per_1m_usd, 6) })}
                      {p.cached_input_per_1m_usd ? t('penyedia.riwayatHargaCache', { harga: formatUSD(p.cached_input_per_1m_usd, 6) }) : ''}
                    </p>
                    <p className="text-label text-text-muted mt-0.5">
                      {t('penyedia.riwayatSumber', {
                        dari: formatTanggal(p.effective_from),
                        sampai: p.effective_to ? formatTanggal(p.effective_to) : t('penyedia.masihTerbuka'),
                        sumber: p.source || t('penyedia.sumberManual'),
                      })}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-text-secondary mt-1.5">{t('penyedia.belumAdaRiwayat')}</p>
            )}
          </section>
        </div>
      )}
    </Drawer>
  );
};

import React from 'react';
import { ChevronRight } from 'lucide-react';
import { StatusDot } from '../common/StatusDot';
import { kelasSelIsiPadat, kelasAngka, kelasBarisPadat } from '../common/DataTableShell';
import { formatUSD } from '../../utils/money';
import { labelStatusBiaya, labelModel } from '../../lib/labelStatus';
import { formatWaktu, formatTanggalWaktu, formatDurasiMs } from '../../lib/formatWaktu';
import { formatAngka } from '../../lib/formatToken';
import type { RequestLog } from '../../types';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import {
  getRequestDotVariant,
  getHttpStatusTextClass,
  ringkasIdPermintaan,
} from './utils';

export interface RequestTableRowProps {
  request: RequestLog;
  onInspect: (req: RequestLog) => void;
}

// Refaktor UI/UX Des 2026 — baris PADAT satu baris teks. Audit
// mengukur baris lama 63–64px: tiap sel menumpuk dua baris (status +
// chip "Unary HTTP", model + penyedia, token + biaya, durasi + pil
// latensi + TTFT, jam + IP) di atas py-3. Kini setiap nilai mendapat
// kolomnya sendiri dalam satu baris (±29px), kolom angka rata kanan
// dengan digit tabular, teks sekunder redup. Pil latensi berwarna
// dibuang (lihat utils.ts); warna hanya pada titik/kode status.
// Kolom yang kurang penting untuk pemindaian (TTFT, Klien, ID)
// disembunyikan di bawah lg — nilainya PENUH tetap di drawer detail.
export const RequestTableRow: React.FC<RequestTableRowProps> = ({
  request,
  onInspect,
}) => {
  const { t } = useBahasa();
  // S-01: baris BUKAN hari ini wajib membawa tanggal — tanpa itu
  // permintaan lama tak bisa dibedakan dari permintaan hari ini
  // (kolom ini hanya menampilkan jam). Penanda dihitung dari
  // tanggal lokal yang sama dengan yang dirender formatter.
  const tanggalPermintaan = new Date(request.created_at);
  const sekarang = new Date();
  const hariIni =
    tanggalPermintaan.getFullYear() === sekarang.getFullYear() &&
    tanggalPermintaan.getMonth() === sekarang.getMonth() &&
    tanggalPermintaan.getDate() === sekarang.getDate();
  const namaModel = labelModel(request.requested_model || request.model_id);
  const namaPenyedia = request.provider_name || request.provider_id || '-';

  return (
    // Butir 13: baris tetap baris (tanpa role/tabIndex/aria-label
    // pada tr — pola pembersihan TabelKatalogModel tahap 1); aksi
    // detail tombol asli di sel aksi, klik baris peningkatan pointer.
    <tr
      onClick={() => onInspect(request)}
      className={`${kelasBarisPadat} group`}
      data-testid={`request-row-${request.request_id}`}
    >
      {/* Status — P-03: kode status tampil SATU kali. Titik membawa
          status (termasuk stream 200 ber-error_type); angka netral
          untuk 2xx, amber/rose hanya untuk 4xx/5xx. */}
      <td className={`${kelasSelIsiPadat} whitespace-nowrap`}>
        <span className="inline-flex items-center gap-2" title={request.error_type || undefined}>
          <StatusDot status={getRequestDotVariant(request)} label="" />
          <span className={`font-mono tabular-nums font-medium ${getHttpStatusTextClass(request.status_code)}`}>
            {request.status_code}
          </span>
        </span>
      </td>

      {/* Waktu — P-01/S-01: formatter terpusat id-ID 24 jam; baris
          bukan-hari-ini memakai formatTanggalWaktu ("14 Nov 2026,
          08.15"), sama persis dengan Log Audit. */}
      <td className={`${kelasSelIsiPadat} whitespace-nowrap tabular-nums text-text-muted`}>
        {hariIni ? formatWaktu(request.created_at) : formatTanggalWaktu(request.created_at)}
      </td>

      {/* Model — nilai utama baris; penanda SSE redup sebaris hanya
          untuk stream (dulu chip "Unary HTTP"/"Stream (SSE)" berbingkai
          di SETIAP baris). */}
      <td className={`${kelasSelIsiPadat} whitespace-nowrap`}>
        <span className="font-medium text-text-primary">{namaModel}</span>
        {request.is_stream && (
          <span className="ml-1.5 font-mono text-label text-text-muted">SSE</span>
        )}
      </td>

      {/* Penyedia — B-1063: title nilai penuh; lebar kolom cukup
          untuk nama penyedia lazim sehingga pemotongan hanya terjadi
          pada nama yang benar-benar panjang. */}
      <td className={`${kelasSelIsiPadat} max-w-[200px]`}>
        <span className="block truncate text-text-secondary" title={namaPenyedia}>
          {namaPenyedia}
        </span>
      </td>

      {/* Token — W2-01: taksiran lantai WAJIB berlabel teks redup yang
          selalu terlihat (bukan hanya tooltip). */}
      <td className={`${kelasSelIsiPadat} ${kelasAngka} text-text-primary`}>
        {request.total_tokens != null ? formatAngka(request.total_tokens) : '-'}
        {request.usage_source === 'lantai' && (
          <span
            className="ml-1.5 font-mono text-label text-text-muted"
            title={t('permintaan.tokenLantaiJudul')}
          >
            {t('permintaan.lantai')}
          </span>
        )}
      </td>

      {/* Biaya — B-190: belum berharga ≠ gratis. */}
      <td className={`${kelasSelIsiPadat} ${kelasAngka} text-text-primary`}>
        {request.unpriced ? (
          <span className="text-amber-400" title={t('permintaan.belumAdaHargaJudul')}>
            {labelStatusBiaya('UNPRICED')}
          </span>
        ) : (
          formatUSD(request.cost_usd, 6)
        )}
      </td>

      {/* Latensi — teks polos redup, satuan berspasi ("812 ms"). */}
      <td className={`${kelasSelIsiPadat} ${kelasAngka} text-text-secondary`}>
        {formatDurasiMs(request.duration_ms)}
      </td>

      {/* TTFT — hanya ada untuk stream; "—" redup bila tidak ada. */}
      <td className={`${kelasSelIsiPadat} ${kelasAngka} text-text-muted hidden lg:table-cell`}>
        {request.ttft_ms != null ? formatDurasiMs(request.ttft_ms) : '—'}
      </td>

      {/* Klien — B-963: title nilai penuh. */}
      <td className={`${kelasSelIsiPadat} whitespace-nowrap font-mono text-text-muted hidden xl:table-cell`}>
        <span title={request.client_ip || undefined}>{request.client_ip || '-'}</span>
      </td>

      {/* ID permintaan — diringkas di tengah (ringkasIdPermintaan);
          B-963: nilai penuh pada title. */}
      <td className={`${kelasSelIsiPadat} whitespace-nowrap font-mono text-text-muted hidden lg:table-cell`}>
        <span title={request.request_id}>{ringkasIdPermintaan(request.request_id)}</span>
      </td>

      {/* Affordance detail — B-1673: selalu terlihat; kini teks redup
          yang menyala saat hover baris, bukan tautan aksen di setiap
          baris (aksen dicadangkan untuk aksi utama halaman).
          Tinjauan CodeRabbit PR #281: sel aksi saja yang padding
          vertikalnya dipangkas di pointer halus (py-1.5 6px+6px +
          tombol min 28px = baris ≥40px, melewati sasaran padat 34px;
          py-0.5 → 32px). Pointer kasar/ponsel tetap py-1.5 + tombol
          44px. */}
      <td className={`${kelasSelIsiPadat} sm:pointer-fine:py-0.5 text-right whitespace-nowrap`}>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onInspect(request);
          }}
          aria-label={t('permintaan.lihatDetailAria', { id: request.request_id, status: request.status_code })}
          className="inline-flex items-center gap-0.5 min-h-[44px] sm:pointer-fine:min-h-[28px] px-1 text-text-muted group-hover:text-text-primary transition-colors cursor-pointer rounded focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
        >
          {t('permintaan.detail')}
          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </td>
    </tr>
  );
};

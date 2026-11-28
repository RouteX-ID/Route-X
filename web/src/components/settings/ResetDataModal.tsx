import React, { useEffect, useState } from 'react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { AlertCircle, ShieldCheck, Trash2 } from 'lucide-react';
import type { ResetDataModalProps } from './types';

// Modal konfirmasi fitur Reset Data (B-1676). Pengaman utamanya adalah
// ketik-ulang harfiah "RESET": tombol eksekusi nonaktif sampai teks
// masukan persis sama, jadi klik yang tidak disengaja tidak bisa
// menghapus apa pun. Server tetap memvalidasi ulang konfirmasi yang
// sama — keadaan UI di sini bukan satu-satunya penjaga.
export const ResetDataModal: React.FC<ResetDataModalProps> = ({
  isOpen,
  scope,
  isResetting,
  onClose,
  onConfirmReset,
}) => {
  const [konfirmasi, setKonfirmasi] = useState('');

  // Setiap modal dibuka (atau lingkup berganti), kolom konfirmasi
  // mulai dari kosong — ketik-ulang tidak boleh diwarisi dari
  // percobaan sebelumnya.
  useEffect(() => {
    if (isOpen) setKonfirmasi('');
  }, [isOpen, scope]);

  const pabrik = scope === 'pabrik';
  const cocok = konfirmasi === 'RESET';

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!isResetting) onClose();
      }}
      title={pabrik ? 'Konfirmasi Reset Pabrik' : 'Konfirmasi Reset Data Operasional'}
      footer={
        <div className="flex items-center justify-end gap-3 w-full">
          <Button
            variant="secondary"
            size="sm"
            disabled={isResetting}
            onClick={onClose}
          >
            Batal
          </Button>
          <Button
            variant="danger"
            size="sm"
            disabled={!cocok}
            isLoading={isResetting}
            onClick={onConfirmReset}
            icon={<Trash2 className="w-4 h-4" />}
          >
            {isResetting
              ? 'Mereset Data…'
              : pabrik
                ? 'Ya, Reset Pabrik Sekarang'
                : 'Ya, Reset Data Operasional'}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        <div className="p-3 sm:p-5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <span className="font-bold block text-text-primary text-sm">Tindakan Ini Tidak Bisa Dibatalkan Dari Aplikasi</span>
            {/* Salinan ringkas di layar kompak (temuan tinjauan PR #23
                putaran 10): salinan panjang membuat kolom RESET jatuh
                di bawah lipatan pada ponsel 390×844 — versi ringkas
                menjaga label + kolom tampil di atas lipatan. */}
            <p className="hidden text-xs text-red-300/90 leading-relaxed sm:block">
              {pabrik
                ? 'Seluruh entitas Route-X akan dihapus: penyedia, model, kredensial, kunci API, anggaran, batas laju, aturan perutean, filter konten, integrasi, webhook, pool egress, larangan, pengguna non-admin, semua sesi selain sesi Anda saat ini, dan log audit — beserta seluruh riwayat lalu lintas dan agregat pemakaian. Yang bertahan hanya akun admin, pengaturan sistem, dan sesi Anda saat ini.'
                : 'Seluruh riwayat lalu lintas akan dihapus: log permintaan beserta peristiwa dan muatan datanya, agregat pemakaian per jam dan per hari, riwayat pemeriksaan kesehatan, dan riwayat pengiriman webhook. Konfigurasi, penyedia, kunci API, pengguna, dan log audit tidak disentuh. Akumulasi pemakaian pada anggaran yang sedang berjalan, cuplikan kesehatan dan pengiriman terakhir pada penyedia, webhook, dan pool egress, jejak pemakaian terakhir pada kunci API dan kredensial, serta penghitung batas waktu filter konten ikut dinolkan, karena semuanya merujuk riwayat yang baru saja dihapus.'}
            </p>
            <p className="text-xs text-red-300/90 leading-relaxed sm:hidden">
              {pabrik
                ? 'Seluruh entitas Route-X akan dihapus — penyedia, kunci API, anggaran, webhook, pengguna non-admin, sesi lain, dan log audit — beserta seluruh riwayat lalu lintas. Hanya akun admin, pengaturan sistem, dan sesi Anda saat ini yang bertahan.'
                : 'Seluruh riwayat lalu lintas akan dihapus: log permintaan, agregat pemakaian, riwayat pemeriksaan kesehatan, dan pengiriman webhook. Pengaturan dan log audit tetap utuh; angka turunan dari riwayat ikut dinolkan.'}
            </p>
          </div>
        </div>

        <div className="p-3 sm:p-5 bg-bg-surface-1/40 rounded-lg border border-border flex items-start gap-3">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <p className="hidden text-text-secondary leading-relaxed sm:block">
            Sebelum menghapus, server otomatis menulis cadangan basis data (.sql.gz) ke direktori
            cadangan di server. Berkas itu tidak dapat diunduh dari halaman ini — ambil dari server
            terlebih dahulu (misalnya lewat SSH), lalu unggah lewat Pemulihan Basis Data di tab ini,
            atau pulihkan langsung di server. Cadangan adalah potret saat reset dimulai; data yang
            masuk selama penulisan cadangan ikut terhapus tetapi tidak termasuk di dalam cadangan.
            Bila penulisan cadangan gagal, reset dibatalkan dan tidak ada data yang terhapus.
          </p>
          <p className="text-text-secondary leading-relaxed sm:hidden">
            Server otomatis menulis cadangan (.sql.gz) sebelum menghapus. Ambil berkasnya dari
            server (mis. lewat SSH), lalu pulihkan lewat Pemulihan Basis Data di tab ini. Bila
            cadangan gagal, reset dibatalkan.
          </p>
        </div>

        <div>
          <label htmlFor="reset-konfirmasi" className="block text-[11px] font-medium text-text-muted mb-1">
            Ketik <span className="font-mono font-bold text-text-primary">RESET</span> untuk mengonfirmasi
          </label>
          <input
            id="reset-konfirmasi"
            type="text"
            value={konfirmasi}
            onChange={(e) => setKonfirmasi(e.target.value)}
            disabled={isResetting}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="RESET"
            className="w-full min-h-[44px] px-3 py-2 bg-bg-surface-2 border border-border rounded-nav text-base sm:text-sm text-text-primary font-mono focus:outline-none focus:border-accent disabled:opacity-50"
          />
        </div>
      </div>
    </Modal>
  );
};

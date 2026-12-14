import React, { useEffect, useId, useRef, useState } from 'react';
import { GalatField } from './GalatField';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';

interface InputBilanganProps {
  /** Nilai bilangan bulat yang dipegang induk. */
  value: number;
  /** Dipanggil HANYA dengan bilangan bulat sah di dalam rentang. */
  onChange: (nilai: number) => void;
  min?: number;
  max?: number;
  id?: string;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
  placeholder?: string;
  /** Ronde 5 PR #56: penanda tidak-sah dari tingkat formulir (di
      luar galat per-field komponen) — dipakai ComboBuilder agar
      input ikut menandai aria-invalid saat submit formulir gagal,
      seperti field lain di formulir yang sama. */
  ariaInvalidTambahan?: boolean;
  /** Ronde 5 PR #56: id blok galat tingkat formulir yang dirujuk
      tambahan lewat aria-describedby (digabung dengan galat
      per-field bila keduanya ada). */
  ariaDescribedByTambahan?: string;
  /** FE-21 (issue #49): saluran pelaporan validitas ke induk —
      dipanggil true selama teks kolom sah, false selama galat
      per-field tampil. Tanpa saluran ini induk tidak pernah tahu
      kolom sedang tak sah (onChange hanya membawa bilangan sah),
      sehingga submit formulir menyimpan nilai lama diam-diam
      selagi kolom menampilkan galat. Opsional & kompatibel mundur:
      pemakai yang tidak memasangnya tidak berubah perilaku. Saat
      komponen dilepas, dilaporkan sah — teks tak sah ikut hilang
      dan yang tersimpan adalah nilai induk terakhir yang sah. */
  onValidityChange?: (sah: boolean) => void;
}

/**
 * Input bilangan bulat yang jujur (audit3 V-FF-02/V-FF-18 dan keluarga
 * parseInt(...) || bawaan).
 *
 * Pola lama `parseInt(teks) || 100` menelan ketikan operator secara diam-
 * diam: kolom tak pernah bisa dikosongkan (teks kosong langsung diganti
 * nilai bawaan), angka 0 yang sah diganti bawaan, dan teks tak sah berubah
 * menjadi angka lain tanpa penjelasan. Komponen ini memegang TEKS MENTAH
 * secara lokal: kolom boleh dikosongkan saat mengetik, nilai hanya diteruskan
 * ke induk bila bilangan bulat sah di dalam rentang, dan teks tak sah
 * menampilkan pesan galat tanpa mengubah state induk — jadi yang tersimpan
 * selalu persis yang operator maksud.
 */
export const InputBilangan: React.FC<InputBilanganProps> = ({
  value,
  onChange,
  min,
  max,
  id,
  ariaLabel,
  className = '',
  disabled,
  placeholder,
  ariaInvalidTambahan,
  ariaDescribedByTambahan,
  onValidityChange,
}) => {
  const { t } = useBahasa();
  const [teks, setTeks] = useState<string>(() => String(value));
  // PR-I3 (temuan Blacksmith #3): galat sebagai kunci (+min/max)
  // agar pesan yang tampil mengikuti ganti bahasa.
  const [galat, setGalat] = useState<{ kunci: KunciBahasa; nilai?: Record<string, number> } | null>(null);
  // B-812: id efektif input — dari prop bila diberikan, atau dibangkitkan
  // stabil per instans — agar pesan galat selalu punya id yang dapat
  // dirujuk aria-describedby input (pola field-error bersama GalatField).
  const idBawaan = useId();
  const idEfektif = id ?? `input-bilangan-${idBawaan.replace(/:/g, '')}`;
  // Nilai terakhir yang disepakati dengan induk; dipakai membedakan
  // perubahan eksternal (drawer dibuka untuk entitas lain) dari gema
  // ketikan sendiri.
  const nilaiSepakatRef = useRef<number>(value);

  useEffect(() => {
    if (value !== nilaiSepakatRef.current) {
      nilaiSepakatRef.current = value;
      setTeks(String(value));
      setGalat(null);
    }
  }, [value]);

  // FE-21: laporkan validitas per-field ke induk yang memasang
  // onValidityChange. Callback dipegang lewat ref agar induk boleh
  // memasang fungsi sebaris (identitas baru tiap render) tanpa
  // memicu laporan berulang.
  const laporValiditasRef = useRef(onValidityChange);
  laporValiditasRef.current = onValidityChange;
  useEffect(() => {
    laporValiditasRef.current?.(galat === null);
  }, [galat]);
  // FE-21: saat komponen dilepas (kolom disembunyikan / mode
  // formulir berganti), teks tak sah tidak lagi ada — nilai yang
  // akan tersimpan adalah nilai induk terakhir yang sah, jadi
  // lepaskan penahanan validitas agar induk tidak memblokir
  // submit oleh kolom yang sudah tidak tampil.
  useEffect(() => {
    return () => {
      laporValiditasRef.current?.(true);
    };
  }, []);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const mentah = e.target.value;
    setTeks(mentah);
    const t = mentah.trim();
    if (t === '') {
      setGalat({ kunci: 'umum.kolomAngkaKosong' });
      return;
    }
    if (!/^-?\d+$/.test(t)) {
      setGalat({ kunci: 'umum.bilanganBulatSah' });
      return;
    }
    const n = Number(t);
    // B-1503: regex digit lolos untuk digit sepanjang apa pun, tetapi
    // Number() atas ratusan digit adalah Infinity — bukan bilangan
    // bulat dan di luar jangkauan; tolak dengan pesan, jangan teruskan.
    if (!Number.isFinite(n)) {
      setGalat({ kunci: 'umum.bilanganTerlaluBesar' });
      return;
    }
    if (min !== undefined && n < min) {
      setGalat({ kunci: 'umum.nilaiMinimal', nilai: { min } });
      return;
    }
    if (max !== undefined && n > max) {
      setGalat({ kunci: 'umum.nilaiMaksimal', nilai: { max } });
      return;
    }
    setGalat(null);
    nilaiSepakatRef.current = n;
    onChange(n);
  };

  return (
    <div>
      {/* B-1843: type="text" + inputMode="numeric" — BUKAN type="number"
          native. Type number punya dua cacat yang mengkhianati validasi
          komponen ini: (1) browser membersihkan teks ketikan menjadi ''
          untuk 'e'/'.'/'12e3' sehingga galat yang tampil salah
          ("tidak boleh kosong" padahal kolom terisi); (2) spinner
          naik/turun bawaan mengubah nilai tanpa mengetik. Dengan
          type="text", teks literal sampai ke handleChange dan pesan
          galatnya jujur ("bilangan bulat yang sah"), sementara
          inputMode="numeric" tetap menampilkan papan tombol angka di
          ponsel (preseden: field tanggal/jam di Client.tsx). Atribut
          min/max native dicabut — tidak berlaku pada type="text";
          rentang tetap ditegakkan pemeriksaan JS di atas dengan pesan
          "Nilai minimal/maksimal …". */}
      <input
        id={idEfektif}
        type="text"
        inputMode="numeric"
        aria-label={ariaLabel}
        aria-invalid={galat !== null || !!ariaInvalidTambahan}
        aria-describedby={
          [galat ? `${idEfektif}-galat` : null, ariaDescribedByTambahan || null]
            .filter(Boolean)
            .join(' ') || undefined
        }
        value={teks}
        onChange={handleChange}
        disabled={disabled}
        placeholder={placeholder}
        className={
          className ||
          'w-full px-3 py-2 bg-bg-surface-2 border border-border rounded-nav text-text-primary focus:outline-none focus:border-accent'
        }
      />
      {galat && (
        <GalatField id={`${idEfektif}-galat`} className="text-[11px] text-red-400 mt-1">
          {t(galat.kunci, galat.nilai)}
        </GalatField>
      )}
    </div>
  );
};

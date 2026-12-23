import React, { useState } from 'react';
import { Key, Eye, EyeOff } from 'lucide-react';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import type { APIKey } from '../../types';
import { useToast } from '../../context/ToastContext';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';
import { statusKlien, type StatusKlien } from '../../lib/statusKunci';

export interface CLIApiKeyToolbarProps {
  userApiKey: string;
  setUserApiKey: (val: string) => void;
  showGlobalKey: boolean;
  setShowGlobalKey: (show: boolean) => void;
  registeredKeys: APIKey[];
}

// Kunci yang tampil sebelum operator meminta selebihnya: daftar kunci
// bisa ratusan, dan bilah ini hanya jalan pintas.
const BATAS_KUNCI_TAMPIL = 6;

const LABEL_STATUS: Record<StatusKlien, KunciBahasa> = {
  Aktif: 'cli.statusAktif',
  Nonaktif: 'cli.statusNonaktif',
  Dicabut: 'cli.statusDicabut',
  Kedaluwarsa: 'cli.statusKedaluwarsa',
};

export const CLIApiKeyToolbar: React.FC<CLIApiKeyToolbarProps> = ({
  userApiKey,
  setUserApiKey,
  showGlobalKey,
  setShowGlobalKey,
  registeredKeys,
}) => {
  const { toast } = useToast();
  const { t } = useBahasa();
  const [semuaTampil, setSemuaTampil] = useState(false);
  // Kunci aktif lebih dulu: hanya kunci aktif yang bisa dipakai di sini.
  const kunciTerurut = [...registeredKeys].sort(
    (a, b) => Number(statusKlien(b) === 'Aktif') - Number(statusKlien(a) === 'Aktif'),
  );
  const kunciTampil = semuaTampil ? kunciTerurut : kunciTerurut.slice(0, BATAS_KUNCI_TAMPIL);
  const tersembunyi = kunciTerurut.length - kunciTampil.length;

  const handleKeyChange = (val: string) => {
    setUserApiKey(val);
    try {
      sessionStorage.setItem('routex_cli_apikey', val);
    } catch {}
  };

  const handleClearKey = () => {
    setUserApiKey('');
    try {
      sessionStorage.removeItem('routex_cli_apikey');
    } catch {}
  };

  return (
    <div className="bg-bg-surface-1/40 p-3 sm:p-5 rounded-xl border border-border/60 space-y-3">
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div>
            {/* B-880 (konvensi B-865): judul panel/kartu = h3. */}
            <h3 className="text-sm font-semibold text-text-primary flex flex-wrap items-center gap-2">
              {t('cli.kunciApiUntukCli')}
              <Badge variant="neutral">
                {userApiKey ? t('cli.kunciTerpasang') : t('cli.belumDiisi')}
              </Badge>
            </h3>
            <p className="mt-1 text-label text-text-muted">
              {t('cli.kunciDipakaiUji')} {t('cli.kunciHanyaSesiTab')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full lg:w-auto">
          <div className="relative flex-1 lg:w-80">
            <input
              type={showGlobalKey ? 'text' : 'password'}
              autoComplete="off"
              aria-label={t('cli.kunciApiUntukCli')}
              placeholder="sk_..."
              value={userApiKey}
              onChange={(e) => handleKeyChange(e.target.value.trim())}
              className="w-full bg-bg-surface-2 border border-border rounded-md px-3 py-1.5 min-h-[44px] sm:pointer-fine:min-h-[38px] text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none font-mono pr-12 sm:pointer-fine:pr-8"
            />
            <button
              type="button"
              onClick={() => setShowGlobalKey(!showGlobalKey)}
              aria-pressed={showGlobalKey}
              className="absolute right-[1px] top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] sm:pointer-fine:min-h-0 sm:pointer-fine:min-w-0 sm:pointer-fine:h-7 sm:pointer-fine:w-7 inline-flex items-center justify-center text-text-muted hover:text-white cursor-pointer"
              aria-label={showGlobalKey ? t('cli.sembunyikanKunciApi') : t('cli.tampilkanKunciApi')}
            >
              {showGlobalKey ? <EyeOff className="w-3.5 h-3.5" aria-hidden="true" /> : <Eye className="w-3.5 h-3.5" aria-hidden="true" />}
            </button>
          </div>
          {userApiKey && (
            <Button
              variant="ghost"
              size="sm"
              onClick={handleClearKey}
              className="text-xs min-h-[44px] sm:pointer-fine:min-h-[38px] text-text-muted"
              aria-label={t('cli.kosongkanKunciTersimpan')}
            >
              {t('cli.hapus')}
            </Button>
          )}
        </div>
      </div>

      {/* Pilihan Cepat Kunci Terdaftar di Database */}
      {registeredKeys.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border text-label">
          <span className="text-text-muted flex items-center gap-1 font-medium">
            <Key className="w-3 h-3" aria-hidden="true" /> {t('cli.kunciTerdaftarDiSistem')}
          </span>
          {kunciTampil.map((k) => {
            // B-1673: chip non-Aktif redup + berlabel status, dan
            // kliknya menjelaskan keadaan sebenarnya. Status dari
            // lib/statusKunci — sumber yang sama dengan halaman Kunci API.
            const statusChip = statusKlien(k);
            const labelStatus = statusChip === 'Aktif' ? null : t(LABEL_STATUS[statusChip]);
            const dicabut = statusChip === 'Dicabut';
            const kedaluwarsa = statusChip === 'Kedaluwarsa';
            const nonaktif = statusChip === 'Nonaktif';
            return (
              <button
                key={k.id}
                type="button"
                onClick={() => {
                  if (dicabut) {
                    toast.info(
                      t('cli.kunciSudahDicabutPesan', { nama: k.name, tersamar: k.masked_key }),
                      t('cli.kunciSudahDicabutJudul'),
                    );
                    return;
                  }
                  if (kedaluwarsa) {
                    toast.info(
                      t('cli.kunciKedaluwarsaPesan', { nama: k.name, tersamar: k.masked_key }),
                      t('cli.kunciKedaluwarsaJudul'),
                    );
                    return;
                  }
                  if (nonaktif) {
                    toast.info(
                      t('cli.kunciNonaktifPesan', { nama: k.name, tersamar: k.masked_key }),
                      t('cli.kunciNonaktifJudul'),
                    );
                    return;
                  }
                  if (k.raw_key) {
                    handleKeyChange(k.raw_key);
                    toast.success(t('cli.kunciDipilihPesan', { nama: k.name }), t('cli.kunciDipilihJudul'));
                  } else {
                    toast.info(
                      t('cli.kunciAktifTempelPesan', { nama: k.name, tersamar: k.masked_key }),
                    );
                  }
                }}
                className={`group px-2.5 py-0.5 min-h-[44px] sm:pointer-fine:min-h-[28px] rounded text-label font-mono border transition-colors flex flex-wrap items-center gap-x-1 max-w-full text-left ${
                  labelStatus
                    ? 'bg-bg-surface-2/50 text-text-muted border-border/60 hover:text-text-secondary'
                    : 'bg-bg-surface-2 hover:bg-bg-surface-3 text-text-secondary hover:text-white border-border'
                }`}
              >
                <span className={`font-medium min-w-0 break-words ${labelStatus ? 'text-text-muted group-hover:text-text-secondary' : 'text-text-primary group-hover:text-white'}`}>{k.name}</span>
                <span className={labelStatus ? 'text-text-muted group-hover:text-text-secondary' : 'text-text-secondary group-hover:text-white'}>({k.masked_key})</span>
                {labelStatus && (
                  <span
                    className={`font-sans font-semibold whitespace-nowrap ${
                      statusChip === 'Dicabut'
                        ? 'text-red-300/90'
                        : statusChip === 'Kedaluwarsa'
                          ? 'text-amber-300'
                          : 'text-text-muted'
                    }`}
                  >
                    · {labelStatus}
                  </span>
                )}
              </button>
            );
          })}
          {(tersembunyi > 0 || semuaTampil) && (
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={semuaTampil}
              onClick={() => setSemuaTampil((v) => !v)}
            >
              {semuaTampil ? t('cli.ringkasKunci') : t('cli.kunciLainnya', { jumlah: tersembunyi })}
            </Button>
          )}
        </div>
      )}
    </div>
  );
};

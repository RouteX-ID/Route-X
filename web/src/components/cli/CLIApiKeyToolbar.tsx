import React from 'react';
import { Key, Eye, EyeOff } from 'lucide-react';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import type { APIKey } from '../../types';
import { useToast } from '../../context/ToastContext';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';

export interface CLIApiKeyToolbarProps {
  userApiKey: string;
  setUserApiKey: (val: string) => void;
  showGlobalKey: boolean;
  setShowGlobalKey: (show: boolean) => void;
  registeredKeys: APIKey[];
}

export const CLIApiKeyToolbar: React.FC<CLIApiKeyToolbarProps> = ({
  userApiKey,
  setUserApiKey,
  showGlobalKey,
  setShowGlobalKey,
  registeredKeys,
}) => {
  const { toast } = useToast();
  const { t } = useBahasa();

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
    <div className="bg-bg-surface-1/40 p-3 sm:p-5 rounded-card border border-border/60 space-y-3">
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-accent/10 text-accent-text flex-shrink-0">
            <Key className="w-4 h-4" />
          </div>
          <div>
            {/* B-880 (konvensi B-865): judul panel/kartu = h3. */}
            <h3 className="text-xs font-bold text-text-primary flex items-center gap-2">
              {t('cli.kunciApiUntukCli')}
              <Badge variant={userApiKey ? 'lime' : 'neutral'}>
                {userApiKey ? t('cli.kunciTerpasang') : t('cli.belumDiisi')}
              </Badge>
            </h3>
            <p className="text-[11px] text-text-muted">
              {t('cli.kunciDipakaiUji')}
            </p>
            <p className="text-[11px] text-text-muted">
              {t('cli.kunciHanyaSesiTab')}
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
              className="w-full bg-bg-surface-2 border border-border rounded-md px-3 py-1.5 min-h-[44px] sm:min-h-[38px] text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none font-mono pr-12 sm:pr-8"
            />
            <button
              type="button"
              onClick={() => setShowGlobalKey(!showGlobalKey)}
              aria-pressed={showGlobalKey}
              className="absolute right-[1px] top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 inline-flex items-center justify-center text-text-muted hover:text-white cursor-pointer"
              title={showGlobalKey ? t('cli.sembunyikan') : t('cli.tampilkan')}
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
              className="text-xs min-h-[44px] sm:min-h-[38px] text-text-muted hover:text-red-400"
              title={t('cli.kosongkanKunciTersimpan')}
            >
              {t('cli.hapus')}
            </Button>
          )}
        </div>
      </div>

      {/* Pilihan Cepat Kunci Terdaftar di Database */}
      {registeredKeys.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border text-[11px]">
          <span className="text-text-muted flex items-center gap-1 font-medium">
            <Key className="w-3 h-3 text-accent-text" /> {t('cli.kunciTerdaftarDiSistem')}
          </span>
          {registeredKeys.map((k) => {
            // B-1673: status kunci diturunkan PERSIS seperti
            // statusKlien di halaman Client (status tersimpan
            // active|disabled|revoked; "Kedaluwarsa" turunan dari
            // expires_at lampau). Sebelumnya SEMUA kunci — termasuk
            // yang sudah dicabut — tampil sebagai chip aktif dan
            // toast mengklaimnya "berstatus aktif"; kini chip
            // non-Aktif redup + berlabel status dan kliknya
            // menjelaskan keadaan sebenarnya.
            const statusChip: 'Aktif' | 'Nonaktif' | 'Dicabut' | 'Kedaluwarsa' =
              k.status === 'revoked' || k.revoked_at
                ? 'Dicabut'
                : k.expires_at && new Date(k.expires_at).getTime() <= Date.now()
                  ? 'Kedaluwarsa'
                  : !k.enabled || k.status === 'disabled'
                    ? 'Nonaktif'
                    : 'Aktif';
            const kunciStatusChip: Record<typeof statusChip, KunciBahasa> = {
              Aktif: 'cli.statusAktif',
              Nonaktif: 'cli.statusNonaktif',
              Dicabut: 'cli.statusDicabut',
              Kedaluwarsa: 'cli.statusKedaluwarsa',
            };
            const labelStatus = statusChip === 'Aktif' ? null : t(kunciStatusChip[statusChip]);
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
                className={`group px-2.5 py-0.5 min-h-[44px] sm:min-h-[28px] rounded text-[11px] font-mono border transition-colors flex items-center gap-1 ${
                  labelStatus
                    ? 'bg-bg-surface-2/50 text-text-muted border-border/60 hover:text-text-secondary'
                    : 'bg-bg-surface-2 hover:bg-bg-surface-3 text-text-secondary hover:text-white border-border'
                }`}
                title={
                  labelStatus
                    ? t('cli.kunciBerstatusTitle', { nama: k.name, status: labelStatus.toLowerCase() })
                    : t('cli.gunakanKunciTitle', { nama: k.name })
                }
              >
                <span className={`font-medium ${labelStatus ? 'text-text-muted group-hover:text-text-secondary' : 'text-text-primary group-hover:text-white'}`}>{k.name}</span>
                <span className={labelStatus ? 'text-text-muted group-hover:text-text-secondary' : 'text-text-secondary group-hover:text-white'}>({k.masked_key})</span>
                {labelStatus && (
                  <span
                    className={`font-sans font-semibold ${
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
        </div>
      )}
    </div>
  );
};

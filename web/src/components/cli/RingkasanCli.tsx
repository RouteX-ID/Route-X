import React from 'react';
import { KpiStrip } from '../common/KpiStrip';
import { SelKpi } from '../common/SelKpi';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { CLITool } from '../../types';
import { statusKonfigurasiTool } from './statusTool';

interface RingkasanCliProps {
  // null = pindaian belum tiba atau gagal: sel tampil "—".
  tools: CLITool[] | null;
  publicBaseURL: string;
  menyegarkan: boolean;
}

// Strip KPI Integrasi CLI (tahap 4 refaktor UI/UX): satu-satunya tempat
// hitungan perkakas tampil — tab dan bilah filter tidak mengulangnya.
export const RingkasanCli: React.FC<RingkasanCliProps> = ({ tools, publicBaseURL, menyegarkan }) => {
  const { t } = useBahasa();
  const hitung = (status: ReturnType<typeof statusKonfigurasiTool>) =>
    tools ? tools.filter((tool) => statusKonfigurasiTool(tool) === status).length : null;
  const terarah = hitung('terkonfigurasi-routex');
  const belum = hitung('belum-dikonfigurasi');

  return (
    <KpiStrip data-testid="ringkasan-cli" aria-busy={menyegarkan || undefined}>
      <SelKpi
        label={t('cli.kpiTerpasang')}
        nilai={
          tools && (
            <>
              {tools.filter((tool) => tool.installed).length}
              <span className="text-xs font-normal text-text-muted">
                {' '}
                {t('cli.kpiDariTotal', { total: tools.length })}
              </span>
            </>
          )
        }
      />
      <SelKpi label={t('cli.terarahKeRoutexBadge')} nilai={terarah} />
      <SelKpi label={t('cli.kpiBelumDikonfigurasi')} nilai={belum} nada={belum ? 'peringatan' : 'netral'} />
      <SelKpi
        label={t('cli.kpiUrlGateway')}
        bungkus
        nilai={tools && <code className="block text-xs font-mono font-normal select-all">{publicBaseURL}/v1</code>}
      />
    </KpiStrip>
  );
};

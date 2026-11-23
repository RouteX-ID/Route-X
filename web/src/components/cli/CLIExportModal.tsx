import React, { useEffect, useState, useMemo } from 'react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { Checkbox } from '../common/Checkbox';
import { QueryError } from '../common/QueryError';
import { Copy, Check } from 'lucide-react';
import { api } from '../../api/client';

export interface CLIExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  userApiKey: string;
  copiedKey: string | null;
  onCopy: (text: string, key: string) => void;
  // B-1639: modal dipakai bersama dua halaman — Integrasi CLI (konteks
  // 'server', bawaan: skrip lingkungan host ini) dan Client (konteks
  // 'klien': skrip yang sama dibingkai sebagai bahan yang DISALIN ke
  // laptop pengguna, bukan berkas yang hidup di server).
  konteks?: 'server' | 'klien';
}

export const CLIExportModal: React.FC<CLIExportModalProps> = ({
  isOpen,
  onClose,
  userApiKey,
  copiedKey,
  onCopy,
  konteks = 'server',
}) => {
  const [exportScriptContent, setExportScriptContent] = useState('');
  const [exportScriptLoading, setExportScriptLoading] = useState(false);
  // B-618: exportScript GAGAL — tombol Salin dinonaktifkan agar
  // payload yang diketahui gagal (header kunci + baris kegagalan)
  // tidak tersalin; QueryError + Coba Lagi memulihkannya.
  const [exportScriptGagal, setExportScriptGagal] = useState<string | null>(null);
  // Pemicu muat ulang sesudah "Coba Lagi".
  const [muatUlangSkrip, setMuatUlangSkrip] = useState(0);
  const [includeKeyInModal, setIncludeKeyInModal] = useState(true);

  useEffect(() => {
    if (!isOpen) return;

    let isMounted = true;
    setExportScriptLoading(true);
    setExportScriptGagal(null);
    setExportScriptContent('');

    api.cli
      .exportScript()
      .then((res) => {
        if (isMounted) setExportScriptContent(res.content);
      })
      .catch((err: unknown) => {
        if (isMounted) {
          const msg = err instanceof Error ? err.message : String(err);
          setExportScriptGagal(msg);
          setExportScriptContent(`# Gagal memuat berkas: ${msg}`);
        }
      })
      .finally(() => {
        if (isMounted) setExportScriptLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen, muatUlangSkrip]);

  const modalRenderedScript = useMemo(() => {
    if (!exportScriptContent) return '';
    if (!includeKeyInModal) return exportScriptContent;

    const keyToUse = userApiKey || '<KUNCI_API_ROUTEX_ANDA>';
    const header = [
      '# Kunci API Route-X untuk autentikasi CLI',
      `export OPENAI_API_KEY='${keyToUse}'`,
      `export ANTHROPIC_API_KEY='${keyToUse}'`,
      '',
    ].join('\n');

    return header + exportScriptContent;
  }, [exportScriptContent, includeKeyInModal, userApiKey]);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Skrip Lingkungan Terpadu CLI Route-X"
      maxWidth="lg"
      footer={
        <div className="flex items-center justify-between w-full">
          <Button
            variant="secondary"
            disabled={exportScriptGagal !== null}
            title={exportScriptGagal !== null ? 'Skrip gagal dimuat — salin dinonaktifkan' : undefined}
            onClick={() => {
              // B-618: pertahanan lapis kedua — tombol sudah
              // disabled, tetapi klik paksa tidak boleh menyalin
              // payload yang diketahui gagal.
              if (exportScriptGagal !== null) return;
              onCopy(modalRenderedScript, 'modal-full-script');
            }}
            icon={
              copiedKey === 'modal-full-script' ? (
                <Check className="w-3.5 h-3.5 text-accent-text" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )
            }
          >
            {copiedKey === 'modal-full-script' ? 'Tersalin' : 'Salin Skrip'}
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Tutup
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {konteks === 'klien' ? (
          <p className="text-xs text-text-secondary">
            Salin skrip ini ke laptop Anda, simpan sebagai <code>~/.routex/cli-env.sh</code> di
            laptop, lalu muat dari terminal laptop — skrip ini mengarahkan perkakas CLI di laptop
            ke gateway ini memakai kunci perangkat yang Anda pilih.
          </p>
        ) : (
          <p className="text-xs text-text-secondary">
            Berkas ini tersimpan di <code>~/.routex/cli-env.sh</code> dan otomatis disinkronkan setiap
            kali Anda menekan tombol "Terapkan ke CLI".
          </p>
        )}

        {userApiKey && (
          <div className="flex items-center justify-between bg-bg-surface-2 px-3 py-2 rounded-inner border border-border text-xs">
            <span className="text-text-muted">Sertakan Kunci API Anda ke skrip ekspor:</span>
            <Checkbox
              checked={includeKeyInModal}
              onChange={(e) => setIncludeKeyInModal(e.target.checked)}
              label={
                <span className="text-text-primary font-mono">
                  Inject OPENAI_API_KEY &amp; ANTHROPIC_API_KEY
                </span>
              }
            />
          </div>
        )}

        <div className="relative">
          {exportScriptGagal !== null && (
            <div className="mb-3">
              <QueryError
                message={`Gagal memuat skrip ekspor: ${exportScriptGagal}`}
                onRetry={() => setMuatUlangSkrip((n) => n + 1)}
              />
            </div>
          )}
          <pre className="bg-bg-surface-2 p-4 rounded-inner border border-border text-xs font-mono text-text-primary overflow-x-auto max-h-96">
            {exportScriptLoading ? 'Memuat skrip…' : modalRenderedScript}
          </pre>
        </div>

        <div className="bg-bg-surface-2 p-3 rounded-inner border border-border text-xs text-text-muted">
          <strong className="text-text-primary block mb-1">Tips Integrasi Shell:</strong>
          {konteks === 'klien'
            ? 'Untuk memuat otomatis setiap membuka sesi terminal baru di laptop Anda:'
            : 'Untuk memuat otomatis setiap membuka sesi terminal baru di mesin Anda:'}
          <code className="block mt-1 bg-bg-base p-1.5 rounded-inner font-mono text-accent-text">
            echo 'source ~/.routex/cli-env.sh' &gt;&gt; ~/.bashrc
          </code>
        </div>
      </div>
    </Modal>
  );
};

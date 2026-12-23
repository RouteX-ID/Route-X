import React from 'react';
import { Eye, EyeOff, Send } from 'lucide-react';
import { Drawer } from '../common/Drawer';
import { Button } from '../common/Button';
import { Checkbox } from '../common/Checkbox';
import { GalatField } from '../common/GalatField';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';
import type { Webhook } from '../../types';
import {
  CONTOH_NAMA_WEBHOOK,
  OPSI_JENIS_WEBHOOK,
} from '../../lib/webhookForm';
import type { FieldFormWebhook, FormWebhook } from '../../lib/webhookForm';

// Drawer buat/ubah webhook (B-1904 R7 tahap 2): JSX dipindah utuh
// dari pages/Webhooks.tsx; state dan handler tetap di induk,
// diteruskan sebagai props eksplisit.

export interface DrawerFormWebhookProps {
  isCreateOpen: boolean;
  editingWebhook: Webhook | null;
  creating: boolean;
  testingDraft: boolean;
  newWebhook: FormWebhook;
  setNewWebhook: React.Dispatch<React.SetStateAction<FormWebhook>>;
  galatWebhook: { field: FieldFormWebhook; pesanKunci: KunciBahasa } | null;
  setGalatWebhook: React.Dispatch<
    React.SetStateAction<{ field: FieldFormWebhook; pesanKunci: KunciBahasa } | null>
  >;
  showSecret: boolean;
  setShowSecret: React.Dispatch<React.SetStateAction<boolean>>;
  showBotToken: boolean;
  setShowBotToken: React.Dispatch<React.SetStateAction<boolean>>;
  availableEvents: string[];
  urlBolehKosong: boolean;
  onTutup: () => void;
  handleCreate: (e: React.FormEvent) => Promise<void>;
  handleTestDraft: () => Promise<void>;
  toggleEvent: (ev: string) => void;
}

export const DrawerFormWebhook: React.FC<DrawerFormWebhookProps> = ({
  isCreateOpen,
  editingWebhook,
  creating,
  testingDraft,
  newWebhook,
  setNewWebhook,
  galatWebhook,
  setGalatWebhook,
  showSecret,
  setShowSecret,
  showBotToken,
  setShowBotToken,
  availableEvents,
  urlBolehKosong,
  onTutup,
  handleCreate,
  handleTestDraft,
  toggleEvent,
}) => {
  const { t } = useBahasa();
  return (
    <Drawer
      isOpen={isCreateOpen}
      onClose={onTutup}
      title={editingWebhook ? t('webhook.ubahJudul') : t('webhook.tambahJudul')}
      footer={
        <>
          <Button variant="ghost" onClick={onTutup}>
            {t('umum.batal')}
          </Button>
          <Button variant="primary" type="submit" form="create-webhook-form" disabled={creating}>
            {creating ? t('webhook.menyimpan') : editingWebhook ? t('webhook.simpanPerubahan') : t('webhook.simpan')}
          </Button>
        </>
      }
    >
      <form id="create-webhook-form" noValidate onSubmit={handleCreate} className="space-y-4 text-xs">
        <div>
          <span className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">{t('webhook.jenisTujuan')}</span>
          <div
            className="grid grid-cols-2 gap-2"
            role="radiogroup"
            aria-label={t('webhook.jenisTujuanAria')}
            onKeyDown={(e) => {
              // Pola WAI-ARIA radiogroup: panah berpindah pilihan
              // (dengan tabIndex keliling — hanya yang terpilih
              // masuk urutan tab), Home/End ke ujung.
              if (editingWebhook !== null) return;
              const arah = ['ArrowRight', 'ArrowDown'].includes(e.key) ? 1
                : ['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 0;
              let idx = OPSI_JENIS_WEBHOOK.findIndex((o) => o.kind === newWebhook.kind);
              if (e.key === 'Home') idx = 0;
              else if (e.key === 'End') idx = OPSI_JENIS_WEBHOOK.length - 1;
              else if (arah !== 0) idx = (idx + arah + OPSI_JENIS_WEBHOOK.length) % OPSI_JENIS_WEBHOOK.length;
              else return;
              e.preventDefault();
              const tujuan = OPSI_JENIS_WEBHOOK[idx];
              setNewWebhook({ ...newWebhook, kind: tujuan.kind });
              setGalatWebhook(null);
              document.getElementById(`wh-jenis-${tujuan.kind}`)?.focus();
            }}
          >
            {OPSI_JENIS_WEBHOOK.map(({ kind, labelKunci, deskripsiKunci, Icon }) => {
              const terpilih = newWebhook.kind === kind;
              const terkunci = editingWebhook !== null;
              return (
                <button
                  key={kind}
                  id={`wh-jenis-${kind}`}
                  type="button"
                  role="radio"
                  aria-checked={terpilih}
                  aria-label={t('webhook.pilihTujuanAria', { label: t(labelKunci) })}
                  tabIndex={terpilih ? 0 : -1}
                  disabled={terkunci}
                  onClick={() => { setNewWebhook({ ...newWebhook, kind }); setGalatWebhook(null); }}
                  className={`p-3 rounded-nav border text-left transition-colors min-h-[44px] focus:outline-none focus-visible:ring-1 focus-visible:ring-accent ${
                    terkunci ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                  } ${
                    terpilih
                      ? 'bg-bg-surface-3 border-border-hover text-text-primary'
                      : 'bg-bg-surface-1/40 border-border/70 text-text-muted hover:border-border-hover hover:text-text-primary'
                  }`}
                >
                  <span className="flex items-center gap-1.5 font-medium text-xs">
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    {t(labelKunci)}
                  </span>
                  <span className="block mt-1 text-label leading-snug text-text-muted">{t(deskripsiKunci)}</span>
                </button>
              );
            })}
          </div>
          {editingWebhook !== null && (
            <p className="mt-1.5 text-text-muted">{t('webhook.jenisTidakBisaDiubah')}</p>
          )}
        </div>
        <div>
          <label htmlFor="wh-name" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">{t('webhook.labelNama')}</label>
          <input
            id="wh-name"
            type="text"
            required
            value={newWebhook.name}
            onChange={(e) => {
              setNewWebhook({ ...newWebhook, name: e.target.value });
              if (galatWebhook?.field === 'name') setGalatWebhook(null);
            }}
            aria-invalid={galatWebhook?.field === 'name' ? true : undefined}
            aria-describedby={galatWebhook?.field === 'name' ? 'wh-name-galat' : undefined}
            className="w-full px-3 py-2 bg-bg-surface-2 border border-border rounded-nav min-h-[44px] sm:min-h-[38px] text-text-primary focus:outline-none focus:border-accent"
            placeholder={t(CONTOH_NAMA_WEBHOOK[newWebhook.kind])}
          />
          {galatWebhook?.field === 'name' && (
            <GalatField id="wh-name-galat" className="text-label text-status-error mt-1.5">
              {t(galatWebhook.pesanKunci)}
            </GalatField>
          )}
        </div>
        {newWebhook.kind === 'telegram' ? (
          <>
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="wh-bot-token" className="text-label font-medium uppercase tracking-wider text-text-muted">{t('webhook.labelTokenBot')}{editingWebhook ? '' : ' *'}</label>
                <button
                  type="button"
                  onClick={() => setShowBotToken(!showBotToken)}
                  aria-pressed={showBotToken}
                  aria-label={showBotToken ? t('webhook.sembunyikanTokenBot') : t('webhook.tampilkanTokenBot')}
                  className="text-label text-text-muted hover:text-white flex items-center gap-1 min-h-[44px] sm:min-h-[28px] px-1 -my-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
                >
                  {showBotToken ? (
                    <><EyeOff className="w-3 h-3" aria-hidden="true" /><span>{t('webhook.sembunyikan')}</span></>
                  ) : (
                    <><Eye className="w-3 h-3" aria-hidden="true" /><span>{t('webhook.tampilkan')}</span></>
                  )}
                </button>
              </div>
              <input
                id="wh-bot-token"
                type={showBotToken ? 'text' : 'password'}
                required={!editingWebhook}
                autoComplete="off"
                value={newWebhook.botToken}
                onChange={(e) => {
                  setNewWebhook({ ...newWebhook, botToken: e.target.value });
                  if (galatWebhook?.field === 'botToken') setGalatWebhook(null);
                }}
                aria-invalid={galatWebhook?.field === 'botToken' ? true : undefined}
                aria-describedby={galatWebhook?.field === 'botToken' ? 'wh-bot-token-galat' : undefined}
                className="w-full px-3 py-2 bg-bg-surface-2 border border-border rounded-nav min-h-[44px] sm:min-h-[38px] text-text-primary font-mono focus:outline-none focus:border-accent"
                placeholder={editingWebhook ? t('webhook.tokenPlaceholderPertahankan') : '123456789:AA…'}
              />
              {galatWebhook?.field === 'botToken' && (
                <GalatField id="wh-bot-token-galat" className="text-label text-status-error mt-1.5">
                  {t(galatWebhook.pesanKunci)}
                </GalatField>
              )}
            </div>
            <div>
              <label htmlFor="wh-chat-id" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">{t('webhook.labelChatId')}</label>
              <input
                id="wh-chat-id"
                type="text"
                required
                autoComplete="off"
                value={newWebhook.chatId}
                onChange={(e) => {
                  setNewWebhook({ ...newWebhook, chatId: e.target.value });
                  if (galatWebhook?.field === 'chatId') setGalatWebhook(null);
                }}
                aria-invalid={galatWebhook?.field === 'chatId' ? true : undefined}
                aria-describedby={galatWebhook?.field === 'chatId' ? 'wh-chat-id-galat' : undefined}
                className="w-full px-3 py-2 bg-bg-surface-2 border border-border rounded-nav min-h-[44px] sm:min-h-[38px] text-text-primary font-mono focus:outline-none focus:border-accent"
                placeholder={t('webhook.chatIdPlaceholder')}
              />
              {galatWebhook?.field === 'chatId' && (
                <GalatField id="wh-chat-id-galat" className="text-label text-status-error mt-1.5">
                  {t(galatWebhook.pesanKunci)}
                </GalatField>
              )}
            </div>
            <div className="p-3 sm:p-5 rounded-card border border-border bg-bg-surface-1/40 text-label text-text-secondary space-y-1">
              <p className="font-medium text-text-primary">{t('webhook.caraTokenJudul')}</p>
              <p>{t('webhook.caraToken1')}</p>
              <p>{t('webhook.caraToken2')}</p>
              <p>{t('webhook.caraToken3')}</p>
            </div>
          </>
        ) : (
          <div>
            <label htmlFor="wh-url" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">
              {newWebhook.kind === 'discord' ? t('webhook.labelUrlDiscord') : newWebhook.kind === 'slack' ? t('webhook.labelUrlSlack') : t('webhook.labelUrlEndpoint')}{urlBolehKosong ? '' : ' *'}
            </label>
            <input
              id="wh-url"
              type="url"
              required={!urlBolehKosong}
              value={newWebhook.url}
              onChange={(e) => {
                setNewWebhook({ ...newWebhook, url: e.target.value });
                if (galatWebhook?.field === 'url') setGalatWebhook(null);
              }}
              aria-invalid={galatWebhook?.field === 'url' ? true : undefined}
              aria-describedby={galatWebhook?.field === 'url' ? 'wh-url-galat' : undefined}
              className="w-full px-3 py-2 bg-bg-surface-2 border border-border rounded-nav min-h-[44px] sm:min-h-[38px] text-text-primary font-mono focus:outline-none focus:border-accent"
              placeholder={urlBolehKosong ? t('webhook.urlPlaceholderPertahankan') : newWebhook.kind === 'discord' ? 'https://discord.com/api/webhooks/…' : newWebhook.kind === 'slack' ? 'https://hooks.slack.com/services/…' : 'https://...'}
            />
            {galatWebhook?.field === 'url' && (
              <GalatField id="wh-url-galat" className="text-label text-status-error mt-1.5">
                {t(galatWebhook.pesanKunci)}
              </GalatField>
            )}
            {newWebhook.kind === 'discord' && (
              <div className="mt-3 space-y-3">
                <div>
                  <label htmlFor="wh-sender" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">{t('webhook.labelNamaPengirim')}</label>
                  <input
                    id="wh-sender"
                    type="text"
                    autoComplete="off"
                    maxLength={80}
                    value={newWebhook.senderName}
                    onChange={(e) => {
                      setNewWebhook({ ...newWebhook, senderName: e.target.value });
                      if (galatWebhook?.field === 'senderName') setGalatWebhook(null);
                    }}
                    aria-invalid={galatWebhook?.field === 'senderName' ? true : undefined}
                    aria-describedby={galatWebhook?.field === 'senderName' ? 'wh-sender-galat' : undefined}
                    className="w-full px-3 py-2 bg-bg-surface-2 border border-border rounded-nav min-h-[44px] sm:min-h-[38px] text-text-primary focus:outline-none focus:border-accent"
                    placeholder="Route-X"
                  />
                  {galatWebhook?.field === 'senderName' && (
                    <GalatField id="wh-sender-galat" className="text-label text-status-error mt-1.5">{t(galatWebhook.pesanKunci)}</GalatField>
                  )}
                </div>
                <div className="p-3 sm:p-5 rounded-card border border-border bg-bg-surface-1/40 text-label text-text-secondary">
                  <p className="font-medium text-text-primary">{t('webhook.caraUrlJudul')}</p>
                  <p className="mt-1">{t('webhook.caraUrlDiscord')}</p>
                </div>
              </div>
            )}
            {newWebhook.kind === 'slack' && (
              <div className="mt-3 p-3 sm:p-5 rounded-card border border-border bg-bg-surface-1/40 text-label text-text-secondary">
                <p className="font-medium text-text-primary">{t('webhook.caraUrlJudul')}</p>
                <p className="mt-1">{t('webhook.caraUrlSlack')}</p>
              </div>
            )}
          </div>
        )}
        {newWebhook.kind === 'generic' ? (
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="wh-secret" className="text-label font-medium uppercase tracking-wider text-text-muted">{editingWebhook ? t('webhook.labelRahasiaUbah') : t('webhook.labelRahasia')}</label>
            <button
              type="button"
              onClick={() => setShowSecret(!showSecret)}
              aria-pressed={showSecret}
              aria-label={showSecret ? t('webhook.sembunyikanRahasia') : t('webhook.tampilkanRahasia')}
              className="text-label text-text-muted hover:text-white flex items-center gap-1 min-h-[44px] sm:min-h-[28px] px-1 -my-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
            >
              {showSecret ? (
                <>
                  <EyeOff className="w-3 h-3" aria-hidden="true" />
                  <span>{t('webhook.sembunyikan')}</span>
                </>
              ) : (
                <>
                  <Eye className="w-3 h-3" aria-hidden="true" />
                  <span>{t('webhook.tampilkan')}</span>
                </>
              )}
            </button>
          </div>
          <input
            id="wh-secret"
            type={showSecret ? 'text' : 'password'}
            required={!editingWebhook}
            autoComplete="off"
            value={newWebhook.secret}
            onChange={(e) => {
              setNewWebhook({ ...newWebhook, secret: e.target.value });
              if (galatWebhook?.field === 'secret') setGalatWebhook(null);
            }}
            aria-invalid={galatWebhook?.field === 'secret' ? true : undefined}
            aria-describedby={galatWebhook?.field === 'secret' ? 'wh-secret-galat' : undefined}
            className="w-full px-3 py-2 bg-bg-surface-2 border border-border rounded-nav min-h-[44px] sm:min-h-[38px] text-text-primary font-mono focus:outline-none focus:border-accent"
            // B-1697: contoh nilai secret itu sendiri (awalan whsec_
            // pola server, lih. MaskSecret di
            // internal/webhooks/dispatcher.go) — bukan nama header.
            // Konvensi GANTI_...: penanda pola, bukan nilai siap pakai
            // (disposisi Neon ronde 2 PR #29).
            placeholder={t('webhook.placeholderRahasia')}
          />
          {galatWebhook?.field === 'secret' && (
            <GalatField id="wh-secret-galat" className="text-label text-status-error mt-1.5">
              {t(galatWebhook.pesanKunci)}
            </GalatField>
          )}
        </div>
        ) : (
          <p className="text-label text-text-muted p-3 sm:p-5 rounded-card border border-border bg-bg-surface-1/40">
            {t('webhook.rahasiaOtomatis')}
          </p>
        )}
        <div>
          {/* Judul grup centang, bukan <label> satu kontrol (B-831):
              span berkelas identik, preseden MR-4. */}
          <span className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">{t('webhook.langgananPeristiwa')}</span>
          <div className="space-y-2 mt-2">
            {availableEvents.map(ev => (
              <div key={ev}>
                {/* B-1694: label event "*" hanya 33px di ponsel —
                    min-w 44px di ponsel agar target sentuhnya
                    selebar kontrol lain; desktop kembali ke lebar
                    isi. Perbaikan di sini (bukan Checkbox.tsx)
                    agar komponen bersama tidak berubah. */}
                <Checkbox
                  checked={newWebhook.events.includes(ev)}
                  onChange={() => toggleEvent(ev)}
                  label={ev}
                  className="min-w-[44px] sm:min-w-0"
                />
              </div>
            ))}
          </div>
          <p className="mt-1.5 text-text-muted">{t('webhook.kosongSemuaPeristiwa')}</p>
        </div>
        {newWebhook.kind !== 'generic' &&
          (newWebhook.events.length === 0 ||
            newWebhook.events.includes('*') ||
            newWebhook.events.includes('request.completed') ||
            newWebhook.events.includes('request.failed')) && (
            <p role="note" className="text-label text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-card p-3 sm:p-5">
              {t('webhook.peringatanVolume')}
            </p>
          )}
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            type="button"
            className="shrink-0 whitespace-nowrap"
            onClick={() => void handleTestDraft()}
            isLoading={testingDraft}
            icon={<Send className="w-3.5 h-3.5" />}
          >
            {t('webhook.ujiKirim')}
          </Button>
          <span className="text-label text-text-muted">{t('webhook.ujiKirimPetunjuk')}</span>
        </div>
      </form>
    </Drawer>
  );
};

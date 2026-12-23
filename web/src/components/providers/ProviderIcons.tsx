import React from 'react';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';

type AuthLoginType = 'oauth_fallback' | 'console_token' | 'local_socket';

// PR-I3 (temuan Blacksmith #1): teks tampil preset adalah KUNCI
// kamus bertipe, diurai t() saat render — bukan literal Indonesia
// yang lolos dari kamus. Identifier/URL/nama model tetap literal.
export interface KnownProviderPreset {
  id: string;
  name: string;
  displayName: string;
  kind: 'openai' | 'anthropic' | 'google' | 'openai_compatible' | 'custom';
  baseUrl: string;
  tagKey: KunciBahasa;
  descriptionKey: KunciBahasa;
  color: string;
  bgColor: string;
  borderColor: string;
  apiKeyPlaceholderKey: KunciBahasa;
  apiKeyHelpKey: KunciBahasa;
  defaultPriority: number;
  defaultWeight: number;
  highlightModels: string[];
  // Metadata Alur Auth Login
  authLoginType: AuthLoginType;
  authLoginUrl?: string;
  authLoginLabelKey?: KunciBahasa;
  authInstructionsKey: KunciBahasa;
  authFallbackHintKey?: KunciBahasa;
  accountLabelPlaceholderKey?: KunciBahasa;
}


// Ronde 13 temuan 1 (P1): Google OAuth hanya sah untuk
// target yang backend TIDAK konversi — kind google dan
// host googleapis.com (Antigravity/Gemini). Penyedia lain
// yang menukar token Google diubah backend menjadi
// Gemini (kind + base_url), jadi kelayakan diturunkan
// dari kind + endpoint target aktual, bukan nama/preset.
export const mendukungGoogleOAuth = (
  kind: string | null | undefined,
  baseUrl: string | null | undefined,
): boolean => {
  if (kind !== 'google' || !baseUrl) return false;
  // Ronde 14 temuan 2: kontrak backend memeriksa
  // substring 'googleapis.com' case-SENSITIVE pada URL
  // tersimpan — hostname uppercase lolos parse frontend
  // tetapi backend mengonversi endpointnya ke Gemini.
  // URL mentah wajib memenuhi kontrak itu juga.
  if (!baseUrl.includes('googleapis.com')) return false;
  try {
    const host = new URL(baseUrl.trim()).hostname.toLowerCase();
    return host === 'googleapis.com' || host.endsWith('.googleapis.com');
  } catch {
    return false;
  }
};

// Normalisasi hostname URL sebelum simpan (host DNS
// case-insensitive; path/query dipertahankan persis).
export const normalisasiHostUrl = (url: string): string => {
  const mentah = url.trim();
  try {
    const u = new URL(mentah);
    u.hostname = u.hostname.toLowerCase();
    return u.toString().replace(/\/$/, mentah.endsWith('/') ? '/' : '');
  } catch {
    return mentah;
  }
};

export const KNOWN_PROVIDERS: KnownProviderPreset[] = [
  // 1. OpenAI
  {
    id: 'openai',
    name: 'openai-main',
    displayName: 'OpenAI',
    kind: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    tagKey: 'penyedia.presetOpenAITag',
    descriptionKey: 'penyedia.presetOpenAIDeskripsi',
    color: '#10A37F',
    bgColor: 'rgba(16, 163, 127, 0.12)',
    borderColor: 'rgba(16, 163, 127, 0.35)',
    apiKeyPlaceholderKey: 'penyedia.presetOpenAIPlaceholderKunci',
    apiKeyHelpKey: 'penyedia.presetOpenAIBantuanKunci',
    accountLabelPlaceholderKey: 'penyedia.presetOpenAIPlaceholderLabelAkun',
    defaultPriority: 100,
    defaultWeight: 100,
    highlightModels: ['gpt-4o', 'gpt-4o-mini', 'o3-mini', 'o1'],
    authLoginType: 'console_token',
    authLoginUrl: 'https://platform.openai.com/api-keys',
    authLoginLabelKey: 'penyedia.presetOpenAILabelMasuk',
    authInstructionsKey: 'penyedia.presetOpenAIPetunjuk',
    authFallbackHintKey: 'penyedia.presetOpenAIPetunjukCadangan',
  },
  // 2. Anthropic
  {
    id: 'anthropic',
    name: 'anthropic-main',
    displayName: 'Anthropic',
    kind: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    tagKey: 'penyedia.presetAnthropicTag',
    descriptionKey: 'penyedia.presetAnthropicDeskripsi',
    color: '#D97706',
    bgColor: 'rgba(217, 119, 6, 0.12)',
    borderColor: 'rgba(217, 119, 6, 0.35)',
    apiKeyPlaceholderKey: 'penyedia.presetAnthropicPlaceholderKunci',
    apiKeyHelpKey: 'penyedia.presetAnthropicBantuanKunci',
    accountLabelPlaceholderKey: 'penyedia.presetAnthropicPlaceholderLabelAkun',
    defaultPriority: 100,
    defaultWeight: 100,
    highlightModels: ['claude-3-7-sonnet', 'claude-3-5-sonnet', 'claude-3-5-haiku'],
    authLoginType: 'console_token',
    authLoginUrl: 'https://console.anthropic.com/settings/keys',
    authLoginLabelKey: 'penyedia.presetAnthropicLabelMasuk',
    authInstructionsKey: 'penyedia.presetAnthropicPetunjuk',
    authFallbackHintKey: 'penyedia.presetAnthropicPetunjukCadangan',
  },
  // 3. Google Gemini
  {
    id: 'google',
    name: 'google-gemini',
    displayName: 'Google Gemini',
    kind: 'google',
    baseUrl: 'https://generativelanguage.googleapis.com',
    tagKey: 'penyedia.presetGoogleTag',
    descriptionKey: 'penyedia.presetGoogleDeskripsi',
    color: '#3B82F6',
    bgColor: 'rgba(59, 130, 246, 0.12)',
    borderColor: 'rgba(59, 130, 246, 0.35)',
    apiKeyPlaceholderKey: 'penyedia.presetGooglePlaceholderKunci',
    apiKeyHelpKey: 'penyedia.presetGoogleBantuanKunci',
    accountLabelPlaceholderKey: 'penyedia.presetGooglePlaceholderLabelAkun',
    defaultPriority: 100,
    defaultWeight: 100,
    highlightModels: ['gemini-2.5-pro', 'gemini-2.0-flash', 'gemini-1.5-pro'],
    authLoginType: 'console_token',
    authLoginUrl: 'https://aistudio.google.com/app/apikey',
    authLoginLabelKey: 'penyedia.presetGoogleLabelMasuk',
    authInstructionsKey: 'penyedia.presetGooglePetunjuk',
    authFallbackHintKey: 'penyedia.presetGooglePetunjukCadangan',
  },
  // 4. Google Antigravity (DeepMind Agentic Platform)
  {
    id: 'antigravity',
    name: 'antigravity-deepmind',
    displayName: 'Google Antigravity',
    kind: 'google',
    baseUrl: 'https://daily-cloudcode-pa.googleapis.com',
    tagKey: 'penyedia.presetAntigravityTag',
    descriptionKey: 'penyedia.presetAntigravityDeskripsi',
    color: '#8B5CF6',
    bgColor: 'rgba(139, 92, 246, 0.12)',
    borderColor: 'rgba(139, 92, 246, 0.35)',
    apiKeyPlaceholderKey: 'penyedia.presetAntigravityPlaceholderKunci',
    apiKeyHelpKey: 'penyedia.presetAntigravityBantuanKunci',
    defaultPriority: 95,
    defaultWeight: 100,
    highlightModels: ['gemini-3-flash', 'gemini-pro-agent', 'claude-sonnet-4-6', 'gemini-3.6-flash-high'],
    authLoginType: 'oauth_fallback',
    authLoginUrl: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=1071006060591-tmhssin2h21lcre235vtolojh4g403ep.apps.googleusercontent.com&redirect_uri=http://localhost:4567&response_type=code&scope=https://www.googleapis.com/auth/cloud-platform%20https://www.googleapis.com/auth/userinfo.email%20https://www.googleapis.com/auth/userinfo.profile%20openid&access_type=offline&prompt=consent',
    authLoginLabelKey: 'penyedia.presetAntigravityLabelMasuk',
    authInstructionsKey: 'penyedia.presetAntigravityPetunjuk',
    authFallbackHintKey: 'penyedia.presetAntigravityPetunjukCadangan',
  },
  // 5. Cerebras (Ultra-Fast Wafer Scale)
  {
    id: 'cerebras',
    name: 'cerebras-fast',
    displayName: 'Cerebras',
    kind: 'openai_compatible',
    baseUrl: 'https://api.cerebras.ai/v1',
    tagKey: 'penyedia.presetCerebrasTag',
    descriptionKey: 'penyedia.presetCerebrasDeskripsi',
    color: '#FF6B00',
    bgColor: 'rgba(255, 107, 0, 0.12)',
    borderColor: 'rgba(255, 107, 0, 0.35)',
    apiKeyPlaceholderKey: 'penyedia.presetCerebrasPlaceholderKunci',
    apiKeyHelpKey: 'penyedia.presetCerebrasBantuanKunci',
    accountLabelPlaceholderKey: 'penyedia.presetCerebrasPlaceholderLabelAkun',
    defaultPriority: 98,
    defaultWeight: 100,
    highlightModels: ['llama-3.3-70b', 'llama-3.1-8b', 'deepseek-r1-distill-llama-70b'],
    authLoginType: 'console_token',
    authLoginUrl: 'https://cloud.cerebras.ai/platform',
    authLoginLabelKey: 'penyedia.presetCerebrasLabelMasuk',
    authInstructionsKey: 'penyedia.presetCerebrasPetunjuk',
    authFallbackHintKey: 'penyedia.presetCerebrasPetunjukCadangan',
  },
  // 5. SambaNova (RDU 405B / 70B)
  {
    id: 'sambanova',
    name: 'sambanova-rdu',
    displayName: 'SambaNova',
    kind: 'openai_compatible',
    baseUrl: 'https://api.sambanova.ai/v1',
    tagKey: 'penyedia.presetSambaNovaTag',
    descriptionKey: 'penyedia.presetSambaNovaDeskripsi',
    color: '#E11D48',
    bgColor: 'rgba(225, 29, 72, 0.12)',
    borderColor: 'rgba(225, 29, 72, 0.35)',
    apiKeyPlaceholderKey: 'penyedia.presetSambaNovaPlaceholderKunci',
    apiKeyHelpKey: 'penyedia.presetSambaNovaBantuanKunci',
    defaultPriority: 96,
    defaultWeight: 100,
    highlightModels: ['Meta-Llama-3.1-405B-Instruct', 'Meta-Llama-3.3-70B-Instruct', 'DeepSeek-R1'],
    authLoginType: 'console_token',
    authLoginUrl: 'https://cloud.sambanova.ai/apis',
    authLoginLabelKey: 'penyedia.presetSambaNovaLabelMasuk',
    authInstructionsKey: 'penyedia.presetSambaNovaPetunjuk',
    authFallbackHintKey: 'penyedia.presetSambaNovaPetunjukCadangan',
  },
  // 6. Fireworks AI
  {
    id: 'fireworks',
    name: 'fireworks-main',
    displayName: 'Fireworks AI',
    kind: 'openai_compatible',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    tagKey: 'penyedia.presetFireworksTag',
    descriptionKey: 'penyedia.presetFireworksDeskripsi',
    color: '#8B5CF6',
    bgColor: 'rgba(139, 92, 246, 0.12)',
    borderColor: 'rgba(139, 92, 246, 0.35)',
    apiKeyPlaceholderKey: 'penyedia.presetFireworksPlaceholderKunci',
    apiKeyHelpKey: 'penyedia.presetFireworksBantuanKunci',
    defaultPriority: 95,
    defaultWeight: 100,
    highlightModels: ['accounts/fireworks/models/deepseek-r1', 'accounts/fireworks/models/qwen2p5-coder-32b-instruct'],
    authLoginType: 'console_token',
    authLoginUrl: 'https://fireworks.ai/account/api-keys',
    authLoginLabelKey: 'penyedia.presetFireworksLabelMasuk',
    authInstructionsKey: 'penyedia.presetFireworksPetunjuk',
    authFallbackHintKey: 'penyedia.presetFireworksPetunjukCadangan',
  },
  // 7. Alibaba Qwen (DashScope)
  {
    id: 'qwen',
    name: 'qwen-dashscope',
    displayName: 'Alibaba Qwen',
    kind: 'openai_compatible',
    baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    tagKey: 'penyedia.presetQwenTag',
    descriptionKey: 'penyedia.presetQwenDeskripsi',
    color: '#FF6A00',
    bgColor: 'rgba(255, 106, 0, 0.12)',
    borderColor: 'rgba(255, 106, 0, 0.35)',
    apiKeyPlaceholderKey: 'penyedia.presetQwenPlaceholderKunci',
    apiKeyHelpKey: 'penyedia.presetQwenBantuanKunci',
    defaultPriority: 94,
    defaultWeight: 100,
    highlightModels: ['qwen2.5-coder-32b-instruct', 'qwen-max', 'qwen-plus'],
    authLoginType: 'console_token',
    authLoginUrl: 'https://dashscope.console.aliyun.com/apiKey',
    authLoginLabelKey: 'penyedia.presetQwenLabelMasuk',
    authInstructionsKey: 'penyedia.presetQwenPetunjuk',
    authFallbackHintKey: 'penyedia.presetQwenPetunjukCadangan',
  },
  // 8. SiliconFlow (SiliconCloud)
  {
    id: 'siliconflow',
    name: 'siliconflow-main',
    displayName: 'SiliconFlow',
    kind: 'openai_compatible',
    baseUrl: 'https://api.siliconflow.cn/v1',
    tagKey: 'penyedia.presetSiliconFlowTag',
    descriptionKey: 'penyedia.presetSiliconFlowDeskripsi',
    color: '#0EA5E9',
    bgColor: 'rgba(14, 165, 233, 0.12)',
    borderColor: 'rgba(14, 165, 233, 0.35)',
    apiKeyPlaceholderKey: 'penyedia.presetSiliconFlowPlaceholderKunci',
    apiKeyHelpKey: 'penyedia.presetSiliconFlowBantuanKunci',
    defaultPriority: 92,
    defaultWeight: 100,
    highlightModels: ['deepseek-ai/DeepSeek-R1', 'deepseek-ai/DeepSeek-V3', 'Qwen/Qwen2.5-72B-Instruct'],
    authLoginType: 'console_token',
    authLoginUrl: 'https://cloud.siliconflow.cn/account/ak',
    authLoginLabelKey: 'penyedia.presetSiliconFlowLabelMasuk',
    authInstructionsKey: 'penyedia.presetSiliconFlowPetunjuk',
    authFallbackHintKey: 'penyedia.presetSiliconFlowPetunjukCadangan',
  },
  // 9. DeepSeek
  {
    id: 'deepseek',
    name: 'deepseek-main',
    displayName: 'DeepSeek',
    kind: 'openai_compatible',
    baseUrl: 'https://api.deepseek.com',
    tagKey: 'penyedia.presetDeepSeekTag',
    descriptionKey: 'penyedia.presetDeepSeekDeskripsi',
    color: '#06B6D4',
    bgColor: 'rgba(6, 182, 212, 0.12)',
    borderColor: 'rgba(6, 182, 212, 0.35)',
    apiKeyPlaceholderKey: 'penyedia.presetDeepSeekPlaceholderKunci',
    apiKeyHelpKey: 'penyedia.presetDeepSeekBantuanKunci',
    accountLabelPlaceholderKey: 'penyedia.presetDeepSeekPlaceholderLabelAkun',
    defaultPriority: 90,
    defaultWeight: 100,
    highlightModels: ['deepseek-chat', 'deepseek-reasoner'],
    authLoginType: 'console_token',
    authLoginUrl: 'https://platform.deepseek.com/api_keys',
    authLoginLabelKey: 'penyedia.presetDeepSeekLabelMasuk',
    authInstructionsKey: 'penyedia.presetDeepSeekPetunjuk',
    authFallbackHintKey: 'penyedia.presetDeepSeekPetunjukCadangan',
  },
  // 10. Groq
  {
    id: 'groq',
    name: 'groq-fast',
    displayName: 'Groq LPU',
    kind: 'openai_compatible',
    baseUrl: 'https://api.groq.com/openai/v1',
    tagKey: 'penyedia.presetGroqTag',
    descriptionKey: 'penyedia.presetGroqDeskripsi',
    color: '#F97316',
    bgColor: 'rgba(249, 115, 22, 0.12)',
    borderColor: 'rgba(249, 115, 22, 0.35)',
    apiKeyPlaceholderKey: 'penyedia.presetGroqPlaceholderKunci',
    apiKeyHelpKey: 'penyedia.presetGroqBantuanKunci',
    defaultPriority: 95,
    defaultWeight: 100,
    highlightModels: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'deepseek-r1-distill-llama-70b'],
    authLoginType: 'console_token',
    authLoginUrl: 'https://console.groq.com/keys',
    authLoginLabelKey: 'penyedia.presetGroqLabelMasuk',
    authInstructionsKey: 'penyedia.presetGroqPetunjuk',
    authFallbackHintKey: 'penyedia.presetGroqPetunjukCadangan',
  },
  // 11. Hugging Face (User Access Token konsol)
  {
    id: 'huggingface',
    name: 'huggingface-hub',
    displayName: 'Hugging Face',
    kind: 'openai_compatible',
    baseUrl: 'https://api-inference.huggingface.co/v1',
    tagKey: 'penyedia.presetHuggingFaceTag',
    descriptionKey: 'penyedia.presetHuggingFaceDeskripsi',
    color: '#FFD21E',
    bgColor: 'rgba(255, 210, 30, 0.12)',
    borderColor: 'rgba(255, 210, 30, 0.35)',
    apiKeyPlaceholderKey: 'penyedia.presetHuggingFacePlaceholderKunci',
    apiKeyHelpKey: 'penyedia.presetHuggingFaceBantuanKunci',
    defaultPriority: 85,
    defaultWeight: 100,
    highlightModels: ['meta-llama/Llama-3.3-70B-Instruct', 'deepseek-ai/DeepSeek-R1'],
    authLoginType: 'console_token',
    authLoginUrl: 'https://huggingface.co/settings/tokens',
    authLoginLabelKey: 'penyedia.presetHuggingFaceLabelMasuk',
    authInstructionsKey: 'penyedia.presetHuggingFacePetunjuk',
    authFallbackHintKey: 'penyedia.presetHuggingFacePetunjukCadangan',
  },
  // 12. Cloudflare Workers AI
  {
    id: 'cloudflare',
    name: 'cloudflare-ai',
    displayName: 'Cloudflare AI',
    kind: 'openai_compatible',
    baseUrl: 'https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1',
    tagKey: 'penyedia.presetCloudflareTag',
    descriptionKey: 'penyedia.presetCloudflareDeskripsi',
    color: '#F48120',
    bgColor: 'rgba(244, 129, 32, 0.12)',
    borderColor: 'rgba(244, 129, 32, 0.35)',
    apiKeyPlaceholderKey: 'penyedia.presetCloudflarePlaceholderKunci',
    apiKeyHelpKey: 'penyedia.presetCloudflareBantuanKunci',
    defaultPriority: 85,
    defaultWeight: 100,
    highlightModels: ['@cf/meta/llama-3.3-70b-instruct', '@cf/deepseek-ai/deepseek-r1-distill-qwen-32b'],
    authLoginType: 'console_token',
    authLoginUrl: 'https://dash.cloudflare.com/profile/api-tokens',
    authLoginLabelKey: 'penyedia.presetCloudflareLabelMasuk',
    authInstructionsKey: 'penyedia.presetCloudflarePetunjuk',
    authFallbackHintKey: 'penyedia.presetCloudflarePetunjukCadangan',
  },
  // 13. OpenRouter
  {
    id: 'openrouter',
    name: 'openrouter-hub',
    displayName: 'OpenRouter',
    kind: 'openai_compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    tagKey: 'penyedia.presetOpenRouterTag',
    descriptionKey: 'penyedia.presetOpenRouterDeskripsi',
    color: '#0070E0',
    bgColor: 'rgba(99, 102, 241, 0.12)',
    borderColor: 'rgba(99, 102, 241, 0.35)',
    apiKeyPlaceholderKey: 'penyedia.presetOpenRouterPlaceholderKunci',
    apiKeyHelpKey: 'penyedia.presetOpenRouterBantuanKunci',
    defaultPriority: 85,
    defaultWeight: 100,
    highlightModels: ['anthropic/claude-3.7-sonnet', 'openai/gpt-4o', 'deepseek/deepseek-r1'],
    authLoginType: 'console_token',
    authLoginUrl: 'https://openrouter.ai/keys',
    authLoginLabelKey: 'penyedia.presetOpenRouterLabelMasuk',
    authInstructionsKey: 'penyedia.presetOpenRouterPetunjuk',
    authFallbackHintKey: 'penyedia.presetOpenRouterPetunjukCadangan',
  },
  // 14. Mistral AI
  {
    id: 'mistral',
    name: 'mistral-main',
    displayName: 'Mistral AI',
    kind: 'openai_compatible',
    baseUrl: 'https://api.mistral.ai/v1',
    tagKey: 'penyedia.presetMistralTag',
    descriptionKey: 'penyedia.presetMistralDeskripsi',
    color: '#EC4899',
    bgColor: 'rgba(236, 72, 153, 0.12)',
    borderColor: 'rgba(236, 72, 153, 0.35)',
    apiKeyPlaceholderKey: 'penyedia.presetMistralPlaceholderKunci',
    apiKeyHelpKey: 'penyedia.presetMistralBantuanKunci',
    defaultPriority: 85,
    defaultWeight: 100,
    highlightModels: ['mistral-large-latest', 'codestral-latest', 'mistral-small-latest'],
    authLoginType: 'console_token',
    authLoginUrl: 'https://console.mistral.ai/api-keys',
    authLoginLabelKey: 'penyedia.presetMistralLabelMasuk',
    authInstructionsKey: 'penyedia.presetMistralPetunjuk',
    authFallbackHintKey: 'penyedia.presetMistralPetunjukCadangan',
  },
  // 15. Novita AI
  {
    id: 'novita',
    name: 'novita-ai',
    displayName: 'Novita AI',
    kind: 'openai_compatible',
    baseUrl: 'https://api.novita.ai/v3/openai',
    tagKey: 'penyedia.presetNovitaTag',
    descriptionKey: 'penyedia.presetNovitaDeskripsi',
    color: '#059669',
    bgColor: 'rgba(5, 150, 105, 0.12)',
    borderColor: 'rgba(5, 150, 105, 0.35)',
    apiKeyPlaceholderKey: 'penyedia.presetNovitaPlaceholderKunci',
    apiKeyHelpKey: 'penyedia.presetNovitaBantuanKunci',
    defaultPriority: 85,
    defaultWeight: 100,
    highlightModels: ['deepseek/deepseek-r1', 'meta-llama/llama-3.3-70b-instruct'],
    authLoginType: 'console_token',
    authLoginUrl: 'https://novita.ai/settings/key-management',
    authLoginLabelKey: 'penyedia.presetNovitaLabelMasuk',
    authInstructionsKey: 'penyedia.presetNovitaPetunjuk',
    authFallbackHintKey: 'penyedia.presetNovitaPetunjukCadangan',
  },
  // 16. Together AI
  {
    id: 'together',
    name: 'together-ai',
    displayName: 'Together AI',
    kind: 'openai_compatible',
    baseUrl: 'https://api.together.xyz/v1',
    tagKey: 'penyedia.presetTogetherTag',
    descriptionKey: 'penyedia.presetTogetherDeskripsi',
    color: '#14B8A6',
    bgColor: 'rgba(20, 184, 166, 0.12)',
    borderColor: 'rgba(20, 184, 166, 0.35)',
    apiKeyPlaceholderKey: 'penyedia.presetTogetherPlaceholderKunci',
    apiKeyHelpKey: 'penyedia.presetTogetherBantuanKunci',
    defaultPriority: 80,
    defaultWeight: 100,
    highlightModels: ['meta-llama/Llama-3.3-70B-Instruct-Turbo', 'Qwen/Qwen2.5-72B-Instruct-Turbo'],
    authLoginType: 'console_token',
    authLoginUrl: 'https://api.together.ai/settings/api-keys',
    authLoginLabelKey: 'penyedia.presetTogetherLabelMasuk',
    authInstructionsKey: 'penyedia.presetTogetherPetunjuk',
    authFallbackHintKey: 'penyedia.presetTogetherPetunjukCadangan',
  },
  // 17. Perplexity AI
  {
    id: 'perplexity',
    name: 'perplexity-ai',
    displayName: 'Perplexity AI',
    kind: 'openai_compatible',
    baseUrl: 'https://api.perplexity.ai',
    tagKey: 'penyedia.presetPerplexityTag',
    descriptionKey: 'penyedia.presetPerplexityDeskripsi',
    color: '#0284C7',
    bgColor: 'rgba(2, 132, 199, 0.12)',
    borderColor: 'rgba(2, 132, 199, 0.35)',
    apiKeyPlaceholderKey: 'penyedia.presetPerplexityPlaceholderKunci',
    apiKeyHelpKey: 'penyedia.presetPerplexityBantuanKunci',
    defaultPriority: 80,
    defaultWeight: 100,
    highlightModels: ['sonar-pro', 'sonar', 'sonar-reasoning'],
    authLoginType: 'console_token',
    authLoginUrl: 'https://www.perplexity.ai/settings/api',
    authLoginLabelKey: 'penyedia.presetPerplexityLabelMasuk',
    authInstructionsKey: 'penyedia.presetPerplexityPetunjuk',
    authFallbackHintKey: 'penyedia.presetPerplexityPetunjukCadangan',
  },
  // 18. xAI (Grok)
  {
    id: 'xai',
    name: 'xai-grok',
    displayName: 'xAI Grok',
    kind: 'openai_compatible',
    baseUrl: 'https://api.x.ai/v1',
    tagKey: 'penyedia.presetXaiTag',
    descriptionKey: 'penyedia.presetXaiDeskripsi',
    color: '#E2E8F0',
    bgColor: 'rgba(226, 232, 240, 0.12)',
    borderColor: 'rgba(226, 232, 240, 0.35)',
    apiKeyPlaceholderKey: 'penyedia.presetXaiPlaceholderKunci',
    apiKeyHelpKey: 'penyedia.presetXaiBantuanKunci',
    defaultPriority: 80,
    defaultWeight: 100,
    highlightModels: ['grok-2', 'grok-2-mini'],
    authLoginType: 'console_token',
    authLoginUrl: 'https://console.x.ai',
    authLoginLabelKey: 'penyedia.presetXaiLabelMasuk',
    authInstructionsKey: 'penyedia.presetXaiPetunjuk',
    authFallbackHintKey: 'penyedia.presetXaiPetunjukCadangan',
  },
  // 19. Cohere
  {
    id: 'cohere',
    name: 'cohere-ai',
    displayName: 'Cohere',
    kind: 'openai_compatible',
    baseUrl: 'https://api.cohere.ai/v1',
    tagKey: 'penyedia.presetCohereTag',
    descriptionKey: 'penyedia.presetCohereDeskripsi',
    color: '#10B981',
    bgColor: 'rgba(16, 185, 129, 0.12)',
    borderColor: 'rgba(16, 185, 129, 0.35)',
    apiKeyPlaceholderKey: 'penyedia.presetCoherePlaceholderKunci',
    apiKeyHelpKey: 'penyedia.presetCohereBantuanKunci',
    defaultPriority: 75,
    defaultWeight: 100,
    highlightModels: ['command-r-plus', 'command-r'],
    authLoginType: 'console_token',
    authLoginUrl: 'https://dashboard.cohere.com/api-keys',
    authLoginLabelKey: 'penyedia.presetCohereLabelMasuk',
    authInstructionsKey: 'penyedia.presetCoherePetunjuk',
    authFallbackHintKey: 'penyedia.presetCoherePetunjukCadangan',
  },
  // 20. Azure OpenAI
  {
    id: 'azure',
    name: 'azure-openai',
    displayName: 'Azure OpenAI',
    kind: 'openai',
    baseUrl: 'https://RESOURCE.openai.azure.com/openai/deployments/DEPLOYMENT',
    tagKey: 'penyedia.presetAzureTag',
    descriptionKey: 'penyedia.presetAzureDeskripsi',
    color: '#0078D4',
    bgColor: 'rgba(0, 120, 212, 0.12)',
    borderColor: 'rgba(0, 120, 212, 0.35)',
    apiKeyPlaceholderKey: 'penyedia.presetAzurePlaceholderKunci',
    apiKeyHelpKey: 'penyedia.presetAzureBantuanKunci',
    defaultPriority: 90,
    defaultWeight: 100,
    highlightModels: ['gpt-4o', 'gpt-4o-mini'],
    authLoginType: 'console_token',
    authLoginUrl: 'https://portal.azure.com',
    authLoginLabelKey: 'penyedia.presetAzureLabelMasuk',
    authInstructionsKey: 'penyedia.presetAzurePetunjuk',
    authFallbackHintKey: 'penyedia.presetAzurePetunjukCadangan',
  },
  // 21. Ollama Local
  {
    id: 'ollama',
    name: 'ollama-local',
    displayName: 'Ollama Local',
    kind: 'openai_compatible',
    baseUrl: 'http://localhost:11434',
    tagKey: 'penyedia.presetOllamaTag',
    descriptionKey: 'penyedia.presetOllamaDeskripsi',
    color: '#A855F7',
    bgColor: 'rgba(168, 85, 247, 0.12)',
    borderColor: 'rgba(168, 85, 247, 0.35)',
    apiKeyPlaceholderKey: 'penyedia.presetOllamaPlaceholderKunci',
    apiKeyHelpKey: 'penyedia.presetOllamaBantuanKunci',
    defaultPriority: 80,
    defaultWeight: 100,
    highlightModels: ['llama3.2:latest', 'qwen2.5-coder:latest', 'deepseek-r1:8b'],
    authLoginType: 'local_socket',
    authInstructionsKey: 'penyedia.presetOllamaPetunjuk',
    authFallbackHintKey: 'penyedia.presetOllamaPetunjukCadangan',
  },
  // 22. LM Studio
  {
    id: 'lmstudio',
    name: 'lmstudio-local',
    displayName: 'LM Studio',
    kind: 'openai_compatible',
    baseUrl: 'http://localhost:1234/v1',
    tagKey: 'penyedia.presetLmStudioTag',
    descriptionKey: 'penyedia.presetLmStudioDeskripsi',
    color: '#38BDF8',
    bgColor: 'rgba(56, 189, 248, 0.12)',
    borderColor: 'rgba(56, 189, 248, 0.35)',
    apiKeyPlaceholderKey: 'penyedia.presetLmStudioPlaceholderKunci',
    apiKeyHelpKey: 'penyedia.presetLmStudioBantuanKunci',
    defaultPriority: 80,
    defaultWeight: 100,
    highlightModels: ['local-model'],
    authLoginType: 'local_socket',
    authInstructionsKey: 'penyedia.presetLmStudioPetunjuk',
    authFallbackHintKey: 'penyedia.presetLmStudioPetunjukCadangan',
  },
  // 23. vLLM Engine
  {
    id: 'vllm',
    name: 'vllm-server',
    displayName: 'vLLM Engine',
    kind: 'openai_compatible',
    baseUrl: 'http://localhost:8000/v1',
    tagKey: 'penyedia.presetVllmTag',
    descriptionKey: 'penyedia.presetVllmDeskripsi',
    color: '#10B981',
    bgColor: 'rgba(16, 185, 129, 0.12)',
    borderColor: 'rgba(16, 185, 129, 0.35)',
    apiKeyPlaceholderKey: 'penyedia.presetVllmPlaceholderKunci',
    apiKeyHelpKey: 'penyedia.presetVllmBantuanKunci',
    defaultPriority: 80,
    defaultWeight: 100,
    highlightModels: ['vllm-model'],
    authLoginType: 'local_socket',
    authInstructionsKey: 'penyedia.presetVllmPetunjuk',
    authFallbackHintKey: 'penyedia.presetVllmPetunjukCadangan',
  },
];

// ==========================================
// SVG Vector Icons for all Known AI Providers
// ==========================================

const OpenAIIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M12 2a10 10 0 0 1 10 10c0 5.523-4.477 10-10 10S2 17.523 2 12 6.477 2 12 2z" />
    <path d="M12 6v6l4.5 2.5" />
    <path d="M8 10l4 2-4 2" />
  </svg>
);

const AnthropicIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M13.8 3h3.4L24 21h-3.6l-1.9-5.1H9.5L7.6 21H4L11.2 3h2.6zm2.4 10.2L12.6 6.8 9.8 13.2h6.4z" />
  </svg>
);

const GoogleGeminiIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M12 0C12 6.627 6.627 12 0 12c6.627 0 12 5.373 12 12 0-6.627 5.373-12 12-12-6.627 0-12-5.373-12-12z" />
  </svg>
);

const CerebrasIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <rect x="3" y="3" width="18" height="18" rx="3" fill="none" stroke="currentColor" strokeWidth="2" />
    <circle cx="12" cy="12" r="4" />
    <path d="M12 3v3m0 12v3M3 12h3m12 0h3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

const SambaNovaIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M12 2L2 7l10 5 10-5-10-5zm0 9l-8-4v8l8 4 8-4v-8l-8 4z" />
  </svg>
);

const FireworksIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M12 2v4m0 12v4M4.93 4.93l2.83 2.83m8.48 8.48l2.83 2.83M2 12h4m12 0h4M4.93 19.07l2.83-2.83m8.48-8.48l2.83-2.83" />
    <circle cx="12" cy="12" r="3" fill="currentColor" />
  </svg>
);

const QwenIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M12 2a10 10 0 0 0-8.94 14.5L2 22l5.5-1.06A10 10 0 1 0 12 2zm1 14h-2v-2h2v2zm0-4h-2V7h2v5z" />
  </svg>
);

const SiliconFlowIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
    <path d="M5 22h14" />
  </svg>
);

const HuggingFaceIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm-3 8a1.5 1.5 0 1 1 1.5-1.5A1.5 1.5 0 0 1 9 10zm6 0a1.5 1.5 0 1 1 1.5-1.5A1.5 1.5 0 0 1 15 10zm-3 7a5 5 0 0 1-4.24-2.35.75.75 0 1 1 1.28-.78 3.5 3.5 0 0 0 5.92 0 .75.75 0 1 1 1.28.78A5 5 0 0 1 12 17z" />
  </svg>
);

const CloudflareIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96z" />
  </svg>
);

const NovitaIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M12 2L2 7v10l10 5 10-5V7L12 2zm0 2.8l7.5 3.75L12 12.3 4.5 8.55 12 4.8zM4 10.25l7 3.5v7l-7-3.5v-7zm9 10.5v-7l7-3.5v7l-7 3.5z" />
  </svg>
);

const LMStudioIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <rect x="2" y="3" width="20" height="14" rx="2" />
    <line x1="8" y1="21" x2="16" y2="21" />
    <line x1="12" y1="17" x2="12" y2="21" />
    <path d="M7 8l3 3-3 3" />
    <line x1="12" y1="14" x2="16" y2="14" />
  </svg>
);

const VLLMIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z" />
    <path d="M12 15l-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z" />
    <path d="M9 12H4s.55-3.03 2-4.5c1.62-1.63 5-2 5-2" />
    <path d="M12 15v5s3.03-.55 4.5-2c1.63-1.62 2-5 2-5" />
  </svg>
);

const DeepSeekIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M2.5 14.5c1.5-4 5.5-7 10-7 4 0 7.5 2 9.5 5-2 1-4.5 1.5-7 1.5-4.5 0-8.5-1.5-12.5.5zm19.5 2c-3 3-7.5 4.5-12 4.5-3 0-5.5-1-7.5-2.5 4-1 8.5-.5 12.5-1.5 2.5-.5 5-1 7-.5z" />
    <circle cx="15.5" cy="10.5" r="1.5" />
  </svg>
);

const GroqIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
  </svg>
);

const OllamaIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M9 3c-1.1 0-2 .9-2 2v2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-2V5a2 2 0 0 0-2-2H9zm0 2h6v2H9V5zm-2 6a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zm10 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zm-5 4a3 3 0 0 1 3 2H9a3 3 0 0 1 3-2z" />
  </svg>
);

const MistralIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <rect x="2" y="3" width="4" height="4" />
    <rect x="18" y="3" width="4" height="4" />
    <rect x="2" y="8" width="8" height="4" />
    <rect x="14" y="8" width="8" height="4" />
    <rect x="2" y="13" width="20" height="4" />
    <rect x="6" y="18" width="4" height="4" />
    <rect x="14" y="18" width="4" height="4" />
  </svg>
);

const OpenRouterIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <circle cx="6" cy="6" r="3" />
    <circle cx="18" cy="18" r="3" />
    <path d="M9 6h6a3 3 0 0 1 3 3v6" />
    <path d="M6 9v6a3 3 0 0 0 3 3h6" />
  </svg>
);

const PerplexityIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <line x1="12" y1="2" x2="12" y2="22" />
    <line x1="2" y1="12" x2="22" y2="12" />
    <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
    <line x1="19.07" y1="4.93" x2="4.93" y2="19.07" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

const TogetherAIIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <circle cx="8" cy="12" r="5" />
    <circle cx="16" cy="12" r="5" />
  </svg>
);

const XAIIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
);

const CohereIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <circle cx="8" cy="8" r="4" />
    <circle cx="16" cy="12" r="5" />
    <circle cx="9" cy="17" r="3" />
  </svg>
);

const AzureIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M13.05 4.24l-4.5 7.82 5.4 6.74H6.26l-3.3 4.2h14.54l-4.45-18.76z" />
    <path d="M15.48 7.37L10.3 16.3h7.32l-2.14-8.93z" />
  </svg>
);

const CustomProviderIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
  >
    <rect x="4" y="4" width="16" height="16" rx="3.5" stroke="currentColor" strokeWidth="1.8" />
    <rect x="8.5" y="8.5" width="7" height="7" rx="1.5" fill="currentColor" fillOpacity="0.25" stroke="currentColor" strokeWidth="1.5" />
    <path d="M9 1v3M15 1v3M9 20v3M15 20v3M1 9h3M1 15h3M20 9h3M20 15h3" strokeWidth="1.8" />
    <circle cx="12" cy="12" r="1" fill="currentColor" />
  </svg>
);

const AntigravityIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
  >
    {/* Inti partikel agen gravitational */}
    <circle cx="12" cy="12" r="2.5" fill="currentColor" />
    {/* Cincin orbit gravitasi ganda bersilangan */}
    <ellipse cx="12" cy="12" rx="9" ry="4.5" transform="rotate(-30 12 12)" />
    <ellipse cx="12" cy="12" rx="9" ry="4.5" transform="rotate(30 12 12)" />
    {/* Pulsar ascensi anti-gravitasi kutub atas & bawah */}
    <circle cx="12" cy="3" r="1" fill="currentColor" />
    <circle cx="12" cy="21" r="1" fill="currentColor" />
  </svg>
);

// Helper for dynamic provider icon selection
export const ProviderBrandIcon: React.FC<{
  providerIdOrKind: string;
  name?: string;
  className?: string;
  isCustom?: boolean;
}> = ({ providerIdOrKind, name = '', className = 'w-5 h-5', isCustom }) => {
  if (isCustom) {
    return <CustomProviderIcon className={className} />;
  }

  const query = `${providerIdOrKind} ${name}`.toLowerCase();

  // B-1517 O-4: alias pendek ('agy', 'hf') hanya boleh cocok
  // sebagai TOKEN utuh — terpisah spasi/tanda hubung/dll. — bukan
  // substring di tengah kata lain: "chfinance" mengandung "hf"
  // dan "agya" mengandung "agy", tetapi keduanya bukan Hugging
  // Face / Antigravity dan tidak boleh meminjam ikon mereknya.
  const tokenQuery = query.split(/[^a-z0-9]+/).filter(Boolean);
  const punyaToken = (token: string) => tokenQuery.includes(token);

  if (query.includes('custom') || query.includes('manual')) {
    return <CustomProviderIcon className={className} />;
  }
  if (query.includes('antigravity') || punyaToken('agy')) {
    return <AntigravityIcon className={className} />;
  }
  if (query.includes('anthropic') || query.includes('claude')) {
    return <AnthropicIcon className={className} />;
  }
  if (query.includes('gemini') || query.includes('google')) {
    return <GoogleGeminiIcon className={className} />;
  }
  if (query.includes('cerebras')) {
    return <CerebrasIcon className={className} />;
  }
  if (query.includes('sambanova')) {
    return <SambaNovaIcon className={className} />;
  }
  if (query.includes('fireworks')) {
    return <FireworksIcon className={className} />;
  }
  if (query.includes('qwen') || query.includes('dashscope') || query.includes('alibaba')) {
    return <QwenIcon className={className} />;
  }
  if (query.includes('siliconflow') || query.includes('siliconcloud')) {
    return <SiliconFlowIcon className={className} />;
  }
  if (query.includes('huggingface') || punyaToken('hf')) {
    return <HuggingFaceIcon className={className} />;
  }
  if (query.includes('cloudflare')) {
    return <CloudflareIcon className={className} />;
  }
  if (query.includes('novita')) {
    return <NovitaIcon className={className} />;
  }
  if (query.includes('lmstudio') || query.includes('lm-studio')) {
    return <LMStudioIcon className={className} />;
  }
  if (query.includes('vllm')) {
    return <VLLMIcon className={className} />;
  }
  if (query.includes('deepseek')) {
    return <DeepSeekIcon className={className} />;
  }
  if (query.includes('groq')) {
    return <GroqIcon className={className} />;
  }
  if (query.includes('ollama')) {
    return <OllamaIcon className={className} />;
  }
  if (query.includes('openrouter')) {
    return <OpenRouterIcon className={className} />;
  }
  if (query.includes('mistral') || query.includes('codestral')) {
    return <MistralIcon className={className} />;
  }
  if (query.includes('together')) {
    return <TogetherAIIcon className={className} />;
  }
  if (query.includes('perplexity') || query.includes('sonar')) {
    return <PerplexityIcon className={className} />;
  }
  if (query.includes('xai') || query.includes('grok')) {
    return <XAIIcon className={className} />;
  }
  if (query.includes('cohere')) {
    return <CohereIcon className={className} />;
  }
  if (query.includes('azure')) {
    return <AzureIcon className={className} />;
  }
  if (
    query.includes('openai-main') ||
    name.toLowerCase().includes('openai') ||
    providerIdOrKind.toLowerCase() === 'openai'
  ) {
    return <OpenAIIcon className={className} />;
  }
  return <CustomProviderIcon className={className} />;
};

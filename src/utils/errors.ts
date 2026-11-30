import type { SDKAssistantMessageError } from '@anthropic-ai/claude-agent-sdk';
import { redactSecrets } from './redact.js';

export type ErrorCategory =
  | 'missing_api_key'
  | 'auth_invalid'
  | 'permission_org'
  | 'rate_limit'
  | 'overloaded'
  | 'credit_exhausted'
  | 'network'
  | 'subprocess'
  | 'unsupported_model'
  | 'permission_denied'
  | 'invalid_cwd'
  | 'sqlite'
  | 'unknown';

export interface FriendlyError {
  category: ErrorCategory;
  title: string;
  message: string;
  guidance: string[];
}

export const MISSING_API_KEY_POWERSHELL = [
  '[Environment]::SetEnvironmentVariable("ANTHROPIC_API_KEY", "YOUR_NEW_KEY", "User")',
  '$env:ANTHROPIC_API_KEY = [Environment]::GetEnvironmentVariable("ANTHROPIC_API_KEY", "User")',
].join('\n');

export function buildMissingApiKeyError(): FriendlyError {
  return {
    category: 'missing_api_key',
    title: 'ANTHROPIC_API_KEY topilmadi',
    message:
      'Process environment ichida ANTHROPIC_API_KEY mavjud emas. Dastur API kalitini hech qachon faylga yoki logga saqlamaydi.',
    guidance: [
      'Windows PowerShell’da quyidagi buyruqlar bilan User Environment o‘zgaruvchisini sozlang:',
      MISSING_API_KEY_POWERSHELL,
      'API kalit Ultra credit ulangan Console organization’dan yaratilgan bo‘lishi shart.',
      'Sozlagandan so‘ng yangi terminal yoki VS Code oynasini qayta oching.',
    ],
  };
}

/**
 * Maps an SDKAssistantMessageError or raw Error/status into a safe, user-friendly error.
 */
export function mapAgentError(
  err: unknown,
  sdkErrorCode?: SDKAssistantMessageError,
  apiStatus?: number | null,
): FriendlyError {
  const rawMessage = redactSecrets(
    err instanceof Error ? err.message : typeof err === 'string' ? err : 'Noma’lum xatolik yuz berdi.',
  );
  const lower = rawMessage.toLowerCase();

  // Check explicit credit/billing exhaustion first (never blame API key)
  if (
    sdkErrorCode === 'billing_error' ||
    lower.includes('credit balance') ||
    lower.includes('insufficient_quota') ||
    lower.includes('billing') ||
    lower.includes('credit')
  ) {
    return {
      category: 'credit_exhausted',
      title: 'API credit balansi tugagan yoki cheklangan',
      message:
        'So‘rov billing/credit sababli rad etildi. Bu API kalit noto‘g‘ri degani emas.',
      guidance: [
        'Console Billing sahifasida balans va limitlarni tekshiring: https://platform.claude.com/settings/billing',
        'Ultra promotional API credit qoldig‘i va amal qilish muddatini (expiry) tekshiring.',
        'API kalit aynan credit ulangan Console organization’ga tegishli ekanligiga ishonch hosil qiling.',
      ],
    };
  }

  // 401 Invalid API key
  if (
    apiStatus === 401 ||
    sdkErrorCode === 'authentication_failed' ||
    lower.includes('401') ||
    lower.includes('invalid x-api-key') ||
    lower.includes('authentication_error') ||
    lower.includes('unauthorized')
  ) {
    return {
      category: 'auth_invalid',
      title: 'Autentifikatsiya xatosi (401)',
      message:
        'Anthropic API kaliti qabul qilinmadi. Xavfsizlik uchun API kalit qiymati loglanmadi.',
      guidance: [
        'Anthropic Console’da API kalit faol ekanligini va to‘g‘ri linked organization’ga tegishli ekanligini tekshiring.',
        'Windows User environment’dagi ANTHROPIC_API_KEY qiymatini yangilab, terminal/VS Code’ni qayta oching.',
      ],
    };
  }

  // 403 Permission / Org error
  if (
    apiStatus === 403 ||
    sdkErrorCode === 'oauth_org_not_allowed' ||
    sdkErrorCode === 'account_on_hold' ||
    sdkErrorCode === 'verification_required' ||
    lower.includes('403') ||
    lower.includes('forbidden') ||
    lower.includes('organization')
  ) {
    return {
      category: 'permission_org',
      title: 'Ruxsat yoki Organization xatosi (403)',
      message: rawMessage,
      guidance: [
        'Console’da organization ruxsatlari va hisob holatini tekshiring.',
      ],
    };
  }

  // 429 Rate limit
  if (apiStatus === 429 || sdkErrorCode === 'rate_limit' || lower.includes('429') || lower.includes('rate limit')) {
    return {
      category: 'rate_limit',
      title: 'Rate limit oshib ketdi (429)',
      message: 'Juda ko‘p so‘rov yuborildi. Biroz kutib qayta urinib ko‘ring.',
      guidance: [
        'Bir necha soniya kutib so‘rovni qayta yuboring.',
        'Console’da tier rate limitlaringizni tekshiring.',
      ],
    };
  }

  // 529 Overloaded
  if (apiStatus === 529 || sdkErrorCode === 'overloaded' || lower.includes('529') || lower.includes('overloaded')) {
    return {
      category: 'overloaded',
      title: 'Anthropic serverlari band (529)',
      message: 'API vaqtincha yuqori yuklama ostida.',
      guidance: ['Qisqa tanaffusdan so‘ng qayta urinib ko‘ring yoki /model bilan boshqa model tanlang.'],
    };
  }

  // Unsupported model
  if (sdkErrorCode === 'model_not_found' || lower.includes('model_not_found') || lower.includes('not_found_error')) {
    return {
      category: 'unsupported_model',
      title: 'Model topilmadi yoki qo‘llab-quvvatlanmaydi',
      message: rawMessage,
      guidance: ['/model buyrug‘i orqali mavjud modellardan birini tanlang.'],
    };
  }

  // Network errors
  if (
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('enotfound') ||
    lower.includes('fetch failed') ||
    lower.includes('network')
  ) {
    return {
      category: 'network',
      title: 'Tarmoq ulanishida xatolik',
      message: rawMessage,
      guidance: ['Internet aloqasi, proxy yoki firewall sozlamalarini tekshiring.'],
    };
  }

  // Subprocess launch failure
  if (lower.includes('enoent') || lower.includes('spawn') || lower.includes('exited with code')) {
    return {
      category: 'subprocess',
      title: 'Agent SDK subprocess ishga tushmadi',
      message: rawMessage,
      guidance: [
        'Node.js 22+ va @anthropic-ai/claude-agent-sdk o‘rnatilganligini tekshiring.',
        'Ishchi papka (cwd) mavjudligiga ishonch hosil qiling.',
      ],
    };
  }

  // SQLite errors
  if (lower.includes('sqlite')) {
    return {
      category: 'sqlite',
      title: 'Lokal ma’lumotlar bazasi (SQLite) xatosi',
      message: rawMessage,
      guidance: ['data/agent.db fayli ruxsatlarini va disk bo‘sh joyini tekshiring.'],
    };
  }

  return {
    category: 'unknown',
    title: 'Agent xatoligi',
    message: rawMessage,
    guidance: [],
  };
}

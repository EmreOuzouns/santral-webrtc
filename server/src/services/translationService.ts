import { hasAnthropicKey } from '../config/env.js';
import { claudeService } from './claudeService.js';

export type TranslationEngineId = 'cache' | 'claude' | 'mymemory' | 'offline';

export interface UnifiedTranslateInput {
  text: string;
  sourceLang: string;
  targetLang: string;
  mode?: 'draft' | 'final';
}

export interface UnifiedTranslateResult {
  originalText: string;
  translatedText: string;
  engine: TranslationEngineId;
  model: string;
  mode: 'draft' | 'final';
  latencyMs: number;
  fallbackNotice?: string;
}

const serverCache = new Map<string, string>();

const OFFLINE_DICT: Array<Record<string, string>> = [
  { tr: 'merhaba', en: 'Hello', de: 'Hallo', fr: 'Bonjour', es: 'Hola', ar: 'مرحبا' },
  { tr: 'teşekkürler', en: 'Thank you', de: 'Danke', fr: 'Merci', es: 'Gracias', ar: 'شكرا' },
  { tr: 'evet', en: 'Yes', de: 'Ja', fr: 'Oui', es: 'Si', ar: 'نعم' },
  { tr: 'hayır', en: 'No', de: 'Nein', fr: 'Non', es: 'No', ar: 'لا' },
  { tr: 'acil yardım gerekiyor', en: 'Emergency help is needed', de: 'Dringende Hilfe wird benotigt', fr: 'Besoin aide urgence', es: 'Se necesita ayuda de emergencia', ar: 'مطلوب مساعدة طارئة' },
  { tr: 'beni duyabiliyor musunuz', en: 'Can you hear me?', de: 'Konnen Sie mich horen?', fr: 'Pouvez-vous m entendre?', es: 'Puede oirme?', ar: 'هل تسمعني؟' },
];

function shortCode(lang: string): string {
  return lang.split('-')[0].trim().toLowerCase() || 'en';
}

function normalize(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[.!?,;]+$/g, '')
    .replace(/\s+/g, ' ');
}

function lookupOffline(text: string, src: string, tgt: string): string | null {
  const norm = normalize(text);
  for (const row of OFFLINE_DICT) {
    if (row[src] && normalize(row[src]) === norm && row[tgt]) {
      return row[tgt];
    }
  }
  return null;
}

async function translateWithMyMemory(
  text: string,
  src: string,
  tgt: string,
): Promise<{ translatedText: string; latencyMs: number }> {
  const startedAt = Date.now();
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(`${src}|${tgt}`)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`MyMemory HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      responseStatus?: number;
      responseData?: { translatedText?: string };
    };
    const translated = String(json?.responseData?.translatedText || '').trim();
    if (!translated) {
      throw new Error('MyMemory boş yanıt döndürdü');
    }
    return { translatedText: translated, latencyMs: Date.now() - startedAt };
  } finally {
    clearTimeout(timer);
  }
}

export const translationService = {
  /**
   * 3 kademeli çeviri hattı:
   * 1) Sunucu önbelleği (<1ms)
   * 2) Claude API (ANTHROPIC_API_KEY geçerliyse)
   * 3) Anahtarsız MyMemory API yedeği (Claude yoksa veya 401/429/5xx verirse)
   */
  async translate(input: UnifiedTranslateInput): Promise<UnifiedTranslateResult> {
    const cleanText = input.text.trim();
    const mode: 'draft' | 'final' = input.mode === 'draft' ? 'draft' : 'final';
    const src = shortCode(input.sourceLang);
    const tgt = shortCode(input.targetLang);

    if (src === tgt) {
      return {
        originalText: cleanText,
        translatedText: cleanText,
        engine: 'cache',
        model: 'passthrough',
        mode,
        latencyMs: 1,
      };
    }

    // 1. Katman: Sunucu önbelleği
    const cacheKey = `${src}->${tgt}:${normalize(cleanText)}`;
    const cached = serverCache.get(cacheKey);
    if (cached) {
      return {
        originalText: cleanText,
        translatedText: cached,
        engine: 'cache',
        model: 'server-cache',
        mode,
        latencyMs: 1,
      };
    }

    // 2. Katman: Claude API (anahtar varsa dene, hata olursa yedeğe geç)
    let claudeNotice: string | undefined;
    if (hasAnthropicKey()) {
      try {
        const res = await claudeService.translate({
          text: cleanText,
          sourceLang: input.sourceLang,
          targetLang: input.targetLang,
          mode,
        });
        if (mode === 'final') {
          serverCache.set(cacheKey, res.translatedText);
        }
        return {
          originalText: res.originalText,
          translatedText: res.translatedText,
          engine: 'claude',
          model: res.model,
          mode: res.mode,
          latencyMs: res.latencyMs,
        };
      } catch (err) {
        claudeNotice =
          err instanceof Error
            ? `Claude yerine ücretsiz yedek kullanıldı (${err.message}).`
            : 'Claude yerine ücretsiz yedek kullanıldı.';
      }
    }

    // 3. Katman: Anahtarsız MyMemory REST API
    try {
      const mm = await translateWithMyMemory(cleanText, src, tgt);
      if (mode === 'final') {
        serverCache.set(cacheKey, mm.translatedText);
      }
      return {
        originalText: cleanText,
        translatedText: mm.translatedText,
        engine: 'mymemory',
        model: 'mymemory-free',
        mode,
        latencyMs: mm.latencyMs,
        fallbackNotice: claudeNotice,
      };
    } catch {
      // 4. Çevrimdışı son güvenlik ağı
      const offlineHit = lookupOffline(cleanText, src, tgt);
      return {
        originalText: cleanText,
        translatedText: offlineHit || `[${tgt.toUpperCase()}] ${cleanText}`,
        engine: 'offline',
        model: 'offline-fallback',
        mode,
        latencyMs: 1,
        fallbackNotice: claudeNotice || 'Çevrimiçi çeviri erişilemedi, çevrimdışı mod kullanıldı.',
      };
    }
  },
};

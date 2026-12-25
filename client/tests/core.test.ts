import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { localPhraseCache, QUICK_PHRASES } from '../src/core/LocalPhraseCache.ts';
import { parseSixGPayload } from '../src/core/SixGStreamClient.ts';

describe('LocalPhraseCache', () => {
  it('dahili hızlı ifadeyi noktalama farkına rağmen eşleştirir', () => {
    const hit = localPhraseCache.lookup('Acil yardım gerekiyor!', 'tr-TR', 'en-US');
    assert.equal(hit, 'Emergency help is needed');
  });

  it('aynı kaynak ve hedef dilde metni değiştirmeden döner', () => {
    const hit = localPhraseCache.lookup('Merhaba dünya', 'tr-TR', 'tr-TR');
    assert.equal(hit, 'Merhaba dünya');
  });

  it('oturumda öğrenilen çeviriyi sonraki aramada döner', () => {
    localPhraseCache.remember('Toplantı saat kaçta', 'What time is the meeting', 'tr-TR', 'en-US');
    const hit = localPhraseCache.lookup('toplantı saat kaçta?', 'tr-TR', 'en-US');
    assert.equal(hit, 'What time is the meeting');
  });

  it('QUICK_PHRASES acil ve görüşme kategorilerini içerir', () => {
    assert.ok(QUICK_PHRASES.some((p) => p.category === 'emergency'));
    assert.ok(QUICK_PHRASES.some((p) => p.category === 'call'));
  });
});

describe('parseSixGPayload', () => {
  it('hem telemetri hem mesaj içeren paketi ayrıştırır', () => {
    const raw = JSON.stringify({
      type: 'message',
      data: {
        source: 'voice_translation',
        text: 'Can you hear me?',
        layer: '6G-THz (Yerel)',
        snr_db: 28.4,
        latency_ms: 1.9,
        semcom_saving_pct: 99.6,
        scenario: 'normal',
      },
    });
    const parsed = parseSixGPayload(raw);
    assert.equal(parsed.message?.text, 'Can you hear me?');
    assert.equal(parsed.message?.source, 'voice_translation');
    assert.equal(parsed.telemetry?.snrDb, 28.4);
    assert.equal(parsed.telemetry?.semComSavingPct, 99.6);
    assert.equal(parsed.telemetry?.scenario, 'normal');
  });

  it('geçersiz JSON girdisinde hata fırlatmaz', () => {
    const parsed = parseSixGPayload('{invalid-json');
    assert.equal(parsed.message, null);
    assert.equal(parsed.telemetry, null);
  });
});

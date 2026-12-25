import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { computeChannelMetrics, computeSemComMetrics } from '../src/services/channelModel.js';
import { fallbackService } from '../src/services/fallbackService.js';
import { localWsHub } from '../src/services/localWsHub.js';

describe('Fiziksel 6G Kanal ve SemCom Hesaplamaları', () => {
  it('THz bandında mesafe arttıkça yol kaybı artar, SNR ve kapasite düşer', () => {
    const near = computeChannelMetrics({ band: 'thz', distanceM: 50, environment: 'los' });
    const far = computeChannelMetrics({ band: 'thz', distanceM: 600, environment: 'los' });
    assert.ok(far.totalPathLossDb > near.totalPathLossDb);
    assert.ok(far.snrDb < near.snrDb);
    assert.ok(near.capacityMbps > 0);
  });

  it('bina engeli (NLoS) ve yoğun yağmur THz SNR değerini belirgin düşürür', () => {
    const los = computeChannelMetrics({ band: 'thz', distanceM: 120, environment: 'los' });
    const rain = computeChannelMetrics({ band: 'thz', distanceM: 120, environment: 'rain' });
    const nlos = computeChannelMetrics({ band: 'thz', distanceM: 120, environment: 'nlos' });
    assert.ok(rain.snrDb < los.snrDb);
    assert.ok(nlos.snrDb < rain.snrDb);
  });

  it('LEO Uydu NTN modu 550 km eğik mesafe ve uydu yayılım gecikmesi üretir', () => {
    const ntn = computeChannelMetrics({ band: 'ntn', distanceM: 100, environment: 'los' });
    assert.ok(ntn.effectiveDistanceKm >= 550);
    assert.ok(ntn.latencyMs > 18);
  });

  it('SemCom hesabı kelime sayısına göre dinamik 16 kHz PCM ve Opus boyutu üretir', () => {
    const shortMsg = computeSemComMetrics('Hello');
    const longMsg = computeSemComMetrics(
      'Emergency help is needed at the north entrance please send an ambulance right away',
    );
    assert.ok(longMsg.rawPcmBytes > shortMsg.rawPcmBytes);
    assert.ok(longMsg.opus24kBytes > shortMsg.opus24kBytes);
    assert.ok(longMsg.semComSavingPct > 99);
  });
});

describe('Santral WebRTC API (Yerel Mod)', () => {
  let server: http.Server;
  let baseUrl = '';

  before(async () => {
    fallbackService.clear();
    localWsHub.updateChannel({ band: 'thz', distanceM: 120, environment: 'los' });
    const app = createApp();
    server = http.createServer(app);
    localWsHub.attach(server);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    localWsHub.updateChannel({ band: 'thz', distanceM: 120, environment: 'los' });
    fallbackService.clear();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('GET /api/config/webrtc gizli anahtar sızdırmadan yerel WebRTC ve ücretsiz çeviri bilgisini döner', async () => {
    const res = await fetch(`${baseUrl}/api/config/webrtc`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(typeof body.signalingWsUrl, 'string');
    assert.equal(body.freeTranslationAvailable, true);
    assert.equal('ncvavToken' in body, false);
    assert.equal('anthropicApiKey' in body, false);
  });

  it('GET /api/health ve GET /api/webrtc/peers başarılı yanıt döner', async () => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as { ok: boolean };
    assert.equal(health.ok, true);

    const peersRes = await fetch(`${baseUrl}/api/webrtc/peers`);
    assert.equal(peersRes.status, 200);
    const peers = (await peersRes.json()) as { ok: boolean; peers: unknown[] };
    assert.equal(peers.ok, true);
    assert.ok(Array.isArray(peers.peers));
  });

  it('POST /api/phrases ekler, listeler ve DELETE ile siler', async () => {
    const createRes = await fetch(`${baseUrl}/api/phrases`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ labelTr: 'Test ifadesi' }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { ok: boolean; phrase: { id: string } };
    assert.equal(created.ok, true);

    const delRes = await fetch(`${baseUrl}/api/phrases/${created.phrase.id}`, {
      method: 'DELETE',
    });
    assert.equal(delRes.status, 200);
  });

  it('POST /api/6g/channel kanal ayarlarını günceller ve afet çöküşünde fallback kuyruğuna kayıt düşer', async () => {
    const chRes = await fetch(`${baseUrl}/api/6g/channel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ band: 'mmwave', distanceM: 250, environment: 'outage' }),
    });
    assert.equal(chRes.status, 200);
    const chBody = (await chRes.json()) as { ok: boolean; state: { isFallback: boolean } };
    assert.equal(chBody.state.isFallback, true);

    const txRes = await fetch(`${baseUrl}/api/6g/transmit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'voice_translation',
        text: 'Emergency help is needed',
        target_phone: '905551112233',
      }),
    });
    assert.equal(txRes.status, 200);
    const txBody = (await txRes.json()) as {
      ok: boolean;
      data: { sms_fallback: boolean; raw_pcm_bytes: number };
    };
    assert.equal(txBody.data.sms_fallback, true);
    assert.ok(txBody.data.raw_pcm_bytes > 0);

    const logRes = await fetch(`${baseUrl}/api/6g/fallback-log`);
    const logBody = (await logRes.json()) as { ok: boolean; items: Array<{ targetPhone: string }> };
    assert.equal(logBody.ok, true);
    assert.equal(logBody.items.length, 1);
    assert.equal(logBody.items[0].targetPhone, '905551112233');
  });
});

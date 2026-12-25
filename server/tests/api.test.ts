import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { localWsHub } from '../src/services/localWsHub.js';

describe('Santral WebRTC API (Yerel Mod)', () => {
  let server: http.Server;
  let baseUrl = '';

  before(async () => {
    const app = createApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    localWsHub.setScenario('normal');
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('GET /api/config/webrtc gizli anahtar sızdırmadan temel ayarları döner', async () => {
    const res = await fetch(`${baseUrl}/api/config/webrtc`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(typeof body.wssUrl, 'string');
    assert.equal(typeof body.sipDomain, 'string');
    assert.equal('ncvavToken' in body, false);
    assert.equal('anthropicApiKey' in body, false);
  });

  it('GET /api/health başarılı yanıt döner', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { ok: boolean };
    assert.equal(body.ok, true);
  });

  it('POST /api/phrases ekler, listeler ve DELETE ile siler', async () => {
    const createRes = await fetch(`${baseUrl}/api/phrases`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ labelTr: 'Test ifadesi' }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { ok: boolean; phrase: { id: string; labelTr: string } };
    assert.equal(created.ok, true);
    assert.equal(created.phrase.labelTr, 'Test ifadesi');

    const listRes = await fetch(`${baseUrl}/api/phrases`);
    const listed = (await listRes.json()) as { ok: boolean; phrases: Array<{ id: string }> };
    assert.equal(listed.ok, true);
    assert.ok(listed.phrases.some((p) => p.id === created.phrase.id));

    const delRes = await fetch(`${baseUrl}/api/phrases/${created.phrase.id}`, {
      method: 'DELETE',
    });
    assert.equal(delRes.status, 200);
  });

  it('POST /api/6g/transmit yerel SemCom tasarrufunu hesaplar ve outage modunda SMS fallback işaretler', async () => {
    const normalRes = await fetch(`${baseUrl}/api/6g/transmit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'voice_translation',
        text: 'Emergency help is needed',
        raw_media_kb: 1200,
      }),
    });
    assert.equal(normalRes.status, 200);
    const normalBody = (await normalRes.json()) as {
      ok: boolean;
      data: { semcom_saving_pct: number; sms_fallback: boolean };
    };
    assert.equal(normalBody.ok, true);
    assert.ok(normalBody.data.semcom_saving_pct > 99);
    assert.equal(normalBody.data.sms_fallback, false);

    // Ağ çöküşü senaryosunu aç
    const scenarioRes = await fetch(`${baseUrl}/api/6g/scenario`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scenario: 'outage' }),
    });
    assert.equal(scenarioRes.status, 200);

    const fallbackRes = await fetch(`${baseUrl}/api/6g/transmit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'voice_translation',
        text: 'Emergency help is needed',
        raw_media_kb: 1200,
        target_phone: '905551112233',
      }),
    });
    assert.equal(fallbackRes.status, 200);
    const fallbackBody = (await fallbackRes.json()) as {
      ok: boolean;
      data: { sms_fallback: boolean; layer: string };
    };
    assert.equal(fallbackBody.data.sms_fallback, true);
    assert.equal(fallbackBody.data.layer, 'SMS Fallback');
  });
});

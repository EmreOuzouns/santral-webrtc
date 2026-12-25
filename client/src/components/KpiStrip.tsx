import { Activity, Cpu, Radio, ShieldCheck } from 'lucide-react';
import type { SixGTelemetry } from '../core/SixGStreamClient';
import type { SubtitleItem } from '../hooks/useVoiceTranslation';

interface KpiStripProps {
  telemetry: SixGTelemetry | null;
  subtitles: SubtitleItem[];
  cacheHits: number;
  claudeHits: number;
  freeApiHits: number;
  sixGMode: 'local' | 'remote';
}

function buildSparklinePoints(values: number[], width: number, height: number): string {
  if (values.length === 0) return '';
  if (values.length === 1) return `0,${height / 2} ${width},${height / 2}`;
  const max = Math.max(...values, 10);
  const min = Math.min(...values, 0);
  const span = Math.max(max - min, 1);
  return values
    .map((v, idx) => {
      const x = (idx / (values.length - 1)) * width;
      const y = height - ((v - min) / span) * (height - 6) - 3;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

function formatCapacity(mbps: number | null | undefined): string {
  if (mbps === null || mbps === undefined) return '-';
  if (mbps >= 1000) return `${(mbps / 1000).toFixed(2)} Gbps`;
  return `${mbps.toFixed(0)} Mbps`;
}

export function KpiStrip({
  telemetry,
  subtitles,
  cacheHits,
  claudeHits,
  freeApiHits,
  sixGMode,
}: KpiStripProps) {
  const latencies = subtitles
    .map((s) => s.translateLatencyMs)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

  const latestLatency = latencies[0];
  const avgLatency =
    latencies.length > 0
      ? Math.round(latencies.reduce((sum, n) => sum + n, 0) / latencies.length)
      : null;

  const sparkValues = [...latencies].slice(0, 10).reverse();
  const sparkPoints = buildSparklinePoints(sparkValues, 120, 30);

  const latencyTone =
    latestLatency === undefined
      ? ''
      : latestLatency < 100
        ? 'ok'
        : latestLatency < 600
          ? 'warn'
          : 'err';

  const isOutage = telemetry?.scenario === 'outage';
  const savingPct = telemetry?.semComSavingPct ?? null;
  const totalBytes = subtitles.reduce(
    (sum, s) => sum + new TextEncoder().encode(s.text).length,
    0,
  );
  const totalRawPcmKb = Math.round(
    subtitles.reduce((sum, s) => sum + (s.rawPcmBytes || 0), 0) / 1024,
  );

  const totalTranslations = cacheHits + claudeHits + freeApiHits;
  const cacheRatio =
    totalTranslations > 0 ? Math.round((cacheHits / totalTranslations) * 100) : 0;

  return (
    <section className="kpi-grid" aria-label="Canlı sistem metrikleri">
      {/* 1. Çeviri Gecikmesi */}
      <article className="kpi-card">
        <div className="kpi-top">
          <span className="kpi-label">
            <Activity size={14} /> Çeviri Gecikmesi
          </span>
          <span className={`badge ${latencyTone}`}>
            {latestLatency === undefined
              ? 'Bekleniyor'
              : latestLatency < 100
                ? 'Hızlı'
                : latestLatency < 600
                  ? 'Orta'
                  : 'Yavaş'}
          </span>
        </div>

        <div className="kpi-value-row">
          <div className="kpi-number">
            {latestLatency !== undefined ? latestLatency : '-'}
            <span className="kpi-unit">ms</span>
          </div>
          {sparkValues.length > 0 && (
            <svg width="120" height="30" viewBox="0 0 120 30" className="kpi-sparkline" aria-hidden="true">
              <polyline
                fill="none"
                stroke="var(--signal)"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={sparkPoints}
              />
            </svg>
          )}
        </div>

        <div className="kpi-foot">
          <span>Ortalama: {avgLatency !== null ? `${avgLatency} ms` : '-'}</span>
          <span>{latencies.length} ölçüm</span>
        </div>
      </article>

      {/* 2. Fiziksel 6G Kanalı (FSPL + SNR + Shannon) */}
      <article className={`kpi-card ${isOutage ? 'kpi-card-danger' : ''}`}>
        <div className="kpi-top">
          <span className="kpi-label">
            <Radio size={14} /> Fiziksel 6G Kanal
          </span>
          <span className={`badge ${isOutage ? 'err' : 'ok'}`}>
            {isOutage ? 'FALLBACK' : sixGMode === 'local' ? `${telemetry?.frequencyGhz ?? 140} GHz` : 'UZAK 6G'}
          </span>
        </div>

        <div className="kpi-value-row">
          <div className="kpi-number">
            {telemetry?.snrDb !== undefined && telemetry?.snrDb !== null
              ? telemetry.snrDb.toFixed(1)
              : '-'}
            <span className="kpi-unit">dB</span>
          </div>
          <div className="kpi-submetric">
            <span className="mono">{formatCapacity(telemetry?.capacityMbps)}</span>
            <span className="kpi-sublabel">Shannon kapasite</span>
          </div>
        </div>

        <div className="kpi-foot">
          <span>
            Yol Kaybı:{' '}
            {telemetry?.totalPathLossDb !== undefined && telemetry?.totalPathLossDb !== null
              ? `${telemetry.totalPathLossDb} dB`
              : '-'}
          </span>
          <span>
            Kayıp:{' '}
            {telemetry?.packetLossPct !== undefined && telemetry?.packetLossPct !== null
              ? `%${telemetry.packetLossPct.toFixed(1)}`
              : '-'}
          </span>
        </div>
      </article>

      {/* 3. Dinamik SemCom Veri Tasarrufu */}
      <article className="kpi-card">
        <div className="kpi-top">
          <span className="kpi-label">
            <ShieldCheck size={14} /> SemCom Tasarrufu
          </span>
          <span className="badge ok">
            {totalRawPcmKb > 0 ? `${totalRawPcmKb} KB PCM` : '32 KB/sn baz'}
          </span>
        </div>

        <div className="kpi-value-row">
          <div className="kpi-number">
            {savingPct !== null ? savingPct.toFixed(1) : '-'}
            <span className="kpi-unit">%</span>
          </div>
          <div className="kpi-submetric">
            <span className="mono">{totalBytes} B</span>
            <span className="kpi-sublabel">Toplam metin</span>
          </div>
        </div>

        <div className="kpi-bar" aria-hidden="true">
          <div
            className="kpi-bar-fill"
            style={{ width: `${Math.min(100, Math.max(0, savingPct ?? 0))}%` }}
          />
        </div>
      </article>

      {/* 4. 3 Kademeli Çeviri Motor Dağılımı */}
      <article className="kpi-card">
        <div className="kpi-top">
          <span className="kpi-label">
            <Cpu size={14} /> Çeviri Motorları
          </span>
          <span className="badge">{totalTranslations} çeviri</span>
        </div>

        <div className="kpi-value-row">
          <div className="kpi-number">
            {totalTranslations > 0 ? cacheRatio : '-'}
            <span className="kpi-unit">%</span>
          </div>
          <div className="kpi-submetric">
            <span className="mono">
              {cacheHits} / {claudeHits} / {freeApiHits}
            </span>
            <span className="kpi-sublabel">Önb. / Claude / Ücretsiz</span>
          </div>
        </div>

        <div className="kpi-bar" aria-hidden="true">
          <div className="kpi-bar-fill" style={{ width: `${cacheRatio}%` }} />
        </div>
      </article>
    </section>
  );
}

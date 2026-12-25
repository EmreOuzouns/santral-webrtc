import { useRef, useState, type PointerEvent } from 'react';
import { BarChart3, Radio, Satellite } from 'lucide-react';
import type { ChannelConfig } from '../core/api';
import type { SixGTelemetry } from '../core/SixGStreamClient';

interface RfLinkStageProps {
  channelCfg: ChannelConfig;
  telemetry: SixGTelemetry | null;
  sixGMode: 'local' | 'remote';
  onUpdateChannel: (partial: Partial<ChannelConfig>) => void;
  onOpenDiagnostics: () => void;
}

const BANDS: Array<{ id: ChannelConfig['band']; label: string }> = [
  { id: 'thz', label: '6G THz (140 GHz)' },
  { id: 'mmwave', label: 'mmWave (28 GHz)' },
  { id: 'sub6', label: 'Sub-6GHz (3.5 GHz)' },
  { id: 'ntn', label: 'LEO Uydu (20 GHz)' },
];

const ENVIRONMENTS: Array<{ id: ChannelConfig['environment']; label: string }> = [
  { id: 'los', label: 'Açık Görüş (LoS)' },
  { id: 'nlos', label: 'Bina Engeli (NLoS)' },
  { id: 'rain', label: 'Yoğun Yağmur' },
  { id: 'outage', label: 'Afet Çöküşü' },
];

const MIN_DEVICE_X = 285;
const MAX_DEVICE_X = 575;
const MIN_DISTANCE_M = 10;
const MAX_DISTANCE_M = 1000;

function distanceToX(distanceM: number): number {
  const ratio = (Math.max(MIN_DISTANCE_M, Math.min(MAX_DISTANCE_M, distanceM)) - MIN_DISTANCE_M) /
    (MAX_DISTANCE_M - MIN_DISTANCE_M);
  return MIN_DEVICE_X + ratio * (MAX_DEVICE_X - MIN_DEVICE_X);
}

function xToDistance(x: number): number {
  const clamped = Math.max(MIN_DEVICE_X, Math.min(MAX_DEVICE_X, x));
  const ratio = (clamped - MIN_DEVICE_X) / (MAX_DEVICE_X - MIN_DEVICE_X);
  const raw = MIN_DISTANCE_M + ratio * (MAX_DISTANCE_M - MIN_DISTANCE_M);
  return Math.round(raw / 10) * 10;
}

function formatCapacity(mbps: number | null | undefined): string {
  if (mbps === null || mbps === undefined) return '-';
  if (mbps >= 1000) return `${(mbps / 1000).toFixed(2)} Gbps`;
  return `${mbps.toFixed(0)} Mbps`;
}

export function RfLinkStage({
  channelCfg,
  telemetry,
  sixGMode,
  onUpdateChannel,
  onOpenDiagnostics,
}: RfLinkStageProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [previewDistance, setPreviewDistance] = useState<number | null>(null);

  const disabled = sixGMode !== 'local';
  const activeDistance = previewDistance ?? channelCfg.distanceM;
  const deviceX = distanceToX(activeDistance);
  const isNtn = channelCfg.band === 'ntn';
  const isOutage = channelCfg.environment === 'outage' || telemetry?.scenario === 'outage';
  const snrDb = telemetry?.snrDb ?? null;

  const beamColor =
    isOutage || (snrDb !== null && snrDb < 0)
      ? 'var(--coral)'
      : snrDb !== null && snrDb < 15
        ? 'var(--amber)'
        : 'var(--signal)';

  const sourceX = isNtn ? 112 : 90;
  const sourceY = isNtn ? 44 : 84;
  const targetX = deviceX;
  const targetY = 112;
  const midX = (sourceX + targetX) / 2;

  // Yarım daire SNR kadranı (-10 dB .. +40 dB)
  const gaugeRadius = 78;
  const gaugeArcLen = Math.PI * gaugeRadius;
  const normalizedSnr =
    snrDb === null ? 0 : Math.max(0, Math.min(1, (snrDb + 10) / 50));
  const gaugeOffset = gaugeArcLen * (1 - normalizedSnr);

  const updateDistanceFromClientX = (clientX: number, commit: boolean) => {
    if (!svgRef.current || disabled) return;
    const rect = svgRef.current.getBoundingClientRect();
    if (!rect.width) return;
    const svgX = ((clientX - rect.left) / rect.width) * 640;
    const nextDist = xToDistance(svgX);
    setPreviewDistance(nextDist);
    if (commit) {
      setPreviewDistance(null);
      onUpdateChannel({ distanceM: nextDist });
    }
  };

  const handlePointerDown = (e: PointerEvent<SVGGElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    updateDistanceFromClientX(e.clientX, false);
  };

  const handlePointerMove = (e: PointerEvent<SVGGElement>) => {
    if (!dragging || disabled) return;
    updateDistanceFromClientX(e.clientX, false);
  };

  const handlePointerUp = (e: PointerEvent<SVGGElement>) => {
    if (!dragging) return;
    setDragging(false);
    updateDistanceFromClientX(e.clientX, true);
  };

  return (
    <section className="card rf-stage-card" aria-label="Etkileşimli 6G radyo bağlantısı">
      <div className="rf-stage-header">
        <div>
          <div className="card-title">
            {isNtn ? <Satellite size={16} /> : <Radio size={16} />} 6G Radyo Bağlantı Sahnesi
          </div>
          <div className="card-hint">
            Sağdaki cihazı sürükleyerek mesafeyi değiştirin; bant ve ortam seçimi fiziksel kanal hesabını anında günceller.
          </div>
        </div>

        <button type="button" className="btn btn-ghost btn-sm" onClick={onOpenDiagnostics}>
          <BarChart3 size={14} /> Kanal Bütçesi
        </button>
      </div>

      {/* Tek tık Bant ve Ortam çipleri */}
      <div className="rf-chip-rows">
        <div className="rf-chip-group" role="group" aria-label="Frekans bandı seçimi">
          {BANDS.map((band) => (
            <button
              key={band.id}
              type="button"
              disabled={disabled}
              className={`rf-chip ${channelCfg.band === band.id ? 'active' : ''}`}
              onClick={() => onUpdateChannel({ band: band.id })}
            >
              {band.label}
            </button>
          ))}
        </div>

        <div className="rf-chip-group" role="group" aria-label="Ortam koşulu seçimi">
          {ENVIRONMENTS.map((env) => (
            <button
              key={env.id}
              type="button"
              disabled={disabled}
              className={`rf-chip ${
                channelCfg.environment === env.id
                  ? env.id === 'outage'
                    ? 'danger-active'
                    : 'active-env'
                  : ''
              }`}
              onClick={() => onUpdateChannel({ environment: env.id })}
            >
              {env.label}
            </button>
          ))}
        </div>
      </div>

      <div className="rf-stage-grid">
        {/* Sol: Etkileşimli SVG sahne */}
        <div className="rf-svg-wrap">
          <svg
            ref={svgRef}
            viewBox="0 0 640 190"
            width="100%"
            height="190"
            className="rf-svg"
            role="img"
            aria-label="Baz istasyonu ve mobil cihaz arasındaki canlı 6G bağlantı"
          >
            {/* İnce referans ızgarası */}
            <defs>
              <pattern id="rfGrid" width="32" height="32" patternUnits="userSpaceOnUse">
                <path
                  d="M 32 0 L 0 0 0 32"
                  fill="none"
                  stroke="var(--border)"
                  strokeWidth="0.6"
                  opacity="0.55"
                />
              </pattern>
            </defs>
            <rect x="0" y="0" width="640" height="190" rx="10" fill="url(#rfGrid)" />

            {/* Zemin çizgisi */}
            <line
              x1="28"
              y1="152"
              x2="612"
              y2="152"
              stroke="var(--border-strong)"
              strokeWidth="1.5"
            />

            {/* Mesafe cetveli etiketi */}
            <line
              x1={sourceX}
              y1="166"
              x2={targetX}
              y2="166"
              stroke="var(--text-muted)"
              strokeWidth="1"
              strokeDasharray="4 4"
            />
            <text
              x={midX}
              y="181"
              textAnchor="middle"
              fontSize="11"
              fontFamily="JetBrains Mono, monospace"
              fill="var(--text-secondary)"
            >
              {isNtn ? `550 km yörünge + ${activeDistance} m ofset` : `${activeDistance} m mesafe`}
            </text>

            {/* Ana radyo ışını */}
            <line
              x1={sourceX}
              y1={sourceY}
              x2={targetX}
              y2={targetY}
              stroke={beamColor}
              strokeWidth={isOutage ? 2 : 3}
              strokeDasharray={isOutage ? '7 6' : channelCfg.environment === 'nlos' ? '10 5' : undefined}
              className={!isOutage ? 'rf-beam-animated' : undefined}
              opacity={isOutage ? 0.55 : 0.92}
            />

            {/* Hafif ışın halkaları */}
            {!isOutage && (
              <>
                <circle
                  cx={sourceX}
                  cy={sourceY}
                  r="18"
                  fill="none"
                  stroke={beamColor}
                  strokeWidth="1.2"
                  opacity="0.35"
                />
                <circle
                  cx={sourceX}
                  cy={sourceY}
                  r="30"
                  fill="none"
                  stroke={beamColor}
                  strokeWidth="1"
                  opacity="0.2"
                />
              </>
            )}

            {/* Bina engeli (NLoS) */}
            {channelCfg.environment === 'nlos' && (
              <g>
                <rect
                  x={midX - 18}
                  y="58"
                  width="36"
                  height="94"
                  rx="4"
                  fill="var(--card-subtle)"
                  stroke="var(--amber)"
                  strokeWidth="1.6"
                />
                <rect x={midX - 10} y="68" width="7" height="9" rx="1" fill="var(--border-strong)" />
                <rect x={midX + 3} y="68" width="7" height="9" rx="1" fill="var(--border-strong)" />
                <rect x={midX - 10} y="86" width="7" height="9" rx="1" fill="var(--border-strong)" />
                <rect x={midX + 3} y="86" width="7" height="9" rx="1" fill="var(--border-strong)" />
                <rect x={midX - 10} y="104" width="7" height="9" rx="1" fill="var(--border-strong)" />
                <rect x={midX + 3} y="104" width="7" height="9" rx="1" fill="var(--border-strong)" />
                <text
                  x={midX}
                  y="50"
                  textAnchor="middle"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                  fill="var(--amber)"
                >
                  NLoS ENGEL
                </text>
              </g>
            )}

            {/* Yoğun yağmur katmanı */}
            {channelCfg.environment === 'rain' && (
              <g stroke="var(--accent)" strokeWidth="1.4" opacity="0.6">
                {Array.from({ length: 12 }, (_, idx) => {
                  const rx = 180 + idx * 32;
                  const ry = 24 + (idx % 3) * 18;
                  return (
                    <line
                      key={idx}
                      x1={rx}
                      y1={ry}
                      x2={rx - 10}
                      y2={ry + 44}
                      strokeDasharray="6 5"
                    />
                  );
                })}
                <text
                  x={midX}
                  y="24"
                  textAnchor="middle"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                  fill="var(--accent)"
                >
                  YAGMUR SOGURMASI
                </text>
              </g>
            )}

            {/* Afet çöküşü + alttan Fallback Webhook / SMS yayı */}
            {isOutage && (
              <g>
                <circle
                  cx={midX}
                  cy={(sourceY + targetY) / 2}
                  r="11"
                  fill="var(--card)"
                  stroke="var(--coral)"
                  strokeWidth="2"
                />
                <text
                  x={midX}
                  y={(sourceY + targetY) / 2 + 4}
                  textAnchor="middle"
                  fontSize="12"
                  fontWeight="700"
                  fill="var(--coral)"
                >
                  !
                </text>
                <path
                  d={`M ${sourceX} 134 Q ${midX} 152 ${targetX - 18} 134`}
                  fill="none"
                  stroke="var(--coral)"
                  strokeWidth="1.8"
                  strokeDasharray="5 5"
                />
                <rect
                  x={midX - 66}
                  y="129"
                  width="132"
                  height="18"
                  rx="9"
                  fill="var(--card)"
                  stroke="var(--coral)"
                  strokeWidth="1.2"
                />
                <text
                  x={midX}
                  y="141"
                  textAnchor="middle"
                  fontSize="9.5"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                  fill="var(--coral)"
                >
                  FALLBACK · WEBHOOK
                </text>
              </g>
            )}

            {/* Sol verici: LEO Uydu veya Baz İstasyonu */}
            {isNtn ? (
              <g transform="translate(76, 18)">
                <rect x="0" y="14" width="22" height="12" rx="2" fill="var(--signal)" opacity="0.85" />
                <rect x="46" y="14" width="22" height="12" rx="2" fill="var(--signal)" opacity="0.85" />
                <rect x="24" y="8" width="20" height="24" rx="4" fill="var(--text)" />
                <circle cx="34" cy="20" r="3.5" fill="var(--signal)" />
                <text
                  x="34"
                  y="46"
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight="600"
                  fontFamily="JetBrains Mono, monospace"
                  fill="var(--text-secondary)"
                >
                  LEO 550km
                </text>
              </g>
            ) : (
              <g transform="translate(64, 58)">
                <path
                  d="M 26 26 L 10 94 L 42 94 Z"
                  fill="var(--card-subtle)"
                  stroke="var(--text)"
                  strokeWidth="2"
                />
                <line x1="17" y1="64" x2="35" y2="64" stroke="var(--text-muted)" strokeWidth="1.2" />
                <line x1="13" y1="80" x2="39" y2="80" stroke="var(--text-muted)" strokeWidth="1.2" />
                <circle cx="26" cy="26" r="6" fill={beamColor} />
                <text
                  x="26"
                  y="-12"
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight="600"
                  fontFamily="JetBrains Mono, monospace"
                  fill="var(--text-secondary)"
                >
                  {telemetry?.frequencyGhz ?? 140} GHz
                </text>
              </g>
            )}

            {/* Sağ sürüklenebilir mobil cihaz */}
            <g
              transform={`translate(${targetX - 18}, 86)`}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              style={{ cursor: disabled ? 'default' : dragging ? 'grabbing' : 'grab' }}
              role="slider"
              aria-label="Mobil cihaz mesafesi"
              aria-valuemin={MIN_DISTANCE_M}
              aria-valuemax={MAX_DISTANCE_M}
              aria-valuenow={activeDistance}
              tabIndex={0}
            >
              <rect
                x="0"
                y="0"
                width="36"
                height="62"
                rx="7"
                fill="var(--card)"
                stroke={dragging ? 'var(--signal)' : 'var(--text)'}
                strokeWidth="2"
              />
              <rect x="6" y="8" width="24" height="40" rx="3" fill="var(--card-subtle)" />
              <circle cx="18" cy="54" r="2.2" fill="var(--text-muted)" />
              <circle cx="18" cy="26" r="5" fill={beamColor} opacity="0.88" />
              <text
                x="18"
                y="-8"
                textAnchor="middle"
                fontSize="10"
                fontWeight="600"
                fontFamily="JetBrains Mono, monospace"
                fill="var(--text-secondary)"
              >
                {activeDistance} m
              </text>
            </g>
          </svg>

          {/* Erişilebilirlik ve hassas ayar için alt mesafe kaydırıcısı */}
          <div className="rf-slider-row">
            <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
              Mesafe
            </span>
            <input
              type="range"
              min={MIN_DISTANCE_M}
              max={MAX_DISTANCE_M}
              step={10}
              disabled={disabled}
              value={activeDistance}
              className="rf-range"
              aria-label="Mesafe kaydırıcısı"
              onChange={(e) => onUpdateChannel({ distanceM: Number(e.target.value) })}
            />
            <span className="mono" style={{ fontSize: '0.76rem', fontWeight: 700 }}>
              {activeDistance} m
            </span>
          </div>
        </div>

        {/* Sağ: Yarım Daire SNR & Shannon Kadranı */}
        <div className="rf-gauge-card">
          <svg viewBox="0 0 220 132" width="100%" height="132" aria-label="SNR kadranı">
            <path
              d={`M ${110 - gaugeRadius} 106 A ${gaugeRadius} ${gaugeRadius} 0 0 1 ${
                110 + gaugeRadius
              } 106`}
              fill="none"
              stroke="var(--border-strong)"
              strokeWidth="12"
              strokeLinecap="round"
            />
            <path
              d={`M ${110 - gaugeRadius} 106 A ${gaugeRadius} ${gaugeRadius} 0 0 1 ${
                110 + gaugeRadius
              } 106`}
              fill="none"
              stroke={beamColor}
              strokeWidth="12"
              strokeLinecap="round"
              strokeDasharray={gaugeArcLen}
              strokeDashoffset={gaugeOffset}
              style={{ transition: 'stroke-dashoffset 0.25s ease, stroke 0.2s ease' }}
            />
            <text
              x="110"
              y="88"
              textAnchor="middle"
              fontSize="28"
              fontWeight="700"
              fontFamily="Space Grotesk, sans-serif"
              fill="var(--text)"
            >
              {snrDb !== null ? `${snrDb.toFixed(1)}` : '-'}
            </text>
            <text
              x="110"
              y="108"
              textAnchor="middle"
              fontSize="11"
              fontFamily="JetBrains Mono, monospace"
              fill="var(--text-muted)"
            >
              SNR (dB)
            </text>
            <text x="26" y="126" fontSize="10" fontFamily="JetBrains Mono, monospace" fill="var(--text-muted)">
              -10
            </text>
            <text x="178" y="126" fontSize="10" fontFamily="JetBrains Mono, monospace" fill="var(--text-muted)">
              +40
            </text>
          </svg>

          <div className="rf-gauge-stats">
            <div>
              <span>Shannon</span>
              <strong className="mono">{formatCapacity(telemetry?.capacityMbps)}</strong>
            </div>
            <div>
              <span>FSPL</span>
              <strong className="mono">
                {telemetry?.fsplDb !== undefined && telemetry?.fsplDb !== null
                  ? `${telemetry.fsplDb.toFixed(1)} dB`
                  : '-'}
              </strong>
            </div>
            <div>
              <span>Gecikme</span>
              <strong className="mono">
                {telemetry?.latencyMs !== undefined && telemetry?.latencyMs !== null
                  ? `${telemetry.latencyMs.toFixed(2)} ms`
                  : '-'}
              </strong>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

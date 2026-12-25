interface AudioWaveformProps {
  level: number;
  active: boolean;
  listening?: boolean;
  label?: string;
  compact?: boolean;
}

const BAR_COUNT = 24;

// Ortada daha yüksek, kenarlarda daha alçak akustik zarf katsayıları
const ENVELOPE = Array.from({ length: BAR_COUNT }, (_, idx) => {
  const dist = Math.abs(idx - (BAR_COUNT - 1) / 2) / ((BAR_COUNT - 1) / 2);
  return Number((1 - dist * 0.68).toFixed(2));
});

export function AudioWaveform({
  level,
  active,
  listening = false,
  label,
  compact = false,
}: AudioWaveformProps) {
  const clamped = Math.max(0, Math.min(100, level));

  return (
    <div className={`waveform-wrap ${compact ? 'compact' : ''}`}>
      {label && <div className="waveform-label">{label}</div>}
      <div
        className={`waveform ${active ? 'active' : ''} ${listening ? 'listening' : ''}`}
        aria-label={label || 'Ses dalga formu'}
      >
        {ENVELOPE.map((weight, idx) => {
          const waveOffset = Math.sin(idx * 0.9) * 0.18 + 0.82;
          const heightPct = active
            ? Math.max(14, Math.min(100, clamped * weight * waveOffset + 12))
            : listening
              ? Math.round(28 + weight * 48)
              : Math.round(14 + weight * 14);

          return (
            <span
              key={idx}
              className="waveform-bar"
              style={{
                height: `${heightPct}%`,
                animationDelay: listening ? `${(idx % 8) * 90}ms` : undefined,
              }}
            />
          );
        })}
      </div>
    </div>
  );
}

export type FrequencyBandId = 'sub6' | 'mmwave' | 'thz' | 'ntn';
export type EnvironmentId = 'los' | 'nlos' | 'rain' | 'outage';

export interface ChannelConfig {
  band: FrequencyBandId;
  distanceM: number;
  environment: EnvironmentId;
}

export interface ChannelMetrics {
  band: FrequencyBandId;
  bandLabel: string;
  frequencyGhz: number;
  bandwidthMhz: number;
  distanceM: number;
  effectiveDistanceKm: number;
  environment: EnvironmentId;
  scenario: 'normal' | 'outage';
  layer: string;
  fsplDb: number;
  atmosphericLossDb: number;
  environmentLossDb: number;
  totalPathLossDb: number;
  rxPowerDbm: number;
  noiseFloorDbm: number;
  snrDb: number;
  capacityMbps: number;
  latencyMs: number;
  packetLossPct: number;
  isFallback: boolean;
}

export interface SemComMetrics {
  wordCount: number;
  estimatedSpeechSec: number;
  rawPcmBytes: number;
  opus24kBytes: number;
  payloadBytes: number;
  semComSavingPct: number;
  vsOpusSavingPct: number;
}

interface BandSpec {
  label: string;
  frequencyGhz: number;
  bandwidthMhz: number;
  txPowerDbm: number;
  antennaGainDb: number;
  atmosDbPerKm: number;
  baseLatencyMs: number;
  nlosLossDb: number;
  rainLossDb: number;
}

const BAND_SPECS: Record<FrequencyBandId, BandSpec> = {
  sub6: {
    label: 'Sub-6GHz (3.5 GHz)',
    frequencyGhz: 3.5,
    bandwidthMhz: 100,
    txPowerDbm: 33,
    antennaGainDb: 12,
    atmosDbPerKm: 0.01,
    baseLatencyMs: 2.2,
    nlosLossDb: 14,
    rainLossDb: 1,
  },
  mmwave: {
    label: 'mmWave (28 GHz)',
    frequencyGhz: 28,
    bandwidthMhz: 400,
    txPowerDbm: 30,
    antennaGainDb: 24,
    atmosDbPerKm: 0.15,
    baseLatencyMs: 1.2,
    nlosLossDb: 26,
    rainLossDb: 9,
  },
  thz: {
    label: '6G THz (140 GHz)',
    frequencyGhz: 140,
    bandwidthMhz: 2000,
    txPowerDbm: 26,
    antennaGainDb: 36,
    atmosDbPerKm: 18,
    baseLatencyMs: 0.6,
    nlosLossDb: 38,
    rainLossDb: 22,
  },
  ntn: {
    label: 'LEO Uydu NTN (20 GHz)',
    frequencyGhz: 20,
    bandwidthMhz: 250,
    txPowerDbm: 48,
    antennaGainDb: 44,
    atmosDbPerKm: 0.008,
    baseLatencyMs: 18.5,
    nlosLossDb: 16,
    rainLossDb: 7,
  },
};

const NOISE_FIGURE_DB = 7;
const MAX_SPECTRAL_EFFICIENCY = 8; // bps/Hz

/**
 * Gerçek fiziksel yol kaybı (FSPL + atmosferik soğurma + engel),
 * termal gürültü tabanı, SNR ve Shannon kapasitesini hesaplar.
 */
export function computeChannelMetrics(config: ChannelConfig, jitterDb = 0): ChannelMetrics {
  const spec = BAND_SPECS[config.band] || BAND_SPECS.thz;
  const clampedDistanceM = Math.max(5, Math.min(2000, Number(config.distanceM) || 120));

  // LEO uydu modunda 550 km irtifa üzerinden eğik mesafe
  const effectiveDistanceKm =
    config.band === 'ntn'
      ? Math.hypot(550, clampedDistanceM / 1000)
      : Math.max(0.005, clampedDistanceM / 1000);

  const freqMhz = spec.frequencyGhz * 1000;
  // FSPL(dB) = 20*log10(d_km) + 20*log10(f_MHz) + 32.45
  const fsplDb = 20 * Math.log10(effectiveDistanceKm) + 20 * Math.log10(freqMhz) + 32.45;
  const atmosphericLossDb = spec.atmosDbPerKm * effectiveDistanceKm;

  let environmentLossDb = 0;
  if (config.environment === 'nlos') environmentLossDb = spec.nlosLossDb;
  else if (config.environment === 'rain') environmentLossDb = spec.rainLossDb;
  else if (config.environment === 'outage') environmentLossDb = 70;

  const totalPathLossDb = fsplDb + atmosphericLossDb + environmentLossDb;
  const rxPowerDbm = spec.txPowerDbm + spec.antennaGainDb - totalPathLossDb;

  // Termal gürültü tabanı: -174 dBm/Hz + 10*log10(B_Hz) + NF
  const bandwidthHz = spec.bandwidthMhz * 1e6;
  const noiseFloorDbm = -174 + 10 * Math.log10(bandwidthHz) + NOISE_FIGURE_DB;

  const snrDb = rxPowerDbm - noiseFloorDbm + jitterDb;
  const snrLinear = Math.pow(10, snrDb / 10);

  const spectralEfficiency = Math.min(
    MAX_SPECTRAL_EFFICIENCY,
    Math.log2(1 + Math.max(0, snrLinear)),
  );
  const rawCapacityMbps = spec.bandwidthMhz * spectralEfficiency;
  const isFallback = config.environment === 'outage' || snrDb < 0;
  const capacityMbps = isFallback ? 0 : rawCapacityMbps;

  // SNR eşiğine göre paket kaybı eğrisi
  const packetLossPct = isFallback
    ? 100
    : Math.max(0, Math.min(100, 100 / (1 + Math.exp((snrDb - 2.5) * 0.65))));

  // Işık hızı yayılımı + baz işlem gecikmesi (+ zayıf SNR'da yeniden iletim cezası)
  const propMs = (effectiveDistanceKm / 300) * 1; // 300 km/ms
  const retryPenaltyMs = isFallback ? 42 : packetLossPct > 5 ? packetLossPct * 0.6 : 0;
  const latencyMs = spec.baseLatencyMs + propMs + retryPenaltyMs;

  return {
    band: config.band,
    bandLabel: spec.label,
    frequencyGhz: spec.frequencyGhz,
    bandwidthMhz: spec.bandwidthMhz,
    distanceM: clampedDistanceM,
    effectiveDistanceKm: Number(effectiveDistanceKm.toFixed(3)),
    environment: config.environment,
    scenario: isFallback ? 'outage' : 'normal',
    layer: isFallback ? 'Fallback (Webhook / SMS)' : spec.label,
    fsplDb: Number(fsplDb.toFixed(1)),
    atmosphericLossDb: Number(atmosphericLossDb.toFixed(2)),
    environmentLossDb: Number(environmentLossDb.toFixed(1)),
    totalPathLossDb: Number(totalPathLossDb.toFixed(1)),
    rxPowerDbm: Number(rxPowerDbm.toFixed(1)),
    noiseFloorDbm: Number(noiseFloorDbm.toFixed(1)),
    snrDb: Number(snrDb.toFixed(1)),
    capacityMbps: Number(capacityMbps.toFixed(1)),
    latencyMs: Number(latencyMs.toFixed(2)),
    packetLossPct: Number(packetLossPct.toFixed(1)),
    isFallback,
  };
}

/**
 * Sabit 1200 KB yerine konuşmanın gerçek kelime sayısından
 * tahmini 16 kHz / 16-bit PCM (32 KB/sn) ham ses boyutunu ve
 * 24 kbps Opus ses boyutunu hesaplayıp UTF-8 metin boyutuyla karşılaştırır.
 */
export function computeSemComMetrics(text: string): SemComMetrics {
  const clean = text.trim();
  const wordCount = clean ? clean.split(/\s+/).length : 1;
  // Ortalama doğal konuşma hızı: ~2.4 kelime/saniye
  const estimatedSpeechSec = Math.max(0.8, Number((wordCount / 2.4).toFixed(2)));
  const rawPcmBytes = Math.round(estimatedSpeechSec * 32000); // 16 kHz * 2 byte
  const opus24kBytes = Math.round(estimatedSpeechSec * 3000); // 24 kbps = 3 KB/sn
  const payloadBytes = Math.max(1, Buffer.byteLength(clean || ' ', 'utf8'));

  const semComSavingPct = Math.max(0, Math.min(99.99, (1 - payloadBytes / rawPcmBytes) * 100));
  const vsOpusSavingPct = Math.max(0, Math.min(99.99, (1 - payloadBytes / opus24kBytes) * 100));

  return {
    wordCount,
    estimatedSpeechSec,
    rawPcmBytes,
    opus24kBytes,
    payloadBytes,
    semComSavingPct: Number(semComSavingPct.toFixed(2)),
    vsOpusSavingPct: Number(vsOpusSavingPct.toFixed(2)),
  };
}

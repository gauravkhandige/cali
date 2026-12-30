import type { DayIndex, DaySlotType, IntensityMode } from '../types/training';

export const HOME_EQUIPMENT = ['floor', 'wall', 'parallettes', 'band'] as const;

export function getPlainSessionTitle(slotType: DaySlotType): string {
  switch (slotType) {
    case 'sa_a':
    case 'sa_b':
      return 'Straight-Arm Skills';
    case 'ba_a':
    case 'ba_b':
      return 'Bent-Arm Strength';
    case 'football_match':
      return 'Football Match Day';
    case 'football_a':
      return 'Football Power & Elasticity (45m)';
    case 'football_b':
      return 'Express Leg Rehab (25m)';
    case 'rest':
      return 'Rest & Recovery';
  }
}

export function getPlainSessionSubtitle(slotType: DaySlotType): string {
  switch (slotType) {
    case 'sa_a':
      return 'Holds & Press · Session A';
    case 'sa_b':
      return 'Holds & Press · Session B';
    case 'ba_a':
      return 'HSPU & Pull · Session A';
    case 'ba_b':
      return 'HSPU & Pull · Session B';
    case 'football_match':
      return 'Match (~90m) · Light flush (~10m)';
    case 'football_a':
      return 'Legs, tendons & sprint power';
    case 'football_b':
      return 'Quick lower-body tendon work';
    case 'rest':
      return 'Recover tendons & stay loose';
  }
}

export function getPlainSlotBadge(slotType: DaySlotType): string {
  switch (slotType) {
    case 'sa_a':
    case 'sa_b':
      return 'Straight-Arm';
    case 'ba_a':
    case 'ba_b':
      return 'Bent-Arm';
    case 'football_match':
      return 'Match';
    case 'football_a':
      return 'Football 45m';
    case 'football_b':
      return 'Football 25m';
    case 'rest':
      return 'Rest';
  }
}

export function getPlainGtgDayLabel(
  slotType: DaySlotType,
  isDeload: boolean,
  overrideFull: boolean
): { short: string; detail: string; tapered: boolean } {
  if (overrideFull) {
    return {
      short: 'Full GtG',
      detail: 'Full daily practice (override active)',
      tapered: false,
    };
  }
  if (slotType === 'football_match') {
    return {
      short: 'Light GtG',
      detail: 'Tapered for match legs — 1–2 easy sets per move',
      tapered: true,
    };
  }
  if (isDeload) {
    return {
      short: 'Light GtG',
      detail: 'Deload week taper — half sets to stay fresh',
      tapered: true,
    };
  }
  return {
    short: 'Full GtG',
    detail: '4–6 fresh sets spread across the day',
    tapered: false,
  };
}

export function formatPlainTempo(raw: string): string {
  const s = raw.trim();
  if (!s) return s;

  // Match patterns like "Tempo 4-1-X", "Tempo 3-0-X (Lower)", "5-2-X", etc.
  const match = s.match(/^(?:Tempo\s+)?(\d+)\s*-\s*(\d+)\s*-\s*([X\d]+)(?:\s*\(([^)]+)\))?$/i);
  if (match) {
    const [, down, pause, up, note] = match;
    const parts: string[] = [];
    if (down !== '0') parts.push(`${down}s down`);
    if (pause !== '0') parts.push(`${pause}s pause`);
    if (/^x$/i.test(up)) {
      parts.push('fast up');
    } else if (up !== '0') {
      parts.push(`${up}s up`);
    }
    const base = parts.join(' · ') || s;
    return note ? `${base} (${note})` : base;
  }

  // Handle "2s Dead-Stop" / "Strict Lock · 0° Bend" / "Hold" cleanly
  return s
    .replace(/\b0°\s*Lock\b/gi, 'Straight elbows')
    .replace(/\b0°\s*Elbow(?:s)?\b/gi, 'Straight elbows')
    .replace(/\b0°\s*Bend\b/gi, 'Straight elbows')
    .replace(/\bPPT\b/g, 'Tucked hips')
    .replace(/\bRTO\b/g, 'Palms turned out');
}

export function formatPlainEffort(raw: string): string {
  const s = raw.trim();
  if (!s) return s;

  const bandMatch = s.match(
    /(?:(?:heavy|medium|med|light|micro)(?:→(?:heavy|medium|med|light|micro|free))?\s*band)/i
  );
  const bandTag = bandMatch ? bandMatch[0] : undefined;
  const hasDeload = /\bdeload\b/i.test(s);

  const appendDeload = (text: string): string =>
    hasDeload && !/deload/i.test(text) ? `${text} · Deload` : text;

  // Check percentages first ("65% Max Hold", "63% Max · RPE 8", "70% Max")
  const pctMatch = s.match(/(\d+)\s*%\s*(?:Max(?:\s+Hold)?)?/i);
  if (pctMatch) {
    const pct = Number(pctMatch[1]);
    const prefix =
      pct <= 60
        ? `Easy crisp hold (~${pct}% max)`
        : pct <= 70
          ? `Crisp hold (~${pct}% max)`
          : `Strong hold (~${pct}% max)`;
    const withBand = bandTag ? `${prefix} · ${bandTag}` : prefix;
    return appendDeload(withBand);
  }

  const withBandPrefix = (label: string): string =>
    bandTag ? `${bandTag} · ${label}` : label;

  if (/RPE\s*≤\s*6/i.test(s) || /RPE\s*[1-5]\b/i.test(s)) {
    if (/warmup|warm-up|prime/i.test(s)) return appendDeload(withBandPrefix('Easy warm-up'));
    return appendDeload(withBandPrefix('Fresh (never struggle)'));
  }
  if (/RPE\s*9(?:\.5)?\b/i.test(s)) {
    return appendDeload(withBandPrefix('Very hard (1 rep left)'));
  }
  if (/RPE\s*8\.5\b/i.test(s) || /RPE\s*8[–-]9/i.test(s)) {
    return appendDeload(withBandPrefix('Hard (1–2 reps left)'));
  }
  if (/RPE\s*8\b/i.test(s)) {
    return appendDeload(withBandPrefix('Solid effort (2 reps left)'));
  }
  if (/RPE\s*7\.5\b/i.test(s) || /RPE\s*7[–-]8/i.test(s)) {
    return appendDeload(withBandPrefix('Crisp (2–3 reps left)'));
  }
  if (/RPE\s*7\b/i.test(s)) {
    return hasDeload
      ? withBandPrefix('Light & crisp (deload)')
      : withBandPrefix('Light & crisp (3 left)');
  }
  if (/RPE\s*6\b/i.test(s)) {
    return appendDeload(withBandPrefix('Fresh (plenty left)'));
  }

  return appendDeload(s.replace(/\bRPE\s*/gi, 'Effort '));
}

export function formatPlainRest(raw: string): string {
  return raw
    .trim()
    .replace(/^Pair w\/\s*/i, 'Alternate with ')
    .replace(/\b90s\s*alt\b/i, '~90s rest')
    .replace(/\b2m\s*alt\b/i, '~2 min rest')
    .replace(/\b(\d+)m\b/g, '$1 min')
    .replace(/RPE\s*≤\s*6/gi, 'fresh effort');
}

export function formatPlainText(raw: string): string {
  return raw
    .trim()
    .replace(/^Role:\s*/i, '')
    .replace(/\bTempo\s+(\d+)\s*-\s*(\d+)\s*-\s*([X\d]+)\b/gi, (_, d, p, u) =>
      formatPlainTempo(`Tempo ${d}-${p}-${u}`)
    )
    .replace(/@\s*(\d+)\s*-\s*(\d+)\s*-\s*([X\d]+)\b/gi, (_, d, p, u) =>
      `(${formatPlainTempo(`Tempo ${d}-${p}-${u}`)})`
    )
    .replace(/\b(\d+)%\s*Prilepin\s*wave\b/gi, '~$1% max crisp hold')
    .replace(/\bPrilepin\s*wave\b/gi, 'crisp hold wave')
    .replace(/\bPrilepin\b/gi, 'crisp hold')
    .replace(/\bCTW\b/g, 'Chest-to-Wall')
    .replace(/\bBTW\b/g, 'Back-to-Wall')
    .replace(/\bRPE\s*≤\s*6\b/gi, 'fresh (never struggle)')
    .replace(/\bRPE\s*9(?:\.5)?\b/gi, 'very hard (1 rep left)')
    .replace(/\bRPE\s*8\.5\b/gi, 'hard (1–2 reps left)')
    .replace(/\bRPE\s*8[–-]9\b/gi, 'hard (1–2 reps left)')
    .replace(/\bRPE\s*8\b/gi, 'solid (2 reps left)')
    .replace(/\bRPE\s*7\.5\b/gi, 'crisp (2–3 reps left)')
    .replace(/\bRPE\s*7\b/gi, 'light & crisp')
    .replace(/\bSA-A\b/g, 'Straight-Arm Skills A')
    .replace(/\bSA-B\b/g, 'Straight-Arm Skills B')
    .replace(/\bBA-A\b/g, 'Bent-Arm Strength A')
    .replace(/\bBA-B\b/g, 'Bent-Arm Strength B')
    .replace(/\b0°\s*Lock\b/gi, 'Straight elbows')
    .replace(/\bPPT\b/g, 'tucked hips')
    .replace(/\bRTO\b/g, 'palms turned out');
}

export function getPlainModePill(mode: IntensityMode): string {
  if (mode === 'full') return '100%';
  if (mode === 'moderate') return '85%';
  return 'C-Safe';
}

export function getPlainModeName(mode: IntensityMode): string {
  if (mode === 'full') return '100% Full Send';
  if (mode === 'moderate') return '85% Moderate';
  return 'Cervical-Safe';
}

export function getPlainWaveLabel(
  waveStage: 'accumulation' | 'volume' | 'peak' | 'deload'
): string {
  switch (waveStage) {
    case 'accumulation':
      return 'Base';
    case 'volume':
      return 'Build';
    case 'peak':
      return 'Peak';
    case 'deload':
      return 'Deload & Test';
  }
}

export interface TendonReadinessSummary {
  tendons: string;
  tendonsTone: 'good' | 'caution';
  freshness: string;
  freshnessTone: 'good' | 'caution';
  detail?: string;
}

export function getTendonReadiness(
  schedule: Record<DayIndex, DaySlotType>,
  dayIndex: DayIndex,
  isDeload: boolean
): TendonReadinessSummary {
  const prevDay = ((dayIndex + 6) % 7) as DayIndex;
  const todaySlot = schedule[dayIndex];
  const prevSlot = schedule[prevDay];

  const isSA = (s: DaySlotType) => s === 'sa_a' || s === 'sa_b';
  const isBA = (s: DaySlotType) => s === 'ba_a' || s === 'ba_b';
  const isFoot = (s: DaySlotType) =>
    s === 'football_match' || s === 'football_a' || s === 'football_b';

  if (isDeload) {
    return {
      tendons: 'Deload week — extra tendon recovery',
      tendonsTone: 'good',
      freshness: 'High freshness (test gates)',
      freshnessTone: 'good',
    };
  }

  if (isSA(todaySlot) && isSA(prevSlot)) {
    return {
      tendons: 'Back-to-back straight-arm stress',
      tendonsTone: 'caution',
      freshness: 'Elbows/shoulders may feel stiff',
      freshnessTone: 'caution',
      detail: 'Spread Holds & Press days apart for 72h tendon recovery.',
    };
  }

  if (isBA(todaySlot) && isBA(prevSlot)) {
    return {
      tendons: 'Back-to-back pressing/pulling load',
      tendonsTone: 'caution',
      freshness: 'Trim 1 set or switch to 85% if sluggish',
      freshnessTone: 'caution',
      detail: 'Alternating Straight-Arm and Bent-Arm days keeps joints fresher.',
    };
  }

  if (todaySlot === 'football_match' && prevSlot === 'football_a') {
    return {
      tendons: 'Upper tendons fresh',
      tendonsTone: 'good',
      freshness: 'Heavy legs before match day',
      freshnessTone: 'caution',
      detail: 'Move the 45m Football Power session away from Match Day.',
    };
  }

  if (isFoot(todaySlot)) {
    return {
      tendons: 'Upper-body tendons resting',
      tendonsTone: 'good',
      freshness: todaySlot === 'football_match' ? 'Match priority — light GtG only' : 'Lower body focus',
      freshnessTone: 'good',
    };
  }

  if (todaySlot === 'rest') {
    return {
      tendons: 'Recovering & adapting',
      tendonsTone: 'good',
      freshness: 'Ideal for light GtG + evening physio',
      freshnessTone: 'good',
    };
  }

  return {
    tendons: 'Elbows & shoulders fresh',
    tendonsTone: 'good',
    freshness: prevSlot === 'rest' || isFoot(prevSlot) ? 'Well rested for quality work' : 'Solid — alternating split',
    freshnessTone: 'good',
  };
}

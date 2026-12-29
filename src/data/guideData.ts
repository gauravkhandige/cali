export interface GuideSection {
  id: string;
  title: string;
  summary: string;
  bullets: string[];
  callout?: string;
}

export interface WalkthroughWeekRow {
  day: string;
  morning: string;
  gtg: string;
  evening: string;
  tag: 'sa' | 'ba' | 'football' | 'rest';
}

export interface WalkthroughWaveRow {
  week: string;
  stage: string;
  prescription: string;
  effort: string;
}

export interface WalkthroughLadderStep {
  phase: string;
  exercise: string;
  bridge: string;
}

export const HOW_TO_USE_SECTIONS: GuideSection[] = [
  {
    id: 'daily-order',
    title: '1. Your Daily Order (Morning to Night)',
    summary:
      'Every day runs in the same calm 4-step order so you wake up joints before loading, practice skills fresh, and protect your neck at night.',
    bullets: [
      'Step 1 · Morning Warm-Up (5 min): Light shoulder-blade, rotator cuff, and wrist wake-up drills. Never enough to tire stabilizers before heavy skills.',
      'Step 2 · Morning Gym (≤ 55 min): Paired skill and strength rounds (A1/A2, B1/B2, C1/C2) done while your nervous system is sharpest.',
      'Step 3 · All-Day Practice (GtG, 5–10 min total): Spread 4–6 very fresh, short sets across home or office (45–60 min apart).',
      'Step 4 · Evening Physio (10–15 min): Heat pack, 3×30s neck extensions, light shoulder/upper-back work, stretches, and cold pack finish.',
    ],
    callout:
      'Why evening neck work? Doing full 3×30s neck extensions and fatigue-heavy rehab after training protects C5–C7 discs without weakening stability under inverted holds.',
  },
  {
    id: 'weekly-rhythm',
    title: '2. Why Straight-Arm & Bent-Arm Are Split',
    summary:
      'Straight-arm holds (Planche, Lever, Press) stress elbow and shoulder tendons differently than bent-arm pushing and pulling (HSPU, Pull-Ups).',
    bullets: [
      'Mon & Thu — Straight-Arm Skills (Holds & Press): Locked-elbow strength, compression, and balance line work.',
      'Tue & Fri — Bent-Arm Strength (HSPU & Pull): Overhead pushing, vertical/horizontal pulling, and heavy carryover sets.',
      '72-hour tendon gap: Splitting straight-arm and bent-arm days lets elbows and shoulders recover between heavy tendon sessions.',
      'Wed & Sat — Football protected: Legs stay fresh for matches, while Football lower-body templates plug in anytime you skip a match.',
    ],
  },
  {
    id: 'paired-sets',
    title: '3. Paired Sets & Stop Rules',
    summary:
      'Pairing opposite movements lets you hit real rest times inside a strict 55–60 minute morning gym window.',
    bullets: [
      'How to run Pair A: Do A1 → Rest ~90s → Do A2 → Rest ~90s → Repeat all rounds.',
      'Why it works: Pushing rests while pulling works, so every muscle gets 3+ full minutes of recovery between sets.',
      'Stop rules beat ugly reps: End any set the second elbows bend on a straight-arm hold, hips sag, or reps turn into a grind.',
      'Need to check form? Tap any exercise card for its 2-frame diagram, exact setup cues, YouTube search, and instant easier/harder swap.',
    ],
  },
  {
    id: 'gtg-rules',
    title: '4. How to Run Grease the Groove (GtG)',
    summary:
      'GtG teaches your nervous system hard skills faster by practicing clean reps often — never chasing fatigue.',
    bullets: [
      'Effort rule: Keep every set fresh (50–60% of your max hold or clean reps — never struggle or grind).',
      'Spacing rule: Spread 4–6 sets across the day, at least 45–60 min apart.',
      'Automatic taper: On Football Match Days and Week 4 Deloads, Today trims GtG to light feeler sets (with a 1-tap override if you feel bouncy).',
      'No timers needed: Just tap each bubble on Today as you finish a fresh set to keep your place.',
    ],
  },
  {
    id: 'progress-system',
    title: '5. How Progress Happens (No Spreadsheet Needed)',
    summary:
      'You never need to guess weight jumps or log endless numbers — the plan steps you forward automatically.',
    bullets: [
      '3-build + 1-deload wave: Every 4-week phase builds Week 1 (Base) → Week 2 (Build) → Week 3 (Peak), then drops ~40% sets in Week 4 (Deload & Test).',
      'Micro-steps bridge big gaps: Progress uses concrete dials — pad height (3→2→1→flat), band thickness (medium→light→micro→free), and slow lowering tempo.',
      'When stuck: Tap "I’m Stuck Here" inside Skill Map (or Coach Check-In after a session) to rewire Block B, Block C, and rest mobility to your exact limiter.',
      'Safety dial (top-right): Stay on 100% Full Send by default. Tap 85% on tired days, or C-Safe if your neck/shoulders feel stiff — without permanently lowering your plan.',
    ],
  },
];

export const HSPU_WEEK_BLUEPRINT: WalkthroughWeekRow[] = [
  {
    day: 'Mon',
    morning: 'Straight-Arm Skills · Press lowers & lever maint',
    gtg: 'Full (HS, Tuck PL, MU)',
    evening: 'Heat → Neck 3×30s → Cuff → Cold',
    tag: 'sa',
  },
  {
    day: 'Tue',
    morning: 'Bent-Arm Strength · Box Pike / Wall HSPU + Dips',
    gtg: 'Full (HS, Tuck PL, MU)',
    evening: 'Heat → Neck 3×30s → Rows → Cold',
    tag: 'ba',
  },
  {
    day: 'Wed',
    morning: 'Football Match Day (legs priority)',
    gtg: 'Light taper (1–2 easy sets)',
    evening: 'Easy flush + hip flexor stretch',
    tag: 'football',
  },
  {
    day: 'Thu',
    morning: 'Straight-Arm Skills · Tip-toe floats & compression',
    gtg: 'Full (HS, Tuck PL, MU)',
    evening: 'Heat → Neck 3×30s → Raises → Cold',
    tag: 'sa',
  },
  {
    day: 'Fri',
    morning: 'Bent-Arm Strength · HSPU volume + Weighted Pull',
    gtg: 'Full (HS, Tuck PL, MU)',
    evening: 'Heat → Neck 3×30s → Stretches → Cold',
    tag: 'ba',
  },
  {
    day: 'Sat',
    morning: 'Weekend Football Match (or 45m/25m leg option)',
    gtg: 'Light taper (1–2 easy sets)',
    evening: 'Light mobility + cold pack if tight',
    tag: 'football',
  },
  {
    day: 'Sun',
    morning: 'Rest & Recovery (joints adapt)',
    gtg: 'Full fresh skill practice',
    evening: 'Full PM Physio & Cervical Care',
    tag: 'rest',
  },
];

export const HSPU_PHASE1_WAVE: WalkthroughWaveRow[] = [
  {
    week: 'Week 1',
    stage: 'Base',
    prescription: '4 × 4 reps · 3s down · 1s pause · fast up',
    effort: 'Solid (2 reps left)',
  },
  {
    week: 'Week 2',
    stage: 'Build',
    prescription: '4 × 5 reps · 3s down · 1s pause · fast up',
    effort: 'Hard (1–2 reps left)',
  },
  {
    week: 'Week 3',
    stage: 'Peak',
    prescription: '5 × 4 reps · 4s down · 1s pause · fast up',
    effort: 'Very hard (1 rep left)',
  },
  {
    week: 'Week 4',
    stage: 'Deload & Test',
    prescription: '3 × 3 crisp reps · test pass gate',
    effort: 'Light & crisp (3 left)',
  },
];

export const HSPU_24WEEK_LADDER: WalkthroughLadderStep[] = [
  {
    phase: 'Phase 1 (W1–W4)',
    exercise: 'Elevated Box Pike Push-Ups (Low Parallettes)',
    bridge: 'Feet higher → deeper head touch → 1–2s dead-stop pause',
  },
  {
    phase: 'Phase 2 (W5–W8)',
    exercise: '5s Chest-to-Wall Parallette Eccentrics',
    bridge: 'Control 3s → 4s → 5s slow lower with elbows forward',
  },
  {
    phase: 'Phase 3 (W9–W12)',
    exercise: 'Pad-Stack Chest-to-Wall HSPU',
    bridge: '3 pads → 2 pads → 1 pad → flat parallette depth',
  },
  {
    phase: 'Phase 4 (W13–W16)',
    exercise: 'Full-ROM Chest-to-Wall Parallette HSPU',
    bridge: 'Clean stacked reps touching head between handles',
  },
  {
    phase: 'Phase 5 (W17–W20)',
    exercise: 'Freestanding HSPU Negatives',
    bridge: 'Catch balance → slow 4–5s lower → reset clean',
  },
  {
    phase: 'Phase 6 (W21–W24)',
    exercise: 'Freestanding Handstand Push-Up',
    bridge: 'Full lockout control + clean unassisted singles & doubles',
  },
];

export const HSPU_ADJUSTMENT_EXAMPLES = [
  {
    title: 'Scenario A · Week 6: Stuck at the bottom of Wall HSPU',
    action: 'Open Skill Map → tap "I’m Stuck Here" → pick "Bottom pushing power".',
    result:
      'Your program immediately swaps Block B to 2s dead-stop bottom-pause partial wall HSPUs and prioritizes deep weighted dips in Block C so you blast past the sticking point.',
  },
  {
    title: 'Scenario B · Neck feels stiff after a long desk day',
    action: 'Tap the intensity pill in the top bar → switch 100% to C-Safe for today.',
    result:
      'Heavy inverted wall pressing temporarily swaps to elevated pike and overhead dumbbell work. Your base plan stays untouched — tap back to 100% when fresh.',
  },
];

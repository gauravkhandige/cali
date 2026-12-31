import { DEFAULT_BOTTLENECKS } from '../data/defaults';
import { getLadderRung } from '../data/skillLadders';
import type {
  AthleteProfile,
  BottleneckId,
  BottleneckOption,
  CoachCheckIn,
  IntensityMode,
  PersistedState,
  PrimaryGoalId,
  SkillId,
} from '../types/training';

export interface BottleneckRewire {
  blockBExerciseId: string;
  blockBRole: string;
  blockCExerciseId: string;
  blockCRole: string;
  restMobilityId: string;
  restMobilityNote: string;
  gtgHint?: string;
  sessionIntentAddon?: string;
}

export const BOTTLENECK_OPTIONS: Record<PrimaryGoalId, BottleneckOption[]> = {
  hspu: [
    {
      id: 'bottom_sticking_point',
      skillId: 'hspu',
      label: 'Bottom Sticking Point',
      shortLabel: 'Bottom Stick',
      summary: 'Stalls leaving the head pad or deep bottom tripod position.',
      blockBFocus: 'Wall HSPU Partial ROM (2s dead-stop bottom pauses)',
      blockCFocus: 'Deep Weighted Dips (shoulder-extension pressing strength)',
      mobilityFocus: 'Bench Thoracic Opener (overhead clearance)',
    },
    {
      id: 'overhead_pressing_force',
      skillId: 'hspu',
      label: 'Overhead Pressing Force',
      shortLabel: 'OH Force',
      summary: 'Struggles to press bodyweight smoothly through mid-to-top range.',
      blockBFocus: 'Wall HSPU Eccentric (5s controlled lowers)',
      blockCFocus: 'Seated Dumbbell Overhead Press (vertical force hypertrophy)',
      mobilityFocus: 'Couch Stretch (stacked ribs without low-back arch)',
    },
    {
      id: 'freestanding_balance',
      skillId: 'hspu',
      label: 'Freestanding Balance',
      shortLabel: 'HS Balance',
      summary: 'Strong against the wall but loses stacked line away from support.',
      blockBFocus: 'Wall Heel Pulls (fingertip save & quiet line reflex)',
      blockCFocus: 'Weighted Dips (lockout reserve without neck fatigue)',
      mobilityFocus: 'Active Hollow Hang (stacked shoulder line)',
    },
  ],
  press_hs: [
    {
      id: 'hip_flexor_compression',
      skillId: 'press_hs',
      label: 'Hip-Flexor Compression',
      shortLabel: 'Compression',
      summary: 'Hips cannot stack tightly over wrists before feet lift off floor.',
      blockBFocus: 'CTW Straddle Press Negative (5s slow compression lowers)',
      blockCFocus: 'Straight-Arm Pulldown (0° lat support)',
      mobilityFocus: 'Seated Straddle Compression (active thigh-to-rib lift)',
    },
    {
      id: 'shoulder_protraction_lean',
      skillId: 'press_hs',
      label: 'Shoulder Protraction & Lean',
      shortLabel: 'SA Lean',
      summary: 'Shoulders collapse behind wrists or bend elbows during liftoff.',
      blockBFocus: 'Wall Tiptoe Press Float (stacked wrist-shift holds)',
      blockCFocus: 'Scapula Push-Up (serratus dome endurance)',
      mobilityFocus: 'Planche Lean (short 0° wrist-shift primer)',
    },
    {
      id: 'handstand_line_stability',
      skillId: 'press_hs',
      label: 'Handstand Line Stability',
      shortLabel: 'Line Stability',
      summary: 'Presses up cleanly but overshoots or bails before locking top line.',
      blockBFocus: 'Wall Heel Pulls (stacked fingertip catch & quiet top)',
      blockCFocus: 'Band Face Pull (overhead scapular stack armor)',
      mobilityFocus: 'Seated Pancake Stretch (chest-forward pelvis tilt)',
    },
  ],
  front_lever: [
    {
      id: 'scapular_depression_lockout',
      skillId: 'front_lever',
      label: 'Scapular Depression Lockout',
      shortLabel: 'Scap Lock',
      summary: 'Upper traps shrug or shoulders round forward during horizontal holds.',
      blockBFocus: 'Band-Assisted Full FL (0° depressed horizontal line)',
      blockCFocus: 'Straight-Arm Pulldown (heavy lat depression)',
      mobilityFocus: 'Seated Pike Compression (hollow rib anchor)',
    },
    {
      id: 'dynamic_pulling_force',
      skillId: 'front_lever',
      label: 'Dynamic Pulling Force',
      shortLabel: 'Pull Force',
      summary: 'Lacks raw pulling torque to enter, pull through, or hold lever angle.',
      blockBFocus: 'Front Lever Raise / Pull (straight-arm pulling power)',
      blockCFocus: 'Weighted Pull-Up (heavy vertical pulling base)',
      mobilityFocus: 'Couch Stretch (flat PPT hip extension)',
    },
    {
      id: 'midline_pelvic_tension',
      skillId: 'front_lever',
      label: 'Midline & Pelvic Tension',
      shortLabel: 'PPT Core',
      summary: 'Hips sag or lower back arches even when lats feel strong.',
      blockBFocus: 'Dragon Flag Negative (full-body anti-extension core)',
      blockCFocus: 'Weighted Pull-Up (strict PPT rib-to-pelvis lock)',
      mobilityFocus: 'Hollow Body Hold (posterior pelvic tilt lock)',
    },
  ],
  planche: [
    {
      id: 'sa_lean_tendon_tolerance',
      skillId: 'planche',
      label: 'Straight-Arm Lean Tolerance',
      shortLabel: 'SA Tendons',
      summary: 'Wrists or distal biceps limit forward shoulder lean past fingertips.',
      blockBFocus: 'Planche Lean (measured-cm straight-arm holds)',
      blockCFocus: 'Zanetti Dumbbell Raise (0° anterior-delt isolation)',
      mobilityFocus: 'Seated Pancake Stretch (hip-hinge & wrist reset)',
    },
    {
      id: 'ba_pushing_carryover',
      skillId: 'planche',
      label: 'Bent-Arm Pushing Carryover',
      shortLabel: 'BA Power',
      summary: 'Tolerates lean angle but lacks raw pushing horsepower & protraction.',
      blockBFocus: 'Pseudo Planche Push-Up (2s top protraction dome)',
      blockCFocus: 'Weighted Decline Push-Up (horizontal pressing mass)',
      mobilityFocus: 'Scapula Push-Up (active serratus dome)',
    },
  ],
  muscle_up: [
    {
      id: 'explosive_high_pull',
      skillId: 'muscle_up',
      label: 'Explosive High Pull',
      shortLabel: 'High Pull',
      summary: 'Pull tops out at chin/collarbone instead of clearing sternum/ribs.',
      blockBFocus: 'Explosive High Pull-Up (sternum-to-bar power)',
      blockCFocus: 'Weighted Pull-Up (pulling velocity & force reserve)',
      mobilityFocus: 'Couch Stretch (keep hollow body without kip)',
    },
    {
      id: 'false_grip_transition',
      skillId: 'muscle_up',
      label: 'False-Grip & Transition',
      shortLabel: 'Transition',
      summary: 'Clears pull height but chicken-wings or stalls rolling over the bar.',
      blockBFocus: 'Muscle-Up Transition Negative (slow symmetric turnover)',
      blockCFocus: 'Straight-Bar Dip (deep rib catch & lockout)',
      mobilityFocus: 'Seated Pike Compression (quiet bar clearance)',
    },
  ],
};

const BOTTLENECK_REWIRES: Record<BottleneckId, BottleneckRewire> = {
  bottom_sticking_point: {
    blockBExerciseId: 'hspu_wall_partial',
    blockBRole: 'Sticking-Point Press (2s Dead-Stop Bottom)',
    blockCExerciseId: 'w_dip',
    blockCRole: 'Deep Weighted Dip Lockout Builder',
    restMobilityId: 'thoracic_extension_bench',
    restMobilityNote: 'Bench Thoracic Opener — 45s overhead clearance',
    sessionIntentAddon: 'Attack bottom HSPU sticking point with dead-stop pauses & deep dips.',
  },
  overhead_pressing_force: {
    blockBExerciseId: 'hspu_wall_eccentric',
    blockBRole: '5s Eccentric Overhead Force Builder',
    blockCExerciseId: 'db_overhead_press',
    blockCRole: 'Strict Overhead Hypertrophy Transfer',
    restMobilityId: 'mob_couch_stretch',
    restMobilityNote: 'Couch Stretch — 45s / side to hold stacked ribs',
    sessionIntentAddon: 'Prioritize slow eccentric control and vertical pressing force.',
  },
  freestanding_balance: {
    blockBExerciseId: 'hs_wall_heel_pull',
    blockBRole: 'Fingertip Save & Line Balance Transfer',
    blockCExerciseId: 'w_dip',
    blockCRole: 'Overhead Lockout Reserve Builder',
    restMobilityId: 'bar_hang_hollow',
    restMobilityNote: 'Active Hollow Hang — 25s stacked shoulder line',
    gtgHint: 'Add +1–2 crisp freestanding kick-up micro-sets daily',
    sessionIntentAddon: 'Build quiet freestanding line & save reflex for unassisted HSPU.',
  },
  hip_flexor_compression: {
    blockBExerciseId: 'press_ctw_straddle_neg',
    blockBRole: '5s Straddle Press Lower & Compression',
    blockCExerciseId: 'sa_pulldown_straight_arm',
    blockCRole: '0° Straight-Arm Scapular Support',
    restMobilityId: 'press_seated_compression',
    restMobilityNote: 'Seated Straddle Compression — 20s active thigh lift',
    sessionIntentAddon: 'Close hip-to-rib compression gap via 5s lowers & active lifts.',
  },
  shoulder_protraction_lean: {
    blockBExerciseId: 'press_wall_tiptoe_float',
    blockBRole: 'Stacked Forward-Lean Float Entry',
    blockCExerciseId: 'scapula_pushup',
    blockCRole: 'Serratus Protraction Dome Endurance',
    restMobilityId: 'pl_planche_lean',
    restMobilityNote: 'Light Planche Lean — 15s stacked wrist shift',
    sessionIntentAddon: 'Push shoulders past wrists cleanly with 0° locked dome.',
  },
  handstand_line_stability: {
    blockBExerciseId: 'hs_wall_heel_pull',
    blockBRole: 'Quiet Stacked Line & Catch Drill',
    blockCExerciseId: 'face_pull_band',
    blockCRole: 'Rear-Delt & Overhead Stack Armor',
    restMobilityId: 'mob_pancake_stretch',
    restMobilityNote: 'Pancake Stretch — 45s chest-forward pelvis tilt',
    gtgHint: 'Prioritize freestanding HS line catch consistency before unassisted liftoffs',
    sessionIntentAddon: 'Anchor stacked handstand balance so every press lands quiet.',
  },
  scapular_depression_lockout: {
    blockBExerciseId: 'fl_band_full',
    blockBRole: 'Full-Line Depressed Scap Lockout',
    blockCExerciseId: 'sa_pulldown_straight_arm',
    blockCRole: 'Heavy Straight-Arm Lat Depression',
    restMobilityId: 'mob_pike_compression',
    restMobilityNote: 'Seated Pike Compression — 20s hollow rib anchor',
    sessionIntentAddon: 'Lock shoulder blades depressed at 0° elbow angle.',
  },
  dynamic_pulling_force: {
    blockBExerciseId: 'fl_raise_pull',
    blockBRole: 'Dynamic Straight-Arm Lever Pull Power',
    blockCExerciseId: 'w_pullup',
    blockCRole: 'Heavy Weighted Pulling Force Base',
    restMobilityId: 'mob_couch_stretch',
    restMobilityNote: 'Couch Stretch — 45s / side for flat PPT hips',
    sessionIntentAddon: 'Build explosive pulling torque through the full FL arc.',
  },
  midline_pelvic_tension: {
    blockBExerciseId: 'dragon_flag_neg',
    blockBRole: 'Full-Body Anti-Extension Lever Core',
    blockCExerciseId: 'w_pullup',
    blockCRole: 'Weighted Vertical Pull Under PPT',
    restMobilityId: 'hollow_body_rock',
    restMobilityNote: 'Hollow Body Hold — 25s posterior pelvic tilt lock',
    sessionIntentAddon: 'Glue ribs to pelvis so hips never pike or sag in lever holds.',
  },
  sa_lean_tendon_tolerance: {
    blockBExerciseId: 'pl_planche_lean',
    blockBRole: 'Measured-cm SA Lean Tendon Conditioning',
    blockCExerciseId: 'pl_zanetti_raise',
    blockCRole: 'Anterior Delt 0° Straight-Arm Isolation',
    restMobilityId: 'mob_pancake_stretch',
    restMobilityNote: 'Pancake Stretch — 45s hip-hinge & wrist reset',
    sessionIntentAddon: 'Condition biceps/wrist tendons with measured straight-arm leans.',
  },
  ba_pushing_carryover: {
    blockBExerciseId: 'pseudo_planche_pushup',
    blockBRole: 'BA-to-Planche Push (2s Top Protraction)',
    blockCExerciseId: 'w_decline_pushup',
    blockCRole: 'Weighted Horizontal Pushing Carryover',
    restMobilityId: 'scapula_pushup',
    restMobilityNote: 'Scapula Push-Up — 10 slow domed reps',
    sessionIntentAddon: 'Drive raw anterior-delt & horizontal pushing strength into planche.',
  },
  explosive_high_pull: {
    blockBExerciseId: 'mu_explosive_pullup',
    blockBRole: 'Explosive Sternum High-Pull Engine',
    blockCExerciseId: 'w_pullup',
    blockCRole: 'Weighted Pulling Speed & Force Reserve',
    restMobilityId: 'mob_couch_stretch',
    restMobilityNote: 'Couch Stretch — 45s / side to kill kip/arch',
    sessionIntentAddon: 'Maximize sternum pull height before attempting turnover.',
  },
  false_grip_transition: {
    blockBExerciseId: 'mu_transition_neg',
    blockBRole: 'Slow Transition Turnover Groove Control',
    blockCExerciseId: 'mu_straight_bar_dip',
    blockCRole: 'Deep Straight-Bar Catch & Press Lockout',
    restMobilityId: 'mob_pike_compression',
    restMobilityNote: 'Pike Compression — 20s quiet bar clearance',
    sessionIntentAddon: 'Own the wrist roll & bar-at-ribs turnover with zero chicken wing.',
  },
};

/**
 * Returns the BottleneckOption metadata for a given flagship skill and ID.
 */
export function getBottleneckOption(
  skillId: PrimaryGoalId,
  id: BottleneckId
): BottleneckOption | undefined {
  return BOTTLENECK_OPTIONS[skillId]?.find((opt) => opt.id === id);
}

/**
 * Resolves the athlete's active bottleneck for a flagship skill, falling back
 * to DEFAULT_BOTTLENECKS when unset or mismatched.
 */
export function getActiveBottleneck(
  profile: AthleteProfile,
  skillId: PrimaryGoalId
): BottleneckId {
  const candidate = profile.bottlenecks?.[skillId];
  if (candidate && BOTTLENECK_OPTIONS[skillId].some((opt) => opt.id === candidate)) {
    return candidate;
  }
  return DEFAULT_BOTTLENECKS[skillId];
}

/**
 * Returns the deterministic Block B, Block C, rest mobility, and GtG rewiring
 * directive for a flagship skill's selected bottleneck.
 */
export function getBottleneckRewire(
  skillId: PrimaryGoalId,
  bottleneckId: BottleneckId
): BottleneckRewire {
  const validId = BOTTLENECK_OPTIONS[skillId].some((opt) => opt.id === bottleneckId)
    ? bottleneckId
    : DEFAULT_BOTTLENECKS[skillId];
  return BOTTLENECK_REWIRES[validId];
}

/**
 * Canonical persistence key for a skill rung's active micro-step index.
 */
export function formatMicroStepKey(skillId: SkillId, rung: number): string {
  const clampedRung = Math.min(7, Math.max(0, Math.round(rung)));
  return `${skillId}_r${clampedRung}`;
}

/**
 * Returns the active concrete micro-step label and progress index for a skill rung.
 */
export function getActiveMicroStep(
  state: Pick<PersistedState, 'microStepIndex'>,
  skillId: SkillId,
  rung: number
): { index: number; label: string; total: number; steps: string[] } {
  const clampedRung = Math.min(7, Math.max(0, Math.round(rung)));
  const steps = getLadderRung(skillId, clampedRung)?.microSteps ?? [];
  if (steps.length === 0) {
    const fallback = `R${clampedRung} base step`;
    return { index: 0, label: fallback, total: 1, steps: [fallback] };
  }
  const key = formatMicroStepKey(skillId, clampedRung);
  const raw = state.microStepIndex?.[key] ?? 0;
  const safeIndex = Number.isFinite(raw) ? Math.round(raw) : 0;
  const index = Math.min(steps.length - 1, Math.max(0, safeIndex));
  return {
    index,
    label: steps[index],
    total: steps.length,
    steps,
  };
}

/**
 * Maps an end-of-session Coach Check-In into an immediate, non-destructive
 * next-session programming action.
 */
export function getCoachCheckInSuggestion(
  checkIn: CoachCheckIn,
  intensityMode: IntensityMode
): {
  title: string;
  detail: string;
  action:
    | 'keep_wave'
    | 'step_up_micro'
    | 'step_down_micro'
    | 'open_bottleneck'
    | 'intensity_moderate'
    | 'intensity_cervical';
} {
  if (checkIn === 'easy') {
    return {
      title: 'Too Easy',
      detail:
        'Strong headroom — step up 1 micro-step or lighten the band next session to keep pushing clean strength.',
      action: 'step_up_micro',
    };
  }

  if (checkIn === 'clean') {
    return {
      title: 'Clean & Controlled',
      detail:
        'Crisp execution — keep riding the 3:1 wave or advance 1 micro-step if you cleared the Unlock Gate.',
      action: 'keep_wave',
    };
  }

  if (checkIn === 'form_broke') {
    return {
      title: 'Form Broke Early',
      detail:
        'Step down 1 micro-step for next session so tempo and lockout stay razor sharp.',
      action: 'step_down_micro',
    };
  }

  if (checkIn === 'stuck_limiter') {
    return {
      title: 'Stuck on Limiter',
      detail:
        'Pick your exact bottleneck below to immediately rewire Block B, Block C, and rest mobility.',
      action: 'open_bottleneck',
    };
  }

  // checkIn === 'tight'
  if (intensityMode === 'full') {
    return {
      title: 'Neck / Shoulder Tight',
      detail:
        'Switch temporarily to Cervical-Safe or 85% Moderate (-1 set) without changing your base 24-week plan.',
      action: 'intensity_cervical',
    };
  }

  if (intensityMode === 'moderate') {
    return {
      title: 'Neck / Shoulder Tight',
      detail:
        'Already at 85% Moderate — switch to Cervical-Safe swaps right now to unload axial stress.',
      action: 'intensity_cervical',
    };
  }

  return {
    title: 'Ease Back on Leverage',
    detail:
      'Already Cervical-Safe — step down 1 micro-step and finish PM physio calm and pain-free.',
    action: 'step_down_micro',
  };
}

import type {
  PitchAnalysisSummary,
  PitchNoteEvent,
  ScriptPurpose,
  Song,
  SongLine,
  SongSection,
} from '../types/song';
import { createId } from './musicUtils';
import { compileSongToAbc } from './solfaToAbc';

const KEY_NAMES_MAJOR = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const KEY_NAMES_MINOR = ['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm'];

// Krumhansl-Schmuckler tonal hierarchy profiles (standard music cognition weights)
const KS_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KS_MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

const MAJOR_SCALE_OFFSETS = new Set([0, 2, 4, 5, 7, 9, 11]);
const MINOR_SCALE_OFFSETS_DOH_BASED = new Set([0, 2, 3, 5, 7, 8, 10, 11]); // natural + harmonic minor from tonic

// Authentic Curwen Tonic Sol-fa chromatic scale relative to Doh (0..11)
// Ascending / sharp spellings vs descending / minor / flat spellings
const SOLFA_MAJOR_CONTEXT = [
  'd',  // 0  Doh
  'de', // 1  #Doh / de
  'r',  // 2  Ray
  're', // 3  #Ray / re
  'm',  // 4  Mi
  'f',  // 5  Fa
  'fe', // 6  #Fa / fe
  's',  // 7  Soh
  'se', // 8  #Soh / se
  'l',  // 9  Lah
  'ta', // 10 bTi / ta (dominant 7th & gospel flat-7)
  't',  // 11 Ti
];

const SOLFA_MINOR_CONTEXT = [
  'd',  // 0  Doh (tonic)
  'ra', // 1  bRay / ra
  'r',  // 2  Ray
  'ma', // 3  bMi / ma (minor 3rd)
  'm',  // 4  Mi
  'f',  // 5  Fa
  'ba', // 6  bSoh / ba (blues/flat-5)
  's',  // 7  Soh
  'la', // 8  bLah / la (minor 6th)
  'l',  // 9  Lah
  'ta', // 10 bTi / ta (minor 7th)
  't',  // 11 Ti (harmonic minor leading tone)
];

const CHROMATIC_BASE_SET = new Set(['de', 'ra', 're', 'ma', 'fe', 'ba', 'se', 'la', 'le', 'ta']);

const KEY_TO_ROOT_PC: Record<string, { pc: number; minor: boolean }> = {
  C: { pc: 0, minor: false },
  'C#': { pc: 1, minor: false },
  Db: { pc: 1, minor: false },
  D: { pc: 2, minor: false },
  'D#': { pc: 3, minor: false },
  Eb: { pc: 3, minor: false },
  E: { pc: 4, minor: false },
  F: { pc: 5, minor: false },
  'F#': { pc: 6, minor: false },
  Gb: { pc: 6, minor: false },
  G: { pc: 7, minor: false },
  'G#': { pc: 8, minor: false },
  Ab: { pc: 8, minor: false },
  A: { pc: 9, minor: false },
  'A#': { pc: 10, minor: false },
  Bb: { pc: 10, minor: false },
  B: { pc: 11, minor: false },
  Cm: { pc: 0, minor: true },
  'C#m': { pc: 1, minor: true },
  Dbm: { pc: 1, minor: true },
  Dm: { pc: 2, minor: true },
  'D#m': { pc: 3, minor: true },
  Ebm: { pc: 3, minor: true },
  Em: { pc: 4, minor: true },
  Fm: { pc: 5, minor: true },
  'F#m': { pc: 6, minor: true },
  Gbm: { pc: 6, minor: true },
  Gm: { pc: 7, minor: true },
  'G#m': { pc: 8, minor: true },
  Abm: { pc: 8, minor: true },
  Am: { pc: 9, minor: true },
  'A#m': { pc: 10, minor: true },
  Bbm: { pc: 10, minor: true },
  Bm: { pc: 11, minor: true },
};

const NOTE_LETTER_TO_PC: Record<string, number> = {
  c: 0,
  'c#': 1,
  db: 1,
  d: 2,
  'd#': 3,
  eb: 3,
  e: 4,
  f: 5,
  'f#': 6,
  gb: 6,
  g: 7,
  'g#': 8,
  ab: 8,
  a: 9,
  'a#': 10,
  bb: 10,
  b: 11,
};

const VALID_CURWEN_CORE = new Set([
  'd',
  'de',
  'ra',
  'r',
  're',
  'ma',
  'm',
  'f',
  'fe',
  'ba',
  's',
  'se',
  'la',
  'l',
  'le',
  'ta',
  't',
]);

const SPELLED_TO_CURWEN: Record<string, string> = {
  do: 'd',
  doh: 'd',
  ray: 'r',
  mi: 'm',
  fa: 'f',
  fah: 'f',
  so: 's',
  soh: 's',
  sol: 's',
  lah: 'l',
  ti: 't',
  si: 't',
  dee: 'de',
  rah: 'ra',
  mah: 'ma',
  fee: 'fe',
  bah: 'ba',
  say: 'se',
  lee: 'le',
  tah: 'ta',
};

/**
 * Guarantees a Tonic Sol-fa string contains ONLY pure Curwen Sol-fa syllables & rhythm punctuation.
 * Converts accidental uppercase/letter pitch names (e.g. `C`, `D#`, `Eb`, `G4`) relative to the song's key.
 */
export function sanitizeSolfaLineToCurwen(rawSolfa: string, key: string): string {
  const trimmed = (rawSolfa || '').trim();
  if (!trimmed) return '';
  const keyInfo = KEY_TO_ROOT_PC[key] || { pc: 0, minor: false };
  const table = keyInfo.minor ? SOLFA_MINOR_CONTEXT : SOLFA_MAJOR_CONTEXT;
  const hasLetterPitchContext = /\b[ABCEG]([#b♯♭]?[0-9]?)\b|\b[DF][#b♯♭0-9]+\b/.test(trimmed);

  return trimmed
    .split(/(\s+|\||:|~)/)
    .map((piece) => {
      if (!piece || /^(\s+|\|+|:+|\|:|:\||~)$/.test(piece)) return piece;
      const subParts = piece.split(/(\.)/);
      return subParts
        .map((tok) => {
          if (!tok || tok === '.' || tok === '-' || tok === '0') return tok;
          const leading = tok.match(/^([|:(]+)/)?.[1] || '';
          const trailing = tok.match(/([|:,')~]+)$/)?.[1] || '';
          const inner = tok.slice(leading.length);
          const octaveMatch = inner.match(/^([A-Za-z#b♯♭0-9]+)([',]*)$/);
          if (!octaveMatch) return tok;
          const rawCore = octaveMatch[1];
          const octMarks = octaveMatch[2] || '';
          const lower = rawCore.toLowerCase();

          // Convert single uppercase pitch letters (always for A/B/C/E/G, and D/F when in letter-note context!)
          if (/^[ABCEG]$/.test(rawCore) || (hasLetterPitchContext && /^[DF]$/.test(rawCore))) {
            const pc = NOTE_LETTER_TO_PC[lower];
            if (pc !== undefined) {
              const rel = (pc - keyInfo.pc + 12) % 12;
              return `${leading}${table[rel]}${octMarks}`;
            }
          }

          // Already valid Curwen syllable? Keep lowercase Curwen!
          if (VALID_CURWEN_CORE.has(lower) && !/^[A-G][#b♯♭]?[0-9]$/.test(rawCore)) {
            return `${leading}${lower}${octMarks}`;
          }

          // Spelled-out sol-fa (do/doh/ray/mi/fah/so/soh/sol/lah/ti/si/dee/rah/mah/fee/bah/say/lee/tah)
          if (SPELLED_TO_CURWEN[lower]) {
            return `${leading}${SPELLED_TO_CURWEN[lower]}${octMarks}`;
          }

          // Accidental/letter pitch name like C, C#, Db, G4, Eb5, F#, Bb -> map to Sol-fa in key!
          const pitchMatch = rawCore
            .replace(/♯/g, '#')
            .replace(/♭/g, 'b')
            .match(/^([A-Ga-g][#b]?)([0-9]?)$/);
          if (pitchMatch) {
            const pc = NOTE_LETTER_TO_PC[pitchMatch[1].toLowerCase()];
            if (pc !== undefined) {
              const rel = (pc - keyInfo.pc + 12) % 12;
              return `${leading}${table[rel]}${octMarks}`;
            }
          }

          // Preserve valid dynamic markers like (f), mf, mp, p, pp, ff
          if (/^(pp|p|mp|mf|ff|forte|cresc\.?|dim\.?|rit\.?|rall\.?|fine|d\.c\.?)$/i.test(lower)) {
            return `${leading}${rawCore}${trailing}`;
          }
          return tok;
        })
        .join('');
    })
    .join('')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

interface PitchFrame {
  timeSec: number;
  freqHz: number | null;
  midiFloat: number | null;
  rms: number;
}

interface DetectedNote {
  midi: number | null; // null = rest
  startSec: number;
  durationSec: number;
  avgCentsOffset: number;
  rearticulated?: boolean; // repeated same-pitch syllable split by onset energy dip
}

/**
 * Fast downsampler to ~16 kHz so YIN pitch tracking runs ~8x faster in the browser
 * with full vocal fidelity (82 Hz – 1046 Hz sits well below the 8 kHz Nyquist limit).
 */
function downsampleToTargetRate(
  input: Float32Array,
  sourceRate: number,
  targetRate = 16000
): { samples: Float32Array; sampleRate: number } {
  if (sourceRate <= targetRate * 1.15) {
    return { samples: input, sampleRate: sourceRate };
  }
  const ratio = sourceRate / targetRate;
  const outLength = Math.floor(input.length / ratio);
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += input[j];
      count++;
    }
    out[i] = count > 0 ? sum / count : input[start];
  }
  return { samples: out, sampleRate: targetRate };
}

/**
 * YIN pitch detector (Cumulative Mean Normalized Difference Function + Parabolic Interpolation).
 * Runs quickly at 16 kHz and prevents octave-down errors.
 */
function detectPitchYin(buffer: Float32Array, sampleRate: number): { freqHz: number; confidence: number } | null {
  const n = buffer.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += buffer[i];
  mean /= n;

  let rms = 0;
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = buffer[i] - mean;
    x[i] = v;
    rms += v * v;
  }
  rms = Math.sqrt(rms / n);
  if (rms < 0.013) return null;

  const minFreq = 82; // E2 (low bass)
  const maxFreq = 1046; // C6 (high soprano)
  const minTau = Math.max(2, Math.floor(sampleRate / maxFreq));
  const maxTau = Math.min(Math.floor(n / 2), Math.floor(sampleRate / minFreq));
  if (maxTau <= minTau + 2) return null;

  const yin = new Float32Array(maxTau + 2);
  yin[0] = 1;
  let runningSum = 0;
  const limit = n - maxTau - 2;

  for (let tau = 1; tau <= maxTau + 1; tau++) {
    let sum = 0;
    for (let j = 0; j < limit; j++) {
      const diff = x[j] - x[j + tau];
      sum += diff * diff;
    }
    runningSum += sum;
    yin[tau] = runningSum > 0 ? (sum * tau) / runningSum : 1;
  }

  // Step 3: Absolute threshold (picks FIRST deep dip to prevent octave-down errors!)
  const threshold = 0.16;
  let tauEstimate = -1;
  for (let tau = minTau; tau <= maxTau; tau++) {
    if (yin[tau] < threshold) {
      while (tau + 1 <= maxTau && yin[tau + 1] < yin[tau]) {
        tau++;
      }
      tauEstimate = tau;
      break;
    }
  }

  // Fallback global minimum if voice has slight breathiness
  if (tauEstimate === -1) {
    let bestVal = 0.34;
    for (let tau = minTau; tau <= maxTau; tau++) {
      if (yin[tau] < bestVal) {
        bestVal = yin[tau];
        tauEstimate = tau;
      }
    }
  }
  if (tauEstimate === -1) return null;

  // Step 4: Parabolic interpolation around tauEstimate for sub-sample frequency precision
  const s0 = yin[Math.max(0, tauEstimate - 1)];
  const s1 = yin[tauEstimate];
  const s2 = yin[Math.min(maxTau + 1, tauEstimate + 1)];
  const denom = 2 * (2 * s1 - s2 - s0);
  const betterTau =
    Math.abs(denom) > 1e-6 ? tauEstimate + (s2 - s0) / denom : tauEstimate;

  const freqHz = sampleRate / betterTau;
  if (!Number.isFinite(freqHz) || freqHz < minFreq || freqHz > maxFreq) return null;

  const confidence = Math.max(0, Math.min(1, 1 - s1));
  return { freqHz, confidence };
}

function freqToMidiFloat(freq: number): number {
  return 69 + 12 * Math.log2(freq / 440);
}

function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function pearsonCorr(a: number[], b: number[]): number {
  const meanA = a.reduce((s, v) => s + v, 0) / a.length;
  const meanB = b.reduce((s, v) => s + v, 0) / b.length;
  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < a.length; i++) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  const den = Math.sqrt(denA * denB);
  return den > 0 ? num / den : 0;
}

/**
 * Detects BOTH Major and Minor keys using Krumhansl-Schmuckler weighted duration histograms
 * plus final cadence & bass gravity bonus.
 */
function detectKeyMajorMinor(notes: DetectedNote[]): {
  key: string;
  rootPc: number;
  mode: 'Major' | 'Minor';
  confidencePct: number;
} {
  const voiced = notes.filter((n) => n.midi !== null);
  if (voiced.length === 0) {
    return { key: 'C', rootPc: 0, mode: 'Major', confidencePct: 0 };
  }

  // Duration-weighted pitch-class profile (longer notes anchor the key!)
  const hist = new Array<number>(12).fill(0);
  for (const n of voiced) {
    const pc = (((n.midi as number) % 12) + 12) % 12;
    hist[pc] += n.durationSec;
  }
  const finalPc = (((voiced[voiced.length - 1].midi as number) % 12) + 12) % 12;
  const firstPc = (((voiced[0].midi as number) % 12) + 12) % 12;

  let bestScore = -Infinity;
  let secondBest = -Infinity;
  let bestTonic = 0;
  let bestMode: 'Major' | 'Minor' = 'Major';

  for (let tonic = 0; tonic < 12; tonic++) {
    const rotatedMaj = new Array<number>(12);
    const rotatedMin = new Array<number>(12);
    for (let i = 0; i < 12; i++) {
      rotatedMaj[i] = KS_MAJOR[(i - tonic + 12) % 12];
      rotatedMin[i] = KS_MINOR[(i - tonic + 12) % 12];
    }

    let majScore = pearsonCorr(hist, rotatedMaj);
    let minScore = pearsonCorr(hist, rotatedMin);

    // Cadence bonus: melodies overwhelmingly resolve on the tonic
    if (finalPc === tonic) {
      majScore += 0.14;
      minScore += 0.14;
    }
    if (firstPc === tonic) {
      majScore += 0.05;
      minScore += 0.05;
    }

    if (majScore > bestScore) {
      secondBest = bestScore;
      bestScore = majScore;
      bestTonic = tonic;
      bestMode = 'Major';
    } else if (majScore > secondBest) {
      secondBest = majScore;
    }

    if (minScore > bestScore) {
      secondBest = bestScore;
      bestScore = minScore;
      bestTonic = tonic;
      bestMode = 'Minor';
    } else if (minScore > secondBest) {
      secondBest = minScore;
    }
  }

  const gap = Math.max(0, bestScore - Math.max(-1, secondBest));
  const confidencePct = Math.round(
    Math.max(45, Math.min(99, 55 + bestScore * 32 + gap * 45))
  );

  const key =
    bestMode === 'Minor'
      ? KEY_NAMES_MINOR[bestTonic] || 'Am'
      : KEY_NAMES_MAJOR[bestTonic] || 'C';

  return { key, rootPc: bestTonic, mode: bestMode, confidencePct };
}

/**
 * Smart Diatonic-vs-Chromatic stabilizer:
 * - When a singer sings STRAIGHT in a Major or Minor key, slight bends, flat breaths, or brief
 *   passing wobbles snap cleanly to the nearest diatonic scale degree (NO fake de/ra/ma/fe/se/ta!).
 * - When a singer genuinely HITS and HOLDS a chromatic or minor note (locked within ±32¢ of the
 *   off-scale pitch for >= 0.14s, OR sung repeatedly), it preserves that exact chromatic/minor note!
 */
export function stabilizeScaleNotes(
  notes: DetectedNote[],
  rootPc: number,
  isMinorMode: boolean
): DetectedNote[] {
  const scaleOffsets = isMinorMode ? MINOR_SCALE_OFFSETS_DOH_BASED : MAJOR_SCALE_OFFSETS;

  // Locate the final two voiced notes so an intentional minor/chromatic ending (e.g. ending on de, ma, la, ta, se)
  // is never forced back to a major cadence.
  const voicedIndices: number[] = [];
  for (let i = 0; i < notes.length; i++) {
    if (notes[i].midi !== null) voicedIndices.push(i);
  }
  const lastVoicedIdx = voicedIndices.length > 0 ? voicedIndices[voicedIndices.length - 1] : -1;
  const secondLastVoicedIdx =
    voicedIndices.length > 1 ? voicedIndices[voicedIndices.length - 2] : -1;

  // First count how often each off-scale pitch class appears solidly
  const offScaleSolidCounts = new Map<number, number>();
  for (const n of notes) {
    if (n.midi === null) continue;
    const pc = ((n.midi - rootPc) % 12 + 12) % 12;
    if (!scaleOffsets.has(pc) && n.durationSec >= 0.13 && Math.abs(n.avgCentsOffset) <= 34) {
      offScaleSolidCounts.set(pc, (offScaleSolidCounts.get(pc) || 0) + 1);
    }
  }

  return notes.map((n, idx) => {
    if (n.midi === null) return n;
    const relPc = ((n.midi - rootPc) % 12 + 12) % 12;
    if (scaleOffsets.has(relPc)) return n; // Already in key — leave untouched!

    const absCents = Math.abs(n.avgCentsOffset);
    const solidCount = offScaleSolidCounts.get(relPc) || 0;
    const isEndingCadenceChromatic =
      (idx === lastVoicedIdx && n.durationSec >= 0.16 && absCents <= 38) ||
      (idx === secondLastVoicedIdx && n.durationSec >= 0.2 && absCents <= 35);
    const isIntentionalChromatic =
      isEndingCadenceChromatic ||
      (n.durationSec >= 0.22 && absCents <= 28) ||
      (solidCount >= 2 && absCents <= 34);

    if (isIntentionalChromatic) {
      return n; // Singer genuinely twisted / hit this chromatic or minor note!
    }

    // Otherwise snap brief/drifting vocal bends cleanly to the closest diatonic note in the key
    const upPc = (relPc + 1) % 12;
    const downPc = (relPc + 11) % 12;
    const upInScale = scaleOffsets.has(upPc);
    const downInScale = scaleOffsets.has(downPc);

    let shift = 0;
    if (upInScale && downInScale) {
      shift = n.avgCentsOffset >= 0 ? 1 : -1;
    } else if (upInScale) {
      shift = 1;
    } else if (downInScale) {
      shift = -1;
    }

    return {
      ...n,
      midi: n.midi + shift,
      avgCentsOffset: 0,
    };
  });
}

function chooseBalancedRootMidi(midis: number[], rootPc: number): number {
  if (midis.length === 0) return 60 + rootPc;
  const avg = medianOf(midis);
  let best = 48 + rootPc;
  let bestDist = Infinity;
  for (let base = 36 + rootPc; base <= 72 + rootPc; base += 12) {
    // Center melody gently around Doh..Soh above root
    const dist = Math.abs(base + 4.5 - avg);
    if (dist < bestDist) {
      bestDist = dist;
      best = base;
    }
  }
  return best;
}

function midiToSolfaToken(
  midi: number,
  rootMidi: number,
  isMinorMode: boolean,
  prevMidi: number | null
): { token: string; base: string; chromatic: boolean; inScale: boolean } {
  const diff = midi - rootMidi;
  const octave = Math.floor(diff / 12);
  const pc = ((diff % 12) + 12) % 12;

  // Smart ascending (sharp) vs descending/minor (flat) syllable spelling!
  let base: string;
  if (isMinorMode) {
    base = SOLFA_MINOR_CONTEXT[pc] || 'd';
    // Raised 4th ascending toward Soh uses fe
    if (pc === 6 && prevMidi !== null && midi > prevMidi) base = 'fe';
  } else {
    const ascending = prevMidi === null || midi >= prevMidi;
    if (pc === 1) base = ascending ? 'de' : 'ra';
    else if (pc === 3) base = ascending ? 're' : 'ma';
    else if (pc === 6) base = ascending ? 'fe' : 'ba';
    else if (pc === 8) base = ascending ? 'se' : 'la';
    else if (pc === 10) base = 'ta';
    else base = SOLFA_MAJOR_CONTEXT[pc] || 'd';
  }

  const inScale = isMinorMode
    ? MINOR_SCALE_OFFSETS_DOH_BASED.has(pc)
    : MAJOR_SCALE_OFFSETS.has(pc);
  const chromatic = CHROMATIC_BASE_SET.has(base);

  const octaveMark =
    octave > 0
      ? "'".repeat(Math.min(2, octave))
      : octave < 0
      ? ','.repeat(Math.min(2, Math.abs(octave)))
      : '';

  return { token: `${base}${octaveMark}`, base, chromatic, inScale };
}

function buildSmartChordForBar(tokens: string[], key: string): string {
  const info = KEY_TO_ROOT_PC[key] || { pc: 0, minor: false };
  const rootPc = info.pc;
  const chordName = (offset: number, quality: '' | 'm' | 'dim' | '7' = '') =>
    `${KEY_NAMES_MAJOR[(rootPc + offset) % 12]}${quality}`;

  const pitched = tokens
    .filter((t) => t !== '0' && t !== '-' && t !== '~')
    .map((t) => t.replace(/[',~.]/g, '').toLowerCase());

  if (pitched.length === 0) return info.minor ? chordName(0, 'm') : chordName(0);

  const counts = new Map<string, number>();
  for (const p of pitched) {
    counts.set(p, (counts.get(p) || 0) + 1);
  }
  const has = (...notes: string[]) => notes.some((n) => (counts.get(n) || 0) > 0);
  const first = pitched[0];

  if (info.minor) {
    // Authentic minor harmony (i, iv, v/V, bVI, bVII)
    if (has('se', 't') && (first === 's' || first === 't' || first === 'r' || has('r'))) {
      return chordName(7, '7'); // V7 harmonic minor
    }
    if (has('ma', 'd', 's') && !has('f', 'la')) return chordName(0, 'm'); // i
    if (has('f', 'la')) return chordName(5, 'm'); // iv
    if (has('ta', 'r')) return chordName(10); // bVII
    if (has('la', 'ma') && !has('d')) return chordName(8); // bVI
    if (first === 's' || first === 'r' || first === 't') return chordName(7, 'm'); // v
    return chordName(0, 'm');
  }

  // Authentic major & gospel harmony (I, ii, iii, IV, V, vi, bVII, secondary dominants)
  if (has('fe')) return chordName(2, '7'); // V/V
  if (has('se')) return chordName(4, '7'); // V/vi
  if (has('ma') && has('d')) return chordName(0, 'm'); // borrowed i
  if (has('ta') && has('f')) return chordName(0, '7'); // V7/IV
  if (has('ta')) return chordName(10); // bVII gospel lift
  if (has('f') && has('l') && !has('d')) return chordName(2, 'm'); // ii
  if (has('f', 'l')) return chordName(5); // IV
  if (has('l') && has('d') && has('m') && !has('s')) return chordName(9, 'm'); // vi
  if (has('s', 't', 'r') && first !== 'd') return chordName(7); // V
  if (first === 'l' || first === 'd' && counts.get('l')) return chordName(9, 'm'); // vi
  if (first === 'r' || first === 't' || first === 's') return chordName(7); // V
  return chordName(0); // I
}

export interface OfflineTranscribeOptions {
  preferredKey: string;
  timeSignature: string;
  style: string;
  purpose: ScriptPurpose;
  lyricsHint?: string;
}

export interface OfflineTranscribeResult {
  rawTranscript: string;
  phrasingNotes: string[];
  pitchAnalysis: PitchAnalysisSummary;
  song: Song;
}

/**
 * Estimates beats per bar for Sol-fa bar grouping across standard & Nigerian compound meters.
 */
function getBeatsPerBarForSolfa(timeSig: string): number {
  const sig = (timeSig || '4/4').trim();
  if (sig === '12/8') return 4; // 4 compound dotted-quarter pulses
  if (sig === '9/8') return 3;  // 3 compound pulses
  if (sig === '6/8') return 6;  // 6 eighth pulses (or 2×3)
  if (sig === '7/8') return 7;
  if (sig === '2/2') return 2;
  if (sig === '5/4') return 5;
  const [n] = sig.split('/');
  return Math.max(2, Math.min(6, Number(n) || 4));
}

function estimateSyllableChunks(text: string): string[] {
  const words = text
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  for (let i = 0; i < words.length; i += 6) {
    lines.push(words.slice(i, i + 6).join(' '));
  }
  return lines;
}

/**
 * Pure DSP audio analysis (works offline AND feeds measured pitch/key/timing truth to online AI mode!).
 * Uses YIN + Parabolic interpolation + RMS onset re-articulation + Krumhansl-Schmuckler Major/Minor detection.
 */
export async function analyzeAudioPitchOffline(
  audioBlob: Blob,
  options: Pick<OfflineTranscribeOptions, 'preferredKey' | 'timeSignature'>
): Promise<{
  detectedNotes: DetectedNote[];
  pitchAnalysis: PitchAnalysisSummary;
  chosenKey: string;
  isMinorMode: boolean;
  rootMidi: number;
  beatSec: number;
  tempo: number;
}> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Your browser does not support offline Web Audio decoding.');
  }

  const arrayBuffer = await audioBlob.arrayBuffer();
  const ctx = new AudioCtx();
  let audioBuffer: AudioBuffer;
  try {
    audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
  } catch {
    await ctx.close().catch(() => {});
    throw new Error(
      'Could not decode this audio format offline. Try WAV, MP3, M4A, or a fresh microphone recording.'
    );
  }
  await ctx.close().catch(() => {});

  const rawChannel = audioBuffer.getChannelData(0);
  const maxSeconds = Math.min(audioBuffer.duration, 180);
  const rawTotalSamples = Math.min(rawChannel.length, Math.floor(maxSeconds * audioBuffer.sampleRate));
  const { samples: channel, sampleRate } = downsampleToTargetRate(
    rawChannel.subarray(0, rawTotalSamples),
    audioBuffer.sampleRate,
    16000
  );
  const totalSamples = channel.length;

  const windowSize = 1024;
  const hopSize = Math.floor(sampleRate * 0.032); // 32ms resolution at 16 kHz — ultra fast & crisp!
  const frameSec = hopSize / sampleRate;

  const frames: PitchFrame[] = [];
  for (let start = 0; start + windowSize <= totalSamples; start += hopSize) {
    const slice = channel.subarray(start, start + windowSize);
    let rms = 0;
    for (let i = 0; i < slice.length; i++) rms += slice[i] * slice[i];
    rms = Math.sqrt(rms / slice.length);
    const yin = detectPitchYin(slice, sampleRate);
    frames.push({
      timeSec: start / sampleRate,
      freqHz: yin ? yin.freqHz : null,
      midiFloat: yin ? freqToMidiFloat(yin.freqHz) : null,
      rms,
    });
  }

  // Smooth single-frame spikes with a 3-frame median filter on MIDI float
  const smoothedMidi: Array<number | null> = frames.map((f, idx) => {
    if (idx === 0 || idx === frames.length - 1) return f.midiFloat;
    const prev = frames[idx - 1].midiFloat;
    const next = frames[idx + 1].midiFloat;
    if (f.midiFloat === null && prev !== null && next !== null && Math.abs(prev - next) < 1.2) {
      return (prev + next) / 2;
    }
    if (f.midiFloat !== null && prev === null && next === null) return null;
    if (f.midiFloat !== null && prev !== null && next !== null) {
      return medianOf([prev, f.midiFloat, next]);
    }
    return f.midiFloat;
  });

  // Compute global tuning drift (if singer is flat/sharp overall across the whole song)
  const validMidis = smoothedMidi.filter((m): m is number => m !== null);
  if (validMidis.length === 0) {
    throw new Error(
      'No clear vocal melody or musical pitch was detected offline. Sing slightly closer to the microphone or use a clearer recording.'
    );
  }

  // Adaptive RMS threshold for detecting repeated syllables on the SAME pitch (e.g. "Hal-le-lu-jah" = d d d d)
  const voicedRms = frames
    .filter((_, i) => smoothedMidi[i] !== null)
    .map((f) => f.rms);
  const medianRms = Math.max(0.015, medianOf(voicedRms));

  // Segment notes: split on pitch change (>0.55 semitone) OR vocal onset dip/re-attack on same note!
  const detectedNotes: DetectedNote[] = [];
  let curStartIdx = 0;
  let curPitchSamples: number[] = smoothedMidi[0] !== null ? [smoothedMidi[0]!] : [];
  let curMidiInt: number | null = smoothedMidi[0] !== null ? Math.round(smoothedMidi[0]!) : null;
  let minRmsSinceStart = frames[0]?.rms ?? 0;
  let peakRmsSinceDip = frames[0]?.rms ?? 0;
  let inDip = false;
  let curRearticulated = false;

  const flushSegment = (endIdx: number) => {
    const dur = (endIdx - curStartIdx) * frameSec;
    if (dur < 0.075) return;
    if (curMidiInt === null) {
      detectedNotes.push({
        midi: null,
        startSec: frames[curStartIdx]?.timeSec || 0,
        durationSec: dur,
        avgCentsOffset: 0,
      });
    } else {
      const medFloat = curPitchSamples.length > 0 ? medianOf(curPitchSamples) : curMidiInt;
      const finalMidi = Math.round(medFloat);
      const cents = Math.round((medFloat - finalMidi) * 100);
      detectedNotes.push({
        midi: finalMidi,
        startSec: frames[curStartIdx]?.timeSec || 0,
        durationSec: dur,
        avgCentsOffset: cents,
        rearticulated: curRearticulated,
      });
    }
  };

  for (let i = 1; i < frames.length; i++) {
    const mFloat = smoothedMidi[i];
    const mInt = mFloat !== null ? Math.round(mFloat) : null;
    const rms = frames[i].rms;
    const prevRms = frames[i - 1].rms;

    // Detect consonant/syllable re-attack on the SAME pitch!
    // Trigger when energy dips below 58% of recent peak and rises sharply again.
    let sameNoteReattack = false;
    if (curMidiInt !== null && mInt === curMidiInt && i - curStartIdx >= 4) {
      if (rms < Math.max(medianRms * 0.62, peakRmsSinceDip * 0.56)) {
        inDip = true;
        minRmsSinceStart = Math.min(minRmsSinceStart, rms);
      } else if (
        inDip &&
        rms > prevRms * 1.18 &&
        rms > minRmsSinceStart * 1.42 &&
        rms > medianRms * 0.55
      ) {
        sameNoteReattack = true;
      } else {
        peakRmsSinceDip = Math.max(peakRmsSinceDip, rms);
      }
    }

    const pitchChanged =
      mInt !== curMidiInt &&
      !(mFloat !== null && curPitchSamples.length > 0 && Math.abs(mFloat - medianOf(curPitchSamples)) < 0.58);

    if (pitchChanged || sameNoteReattack) {
      flushSegment(i);
      curStartIdx = i;
      curMidiInt = mInt;
      curPitchSamples = mFloat !== null ? [mFloat] : [];
      minRmsSinceStart = rms;
      peakRmsSinceDip = rms;
      inDip = false;
      curRearticulated = sameNoteReattack;
    } else if (mFloat !== null) {
      curPitchSamples.push(mFloat);
    }
  }
  flushSegment(frames.length);

  // Trim leading and trailing silence
  while (detectedNotes.length > 0 && detectedNotes[0].midi === null) detectedNotes.shift();
  while (detectedNotes.length > 0 && detectedNotes[detectedNotes.length - 1].midi === null) {
    detectedNotes.pop();
  }

  const voicedNotes = detectedNotes.filter((n) => n.midi !== null);
  if (voicedNotes.length === 0) {
    throw new Error(
      'No clear vocal melody was detected. Try singing closer to the microphone with steady volume.'
    );
  }

  const guessed = detectKeyMajorMinor(detectedNotes);

  const chosenKey =
    options.preferredKey && options.preferredKey !== 'Auto' ? options.preferredKey : guessed.key;
  const keyInfo = KEY_TO_ROOT_PC[chosenKey] || { pc: guessed.rootPc, minor: guessed.mode === 'Minor' };
  const isMinorMode = keyInfo.minor;
  const stabilizedNotes = stabilizeScaleNotes(detectedNotes, keyInfo.pc, isMinorMode);
  const voicedStabilized = stabilizedNotes.filter((n) => n.midi !== null);
  const rootMidi = chooseBalancedRootMidi(
    voicedStabilized.map((n) => n.midi as number),
    keyInfo.pc
  );

  // Compute tempo from note inter-onset intervals (IOI), guarding against very fast ornaments
  const iois: number[] = [];
  for (let i = 1; i < voicedStabilized.length; i++) {
    const gap = voicedStabilized[i].startSec - voicedStabilized[i - 1].startSec;
    if (gap >= 0.16 && gap <= 1.6) iois.push(gap);
  }
  const baseDur =
    iois.length >= 3
      ? medianOf(iois)
      : medianOf(voicedStabilized.map((n) => n.durationSec));
  let beatSec = baseDur;
  while (beatSec < 0.34) beatSec *= 2;
  while (beatSec > 0.96) beatSec /= 2;
  const tempo = Math.max(54, Math.min(156, Math.round(60 / beatSec)));

  // Build note-by-note PitchNoteEvent list with tuning & chromatic/minor tracking
  const noteEvents: PitchNoteEvent[] = [];
  const chromaticSet = new Set<string>();
  const driftSet = new Set<string>();
  let totalAbsCents = 0;
  let onPitchCount = 0;
  let repeatedNoteCount = 0;
  let prevMidi: number | null = null;

  for (const n of voicedStabilized) {
    const midi = n.midi as number;
    const mapped = midiToSolfaToken(midi, rootMidi, isMinorMode, prevMidi);
    if (mapped.chromatic) chromaticSet.add(mapped.base);
    if (n.rearticulated) repeatedNoteCount++;

    const absCents = Math.abs(n.avgCentsOffset);
    totalAbsCents += absCents;
    if (absCents <= 28) onPitchCount++;
    else if (driftSet.size < 4) {
      driftSet.add(
        `${mapped.token} (${n.avgCentsOffset > 0 ? `+${n.avgCentsOffset}` : n.avgCentsOffset}¢ ${
          n.avgCentsOffset > 0 ? 'sharp' : 'flat'
        })`
      );
    }

    noteEvents.push({
      solfa: mapped.token,
      midi,
      startSec: Number(n.startSec.toFixed(2)),
      durationSec: Number(n.durationSec.toFixed(2)),
      centsOffset: n.avgCentsOffset,
      inScale: mapped.inScale,
      chromatic: mapped.chromatic,
    });
    prevMidi = midi;
  }

  const denom = Math.max(1, voicedStabilized.length);
  const avgCentsOffset = Math.round(totalAbsCents / denom);
  const tuningAccuracyPct = Math.round(
    Math.max(40, Math.min(100, (onPitchCount / denom) * 100))
  );

  const chromaticNotes = Array.from(chromaticSet);
  const scaleMode: 'Major' | 'Minor' = isMinorMode ? 'Minor' : 'Major';

  const keyFeedback =
    options.preferredKey && options.preferredKey !== 'Auto' && options.preferredKey !== guessed.key
      ? `You asked for Key of ${chosenKey}, while your singing settled closest to ${guessed.key} (${guessed.confidencePct}% match).`
      : tuningAccuracyPct >= 82
      ? `Solid intonation in ${chosenKey} (${scaleMode}) — ${tuningAccuracyPct}% of notes hit squarely in tune (avg ±${avgCentsOffset}¢).`
      : tuningAccuracyPct >= 62
      ? `Key centered on ${chosenKey} (${scaleMode}) with ${tuningAccuracyPct}% on-pitch notes — check the slight drift notes below.`
      : `Your melody drifted between pitches around ${chosenKey} (${scaleMode}) (${tuningAccuracyPct}% locked in tune) — sing slightly steadier or try choosing the target key manually.`;

  const pitchAnalysis: PitchAnalysisSummary = {
    detectedKey: chosenKey,
    mode: scaleMode,
    keyConfidencePct: guessed.confidencePct,
    tempoBpm: tempo,
    tuningAccuracyPct,
    avgCentsOffset,
    noteCount: voicedStabilized.length,
    repeatedNoteCount,
    chromaticNotes,
    keyFeedback,
    driftNotes: Array.from(driftSet),
    noteEvents: noteEvents.slice(0, 360),
    source: 'offline-dsp',
  };

  return {
    detectedNotes: stabilizedNotes,
    pitchAnalysis,
    chosenKey,
    isMinorMode,
    rootMidi,
    beatSec,
    tempo,
  };
}

/**
 * Decodes ANY audio Blob/File completely offline in the browser using YIN pitch tracking,
 * detects Major/Minor keys, repeated syllables (`d : d : d : d`), and chromatic/minor notes
 * (`de, ra, re, ma, fe, ba, se, la, le, ta`), and compiles pure Curwen Tonic Sol-fa + Staff (ABC).
 */
export async function transcribeAudioOffline(
  audioBlob: Blob,
  options: OfflineTranscribeOptions
): Promise<OfflineTranscribeResult> {
  const analysis = await analyzeAudioPitchOffline(audioBlob, {
    preferredKey: options.preferredKey,
    timeSignature: options.timeSignature,
  });

  const { detectedNotes, pitchAnalysis, chosenKey, isMinorMode, rootMidi, beatSec, tempo } =
    analysis;

  const timeSig =
    options.timeSignature && options.timeSignature !== 'Auto' ? options.timeSignature : '4/4';
  const beatsPerBar = getBeatsPerBarForSolfa(timeSig);

  // Quantize into beat slots (full beat `:`, half-beat `.`, hold `-`, rest `0`)
  // NEVER merges repeated same-pitch syllables (`rearticulated` always emits a new note!)
  const beatSlots: string[] = [];
  let prevMidi: number | null = null;
  const maxNotes = 360;

  for (let i = 0; i < Math.min(detectedNotes.length, maxNotes); i++) {
    const note = detectedNotes[i];
    if (note.midi === null) {
      if (note.durationSec >= beatSec * 0.45) {
        const restUnits = Math.max(1, Math.min(4, Math.round(note.durationSec / beatSec)));
        for (let r = 0; r < restUnits; r++) beatSlots.push('0');
      }
      continue;
    }

    const mapped = midiToSolfaToken(note.midi, rootMidi, isMinorMode, prevMidi);
    const ratio = note.durationSec / beatSec;

    // Pair quick consecutive half-beat notes cleanly (e.g. `d.r`)
    const nextNote = detectedNotes[i + 1];
    if (
      ratio >= 0.28 &&
      ratio <= 0.68 &&
      nextNote &&
      nextNote.midi !== null &&
      nextNote.durationSec / beatSec >= 0.28 &&
      nextNote.durationSec / beatSec <= 0.68
    ) {
      const nextMapped = midiToSolfaToken(nextNote.midi, rootMidi, isMinorMode, note.midi);
      beatSlots.push(`${mapped.token}.${nextMapped.token}`);
      prevMidi = nextNote.midi;
      i++; // consumed pair
      continue;
    }

    beatSlots.push(mapped.token);
    const units = Math.max(1, Math.min(4, Math.round(ratio)));
    for (let u = 1; u < units; u++) {
      beatSlots.push('-');
    }
    prevMidi = note.midi;
  }

  if (beatSlots.length === 0) {
    beatSlots.push('d', 'r', 'm', 'f');
  }

  // Group into exact bars matching timeSignature
  const bars: string[][] = [];
  for (let i = 0; i < beatSlots.length; i += beatsPerBar) {
    const slice = beatSlots.slice(i, i + beatsPerBar);
    while (slice.length < beatsPerBar) slice.push('0');
    bars.push(slice);
  }

  // Optional lyrics hint broken into lines aligned with bars
  const rawHint = (options.lyricsHint || '').trim();
  const hintLyrics = rawHint
    ? rawHint.includes('\n') || /[.!?]/.test(rawHint)
      ? rawHint
          .split(/\n+|(?<=[.!?])\s+/)
          .map((l) => l.trim())
          .filter(Boolean)
      : estimateSyllableChunks(rawHint)
    : [];

  const lines: SongLine[] = [];
  const barsPerLine = beatsPerBar >= 4 ? 2 : 4;
  for (let b = 0; b < bars.length; b += barsPerLine) {
    const group = bars.slice(b, b + barsPerLine);
    const isLast = b + barsPerLine >= bars.length;
    const rawSolfa = `| ${group.map((bar) => bar.join(' : ')).join(' | ')} ${isLast ? '||' : '|'}`;
    const solfaText = sanitizeSolfaLineToCurwen(rawSolfa, chosenKey);
    const chordText = group.map((bar) => buildSmartChordForBar(bar, chosenKey)).join('          ');
    const lyricIdx = Math.floor(b / barsPerLine);
    const lyricLine = hintLyrics[lyricIdx] || '';

    lines.push({
      id: createId('ln'),
      chords: chordText,
      solfa: solfaText,
      lyrics: lyricLine,
      parts:
        options.purpose === 'choir-satb' || options.purpose === 'hymn'
          ? {
              S: solfaText,
              A: '',
              T: '',
              B: '',
              inst: '',
            }
          : undefined,
    });
  }

  const now = new Date().toISOString();
  const sections: SongSection[] = [
    {
      id: createId('sec'),
      type: 'Verse',
      label: 'Verse 1',
      lines,
    },
  ];

  const song: Song = {
    id: createId('song'),
    title: hintLyrics[0]?.slice(0, 38) || `Offline Take (${chosenKey})`,
    composer: 'Original Draft',
    key: chosenKey,
    timeSignature: timeSig,
    tempo,
    style: options.style || 'Gospel',
    purpose: options.purpose || 'solo',
    instruments:
      options.purpose === 'choir-satb' || options.purpose === 'hymn'
        ? ['Soprano', 'Alto', 'Tenor', 'Bass', 'Piano / Keys', 'Strings']
        : ['Lead Vocal', 'Piano / Keys', 'Strings'],
    musicalNotes: `${pitchAnalysis.keyFeedback} Transcribed offline directly in pure Tonic Sol-fa (no letter notes in the Sol-fa row).`,
    rawTranscript: rawHint,
    abc: '',
    sections,
    source: 'voice',
    createdAt: now,
    updatedAt: now,
  };

  song.abc = compileSongToAbc(song, {
    solfaPosition: 'above',
    multiVoiceSatb: options.purpose === 'choir-satb' || options.purpose === 'hymn',
  });

  const phrasingNotes: string[] = [
    pitchAnalysis.keyFeedback,
    `Detected ${pitchAnalysis.noteCount} note${pitchAnalysis.noteCount === 1 ? '' : 's'} across ${bars.length} bar${bars.length === 1 ? '' : 's'} at ~${tempo} BPM in ${timeSig}.`,
  ];
  if (pitchAnalysis.repeatedNoteCount > 0) {
    phrasingNotes.push(
      `Preserved ${pitchAnalysis.repeatedNoteCount} repeated same-pitch syllable${pitchAnalysis.repeatedNoteCount === 1 ? '' : 's'} (e.g. "Hal-le-lu-jah" stays separate notes instead of one hold).`
    );
  }
  if (pitchAnalysis.chromaticNotes.length > 0) {
    phrasingNotes.push(
      `Detected chromatic / minor Sol-fa note(s): ${pitchAnalysis.chromaticNotes.join(', ')}.`
    );
  }
  const finalNoteEvent = pitchAnalysis.noteEvents[pitchAnalysis.noteEvents.length - 1];
  if (finalNoteEvent) {
    phrasingNotes.push(
      `Final ending note kept directly from your voice: ${finalNoteEvent.solfa}${
        finalNoteEvent.chromatic ? ' (minor/chromatic ending preserved)' : ''
      }.`
    );
  }
  if (pitchAnalysis.driftNotes.length > 0) {
    phrasingNotes.push(`Slight tuning drift spotted on: ${pitchAnalysis.driftNotes.join(', ')}.`);
  }

  return {
    rawTranscript:
      rawHint ||
      'Offline YIN pitch scan completed in pure Tonic Sol-fa (add your lyrics in the optional box above or inside Studio to align words syllable-for-syllable).',
    phrasingNotes,
    pitchAnalysis,
    song,
  };
}

/**
 * Aligns AI-transcribed (lyrics-only) lines onto a waveform-transcribed Song WITHOUT altering
 * a single Sol-fa note, chord, key, tempo, barline, or ending cadence from the singer's real voice.
 */
export function alignLyricsOntoWaveformSong(
  waveformSong: Song,
  lyricLines: string[],
  options?: {
    title?: string;
    rawTranscript?: string;
    solfaPosition?: 'above' | 'below';
    multiVoiceSatb?: boolean;
  }
): Song {
  const cleanLyrics = lyricLines
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const flatLineRefs: Array<{ secIdx: number; lineIdx: number }> = [];
  waveformSong.sections.forEach((sec, secIdx) => {
    sec.lines.forEach((_ln, lineIdx) => {
      flatLineRefs.push({ secIdx, lineIdx });
    });
  });

  const assignedLyrics = new Array<string>(flatLineRefs.length).fill('');
  if (cleanLyrics.length > 0 && flatLineRefs.length > 0) {
    if (cleanLyrics.length <= flatLineRefs.length) {
      // Spread lyrics evenly across the measured melodic lines so opening through ending align naturally
      for (let i = 0; i < cleanLyrics.length; i++) {
        const targetIdx =
          cleanLyrics.length === 1
            ? 0
            : Math.min(
                flatLineRefs.length - 1,
                Math.round((i * (flatLineRefs.length - 1)) / (cleanLyrics.length - 1))
              );
        assignedLyrics[targetIdx] = assignedLyrics[targetIdx]
          ? `${assignedLyrics[targetIdx]} / ${cleanLyrics[i]}`
          : cleanLyrics[i];
      }
    } else {
      // More lyric lines than measured staff lines: bucket consecutively without dropping a single word
      for (let i = 0; i < cleanLyrics.length; i++) {
        const targetIdx = Math.min(
          flatLineRefs.length - 1,
          Math.floor((i * flatLineRefs.length) / cleanLyrics.length)
        );
        assignedLyrics[targetIdx] = assignedLyrics[targetIdx]
          ? `${assignedLyrics[targetIdx]} / ${cleanLyrics[i]}`
          : cleanLyrics[i];
      }
    }
  }

  let flatCursor = 0;
  const updatedSections: SongSection[] = waveformSong.sections.map((sec) => ({
    ...sec,
    lines: sec.lines.map((ln) => {
      const nextLyric = assignedLyrics[flatCursor++] || ln.lyrics || '';
      return {
        ...ln,
        lyrics: nextLyric,
      };
    }),
  }));

  const cleanedTitle = options?.title?.trim();
  const nextSong: Song = {
    ...waveformSong,
    title: cleanedTitle || waveformSong.title,
    rawTranscript: options?.rawTranscript?.trim() || waveformSong.rawTranscript,
    musicalNotes: `${waveformSong.musicalNotes} Lyrics aligned onto your exact sung waveform melody (AI was locked to lyrics only).`,
    sections: updatedSections,
    updatedAt: new Date().toISOString(),
  };

  nextSong.abc = compileSongToAbc(nextSong, {
    solfaPosition: options?.solfaPosition || 'above',
    multiVoiceSatb: Boolean(
      options?.multiVoiceSatb ??
        (nextSong.purpose === 'choir-satb' || nextSong.purpose === 'hymn')
    ),
  });

  return nextSong;
}

import type { PlaybackArrangement, PlaybackStyle, Song, SongLine, SongSection } from '../types/song';
import { transposeKeyName } from './musicUtils';

// Map tonic sol-fa syllable -> semitone offset from Doh (0..11)
// In strict single-letter Curwen Sol-fa: `re` = sharp Re (+3), `la` = flat Lah (+8).
const SOLFA_SEMITONES: Record<string, number> = {
  d: 0,
  de: 1,
  ra: 1,
  r: 2,
  re: 3,
  ma: 3,
  m: 4,
  f: 5,
  fe: 6,
  ba: 6,
  s: 7,
  se: 8,
  la: 8,
  l: 9,
  le: 10,
  ta: 10,
  t: 11,
};

// Unambiguous spelled-out sol-fa words (excluding `re` and `la` which depend on context)
const SPELLED_SOLFA_WORD_RE = /^(do|doh|ray|mi|fa|fah|so|soh|sol|lah|ti|si)$/i;
const SPELLED_SOLFA_MAP: Record<string, number> = {
  do: 0,
  doh: 0,
  ray: 2,
  mi: 4,
  fa: 5,
  fah: 5,
  so: 7,
  soh: 7,
  sol: 7,
  lah: 9,
  ti: 11,
  si: 11,
};

function hasSpelledSolfaWords(text: string): boolean {
  const words = (text || '')
    .replace(/[|:.,;~'"()]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  return words.some((w) => SPELLED_SOLFA_WORD_RE.test(w));
}

function getSolfaSemitone(coreLower: string, spelledContext: boolean): number | null {
  if (coreLower in SPELLED_SOLFA_MAP) {
    return SPELLED_SOLFA_MAP[coreLower];
  }
  if (spelledContext) {
    if (coreLower === 're') return 2; // Ray in spelled-out sol-fa
    if (coreLower === 'la') return 9; // Lah in spelled-out sol-fa
  }
  if (coreLower in SOLFA_SEMITONES) {
    return SOLFA_SEMITONES[coreLower];
  }
  return null;
}

const MULTI_LETTER_SOLFA_RE = /^(do|doh|re|ray|mi|fa|fah|so|soh|sol|la|lah|ti|si|de|ra|ma|fe|ba|se|le|ta)[',]*$/i;

export const DEFAULT_PLAYBACK_ARRANGEMENT: PlaybackArrangement = {
  pianoStyle: 'ballad',
  reverbAmount: 0.18,
  stringsWarmth: 0.65,
  vocalClarity: 1.0,
};

// MIDI root pitch of Doh in octave 4 for each common key
const KEY_TO_MIDI_ROOT: Record<string, number> = {
  C: 60,
  Db: 61,
  'C#': 61,
  D: 62,
  Eb: 63,
  'D#': 63,
  E: 64,
  F: 65,
  Gb: 66,
  'F#': 66,
  G: 67,
  Ab: 68,
  'G#': 68,
  A: 69,
  Bb: 70,
  'A#': 70,
  B: 71,
  Cm: 60,
  'C#m': 61,
  Dbm: 61,
  Dm: 62,
  Ebm: 63,
  Em: 64,
  Fm: 65,
  'F#m': 66,
  Gm: 67,
  'G#m': 68,
  Abm: 68,
  Am: 69,
  Bbm: 70,
  Bm: 71,
};

// ABC pitch spelling using chromatic lookup (sharp/flat aware by key)
const FLAT_KEYS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Dm', 'Gm', 'Cm', 'Fm', 'Bbm']);
const SHARP_NAMES = ['C', '^C', 'D', '^D', 'E', 'F', '^F', 'G', '^G', 'A', '^A', 'B'];
const FLAT_NAMES = ['C', '_D', 'D', '_E', 'E', 'F', '_G', 'G', '_A', 'A', '_B', 'B'];

function midiToAbcPitch(midi: number, key: string): string {
  const safeMidi = Math.max(36, Math.min(96, Math.round(midi)));
  const pc = safeMidi % 12;
  const octave = Math.floor(safeMidi / 12) - 1; // 60 -> octave 4 (middle C = C in ABC)
  const names = FLAT_KEYS.has(key) ? FLAT_NAMES : SHARP_NAMES;
  const base = names[pc];

  // In ABC notation:
  // octave 3 -> C, D, E, F, G, A, B,
  // octave 4 -> C  D  E  F  G  A  B
  // octave 5 -> c  d  e  f  g  a  b
  // octave 6 -> c' d' e' ...
  const accidental = base.length > 1 ? base[0] : '';
  const letter = base.length > 1 ? base[1] : base[0];

  if (octave === 4) return `${accidental}${letter}`;
  if (octave === 5) return `${accidental}${letter.toLowerCase()}`;
  if (octave > 5) return `${accidental}${letter.toLowerCase()}${"'".repeat(octave - 5)}`;
  return `${accidental}${letter}${','.repeat(4 - octave)}`;
}

// Parse a single Tonic Sol-fa token like "d'", "s,", "fe", "-", "0"
interface CompiledNote {
  pitch: string; // ABC pitch or 'z' for rest
  eighths: number; // duration in L:1/8 units (1 quarter-beat in 4/4 = 2 eighths; half-beat '.' = 1; quarter-beat ',' = 0.5)
  isHold?: boolean;
  solfaLabel?: string; // Original Sol-fa syllable to engrave above/beneath the staff note
}

// NOTE: Bare "f" is the Tonic Sol-fa note FA, NEVER forte! Use "(f)" or "forte" for forte dynamics.
const DYNAMIC_PATTERN = /^(pp|p|mp|mf|ff|forte|cresc\.?|dim\.?|decresc\.?|rit\.?|rall\.?|fine|d\.c\.?)$/i;

const DYNAMIC_LEVELS: Record<string, number> = {
  pp: 0.45,
  p: 0.62,
  mp: 0.78,
  mf: 0.96,
  f: 1.15,
  forte: 1.15,
  ff: 1.32,
};

function isDynamicToken(token: string): boolean {
  const raw = token.trim();
  if (/^\(f\)$/i.test(raw)) return true;
  return DYNAMIC_PATTERN.test(raw.replace(/["()]/g, '').trim());
}

/**
 * Splits a half-beat segment on Tonic Sol-fa quarter-beat commas (`,`)
 * while strictly preserving lower-octave commas (`s,`, `d,,`, `t,`).
 * Rules:
 * - Spaced commas (`d , r`, `s, , l,`) are ALWAYS quarter-beat separators.
 * - Inline comma directly followed by a note letter, rest `0`, or hold `-`
 *   (e.g. `d,r`, `d,r,m,f`, `s,-`, `d,0`, `0,d`, `d',r'`) is a quarter-beat separator.
 * - Trailing comma at end of slot/word or before whitespace (e.g. `s,`, `d,,`, `s, d`)
 *   stays attached as a lower-octave mark.
 * - In `s,,r`, the first comma attaches to `s` (low Soh `s,`) and the second separates `s,` from `r`.
 */
export function splitQuarterBeatTokens(rawHalfBeat: string): string[] {
  const normalized = rawHalfBeat.replace(/\s*,\s*(?=,)/g, ',').trim();
  if (!normalized) return [];

  // Mark explicit spaced commas (`a , b` or `s, , l,`) as unambiguous quarter-beat delimiters
  const spacedMarked = normalized.replace(/\s+,\s*/g, '\u0001').replace(/,\s+(?=[dDrRmMfFsSlLtT0\-~])/g, (match, offset, str) => {
    // Check if the character before `,` is part of a multi-letter spelled-out word (e.g. `so, so`, `mi, fa`, `re, re`)
    const before = str.slice(0, offset);
    const wordMatch = before.match(/([a-zA-Z']+)$/);
    const prevWord = wordMatch ? wordMatch[1].replace(/'/g, '').toLowerCase() : '';
    if (prevWord.length >= 2 && /^(do|doh|re|ray|mi|fa|fah|so|soh|sol|la|lah|ti|si)$/.test(prevWord)) {
      return '\u0001'; // Trailing comma on spelled-out word is a phrasing separator, NEVER octave-down!
    }
    const prevChar = offset > 0 ? str[offset - 1] : '';
    if (/[dDrRmMfFsSlLtTaei']/.test(prevChar)) {
      return match; // Keep Curwen single-letter low-octave comma attached (e.g. `s, d`)
    }
    return '\u0001';
  });

  const chunks = spacedMarked.split('\u0001');
  const out: string[] = [];

  for (const chunk of chunks) {
    const trimmed = chunk.trim();
    if (!trimmed) {
      out.push('0');
      continue;
    }

    // If the chunk ends with a trailing comma on a multi-letter spelled-out word (e.g. `so,` or `mi,`), strip that comma cleanly
    const cleanedMultiWord = trimmed
      .split(/\s+/)
      .map((part) => {
        if (/,+$/.test(part)) {
          const base = part.replace(/,+$/, '');
          const baseLetters = base.replace(/'/g, '');
          if (baseLetters.length >= 2 && MULTI_LETTER_SOLFA_RE.test(part)) {
            return base;
          }
        }
        return part;
      })
      .join(' ');

    // Walk character by character to split inline quarter-beat commas
    let current = '';
    for (let i = 0; i < cleanedMultiWord.length; i++) {
      const ch = cleanedMultiWord[i];
      if (ch === ',') {
        const next = cleanedMultiWord[i + 1] ?? '';
        const prev = cleanedMultiWord[i - 1] ?? '';
        const nextIsTokenStart = /[dDrRmMfFsSlLtT0\-]/.test(next);

        if (nextIsTokenStart) {
          // If prev was already a comma (e.g. `s,,r`), prev stayed on `s,` and THIS comma is the separator!
          // If prev is a syllable/octave-up/0/- (e.g. `d,r`, `s,-`, `d',r'`), THIS comma is the quarter-beat separator!
          if (!current.trim()) {
            out.push('0');
          } else {
            out.push(current.trim());
          }
          current = '';
          continue;
        }
        // If `s,,r` where next is `,` and next+1 is a note/hold/rest: attach first `,` to `s`!
        if (next === ',' && /[dDrRmMfFsSlLtT0\-]/.test(prev)) {
          current += ch;
          continue;
        }
        // Otherwise trailing / octave-down comma (`s,`, `d,,`, `s, d`)
        current += ch;
      } else {
        current += ch;
      }
    }

    const tail = current.trim();
    if (tail) {
      // Allow spaces between tokens inside the same subdivision (e.g. `d r`)
      const spacePieces = tail.split(/\s+/).filter(Boolean);
      out.push(...spacePieces);
    }
  }

  return out;
}

export interface SolfaMeasureEvent {
  beatIndex: number;
  startOffsetBeats: number;
  durationBeats: number;
  rawToken: string;
  kind: 'note' | 'hold' | 'rest' | 'dynamic';
  stressLevel: 'strong' | 'medium' | 'weak';
  stressVelocity: number;
  subdivision: 1 | 2 | 4; // 1 = full beat (:), 2 = half-beat (.), 4 = quarter-beat (,)
  hasBreathAfter: boolean;
  isBarStart: boolean;
}

function getBeatStress(
  beatIndex: number,
  timeSignature: string
): { level: 'strong' | 'medium' | 'weak'; velocity: number } {
  const [numStr, denStr] = (timeSignature || '4/4').split('/');
  const num = Number(numStr) || 4;
  const den = Number(denStr) || 4;

  // Barline `|` always carries the strongest stress (beat 1 of every measure)
  if (beatIndex === 0) {
    return { level: 'strong', velocity: 1.16 };
  }
  // Nigerian/West African compound 6/8, 9/8, 12/8: 3-pulse groups with warm off-beat bounce
  if (den === 8 && num % 3 === 0) {
    if (beatIndex % 3 === 0) {
      return { level: 'medium', velocity: 0.98 };
    }
    // Characteristic Nigerian praise bell/lift on the 3rd pulse of each triplet group
    if (beatIndex % 3 === 2) {
      return { level: 'weak', velocity: 0.86 };
    }
    return { level: 'weak', velocity: 0.72 };
  }
  // Asymmetric Afro-fusion 7/8 (2+2+3 grouping)
  if (num === 7 && den === 8) {
    if (beatIndex === 2 || beatIndex === 4) {
      return { level: 'medium', velocity: 0.95 };
    }
    return { level: 'weak', velocity: 0.76 };
  }
  // Asymmetric 5/4 (3+2 grouping)
  if (num === 5 && den === 4) {
    if (beatIndex === 3) {
      return { level: 'medium', velocity: 0.96 };
    }
    return { level: 'weak', velocity: 0.78 };
  }
  // Medium stress on beat 3 of 4/4 or beat 2 of 2/2 (cut-time Highlife)
  if ((num === 4 && den === 4 && beatIndex === 2) || (num === 2 && den === 2 && beatIndex === 1)) {
    return { level: 'medium', velocity: 0.96 };
  }
  // Weak beats (2 & 4 in 4/4, 2 & 3 in 3/4, etc.)
  return { level: 'weak', velocity: 0.78 };
}

function parseSolfaMeasureEvents(
  measureText: string,
  timeSignature: string,
  spelledContext = false
): { events: SolfaMeasureEvent[]; totalBeats: number } {
  const [numStr] = (timeSignature || '4/4').split('/');
  const beatsPerBar = Math.max(2, Number(numStr) || 4);

  // If user pasted a plain list of notes with NO colons (e.g. `so, so mi, mi, fa, re, mi, do, re, re`)
  // and NO inline Curwen quarter-beat marks (`d,r`), give every note a crisp, clear beat or half-beat
  // instead of cramming all 10 notes into a single beat (which causes skipped/merged sounds!).
  const hasColons = measureText.includes(':');
  const hasDots = measureText.replace(/\b(cresc|dim|decresc|rit|rall)\./gi, '').includes('.');
  const hasInlineQuarterComma = /[dDrRmMfFsSlLtT0\-],[dDrRmMfFsSlLtT0\-]/.test(measureText);

  if (!hasColons && !hasDots && !hasInlineQuarterComma) {
    const rawTokens = splitQuarterBeatTokens(measureText).filter((t) => t.trim().length > 0);
    const timedTokens = rawTokens.filter((t) => t !== '~' && !isDynamicToken(t));
    if (timedTokens.length >= 2 && (spelledContext || timedTokens.length > 1)) {
      const events: SolfaMeasureEvent[] = [];
      // Keep phrasing comfortable: <= beatsPerBar notes -> 1 beat each; longer phrase -> 0.5 beat each
      const noteBeatDur = timedTokens.length > beatsPerBar ? 0.5 : 1.0;
      const sub: 1 | 2 = noteBeatDur < 1 ? 2 : 1;
      let cursor = 0;

      // Also track trailing comma phrasing breaks on spelled-out words
      const rawPieces = measureText.trim().split(/\s+/).filter(Boolean);
      let pieceIdx = 0;

      for (const tok of rawTokens) {
        if (tok === '~') {
          if (events.length > 0) events[events.length - 1].hasBreathAfter = true;
          continue;
        }
        if (isDynamicToken(tok)) {
          const beatIdx = Math.floor(cursor) % beatsPerBar;
          const stress = getBeatStress(beatIdx, timeSignature);
          events.push({
            beatIndex: beatIdx,
            startOffsetBeats: cursor,
            durationBeats: 0,
            rawToken: tok,
            kind: 'dynamic',
            stressLevel: stress.level,
            stressVelocity: stress.velocity,
            subdivision: 1,
            hasBreathAfter: false,
            isBarStart: false,
          });
          continue;
        }

        const matchedRaw = rawPieces[pieceIdx++] || '';
        const hadPhrasingComma =
          /,+$/.test(matchedRaw) &&
          matchedRaw.replace(/[',]/g, '').length >= 2 &&
          MULTI_LETTER_SOLFA_RE.test(matchedRaw);
        const hasBreathAfter = tok.includes('~') || hadPhrasingComma;
        const cleaned = tok.replace(/~/g, '').trim();
        const beatIdx = Math.floor(cursor) % beatsPerBar;
        const stress = getBeatStress(beatIdx, timeSignature);

        const kind: SolfaMeasureEvent['kind'] =
          !cleaned || cleaned === '0'
            ? 'rest'
            : cleaned === '-'
            ? 'hold'
            : 'note';

        events.push({
          beatIndex: beatIdx,
          startOffsetBeats: cursor,
          durationBeats: noteBeatDur,
          rawToken: cleaned || '0',
          kind,
          stressLevel: stress.level,
          stressVelocity: stress.velocity,
          subdivision: sub,
          hasBreathAfter,
          isBarStart: cursor === 0 || (Math.abs(cursor - Math.floor(cursor)) < 0.001 && beatIdx === 0),
        });
        cursor += noteBeatDur;
      }

      return { events, totalBeats: Math.max(noteBeatDur, cursor) };
    }
  }

  const beatSlots = measureText.split(':');
  const events: SolfaMeasureEvent[] = [];
  let beatCursor = 0;

  for (let beatIdx = 0; beatIdx < beatSlots.length; beatIdx++) {
    const rawSlot = beatSlots[beatIdx].trim();
    const stress = getBeatStress(beatIdx, timeSignature);

    if (!rawSlot) {
      // Empty beat slot inside a bar behaves as a silent rest beat (exact duration = 1)
      events.push({
        beatIndex: beatIdx,
        startOffsetBeats: beatCursor,
        durationBeats: 1,
        rawToken: '0',
        kind: 'rest',
        stressLevel: stress.level,
        stressVelocity: stress.velocity,
        subdivision: 1,
        hasBreathAfter: false,
        isBarStart: beatIdx === 0,
      });
      beatCursor += 1;
      continue;
    }

    // Half-beat subdivision split on full stop `.` (ignoring dots inside dynamics like `cresc.` / `dim.` / `rit.` / `D.C.`)
    const protectedSlot = rawSlot.replace(
      /\b(cresc|dim|decresc|rit|rall)\./gi,
      '$1__DOT__'
    ).replace(/\bD\.C\./gi, 'D__DOT__C__DOT__');

    const dotParts = protectedSlot
      .split('.')
      .map((p) => p.replace(/__DOT__/g, '.').trim())
      .filter((p) => p.length > 0);

    const effectiveHalfParts = dotParts.length > 0 ? dotParts : ['0'];
    const halfCount = effectiveHalfParts.length;
    const halfDuration = 1 / halfCount;
    let subCursor = 0;

    for (let hIdx = 0; hIdx < halfCount; hIdx++) {
      const quarterTokens = splitQuarterBeatTokens(effectiveHalfParts[hIdx]);
      const realTokens: string[] = [];

      // Separate dynamic / standalone breath markers from timed pitch/rest/hold slots
      for (const tok of quarterTokens) {
        if (tok === '~') {
          if (events.length > 0) {
            events[events.length - 1].hasBreathAfter = true;
          }
          continue;
        }
        if (isDynamicToken(tok)) {
          events.push({
            beatIndex: beatIdx,
            startOffsetBeats: beatCursor + subCursor,
            durationBeats: 0,
            rawToken: tok,
            kind: 'dynamic',
            stressLevel: stress.level,
            stressVelocity: stress.velocity,
            subdivision: 1,
            hasBreathAfter: false,
            isBarStart: false,
          });
          continue;
        }
        realTokens.push(tok);
      }

      if (realTokens.length === 0) {
        if (dotParts.length > 1 || quarterTokens.every((t) => t === '~' || isDynamicToken(t))) {
          // If the entire beat was just a dynamic mark, don't advance cursor
          if (halfCount === 1) {
            continue;
          }
        }
        subCursor += halfDuration;
        continue;
      }

      const quarterCount = realTokens.length;
      const tokDuration = halfDuration / quarterCount;
      const subdivision: 1 | 2 | 4 =
        quarterCount >= 2 ? 4 : halfCount >= 2 ? 2 : 1;

      for (let qIdx = 0; qIdx < quarterCount; qIdx++) {
        const rawTok = realTokens[qIdx];
        const hasBreathAfter = rawTok.includes('~');
        const cleaned = rawTok.replace(/~/g, '').trim();

        const isFirstOfBeat = hIdx === 0 && qIdx === 0;
        const subStressMultiplier =
          qIdx > 0 ? 0.82 : hIdx > 0 ? 0.88 : 1.0;

        const kind: SolfaMeasureEvent['kind'] =
          !cleaned || cleaned === '0'
            ? 'rest'
            : cleaned === '-'
            ? 'hold'
            : 'note';

        events.push({
          beatIndex: beatIdx,
          startOffsetBeats: beatCursor + subCursor,
          durationBeats: tokDuration,
          rawToken: cleaned || '0',
          kind,
          stressLevel: stress.level,
          stressVelocity: stress.velocity * subStressMultiplier,
          subdivision,
          hasBreathAfter,
          isBarStart: beatIdx === 0 && isFirstOfBeat,
        });

        subCursor += tokDuration;
      }
    }

    // Only advance beatCursor when at least one timed event existed in this beat slot
    if (subCursor > 0) {
      beatCursor += 1;
    }
  }

  return { events, totalBeats: beatCursor };
}

function parseSingleSolfaPitch(
  token: string,
  midiRoot: number,
  key: string,
  spelledContext = false
): string | null {
  const cleaned = token.replace(/[~"()]/g, '').trim();
  if (!cleaned || cleaned === '0') return 'z';
  if (cleaned === '-') return null; // hold previous note
  if (isDynamicToken(cleaned)) return null;

  const up = (cleaned.match(/'/g) || []).length;
  const down = (cleaned.match(/,/g) || []).length;
  const core = cleaned.replace(/[',]/g, '').toLowerCase();
  const semi = getSolfaSemitone(core, spelledContext);
  if (semi === null) return null;

  const midi = midiRoot + semi + (up - down) * 12;
  return midiToAbcPitch(midi, key);
}

/**
 * Formats exact L:1/8 ABC duration suffix supporting:
 * - quarter-beats (0.25 beat = 0.5 eighth -> "/2")
 * - half-beats (0.5 beat = 1 eighth -> "")
 * - dotted half-beats (0.75 beat = 1.5 eighths -> "3/2")
 * - full beats (1 beat = 2 eighths -> "2")
 * - longer holds (3, 4, 6, 8...)
 */
function formatDurationSuffix(eighths: number): string {
  const halfSteps = Math.max(1, Math.round(eighths * 2)); // unit = sixteenth note (1/2 eighth)
  if (halfSteps === 1) return '/2';
  if (halfSteps === 2) return '';
  if (halfSteps % 2 === 0) return String(halfSteps / 2);
  return `${halfSteps}/2`;
}

function sanitizeAbcAnnotation(text: string): string {
  return text.replace(/["~()]/g, '').replace(/\s+/g, ' ').trim();
}

function convertSolfaMeasureToAbc(
  measureText: string,
  midiRoot: number,
  key: string,
  chordsForBar: string[],
  beatsPerBar: number,
  isSixEight: boolean,
  timeSignature: string,
  spelledContext = false,
  solfaPosition: 'none' | 'above' | 'below' = 'none'
): string {
  const unitsPerBeat = isSixEight ? 1 : 2; // In L:1/8, 1 quarter-beat = 2 eighths; in 6/8, 1 pulse = 1 eighth
  const { events } = parseSolfaMeasureEvents(measureText, timeSignature, spelledContext);
  const notes: CompiledNote[] = [];

  for (const ev of events) {
    if (ev.kind === 'dynamic') continue;
    const eighths = ev.durationBeats * unitsPerBeat;

    if (ev.kind === 'hold') {
      if (notes.length > 0 && notes[notes.length - 1].pitch !== 'z') {
        notes[notes.length - 1].eighths += eighths;
      } else {
        notes.push({ pitch: 'z', eighths, solfaLabel: '0' });
      }
      continue;
    }

    if (ev.kind === 'rest') {
      notes.push({ pitch: 'z', eighths, solfaLabel: '0' });
      continue;
    }

    const pitch = parseSingleSolfaPitch(ev.rawToken, midiRoot, key, spelledContext);
    const label = sanitizeAbcAnnotation(ev.rawToken);
    if (pitch === null) {
      notes.push({ pitch: 'z', eighths, solfaLabel: '0' });
    } else {
      notes.push({ pitch, eighths, solfaLabel: label });
    }
  }

  // If the line had fewer beat slots than the meter expects, gently pad with rest
  const totalEighths = notes.reduce((acc, n) => acc + n.eighths, 0);
  const expectedTotal = beatsPerBar * unitsPerBeat;
  if (notes.length === 0) {
    notes.push({ pitch: 'z', eighths: expectedTotal });
  } else if (totalEighths < expectedTotal && totalEighths > 0) {
    const diff = expectedTotal - totalEighths;
    if (diff > 0 && diff <= 4) {
      notes.push({ pitch: 'z', eighths: diff });
    }
  }

  // Attach chord symbols and optional Sol-fa note annotations directly above/beneath each note
  const parts = notes.map((n, idx) => {
    const chord =
      chordsForBar.length === 1 && idx === 0
        ? `"${chordsForBar[0]}"`
        : chordsForBar.length > 1 && idx === 0 && chordsForBar[0]
        ? `"${chordsForBar[0]}"`
        : chordsForBar.length > 1 && idx === Math.floor(notes.length / 2) && chordsForBar[1]
        ? `"${chordsForBar[1]}"`
        : '';

    let solfaAnn = '';
    if (solfaPosition !== 'none' && n.solfaLabel && n.pitch !== 'z') {
      const prefix = solfaPosition === 'below' ? '_' : '^';
      solfaAnn = `"${prefix}${n.solfaLabel}"`;
    }

    return `${chord}${solfaAnn}${n.pitch}${formatDurationSuffix(n.eighths)}`;
  });

  return parts.join(' ');
}

function getLineSolfaSource(line: SongLine, preferredPart?: 'S' | 'A' | 'T' | 'B'): string {
  // When requesting a specific SATB voice, never copy Soprano into an empty A/T/B part
  if (preferredPart) {
    const specific = line.parts?.[preferredPart]?.trim();
    if (specific) return specific;
    if (preferredPart === 'S' && line.solfa?.trim()) return line.solfa.trim();
    return '';
  }
  if (line.parts?.S?.trim()) return line.parts.S.trim();
  if (line.solfa?.trim()) return line.solfa.trim();
  if (line.parts?.A?.trim()) return line.parts.A.trim();
  if (line.parts?.T?.trim()) return line.parts.T.trim();
  if (line.parts?.B?.trim()) return line.parts.B.trim();
  return '';
}

function convertSolfaLineToAbc(
  rawSolfa: string,
  chordsLine: string,
  midiRoot: number,
  key: string,
  timeSignature: string,
  solfaPosition: 'none' | 'above' | 'below' = 'none'
): string {
  const trimmed = rawSolfa.trim();
  if (!trimmed) return '';

  const [numStr, denStr] = (timeSignature || '4/4').split('/');
  const beatsPerBar = Number(numStr) || 4;
  const isSixEight = Number(denStr) === 8;

  const hasRepeatStart = trimmed.includes('|:');
  const hasRepeatEnd = trimmed.includes(':|');
  const hasDoubleEnd = trimmed.endsWith('||');

  const measures = trimmed
    .replace(/\|:/g, '|')
    .replace(/:\|/g, '|')
    .split(/\|+/)
    .map((m) => m.trim())
    .filter((m) => m.length > 0);

  if (measures.length === 0) return '';

  const allChords = chordsLine
    .trim()
    .split(/\s+/)
    .filter((c) => /^[A-G][#b]?[a-zA-Z0-9/]*$/.test(c));

  const spelledContext = hasSpelledSolfaWords(trimmed);

  const abcBars = measures.map((measure, idx) => {
    let barChords: string[] = [];
    if (allChords.length > 0) {
      if (measures.length === 1) {
        barChords = allChords.slice(0, 2);
      } else if (allChords.length >= measures.length * 2) {
        barChords = allChords.slice(idx * 2, idx * 2 + 2);
      } else if (idx < allChords.length) {
        barChords = [allChords[idx]];
      }
    }
    return convertSolfaMeasureToAbc(
      measure,
      midiRoot,
      key,
      barChords,
      beatsPerBar,
      isSixEight,
      timeSignature,
      spelledContext,
      solfaPosition
    );
  });

  const prefix = hasRepeatStart ? '|: ' : '';
  const suffix = hasRepeatEnd ? ' :|' : hasDoubleEnd ? ' ||' : ' |';
  return `${prefix}${abcBars.join(' | ')}${suffix}`;
}

export function compileSongToAbc(
  song: Song,
  options?: {
    semitoneOffset?: number;
    multiVoiceSatb?: boolean;
    solfaPosition?: 'none' | 'above' | 'below';
  }
): string {
  const semitoneOffset = options?.semitoneOffset || 0;
  const solfaPosition = options?.solfaPosition ?? 'none';
  const displayedKey = transposeKeyName(song.key || 'C', semitoneOffset);
  const baseMidiRoot = KEY_TO_MIDI_ROOT[song.key] ?? 60;
  const midiRoot = baseMidiRoot + semitoneOffset;

  const lines: string[] = [
    'X:1',
    `T:${song.title || 'Untitled Script'}`,
    `C:${song.composer || 'Original Draft'}`,
    `M:${song.timeSignature || '4/4'}`,
    'L:1/8',
    `Q:1/4=${song.tempo || 80}`,
    `K:${displayedKey}`,
  ];

  const activePartKeys = (['S', 'A', 'T', 'B'] as const).filter((k) =>
    song.sections.some((sec) => sec.lines.some((ln) => Boolean(ln.parts?.[k]?.trim())))
  );

  const hasSatb = Boolean(options?.multiVoiceSatb) && activePartKeys.length > 0;

  if (hasSatb) {
    // Separate labeled staff per SATB part so every singer sees their own staff + Sol-fa clearly
    lines.push(`%%score [${activePartKeys.join(' ')}]`);
    if (activePartKeys.includes('S')) lines.push('V:S clef=treble name="Soprano" sname="S"');
    if (activePartKeys.includes('A')) lines.push('V:A clef=treble name="Alto" sname="A"');
    if (activePartKeys.includes('T')) lines.push('V:T clef=bass name="Tenor" sname="T"');
    if (activePartKeys.includes('B')) lines.push('V:B clef=bass name="Bass" sname="B"');
  }

  let hasAnyMusic = false;

  for (const section of song.sections) {
    const sectionHeaderLines: string[] = [];
    for (const ln of section.lines) {
      if (hasSatb) {
        const sAbc = activePartKeys.includes('S')
          ? convertSolfaLineToAbc(
              getLineSolfaSource(ln, 'S'),
              ln.chords,
              midiRoot,
              displayedKey,
              song.timeSignature,
              solfaPosition
            )
          : '';
        const aAbc = activePartKeys.includes('A')
          ? convertSolfaLineToAbc(
              getLineSolfaSource(ln, 'A'),
              '',
              midiRoot,
              displayedKey,
              song.timeSignature,
              solfaPosition
            )
          : '';
        const tAbc = activePartKeys.includes('T')
          ? convertSolfaLineToAbc(
              getLineSolfaSource(ln, 'T'),
              '',
              midiRoot - 12,
              displayedKey,
              song.timeSignature,
              solfaPosition
            )
          : '';
        const bAbc = activePartKeys.includes('B')
          ? convertSolfaLineToAbc(
              getLineSolfaSource(ln, 'B'),
              '',
              midiRoot - 12,
              displayedKey,
              song.timeSignature,
              solfaPosition
            )
          : '';
        if (sAbc || aAbc || tAbc || bAbc) {
          hasAnyMusic = true;
          const lyricText = ln.lyrics.trim();
          if (sAbc) {
            sectionHeaderLines.push(`[V:S] ${sAbc}`);
            if (lyricText) sectionHeaderLines.push(`w: ${lyricText}`);
          }
          if (aAbc) {
            sectionHeaderLines.push(`[V:A] ${aAbc}`);
            if (lyricText) sectionHeaderLines.push(`w: ${lyricText}`);
          }
          if (tAbc) {
            sectionHeaderLines.push(`[V:T] ${tAbc}`);
            if (lyricText) sectionHeaderLines.push(`w: ${lyricText}`);
          }
          if (bAbc) {
            sectionHeaderLines.push(`[V:B] ${bAbc}`);
            if (lyricText) sectionHeaderLines.push(`w: ${lyricText}`);
          }
        }
      } else {
        const src = getLineSolfaSource(ln);
        const abcLine = convertSolfaLineToAbc(
          src,
          ln.chords,
          midiRoot,
          displayedKey,
          song.timeSignature,
          solfaPosition
        );
        if (abcLine) {
          hasAnyMusic = true;
          sectionHeaderLines.push(abcLine);
          if (ln.lyrics.trim()) {
            sectionHeaderLines.push(`w: ${ln.lyrics.trim()}`);
          }
        }
      }
    }

    if (sectionHeaderLines.length > 0) {
      lines.push(`P:${section.label}`);
      lines.push(...sectionHeaderLines);
    }
  }

  if (!hasAnyMusic) {
    const restPitch = midiToAbcPitch(midiRoot, displayedKey);
    lines.push(`"${displayedKey}"${restPitch}2 z2 z4 ||`);
  }

  return lines.join('\n');
}

// Easy Bar Editing Helpers
export function countBars(solfa: string): number {
  const trimmed = (solfa || '').trim();
  if (!trimmed) return 0;
  return trimmed
    .replace(/\|:/g, '|')
    .replace(/:\|/g, '|')
    .split(/\|+/)
    .map((m) => m.trim())
    .filter((m) => m.length > 0).length;
}

export function removeLastBar(solfa: string): string {
  const trimmed = (solfa || '').trim();
  if (!trimmed) return '';
  const hasDoubleEnd = trimmed.endsWith('||');
  const bars = trimmed
    .split(/\|+/)
    .map((m) => m.trim())
    .filter((m) => m.length > 0);
  if (bars.length <= 1) return '';
  const remaining = bars.slice(0, -1);
  return `| ${remaining.join(' | ')} ${hasDoubleEnd ? '||' : '|'}`;
}

export function addEmptyBar(solfa: string, timeSignature: string): string {
  const [numStr] = (timeSignature || '4/4').split('/');
  const beats = Math.max(2, Math.min(12, Number(numStr) || 4));
  const emptyMeasure = Array(beats).fill('0').join(' : ');

  const trimmed = (solfa || '').trim();
  if (!trimmed) return `| ${emptyMeasure} |`;
  const hasDoubleEnd = trimmed.endsWith('||');
  const withoutEnd = trimmed.replace(/\s*\|\|?\s*$/, '').trim();
  const base = withoutEnd.startsWith('|') ? withoutEnd : `| ${withoutEnd}`;
  return `${base} | ${emptyMeasure} ${hasDoubleEnd ? '||' : '|'}`;
}

// Pure Web Audio tonic triad chime for instant audible transposition feedback (zero external soundfont needed)
export function playKeyReferenceChord(key: string): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const rootMidi = KEY_TO_MIDI_ROOT[key] ?? 60;
    const isMinor = key.endsWith('m');
    const intervals = isMinor ? [0, 3, 7] : [0, 4, 7];

    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.001, now);
    master.gain.exponentialRampToValueAtTime(0.18, now + 0.04);
    master.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
    master.connect(ctx.destination);

    intervals.forEach((semi) => {
      const freq = 440 * Math.pow(2, (rootMidi + semi - 69) / 12);
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      osc.connect(master);
      osc.start(now);
      osc.stop(now + 0.9);
    });

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 1050);
  } catch {
    // ignore audio context errors silently
  }
}

// Convert a single Sol-fa note token into a MIDI number relative to key
function solfaTokenToMidi(token: string, midiRoot: number, spelledContext = false): number | null {
  const cleaned = token.replace(/[~"()|:]/g, '').trim();
  if (!cleaned || cleaned === '0' || cleaned === '-') return null;
  if (isDynamicToken(token)) return null;
  const up = (cleaned.match(/'/g) || []).length;
  const down = (cleaned.match(/,/g) || []).length;
  const core = cleaned.replace(/[',]/g, '').toLowerCase();
  const semi = getSolfaSemitone(core, spelledContext);
  if (semi === null) return null;
  return midiRoot + semi + (up - down) * 12;
}

// Shared lightweight pitch-pipe AudioContext for zero-latency note previews
let sharedPitchCtx: AudioContext | null = null;
function getSharedAudioContext(): AudioContext | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedPitchCtx || sharedPitchCtx.state === 'closed') {
      sharedPitchCtx = new AudioCtx();
    }
    if (sharedPitchCtx.state === 'suspended') {
      void sharedPitchCtx.resume();
    }
    return sharedPitchCtx;
  } catch {
    return null;
  }
}

// Play a single Sol-fa note (used as an instant pitch pipe on the Sol-fa Pad)
export function playSolfaNote(token: string, key: string, semitoneOffset = 0): void {
  const ctx = getSharedAudioContext();
  if (!ctx) return;
  const midiRoot = (KEY_TO_MIDI_ROOT[key] ?? 60) + semitoneOffset;
  const midi = solfaTokenToMidi(token, midiRoot);
  if (midi === null) return;

  const now = ctx.currentTime;
  const freq = 440 * Math.pow(2, (midi - 69) / 12);

  const osc = ctx.createOscillator();
  const overtone = ctx.createOscillator();
  const gain = ctx.createGain();
  const overtoneGain = ctx.createGain();

  osc.type = 'triangle';
  osc.frequency.setValueAtTime(freq, now);
  overtone.type = 'sine';
  overtone.frequency.setValueAtTime(freq * 2, now);

  overtoneGain.gain.setValueAtTime(0.14, now);
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(0.22, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

  osc.connect(gain);
  overtone.connect(overtoneGain);
  overtoneGain.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  overtone.start(now);
  osc.stop(now + 0.48);
  overtone.stop(now + 0.48);
}

interface ScheduledNote {
  midi: number | null; // null = rest
  startBeats: number;
  durationBeats: number;
  velocity: number; // stress × dynamic multiplier
  hasBreathAfter?: boolean;
  stretchFactor?: number; // >1 during rit.
  tokenLabel?: string;
}

interface RhythmicCue {
  startBeats: number;
  durationBeats: number;
  kind: 'attack' | 'hold' | 'rest';
  subdivision: 1 | 2 | 4; // 1 = full beat (:), 2 = half-beat (.), 4 = quarter-beat (,)
  isBarStart: boolean;
  velocity: number;
  hasBreathAfter: boolean;
  tokenLabel?: string;
  barNumber?: number;
  sectionLabel?: string;
}

export interface PlaybackProgress {
  label: string;
  noteText: string;
  barNumber: number;
  totalBars: number;
}

interface DynamicState {
  gain: number;
  trend: 'steady' | 'cresc' | 'dim';
  inRit: boolean;
}

function readLeadingDynamicFromNote(noteText: string | undefined, state: DynamicState): DynamicState {
  if (!noteText) return state;
  const next = { ...state };
  const lower = noteText.toLowerCase();
  const match = lower.match(/^\s*(pp|p|mp|mf|f|ff)\b/);
  if (match && match[1] in DYNAMIC_LEVELS) {
    next.gain = DYNAMIC_LEVELS[match[1]];
    next.trend = 'steady';
  }
  if (/\b(decresc|dim)\b/.test(lower)) next.trend = 'dim';
  else if (/\bcresc\b/.test(lower)) next.trend = 'cresc';
  if (/\brit\.?\b/.test(lower)) next.inRit = true;
  return next;
}

function applyDynamicToken(rawTok: string, state: DynamicState): void {
  const trimmed = rawTok.trim();
  if (/^\(f\)$/i.test(trimmed)) {
    state.gain = DYNAMIC_LEVELS.f;
    state.trend = 'steady';
    return;
  }
  const clean = trimmed.replace(/["()]/g, '').trim().toLowerCase().replace(/\.$/, '');
  if (clean in DYNAMIC_LEVELS) {
    state.gain = DYNAMIC_LEVELS[clean];
    state.trend = 'steady';
  } else if (clean === 'cresc') {
    state.trend = 'cresc';
  } else if (clean === 'dim' || clean === 'decresc') {
    state.trend = 'dim';
  } else if (clean === 'rit' || clean === 'rall') {
    state.inRit = true;
  }
}

function stepDynamicState(state: DynamicState, beatsElapsed: number): void {
  if (state.trend === 'cresc') {
    state.gain = Math.min(1.32, state.gain + beatsElapsed * 0.06);
  } else if (state.trend === 'dim') {
    state.gain = Math.max(0.45, state.gain - beatsElapsed * 0.06);
  }
}

function parseSolfaSequence(
  rawSolfa: string,
  midiRoot: number,
  timeSignature = '4/4',
  initialDynamic: DynamicState = { gain: 0.96, trend: 'steady', inRit: false }
): {
  notes: ScheduledNote[];
  cues: RhythmicCue[];
  barStarts: number[];
  totalBeats: number;
  endDynamic: DynamicState;
} {
  const trimmed = (rawSolfa || '').trim();
  const dyn: DynamicState = { ...initialDynamic };
  if (!trimmed) {
    return { notes: [], cues: [], barStarts: [], totalBeats: 0, endDynamic: dyn };
  }

  const spelledContext = hasSpelledSolfaWords(trimmed);

  const measures = trimmed
    .replace(/\|:/g, '|')
    .replace(/:\|/g, '|')
    .split(/\|+/)
    .map((m) => m.trim())
    .filter(Boolean);

  const notes: ScheduledNote[] = [];
  const cues: RhythmicCue[] = [];
  const barStarts: number[] = [];
  let cursor = 0;

  for (let mIdx = 0; mIdx < measures.length; mIdx++) {
    const measure = measures[mIdx];
    barStarts.push(cursor);
    const { events, totalBeats } = parseSolfaMeasureEvents(measure, timeSignature, spelledContext);

    for (const ev of events) {
      if (ev.kind === 'dynamic') {
        applyDynamicToken(ev.rawToken, dyn);
        continue;
      }

      const absStart = cursor + ev.startOffsetBeats;
      const effectiveVelocity = Math.max(0.32, Math.min(1.42, ev.stressVelocity * dyn.gain));
      const stretchFactor = dyn.inRit ? 1.18 : 1.0;

      if (ev.kind === 'hold') {
        if (notes.length > 0 && notes[notes.length - 1].midi !== null) {
          notes[notes.length - 1].durationBeats += ev.durationBeats;
          if (ev.hasBreathAfter) notes[notes.length - 1].hasBreathAfter = true;
        }
        cues.push({
          startBeats: absStart,
          durationBeats: ev.durationBeats,
          kind: 'hold',
          subdivision: ev.subdivision,
          isBarStart: false,
          velocity: effectiveVelocity,
          hasBreathAfter: ev.hasBreathAfter,
          tokenLabel: '—',
          barNumber: mIdx + 1,
        });
      } else if (ev.kind === 'rest') {
        if (ev.hasBreathAfter && notes.length > 0) {
          notes[notes.length - 1].hasBreathAfter = true;
        }
        cues.push({
          startBeats: absStart,
          durationBeats: ev.durationBeats,
          kind: 'rest',
          subdivision: ev.subdivision,
          isBarStart: ev.isBarStart,
          velocity: effectiveVelocity,
          hasBreathAfter: ev.hasBreathAfter,
          tokenLabel: 'rest',
          barNumber: mIdx + 1,
        });
      } else {
        const midi = solfaTokenToMidi(ev.rawToken, midiRoot, spelledContext);
        if (midi !== null) {
          notes.push({
            midi,
            startBeats: absStart,
            durationBeats: ev.durationBeats,
            velocity: effectiveVelocity,
            hasBreathAfter: ev.hasBreathAfter,
            stretchFactor,
            tokenLabel: ev.rawToken,
          });
          cues.push({
            startBeats: absStart,
            durationBeats: ev.durationBeats,
            kind: 'attack',
            subdivision: ev.subdivision,
            isBarStart: ev.isBarStart,
            velocity: effectiveVelocity,
            hasBreathAfter: ev.hasBreathAfter,
            tokenLabel: ev.rawToken,
            barNumber: mIdx + 1,
          });
        } else {
          // Treat unrecognized symbol gracefully as rest slot to keep beat timing strictly aligned
          cues.push({
            startBeats: absStart,
            durationBeats: ev.durationBeats,
            kind: 'rest',
            subdivision: ev.subdivision,
            isBarStart: ev.isBarStart,
            velocity: effectiveVelocity,
            hasBreathAfter: ev.hasBreathAfter,
            tokenLabel: 'rest',
            barNumber: mIdx + 1,
          });
        }
      }

      stepDynamicState(dyn, ev.durationBeats);
    }

    cursor += totalBeats;
  }

  return { notes, cues, barStarts, totalBeats: cursor, endDynamic: dyn };
}

export interface PlaybackHandle {
  stop: () => void;
  durationMs: number;
}

export interface EnsembleLayers {
  vocals: boolean;
  piano: boolean;
  strings: boolean;
}

export const DEFAULT_ENSEMBLE_LAYERS: EnsembleLayers = {
  vocals: true,
  piano: true,
  strings: true,
};

interface ScheduledChord {
  midiNotes: number[];
  bassMidi: number;
  startBeats: number;
  durationBeats: number;
}

const NOTE_NAME_TO_SEMITONE: Record<string, number> = {
  C: 0,
  'C#': 1,
  Db: 1,
  D: 2,
  'D#': 3,
  Eb: 3,
  E: 4,
  Fb: 4,
  'E#': 5,
  F: 5,
  'F#': 6,
  Gb: 6,
  G: 7,
  'G#': 8,
  Ab: 8,
  A: 9,
  'A#': 10,
  Bb: 10,
  B: 11,
  Cb: 11,
};

function midiFromNoteName(noteName: string, octaveBase: number): number | null {
  const semi = NOTE_NAME_TO_SEMITONE[noteName];
  if (semi === undefined) return null;
  return octaveBase + semi;
}

function parseChordSymbol(symbol: string, semitoneOffset = 0): { bassMidi: number; midiNotes: number[] } | null {
  const cleaned = symbol.trim().replace(/[|,()]/g, '');
  const match = cleaned.match(/^([A-G][#b]?)(.*?)(?:\/([A-G][#b]?))?$/);
  if (!match) return null;

  const [, rootName, rawQual, slashBass] = match;
  const rootSemi = NOTE_NAME_TO_SEMITONE[rootName];
  if (rootSemi === undefined) return null;

  const qual = (rawQual || '').toLowerCase();
  let intervals: number[] = [0, 4, 7];

  if (qual.startsWith('dim') || qual === '°') {
    intervals = qual.includes('7') ? [0, 3, 6, 9] : [0, 3, 6];
  } else if (qual.startsWith('aug') || qual === '+') {
    intervals = [0, 4, 8];
  } else if (qual.startsWith('sus2')) {
    intervals = [0, 2, 7];
  } else if (qual.startsWith('sus4') || qual === 'sus') {
    intervals = [0, 5, 7];
  } else if (qual.startsWith('m') && !qual.startsWith('maj')) {
    intervals = qual.includes('7') ? [0, 3, 7, 10] : [0, 3, 7];
  } else if (qual.startsWith('maj7') || qual.startsWith('maj9')) {
    intervals = [0, 4, 7, 11];
  } else if (qual.includes('7')) {
    intervals = [0, 4, 7, 10];
  } else if (qual.includes('add9') || qual.includes('9')) {
    intervals = [0, 4, 7, 14];
  } else if (qual.includes('6')) {
    intervals = [0, 4, 7, 9];
  }

  // Place chord cleanly in mid-register (C4–B4 root range) and bass an octave lower (C3–B3)
  const chordBase = 60 + rootSemi + semitoneOffset;
  const midiNotes = intervals.map((i) => chordBase + i);
  const slashMidi = slashBass ? midiFromNoteName(slashBass, 48 + semitoneOffset) : null;
  const bassMidi = slashMidi !== null ? slashMidi : 48 + rootSemi + semitoneOffset;

  return { bassMidi, midiNotes };
}

function buildDefaultProgressionForKey(key: string, semitoneOffset: number): Array<{ bassMidi: number; midiNotes: number[] }> {
  const rootMidi = (KEY_TO_MIDI_ROOT[key] ?? 60) + semitoneOffset;
  const isMinor = key.endsWith('m');
  const chordBase = rootMidi;
  const bassBase = rootMidi - 12;

  if (isMinor) {
    // i - VI - iv - V
    return [
      { bassMidi: bassBase, midiNotes: [chordBase, chordBase + 3, chordBase + 7] },
      { bassMidi: bassBase + 8, midiNotes: [chordBase - 4, chordBase, chordBase + 3] },
      { bassMidi: bassBase + 5, midiNotes: [chordBase - 7, chordBase - 4, chordBase] },
      { bassMidi: bassBase + 7, midiNotes: [chordBase - 5, chordBase - 1, chordBase + 2] },
    ];
  }
  // I - V - vi - IV
  return [
    { bassMidi: bassBase, midiNotes: [chordBase, chordBase + 4, chordBase + 7] },
    { bassMidi: bassBase + 7, midiNotes: [chordBase - 5, chordBase - 1, chordBase + 2] },
    { bassMidi: bassBase + 9, midiNotes: [chordBase - 3, chordBase, chordBase + 4] },
    { bassMidi: bassBase + 5, midiNotes: [chordBase - 7, chordBase - 3, chordBase] },
  ];
}

function buildLineChords(
  line: SongLine,
  startBeat: number,
  lineDurationBeats: number,
  barStarts: number[],
  key: string,
  timeSignature: string,
  semitoneOffset: number,
  fallbackChordIndex: number
): ScheduledChord[] {
  const [numStr] = (timeSignature || '4/4').split('/');
  const beatsPerBar = Math.max(2, Math.min(12, Number(numStr) || 4));
  const duration = Math.max(beatsPerBar, lineDurationBeats);
  const lineEnd = startBeat + duration;

  const tokens = (line.chords || '')
    .trim()
    .split(/\s+/)
    .map((t) => parseChordSymbol(t, semitoneOffset))
    .filter((c): c is { bassMidi: number; midiNotes: number[] } => c !== null);

  // Build exact barline-aligned boundaries so chords change right on `|` stress!
  const absBars = barStarts
    .map((b) => startBeat + b)
    .filter((b) => b >= startBeat && b < lineEnd);

  if (tokens.length > 0) {
    // If chord count matches bar count (the most common gospel/hymn/choir chart), snap 1:1 to every `|` barline!
    if (absBars.length > 0 && tokens.length === absBars.length) {
      return tokens.map((c, idx) => {
        const s = absBars[idx];
        const e = idx + 1 < absBars.length ? absBars[idx + 1] : lineEnd;
        return {
          bassMidi: c.bassMidi,
          midiNotes: c.midiNotes,
          startBeats: s,
          durationBeats: Math.max(0.5, e - s),
        };
      });
    }

    // If there are more chords than bars (e.g. 2 chords per bar), distribute them evenly inside each barline span
    if (absBars.length > 0 && tokens.length > absBars.length) {
      const result: ScheduledChord[] = [];
      let cursorIdx = 0;
      for (let b = 0; b < absBars.length; b++) {
        const barStart = absBars[b];
        const barEnd = b + 1 < absBars.length ? absBars[b + 1] : lineEnd;
        const remainingBars = absBars.length - b;
        const remainingChords = tokens.length - cursorIdx;
        const chordsInThisBar = Math.max(1, Math.ceil(remainingChords / remainingBars));
        const slotDur = (barEnd - barStart) / chordsInThisBar;
        for (let k = 0; k < chordsInThisBar && cursorIdx < tokens.length; k++) {
          const c = tokens[cursorIdx++];
          result.push({
            bassMidi: c.bassMidi,
            midiNotes: c.midiNotes,
            startBeats: barStart + k * slotDur,
            durationBeats: Math.max(0.5, slotDur),
          });
        }
      }
      return result;
    }

    // Fewer chords than bars: anchor evenly to barline starts
    if (absBars.length > 1) {
      return tokens.map((c, idx) => {
        const barIdx = Math.min(absBars.length - 1, Math.floor((idx * absBars.length) / tokens.length));
        const nextBarIdx = Math.floor(((idx + 1) * absBars.length) / tokens.length);
        const s = absBars[barIdx];
        const e = idx + 1 < tokens.length && nextBarIdx < absBars.length ? absBars[nextBarIdx] : lineEnd;
        return {
          bassMidi: c.bassMidi,
          midiNotes: c.midiNotes,
          startBeats: s,
          durationBeats: Math.max(0.5, e - s),
        };
      });
    }

    const slotBeats = duration / tokens.length;
    return tokens.map((c, idx) => ({
      bassMidi: c.bassMidi,
      midiNotes: c.midiNotes,
      startBeats: startBeat + idx * slotBeats,
      durationBeats: slotBeats,
    }));
  }

  // No chords written yet? Provide gentle diatonic chord accompaniment aligned strictly to barlines
  const progression = buildDefaultProgressionForKey(key, semitoneOffset);
  if (absBars.length > 0) {
    return absBars.map((barStart, i) => {
      const barEnd = i + 1 < absBars.length ? absBars[i + 1] : lineEnd;
      const c = progression[(fallbackChordIndex + i) % progression.length];
      return {
        bassMidi: c.bassMidi,
        midiNotes: c.midiNotes,
        startBeats: barStart,
        durationBeats: Math.max(0.5, barEnd - barStart),
      };
    });
  }

  const barsCount = Math.max(1, Math.round(duration / beatsPerBar));
  const slotBeats = duration / barsCount;
  const result: ScheduledChord[] = [];
  for (let i = 0; i < barsCount; i++) {
    const c = progression[(fallbackChordIndex + i) % progression.length];
    result.push({
      bassMidi: c.bassMidi,
      midiNotes: c.midiNotes,
      startBeats: startBeat + i * slotBeats,
      durationBeats: slotBeats,
    });
  }
  return result;
}

function findChordAtBeat(chords: ScheduledChord[], beat: number): ScheduledChord | null {
  for (let i = chords.length - 1; i >= 0; i--) {
    const c = chords[i];
    if (beat >= c.startBeats - 0.001 && beat < c.startBeats + c.durationBeats + 0.001) {
      return c;
    }
  }
  return chords[0] || null;
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// Cached procedural warm Hall Reverb impulse response (one per AudioContext)
const reverbBufferCache = new WeakMap<AudioContext, AudioBuffer>();
function getHallReverbBuffer(ctx: AudioContext): AudioBuffer {
  const existing = reverbBufferCache.get(ctx);
  if (existing) return existing;

  const sampleRate = ctx.sampleRate;
  const durationSec = 1.15;
  const length = Math.floor(sampleRate * durationSec);
  const buffer = ctx.createBuffer(2, length, sampleRate);

  for (let ch = 0; ch < 2; ch++) {
    const channelData = buffer.getChannelData(ch);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const env = Math.pow(1 - t, 2.9) * Math.min(1, i / (sampleRate * 0.018));
      const white = Math.random() * 2 - 1;
      last = last * 0.68 + white * 0.32;
      channelData[i] = last * env * 0.42;
    }
  }
  reverbBufferCache.set(ctx, buffer);
  return buffer;
}

// One persistent mastering & hall reverb bus per AudioContext so ConvolverNodes never pile up
interface SharedMasterBus {
  compressor: DynamicsCompressorNode;
  masterGain: GainNode;
  reverbSend: GainNode;
  reverbGain: GainNode;
}
const masterBusCache = new WeakMap<AudioContext, SharedMasterBus>();
function getSharedMasterBus(ctx: AudioContext): SharedMasterBus {
  const existing = masterBusCache.get(ctx);
  if (existing) return existing;

  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(0.82, ctx.currentTime);
  masterGain.connect(ctx.destination);

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(-9, ctx.currentTime);
  compressor.knee.setValueAtTime(14, ctx.currentTime);
  compressor.ratio.setValueAtTime(8, ctx.currentTime);
  compressor.attack.setValueAtTime(0.004, ctx.currentTime);
  compressor.release.setValueAtTime(0.14, ctx.currentTime);
  compressor.connect(masterGain);

  const reverbSend = ctx.createGain();
  reverbSend.gain.setValueAtTime(1.0, ctx.currentTime);
  const reverbGain = ctx.createGain();
  reverbGain.gain.setValueAtTime(0.18, ctx.currentTime);
  const convolver = ctx.createConvolver();
  convolver.buffer = getHallReverbBuffer(ctx);
  reverbSend.connect(convolver);
  convolver.connect(reverbGain);
  reverbGain.connect(compressor);

  const bus: SharedMasterBus = { compressor, masterGain, reverbSend, reverbGain };
  masterBusCache.set(ctx, bus);
  return bus;
}

// Track active ensemble stop handle so overlapping Play clicks can never crackle together
let activeEnsembleStopFn: (() => void) | null = null;

interface VocalTrackSpec {
  notes: ScheduledNote[];
  gain: number;
  wave: OscillatorType;
  overtone?: number;
  formantFreq: number;
  formantQ: number;
  formantGainDb: number;
}

interface PendingAudioEvent {
  startSec: number; // relative to song start (0 = first beat)
  schedule: (ctx: AudioContext, t0: number, activeNodes: Set<OscillatorNode>) => void;
}

/**
 * Lightweight, warm felt-piano voice feeding a SHARED piano lowpass filter.
 * Uses 2 clean oscillators (triangle fundamental + soft sine 2nd harmonic) and auto-disconnects
 * when finished — ~70% less CPU load than per-note filters, zero crackle on full chords!
 */
function schedulePianoVoice(
  ctx: AudioContext,
  dest: AudioNode,
  activeNodes: Set<OscillatorNode>,
  midi: number,
  t0: number,
  dur: number,
  peakGain: number,
  isBass = false
): void {
  const safeT0 = Math.max(ctx.currentTime + 0.005, t0);
  const safeDur = Math.max(0.05, dur);
  const stopAt = safeT0 + safeDur + 0.02;
  const freq = midiToFreq(midi);

  const env = ctx.createGain();
  const attack = Math.min(0.012, safeDur * 0.16);
  const decayAt = Math.max(safeT0 + attack + 0.012, safeT0 + Math.min(0.24, safeDur * 0.45));
  const safePeak = Math.max(0.004, Math.min(0.11, peakGain));

  env.gain.setValueAtTime(0.0001, safeT0);
  env.gain.linearRampToValueAtTime(safePeak, safeT0 + attack);
  env.gain.exponentialRampToValueAtTime(Math.max(0.0002, safePeak * 0.36), decayAt);
  env.gain.exponentialRampToValueAtTime(0.0001, safeT0 + safeDur + 0.01);
  env.connect(dest);

  const fOsc = ctx.createOscillator();
  fOsc.type = 'triangle';
  fOsc.frequency.setValueAtTime(freq, safeT0);
  fOsc.connect(env);

  const h2 = ctx.createOscillator();
  const h2g = ctx.createGain();
  h2.type = 'sine';
  h2.frequency.setValueAtTime(freq * 2, safeT0);
  h2g.gain.setValueAtTime(isBass ? 0.14 : 0.18, safeT0);
  h2.connect(h2g);
  h2g.connect(env);

  activeNodes.add(fOsc);
  activeNodes.add(h2);

  fOsc.onended = () => {
    activeNodes.delete(fOsc);
    try {
      fOsc.disconnect();
      env.disconnect();
    } catch {
      // ignore
    }
  };
  h2.onended = () => {
    activeNodes.delete(h2);
    try {
      h2.disconnect();
      h2g.disconnect();
    } catch {
      // ignore
    }
  };

  fOsc.start(safeT0);
  h2.start(safeT0);
  fOsc.stop(stopAt);
  h2.stop(stopAt);
}

function scheduleEnsembleOnWebAudio(
  vocalTracks: VocalTrackSpec[],
  chords: ScheduledChord[],
  cues: RhythmicCue[],
  tempoBpm: number,
  layers: EnsembleLayers,
  onDone?: () => void,
  arrangement?: PlaybackArrangement,
  onProgress?: (progress: PlaybackProgress) => void
): PlaybackHandle {
  const ctx = getSharedAudioContext();
  if (!ctx) {
    onDone?.();
    return { stop: () => {}, durationMs: 0 };
  }

  // Stop any previously running playback cleanly so two songs never clip together
  if (activeEnsembleStopFn) {
    try {
      activeEnsembleStopFn();
    } catch {
      // ignore
    }
  }

  const pianoStyle: PlaybackStyle = arrangement?.pianoStyle || 'ballad';
  const reverbWet = Math.max(0, Math.min(0.4, arrangement?.reverbAmount ?? DEFAULT_PLAYBACK_ARRANGEMENT.reverbAmount));
  const stringsWarmth = Math.max(0, Math.min(1, arrangement?.stringsWarmth ?? DEFAULT_PLAYBACK_ARRANGEMENT.stringsWarmth));
  const vocalClarity = Math.max(0.5, Math.min(1.4, arrangement?.vocalClarity ?? DEFAULT_PLAYBACK_ARRANGEMENT.vocalClarity));

  const secondsPerBeat = 60 / Math.max(40, Math.min(220, tempoBpm || 80));
  // 120ms safety cushion so the very first chord never fires late in the past
  const startTime = ctx.currentTime + 0.12;

  const master = getSharedMasterBus(ctx);
  master.reverbGain.gain.cancelScheduledValues(ctx.currentTime);
  master.reverbGain.gain.setTargetAtTime(reverbWet, ctx.currentTime, 0.04);

  // Per-playback sub-bus for instant click-free stop & full graph cleanup
  const songBus = ctx.createGain();
  songBus.gain.setValueAtTime(1.0, startTime);
  songBus.connect(master.compressor);

  const songReverbBus = ctx.createGain();
  songReverbBus.gain.setValueAtTime(1.0, startTime);
  songReverbBus.connect(master.reverbSend);

  const activeNodes = new Set<OscillatorNode>();
  const progressTimers: number[] = [];
  const pendingEvents: PendingAudioEvent[] = [];
  let maxEndBeat = 0;

  // 1. Vocals / SATB voices — smooth click-free envelopes & clean headroom
  if (layers.vocals) {
    vocalTracks.forEach((track) => {
      const sorted = [...track.notes]
        .filter((n) => n.midi !== null)
        .sort((a, b) => a.startBeats - b.startBeats);
      if (sorted.length === 0) return;

      const eq = ctx.createBiquadFilter();
      eq.type = 'peaking';
      eq.frequency.setValueAtTime(track.formantFreq, startTime);
      eq.Q.setValueAtTime(track.formantQ, startTime);
      eq.gain.setValueAtTime(Math.min(3.5, track.formantGainDb * vocalClarity), startTime);
      eq.connect(songBus);

      const trackReverbSend = ctx.createGain();
      trackReverbSend.gain.setValueAtTime(0.2, startTime);
      eq.connect(trackReverbSend);
      trackReverbSend.connect(songReverbBus);

      sorted.forEach((n, idx) => {
        if (n.midi === null) return;
        const midi = n.midi;
        const stretch = n.stretchFactor ?? 1.0;
        const rawDur = Math.max(0.08, n.durationBeats * secondsPerBeat * stretch);
        const nextNote = sorted[idx + 1];
        const isRepeatedPitch =
          nextNote !== undefined &&
          nextNote.midi === midi &&
          Math.abs(nextNote.startBeats - (n.startBeats + n.durationBeats)) < 0.08;

        const gapSec = n.hasBreathAfter
          ? Math.max(0.042, Math.min(0.11, rawDur * 0.24))
          : isRepeatedPitch
          ? Math.max(0.036, Math.min(0.068, rawDur * 0.25))
          : Math.max(0.016, Math.min(0.034, rawDur * 0.1));

        const startSec = n.startBeats * secondsPerBeat;
        const dur = Math.max(0.05, rawDur - gapSec);
        const peakGain = Math.max(
          0.016,
          Math.min(0.17, track.gain * n.velocity * 0.72 * (0.86 + 0.14 * vocalClarity))
        );
        const freq = midiToFreq(midi);

        pendingEvents.push({
          startSec,
          schedule: (audioCtx, t0, nodes) => {
            const safeT0 = Math.max(audioCtx.currentTime + 0.005, t0);
            const attack = Math.min(0.018, dur * 0.2);
            const releaseDur = Math.min(isRepeatedPitch ? 0.026 : 0.042, dur * 0.3);
            const sustainAt = Math.max(safeT0 + attack + 0.008, safeT0 + dur - releaseDur);
            const stopAt = safeT0 + dur + 0.018;

            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.type = track.wave;
            osc.frequency.setValueAtTime(freq, safeT0);

            gain.gain.setValueAtTime(0.0001, safeT0);
            gain.gain.linearRampToValueAtTime(peakGain, safeT0 + attack);
            gain.gain.linearRampToValueAtTime(peakGain * 0.86, sustainAt);
            gain.gain.exponentialRampToValueAtTime(0.0001, safeT0 + dur + 0.008);

            osc.connect(gain);
            gain.connect(eq);
            nodes.add(osc);
            osc.onended = () => {
              nodes.delete(osc);
              try {
                osc.disconnect();
                gain.disconnect();
              } catch {
                // ignore
              }
            };
            osc.start(safeT0);
            osc.stop(stopAt);
          },
        });

        if (n.startBeats + n.durationBeats > maxEndBeat) {
          maxEndBeat = n.startBeats + n.durationBeats;
        }
      });
    });
  }

  // Merge consecutive `hold` cues onto preceding attack duration
  const effectiveCueDurations = new Map<number, number>();
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i];
    if (c.kind === 'attack') {
      let span = c.durationBeats;
      let j = i + 1;
      while (j < cues.length && cues[j].kind === 'hold') {
        span += cues[j].durationBeats;
        j += 1;
      }
      effectiveCueDurations.set(i, span);
    }
  }

  // 2. Shared-Filter Warm Piano — clean balanced chords with zero CPU spike
  if (layers.piano && chords.length > 0) {
    const pianoFilter = ctx.createBiquadFilter();
    pianoFilter.type = 'lowpass';
    pianoFilter.frequency.setValueAtTime(
      pianoStyle === 'highlife' ? 2600 : pianoStyle === 'hymn' ? 1900 : 2150,
      startTime
    );
    pianoFilter.Q.setValueAtTime(0.6, startTime);

    const pianoBus = ctx.createGain();
    pianoBus.gain.setValueAtTime(0.76, startTime);
    pianoFilter.connect(pianoBus);
    pianoBus.connect(songBus);

    const pianoVerb = ctx.createGain();
    pianoVerb.gain.setValueAtTime(0.22, startTime);
    pianoBus.connect(pianoVerb);
    pianoVerb.connect(songReverbBus);

    if (cues.length > 0) {
      cues.forEach((cue, cueIdx) => {
        if (cue.kind !== 'attack') {
          if (cue.startBeats + cue.durationBeats > maxEndBeat) {
            maxEndBeat = cue.startBeats + cue.durationBeats;
          }
          return;
        }

        const chord = findChordAtBeat(chords, cue.startBeats);
        if (!chord) return;

        const holdSpanBeats = effectiveCueDurations.get(cueIdx) ?? cue.durationBeats;
        const rawDur = Math.max(0.065, holdSpanBeats * secondsPerBeat);
        const gapSec = cue.hasBreathAfter
          ? Math.max(0.036, Math.min(0.09, rawDur * 0.22))
          : pianoStyle === 'highlife'
          ? Math.max(0.035, Math.min(0.085, rawDur * 0.28))
          : pianoStyle === 'afro-gospel' || pianoStyle === 'rhythmic'
          ? Math.max(0.028, Math.min(0.068, rawDur * 0.22))
          : Math.max(0.016, Math.min(0.036, rawDur * 0.1));
        const dur = Math.max(0.05, rawDur - gapSec);
        const startSec = cue.startBeats * secondsPerBeat;
        const vel = cue.velocity;

        pendingEvents.push({
          startSec,
          schedule: (audioCtx, t0, nodes) => {
            if (pianoStyle === 'highlife') {
              if (cue.isBarStart) {
                schedulePianoVoice(audioCtx, pianoFilter, nodes, chord.bassMidi, t0, dur * 0.85, 0.085 * vel, true);
                const bounceOffset = Math.min(secondsPerBeat * 0.5, rawDur * 0.55);
                chord.midiNotes.slice(0, 3).forEach((midi) => {
                  schedulePianoVoice(audioCtx, pianoFilter, nodes, midi, t0, Math.max(0.05, dur * 0.48), 0.044 * vel, false);
                  if (rawDur >= secondsPerBeat * 0.85) {
                    schedulePianoVoice(audioCtx, pianoFilter, nodes, midi, t0 + bounceOffset, Math.max(0.05, dur * 0.4), 0.036 * vel, false);
                  }
                });
              } else if (cue.subdivision === 1) {
                if (vel >= 0.88) {
                  schedulePianoVoice(audioCtx, pianoFilter, nodes, chord.bassMidi, t0, dur * 0.72, 0.065 * vel, true);
                }
                const upperNotes = cueIdx % 2 === 0 ? chord.midiNotes.slice(0, 3) : chord.midiNotes.slice(-3);
                upperNotes.forEach((midi) => {
                  schedulePianoVoice(audioCtx, pianoFilter, nodes, midi, t0, Math.max(0.05, dur * 0.58), 0.042 * vel, false);
                });
              } else {
                chord.midiNotes.slice(-2).forEach((midi) => {
                  schedulePianoVoice(audioCtx, pianoFilter, nodes, midi, t0, Math.max(0.045, dur * 0.65), 0.036 * vel, false);
                });
              }
            } else if (pianoStyle === 'afro-gospel') {
              const isStrongPulse = cue.isBarStart || vel >= 0.94;
              if (isStrongPulse) {
                schedulePianoVoice(audioCtx, pianoFilter, nodes, chord.bassMidi, t0, dur * 1.04, 0.088 * vel, true);
                chord.midiNotes.slice(0, 3).forEach((midi, idx) => {
                  const step = idx * 0.009;
                  schedulePianoVoice(audioCtx, pianoFilter, nodes, midi, t0 + step, Math.max(0.055, dur - step), 0.044 * vel, false);
                });
              } else if (vel >= 0.84) {
                chord.midiNotes.slice(1, 4).forEach((midi) => {
                  schedulePianoVoice(audioCtx, pianoFilter, nodes, midi, t0, Math.max(0.05, dur * 0.78), 0.036 * vel, false);
                });
              } else {
                chord.midiNotes.slice(0, 2).forEach((midi) => {
                  schedulePianoVoice(audioCtx, pianoFilter, nodes, midi, t0, Math.max(0.05, dur * 0.72), 0.03 * vel, false);
                });
              }
            } else if (pianoStyle === 'arpeggio') {
              const pattern = [
                chord.bassMidi,
                chord.midiNotes[2] ?? chord.midiNotes[0],
                chord.midiNotes[1] ?? chord.midiNotes[0],
                chord.midiNotes[0] + 12,
              ];
              const pickStart = cueIdx % pattern.length;
              const notesToPlay = cue.isBarStart ? 2 : 1;
              for (let k = 0; k < notesToPlay; k++) {
                const midi = pattern[(pickStart + k) % pattern.length];
                const subOffset = k * Math.min(0.09, dur * 0.45);
                schedulePianoVoice(
                  audioCtx,
                  pianoFilter,
                  nodes,
                  midi,
                  t0 + subOffset,
                  Math.max(0.06, dur - subOffset),
                  (k === 0 && cue.isBarStart ? 0.068 : 0.048) * vel,
                  k === 0 && midi < 56
                );
              }
            } else if (cue.isBarStart) {
              schedulePianoVoice(audioCtx, pianoFilter, nodes, chord.bassMidi, t0, dur, 0.082 * vel, true);
              const rollStep = pianoStyle === 'ballad' ? 0.011 : pianoStyle === 'hymn' ? 0.0 : 0.005;
              chord.midiNotes.slice(0, 3).forEach((midi, idx) => {
                const noteStart = t0 + idx * rollStep;
                const noteDur = Math.max(0.05, dur - idx * rollStep);
                schedulePianoVoice(
                  audioCtx,
                  pianoFilter,
                  nodes,
                  midi,
                  noteStart,
                  noteDur,
                  (pianoStyle === 'hymn' ? 0.046 : 0.042) * vel,
                  false
                );
              });
            } else if (cue.subdivision === 1) {
              if (pianoStyle === 'hymn' || pianoStyle === 'rhythmic' || vel >= 0.9) {
                schedulePianoVoice(audioCtx, pianoFilter, nodes, chord.bassMidi, t0, dur, 0.062 * vel, true);
              }
              chord.midiNotes.slice(0, 3).forEach((midi) => {
                schedulePianoVoice(
                  audioCtx,
                  pianoFilter,
                  nodes,
                  midi,
                  t0,
                  dur,
                  (pianoStyle === 'rhythmic' ? 0.04 : 0.034) * vel,
                  false
                );
              });
            } else if (cue.subdivision === 2) {
              chord.midiNotes.slice(0, 2).forEach((midi) => {
                schedulePianoVoice(audioCtx, pianoFilter, nodes, midi, t0, dur, 0.03 * vel, false);
              });
            } else {
              chord.midiNotes.slice(-2).forEach((midi) => {
                schedulePianoVoice(audioCtx, pianoFilter, nodes, midi, t0, dur, 0.026 * vel, false);
              });
            }
          },
        });

        if (cue.startBeats + holdSpanBeats > maxEndBeat) {
          maxEndBeat = cue.startBeats + holdSpanBeats;
        }
      });
    } else {
      chords.forEach((chord) => {
        const startSec = chord.startBeats * secondsPerBeat;
        const dur = Math.max(0.22, chord.durationBeats * secondsPerBeat * 0.92);
        pendingEvents.push({
          startSec,
          schedule: (audioCtx, t0, nodes) => {
            schedulePianoVoice(audioCtx, pianoFilter, nodes, chord.bassMidi, t0, dur, 0.078, true);
            chord.midiNotes.slice(0, 3).forEach((midi, idx) => {
              const step = idx * (pianoStyle === 'ballad' ? 0.012 : 0);
              schedulePianoVoice(audioCtx, pianoFilter, nodes, midi, t0 + step, Math.max(0.18, dur - step), 0.04, false);
            });
          },
        });
        if (chord.startBeats + chord.durationBeats > maxEndBeat) {
          maxEndBeat = chord.startBeats + chord.durationBeats;
        }
      });
    }
  }

  // 3. Lush Warm Strings Pad — clean low-CPU pad with gentle headroom
  if (layers.strings && chords.length > 0) {
    const stringsFilter = ctx.createBiquadFilter();
    stringsFilter.type = 'lowpass';
    stringsFilter.frequency.setValueAtTime(520 + stringsWarmth * 880, startTime);
    stringsFilter.Q.setValueAtTime(0.6, startTime);
    stringsFilter.connect(songBus);

    const stringsVerb = ctx.createGain();
    stringsVerb.gain.setValueAtTime(0.36, startTime);
    stringsFilter.connect(stringsVerb);
    stringsVerb.connect(songReverbBus);

    const splitByRests = (chord: ScheduledChord): Array<{ start: number; dur: number; dynScale: number }> => {
      const relevant = cues.filter(
        (q) => q.startBeats < chord.startBeats + chord.durationBeats && q.startBeats + q.durationBeats > chord.startBeats
      );
      if (relevant.length === 0) {
        return [{ start: chord.startBeats, dur: chord.durationBeats, dynScale: 1.0 }];
      }
      const segments: Array<{ start: number; dur: number; dynScale: number }> = [];
      let curStart: number | null = null;
      let curEnd = 0;
      let dynSum = 0;
      let dynCount = 0;

      for (const q of relevant) {
        const s = Math.max(chord.startBeats, q.startBeats);
        const e = Math.min(chord.startBeats + chord.durationBeats, q.startBeats + q.durationBeats);
        if (q.kind === 'rest') {
          if (curStart !== null && curEnd > curStart) {
            segments.push({ start: curStart, dur: curEnd - curStart, dynScale: dynSum / Math.max(1, dynCount) });
            curStart = null;
            dynSum = 0;
            dynCount = 0;
          }
        } else {
          if (curStart === null) curStart = s;
          curEnd = q.hasBreathAfter ? s + (e - s) * 0.85 : e;
          dynSum += q.velocity;
          dynCount += 1;
          if (q.hasBreathAfter && curEnd > curStart) {
            segments.push({ start: curStart, dur: curEnd - curStart, dynScale: dynSum / Math.max(1, dynCount) });
            curStart = null;
            dynSum = 0;
            dynCount = 0;
          }
        }
      }
      if (curStart !== null && curEnd > curStart) {
        segments.push({ start: curStart, dur: curEnd - curStart, dynScale: dynSum / Math.max(1, dynCount) });
      }
      return segments;
    };

    chords.forEach((chord) => {
      const segments = splitByRests(chord);
      const stringMidis = [chord.bassMidi, ...chord.midiNotes.slice(0, 3)];

      segments.forEach((seg) => {
        const startSec = seg.start * secondsPerBeat;
        const dur = Math.max(0.2, seg.dur * secondsPerBeat * 0.98);
        const scale = Math.max(0.45, Math.min(1.25, seg.dynScale));
        const warmthGain = 0.72 + stringsWarmth * 0.34;

        pendingEvents.push({
          startSec,
          schedule: (audioCtx, t0, nodes) => {
            const safeT0 = Math.max(audioCtx.currentTime + 0.005, t0);
            const attack = Math.min(0.24, dur * 0.3);
            const release = Math.min(0.28, dur * 0.3);
            const sustainEnd = Math.max(safeT0 + attack + 0.015, safeT0 + dur - release);

            stringMidis.forEach((midi, idx) => {
              const baseFreq = midiToFreq(midi);
              const voiceGain = (idx === 0 ? 0.026 : 0.018) * scale * warmthGain;
              const detunes = idx === 0 || dur < 0.45 ? [0] : [-3.5, 3.5];

              detunes.forEach((cents) => {
                const osc = audioCtx.createOscillator();
                const g = audioCtx.createGain();
                osc.type = idx === 0 ? 'triangle' : 'sawtooth';
                osc.frequency.setValueAtTime(baseFreq, safeT0);
                if (cents !== 0) osc.detune.setValueAtTime(cents, safeT0);

                g.gain.setValueAtTime(0.0001, safeT0);
                g.gain.linearRampToValueAtTime(voiceGain, safeT0 + attack);
                g.gain.linearRampToValueAtTime(voiceGain * 0.88, sustainEnd);
                g.gain.exponentialRampToValueAtTime(0.0001, safeT0 + dur + 0.03);

                osc.connect(g);
                g.connect(stringsFilter);
                nodes.add(osc);
                osc.onended = () => {
                  nodes.delete(osc);
                  try {
                    osc.disconnect();
                    g.disconnect();
                  } catch {
                    // ignore
                  }
                };
                osc.start(safeT0);
                osc.stop(safeT0 + dur + 0.05);
              });
            });
          },
        });

        if (seg.start + seg.dur > maxEndBeat) {
          maxEndBeat = seg.start + seg.dur;
        }
      });
    });
  }

  // Sort all events chronologically for crisp windowed lookahead scheduling
  pendingEvents.sort((a, b) => a.startSec - b.startSec);

  let nextEventIdx = 0;
  let stopped = false;
  const LOOKAHEAD_SEC = 4.5;

  const pumpEvents = () => {
    if (stopped) return;
    const horizonSec = ctx.currentTime - startTime + LOOKAHEAD_SEC;
    while (nextEventIdx < pendingEvents.length && pendingEvents[nextEventIdx].startSec <= horizonSec) {
      const ev = pendingEvents[nextEventIdx++];
      ev.schedule(ctx, startTime + ev.startSec, activeNodes);
    }
  };

  // Schedule the first 4.5 seconds immediately, then trickle the rest smoothly every 250ms
  pumpEvents();
  const schedulerId = window.setInterval(pumpEvents, 250);

  // Schedule live playhead note display callbacks
  if (onProgress && cues.length > 0) {
    const totalBars = cues.reduce((max, c) => Math.max(max, c.barNumber || 1), 1);
    cues.forEach((cue) => {
      if (cue.kind === 'hold') return;
      const delayMs = Math.max(0, Math.round((cue.startBeats * secondsPerBeat + 0.12) * 1000));
      const tid = window.setTimeout(() => {
        if (stopped) return;
        onProgress({
          label: cue.sectionLabel || 'Playing',
          noteText: cue.tokenLabel || '',
          barNumber: cue.barNumber || 1,
          totalBars,
        });
      }, delayMs);
      progressTimers.push(tid);
    });
  }

  const cleanupGraph = () => {
    try {
      songBus.disconnect();
      songReverbBus.disconnect();
    } catch {
      // ignore
    }
  };

  if (maxEndBeat === 0) {
    window.clearInterval(schedulerId);
    cleanupGraph();
    onDone?.();
    return { stop: () => {}, durationMs: 0 };
  }

  const durationMs = Math.max(350, Math.ceil(maxEndBeat * secondsPerBeat * 1000) + 320);

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (activeEnsembleStopFn === stop) {
      activeEnsembleStopFn = null;
    }
    window.clearInterval(schedulerId);
    window.clearTimeout(timerId);
    progressTimers.forEach((tid) => window.clearTimeout(tid));
    try {
      const now = ctx.currentTime;
      songBus.gain.cancelScheduledValues(now);
      songBus.gain.setValueAtTime(Math.max(0.0001, songBus.gain.value), now);
      songBus.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);
      songReverbBus.gain.cancelScheduledValues(now);
      songReverbBus.gain.setValueAtTime(Math.max(0.0001, songReverbBus.gain.value), now);
      songReverbBus.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);
    } catch {
      // ignore
    }
    window.setTimeout(() => {
      activeNodes.forEach((osc) => {
        try {
          osc.stop();
        } catch {
          // ignore
        }
      });
      activeNodes.clear();
      cleanupGraph();
    }, 55);
  };

  activeEnsembleStopFn = stop;

  const timerId = window.setTimeout(() => {
    if (!stopped) {
      stop();
      onDone?.();
    }
  }, durationMs);

  return { durationMs, stop };
}

function collectLinePlayback(
  line: SongLine,
  midiRoot: number,
  offset: number,
  timeSignature: string,
  dynamicState: DynamicState,
  sNotes: ScheduledNote[],
  aNotes: ScheduledNote[],
  tNotes: ScheduledNote[],
  bNotes: ScheduledNote[],
  allCues: RhythmicCue[],
  barNumberBase = 0,
  sectionLabel = ''
): { durationBeats: number; barStarts: number[]; endDynamic: DynamicState } {
  const lineStartDyn = readLeadingDynamicFromNote(line.note, dynamicState);
  const hasParts = Boolean(
    line.parts?.S?.trim() ||
      line.parts?.A?.trim() ||
      line.parts?.T?.trim() ||
      line.parts?.B?.trim()
  );

  let lineMax = 0;
  let primaryCues: RhythmicCue[] = [];
  let primaryBars: number[] = [];
  let nextDyn = lineStartDyn;

  const shiftInto = (
    raw: string,
    root: number,
    dest: ScheduledNote[],
    isPrimary: boolean
  ) => {
    const parsed = parseSolfaSequence(raw, root, timeSignature, lineStartDyn);
    parsed.notes.forEach((n) => {
      dest.push({ ...n, startBeats: n.startBeats + offset });
    });
    if (parsed.totalBeats > lineMax) {
      lineMax = parsed.totalBeats;
    }
    if (isPrimary) {
      primaryCues = parsed.cues.map((c) => ({
        ...c,
        startBeats: c.startBeats + offset,
        barNumber: barNumberBase + (c.barNumber || 1),
        sectionLabel,
      }));
      primaryBars = parsed.barStarts;
      nextDyn = parsed.endDynamic;
    }
  };

  if (hasParts) {
    if (line.parts?.S?.trim()) shiftInto(line.parts.S, midiRoot, sNotes, true);
    if (line.parts?.A?.trim()) shiftInto(line.parts.A, midiRoot, aNotes, primaryCues.length === 0);
    if (line.parts?.T?.trim()) shiftInto(line.parts.T, midiRoot - 12, tNotes, primaryCues.length === 0);
    if (line.parts?.B?.trim()) shiftInto(line.parts.B, midiRoot - 12, bNotes, primaryCues.length === 0);
  } else if (line.solfa?.trim()) {
    shiftInto(line.solfa, midiRoot, sNotes, true);
  }

  allCues.push(...primaryCues);
  return { durationBeats: lineMax, barStarts: primaryBars, endDynamic: nextDyn };
}

function buildVocalTracks(
  sNotes: ScheduledNote[],
  aNotes: ScheduledNote[],
  tNotes: ScheduledNote[],
  bNotes: ScheduledNote[]
): VocalTrackSpec[] {
  const hasHarmony = aNotes.length > 0 || tNotes.length > 0 || bNotes.length > 0;
  const tracks: VocalTrackSpec[] = [];
  if (sNotes.length) {
    tracks.push({
      notes: sNotes,
      gain: hasHarmony ? 0.135 : 0.175,
      wave: 'triangle',
      overtone: 0.11,
      formantFreq: 1800,
      formantQ: 1.4,
      formantGainDb: 3.5,
    });
  }
  if (aNotes.length) {
    tracks.push({
      notes: aNotes,
      gain: 0.095,
      wave: 'sine',
      formantFreq: 1150,
      formantQ: 1.2,
      formantGainDb: 2.0,
    });
  }
  if (tNotes.length) {
    tracks.push({
      notes: tNotes,
      gain: 0.095,
      wave: 'sine',
      formantFreq: 900,
      formantQ: 1.2,
      formantGainDb: 2.0,
    });
  }
  if (bNotes.length) {
    tracks.push({
      notes: bNotes,
      gain: 0.125,
      wave: 'triangle',
      formantFreq: 320,
      formantQ: 1.0,
      formantGainDb: 2.5,
    });
  }
  return tracks;
}

// Instant offline ensemble playback for a single line (Vocals/SATB + Piano + Strings)
export function playSolfaLine(
  line: SongLine,
  key: string,
  tempoBpm: number,
  semitoneOffset = 0,
  onDone?: () => void,
  layers: EnsembleLayers = DEFAULT_ENSEMBLE_LAYERS,
  timeSignature = '4/4',
  arrangement?: PlaybackArrangement,
  onProgress?: (progress: PlaybackProgress) => void
): PlaybackHandle {
  const midiRoot = (KEY_TO_MIDI_ROOT[key] ?? 60) + semitoneOffset;
  const sNotes: ScheduledNote[] = [];
  const aNotes: ScheduledNote[] = [];
  const tNotes: ScheduledNote[] = [];
  const bNotes: ScheduledNote[] = [];
  const allCues: RhythmicCue[] = [];

  const collected = collectLinePlayback(
    line,
    midiRoot,
    0,
    timeSignature,
    { gain: 0.96, trend: 'steady', inRit: false },
    sNotes,
    aNotes,
    tNotes,
    bNotes,
    allCues,
    0,
    'Line'
  );
  const chords = buildLineChords(
    line,
    0,
    collected.durationBeats,
    collected.barStarts,
    key,
    timeSignature,
    semitoneOffset,
    0
  );

  return scheduleEnsembleOnWebAudio(
    buildVocalTracks(sNotes, aNotes, tNotes, bNotes),
    chords,
    allCues,
    tempoBpm,
    layers,
    onDone,
    arrangement,
    onProgress
  );
}

// Instant offline ensemble playback for a single section (e.g. Verse 1 or Chorus)
export function playSolfaSection(
  section: SongSection,
  key: string,
  tempoBpm: number,
  semitoneOffset = 0,
  onDone?: () => void,
  layers: EnsembleLayers = DEFAULT_ENSEMBLE_LAYERS,
  timeSignature = '4/4',
  arrangement?: PlaybackArrangement,
  onProgress?: (progress: PlaybackProgress) => void
): PlaybackHandle {
  const midiRoot = (KEY_TO_MIDI_ROOT[key] ?? 60) + semitoneOffset;
  const sNotes: ScheduledNote[] = [];
  const aNotes: ScheduledNote[] = [];
  const tNotes: ScheduledNote[] = [];
  const bNotes: ScheduledNote[] = [];
  const chords: ScheduledChord[] = [];
  const allCues: RhythmicCue[] = [];

  let offset = 0;
  let chordIdx = 0;
  let barNumberBase = 0;
  let dynState: DynamicState = { gain: 0.96, trend: 'steady', inRit: false };

  for (const line of section.lines) {
    const collected = collectLinePlayback(
      line,
      midiRoot,
      offset,
      timeSignature,
      dynState,
      sNotes,
      aNotes,
      tNotes,
      bNotes,
      allCues,
      barNumberBase,
      section.label
    );
    dynState = collected.endDynamic;
    barNumberBase += Math.max(collected.barStarts.length, collected.durationBeats > 0 ? 1 : 0);
    const effectiveDur = collected.durationBeats > 0 ? collected.durationBeats : 4;
    if (collected.durationBeats > 0 || line.chords?.trim()) {
      chords.push(
        ...buildLineChords(
          line,
          offset,
          effectiveDur,
          collected.barStarts,
          key,
          timeSignature,
          semitoneOffset,
          chordIdx
        )
      );
      offset += effectiveDur;
      chordIdx += 1;
    }
  }

  return scheduleEnsembleOnWebAudio(
    buildVocalTracks(sNotes, aNotes, tNotes, bNotes),
    chords,
    allCues,
    tempoBpm,
    layers,
    onDone,
    arrangement,
    onProgress
  );
}

// Instant offline ensemble playback for an entire song (Lead/SATB + Piano/Keys + Strings all at once!)
export function playSongOffline(
  song: Song,
  semitoneOffset = 0,
  onDone?: () => void,
  layers: EnsembleLayers = DEFAULT_ENSEMBLE_LAYERS,
  arrangement?: PlaybackArrangement,
  onProgress?: (progress: PlaybackProgress) => void
): PlaybackHandle {
  const midiRoot = (KEY_TO_MIDI_ROOT[song.key] ?? 60) + semitoneOffset;
  const sNotes: ScheduledNote[] = [];
  const aNotes: ScheduledNote[] = [];
  const tNotes: ScheduledNote[] = [];
  const bNotes: ScheduledNote[] = [];
  const chords: ScheduledChord[] = [];
  const allCues: RhythmicCue[] = [];

  let offset = 0;
  let chordIdx = 0;
  let barNumberBase = 0;
  let dynState: DynamicState = { gain: 0.96, trend: 'steady', inRit: false };

  for (const section of song.sections) {
    for (const line of section.lines) {
      const collected = collectLinePlayback(
        line,
        midiRoot,
        offset,
        song.timeSignature,
        dynState,
        sNotes,
        aNotes,
        tNotes,
        bNotes,
        allCues,
        barNumberBase,
        section.label
      );
      dynState = collected.endDynamic;
      barNumberBase += Math.max(collected.barStarts.length, collected.durationBeats > 0 ? 1 : 0);
      const effectiveDur = collected.durationBeats > 0 ? collected.durationBeats : 4;
      if (collected.durationBeats > 0 || line.chords?.trim()) {
        chords.push(
          ...buildLineChords(
            line,
            offset,
            effectiveDur,
            collected.barStarts,
            song.key,
            song.timeSignature,
            semitoneOffset,
            chordIdx
          )
        );
        offset += effectiveDur;
        chordIdx += 1;
      }
    }
  }

  return scheduleEnsembleOnWebAudio(
    buildVocalTracks(sNotes, aNotes, tNotes, bNotes),
    chords,
    allCues,
    song.tempo,
    layers,
    onDone,
    arrangement ?? song.arrangement,
    onProgress
  );
}


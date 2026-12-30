import type { ScriptPurpose, Song, SongLine } from '../types/song';
import { splitQuarterBeatTokens } from './solfaToAbc';

export interface PurposeMeta {
  id: ScriptPurpose;
  title: string;
  shortLabel: string;
  description: string;
  defaultInstruments: string[];
  defaultTime: string;
  defaultTempo: number;
  defaultStyle: string;
  usesMultiParts: boolean;
  partLabels: Array<'S' | 'A' | 'T' | 'B'>;
}

export const SCRIPT_PURPOSES: PurposeMeta[] = [
  {
    id: 'choir-satb',
    title: 'Choir (SATB)',
    shortLabel: 'Choir SATB',
    description: 'Four-part harmony rows for Soprano, Alto, Tenor, and Bass with range checking.',
    defaultInstruments: ['Soprano', 'Alto', 'Tenor', 'Bass', 'Piano / Keys', 'Strings'],
    defaultTime: '4/4',
    defaultTempo: 78,
    defaultStyle: 'Choir (SATB)',
    usesMultiParts: true,
    partLabels: ['S', 'A', 'T', 'B'],
  },
  {
    id: 'solo',
    title: 'Solo Voice / Lead Sheet',
    shortLabel: 'Solo / Lead Sheet',
    description: 'Single melody line in Tonic Sol-fa with chords, punctuated lyrics, and staff.',
    defaultInstruments: ['Lead Vocal', 'Piano / Keys', 'Strings'],
    defaultTime: '4/4',
    defaultTempo: 82,
    defaultStyle: 'Ballad',
    usesMultiParts: false,
    partLabels: [],
  },
  {
    id: 'duet-trio',
    title: 'Duet / Trio (SAB)',
    shortLabel: 'Duet / Trio',
    description: 'Separate harmony rows for two or three singers plus accompaniment cues.',
    defaultInstruments: ['Soprano', 'Alto', 'Bass', 'Acoustic Guitar'],
    defaultTime: '4/4',
    defaultTempo: 84,
    defaultStyle: 'Gospel',
    usesMultiParts: true,
    partLabels: ['S', 'A', 'B'],
  },
  {
    id: 'worship-band',
    title: 'Praise & Worship / Band',
    shortLabel: 'Worship / Band',
    description: 'Lead vocal Sol-fa, chord chart progressions, dynamics, and band cues.',
    defaultInstruments: ['Lead Vocal', 'Piano / Keys', 'Strings', 'Acoustic Guitar', 'Bass Guitar', 'Drums'],
    defaultTime: '4/4',
    defaultTempo: 72,
    defaultStyle: 'Worship',
    usesMultiParts: false,
    partLabels: [],
  },
  {
    id: 'hymn',
    title: 'Hymn / Congregational',
    shortLabel: 'Hymn',
    description: 'Classic verse numbering, hymn meter (e.g. 8.7.8.7 D), and SATB or melody Sol-fa.',
    defaultInstruments: ['Organ', 'Piano / Keys', 'Strings', 'Soprano', 'Alto', 'Tenor', 'Bass'],
    defaultTime: '4/4',
    defaultTempo: 76,
    defaultStyle: 'Hymn',
    usesMultiParts: true,
    partLabels: ['S', 'A', 'T', 'B'],
  },
  {
    id: 'instrumental',
    title: 'Instrumental Score',
    shortLabel: 'Instrumental',
    description: 'Write motifs, cues, and chord charts for keys, strings, winds, or rhythm section.',
    defaultInstruments: ['Piano / Keys', 'Strings', 'Violin', 'Acoustic Guitar', 'Bass Guitar'],
    defaultTime: '4/4',
    defaultTempo: 100,
    defaultStyle: 'Classical',
    usesMultiParts: false,
    partLabels: [],
  },
];

export const ALL_INSTRUMENTS: string[] = [
  'Soprano',
  'Alto',
  'Tenor',
  'Bass',
  'Lead Vocal',
  'Piano / Keys',
  'Organ',
  'Strings',
  'Acoustic Guitar',
  'Electric Guitar',
  'Bass Guitar',
  'Violin',
  'Cello',
  'Flute',
  'Trumpet',
  'Alto Sax',
  'Tenor Sax',
  'Drums',
  'Percussion',
];

export function getPurposeMeta(purpose: ScriptPurpose | undefined): PurposeMeta {
  return SCRIPT_PURPOSES.find((p) => p.id === purpose) || SCRIPT_PURPOSES[1];
}

export function getTempoMarking(bpm: number): string {
  if (bpm < 60) return 'Largo (very slow)';
  if (bpm < 76) return 'Adagio (slow & expressive)';
  if (bpm < 92) return 'Andante (walking pace)';
  if (bpm < 112) return 'Moderato (moderate)';
  if (bpm < 132) return 'Allegro (bright & lively)';
  if (bpm < 160) return 'Vivace (fast & spirited)';
  return 'Presto (very fast)';
}

export function getKeyChords(key: string): string[] {
  const clean = (key || 'C').trim();
  const map: Record<string, string[]> = {
    C: ['C', 'Dm', 'Em', 'F', 'G', 'G7', 'Am', 'C/E'],
    Db: ['Db', 'Ebm', 'Fm', 'Gb', 'Ab', 'Ab7', 'Bbm', 'Db/F'],
    D: ['D', 'Em', 'F#m', 'G', 'A', 'A7', 'Bm', 'D/F#'],
    Eb: ['Eb', 'Fm', 'Gm', 'Ab', 'Bb', 'Bb7', 'Cm', 'Eb/G'],
    E: ['E', 'F#m', 'G#m', 'A', 'B', 'B7', 'C#m', 'E/G#'],
    F: ['F', 'Gm', 'Am', 'Bb', 'C', 'C7', 'Dm', 'F/A'],
    Gb: ['Gb', 'Abm', 'Bbm', 'Cb', 'Db', 'Db7', 'Ebm', 'Gb/Bb'],
    G: ['G', 'Am', 'Bm', 'C', 'D', 'D7', 'Em', 'G/B'],
    Ab: ['Ab', 'Bbm', 'Cm', 'Db', 'Eb', 'Eb7', 'Fm', 'Ab/C'],
    A: ['A', 'Bm', 'C#m', 'D', 'E', 'E7', 'F#m', 'A/C#'],
    Bb: ['Bb', 'Cm', 'Dm', 'Eb', 'F', 'F7', 'Gm', 'Bb/D'],
    B: ['B', 'C#m', 'D#m', 'E', 'F#', 'F#7', 'G#m', 'B/D#'],
    Am: ['Am', 'Dm', 'E', 'E7', 'F', 'G', 'C', 'Bdim'],
    Bbm: ['Bbm', 'Ebm', 'F', 'F7', 'Gb', 'Ab', 'Db', 'Cdim'],
    Bm: ['Bm', 'Em', 'F#', 'F#7', 'G', 'A', 'D', 'C#dim'],
    Cm: ['Cm', 'Fm', 'G', 'G7', 'Ab', 'Bb', 'Eb', 'Ddim'],
    'C#m': ['C#m', 'F#m', 'G#', 'G#7', 'A', 'B', 'E', 'D#dim'],
    Dm: ['Dm', 'Gm', 'A', 'A7', 'Bb', 'C', 'F', 'Edim'],
    Ebm: ['Ebm', 'Abm', 'Bb', 'Bb7', 'Cb', 'Db', 'Gb', 'Fdim'],
    Em: ['Em', 'Am', 'B', 'B7', 'C', 'D', 'G', 'F#dim'],
    Fm: ['Fm', 'Bbm', 'C', 'C7', 'Db', 'Eb', 'Ab', 'Gdim'],
    'F#m': ['F#m', 'Bm', 'C#', 'C#7', 'D', 'E', 'A', 'G#dim'],
    Gm: ['Gm', 'Cm', 'D', 'D7', 'Eb', 'F', 'Bb', 'Adim'],
    'G#m': ['G#m', 'C#m', 'D#', 'D#7', 'E', 'F#', 'B', 'A#dim'],
  };
  return map[clean] || map.C;
}

const VALID_SOLFA_TOKEN =
  /^(d|de|ra|r|re|ma|m|f|fe|ba|s|se|la|l|le|ta|t|do|doh|ray|mi|fa|fah|so|soh|sol|lah|ti|si|d'|r'|m'|f'|s'|l'|t'|d''|r''|d,|r,|m,|f,|s,|l,|t,|s,,|l,,|t,,|d,,|r,,|m,,|f,,|-|~|0|p|mp|mf|ff|pp|forte|cresc\.|dim\.|decresc\.|rit\.|rall\.|fine|d\.c\.|\.?|,?)$/i;

function getExpectedBeatsPerBar(timeSignature: string): number {
  const [numStr, denStr] = (timeSignature || '4/4').split('/');
  const num = Number(numStr) || 4;
  const den = Number(denStr) || 4;
  if (den === 8 && num % 3 === 0) {
    return num; // In Sol-fa, 6/8 commonly uses 6 pulse slots or 2 compound beats
  }
  return num;
}

export type RuleSeverity = 'error' | 'warning' | 'info';

export interface RuleIssue {
  id: string;
  severity: RuleSeverity;
  category: 'Barlines' | 'Sol-fa' | 'Punctuation' | 'SATB' | 'Range';
  sectionLabel: string;
  lineNumber: number;
  message: string;
}

function semitoneFromToken(token: string, spelledContext = false): number | null {
  const baseMap: Record<string, number> = {
    d: 0,
    de: 1,
    ra: 1,
    r: 2,
    re: spelledContext ? 2 : 3,
    ma: 3,
    m: 4,
    f: 5,
    fe: 6,
    ba: 6,
    s: 7,
    se: 8,
    la: spelledContext ? 9 : 8,
    l: 9,
    le: 10,
    ta: 10,
    t: 11,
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
  const cleaned = token.replace(/[.,~|:]/g, '').trim().toLowerCase();
  if (!cleaned || cleaned === '-' || cleaned === '0') return null;

  const octaveUp = (cleaned.match(/'/g) || []).length;
  const octaveDown = (cleaned.match(/,/g) || []).length;
  const core = cleaned.replace(/[',]/g, '');
  if (!(core in baseMap)) return null;
  return baseMap[core] + (octaveUp - octaveDown) * 12;
}

const PART_RANGES: Record<'S' | 'A' | 'T' | 'B', { min: number; max: number; label: string }> = {
  S: { min: 0, max: 21, label: 'Soprano (d to l′)' },
  A: { min: -5, max: 14, label: 'Alto (s, to r′)' },
  T: { min: -12, max: 9, label: 'Tenor (d, to l)' },
  B: { min: -19, max: 2, label: 'Bass (f,, to r)' },
};

function isValidBeatCountForMeter(beats: number, timeSignature: string): boolean {
  const sig = (timeSignature || '4/4').trim();
  const [numStr, denStr] = sig.split('/');
  const num = Number(numStr) || 4;
  const den = Number(denStr) || 4;

  if (beats === num) return true;
  if (den === 8 && num === 6) return beats === 2 || beats === 3 || beats === 6; // 2×3 or 3×2 hemiola
  if (den === 8 && num === 9) return beats === 3 || beats === 9; // 3×3 compound
  if (den === 8 && num === 12) return beats === 4 || beats === 6 || beats === 12; // 4×3 or 6×2 Nigerian worship/highlife swing
  if (den === 8 && num === 7) return beats === 3 || beats === 7; // 2+2+3 afro-fusion
  if (num === 2 && den === 2) return beats === 2 || beats === 4; // cut time / fast highlife
  if (num === 5 && den === 4) return beats === 2 || beats === 3 || beats === 5; // 3+2 or 2+3
  return false;
}

function getMeterExpectedHint(timeSignature: string): string {
  const sig = (timeSignature || '4/4').trim();
  if (sig === '6/8') return '6 pulses (or 2 / 3 compound beats) for 6/8';
  if (sig === '9/8') return '9 pulses (or 3 compound beats) for 9/8';
  if (sig === '12/8') return '12 pulses (or 4 / 6 compound beats) for 12/8';
  if (sig === '7/8') return '7 pulses (or 3 groups of 2+2+3) for 7/8';
  if (sig === '2/2') return '2 half-note beats (or 4 pulses) for 2/2';
  if (sig === '5/4') return '5 beats (or 3+2 grouping) for 5/4';
  const [numStr] = sig.split('/');
  return `${Number(numStr) || 4} beat slots for ${sig}`;
}

function inspectSolfaString(
  raw: string,
  timeSignature: string,
  sectionLabel: string,
  lineNumber: number,
  partTag: string | null,
  issues: RuleIssue[]
): void {
  const trimmed = raw.trim();
  if (!trimmed) return;

  const label = partTag ? `${sectionLabel} (${partTag})` : sectionLabel;

  // Barline balance check
  if (!trimmed.includes('|')) {
    issues.push({
      id: `${label}-${lineNumber}-nobar`,
      severity: 'warning',
      category: 'Barlines',
      sectionLabel: label,
      lineNumber,
      message: 'No barline (|) found. Use | to separate measures and || at the end of a phrase.',
    });
  } else {
    const measures = trimmed
      .split(/\|+/)
      .map((m) => m.trim())
      .filter((m) => m.length > 0);

    measures.forEach((measure, mIdx) => {
      const colonCount = (measure.match(/:/g) || []).length;
      const beats = colonCount + 1;
      if (!isValidBeatCountForMeter(beats, timeSignature) && measures.length > 1) {
        issues.push({
          id: `${label}-${lineNumber}-bar-${mIdx}`,
          severity: 'info',
          category: 'Barlines',
          sectionLabel: label,
          lineNumber,
          message: `Bar ${mIdx + 1} has ${beats} beat slot${beats === 1 ? '' : 's'} (expected ${getMeterExpectedHint(timeSignature)}).`,
        });
      }
    });
  }

  // Token syntax & vocal range check
  const rawTokens = trimmed
    .replace(/\|+/g, ' ')
    .replace(/:/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  const unknown: string[] = [];
  let rangeFlagged = false;
  const spelledContext = /\b(do|doh|ray|mi|fa|fah|so|soh|sol|lah|ti|si)\b/i.test(trimmed);

  for (const tok of rawTokens) {
    // Allow sub-beat dots like d.r and quarter-beat commas like d,r or d.r,m
    const dotParts = tok
      .replace(/\b(cresc|dim|decresc|rit|rall)\./gi, '$1__DOT__')
      .split('.')
      .map((p) => p.replace(/__DOT__/g, '.'))
      .filter(Boolean);

    for (const dotPart of dotParts) {
      const subParts = splitQuarterBeatTokens(dotPart);
      for (const part of subParts) {
        const cleanedPart = part.replace(/~/g, '');
        if (!cleanedPart || cleanedPart === '-' || cleanedPart === '0') continue;
        const norm = cleanedPart.replace(/^["(]+|[")]$/g, '');
        if (!norm) continue;
        const normBare = norm.replace(/[',]+$/g, '');
        if (
          !VALID_SOLFA_TOKEN.test(cleanedPart) &&
          !VALID_SOLFA_TOKEN.test(norm) &&
          !VALID_SOLFA_TOKEN.test(normBare)
        ) {
          if (!unknown.includes(tok)) unknown.push(tok);
        }

        if (partTag && partTag in PART_RANGES && !rangeFlagged) {
          const semi = semitoneFromToken(cleanedPart, spelledContext);
          const range = PART_RANGES[partTag as 'S' | 'A' | 'T' | 'B'];
          if (semi !== null && (semi < range.min - 2 || semi > range.max + 2)) {
            rangeFlagged = true;
            issues.push({
              id: `${label}-${lineNumber}-range`,
              severity: 'warning',
              category: 'Range',
              sectionLabel: label,
              lineNumber,
              message: `Note "${cleanedPart}" may sit outside comfortable ${range.label} range.`,
            });
          }
        }
      }
    }
  }

  if (unknown.length > 0) {
    const sample = unknown.slice(0, 3).join(', ');
    issues.push({
      id: `${label}-${lineNumber}-tok`,
      severity: 'error',
      category: 'Sol-fa',
      sectionLabel: label,
      lineNumber,
      message: `Unrecognized symbol(s): ${sample}. Use d r m f s l t (e.g. "d" not "do", "s" not "sol").`,
    });
  }
}

export function analyzeSongWork(song: Song): RuleIssue[] {
  const issues: RuleIssue[] = [];
  const timeSig = song.timeSignature || '4/4';
  const purposeMeta = getPurposeMeta(song.purpose);

  for (const section of song.sections) {
    section.lines.forEach((line, idx) => {
      const lineNumber = idx + 1;

      if (purposeMeta.usesMultiParts) {
        const missingParts = purposeMeta.partLabels.filter(
          (p) => !line.parts?.[p]?.trim()
        );
        if (missingParts.length === purposeMeta.partLabels.length && !line.solfa.trim()) {
          issues.push({
            id: `${section.id}-${line.id}-noparts`,
            severity: 'warning',
            category: 'SATB',
            sectionLabel: section.label,
            lineNumber,
            message: `No vocal harmony written yet for ${purposeMeta.partLabels.join('/')}.`,
          });
        } else if (missingParts.length > 0 && missingParts.length < purposeMeta.partLabels.length) {
          issues.push({
            id: `${section.id}-${line.id}-missing`,
            severity: 'info',
            category: 'SATB',
            sectionLabel: section.label,
            lineNumber,
            message: `Missing part row(s): ${missingParts.join(', ')}.`,
          });
        }

        purposeMeta.partLabels.forEach((p) => {
          const val = line.parts?.[p];
          if (val?.trim()) {
            inspectSolfaString(val, timeSig, section.label, lineNumber, p, issues);
          }
        });
      }

      if (line.solfa.trim()) {
        inspectSolfaString(
          line.solfa,
          timeSig,
          section.label,
          lineNumber,
          purposeMeta.usesMultiParts ? 'Melody' : null,
          issues
        );
      }

      const lyric = line.lyrics.trim();
      if (lyric) {
        if (/\s{2,}/.test(lyric)) {
          issues.push({
            id: `${section.id}-${line.id}-space`,
            severity: 'info',
            category: 'Punctuation',
            sectionLabel: section.label,
            lineNumber,
            message: 'Extra double spaces found in lyric line.',
          });
        }
        const lastChar = lyric.slice(-1);
        if (
          idx === section.lines.length - 1 &&
          !/[.,;!?'")\]…]/.test(lastChar)
        ) {
          issues.push({
            id: `${section.id}-${line.id}-endpunc`,
            severity: 'warning',
            category: 'Punctuation',
            sectionLabel: section.label,
            lineNumber,
            message: 'Ending line of this section has no punctuation (. ! ? or ;).',
          });
        }
      }
    });
  }

  return issues;
}

function tidyChordsLine(raw: string): string {
  if (!raw.trim()) return '';
  return raw
    .trimEnd()
    .replace(/\b([a-g])([#b]?)(maj7?|min7?|dim7?|aug|sus[24]?|add\d+|m|M)?(\d{0,2})(\/[a-g][#b]?)?\b/g, (match, root: string, acc: string, qual = '', ext = '', bass = '') => {
      if (match.toLowerCase() === 'nc' || match.toLowerCase() === 'n.c') return match;
      const fixedBass = bass ? `/${bass[1].toUpperCase()}${bass.slice(2)}` : '';
      return `${root.toUpperCase()}${acc}${qual}${ext}${fixedBass}`;
    });
}

const CONTRACTION_FIXES: Array<[RegExp, string]> = [
  [/\bdont\b/gi, "don't"],
  [/\bcant\b/gi, "can't"],
  [/\bwont\b/gi, "won't"],
  [/\bisnt\b/gi, "isn't"],
  [/\bwasnt\b/gi, "wasn't"],
  [/\bwerent\b/gi, "weren't"],
  [/\bdidnt\b/gi, "didn't"],
  [/\bdoesnt\b/gi, "doesn't"],
  [/\bhavent\b/gi, "haven't"],
  [/\bhasnt\b/gi, "hasn't"],
  [/\bhadnt\b/gi, "hadn't"],
  [/\bcouldnt\b/gi, "couldn't"],
  [/\bwouldnt\b/gi, "wouldn't"],
  [/\bshouldnt\b/gi, "shouldn't"],
  [/\baint\b/gi, "ain't"],
  [/\bim\b/g, "I'm"],
  [/\bi'm\b/g, "I'm"],
  [/\byoure\b/gi, "you're"],
  [/\bthats\b/gi, "that's"],
  [/\bwhats\b/gi, "what's"],
  [/\bhes\b/gi, "he's"],
  [/\bshes\b/gi, "she's"],
  [/\btheyre\b/gi, "they're"],
  [/\bi\b/g, 'I'],
];

const QUESTION_STARTERS =
  /^(who|what|where|when|why|how|will|won't|can|can't|could|do|does|did|is|are|was|were|have|has|had|shall|should|may|would)\b/i;

function matchCase(source: string, replacement: string): string {
  if (source[0] === source[0]?.toUpperCase() && source[0] !== source[0]?.toLowerCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

function tidyLyricLine(raw: string, isSectionEnd: boolean): string {
  const original = raw.trim();
  if (!original) return '';

  let out = original
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,.;!?])/g, '$1')
    .replace(/([,;:])([A-Za-z])/g, '$1 $2')
    .replace(/,{2,}/g, ',')
    .replace(/;{2,}/g, ';')
    .replace(/(?<!\.)\.\.(?!\.)/g, '.');

  for (const [pattern, replacement] of CONTRACTION_FIXES) {
    out = out.replace(pattern, (matched) =>
      replacement.startsWith("I") ? replacement : matchCase(matched, replacement)
    );
  }

  // Capitalize start of every lyric line
  out = out.replace(/^([a-z])/, (ch) => ch.toUpperCase());

  // Add ending punctuation on final line of a section
  if (isSectionEnd && !/[.,;!?'")\]…]$/.test(out)) {
    out = QUESTION_STARTERS.test(out) ? `${out}?` : `${out}.`;
  }

  return out;
}

function tidySolfaBar(
  str: string,
  expectedBeats = 4,
  closeDoubleBar = false
): string {
  const trimmed = str.trim();
  if (!trimmed) return '';

  // Protect double barlines (||) and dynamic dots (cresc., dim., rit., rall., decresc., d.c.)
  let out = trimmed
    .replace(/\|\|/g, '__DBL_BAR__')
    .replace(/\b(cresc|dim|decresc|rit|rall)\./gi, '$1__DYN_DOT__')
    .replace(/\bd\.c\./gi, 'd__DYN_DOT__c__DYN_DOT__');

  // Collapse extra whitespace, double colons, and spaces around half-beat dots (d . r -> d.r)
  out = out
    .replace(/\s+/g, ' ')
    .replace(/\s*:\s*:+\s*/g, ' : ')
    .replace(/\s*:\s*/g, ' : ')
    .replace(/\s*\.\s*/g, '.')
    .replace(/\s*\|\s*/g, ' | ')
    .replace(/\s*__DBL_BAR__\s*/g, ' __DBL_BAR__ ')
    .replace(/(?:\|\s*){2,}/g, ' | ')
    .trim();

  // Detect and strip outer barlines/double barlines cleanly before grouping
  const hadDoubleEnd = /__DBL_BAR__\s*$/.test(out);
  const bodyOnly = out
    .replace(/^(?:\|\s*|__DBL_BAR__\s*)+/, '')
    .replace(/(?:\s*\||\s*__DBL_BAR__)+$/, '')
    .trim();

  if (!bodyOnly) return '';

  // If the line has no internal barlines, automatically group beats/notes into bars matching meter
  let grouped = bodyOnly;
  if (!bodyOnly.includes('|') && !bodyOnly.includes('__DBL_BAR__')) {
    if (bodyOnly.includes(':')) {
      const beatChunks = bodyOnly.split(/\s*:\s*/).filter(Boolean);
      if (beatChunks.length > expectedBeats) {
        const bars: string[] = [];
        for (let i = 0; i < beatChunks.length; i += expectedBeats) {
          bars.push(beatChunks.slice(i, i + expectedBeats).join(' : '));
        }
        grouped = bars.join(' | ');
      } else {
        grouped = beatChunks.join(' : ');
      }
    } else {
      // Space-separated or comma-separated spelled-out/single-letter notes with no colons or barlines
      const tokens = bodyOnly.split(/\s+/).filter(Boolean);
      if (tokens.length > expectedBeats && expectedBeats >= 2) {
        const bars: string[] = [];
        for (let i = 0; i < tokens.length; i += expectedBeats) {
          bars.push(tokens.slice(i, i + expectedBeats).join(' : '));
        }
        grouped = bars.join(' | ');
      } else if (tokens.length > 1) {
        grouped = tokens.join(' : ');
      }
    }
  }

  // Restore protected markers and wrap cleanly with opening | and closing | or ||
  grouped = grouped
    .replace(/__DYN_DOT__/g, '.')
    .replace(/\s*__DBL_BAR__\s*/g, ' || ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  const endBar = hadDoubleEnd || closeDoubleBar ? ' ||' : ' |';
  return `| ${grouped}${endBar}`;
}

export interface AutoTidyReport {
  song: Song;
  fixCount: number;
  summary: string[];
}

export function autoTidySongWithReport(song: Song): AutoTidyReport {
  const expectedBeats = getExpectedBeatsPerBar(song.timeSignature);
  let barFixes = 0;
  let lyricFixes = 0;
  let chordFixes = 0;
  let satbFixes = 0;

  const nextSections = song.sections.map((section) => ({
    ...section,
    lines: section.lines.map((line: SongLine, idx: number) => {
      const isSectionEnd = idx === section.lines.length - 1;

      const nextSolfa = line.solfa
        ? tidySolfaBar(line.solfa, expectedBeats, isSectionEnd)
        : '';
      if (nextSolfa !== line.solfa) barFixes++;

      const nextLyric = tidyLyricLine(line.lyrics, isSectionEnd);
      if (nextLyric !== line.lyrics) lyricFixes++;

      const nextChords = line.chords ? tidyChordsLine(line.chords) : '';
      if (nextChords !== line.chords) chordFixes++;

      const nextParts = line.parts
        ? {
            S: line.parts.S ? tidySolfaBar(line.parts.S, expectedBeats, isSectionEnd) : line.parts.S,
            A: line.parts.A ? tidySolfaBar(line.parts.A, expectedBeats, isSectionEnd) : line.parts.A,
            T: line.parts.T ? tidySolfaBar(line.parts.T, expectedBeats, isSectionEnd) : line.parts.T,
            B: line.parts.B ? tidySolfaBar(line.parts.B, expectedBeats, isSectionEnd) : line.parts.B,
            inst: line.parts.inst?.trim(),
          }
        : undefined;

      if (nextParts && line.parts) {
        (['S', 'A', 'T', 'B'] as const).forEach((p) => {
          if ((nextParts[p] || '') !== (line.parts?.[p] || '')) satbFixes++;
        });
      }

      return {
        ...line,
        chords: nextChords,
        solfa: nextSolfa,
        lyrics: nextLyric,
        parts: nextParts,
      };
    }),
  }));

  const summary: string[] = [];
  if (barFixes > 0) summary.push(`Tidied ${barFixes} melody barline${barFixes === 1 ? '' : 's'} & beat divider${barFixes === 1 ? '' : 's'}`);
  if (satbFixes > 0) summary.push(`Aligned ${satbFixes} SATB harmony row${satbFixes === 1 ? '' : 's'}`);
  if (lyricFixes > 0) summary.push(`Fixed punctuation & capitalization on ${lyricFixes} lyric line${lyricFixes === 1 ? '' : 's'}`);
  if (chordFixes > 0) summary.push(`Cleaned ${chordFixes} chord line${chordFixes === 1 ? '' : 's'}`);

  const fixCount = barFixes + satbFixes + lyricFixes + chordFixes;

  return {
    song: {
      ...song,
      sections: nextSections,
      updatedAt: new Date().toISOString(),
    },
    fixCount,
    summary:
      summary.length > 0
        ? summary
        : ['All bars, double barlines, chords, and punctuation already look clean.'],
  };
}

export function autoTidySong(song: Song): Song {
  return autoTidySongWithReport(song).song;
}

declare module 'abcjs' {
  export interface AbcVisualParams {
    responsive?: 'resize';
    add_classes?: boolean;
    staffwidth?: number;
    visualTranspose?: number;
    scale?: number;
    paddingtop?: number;
    paddingbottom?: number;
    paddingleft?: number;
    paddingright?: number;
    wrap?: {
      minSpacing?: number;
      maxSpacing?: number;
      preferredMeasuresPerLine?: number;
    };
    format?: {
      titlefont?: string;
      composerfont?: string;
      vocalfont?: string;
      gchordfont?: string;
      partsfont?: string;
      infofont?: string;
    };
  }

  export interface TuneObject {
    getBarLength?: () => number;
    getBpm?: () => number;
    lines?: unknown[];
    [key: string]: unknown;
  }

  export interface CreateSynthInstance {
    init: (options: {
      audioContext?: AudioContext;
      visualObj: TuneObject;
      millisecondsPerMeasure?: number;
      options?: {
        soundFontUrl?: string;
        program?: number;
        chordsOff?: boolean;
        midiTranspose?: number;
      };
    }) => Promise<unknown>;
    prime: () => Promise<{ duration?: number }>;
    start: () => void;
    stop: () => void;
  }

  export const synth: {
    supportsAudio: () => boolean;
    CreateSynth: new () => CreateSynthInstance;
  };

  export function renderAbc(
    output: HTMLElement | string,
    abc: string,
    params?: AbcVisualParams
  ): TuneObject[];
}

import type { NoteColor } from '@clanker-canvas/core';

export interface NotePaletteEntry {
  name: string;
  swatch: string;
  lightBg: string;
  lightBorder: string;
  lightText: string;
  lightPlaceholder: string;
  lightFold: string;
  darkBg: string;
  darkBorder: string;
  darkText: string;
  darkPlaceholder: string;
  darkFold: string;
}

export const NOTE_PALETTE: Record<NoteColor, NotePaletteEntry> = {
  yellow: {
    name: 'Yellow',
    swatch: '#FDE047',
    lightBg: '#FEF3A3',
    lightBorder: '#EAD46B',
    lightText: '#3A3008',
    lightPlaceholder: 'rgba(58, 48, 8, 0.42)',
    lightFold: '#F4DF74',
    darkBg: '#463C14',
    darkBorder: '#6B5C1E',
    darkText: '#FEF6C7',
    darkPlaceholder: 'rgba(254, 246, 199, 0.42)',
    darkFold: '#5C4F1A',
  },
  coral: {
    name: 'Coral',
    swatch: '#FCA5A5',
    lightBg: '#FFD6D6',
    lightBorder: '#F2B1B1',
    lightText: '#491717',
    lightPlaceholder: 'rgba(73, 23, 23, 0.42)',
    lightFold: '#F7BEBE',
    darkBg: '#4D2224',
    darkBorder: '#753538',
    darkText: '#FFE4E4',
    darkPlaceholder: 'rgba(255, 228, 228, 0.42)',
    darkFold: '#642C2F',
  },
  sky: {
    name: 'Sky',
    swatch: '#93C5FD',
    lightBg: '#D4EAFF',
    lightBorder: '#A9D0F5',
    lightText: '#132C47',
    lightPlaceholder: 'rgba(19, 44, 71, 0.42)',
    lightFold: '#B9DCFC',
    darkBg: '#1D334A',
    darkBorder: '#2D5073',
    darkText: '#DFEEFF',
    darkPlaceholder: 'rgba(223, 238, 255, 0.42)',
    darkFold: '#254260',
  },
  mint: {
    name: 'Mint',
    swatch: '#86EFAC',
    lightBg: '#D3F6DF',
    lightBorder: '#A5E2BA',
    lightText: '#133A22',
    lightPlaceholder: 'rgba(19, 58, 34, 0.42)',
    lightFold: '#B7EBC9',
    darkBg: '#1B3D29',
    darkBorder: '#2B6141',
    darkText: '#DCFCE7',
    darkPlaceholder: 'rgba(220, 252, 231, 0.42)',
    darkFold: '#235035',
  },
  peach: {
    name: 'Peach',
    swatch: '#FDBA74',
    lightBg: '#FFE0BF',
    lightBorder: '#F2C08C',
    lightText: '#47250B',
    lightPlaceholder: 'rgba(71, 37, 11, 0.42)',
    lightFold: '#F9CD9F',
    darkBg: '#4D2E16',
    darkBorder: '#784822',
    darkText: '#FFEDD5',
    darkPlaceholder: 'rgba(255, 237, 213, 0.42)',
    darkFold: '#663D1D',
  },
  lavender: {
    name: 'Lavender',
    swatch: '#C4B5FD',
    lightBg: '#E6DCFF',
    lightBorder: '#C7B6F5',
    lightText: '#2A1B4E',
    lightPlaceholder: 'rgba(42, 27, 78, 0.42)',
    lightFold: '#D6C6FC',
    darkBg: '#322552',
    darkBorder: '#503C82',
    darkText: '#EDE9FE',
    darkPlaceholder: 'rgba(237, 233, 254, 0.42)',
    darkFold: '#41306B',
  },
  sand: {
    name: 'Sand',
    swatch: '#E7E0D3',
    lightBg: '#EFEAE0',
    lightBorder: '#D8D0C0',
    lightText: '#2F2A22',
    lightPlaceholder: 'rgba(47, 42, 34, 0.42)',
    lightFold: '#E3DCCA',
    darkBg: '#2F2D29',
    darkBorder: '#4A463F',
    darkText: '#F0ECE4',
    darkPlaceholder: 'rgba(240, 236, 228, 0.42)',
    darkFold: '#3D3A34',
  },
};

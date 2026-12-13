// Regenerate the checked-in 1200×630 PNGs with Node, librsvg, Lato and Liberation Serif.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const icon = readFileSync(new URL('../public/favicon.svg', import.meta.url), 'utf8').replace('<svg ', '<svg width="64" height="64" ');
const purple = '#653ed6';
const doodles = {
  bulb: `<path d="M-20 31 C-19 6 -48 12 -46 -23 C-44 -77 45 -78 46 -21 C47 7 19 14 18 31 Z M-18 44 L16 44 M-10 56 L7 56 M-6 29 L-15 -8 L0 1 L15 -10 L6 29"/>
    <path d="M-59 -46 l-13 -9 M-28 -76 l-5 -13 M12 -79 l4 -12 M53 -58 l11 -11 M62 -24 l13 -2 M-65 -13 l-12 2"/> `,
  heart: `<path d="M1 60 C-20 38 -76 2 -64 -33 C-53 -67 -9 -59 2 -24 C22 -69 69 -60 66 -18 C64 8 28 36 1 60 Z" fill="#f28187"/>
    <path d="M-47 -23 q1 -13 14 -14" stroke="white" stroke-width="6"/>`,
  window: `<path d="M-65 -48 Q0 -51 65 -48 L65 48 Q0 51 -65 48 Z M-65 -22 L65 -23 M-50 -35 h1 M-37 -35 h1 M-24 -35 h1 M-46 -3 h40 v31 h-40 Z M10 0 h37 M10 14 h29 M10 28 h19"/>`,
  star: `<path d="M-4 -66 Q1 -13 53 -5 Q3 0 -3 62 Q-10 3 -61 -4 Q-11 -10 -4 -66 Z" fill="#fff6b2"/>
    <path d="M44 -63 v32 M28 -47 h32 M-52 29 v24 M-64 41 h24"/>`,
};
function note(x, y, rotation, scale, color, fold, ink, symbol) {
  return `<g transform="translate(${x} ${y}) rotate(${rotation}) scale(${scale})">
    <path d="M-109 -101 H109 V65 L72 106 H-108 Z" fill="#493819" opacity=".26" filter="url(#blur)" transform="translate(2 12)"/>
    <path d="M-102 -108 H102 Q110 -108 110 -100 V70 L73 107 H-102 Q-110 107 -110 99 V-100 Q-110 -108 -102 -108Z" fill="${color}" stroke="${fold}" stroke-width="1.5"/>
    <path d="M73 107 L73 78 Q73 70 81 70 H110 Z" fill="${fold}"/>
    <g fill="none" transform="translate(0 ${symbol === 'bulb' ? 10 : 0})" stroke="${ink}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">${doodles[symbol]}</g>
  </g>`;
}
function pointer(x,y,color,label,flip) {
  const width = label.length * 14 + 40;
  return `<g transform="translate(${x} ${y})">
    <path transform="scale(${flip ? -1 : 1} 1)" d="M0 0 L49 22 L28 28 L19 50 Z" fill="${color}" stroke="#fff" stroke-width="4" stroke-linejoin="round"/>
    <g transform="translate(${flip ? -width - 28 : 28} 42)">
      <rect width="${width}" height="46" rx="15" fill="${color}"/>
      <text x="${width/2}" y="31" fill="white" font-size="25" font-weight="800">${label}</text>
    </g>
  </g>`;
}

function card(invite) {
  const yellow = ['#ffec85','#e9bc39','#49340c','bulb'];
  const blue = ['#badfff','#78b4e2','#164474','star'];
  const pink = ['#ffcbcd','#ee969a','#792b47','heart'];
  const green = ['#b7efd4','#71c9a3','#155946','window'];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
    <defs>
      <pattern id="dots" width="28" height="28" patternUnits="userSpaceOnUse">
        <circle cx="12" cy="12" r="1.6" fill="#c9c4b7"/>
      </pattern>
      <filter id="blur" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="10"/></filter>
    </defs>
    <rect width="1200" height="630" fill="#f8f6ef"/>
    <rect width="1200" height="630" fill="url(#dots)"/>
    <g font-family="Lato, sans-serif" text-anchor="middle" fill="#211e1b">
      <g transform="translate(448 42) rotate(-9 31 31)">${icon}</g>
      <text x="627" y="86" font-size="35" font-weight="900" letter-spacing="-1">Clanker Canvas</text>
      <g fill="none" stroke="#968e80" stroke-width="3.5" stroke-dasharray="5 10" stroke-linecap="round">
        <path d="M-22 372 C170 417 92 285 212 319 S284 267 301 216"/>
        <path d="M1209 267 C1114 248 1100 365 1025 336 S960 348 960 382"/>
      </g>
      ${note(105,123,-14,.99,...(invite ? green : yellow))}
      ${note(1110,116,12,.96,...(invite ? pink : green))}
      ${note(85,543,12,1.06,...(invite ? yellow : blue))}
      ${note(1090,519,-13,1.03,...(invite ? blue : pink))}
      <text x="595" y="269" font-size="${invite ? 132 : 170}" font-weight="900" letter-spacing="-6">${invite ? 'Join the' : 'Think'}</text>
      <text x="596" y="408" font-family="Liberation Serif, serif" font-style="italic" font-size="${invite ? 144 : 186}" letter-spacing="-8" fill="${purple}">${invite ? 'whiteboard.' : 'together.'}</text>
      <path d="M354 480 Q548 441 855 455 Q693 451 546 471" fill="none" stroke="${purple}" stroke-linecap="round" stroke-linejoin="round" stroke-width="8"/>
      <text x="600" y="560" fill="#393632" font-size="36" font-weight="700" letter-spacing="-.9">${invite ? 'Add a note. Move an idea. Jump in.' : 'A whiteboard for you and your AI.'}</text>
      ${pointer(327,190,'#087c66','You',true)}
      ${pointer(877,284,purple,invite ? 'AI' : 'Scout',false)}
    </g>
  </svg>`;
  const file = new URL(`../public/social/${invite ? 'invite' : 'think'}-v1.png`,import.meta.url);
  execFileSync('rsvg-convert',['-o',file.pathname],{input:svg});
}
card(false);
card(true);

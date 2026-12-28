// Weather icons as small inline SVGs, drawn in the six colors a Spectra 6 e-ink panel shows.
const SUN = (cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#ffd400" stroke="#000" stroke-width="3"/>` +
  Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI) / 4, x1 = cx + Math.cos(a) * (r + 5), y1 = cy + Math.sin(a) * (r + 5), x2 = cx + Math.cos(a) * (r + 11), y2 = cy + Math.sin(a) * (r + 11);
    return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#000" stroke-width="3" stroke-linecap="round"/>`;
  }).join('');
const CLOUD = (dx = 0, dy = 0, fill = '#fff') => `<path transform="translate(${dx} ${dy})" d="M18 52h40a14 14 0 0 0 0-28 20 20 0 0 0-38-4 14 14 0 0 0-2 32z" fill="${fill}" stroke="#000" stroke-width="3" stroke-linejoin="round"/>`;
const DROPS = '<g stroke="#0050ff" stroke-width="4" stroke-linecap="round"><line x1="26" y1="58" x2="22" y2="68"/><line x1="40" y1="58" x2="36" y2="68"/><line x1="54" y1="58" x2="50" y2="68"/></g>';
const FLAKES = '<g fill="#0050ff"><circle cx="24" cy="63" r="3.5"/><circle cx="38" cy="67" r="3.5"/><circle cx="52" cy="63" r="3.5"/></g>';

const SHAPES = {
  sun: SUN(40, 40, 15),
  moon: '<path d="M50 14a26 26 0 1 0 16 42A22 22 0 0 1 50 14z" fill="#ffd400" stroke="#000" stroke-width="3"/>',
  partly: SUN(28, 28, 11) + CLOUD(6, 10),
  'partly-night': '<path d="M34 8a18 18 0 1 0 12 30A15 15 0 0 1 34 8z" fill="#ffd400" stroke="#000" stroke-width="3"/>' + CLOUD(6, 10),
  cloud: CLOUD(0, 4),
  rain: CLOUD(0, -6) + DROPS,
  snow: CLOUD(0, -6) + FLAKES,
  storm: CLOUD(0, -6) + '<path d="M40 50l-8 12h8l-6 12 16-16h-8l6-8z" fill="#ffd400" stroke="#000" stroke-width="2.5" stroke-linejoin="round"/>',
  fog: '<g stroke="#000" stroke-width="4" stroke-linecap="round"><line x1="12" y1="30" x2="68" y2="30"/><line x1="18" y1="42" x2="62" y2="42"/><line x1="12" y1="54" x2="68" y2="54"/></g>',
  wind: '<g fill="none" stroke="#000" stroke-width="4" stroke-linecap="round"><path d="M10 32h40a8 8 0 1 0-8-8"/><path d="M10 46h50a8 8 0 1 1-8 8"/></g>',
};

export function weatherSvg(name, size = 48) {
  return `<svg viewBox="0 0 80 80" width="${size}" height="${size}" aria-hidden="true">${SHAPES[name] || SHAPES.cloud}</svg>`;
}

export const ICON_SHAPES = SHAPES;

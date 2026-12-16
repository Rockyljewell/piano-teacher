// Pocket posters. Each pairs a scene with a motif so songs are easy to spot at a
// glance. No external images or shared SVG IDs (a cover can appear three times).
const scenes = {
  peach: ['#FF827A', '#FFE590', '#EE675A', '#DA4564'],
  meadow: ['#5FDBD5', '#E1FFD6', '#8BD781', '#2BB99B'],
  dusk: ['#6749DE', '#EB9CFB', '#8156DA', '#5037B4'],
  pond: ['#51BCF8', '#C1FAFF', '#4DC8E9', '#2588D5'],
  berry: ['#C93E62', '#FFA182', '#C7345C', '#931E4F'],
  sea: ['#02A994', '#99F5D6', '#2EC5B1', '#037F88'],
  twilight: ['#513DB2', '#FFABAE', '#6E58C2', '#443796'],
  night: ['#252469', '#686FE2', '#483FAB', '#30237A'],
  golden: ['#FA944E', '#FFEC80', '#F8874D', '#DE4853'],
  pink: ['#F166AB', '#FFD2BE', '#EC598A', '#B0337A'],
  cobalt: ['#2571CF', '#79D9FD', '#4867CD', '#26479F'],
};

const sparkles = `<g fill="#fff8d6">
  <path d="M40 23q1 10 10 11-9 1-10 11-1-10-10-11 9-1 10-11M178 45q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9M75 9q1 5 6 6-5 1-6 6-1-5-6-6 5-1 6-6"/>
  <circle cx="15" cy="57" r="2"/><circle cx="57" cy="20" r="1.5"/><circle cx="173" cy="24" r="2"/><circle cx="195" cy="66" r="2"/><circle cx="56" cy="60" r="2.5"/>
</g>`;
const clouds = `<path fill="#fff" opacity=".62" d="M-4 63v-9q2-14 18-12a17 17 0 0 1 33 8q17-3 19 13ZM185 76q1-15 19-13a21 21 0 0 1 40-6v19Z"/>`;
const rays = Array.from({ length: 12 }, (_, i) => `<path transform="rotate(${i * 30} 120 65)" d="m120 65-20-150h40Z"/>`).join('');
const note = '<path d="M119 44l21-5v29a8 7-20 1 1-5-6V49l-16 4v20a8 7-20 1 1-5-6V45Z"/>';
const star = '<path fill="#FFF393" stroke="#FFF393" stroke-width="7" stroke-linejoin="round" d="m120 23 11 21 25 4-18 18 4 25-22-12-23 12 5-25-18-18 25-4Z"/>';
const bun = `<ellipse rx="27" ry="21" fill="#A73E28"/>
  <path fill="#FFAE39" d="M-27 0a27 21 0 1 1 54 0q-2 14-26 14T-27 0"/>
  <ellipse cy="-5" rx="23" ry="16" fill="#E4672B"/>
  <path d="M-24 3Q1-17 24 3M0-19Q-3-1 1 12" fill="none" stroke="#FFF1C2" stroke-width="6" stroke-linecap="round"/>
  <g fill="#873738"><circle cx="9" cy="3" r="2"/><circle cx="-12" cy="-12" r="2"/><circle cx="12" cy="-10" r="1.6"/><circle cx="-15" cy="5" r="1.5"/></g>`;
const bell = `<circle cy="-18" r="7" stroke="#FFF5A0" stroke-width="4" fill="none"/><circle cy="15" r="8" fill="#DB7029"/>
  <path fill="#FFBF22" d="M-23 16Q-16 7-16-3a16 16 0 0 1 32 0Q16 7 23 16Z"/>
  <path fill="#FFEB67" d="M-23 16Q-16 7-16-3c0-14 15-20 21-15-7 4-5 22 1 34"/>
  <path stroke="#FFF5A0" stroke-width="6" stroke-linecap="round" d="M-22 15h44M-10-5l1-3"/>`;
const keys = Array.from({ length: 10 }, (_, i) => {
  const black = i % 7 === 2 || i % 7 === 6 ? '' : `<path fill="#292349" d="M${86 + i * 8} 49h4v20h-4Z"/>`;
  return `<path stroke="#C8BFE3" d="M${88 + i * 8} 49v33"/>${black}`;
}).join('');
const motifs = {
  buns: `<g stroke="#FFF0CD" fill="none" stroke-width="4" stroke-linecap="round"><path d="M100 35c6-12-9-11-1-21M122 31c8-12-7-9 0-22M145 35c6-9-9-10-1-21"/></g>
    <ellipse cx="120" cy="86" rx="60" ry="15" fill="#B74855"/><ellipse cx="120" cy="81" rx="62" ry="15" fill="#FFF5D7"/>
    <ellipse cx="120" cy="81" rx="52" ry="10" fill="#FFC19A"/>
    <g transform="translate(120 55)">${bun}</g><g transform="translate(95 71) rotate(-12)">${bun}</g><g transform="translate(145 71) rotate(10)">${bun}</g>`,
  lamb: `<g fill="#39416B"><rect x="95" y="73" width="9" height="24" rx="4"/><rect x="124" y="73" width="9" height="24" rx="4"/></g>
    <g fill="#FFFBE7"><circle cx="82" cy="62" r="9"/><circle cx="98" cy="62" r="18"/><circle cx="113" cy="54" r="19"/>
    <circle cx="100" cy="73" r="15"/><circle cx="120" cy="71" r="18"/><circle cx="136" cy="70" r="13"/></g>
    <g transform="rotate(-8 137 47)"><path d="M129 37C98 24 96 64 113 50L126 42M147 37c30-14 37 26 16 13l-16-9" fill="#2C2A50"/>
    <rect x="116" y="26" width="43" height="46" rx="21" fill="#39416B"/><g fill="#FFFBE7"><circle cx="125" cy="30" r="10"/>
    <circle cx="138" cy="26" r="12"/><circle cx="151" cy="30" r="9"/><circle cx="129" cy="48" r="3"/><circle cx="147" cy="48" r="3"/></g>
    <path d="M133 56h9q-5 9-9 0" fill="#FFABB1"/></g>`,
  joy: `<g fill="#FFCA2C">${Array.from({ length: 12 }, (_, i) => `<path transform="rotate(${i * 30} 120 57)" d="m120 12-7 19h14Z"/>`).join('')}</g>
    <circle cx="120" cy="57" r="33" fill="#FFAD25"/><circle cx="120" cy="55" r="30" fill="#FFEF79"/><g fill="#552C9B" transform="translate(-3 -2)">${note}</g>`,
  duck: `<path d="M78 51Q100 63 124 53C108 27 141 14 151 32q6 8 2 26c4 32-64 42-75-7" fill="#FFDF37"/>
    <path d="M95 61q22 6 31-2c-2 20-24 19-31 2" fill="#FFAB27"/><circle cx="143" cy="38" r="3.5" fill="#312F57"/>
    <path fill="#FF7629" d="M151 41q25 2 7 10l-8-1Z"/><path d="M84 90h66M64 82h24m69 2h18m-63 15h27" stroke="#DDFDFF" stroke-width="4" stroke-linecap="round"/>`,
  bells: `<g transform="translate(101 65) rotate(24)">${bell}</g><g transform="translate(139 65) rotate(-24)">${bell}</g>
    <path fill="#0D8068" d="M121 34Q93 10 92 38T120 33Q147 10 148 38T120 33"/><circle cx="120" cy="33" r="10" fill="#25C394"/>`,
  boat: `<circle cx="95" cy="39" r="19" fill="#FFE47A"/><path d="M120 19v60" stroke="#433468" stroke-width="4" stroke-linecap="round"/>
    <path fill="#FFF9DE" d="M126 23l35 46h-35Z"/><path fill="#FF5F51" d="M114 32v38H82ZM120 17l-17 5 17 5Z"/>
    <path d="M72 76h96l-14 15H86Z" fill="#393370"/><path d="M82 93h75M59 86h15m92 0h13" stroke="#CBFFF1" stroke-width="4" stroke-linecap="round"/>`,
  bridge: `<circle cx="120" cy="55" r="25" fill="#FFF09F"/><path d="M0 74Q63 74 86 44Q120 91 154 44Q184 74 240 74" fill="none" stroke="#FFE7B7" stroke-width="4"/>
    <path d="M0 73h240v10H0Z" fill="#342D67"/><path d="M74 36h24v58H74ZM142 36h24v58h-24Z" fill="#FFDBA1"/>
    <path d="M70 36l16-19 16 19ZM138 36l16-19 16 19Z" fill="#493575"/><path d="M83 50v9m68-9v9M99 46h42" stroke="#573775" stroke-width="6" stroke-linecap="round"/>`,
  star: `${star}<path d="m120 23 11 21 25 4-18 18 4 25-22-12Z" fill="#FFC747"/>`,
  moon: `<path d="M134 21a37 37 0 1 0 21 56 32 32 0 0 1-21-56" fill="#FFF0A4"/><g transform="translate(100 20) scale(.38)">${star}</g>`,
  mountain: `<circle cx="144" cy="48" r="29" fill="#FEEBA0"/><path d="M33 101l76-85 68 85Z" fill="#355590"/><path d="M109 16l-6 85h74Z" fill="#24336E"/>
    <path d="M78 51l31-35 33 41-26-12-11 13-7-14Z" fill="#F3FAFF"/><path d="M112 108l48-52 61 52Z" fill="#2877A8"/>`,
  cake: `<path d="M100 41v14m20-14v14m20-14v14" stroke="#5249A9" stroke-width="6"/><path fill="#FFDD39" d="M100 20q-12 17 0 17t0-17M120 14q-12 23 0 23t0-23M140 20q-12 17 0 17t0-17"/>
    <rect x="80" y="51" width="80" height="40" rx="6" fill="#FB5256"/><path d="M80 78h80" stroke="#FFB563" stroke-width="6"/><path d="M80 58q0-8 8-8h64q8 0 8 8v4q-7 10-16 0-8 14-16 0-8 10-16 0-8 14-16 0-8 10-16 0" fill="#FFF7E0"/>
    <path d="M73 91h94" stroke="#FFF" stroke-width="7" stroke-linecap="round"/>`,
  piano: `<g transform="rotate(-9 120 58)"><rect x="74" y="28" width="92" height="59" rx="7" fill="#292349"/>
    <path d="M81 40h48" stroke="#FDD77E" stroke-width="4" stroke-linecap="round"/><circle cx="150" cy="40" r="3" fill="#FF8F88"/><circle cx="158" cy="40" r="3" fill="#81E7C0"/>
    <rect x="80" y="49" width="80" height="33" rx="2" fill="#FFFBE8"/>${keys}</g>`,
  vinyl: `<circle cx="120" cy="57" r="41" fill="#292349"/><g stroke="#524776" fill="none"><circle cx="120" cy="57" r="36"/><circle cx="120" cy="57" r="30"/><circle cx="120" cy="57" r="24"/></g>
    <path fill="#FFF" opacity=".15" d="M120 57l-39-9q4-15 21-27Zm0 0 39 9q-4 15-21 27Z"/><circle cx="120" cy="57" r="17" fill="#FF5A6A"/><circle cx="120" cy="57" r="5" fill="#FFDA6D"/>`,
  score: `<g transform="rotate(9 120 59)"><rect x="86" y="23" width="66" height="76" rx="6" fill="#443778"/>
    <rect x="90" y="18" width="66" height="76" rx="6" fill="#FFF9DB"/><path stroke="#EAC1BB" stroke-width="2" d="M98 39h50m-50 9h50m-50 9h50m-50 9h50m-50 9h50"/>
    <g fill="#49357F">${note}</g></g>`,
  flower: `<path d="M120 97V56" stroke="#195C5D" stroke-width="5"/><path fill="#008F77" d="M120 93Q81 96 82 66q35 2 38 27M120 89q10-28 43-23-4 24-43 23"/>
    <g fill="#FFF9E1">${Array.from({ length: 7 }, (_, i) => `<ellipse transform="rotate(${i * 360 / 7} 120 46)" cx="120" cy="27" rx="10" ry="15"/>`).join('')}</g><circle cx="120" cy="46" r="14" fill="#FFBF23"/>`,
};

const posters = {
  'hot-cross-buns': ['peach', 'buns'],
  'mary-had-a-little-lamb': ['meadow', 'lamb'],
  'ode-to-joy': ['dusk', 'joy'],
  'alle-meine-entchen': ['pond', 'duck'],
  'jingle-bells': ['berry', 'bells'],
  'lightly-row': ['sea', 'boat'],
  'london-bridge': ['twilight', 'bridge'],
  'twinkle-twinkle': ['night', 'star'],
  'au-clair-de-la-lune': ['cobalt', 'moon'],
  'frere-jacques': ['golden', 'bells'],
  'good-king-wenceslas': ['night', 'mountain'],
  'old-hundredth': ['berry', 'score'],
  'happy-birthday': ['pink', 'cake'],
  'amazing-grace': ['dusk', 'flower'],
  'auld-lang-syne': ['sea', 'star'],
  'away-in-a-manger': ['twilight', 'moon'],
  'brahms-lullaby': ['night', 'moon'],
  'o-come-all-ye-faithful': ['meadow', 'bells'],
  'row-your-boat': ['pond', 'boat'],
  'minuet-in-g': ['peach', 'piano'],
  'the-first-noel': ['berry', 'star'],
  'god-rest-ye-merry-gentlemen': ['cobalt', 'bells'],
  greensleeves: ['meadow', 'flower'],
  'canon-in-d': ['golden', 'score'],
  'gymnopedie-no1': ['twilight', 'piano'],
  'hall-of-the-mountain-king': ['dusk', 'mountain'],
  'clementi-sonatina-op36-no1': ['pond', 'score'],
  'eine-kleine-nachtmusik': ['dusk', 'moon'],
  'joy-to-the-world': ['berry', 'joy'],
  'old-french-song': ['pink', 'flower'],
  'silent-night': ['cobalt', 'star'],
  'fur-elise': ['peach', 'flower'],
  'maestro-blues': ['cobalt', 'piano'],
  'the-entertainer': ['golden', 'vinyl'],
  'musette-in-d': ['dusk', 'score'],
  'mozart-minuet-in-f': ['meadow', 'piano'],
  'rondo-alla-turca': ['pink', 'score'],
  'prelude-in-c': ['dusk', 'piano'],
  'arabesque-burgmuller': ['sea', 'flower'],
  'chopin-prelude-e-minor': ['night', 'piano'],
  'maple-leaf-rag': ['berry', 'vinyl'],
};

export function cover(song) {
  const [scene, motif] = posters[song.id] || ['dusk', 'score'];
  const [top, bottom, far, near] = scenes[scene];
  const sky = ['meadow', 'pond', 'sea', 'twilight', 'cobalt'].includes(scene);
  return `<svg viewBox="0 0 240 116" aria-hidden="true" preserveAspectRatio="xMidYMid slice" style="background:linear-gradient(${top},${bottom})">
    ${sky ? clouds : `<g fill="#fff" opacity=".08">${rays}</g>`}${sparkles}
    <path fill="${far}" d="M0 76Q26 59 89 82T240 69v47H0Z"/>
    <path fill="${near}" d="M0 91Q33 105 129 90T240 95v21H0Z"/>
    <ellipse cx="120" cy="98" rx="43" ry="4" fill="#241448" opacity=".16"/>
    ${motifs[motif]}
  </svg>`;
}

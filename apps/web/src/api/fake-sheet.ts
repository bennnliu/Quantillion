import type { PromptPublic, ScoringTierId } from '@quantillion/shared';

/**
 * Demo prompts for tests and the screen lab. None of them is a game prompt, so no real answer is in here.
 * Every prompt has an answer in all six tiers, one ambiguous text and at least one alternative name.
 */
export interface FakeAnswer {
  display: string;
  /** Other accepted spellings. */
  aka: string[];
  tier: ScoringTierId;
  fact?: string;
}
export interface FakePrompt extends PromptPublic {
  answers: FakeAnswer[];
  ambiguous: { text: string; options: string[] };
}

type Source = Pick<PromptPublic, 'text' | 'label' | 'category' | 'scope' | 'difficulty'> & {
  /** Comma-separated displays per tier. "Display=other name=other name" adds alternatives. */
  answers: Record<ScoringTierId, string>;
  fact: string;
  ambiguous: FakePrompt['ambiguous'];
};

const SOURCES: Source[] = [
  {
    text: 'Name a fruit.',
    label: 'Fruit',
    category: 'Orchard',
    scope: 'Edible fruits sold fresh somewhere in the world. Varieties do not count.',
    difficulty: 1,
    answers: {
      obvious: 'Apple,Banana,Orange',
      popular: 'Strawberry,Mango',
      uncommon: 'Grape,Pineapple,Kiwi=Kiwifruit',
      rare: 'Fig,Guava,Papaya=Pawpaw',
      veryrare: 'Blackcurrant,Redcurrant,Whitecurrant,Loquat,Medlar,Rambutan,Quince,Persimmon=Sharon fruit',
      jackpot: 'Ackee',
    },
    fact: 'Ackee is the national fruit of Jamaica and is toxic until it ripens and opens.',
    ambiguous: { text: 'Currant', options: ['Blackcurrant', 'Redcurrant', 'Whitecurrant'] },
  },
  {
    text: 'Name a chemical element.',
    label: 'Element',
    category: 'Laboratory',
    scope: 'Any of the 118 named elements. English name or symbol.',
    difficulty: 1,
    answers: {
      obvious: 'Hydrogen=H,Oxygen=O,Gold=Au',
      popular: 'Helium=He,Carbon=C',
      uncommon: 'Iron=Fe,Silver=Ag,Nitrogen=N,Sodium=Na',
      rare: 'Neon=Ne,Copper=Cu,Zinc=Zn,Tin=Sn,Lead=Pb,Calcium=Ca,Chlorine=Cl',
      veryrare:
        'Lithium=Li,Beryllium=Be,Boron=B,Fluorine=F,Magnesium=Mg,Aluminium=Al=Aluminum,Silicon=Si,Phosphorus=P,Sulfur=S=Sulphur,Argon=Ar,Potassium=K,Scandium=Sc,Titanium=Ti,Vanadium=V,Chromium=Cr,Manganese=Mn,Cobalt=Co,Nickel=Ni,Gallium=Ga,Germanium=Ge,Arsenic=As,Selenium=Se,Bromine=Br,Krypton=Kr,Rubidium=Rb,Strontium=Sr,Yttrium=Y,Zirconium=Zr,Niobium=Nb,Molybdenum=Mo,Technetium=Tc,Ruthenium=Ru,Rhodium=Rh,Palladium=Pd,Cadmium=Cd,Indium=In,Antimony=Sb,Tellurium=Te,Iodine=I,Xenon=Xe,Caesium=Cs=Cesium,Barium=Ba,Lanthanum=La,Cerium=Ce,Praseodymium=Pr,Neodymium=Nd,Promethium=Pm,Samarium=Sm,Europium=Eu,Gadolinium=Gd,Terbium=Tb,Dysprosium=Dy,Holmium=Ho,Erbium=Er,Thulium=Tm,Lutetium=Lu,Hafnium=Hf,Tantalum=Ta,Tungsten=W=Wolfram,Rhenium=Re,Osmium=Os,Iridium=Ir,Platinum=Pt,Mercury=Hg,Thallium=Tl,Bismuth=Bi,Polonium=Po,Astatine=At,Radon=Rn,Francium=Fr,Radium=Ra,Actinium=Ac,Thorium=Th,Protactinium=Pa,Uranium=U,Neptunium=Np,Plutonium=Pu,Americium=Am,Curium=Cm,Berkelium=Bk,Californium=Cf,Einsteinium=Es,Fermium=Fm,Mendelevium=Md,Nobelium=No,Lawrencium=Lr,Rutherfordium=Rf,Dubnium=Db,Seaborgium=Sg,Bohrium=Bh,Hassium=Hs,Meitnerium=Mt,Darmstadtium=Ds,Roentgenium=Rg,Copernicium=Cn,Nihonium=Nh,Flerovium=Fl,Moscovium=Mc,Livermorium=Lv,Tennessine=Ts,Oganesson=Og',
      jackpot: 'Ytterbium=Yb',
    },
    fact: 'Ytterbium is one of four elements named after the Swedish village of Ytterby.',
    ambiguous: { text: 'Planet', options: ['Mercury', 'Neptunium', 'Uranium'] },
  },
  {
    text: 'Name a musical instrument.',
    label: 'Instrument',
    category: 'Concert hall',
    scope: 'Acoustic instruments from any tradition. Brand names do not count.',
    difficulty: 1,
    answers: {
      obvious: 'Guitar,Piano,Violin=Fiddle',
      popular: 'Drum,Flute',
      uncommon: 'Trumpet,Cello,Saxophone=Sax',
      rare: 'Oboe,Banjo,Harp,Accordion=Squeezebox',
      veryrare: 'French Horn,English Horn=Cor anglais,Flugelhorn,Bassoon,Sitar,Zither,Celesta,Didgeridoo',
      jackpot: 'Hurdy-gurdy',
    },
    fact: 'A hurdy-gurdy sounds its strings with a hand-cranked wheel rubbed with rosin.',
    ambiguous: { text: 'Horn', options: ['English Horn', 'Flugelhorn', 'French Horn'] },
  },
  {
    text: 'Name a capital city.',
    label: 'Capital city',
    category: 'World atlas',
    scope: 'Seats of government of sovereign states. Territories do not count.',
    difficulty: 1,
    answers: {
      obvious: 'Paris,London,Washington=Washington DC',
      popular: 'Tokyo,Canberra',
      uncommon: 'Madrid,Ottawa,Cairo',
      rare: 'Lima,Nairobi,Hanoi,Mexico City=Ciudad de Mexico',
      veryrare:
        'Port Louis,Port Moresby,Port of Spain,Vaduz,Tallinn,Windhoek,Asuncion,Kyiv=Kiev,Ulaanbaatar=Ulan Bator',
      jackpot: 'Ngerulmud',
    },
    fact: 'Ngerulmud, the capital of Palau, has almost no permanent residents.',
    ambiguous: { text: 'Port', options: ['Port Louis', 'Port Moresby', 'Port of Spain'] },
  },
  {
    // The longest text the content schema allows, to test wrapping.
    text: 'Name a stage play by William Shakespeare, whether a comedy, a history or a full tragedy.',
    label: 'Play by Shakespeare',
    category: 'Theatre royal',
    scope:
      'Plays in the modern collected editions, including the late collaborations. Common short titles are accepted, and the parts of a history count as separate plays. Poems and sonnets do not count.',
    difficulty: 2,
    answers: {
      obvious: 'Hamlet,Macbeth=The Scottish Play,Romeo and Juliet',
      popular: 'Othello,King Lear=Lear',
      uncommon: 'The Tempest,Julius Caesar,Twelfth Night',
      rare: 'Coriolanus,As You Like It,Much Ado About Nothing',
      veryrare:
        "Henry V,Henry VIII,Richard II,The Merry Wives of Windsor,The Two Gentlemen of Verona,All's Well That Ends Well,Timon of Athens,Henry IV Part 1=1 Henry IV",
      jackpot: 'Cymbeline',
    },
    fact: 'Cymbeline is printed among the tragedies in the First Folio although it ends happily.',
    ambiguous: { text: 'Henry', options: ['Henry IV Part 1', 'Henry V', 'Henry VIII'] },
  },
  {
    text: 'Name a letter of the Greek alphabet.',
    label: 'Greek letter',
    category: 'Notation',
    scope: 'The 24 letters of the modern alphabet, by English name.',
    difficulty: 2,
    answers: {
      obvious: 'Alpha,Beta,Omega',
      popular: 'Pi,Delta',
      uncommon: 'Gamma,Sigma,Theta',
      rare: 'Lambda,Epsilon,Zeta,Kappa',
      veryrare: 'Eta,Iota,Mu=My,Nu=Ny,Xi,Rho,Tau,Upsilon=Ypsilon,Phi,Chi,Psi',
      jackpot: 'Omicron',
    },
    fact: 'Omicron means "small o", as opposed to omega, "great o".',
    ambiguous: { text: 'O', options: ['Omega', 'Upsilon'] },
  },
  {
    text: 'Name a knot.',
    label: 'Knot',
    category: 'Rigging',
    scope: 'Named knots, bends and hitches used by sailors, climbers or anglers.',
    difficulty: 3,
    answers: {
      obvious: 'Bowline,Reef Knot=Square Knot,Granny Knot',
      popular: 'Bow=Shoelace Knot,Slip Knot',
      uncommon: 'Clove Hitch,Sheet Bend,Overhand Knot',
      rare: 'Figure Eight,Half Hitch,Noose',
      veryrare: 'Rolling Hitch,Prusik,Bowline on a Bight,Munter Hitch=Italian Hitch,Zeppelin Bend,Cat’s Paw,Blood Knot',
      jackpot: 'Turk’s Head',
    },
    fact: 'A Turk’s head is woven from one rope into a ring that looks like a turban.',
    ambiguous: { text: 'Hitch', options: ['Clove Hitch', 'Half Hitch', 'Rolling Hitch'] },
  },
];

export const FAKE_SHEET: FakePrompt[] = SOURCES.map((source, i) => ({
  id: `demo-${i + 1}`,
  text: source.text,
  label: source.label,
  category: source.category.toUpperCase(),
  scope: source.scope,
  asOf: '2026-11-30',
  difficulty: source.difficulty,
  ambiguous: source.ambiguous,
  answers: Object.entries(source.answers).flatMap(([tier, list]) =>
    list.split(',').map((entry): FakeAnswer => {
      const [display = '', ...aka] = entry.split('=');
      const answer: FakeAnswer = { display, aka, tier: tier as ScoringTierId };
      return tier === 'jackpot' ? { ...answer, fact: source.fact } : answer;
    }),
  ),
}));

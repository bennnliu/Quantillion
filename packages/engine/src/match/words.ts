/**
 * Word lists for the two places where the engine must know that a text is ordinary language and not a name:
 * what may be left once optional words are removed (keys.ts), and what is never read as a typo (fuzzy.ts).
 * They only ever make the engine stricter. An author's display or alias always counts, whatever it says.
 */

const lines = (text: string): string[] =>
  text
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
const words = (text: string): string[] => text.split(/\s+/).filter(Boolean);

/** Lower-case ASCII, as tokenize() leaves them. */
const COUNTRY_NAMES = lines(`
  afghanistan, albania, algeria, america, andorra, angola, antigua, antigua and barbuda, argentina, armenia, aruba,
  australia, austria, azerbaijan, bahamas, bahrain, bangladesh, barbados, belarus, belgium, belize, benin, bermuda,
  bhutan, bolivia, bosnia, bosnia and herzegovina, botswana, brazil, britain, brunei, bulgaria, burkina faso, burma,
  burundi, cambodia, cameroon, canada, cape verde, cayman islands, central african republic, chad, chile, china,
  colombia, comoros, congo, costa rica, croatia, cuba, curacao, cyprus, czech republic, czechia, denmark, djibouti,
  dominica, dominican republic, dr congo, east timor, ecuador, egypt, el salvador, england, equatorial guinea,
  eritrea, estonia, eswatini, ethiopia, eu, euro area, euro zone, european union, eurozone, faroe islands, fiji,
  finland, france, gabon, gambia, georgia, germany, ghana, gibraltar, great britain, greece, greenland, grenada,
  guatemala, guernsey, guinea, guinea bissau, guyana, haiti, holland, honduras, hungary, iceland, india, indonesia,
  iran, iraq, ireland, isle of man, israel, italy, ivory coast, jamaica, japan, jersey, jordan, kazakhstan, kenya,
  kiribati, korea, kosovo, kuwait, kyrgyzstan, laos, latvia, lebanon, lesotho, liberia, libya, liechtenstein,
  lithuania, luxembourg, madagascar, malawi, malaysia, maldives, mali, malta, marshall islands, mauritania, mauritius,
  mexico, micronesia, moldova, monaco, mongolia, montenegro, morocco, mozambique, myanmar, namibia, nauru, nepal,
  netherlands, new zealand, nicaragua, niger, nigeria, north korea, north macedonia, norway, nz, oman, pakistan,
  palau, palestine, panama, papua new guinea, paraguay, peru, philippines, poland, portugal, puerto rico, qatar,
  romania, russia, rwanda, saint kitts, saint kitts and nevis, saint lucia, saint vincent,
  saint vincent and the grenadines, samoa, san marino, sao tome, sao tome and principe, saudi arabia, scotland,
  senegal, serbia, seychelles, sierra leone, singapore, slovakia, slovenia, solomon islands, somalia, south africa,
  south korea, south sudan, spain, sri lanka, sudan, suriname, swaziland, sweden, switzerland, syria, taiwan,
  tajikistan, tanzania, thailand, timor leste, togo, tonga, trinidad, trinidad and tobago, tunisia, turkey, turkiye,
  turkmenistan, tuvalu, uae, uganda, uk, ukraine, united arab emirates, united kingdom, united states,
  united states of america, uruguay, us, usa, uzbekistan, vanuatu, vatican, vatican city, venezuela, vietnam, wales,
  yemen, zambia, zimbabwe`);

const NATIONALITIES = lines(`
  afghan, african, albanian, algerian, american, andorran, angolan, antiguan, argentine, argentinian, armenian,
  aruban, asian, australian, austrian, azerbaijani, bahamian, bahraini, bangladeshi, barbadian, belarusian, belgian,
  belizean, beninese, bermudian, bhutanese, bolivian, bosnian, brazilian, british, bruneian, bulgarian, burkinabe,
  burmese, burundian, cambodian, cameroonian, canadian, cape verdean, caymanian, central african, chadian, chilean,
  chinese, colombian, comoran, congolese, costa rican, croatian, cuban, cypriot, czech, danish, djiboutian, dominican,
  dutch, ecuadorian, egyptian, emirati, english, equatorial guinean, eritrean, estonian, ethiopian, european, faroese,
  fijian, filipino, finnish, french, gabonese, gambian, georgian, german, ghanaian, greek, greenlandic, grenadian,
  guatemalan, guinean, guyanese, haitian, herzegovinian, honduran, hungarian, icelandic, indian, indonesian, iranian,
  iraqi, irish, israeli, italian, ivorian, jamaican, japanese, jordanian, kazakh, kazakhstani, kenyan, korean,
  kosovar, kuwaiti, kyrgyz, kyrgyzstani, lao, laotian, latvian, lebanese, liberian, libyan, lithuanian, luxembourgish,
  macedonian, malagasy, malawian, malaysian, maldivian, malian, maltese, manx, marshallese, mauritanian, mauritian,
  mexican, micronesian, moldovan, monegasque, mongolian, montenegrin, moroccan, mozambican, namibian, nauruan,
  nepalese, new zealander, nicaraguan, nigerian, nigerien, north korean, norwegian, omani, pakistani, palauan,
  palestinian, panamanian, papua new guinean, paraguayan, peruvian, philippine, polish, portuguese, puerto rican,
  qatari, romanian, russian, rwandan, salvadoran, samoan, saudi, saudi arabian, scandinavian, scottish, senegalese,
  serbian, seychellois, sierra leonean, singaporean, slovak, slovakian, slovene, slovenian, somali, south african,
  south korean, spanish, sri lankan, sudanese, surinamese, swazi, swedish, swiss, syrian, taiwanese, tajik, tanzanian,
  thai, togolese, tongan, trinidadian, tunisian, turkish, turkmen, tuvaluan, ugandan, ukrainian, uruguayan, uzbek,
  uzbekistani, venezuelan, vietnamese, welsh, yemeni, zambian, zimbabwean`);

/** Kept apart from the countries: "Hong Kong" names an exchange the way "London" does. */
const CITY_REGIONS = ['hong kong', 'macau'];

/** What "{country}" stands for in a prompt's strip list. */
export const COUNTRY_WORDS: readonly string[] = [...COUNTRY_NAMES, ...NATIONALITIES, ...CITY_REGIONS];

/** What "{legal}" stands for in a prompt's strip list, as tokenize() leaves them ("A/S" is "as", "N.V." is "nv"). */
export const LEGAL_FORMS: readonly string[] = lines(`
  inc, incorporated, corp, corporation, co, and co, company, and company, plc, public limited company, ltd, limited,
  pty ltd, pte ltd, pvt ltd, private limited, llc, llp, lp, ag, se, kgaa, gmbh, sa, s a, sas, sca, nv, n v, bv, spa,
  s p a, ab, publ, asa, as, a s, oyj, kk, k k, bhd, berhad, tbk, pjsc, pao, sab, sab de cv, s a b de c v, ltda`);

/** What "{title}" stands for in a prompt's strip list. A prompt that has it asks for people. */
export const TITLES: readonly string[] = words('sir dame lord lady dr doctor prof professor mr mrs ms');

/** Also Dalal Street, Mumbai, so that its Wolf is not taken for the one of Wall Street. */
const CITIES = lines(`
  amsterdam, athens, auckland, bangkok, barcelona, beijing, berlin, boston, brussels, chicago, copenhagen, delhi,
  dalal, dublin, frankfurt, geneva, houston, istanbul, jakarta, johannesburg, london, los angeles, madrid, manila, melbourne,
  miami, milan, montreal, moscow, mumbai, munich, new york, osaka, paris, rome, san francisco, seoul, shanghai,
  shenzhen, stockholm, sydney, taipei, tehran, tokyo, toronto, vancouver, vienna, warsaw, washington, zurich,
  africa, asia, europe, antarctica`);

/** Words that describe a whole class of names. On their own, and next to each other, they name nothing. */
const GENERIC = new Set(
  words(`company business firm bank rate price trade stock share tax bond gold money asset fund security market
    general american national international global world foreign domestic public private federal state central new other
    economic economy finance financial government investment
    cooperative`),
);
const COUNTRY_KEYS = new Set([...COUNTRY_NAMES, ...NATIONALITIES].map((name) => name.replaceAll(' ', '')));

export const isGenericWord = (word: string): boolean => GENERIC.has(word);
/** `key` is a country or a nationality, without spaces. */
export const isCountryKey = (key: string): boolean => COUNTRY_KEYS.has(key);

/**
 * Everyday words of five or more letters; shorter texts never reach typo matching. Left out on purpose: words that
 * are a likely slip for a well-known name (sharp for Sharpe, coast for Coase, strange for strangle).
 */
const EVERYDAY = words(`
  about above accept account across action active actor actual address admit adult advice affair afford afraid after
  again against agent agree ahead airport alarm album alive allow almost alone along already alright also although
  always amount anger angle angry animal annual another answer anybody anyone anything appear apple apply area argue
  around arrive article artist asleep attack aunt author autumn average avoid awake award aware awful
  baby back bacon badly banana basic basket battle beach beauty because become before begin behind being believe below
  bench beside better between beyond bicycle bigger birth birthday bitter black blame blank blood board bottle bottom
  brain branch brave bread break breakfast breath brick bridge brief bright bring broad broken brother brown brush
  budget build building burger butter button buyer
  cable camera cancel candy capital career careful carry castle catch cause center central centre certain chain chair
  chance change charge cheap check cheese chest chicken chief child children choice choose church circle citizen class
  classic clean clear clever client climb clock close cloth clothes cloud coach coffee color colour column
  comfort common company compare complete computer concern contact control cookie correct corner cost could
  count country couple course court cousin cover crazy cream create credit crime cross crowd crown customer cycle
  daily damage dance danger daughter dealer death debate decide decision deep degree delay deliver demand depend depression
  describe desert design detail develop device dialog different difficult digital dinner direct director dirty
  doctor document dollar donkey double doubt dozen draft drama dream dress drink drive driver during
  eager earth easily effort eight either electric element eleven email empty enemy energy engine enjoy enough
  enter entire equal error escape event every everybody everyone everything exact example except excuse exercise expect
  expert explain extra
  factor factory fairly faith false family famous father fault favorite favourite female fence fever field fifty fight
  figure final finally finance finger finish first floor flower focus follow force foreign forest forget formal
  former forty forward found frame fresh friday friend front fruit funny further future
  garden general gentle giant glass global goal golden goods grade grand grant grass great green ground group grow
  growth guard guess guest guide guilty guitar
  habit handle happen happy health heart heavy height hello helpful hidden history holiday honest hotel
  house household however hundred husband
  ideal image imagine important include income indeed index industry inflation inside instead interest internet island issue
  jacket jewel judge juice junior justice
  kitchen knife knock known
  label labor labour ladder language large laser later laugh layer leader learn least leather leave legal lemon length
  lesson letter level light limit linear listen little local lonely loose lottery lower lucky lunch
  machine magic major maker manage manager market marriage master matter maybe mayor meal medal media medical medium
  member memory mental metal method middle might million miller minor minute mirror missing mistake mixed mobile model
  moment monday money month moral morning mother motor mountain mouse mouth movie music myself
  narrow nation national nature nearly needle neither nephew never newspaper night nobody noise normal north nothing
  notice number nurse
  object ocean offer office often online open operate opinion orange order ordinary other outside owner
  paint palace panel paper parent party password patient peace pencil people pepper perfect perhaps period person phone
  photo piano picture piece pilot pizza place plain plane planet plant plastic plate player please plenty pocket point
  police policy polite popular position positive possible potato pound power present pretty price pride primary prince
  print prison private prize problem process product profit program promise proper protect proud prove public
  purple purpose
  quality quarter queen question quick quickly quiet quite
  rabbit radio rain raise random range rapid rather reach ready reason recent recession record red refer region relax remain
  remember remove repeat reply report require result return review reward right river robot rocket rough round royal
  rubber
  sadly salad same sample sauce scale scene school science score screen search season second secret section sector
  security select senior sense series serious serve service settle seven several shadow shake shall shape share sheet shelf shine shirt shock shoes shoot short should shoulder shout shower silent silly simple since single
  sister sixty skill sleep small smart smile smith smoke smooth soccer social socks solid solve somebody someone
  something sometimes somewhere sorry sound south space speak speech speed spell spend spirit sport
  spread spring square stage stairs stand start state station stick still stone store storm story straight
  street strong student study stuff stupid style subject sudden sugar suggest summer sunday supply support sure
  surface surprise sweet system
  table taste taxes taylor teach teacher television thank thanks their theory there these thick thing things think
  third thirty those thousand three through throw thursday ticket tiger tired title toast today together toilet
  tomorrow tonight tooth total touch tough toward tower track trade tradition traffic train travel treat trial
  trick trouble truck truly trust truth tuesday twelve twenty twice
  uncle under understand uniform union unique unknown until upper upset urban useful usual
  valley value variety various vegetable vehicle version video view village violet visit voice volume
  wagon waste watch water weather website wedding wednesday week weight welcome western whatever wheel where whether
  which while white whole width window winter within without woman women wonder wooden world worry worth would write
  writer wrong
  yellow yesterday young yourself youth zebra`);

const PLACE_WORDS = new Set([...COUNTRY_WORDS, ...CITIES].filter((place) => !place.includes(' ')));

/** `word` is a country, a nationality or a big city of one word. */
export const isPlaceWord = (word: string): boolean => PLACE_WORDS.has(word);

const ORDINARY = new Set([
  ...GENERIC,
  ...EVERYDAY,
  ...[...COUNTRY_WORDS, ...CITIES].map((phrase) => phrase.replaceAll(' ', '')),
]);

/** `word` is listed here as it stands ("paris", not "malawis"). */
export const isKnownWord = (word: string): boolean => ORDINARY.has(word);

/** `key` is an everyday word, a country, a nationality or a big city, or the plural of one. */
export const isOrdinaryKey = (key: string): boolean =>
  ORDINARY.has(key) || (/[^s]s$/.test(key) && ORDINARY.has(key.slice(0, -1)));

const JOINING = new Set(words('a an and at by for from in of on or the to with'));
/** The same in the languages that names come in: Banco do Brasil, Pierre de Fermat. */
const JOINING_ABROAD = new Set(
  words('da das de degli dei del della den der des di do dos du e el et la las le les los und van von y'),
);

/** A word that a player may leave out without naming another thing. */
export const isSmallWord = (word: string): boolean => JOINING.has(word) || JOINING_ABROAD.has(word);

/** Several words, and every one is an everyday word, a country or a big city, spelled right. */
export const saysWhatItMeans = (text: string[]): boolean =>
  text.length > 1 && text.every((word) => JOINING.has(word) || isKnownWord(word));

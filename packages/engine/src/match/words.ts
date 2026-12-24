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
  afghanistan, albania, algeria, angola, argentina, armenia, australia, austria, azerbaijan, bahamas, bahrain,
  bangladesh, barbados, belarus, belgium, belize, benin, bhutan, bolivia, bosnia, botswana, brazil, britain,
  great britain, brunei, bulgaria, burkina faso, burundi, cambodia, cameroon, canada, cape verde, chad, chile, china,
  colombia, congo, costa rica, croatia, cuba, cyprus, czechia, czech republic, denmark, dominican republic, ecuador,
  egypt, el salvador, england, eritrea, estonia, eswatini, ethiopia, eu, euro area, euro zone, eurozone,
  european union, fiji, finland, france, gabon, gambia, georgia, germany, ghana, greece, guatemala, guinea, guyana,
  haiti, honduras, hungary, iceland, india, indonesia, iran, iraq, ireland, israel, italy, ivory coast, jamaica, japan,
  jordan, kazakhstan, kenya, korea, kosovo, kuwait, kyrgyzstan, laos, latvia, lebanon, lesotho, liberia, libya,
  lithuania, madagascar, malawi, malaysia, maldives, mali, malta, mauritania, mauritius, mexico, moldova, mongolia,
  montenegro, morocco, mozambique, myanmar, namibia, nepal, netherlands, new zealand, nz, nicaragua, niger, nigeria,
  north korea, north macedonia, norway, oman, pakistan, panama, papua new guinea, paraguay, peru, philippines, poland,
  portugal, qatar, romania, russia, rwanda, samoa, saudi arabia, scotland, senegal, serbia, seychelles, sierra leone,
  slovakia, slovenia, somalia, south africa, south korea, spain, sri lanka, sudan, suriname, sweden, switzerland,
  syria, taiwan, tajikistan, tanzania, thailand, togo, tonga, trinidad, tunisia, turkey, turkiye, turkmenistan, uae,
  uganda, uk, ukraine, united arab emirates, united kingdom, united states, united states of america, america, uruguay,
  us, usa, uzbekistan, venezuela, vietnam, wales, yemen, zambia, zimbabwe`);

const NATIONALITIES = lines(`
  african, albanian, algerian, american, angolan, argentine, argentinian, armenian, asian, australian, austrian,
  azerbaijani, bahraini, bangladeshi, belgian, bolivian, bosnian, brazilian, british, bulgarian, cambodian, canadian,
  chilean, chinese, colombian, costa rican, croatian, cypriot, czech, danish, dominican, dutch, ecuadorian, egyptian,
  english, estonian, ethiopian, european, filipino, finnish, french, georgian, german, ghanaian, greek, guatemalan,
  hungarian, icelandic, indian, indonesian, iranian, iraqi, irish, israeli, italian, jamaican, japanese,
  jordanian, kazakh, kenyan, korean, kuwaiti, latvian, lebanese, lithuanian, macedonian, malaysian,
  maltese, mauritian, mexican, moldovan, mongolian, moroccan, namibian, nepalese, nicaraguan, nigerian,
  north korean, norwegian, omani, pakistani, panamanian, paraguayan, peruvian, philippine, polish, portuguese, qatari,
  romanian, russian, rwandan, saudi, saudi arabian, scottish, senegalese, serbian, singaporean, slovak,
  slovakian, slovenian, south african, south korean, spanish, sri lankan, swedish, swiss, syrian, taiwanese,
  tanzanian, thai, tunisian, turkish, ugandan, ukrainian, uruguayan, uzbek, venezuelan, vietnamese, zambian,
  zimbabwean`);

/** Kept apart from the countries: "Singapore" names an exchange the way "London" does. */
const CITY_STATES = ['hong kong', 'luxembourg', 'macau', 'monaco', 'singapore'];

/** What "{country}" stands for in a prompt's strip list. */
export const COUNTRY_WORDS: readonly string[] = [...COUNTRY_NAMES, ...NATIONALITIES, ...CITY_STATES];

const CITIES = lines(`
  amsterdam, athens, auckland, bangkok, barcelona, beijing, berlin, boston, brussels, chicago, copenhagen, delhi,
  dublin, frankfurt, geneva, houston, istanbul, jakarta, johannesburg, london, los angeles, madrid, manila, melbourne,
  miami, milan, montreal, moscow, mumbai, munich, new york, osaka, paris, rome, san francisco, seoul, shanghai,
  shenzhen, stockholm, sydney, taipei, tehran, tokyo, toronto, vancouver, vienna, warsaw, washington, zurich,
  africa, asia, europe, antarctica`);

/** Words that describe a whole class of names. On their own they name nothing. */
const GENERIC = new Set(
  words(`company business firm bank rate price trade stock share tax bond gold money asset fund security market
    general american national international global world foreign domestic public private federal state central new other`),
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
  daily damage dance danger daughter dealer death debate decide decision deep degree delay deliver demand depend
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
  ideal image imagine important include income indeed index industry inside instead interest internet island issue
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
  rabbit radio rain raise random range rapid rather reach ready reason recent record red refer region relax remain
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

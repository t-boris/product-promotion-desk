// The names of children in a stranger's words: how a line gives them away, and how they are removed (see the rules in `scrub.ts`).

import { DAY_WORD } from './scrub-dates'
import { AFTER, BEFORE, L, NAME } from './scrub-marks'

const TOKEN = `${L}+(?:-${L}+)*`

// ───────────── words for a child ─────────────

const AGE = '\\d{1,2}\\s?-?\\s?(?:yo|y\\/o|y\\.?o\\.?|yrs?\\.?[- ]?old|years?[- ]old|months?[- ]old|mo\\.?[- ]old)'
const EN_KIN_ONE = '(?:grand)?(?:son|daughter)|step(?:son|daughter)|kiddo|toddler|newborn|infant|little\\s+one|niece|nephew|godson|goddaughter'
const EN_KIN_WEAK = 'kid|child|baby|boy|girl|teen|teenager|preschooler'
const EN_KIN_MANY = '(?:grand)?(?:sons|daughters)|kids|kiddos|children|babies|boys|girls|toddlers|twins?|triplets?|nieces|nephews|teens'
const RU_KIN_ONE =
  'сын(?:а|у|ом|е|ок|очек|очка|ишка|ишку)?|доч(?:ь|ка|ери|ерью|ке|ку|кой|урка|урку|енька|еньку)|реб[её]н(?:ок|ка|ку|ком|ке)|малыш(?:а|у|ом|ка|ку|ке)?|' +
  'внук(?:а|у)?|внучк[аеуи]|мальчик(?:а|у)?|девочк[аеуи]|племянни(?:к|ка|ку|ца|цу|це)'
const RU_KIN_MANY = 'двойняш(?:ки|ек)|близнец(?:ы|ов)|дет(?:и|ей|ям|ьми)|сыновья|сыновей|дочери|дочерей|дочки|дочек'
const ES_KIN_ONE = 'hij[oa]|niñ[oa]|beb[eé]|reci[eé]n\\s+nacid[oa]|niet[oa]|sobrin[oa]|ahijad[oa]|de\\s+\\d{1,2}\\s+a[ñn]os(?:\\s+de\\s+edad)?'
const ES_KIN_MANY = 'hij[oa]s|niñ[oa]s|beb[eé]s|gemel[oa]s?|melliz[oa]s?|trilliz[oa]s?|niet[oa]s|sobrin[oa]s'
const KIN_MANY = `(?:${EN_KIN_MANY}|${RU_KIN_MANY}|${ES_KIN_MANY})`
const KIN_ONE = `(?:${EN_KIN_ONE}|${RU_KIN_ONE}|${ES_KIN_ONE}|${AGE})`
const KIN = `(?:${EN_KIN_MANY}|${RU_KIN_MANY}|${ES_KIN_MANY}|${EN_KIN_ONE}|${EN_KIN_WEAK}|${RU_KIN_ONE}|${ES_KIN_ONE}|${AGE})`
/** "my eldest Sophie", "our youngest", "my DD": a child without the word for one. Only after a possessive. */
const KIN_BY_ORDER = 'eldest|oldest|youngest|firstborn|first[- ]born|middle\\s+(?:one|child)|mayor|menor|peque(?:ñ[oa]|[oa])|младш(?:ий|ая|его|ую|ей|ему)|старш(?:ий|ая|его|ую|ей|ему)'
const OWNER_OF = '(?:my|our|his|her|their|mi|mis|nuestr[oa]s?|su|sus|мо[йяюеи]|мо(?:его|ему|ей|их)|наш(?:а|у|его|ему|ей|и|их)?)'
const DESCRIBING = '(?:own|dear|sweet|darling|little|big|older|younger|eldest|oldest|youngest|only|first|second|third|middle|two|three|twin|baby|beautiful|peque(?:ñ[oa]|[oa])|mayor|menor|младш[а-яё]+|старш[а-яё]+|маленьк[а-яё]+)'
const NUMBER_WORD = 'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce'
const AGE_NUMBER = `(?:1[0-7]|[1-9]|${NUMBER_WORD})`
const AGE_UNIT = '(?:years?(?:[- ]old)?|yrs?(?:[- ]old)?|y\\.?o\\.?|y\\/o|months?(?:[- ]old)?|mos?|a[ñn]os|meses|лет|года?|годик(?:а|ов)?|месяц(?:а|ев)?)'
const NAMING = '(?:named|name\\s+is|name\\s+was|name[\'’]s|зовут|звали|по\\s+имени|se\\s+llama[n]?|llamad[oa]s?|de\\s+nombre)'

const KIN_WORD = new RegExp(`^(?:${KIN}|${KIN_BY_ORDER})$`, 'iu')
/** The last of the words for a child speaks of one child. */
const ONE_CHILD = new RegExp(`^(?:.*\\s)?${KIN_ONE}$`, 'iu')
const MANY = new RegExp(`${BEFORE}${KIN_MANY}${AFTER}`, 'iu')

/** Words that stand where a name could and never are one: the closed classes, family roles, the calendar and a few proper nouns of childhood. */
export const NOT_A_NAME = new Set((
  // English
  'i me my mine we us our you your he him his she her hers they them their it its this that these those there here who whom whose which what when where why how ' +
  'a an the and or but so nor yet if then than because as while though although until unless since after before by for from in into of off on onto out over to under up with without at about around near ' +
  'is are was were be been being am has have had do does did can could should would might must shall not no yes never always only also just even still already again too very really quite almost all each every both either neither some any many much more most few less least other others another such same own ' +
  'honestly sadly luckily unfortunately fortunately actually basically apparently personally obviously finally eventually suddenly hopefully thankfully overall anyway well now today tomorrow yesterday tonight later soon once twice last next first second third ' +
  'mom mum mommy mummy mama dad daddy papa grandma grandpa granny nana nanny mother father brother sister husband wife hubby partner spouse friend friends bestie neighbor neighbors neighbour neighbours cousin cousins uncle aunt auntie ' +
  'teacher coworker boss parent parents family families everyone everybody someone somebody anyone anybody nobody people guests guest man woman men women lady guy guys ' +
  'monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december ' +
  'christmas xmas easter halloween thanksgiving hanukkah passover ramadan eid diwali valentine valentines santa god jesus lord ' +
  'disney lego minecraft pokemon frozen barbie roblox fortnite netflix youtube google amazon facebook instagram reddit tiktok pinterest etsy walmart target costco mcdonalds bluey marvel ' +
  'named called name party birthday bday shower ' +
  // Spanish
  'yo tú tu él ella nosotros nosotras ellos ellas usted ustedes me te se lo la le los las les un una unos unas el del al y o pero porque que qué como cuando donde quien de con sin para por en es son era eran está están fue fueron ' +
  'ser estar tiene tienen tengo tenemos ha han he muy más menos ya también solo sólo no sí siempre nunca todo toda todos todas este esta esto ese esa eso mi mis su sus nuestro nuestra ' +
  'mamá mama papá abuela abuelo hermano hermana esposo esposa marido mujer amigo amiga amigos amigas tío tía primo prima vecino vecina familia ' +
  'lunes martes miércoles jueves viernes sábado domingo enero febrero marzo abril mayo junio julio agosto septiembre setiembre octubre noviembre diciembre navidad pascua reyes hoy mañana ayer ' +
  'fiesta cumpleaños cumple ' +
  // Russian
  'я мы ты вы он она оно они меня мне нас нам тебя тебе вас вам его ему её ее ей их им это этот эта эти тот та те кто что как когда где почему и а но или да нет не ни же бы ли то так тогда уже ещё еще очень тоже также только все всё всех всем ' +
  'в во на по к ко с со у о об от до из за для при про без над под был была были было будет будут есть ' +
  'мама мамы маме маму папа папы папе папу бабушка бабушки бабушке дедушка дедушки дедушке брат брата брату сестра сестры сестре муж мужа мужу жена жены жене друг друга другу подруга подруги подруге друзья друзей семья семьи ' +
  'понедельник вторник среда среду четверг пятница пятницу суббота субботу воскресенье январь февраль март апрель май июнь июль август сентябрь октябрь ноябрь декабрь сегодня завтра вчера ' +
  'праздник день рождения'
).split(' '))

/** Given names that are also ordinary words: their lower-case form is removed only where it stands as a name. */
const ALSO_A_WORD = new Set((
  'will may mark rose grace hope joy faith bill art pat sue june april august summer autumn winter dawn eve ivy lily daisy olive violet ruby amber penny sandy robin angel chase hunter mason carter cooper ' +
  'miles max guy rich frank drew reed grant lane sky star king prince major bay brook clay cliff dale glen heath wade pierce lance earl dean christian bishop storm jack bob don rob nick josh ' +
  'destiny precious harmony melody charity patience honor trinity genesis journey justice legend royal sage river rain ocean misty crystal jade pearl opal iris holly heather ginger rusty buddy sonny junior'
).split(' '))

/** Months that are also given names ("my daughter June"). */
const MONTH_NAMES = new Set('january february march april may june july august september october november december'.split(' '))

/**
 * Given names the rules know by their spelling alone, in lower case. One closed, local list: a lower-case word is taken for a child's name only
 * directly after a possessive and a word for a child ("my son liam"), never anywhere else, and only when it is on this list. A name that is not
 * on it is not recognised by spelling (a known limit): in a stranger's quote or title it makes `unresolvedCue` report the value, so the caller
 * blanks it; in a reader's summary it is removed only when the reader flagged it.
 */
const GIVEN_NAMES = new Set((
  // English, boys
  'liam noah oliver elijah james william benjamin lucas henry theodore theo jack levi alexander jackson mateo daniel michael mason sebastian ethan logan owen samuel jacob asher aiden john joseph wyatt david leo luke julian hudson ' +
  'grayson matthew ezra gabriel carter isaac jayden luca anthony dylan lincoln thomas maverick elias josiah eli connor landon hunter ryan cameron dominic austin ian adrian ayden nathan jonathan nolan jameson caleb jaxon jax ' +
  'zayden zane zach zachary tyler brandon justin kevin brian jason eric kyle evan adam alex andrew nicholas christopher joshua jordan jaden xavier miles max finn felix oscar leon dominic ivan jesse jake sam tom tim jim joe ben dan ' +
  'ray roy kai nico seth jude blake brody bennett beau bryce cole dax gage knox colin damian declan dante diego emmett everett gavin harrison jasper jonah kayden kingston maddox milo myles nash orion otto quinn reid rowan ruben ' +
  'silas simon spencer tristan tucker victor vincent walker weston zion amir ahmed ali omar hassan yusuf ibrahim mohammed muhammad carlos juan jose miguel luis pedro pablo javier alejandro andres santiago matias nicolas ' +
  'sebastián matías nicolás andrés josé mateo thiago bruno enzo lorenzo rafael ricardo fernando manuel marco mario tony anthony charlie freddie fred ted ned jed teddy archie arthur albert alfie harry george edward ' +
  // English, girls
  'emma olivia ava sophia isabella mia charlotte amelia harper evelyn abigail emily ella elizabeth camila luna sofia avery mila aria scarlett penelope layla chloe victoria madison eleanor nora riley zoey hannah hazel ellie ' +
  'lillian zoe stella aurora natalie emilia everly leah aubrey willow addison lucy audrey bella nova brooklyn paisley savannah claire skylar isla naomi elena caroline eliana anna maya valentina kennedy ariana aaliyah cora ' +
  'madelyn alice kinsley hailey gabriella allison gianna serenity samantha sarah eva piper sophie sadie delilah josephine nevaeh adeline arya emery lydia clara vivian madeline peyton julia rylee brielle reagan natalia athena ' +
  'maria leilani everleigh liliana melanie mackenzie hadley raelynn kaylee arianna isabelle eliza lyla katherine jasmine amy rachel katie megan lauren taylor sofie lola maddie millie annabelle abby ada alina alexa alexis ' +
  'alison amanda andrea angela ashley bailey bianca brianna britney brooke cassidy cecilia charlie daniela diana ebony elise ellen erin esme fiona freya gemma georgia gracie imogen isabel jessica jenna jessie jocelyn kayla ' +
  'kiara kylie laila lana lara laura leila lexi lila lina lucia lucille mabel maeve maggie malia marley mary maisie miranda molly monica nadia nancy nina noelle paige paula phoebe rebecca renata rosa ruth sabrina sasha selena ' +
  'sienna sierra talia tessa tiana vanessa veronica vera wendy whitney yasmin zara zelda zuri martina carmen lucía camilla ximena mariana juliana catalina antonella ' +
  // Spanish and Russian
  'sofía valentín emiliano ' +
  'миша саша маша даша ваня петя коля леша паша дима женя катя оля аня настя света лена таня наташа вика юля соня лиза полина алиса ева мария анна анастасия елена ольга екатерина софия софья виктория ксения ксюша алина диана кира арина ' +
  'ярослав максим артём артем иван александр дмитрий михаил никита андрей егор илья матвей тимофей роман владимир кирилл глеб денис данил даниил лев марк степан фёдор федор тимур руслан артур'
).split(' ').filter((name) => name !== ''))
/**
 * Words that are also on the list of given names that are ordinary words (`ALSO_A_WORD`) or above, and that can be a verb, a modal or a common noun directly
 * after "my son": never taken for a name by spelling alone.
 */
const NEVER_LOWER_NAME = new Set('will may mark rose chase grant drew pat bill hope art guy pierce wade lance max rich frank'.split(' '))
const RU_NAME_STEMS = new Set([...GIVEN_NAMES].filter((name) => /^[а-яё]+[аяиею]$/u.test(name)).map((name) => name.slice(0, -1)))

/** Whether a lower-case word is a given name by its spelling: on the closed list, or a Russian name in the case a sentence needs. */
function listedGivenName(word: string): boolean {
  const lower = word.toLocaleLowerCase()
  if (lower.length < 2 || NEVER_LOWER_NAME.has(lower)) return false
  if (GIVEN_NAMES.has(lower) || ALSO_A_WORD.has(lower)) return true
  if (!/^[а-яё]{4,}$/u.test(lower)) return false
  const stem = lower.slice(0, -1)
  return GIVEN_NAMES.has(stem) || RU_NAME_STEMS.has(stem)
}

/**
 * Words that stand directly after "my son" and are not a name: the verbs, adjectives and adverbs of a sentence about a child. A short, narrow
 * list on purpose and a known limit: a word that is neither here, nor a closed-class word, nor ends in -ed or -ing, and is not a listed name,
 * is reported by `unresolvedCue` in a stranger's quote or title, which then loses that one value (never the summary or a field).
 */
const ORDINARY_AFTER_KIN = new Set((
  'loves love likes like wants want needs need hates hate goes go went comes come came says say tells tell told asks ask thinks think thought got gets get made makes make took takes take saw sees see ate eats eat plays play ran runs run ' +
  'sat sits sit slept sleeps sleep fell falls fall won wins win lost loses lose knew knows know felt feels feel left leaves leave kept keeps keep gave gives give found finds find began begins begin chose chooses choose wore wears wear ' +
  'brought brings bring bought buys buy paid pays pay spent spends spend turns turn attends attend uses use helps help joins join invites invite tries try starts start stays stay plans plan picks pick prefers prefer requests request ' +
  'celebrates celebrate enjoys enjoy visits visit remembers remember forgets forget grew grows grow became becomes become looks look seems seem sounds sound waits wait works work lives live ' +
  'said sang sings swam wrote writes write read reads heard hears hear held holds hold met meets meet sent sends send put puts let lets set sets cut cuts hit hits drew draws draw rose rises rise stood stands stand understood understands ' +
  'happy sad excited bored tired hungry sick scared shy smart funny sweet quiet loud little big first only own ' +
  'will would won wasn isn doesn didn hadn hasn haven aren weren couldn shouldn wouldn'
).split(' '))

const isCapital = (word: string): boolean => word[0] !== word[0]!.toLocaleLowerCase()
const words = (text: string): string[] => text.match(new RegExp(`${BEFORE}${L}{2,}`, 'gu')) ?? []

/**
 * Whether capital letters in a line say anything. In a line written all in lower case, all in capitals, or In Title Case, a capital is not
 * evidence of a name and its absence is not evidence of an ordinary word.
 */
export function capitalsMean(line: string): boolean {
  const all = words(line)
  const lower = all.filter((word) => !isCapital(word)).length
  if (lower === 0 || lower === all.length) return false
  return all.length < 4 || lower / all.length >= 0.34
}

interface Hit { name: string; at: number; end: number }

/** Reads the word that starts at `at`, if one does. */
function tokenAt(line: string, at: number): Hit | null {
  const token = new RegExp(TOKEN, 'yu')
  token.lastIndex = at
  const match = token.exec(line)
  // A possessive ending belongs to the sentence, not to the name.
  return match ? { name: match[0], at, end: at + match[0].length } : null
}

const sentenceStart = (line: string, at: number): boolean => /(?:^|[.!?…:;]["'”’)\]]?\s+|\n\s*)["'“‘([]?$/u.test(line.slice(0, at))

const KIN_HEAD = new RegExp(
  `${BEFORE}(?:(${OWNER_OF})\\s+(?:${DESCRIBING}\\s+){0,2})?(?:(${KIN}${AFTER}(?:[,:]?\\s+${KIN}${AFTER})*)|(${KIN_BY_ORDER})${AFTER})(?!['’]s?${AFTER})` +
  `(\\s*[,:]?\\s+(?:(?:(?:who\\s+)?(?:is\\s+|was\\s+|are\\s+|were\\s+))?(?:named|called)\\s+|${NAMING}\\s+)?(?:\\(\\s*)?|\\s*\\(\\s*)`, 'giu')
const NAMED_LATER = new RegExp(`${BEFORE}(?:${KIN}|${KIN_BY_ORDER})${AFTER}[^.!?\\n]{0,40}?${BEFORE}(${NAMING}|called)\\s+`, 'giu')
const NAMED_DIRECT = new RegExp(
  `${BEFORE}(?:(?:named|nombramos|назвали)\\s+(?:(?:her|him|them|it|a|la|lo|le|его|е[её]|их)\\s+|(?:${OWNER_OF}|the)\\s+(?:${DESCRIBING}\\s+)?(?:${KIN}|${KIN_BY_ORDER})\\s+)|(?:(?:her|his|their|su|его|е[её]|их)\\s+)name\\s+(?:is|was)\\s+|(?:le|la|lo|les)\\s+(?:pusimos|llamamos)\\s+)`, 'giu')
const APPOSITION = new RegExp(
  `(${TOKEN})(\\s*,\\s*|\\s*\\(\\s*|\\s+[-–—]\\s+)${OWNER_OF}\\s+(?:${DESCRIBING}\\s+){0,2}(?:${KIN}|${KIN_BY_ORDER})${AFTER}(?!['’]s?${AFTER})(\\s*[,)]|\\s*$)?`, 'giu')
const IS_MY_CHILD = new RegExp(
  `(${TOKEN})\\s+(?:is|was|es|era|—|–|-|это)\\s+${OWNER_OF}\\s+(?:${DESCRIBING}\\s+){0,2}(?:${KIN_ONE}|${EN_KIN_WEAK}|${KIN_BY_ORDER})${AFTER}(?!['’]s?${AFTER})`, 'giu')
const OCCASION = '(?:birthday|bday|b-day|party|christening|baptism|quince(?:a[nñ]era)?|baby\\s+shower|b[ae][rt]\\s+mitzvah|communion)'
const POSSESSIVE = new RegExp(`(${TOKEN})['’]s\\s+(?:(?:${L}+|\\d+(?:st|nd|rd|th))\\s+){0,2}${OCCASION}${AFTER}`, 'giu')
const OCCASION_OF = new RegExp(
  `${BEFORE}(?:(?:cumplea[ñn]os|cumple|fiesta|bautizo|quincea[ñn]era|comuni[oó]n)\\s+de\\s+|(?:день\\s+рождения|дн[её]м\\s+рождения|днюх[а-яё]+|именин[а-яё]+)\\s+(?:у\\s+)?)(${TOKEN})`, 'giu')
const TURNED = new RegExp(`(${TOKEN})\\s+(?:just\\s+|recently\\s+|is\\s+|was\\s+)?(?:turn(?:ed|s|ing)|исполни(?:лось|тся)|исполняется|cumpli[oó]|cumple)\\s+(?:\\d|${NUMBER_WORD})`, 'giu')
const AGED_BESIDE = new RegExp(`(${TOKEN})(?:\\s*\\(\\s*(?:aged?\\s+|edad\\s+)?${AGE_NUMBER}\\s*${AGE_UNIT}?\\s*\\)|\\s*,\\s+${AGE_NUMBER}\\s*${AGE_UNIT}?\\s*,)`, 'giu')
const AGED_SAID = new RegExp(
  `(${TOKEN})(?:\\s*,?\\s+(?:who\\s+(?:is|was|just\\s+turned|turned|turns)|aged?|edad)\\s+(?:only\\s+|now\\s+|almost\\s+|nearly\\s+)?${AGE_NUMBER}${AFTER}|` +
  `\\s*,?\\s+(?:is|was|tiene|de|will\\s+be|будет)\\s+(?:only\\s+|now\\s+|almost\\s+|nearly\\s+)?${AGE_NUMBER}\\s*-?\\s*${AGE_UNIT}${AFTER})`, 'giu')
const SHORTHAND = new RegExp(`${BEFORE}(?:[Mm]y|[Oo]ur)\\s+(?:DD|DS|DC|LO)\\d?\\s+`, 'gu')
const LIST_LINK = /^(?:\s*,\s*(?:(?:and|и|y|e)\s+)?|\s+(?:and|и|y|e|&)\s+)/iu
/**
 * "Our daughter Emma and her brother Jack": a brother or sister of a child who has just been named is a child too. Only directly after a name
 * the text has already given away, and never for "brother-in-law".
 */
const SIBLING_LINK = new RegExp(
  `^\\s*,?\\s+(?:and|и|y|e|&)\\s+(?:her|his|their|su|его|е[её]|их)\\s+(?:${DESCRIBING}\\s+){0,2}(?:brother|sister|twin|sibling|hermano|hermana|брат|сестр[аыуе])(?![-\\p{L}\\p{N}_])\\s*,?\\s+(?:(?:named|called)\\s+)?`, 'iu')

/** How much is believed of the words that stand in a name's place. Each reading includes the one before it. */
type Reading = 0 | 1 | 2
/** Only capitals count. */
const CAPITALS: Reading = 0
/** Also a listed lower-case name (after a possessive and a word for a child). */
const LISTED: Reading = 1
/** Also report an unlisted one. */
const REPORTED: Reading = 2

/** What is known of a place where names stand: whether several may follow, whether a word in any case is a name there, and how it is read. */
interface NamePlace { many: boolean; anyCase: boolean; reading: Reading }

const ordinary = (word: string): boolean => word.length < 2 || NOT_A_NAME.has(word.toLocaleLowerCase()) || KIN_WORD.test(word)

/** What is believed after a word for a child: most after a naming word and after a possessive with one child, least where neither stands. */
function readingAfterKin(named: boolean, owned: boolean, oneChild: boolean): Reading {
  if (named || (owned && oneChild)) return REPORTED
  return owned ? LISTED : CAPITALS
}

/** One line that is searched for names. */
class NameLine {
  readonly found: string[] = []

  constructor(
    private readonly line: string,
    private readonly strict: boolean,
    private readonly doubtful?: string[]
  ) {}

  read(): string[] {
    this.besideKin()
    const { line } = this
    for (const match of line.matchAll(NAMED_LATER)) {
      this.take(match.index + match[0].length, { many: MANY.test(match[0]), anyCase: match[1]!.toLowerCase() !== 'called', reading: REPORTED })
    }
    for (const match of line.matchAll(NAMED_DIRECT)) this.take(match.index + match[0].length, { many: false, anyCase: true, reading: REPORTED })
    for (const match of line.matchAll(SHORTHAND)) this.take(match.index + match[0].length, { many: false, anyCase: false, reading: REPORTED })
    this.beforeTheChild()
    return this.found
  }

  /** "My son Liam", "our kids Emma and Jack": the names that follow a word for a child. */
  private besideKin(): void {
    for (const match of this.line.matchAll(KIN_HEAD)) {
      const [whole, owner, kin = '', byOrder, tail = ''] = match
      if (byOrder && !owner) continue
      const explicit = new RegExp(`${NAMING}\\s+(?:\\(\\s*)?$`, 'iu').test(tail)
      const oneChild = Boolean(byOrder) || ONE_CHILD.test(kin)
      const reading = readingAfterKin(explicit, Boolean(owner), oneChild)
      // Without trusted capitals only a single child after a possessive, or a naming word, is strong enough to suspect.
      if (!this.strict && reading !== REPORTED) continue
      this.take(match.index + whole.length, { many: MANY.test(kin), anyCase: explicit, reading })
    }
  }

  /** "Liam, my son", "Liam's birthday", "Liam turned 5": one word that the words after it make a child's name. */
  private beforeTheChild(): void {
    const { line, strict, found } = this
    for (const match of line.matchAll(APPOSITION)) {
      // "Honestly, my son hated it" opens a sentence the same way: there the apposition must close.
      if (this.isName(match[1]!) && (match[3] !== undefined || !sentenceStart(line, match.index))) found.push(match[1]!)
    }
    // "this year's birthday", "it turned 5" and "the venue is 5 years old" are too common to suspect a name in when capitals say nothing.
    for (const finder of strict ? [IS_MY_CHILD, POSSESSIVE, OCCASION_OF, TURNED, AGED_BESIDE, AGED_SAID] : [IS_MY_CHILD, AGED_BESIDE]) {
      for (const match of line.matchAll(finder)) if (this.isName(match[1]!)) found.push(match[1]!)
    }
  }

  private isName(word: string): boolean {
    return !ordinary(word) && (!this.strict || isCapital(word))
  }

  /** Takes the names that start at `at`, as far as the place and the reading of the line allow. */
  private take(at: number, place: NamePlace): void {
    const names = this.namesFrom(at, place)
    const taken = !this.strict || place.anyCase ? names : this.believed(names, place.reading)
    this.found.push(...taken.map((hit) => hit.name))
  }

  /** A name, an optional second name, and for several children the rest of the list. */
  private namesFrom(at: number, { many, reading }: NamePlace): Hit[] {
    const names: Hit[] = []
    let next = at
    for (;;) {
      const token = tokenAt(this.line, next)
      if (!token || !this.mayBeName(token, many, reading)) break
      names.push(token)
      const second = this.secondName(token)
      if (second) names.push(second)
      const { end } = names.at(-1)!
      const rest = this.line.slice(end)
      const link = SIBLING_LINK.exec(rest) ?? (many ? LIST_LINK.exec(rest) : null)
      if (!link) break
      next = end + link[0].length
    }
    return names
  }

  private mayBeName(token: Hit, many: boolean, reading: Reading): boolean {
    if (!ordinary(token.name)) return true
    if (reading < LISTED) return false
    return isCapital(token.name) ? !many && this.isMonthName(token) : this.isListed(token)
  }

  private secondName(first: Hit): Hit | null {
    if (!this.strict || !isCapital(first.name) || this.line[first.end] !== ' ') return null
    const second = tokenAt(this.line, first.end + 1)
    return second && isCapital(second.name) && !ordinary(second.name) ? second : null
  }

  /** The names among `names` that a line whose capitals mean something supports. */
  private believed(names: Hit[], reading: Reading): Hit[] {
    // In a list beside capitalised names, a lower-case member is a name too; alone, it is one only when the line also writes it with a capital.
    const lastCapital = names.findLastIndex((hit) => isCapital(hit.name))
    const taken = new Set<Hit>(names.slice(0, lastCapital + 1))
    if (lastCapital < 0 && names[0] && this.capitalElsewhere(names[0].name)) taken.add(names[0])
    // What follows a possessive and a word for a child in lower case is a name when the closed list knows it; when nothing knows it and it is not an
    // ordinary word of such a sentence, it is reported and never guessed.
    if (reading >= LISTED) {
      const undecided = names.filter((hit) => !taken.has(hit) && !isCapital(hit.name))
      for (const hit of undecided) {
        if (this.isListed(hit)) taken.add(hit)
        else if (reading >= REPORTED && !this.isOrdinaryAfterKin(hit)) this.doubtful?.push(hit.name)
      }
    }
    return names.filter((hit) => taken.has(hit))
  }

  private capitalElsewhere(word: string): boolean {
    const title = word[0]!.toLocaleUpperCase() + word.slice(1).toLocaleLowerCase()
    for (const match of this.line.matchAll(new RegExp(`${BEFORE}${title}${AFTER}`, 'gu'))) if (!sentenceStart(this.line, match.index)) return true
    return false
  }

  /** A month is a name directly after "my daughter" unless a day, a year or a span of months follows ("June 5", "June through August"). */
  private isMonthName(token: Hit): boolean {
    return MONTH_NAMES.has(token.name.toLocaleLowerCase()) &&
      !new RegExp(`^\\s*(?:the\\s+)?(?:\\d|${DAY_WORD}${AFTER})|^\\s+(?:through|thru|to|until|till)\\s`, 'iu').test(this.line.slice(token.end))
  }

  private isListed(token: Hit): boolean {
    return listedGivenName(token.name) && !this.isContraction(token)
  }

  private isContraction(token: Hit): boolean {
    return /^['’](?:t|s|re|ve|ll|d|m)(?![\p{L}])/u.test(this.line.slice(token.end))
  }

  private isOrdinaryAfterKin(token: Hit): boolean {
    const lower = token.name.toLocaleLowerCase()
    return ordinary(token.name) || ORDINARY_AFTER_KIN.has(lower) || /(?:ed|ing)$/u.test(lower) || this.isContraction(token)
  }
}

/**
 * Names a line gives away. `strict` trusts capital letters: only a capitalised word is a name, except directly after a naming word and except a
 * listed lower-case name directly after a possessive and a word for a child. Otherwise (a line whose capitals mean nothing) every word in a
 * name's place is reported, which is a suspicion and not a finding. With `doubtful`, a strict reading also collects the lower-case words that
 * stand where a child's name stands after "my son", are on no list and are not ordinary words: the caller cannot remove them and must not keep them.
 */
export function namesIn(line: string, strict: boolean, doubtful?: string[]): string[] {
  return new NameLine(line, strict, doubtful).read()
}

/** The names of children that a text gives away by the words around them. */
export function childNames(text: string): string[] {
  const names = new Set<string>()
  for (const line of text.split('\n')) if (capitalsMean(line)) for (const name of namesIn(line, true)) names.add(name)
  return [...names]
}

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** The words of time that stand before a month: "in June", "last June", "until June". */
const MONTH_CONTEXT = new RegExp(`${BEFORE}(?:in|of|since|until|till|during|from|by|last|next|this|every|early|late|mid|before|after|around|through|throughout)\\s+$`, 'iu')
const NAME_PLACE = new RegExp(`${BEFORE}(?:(?:${KIN}|${KIN_BY_ORDER}|${NAMING}|called)[,:]?\\s+(?:\\(\\s*)?|(?:named|called|nombramos|назвали)\\s+(?:her|him|them|it|a|la|lo|le|его|е[её]|их)\\s+)$`, 'iu')

/** The text with every given name replaced by its marker. */
export function withoutNames(text: string, names: readonly string[]): string {
  let out = text
  for (const raw of new Set(names.map((name) => name.trim()))) {
    if (raw.length < 2) continue
    const lower = raw.toLocaleLowerCase()
    const title = lower[0]!.toLocaleUpperCase() + lower.slice(1)
    if (ALSO_A_WORD.has(lower) || NOT_A_NAME.has(lower)) {
      // A name with the spelling of an ordinary word, such as Will: the ordinary lower-case word stays, except where it stands as a name.
      // A month that is the child's name stays a month where a word of time stands before it: "in June".
      const month = MONTH_NAMES.has(lower)
      for (const form of new Set([title, lower.toLocaleUpperCase()])) {
        out = out.replace(new RegExp(`${BEFORE}${escape(form)}${AFTER}`, 'gu'), (match: string, at: number, whole: string) => (month && MONTH_CONTEXT.test(whole.slice(0, at)) ? match : NAME))
      }
      out = out.replace(new RegExp(`${BEFORE}${escape(lower)}${AFTER}`, 'gu'), (match, at: number, whole: string) => NAME_PLACE.test(whole.slice(0, at)) ? NAME : match)
    } else {
      out = out.replace(new RegExp(`${BEFORE}${escape(raw)}${AFTER}`, 'giu'), NAME)
      // Russian declines a name: "Миши", "Мише", "Мишу" are one child.
      if (/^[а-яё]{4,}$/u.test(lower) && /[аяиеуюыйьо]$/u.test(lower)) {
        out = out.replace(new RegExp(`${BEFORE}${escape(title.slice(0, -1))}[а-яё]{0,2}${AFTER}`, 'gu'), NAME)
      }
    }
  }
  return out
}

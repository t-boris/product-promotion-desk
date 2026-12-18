// What may be kept or shown of a stranger's words in research (DEC-066, REQ-019, REQ-021): plain bounded text without the names of children,
// without contacts and without exact dates. One set of rules for stored records, for what the generic reader keeps of a research thread, and for
// every diagnostic line (logs, AI progress, errors). Pure: no database, no clock.
//
// How the rules decide:
//  - A child's name is removed only on positive evidence: a capitalised word, in text whose capitals mean something, that stands beside a word
//    for a child, an age or a naming word ("my son Liam", "Liam (5)", "Liam is my son", "we named her Emma"), or a name the reader of the
//    source flagged. An ordinary lower-case word after "kids", "baby" or "year" is never a name.
//  - A run of digits is a telephone number by its shape (three groups, a country code) or by a word beside it ("call", "number"). A range or a
//    price is not one.
//  - A platform word is a contact only with a handle beside it and a sign that a contact is being given ("my insta is …", "IG: …").
//  - A date with a day is removed wherever it stands; the month and the year stay. A bare day ("the 14th", "3/14") is removed where the text
//    says it is a birthday.
//  - What the rules cannot decide they do not guess: `unresolvedCue` tells the caller that a value still announces personal data nothing could
//    be removed from, and the caller blanks or refuses that value.
// Running the rules twice gives the same text.

import { EVIDENCE_LIMITS } from '../../shared/research'
import { plainText } from '../assist/kit'

export const NAME = '[name]'
export const CONTACT = '[contact]'
export const LINK = '[link]'
export const DATE = '[date]'
export const PLACE = '[address]'

const L = '\\p{L}'
const WORD = `[${L}\\p{N}_]`
const BEFORE = `(?<!${WORD})`
const AFTER = `(?!${WORD})`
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
const MANY = new RegExp(`${BEFORE}${KIN_MANY}${AFTER}`, 'iu')

/** Words that stand where a name could and never are one: the closed classes, family roles, the calendar and a few proper nouns of childhood. */
const NOT_A_NAME = new Set((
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
function capitalsMean(line: string): boolean {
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

/**
 * Names a line gives away. `strict` trusts capital letters: only a capitalised word is a name, except directly after a naming word and except a
 * listed lower-case name directly after a possessive and a word for a child. Otherwise (a line whose capitals mean nothing) every word in a
 * name's place is reported, which is a suspicion and not a finding. With `doubtful`, a strict reading also collects the lower-case words that
 * stand where a child's name stands after "my son", are on no list and are not ordinary words: the caller cannot remove them and must not keep them.
 */
function namesIn(line: string, strict: boolean, doubtful?: string[]): string[] {
  const found: string[] = []
  const capitalElsewhere = (word: string): boolean => {
    const title = word[0]!.toLocaleUpperCase() + word.slice(1).toLocaleLowerCase()
    for (const match of line.matchAll(new RegExp(`${BEFORE}${title}${AFTER}`, 'gu'))) if (!sentenceStart(line, match.index)) return true
    return false
  }
  const ordinary = (word: string): boolean => word.length < 2 || NOT_A_NAME.has(word.toLocaleLowerCase()) || KIN_WORD.test(word)
  const takes = (word: string, anyCase = false): boolean => !ordinary(word) && (!strict || anyCase || isCapital(word))

  /** A month is a name directly after "my daughter" unless a day, a year or a span of months follows ("June 5", "June through August"). */
  const monthName = (token: Hit, mode: number, many: boolean): boolean =>
    mode >= 1 && !many && isCapital(token.name) && MONTH_NAMES.has(token.name.toLocaleLowerCase()) &&
    !new RegExp(`^\\s*(?:the\\s+)?(?:\\d|${DAY_WORD}${AFTER})|^\\s+(?:through|thru|to|until|till)\\s`, 'iu').test(line.slice(token.end))
  const contraction = (token: Hit): boolean => /^['’](?:t|s|re|ve|ll|d|m)(?![\p{L}])/u.test(line.slice(token.end))
  const ordinaryAfterKin = (token: Hit): boolean => {
    const lower = token.name.toLocaleLowerCase()
    return ordinary(token.name) || ORDINARY_AFTER_KIN.has(lower) || /(?:ed|ing)$/u.test(lower) || contraction(token)
  }

  // A name, an optional second name, and for several children the rest of the list.
  // `mode` 0: only capitals count; 1: also a listed lower-case name (after a possessive and a word for a child); 2: also report an unlisted one.
  const list = (at: number, many: boolean, anyCase: boolean, mode = 0): void => {
    const names: Hit[] = []
    let next = at
    for (;;) {
      const token = tokenAt(line, next)
      if (!token) break
      const known = mode >= 1 && !isCapital(token.name) && listedGivenName(token.name) && !contraction(token)
      if (ordinary(token.name) && !known && !monthName(token, mode, many)) break
      names.push(token)
      const second = strict && isCapital(token.name) ? tokenAt(line, token.end + 1) : null
      if (second && line[token.end] === ' ' && isCapital(second.name) && !ordinary(second.name)) names.push(second)
      const rest = line.slice(names.at(-1)!.end)
      const link = SIBLING_LINK.exec(rest) ?? (many ? LIST_LINK.exec(rest) : null)
      if (!link) break
      next = names.at(-1)!.end + link[0].length
    }
    if (!strict || anyCase) return void found.push(...names.map((hit) => hit.name))
    // In a list beside capitalised names, a lower-case member is a name too; alone, it is one only when the line also writes it with a capital.
    const lastCapital = names.findLastIndex((hit) => isCapital(hit.name))
    const taken = new Set<Hit>()
    if (lastCapital >= 0) names.slice(0, lastCapital + 1).forEach((hit) => taken.add(hit))
    else if (names[0] && capitalElsewhere(names[0].name)) taken.add(names[0])
    // What follows a possessive and a word for a child in lower case is a name when the closed list knows it; when nothing knows it and it is not an
    // ordinary word of such a sentence, it is reported and never guessed.
    if (mode >= 1) {
      for (const hit of names) {
        if (taken.has(hit) || isCapital(hit.name)) continue
        if (listedGivenName(hit.name) && !contraction(hit)) taken.add(hit)
        else if (mode >= 2 && doubtful && !ordinaryAfterKin(hit)) doubtful.push(hit.name)
      }
    }
    found.push(...names.filter((hit) => taken.has(hit)).map((hit) => hit.name))
  }

  for (const match of line.matchAll(KIN_HEAD)) {
    const [whole, owner, kin, byOrder, tail] = match
    if (byOrder && !owner) continue
    const explicit = new RegExp(`${NAMING}\\s+(?:\\(\\s*)?$`, 'iu').test(tail ?? '')
    // Without trusted capitals only a single child after a possessive, or a naming word, is strong enough to suspect.
    const single = Boolean(owner && (byOrder || new RegExp(`^(?:.*\\s)?${KIN_ONE}$`, 'iu').test(kin ?? '')))
    if (!strict && !explicit && !single) continue
    list(match.index + whole.length, MANY.test(kin ?? ''), explicit, explicit || single ? 2 : owner ? 1 : 0)
  }
  for (const match of line.matchAll(NAMED_LATER)) list(match.index + match[0].length, MANY.test(match[0]), match[1]!.toLowerCase() !== 'called', 2)
  for (const match of line.matchAll(NAMED_DIRECT)) list(match.index + match[0].length, false, true, 2)
  for (const match of line.matchAll(SHORTHAND)) list(match.index + match[0].length, false, false, 2)
  for (const match of line.matchAll(APPOSITION)) {
    // "Honestly, my son hated it" opens a sentence the same way: there the apposition must close.
    if (takes(match[1]!) && (match[3] !== undefined || !sentenceStart(line, match.index))) found.push(match[1]!)
  }
  // "this year's birthday", "it turned 5" and "the venue is 5 years old" are too common to suspect a name in when capitals say nothing.
  for (const finder of strict ? [IS_MY_CHILD, POSSESSIVE, OCCASION_OF, TURNED, AGED_BESIDE, AGED_SAID] : [IS_MY_CHILD, AGED_BESIDE]) {
    for (const match of line.matchAll(finder)) if (takes(match[1]!)) found.push(match[1]!)
  }
  return found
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

function withoutNames(text: string, names: readonly string[]): string {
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

// ───────────── contacts ─────────────

const HOST_END = '(?:com|net|org|ee|me|io|co|ly|gg|link|bio|tv|app|page|site|us|uk|ca|au|ru|es|mx|info|shop|store|xyz|to|be|cc)'
const ADDRESS = /\b(?:[a-z][a-z0-9+.-]*:\/\/|www\.)[^\s<>"')\]]+/gi
const EMAIL = /[\p{L}\p{N}._%+-]+\s*(?:@|\(\s*at\s*\)|\[\s*at\s*\])\s*[\p{L}\p{N}-]+(?:\s*(?:\.|\(\s*dot\s*\)|\[\s*dot\s*\])\s*[\p{L}\p{N}-]+)+/giu
const SPELLED = '[\\p{L}\\p{N}_%+-]+'
const OBFUSCATED_EMAIL = new RegExp(`${SPELLED}(?:\\s+(?:dot|punto|точка)\\s+${SPELLED})*\\s+(?:at|arroba|собака)\\s+[\\p{L}\\p{N}-]+(?:\\s+(?:dot|punto|точка)\\s+[\\p{L}\\p{N}-]+)+`, 'giu')
/** An address without "https://": a host and a path ("instagram.com/jane", "linktr.ee/jane"). */
const BARE_LINK = new RegExp(`(?<![\\p{L}\\p{N}@./-])(?:[a-z0-9-]+\\.)+${HOST_END}\\/[^\\s<>"')\\]]+`, 'giu')
const HANDLE = new RegExp(`(?<![${L}\\p{N}_/@.])(?:@[${L}\\p{N}_.-]+|\\/?u\\/[${L}\\p{N}_-]+)`, 'gu')
const PLATFORM =
  '(?:Instagram|Insta|IG|Facebook|FB|Messenger|Telegram|TG|WhatsApp|Snapchat|Snap|TikTok|Discord|Twitter|Kik|Venmo|Cash\\s?App|Zelle|PayPal|WeChat|Viber|Signal|Skype|LinkedIn|Threads|Reddit|' +
  'инстаграм[а-яё]*|инст[аеу]|телеграм[а-яё]*|телег[аеу]|тг|ватсап[а-яё]*|вотсап[а-яё]*|вайбер[а-яё]*|вк|вконтакте)'
const SHORT_PLATFORM = '(?:IG|Insta|TG|Snap|SC|FB|Kik|WA|тг|инста|вк)'
const HANDLE_KIND = '(?:handle|username|user\\s+name|account|profile|id|nick(?:name)?|ник|usuario|cuenta)'
const NICK = `@?[${L}\\p{N}_](?:[${L}\\p{N}_.-]*[${L}\\p{N}_])?(?:#\\d{4})?`
const STOP_HERE = `\\s*(?:$|[,.;:)!?]|\\s(?:or|and|y|o|и|или)${AFTER})`
const STOP = `(?=${STOP_HERE})`
/** The account name is the last word of its phrase: "tg: janedoe", not "Instagram: great for ads". */
const ENDS = new RegExp(`^${STOP_HERE}`, 'iu')
const MINE = '(?:my|our|mi|nuestr[oa]|мой|моя|мо[её]|наш[а]?)'
const REACH = '(?:DM|PM|message|msg|text|contact|find|reach|follow|add|write|ping|hmu|hit|call|email|e-mail|escr[ií]beme|cont[aá]ctame|b[uú]scame|s[ií]gueme|пиши(?:те)?|напиши(?:те)?|ищи(?:те)?)'

/** A word that reads as an account name by itself: it has a digit, an underscore, a dot inside, an "@" or a Discord number. */
const looksLikeHandle = (nick: string): boolean => /\p{L}/u.test(nick) && /[_\d@#]|\p{L}\.\p{L}/u.test(nick)
const plainWord = (nick: string): boolean => NOT_A_NAME.has(nick.toLocaleLowerCase())

const SOCIAL: [RegExp, (nick: string, stops: boolean) => boolean][] = [
  // "IG: jane_doe", "tg: janedoe", "Telegram username party_jane", "Instagram handle is jane"
  [new RegExp(`${BEFORE}${PLATFORM}(?:\\s+${HANDLE_KIND})?\\s*[:=]\\s*(${NICK})`, 'giu'), (nick, stops) => looksLikeHandle(nick) || (stops && !plainWord(nick))],
  [new RegExp(`${BEFORE}${PLATFORM}\\s+${HANDLE_KIND}\\s+(?:(?:is|es)\\s+)?(${NICK})`, 'giu'), (nick, stops) => looksLikeHandle(nick) || (stops && !plainWord(nick))],
  // "my insta is mia_mom22": a possessive says a contact is being given
  [new RegExp(`(?<=${BEFORE}${MINE}\\s+)${PLATFORM}(?:\\s+${HANDLE_KIND})?\\s+(?:(?:is|es|as)\\s+|[-–—]\\s*)?(${NICK})`, 'giu'), (nick, stops) => looksLikeHandle(nick) || (stops && !plainWord(nick))],
  // "find me on Instagram as jane.doe", "DM me on IG jane_doe"
  [new RegExp(`(?<=${BEFORE}${REACH}\\s+(?:(?:me|us)\\s+)?(?:on|via|in|at|through|en|por|в|на)\\s+)${PLATFORM}\\s+(?:as\\s+|at\\s+)(${NICK})`, 'giu'), (nick) => !plainWord(nick)],
  // "Discord jane#1234", "IG jane_doe": the word beside the platform is an account name by its form
  [new RegExp(`${BEFORE}${PLATFORM}\\s+(${NICK})`, 'giu'), (nick) => looksLikeHandle(nick)],
  // "DM me on Instagram partyplanner": the whole instruction is the contact
  [new RegExp(`${BEFORE}${REACH}\\s+(?:(?:me|us)\\s+)?(?:on|via|in|at|through|en|por|в|на)\\s+${PLATFORM}\\s*:?\\s+(${NICK})`, 'giu'), (nick, stops) => stops && !plainWord(nick)],
  // "snap me: coolmom", "insta me @jane"
  [new RegExp(`${BEFORE}(?:snap|insta|ig|kik|venmo|dm|pm|message|text|add|follow|find)\\s+(?:me|us)\\s*[:@]\\s*(${NICK})`, 'giu'),
    (nick, stops) => looksLikeHandle(nick) || (stops && !plainWord(nick) && !/^\d/.test(nick))],
  [new RegExp(`${BEFORE}(?:snap|insta|ig|kik|venmo|dm|pm|message|text|add|follow|find)\\s+(?:me|us)\\s+(?:at|on)\\s+(${NICK})`, 'giu'), (nick) => looksLikeHandle(nick)],
  // "ig janedoe" as a whole note or one item of a list
  [new RegExp(`(?<=^\\s*|[,;.(]\\s*|${BEFORE}(?:or|and|y|o|и|или)\\s+)${SHORT_PLATFORM}\\s+(${NICK})${STOP}`, 'giu'), (nick) => !plainWord(nick)],
  // "my handle: jane_mom", "our username is partymom"
  [new RegExp(`${BEFORE}${MINE}\\s+${HANDLE_KIND}\\s*(?:(?:is|es)\\s+|[:=]\\s*)(${NICK})`, 'giu'), (nick) => !plainWord(nick)]
]

function withoutSocial(text: string): string {
  let out = text
  for (const [pattern, accepts] of SOCIAL) {
    out = out.replace(pattern, (match: string, nick: string, at: number, whole: string) => (accepts(nick, ENDS.test(whole.slice(at + match.length))) ? CONTACT : match))
  }
  return out
}

// Complete conventional numbers are matched one by one before local or unusual forms.
const GROUPED_PHONE = /(?<![\p{L}\p{N}$€£₽#])(?:\+\d{1,3}[ .-]+)?(?:\(\d{3}\)|\d{3})[ .-]+\d{3}[ .-]+\d{4}(?![\p{L}\p{N}%])/gu
const PHONE = /(?<![\p{L}\p{N}$€£₽#])\+?\(?\d[\d\s().-]{5,}\d(?![\p{L}\p{N}%])/gu
const PHONE_WORD =
  '(?:call(?:ing)?|phones?|tel|telephone|text(?:ing)?|txt|cell|mobile|numbers?|whats\\s?app|viber|signal|contact|reach|ring|dial|fax|sms|ll[aá]m[a-zé]*|tel[eé]fono|m[oó]vil|celular|n[uú]mero|' +
  'тел|телефон[а-яё]*|звони(?:те)?|позвони(?:те)?|номер[а-яё]*|моб[а-яё.]*)'
/** A word for a telephone directly before the number: "call me on …", "number: …", "phones …, … and …". */
const PHONE_SAID = new RegExp(
  `(?:${BEFORE}${PHONE_WORD}|[#☎📞])[^\\p{L}\\p{N}\\[]*(?:(?:me|us|him|her|them|at|on|is|now|or|and|to|my|our|the|number|cell|phone|y|o|al|и|или|по|\\[contact\\]|[\\d().+-]+)[^\\p{L}\\p{N}\\[]+){0,8}$`, 'iu')
const PHONE_SAID_AFTER = new RegExp(`^\\s*(?:is|es|[-–—(])?\\s*(?:(?:my|our|mi|her|his|the)\\s+)?(?:cell|number|phone|mobile|whatsapp|tel[eé]fono|celular)${AFTER}`, 'iu')
const PRICE_BEFORE =
  /(?:[$€£₽~≈]|(?:paid|pay|pays|cost|costs|price|priced|prices|spent|spend|budget|for|about|around|approx|approximately|total|fee|fees|charged?|quoted?|over|under|pagu[eé]|pagamos|pag[oó]|cost[oó]|precio|presupuesto|за|стоил[а-яё]*|заплат[а-яё]*|цена|бюджет)(?:\s+(?:of|was|is|about|around|de|в))?\s*[:=]?)\s*$/iu
const PRICE_AFTER = /^\s*(?:[$€£₽]|usd|eur|gbp|cad|aud|rub|mxn|dollars?|bucks|pesos|euros?|pounds|руб[а-яё.]*|р\.|тыс[а-яё.]*|k\b|per\b|each\b|total\b|a\s+(?:kid|child|head|person|party)\b)/iu

/**
 * Several numbers written one after another ("5555-1234 5555-5678", "9123 4567 9123 4568") are matched as one run. No telephone number has more than
 * fifteen digits, so a longer run is cut at the gaps between its numbers, as evenly as the gaps allow, and each number is judged alone.
 */
function separateNumbers(run: string): string[] {
  const total = run.replace(/\D/g, '').length
  const wanted = Math.ceil(total / 15)
  const tokens = run.match(/\S+|\s+/g) ?? [run]
  if (wanted < 2 || tokens.length < 3) return [run]
  let seen = 0
  const digitsThrough = tokens.map((token) => (seen += token.replace(/\D/g, '').length))
  const cuts: number[] = []
  // The run starts and ends with a number, so the gaps are the tokens at odd places.
  for (let part = 1; part < wanted; part++) {
    const target = (total * part) / wanted
    let best = -1
    for (let at = 1; at < tokens.length - 1; at += 2) {
      if (at <= (cuts.at(-1) ?? 0)) continue
      if (best < 0 || Math.abs(digitsThrough[at - 1]! - target) < Math.abs(digitsThrough[best - 1]! - target)) best = at
    }
    if (best < 0) return [run]
    cuts.push(best)
  }
  const pieces: string[] = []
  let from = 0
  for (const cut of cuts) {
    pieces.push(tokens.slice(from, cut).join(''), tokens[cut]!)
    from = cut + 1
  }
  pieces.push(tokens.slice(from).join(''))
  return pieces
}

/** What one number is: a telephone number (the contact marker) or something that only looks like one (the number as it was). */
function numberOrContact(match: string, before: string, after: string, priceBefore = before): string {
  const digits = match.replace(/\D/g, '').length
  if (digits < 7 || digits > 15) return match
  const said = PHONE_SAID.test(before) || PHONE_SAID_AFTER.test(after)
  // Two groups of digits are as often a range ("1500-2000", "2019-2024") as a local number, and a long figure beside a word for money is a
  // price: either is a telephone number only when the text says so.
  const groups = match.match(/\d+/g) ?? []
  // Eight digits in two groups of four ("9123 4567") are a local number: nobody writes a price or a range that way, except as an ascending
  // range beside a word for money ("paid 1500 2000") or as two years.
  const pair = /^(\d{4})[ .](\d{4})$/.exec(match)
  const years = pair !== null && /^(?:19|20)\d{2}$/.test(pair[1]!) && /^(?:19|20)\d{2}$/.test(pair[2]!)
  const shaped = match.startsWith('+') || /\(\d+\)/.test(match) || groups.length >= 3 || groups.length === 1 || (pair !== null && !years)
  const priced = (PRICE_BEFORE.test(priceBefore) || PRICE_AFTER.test(after)) && (pair === null || Number(pair[1]) < Number(pair[2]))
  if (!said && (!shaped || priced)) return match
  // A bracket that only opens belongs to the sentence, not to the number.
  return match.startsWith('(') && !match.includes(')') ? `(${CONTACT}` : CONTACT
}

function withoutPhones(text: string): string {
  return text.replace(GROUPED_PHONE, CONTACT).replace(PHONE, (match, offset: number, original: string) => {
    // A piece that is still longer than a telephone number is cut again.
    const cut = (run: string): string[] => {
      const parts = separateNumbers(run)
      return parts.length === 1 ? parts : parts.flatMap((part) => (/^\s+$/.test(part) ? [part] : cut(part)))
    }
    const pieces = cut(match)
    const tail = original.slice(offset + match.length, offset + match.length + 32)
    const runBefore = original.slice(Math.max(0, offset - 80), offset)
    let before = runBefore
    let priceBefore = runBefore
    let out = ''
    pieces.forEach((piece, index) => {
      // A gap between two numbers is kept as it was; the numbers before a number are part of what stands before it. A list of prices beside one word
      // for money ("cost 1500 2000 2500 3000") stays a list: the word still counts for the next number while the numbers before it were kept.
      const gap = /^\s+$/.test(piece)
      const kept = gap ? piece : numberOrContact(piece, before, pieces.slice(index + 1).join('') + tail, priceBefore)
      out += kept
      before += kept
      if (!gap && kept !== piece) priceBefore = before
    })
    return out
  })
}

// ───────────── street addresses ─────────────

// House numbers and street names are personal data even in informal lower-case messages. A street word that is also an ordinary word ("way",
// "place", "drive") counts only when written with a capital, so "15 guests all the way" is not an address.
const STREET_TYPE = '(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Lane|Ln|Court|Ct|Way|Place|Pl|Terrace|Ter|Circle|Cir|Highway|Hwy|Parkway|Pkwy)'
const NOT_STREET = '(?:hours?|minutes?|seconds?|times?|days?|weeks?|months?|years?|kids?|children|people|guests?|miles?|km|meters?|stars?)'
const UNIT = `(?:,?\\s*(?:apt|apartment|suite|ste|unit|#)\\.?\\s*[${L}\\p{N}-]+)?`
const CITY_ZIP = `(?:,?\\s+(?:[${L}.]+,?\\s+){0,3}[A-Z]{2},?\\s+\\d{5}(?:-\\d{4})?(?!\\d))?`
const STREET = new RegExp(
  `${BEFORE}\\d{1,6}\\s+(?!${NOT_STREET}\\b)((?:(?:${L}[${L}\\p{N}'’.-]*|\\d+(?:st|nd|rd|th))\\s+){1,4})(${STREET_TYPE})${AFTER}\\.?${UNIT}${CITY_ZIP}`, 'giu')
const ALWAYS_A_WORD = /^(?:way|place|court|drive|lane|circle|terrace)$/
const OFTEN_A_WORD = /^(?:street|road|dr|ct|pl|ter|cir|ln)$/
/** A number, a street's name and the word for a street. "15 guests all the way" and "2 houses down the street" are not addresses. */
function isStreet(between: string, type: string): boolean {
  if (ALWAYS_A_WORD.test(type)) return false
  if (!OFTEN_A_WORD.test(type)) return true
  const names = between.trim().split(/\s+/)
  return names.length <= 2 && !names.some((word) => NOT_A_NAME.has(word.toLocaleLowerCase()) || /^(?:down|up|across|along|houses?|doors?|blocks?|cars?|visits?|trips?)$/i.test(word))
}
const PO_BOX = new RegExp(`${BEFORE}(?:P\\.?\\s?O\\.?\\s+Box|Post\\s+Office\\s+Box|Apartado(?:\\s+(?:postal|de\\s+correos))?|а\\/я|абонентский\\s+ящик)\\s*(?:#|№|n[oº°.]?\\s*)?\\d+`, 'giu')
const STREET_ES = new RegExp(
  `${BEFORE}(?:\\d{1,6}\\s+(?:calle|avenida|avda\\.|av\\.|carrera|paseo|camino)\\s+${L}[${L}\\p{N}.]*(?:\\s+(?:de\\s+|del\\s+|la\\s+)?\\p{Lu}[${L}\\p{N}.]*){0,2}|` +
  `(?:calle|avenida|avda\\.|av\\.|carrera|paseo|camino)\\s+[${L}\\p{N}. -]{2,40}?,?\\s*(?:n[oº°.]?\\s*|#\\s*)?\\d{1,6}(?:,?\\s*(?:piso|depto\\.|apartamento)\\s*[${L}\\p{N}-]+)?)`, 'giu')
const STREET_RU = new RegExp(
  `${BEFORE}(?:ул\\.|улиц[аеыу]|проспект[ае]?|пр-т|пр\\.|пер\\.|переул(?:ок|ке)|бульвар[ае]?|шоссе|набережн(?:ая|ой))\\s*[${L}\\p{N}. -]{2,40}?,?\\s*(?:(?:д\\.|дом)\\s*)?\\d+[${L}]?(?!\\d)(?:,?\\s*(?:кв\\.|квартира)\\s*\\d+)?`, 'giu')

// ───────────── dates ─────────────

const MONTH_EN = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
const MONTH_RU = '(?:январ[яь]|феврал[яь]|март[а]?|апрел[яь]|ма[яй]|июн[яь]|июл[яь]|август[а]?|сентябр[яь]|октябр[яь]|ноябр[яь]|декабр[яь])'
// Spanish months are written in full: their abbreviations ("ago", "set", "mar") are ordinary words in the other languages.
const MONTH_ES = '(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)'
const DAY_WORD =
  '(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|' +
  'twenty[- ](?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth)|thirtieth|thirty[- ]first)'
const NUMERIC_DATE = /(?<![\d./-])(?:\d{4}[./-]\d{1,2}[./-]\d{1,2}|\d{1,2}[./-]\d{1,2}[./-](?:\d{4}|\d{2}))(?![\d/-]|\.\d)/g
const DATE_SEP = '(?:\\s+|[-./])'
const DATE_YEAR = '(?:\\s*,?\\s+|[-./])\\d{4}(?!\\d)'
const WORDED_DATE = new RegExp(
  `${BEFORE}(?:${MONTH_EN}\\.?${DATE_SEP}(?:the\\s+)?(?:\\d{1,2}(?!\\d)(?:st|nd|rd|th)?|${DAY_WORD}${AFTER})(?:${DATE_YEAR})?|` +
  `(?:\\d{1,2}(?:st|nd|rd|th)?|${DAY_WORD})${DATE_SEP}(?:of\\s+)?${MONTH_EN}${AFTER}\\.?(?:${DATE_YEAR})?|` +
  `\\d{1,2}${DATE_SEP}(?:de\\s+)?${MONTH_ES}${AFTER}(?:(?:\\s+de\\s+|${DATE_SEP})\\d{4}(?!\\d))?|${MONTH_ES}${DATE_SEP}\\d{1,2}(?!\\d)(?:(?:\\s+de\\s+|${DATE_SEP})\\d{4}(?!\\d))?|` +
  `\\d{1,2}(?:-?го)?\\s+${MONTH_RU}${AFTER}(?:\\s+\\d{4}(?!\\d))?(?:\\s*(?:г\\.|года))?)`,
  'giu'
)
/** Where the text says a birthday follows. */
const BIRTH = '(?:born|birth\\s?days?|b-?days?|d\\.?o\\.?b\\.?|date\\s+of\\s+birth|due\\s+date|naci[oó]|nacid[oa]s?|cumplea[ñn]os|cumple|родил(?:ся|ась|ись)|день\\s+рождения|дн[её]м\\s+рождения)'
// "her 5th birthday party on the 2nd floor" and "3/4 of the kids" are not days of a month.
const NOT_A_DAY = `(?!\\s+(?:of\\s+(?:the|all|them|us|kids|children|guests)|floor|grade|graders?|time|place|year|birthday|bday|party|kid|child|son|daughter|one|row|guest|класс[а-яё]*|раз)${AFTER})`
const DAY_END = `(?=\\s*(?:$|[,.;!?)]|\\s+(?:of|and|but|so|de|y)${AFTER}))`
const BIRTH_DAY = new RegExp(
  `(${BEFORE}${BIRTH}${AFTER}(?:[^.!?\\n\\p{N}]|\\d{4}(?!\\d)|\\[date\\]){0,30}?)${BEFORE}(?<![$€£₽#])` +
  `(?:(?:the\\s+|el\\s+(?:d[ií]a\\s+)?)?\\d{1,2}(?:st|nd|rd|th|-?го)(?:\\s+числа)?${AFTER}${NOT_A_DAY}|(?:the|el(?:\\s+d[ií]a)?)\\s+\\d{1,2}${AFTER}(?![/.-]\\d)${NOT_A_DAY}|` +
  `(?<=(?:on|is|was|es|fue|[:=])\\s+(?:the\\s+)?)(?:the\\s+)?${DAY_WORD}${AFTER}${DAY_END}|\\d{1,2}[/.-]\\d{1,2}${AFTER}(?![/.-]\\d)${NOT_A_DAY}|\\d{1,2}\\s+числа)`, 'giu')

function withoutDates(text: string): string {
  let out = text.replace(NUMERIC_DATE, DATE).replace(WORDED_DATE, (match) => {
    // "may" in lower case is a verb far more often than a month ("all 12 may come"): it is a month only with an ordinal or a year beside it.
    if (/(?<![\p{L}])may(?![\p{L}])/u.test(match) && !/\d(?:st|nd|rd|th)|\d{4}|\bof\s+may/iu.test(match)) return match
    return DATE
  })
  for (let previous = ''; previous !== out;) {
    previous = out
    out = out.replace(BIRTH_DAY, (_match, lead: string) => `${lead}${DATE}`)
  }
  return out
}

// ───────────── the rules together ─────────────

export interface ScrubOptions {
  /** Names the reader of the source noticed. They are removed besides the ones the text gives away itself. */
  names?: readonly string[]
  /** Addresses that are the record's own source link: they stay readable in a diagnostic line. */
  keepLinks?: readonly string[]
}

/** The same text without contacts, exact dates, street addresses and children's names. It keeps its length bound to the caller. */
export function withoutPersonalData(text: string, options: ScrubOptions = {}): string {
  // A kept source link is set aside while the rules run: its digits are not a telephone number and it is not a contact.
  const kept = [...new Set(options.keepLinks ?? [])].filter((link) => link !== '')
  let out = text
  kept.forEach((link, index) => { out = out.split(link).join(`\uE000${String.fromCharCode(0xe100 + index)}\uE001`) })
  out = out.replace(EMAIL, CONTACT).replace(OBFUSCATED_EMAIL, CONTACT).replace(ADDRESS, LINK).replace(BARE_LINK, LINK)
  out = withoutSocial(out).replace(HANDLE, CONTACT)
  out = out.replace(STREET, (match: string, between: string, type: string) => (isStreet(between, type) ? PLACE : match)).replace(PO_BOX, PLACE).replace(STREET_RU, PLACE).replace(STREET_ES, PLACE)
  out = withoutPhones(withoutDates(out))
  out = withoutNames(out, [...(options.names ?? []), ...childNames(text)])
  kept.forEach((link, index) => { out = out.split(`\uE000${String.fromCharCode(0xe100 + index)}\uE001`).join(link) })
  return out
}

/** One plain line of a stranger's words, bounded and without personal data: the only form in which research keeps or shows them. */
export function scrubText(raw: unknown, max: number, options: ScrubOptions = {}): string {
  if (typeof raw !== 'string') return ''
  // Personal data is removed before the cut, so half of a contact never survives at the end of the line.
  return plainText(withoutPersonalData(plainText(raw, 20_000), options), max)
}

/**
 * One plain bounded line of what the owner wrote as their own plan: a decision, a next test, a correction of a conclusion, an assumption. It is
 * kept as typed (the telephone of a venue, the date of a test and a community's name are the plan), except the name of a child that the words
 * themselves identify ("my son Toby") or that a reader flagged.
 */
export function scrubOwnText(raw: unknown, max: number, options: Pick<ScrubOptions, 'names'> = {}): string {
  if (typeof raw !== 'string') return ''
  return plainText(withoutChildNames(plainText(raw, 20_000), options.names), max)
}

/** The same text without the names of children it identifies itself, and without the given ones. Nothing else is touched, not even its line breaks. */
export function withoutChildNames(text: string, names: readonly string[] = []): string {
  return withoutNames(text, [...names, ...childNames(text)])
}

const REMOVED = '\\[(?:contact|link|address)\\]'
const CONTACT_CUES = [
  new RegExp(`${BEFORE}${MINE}\\s+${PLATFORM}${AFTER}(?!\\s+(?:post|posts|feed|page|ads?|stories|story|reels?|group|groups)${AFTER})(?![^.!?\\n]{0,40}${REMOVED})`, 'iu'),
  new RegExp(`${BEFORE}${REACH}\\s+(?:me|us)\\s+(?:on|via|at|through|en|por)\\s+${PLATFORM}${AFTER}(?![^.!?\\n]{0,40}${REMOVED})`, 'iu'),
  new RegExp(`${BEFORE}(?:snap|insta|kik|venmo)\\s+(?:me|us)${AFTER}(?![^.!?\\n]{0,40}${REMOVED})`, 'iu'),
  new RegExp(`${BEFORE}${MINE}\\s+(?:number|phone|cell|mobile|e-?mail|address|${HANDLE_KIND}|n[uú]mero|tel[eé]fono|correo|direcci[oó]n|номер|телефон|адрес|почта)\\s*(?:is\\s+|es\\s+|[:=—-]\\s*)(?!\\s*${REMOVED})(?=\\S)`, 'iu'),
  new RegExp(`${BEFORE}(?:(?:we|i)\\s+live\\s+(?:at|on)|vivimos\\s+en|vivo\\s+en|жив[её]м\\s+на|живу\\s+на)\\s+(?=\\d|(?:calle|avenida|ул|улиц)${AFTER})`, 'iu'),
  new RegExp(`${BEFORE}[\\p{L}\\p{N}_.-]+\\s+(?:at|arroba)\\s+[\\p{L}\\p{N}-]+\\s+(?:dot|punto)\\s+${L}{2,}`, 'iu'),
  new RegExp(`(?<![\\p{L}\\p{N}@./-])(?:linktr\\.ee|instagram\\.com|facebook\\.com|fb\\.com|t\\.me|wa\\.me|tiktok\\.com|snapchat\\.com|discord\\.gg|vk\\.com)${AFTER}`, 'iu')
]
/** "insta: …" with nothing removed after it. Only in a stranger's own words: a reader's sentence may say "Instagram: used for ads". */
const LABEL_CUE = new RegExp(`(?<=^\\s*|[,;.(]\\s*|${BEFORE}(?:or|and|y|o|и|или)\\s+)${PLATFORM}\\s*[:=](?!\\s*${REMOVED})`, 'iu')
const BIRTH_CUE = new RegExp(
  `${BEFORE}(?:born(?:\\s+on)?|(?:birth\\s?day|b-?day|cumplea[ñn]os|cumple)\\s+(?:is|was|falls|es|fue)(?:\\s+on|\\s+el)?|d\\.?o\\.?b\\.?|date\\s+of\\s+birth|naci[oó](?:\\s+el)?|родил(?:ся|ась)|день\\s+рождения\\s*[-—:]?)` +
  `\\s*:?\\s+(?:(?:the|el|on|in)\\s+)?(?<![$€£₽#])\\d{1,2}(?!\\d|\\s*(?:years?|yrs?|yo|months?|weeks?|wks?|days?|hours?|lbs?|pounds?|oz|kg|am|pm|kids|children|guests|people|a[ñn]os|meses|semanas|лет|года?|месяц|недел)|[:%])`, 'iu')

/** Which stored part of a record a value is: a stranger's own words (`quote`, `title`) or what a reader wrote about them. */
export type KeptPart = 'quote' | 'title' | 'field'

/**
 * True when a value that has been through `scrubText` still announces personal data from which nothing could be removed with confidence: a
 * contact being given without a recognisable handle, a birthday with a day in a form the rules do not know, or, in a stranger's own words whose
 * capitals mean nothing, a word where a child's name stands. The caller blanks or refuses such a value instead of storing it.
 */
export function unresolvedCue(scrubbed: string, part: KeptPart): boolean {
  if (scrubbed === '') return false
  if (CONTACT_CUES.some((cue) => cue.test(scrubbed)) || BIRTH_CUE.test(scrubbed)) return true
  if (part === 'field') return false
  if (LABEL_CUE.test(scrubbed)) return true
  // What was removed is not a word of the sentence.
  const lines = scrubbed.replace(/\[(?:name|contact|link|address|date)\]/g, '§').split('\n')
  return lines.some((line) => {
    if (!capitalsMean(line)) return namesIn(line, false).length > 0
    // Capitals mean something here, and a lower-case word still stands where a child's name stands after "my son": no list knows it and it is not
    // an ordinary word of such a sentence ("my son zayden had fun"). Nothing can be removed with confidence, so the value is reported.
    const doubtful: string[] = []
    namesIn(line, true, doubtful)
    return doubtful.length > 0
  })
}

/** Keep only a marker in the generic reader. The research story already carries its one bounded quote. */
export function researchExcerpt(text: string): string {
  return text.trim() ? '[source text omitted]' : ''
}

/** A log line, a progress line or an error message of research work. */
export function scrubDiagnostic(text: unknown, options: ScrubOptions = {}): string {
  return scrubText(typeof text === 'string' ? text : String(text), EVIDENCE_LIMITS.diagnostic, options)
}

/** AI tasks that work on strangers' stories for a study carry this prefix; their progress lines and failures are scrubbed where every run is tracked. */
export const RESEARCH_TASK_PREFIX = 'research.'
export const isResearchTask = (label: string): boolean => label.startsWith(RESEARCH_TASK_PREFIX)

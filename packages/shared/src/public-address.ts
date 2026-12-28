import type { Job } from './jobs';

/** The fields of a job that every worker can read and that hold free text. */
export type PublicJobField = 'title' | 'description' | 'area';

const FULL_WORDS = new Map([
  ['no', 'number'], ['nr', 'number'], ['rd', 'road'], ['st', 'street'], ['str', 'street'], ['streets', 'street'],
  ['ave', 'avenue'], ['dr', 'drive'], ['ln', 'lane'], ['cl', 'close'], ['cres', 'crescent'], ['blvd', 'boulevard'], ['cnr', 'corner'],
]);
const STREETS = new Set([
  'road', 'street', 'avenue', 'drive', 'lane', 'close', 'crescent', 'boulevard', 'way', 'straat', 'weg', 'laan',
  'parade', 'terrace', 'square', 'circle', 'walk', 'highway',
]);
const LOTS = ['stand', 'erf', 'plot', 'farm'];
/** The words that may follow a house number: "house 12 at 8". */
const LINKS = 'in|on|at|off|with|near|next|opposite|behind|beside|across|past|after|before|between|from|until|is|has|needs|where|please|today|tomorrow';
/** "Clean the house 2 days a week", "no 12 hour shifts": any other word is counted, so this is not a house number. */
const COUNTED = new RegExp(String.raw`\b(?:house|number|no|nr|${LOTS.join('|')})\b(?=\W*\d{1,2}(?:-\d{1,2})?(?:\s?x\d|\s?(?:x|mm|cm|m|km|kg|am|pm|hrs?)\b|[.,]\d|[ -]+(?!(?:${LINKS})\b|(?:and|or|to|for|by)\b(?! \d))[a-z]{2}))`, 'g');

const isNumber = (word = '') => /^\d+$/.test(word);
const isStreet = (word = '') => STREETS.has(word);
/** A word that holds its number, see linesOf(): "flat~4", "ny+108", "zone_6". */
const isJoined = (word = '') => /[~+_]/.test(word);

/** Lower case, no accents, one sort of dash. */
const plainOf = (text: string) => text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2010-\u2015]/g, '-').toLowerCase();

/** Short forms written out, no signs or single letters: "12A Main Rd." gives "12 main road". */
function wordsOf(text: string) {
  const plain = plainOf(text)
    .replace(/(\d[a-z]?) ?- ?\d+/g, '$1') // "12-14 Main Road" is number 12
    .replace(/(straat|weg|laan)\b/g, ' $1')
    .replace(/\b(?:ground|first|second|third|\d+(?:st|nd|rd|th)) floor\b/g, ' ')
    // The number of a suburb is public, so it stays with its word: "Ext. 7", "Block H".
    .replace(/\bext(?:ension\b|\.)/g, 'ext ')
    .replace(/\b(ext|zone|section|phase|block|site)(?:[ -]+(?=(?:\d+[a-z]?|[a-z]{1,2})\b)|(?=\d))/g, '$1_');
  return (plain.match(/[a-z]+_(?:\d+|[a-z]+)|\d+(?:st|nd|rd|th)\b|\d+|[a-z]{2,}/g) ?? []).map((word) => FULL_WORDS.get(word) ?? word).join(' ');
}

/** "house number 12" is 12. */
const withoutLabels = (words: string) => words.replace(/\b(?:(?:house|number) )+(?=\d+(?: |$))/g, '');

/** The address in lines of words, without its postcode. Only house numbers stay separate numbers. */
function linesOf(text: string) {
  const split = (all: string) => all.split(' | ').map((line) => line.split(' '));
  const address = plainOf(text).replace(/[\s,]+south africa\W*$/, '');
  const lines = split(withoutLabels(address.split(/[,;\n]/).map(wordsOf).filter(Boolean).join(' | '))
    .replace(/\b(unit|flat|apartment|apt|suite|room|floor|shop) (?=\d+(?: |$))/g, '$1~'));
  const words = lines.flat();
  const before = words.at(-2);
  // "Gardens 8001", but not "House 1234", "1234B", "Stand 1234", "Zone 6, 2211" or "Main Road 1234".
  const hasPostcode = before && /\b\d{4}\W*$/.test(address) && !/\b(?:house|number) \d+$/.test(wordsOf(address)) && !LOTS.includes(before)
    && (words.slice(0, -1).some(isNumber) || !(isJoined(before) || (isStreet(before) && lines.at(-1)!.length > 1)));
  if (hasPostcode) lines.at(-1)!.pop();
  const join = (all: string, start: string, name: string) => LOTS.includes(name) ? all : `${start}${name}+`;
  return split(lines.filter((line) => line.length).map((line) => line.join(' ')).join(' | ')
    .replace(/((?:^| )\d+ (?:\| )?)([a-z]+) (?=\d+(?: |$))/g, join) // "12 NY 108"
    .replace(/(^| )([a-z]+) (?=\d+ (?:\| )?\d+(?: \||$))/g, join)); // "NY 108, 12"
}

/** The words before or after a number, up to the next number or unit. */
function beside(line: string[] = [], from: number, step: 1 | -1) {
  const words: string[] = [];
  for (let i = from + step; line[i] && !isNumber(line[i]); i += step) {
    if (line[i]!.includes('~') && words.length) break;
    if (step < 0 && !words.length && LOTS.includes(line[i]!)) break; // "stand 12" is for numbersOf()
    words.push(line[i]!);
    if (line[i]!.includes('~')) break;
  }
  return step < 0 ? words.reverse() : words;
}

/** Where the name of a street ends: after its first word such as "road". 0 when there is none. */
const streetEnd = (words: string[]) => words.findIndex((word, i) => i > 0 && isStreet(word)) + 1;

/** A number with the name beside it, in both orders. One word of a longer name is not enough: "12 main" also starts "12 main courses". */
function together(number: string, name: string[], after: boolean) {
  const nearest = after ? name[0] : name.at(-1);
  const one = isJoined(nearest) || (name.length === 1 && nearest!.length > 2); // not "at 12"
  return name.map((_word, i) => after ? name.slice(0, i + 1) : name.slice(i)).filter((part) => one || part.length > 1)
    .flatMap((part) => [`${number} ${part.join(' ')}`, `${part.join(' ')} ${number}`]);
}

/** What must stay private: the whole address, and each house number or unit with the name beside it. Without a house number, the street. */
function placesOf(lines: string[][]) {
  const words = lines.flat();
  const places = lines.flatMap((line, l) => line.flatMap((word, i) => {
    if (!isNumber(word) && !word.includes('~')) return [];
    let after = beside(line, i, 1);
    let before = streetEnd(after) ? [] : beside(line, i, -1);
    if (isStreet(before.at(-1))) after = [];
    // The name can stand on the line before or after: "Main Road, 12" and "12, Main Road".
    const alone = !after.length && !before.length;
    if (alone) before = beside(lines[l - 1], lines[l - 1]?.length ?? 0, -1);
    const next = beside(lines[l + 1], -1, 1);
    if (!after.length && !isStreet(before.at(-1)) && (alone || streetEnd(next))) after = next;
    return [...together(word, after, true), ...together(word, before, false)];
  }));
  if (words.length > 1 && words.some((word) => isNumber(word) || word.includes('~'))) places.push(words.join(' '));
  if (!words.some(isNumber)) {
    for (const line of lines) {
      const name = line.filter((word) => !word.includes('~'));
      const farm = name.indexOf('farm');
      const end = streetEnd(name) || (name[0] === 'corner' ? name.length : farm < 0 ? 0 : Math.max(2, farm + 1));
      if (end && name.length > 1) places.push(name.slice(0, end).join(' '));
    }
  }
  return places.map((place) => place.replace(/[~+_]/g, ' '));
}

/** "House 12" and "no. 12". A stand, erf, plot or farm counts when the address says so too. */
const numbersOf = (words: string[]) => words.flatMap((number, i) => !isNumber(number) ? []
  : ['house', 'number', ...LOTS.filter((lot) => lot === words[i - 1])].map((label) => `${label} ${number}`));

const contains = (words: string, places: string[]) => places.some((place) => ` ${words.replace(/_/g, ' ')} `.includes(` ${place} `));

/**
 * The first public field that repeats the private address of the job, or undefined.
 * It catches a copy typed by mistake, not an address that is reworded or disguised on purpose,
 * nor the name of a building without a number.
 */
export function addressInText(
  job: Pick<Job, 'title' | 'description' | 'address'> & { area?: string | null },
): PublicJobField | undefined {
  const lines = linesOf(job.address);
  const places = placesOf(lines);
  const numbers = numbersOf(lines.flat());
  return (['title', 'description', 'area'] as const).find((field) => {
    const text = plainOf(job[field] ?? '');
    return contains(withoutLabels(wordsOf(text)), places) || contains(wordsOf(text.replace(COUNTED, ' ')), numbers);
  });
}

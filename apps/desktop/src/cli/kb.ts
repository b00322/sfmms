import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './context';
import { CliError } from './output';

const ids = ['npc-perception', 'player-exposure', 'actions-toys', 'world-patrol', 'missions-systems',
  'game-mechanics', 'stages-and-design', 'v2-cookbook'];
const concepts = [
  '手铐|拘束|handcuff|handcuffs|restraint', '定时手铐|TimerHandcuff|HundcuffTimer',
  '开锁|钥匙|unlock|KeyHandcuff', '手部|手部可用性|CanUseHand|use hand', '开门|交互门|door|open door',
  '趴下|蹲伏|俯卧|crouch|IsCrouch|prone|lie down', '姿态|姿势|posture|stance', '裙子|裙摆|skirt',
  '臀部|露臀|hip|HipCrouch|buttocks', '外套|连帽衫|coat|hoodie|ClothesState', '走光|暴露|exposure|ExposedBodyParts',
  '振动器|跳蛋|vibrator|TitRotor|KuriRotor', '遥控器|remote control', '活塞|炮机|piston|PistonFuta|PistonAnal|PistonPussy',
  '眼罩|blindfold|EyeMask', '警戒|alert|suspicion', '发现|察觉|detect|detection|spotted',
  '异常度|strangeness|strange|CalcExposeStrange', '视线|视觉|line of sight|vision|PlayerSearcher',
  '遮挡|occlusion|raycast', '噪音|噪声|脚步声|noise|footsteps|TurnNoisyLevel',
  '听觉|hearing|auditory', '隔音|隔音区|声音传播|soundproof|SoundCancelArea',
  '更衣室|试衣间|试衣帘|changingroom|changing room|fitting room',
  '厕所|洗手间|toilet|restroom|bathroom', '上锁|锁门|lock', '藏身|躲藏|hide|hiding',
  '排尿|小便|urinate|urination|pee|IsPeeing', '尿意|水分|moisture|PlayerMoisture',
  '高潮|绝顶|orgasm|climax', '兴奋|arousal|PlayerEcstasy', '精神|精神力|mental|MentalManager',
  '失败|扣命|GameOver|failure', '主角公寓|Apart|Apartment', '便利店|Convenience|Konbini',
  '服装店|FashionShop|Fashion_shop', '住宅区|Residence', '购物中心|ShoppingMall|mall',
  '车站前|繁华街|StationFront', '公园|Park|MyPark', '高级公寓|豪宅|Mansion',
  '巡逻|patrol', '刷新|生成|spawn|respawn', '路点|waypoint', '无人机|drone',
  '评分|score|rating|RP', '等级|Rank', '技能|skill|passive', '昼夜|day night|daytime|nighttime',
  '传送|快速旅行|teleport|fast travel', '区域|Zone|area', '节点|node|checkpoint', '编排|workflow|orchestration',
  'V1|旧版|legacy', 'V2|新版', '字幕|subtitle', '短信|聊天|chat', '分支|branch',
].map(group => group.toLowerCase().split('|'));

const stop = new Set('的 了 吗 呢 能否 怎么 什么 如何 是否 请 一 个 和 与 或 在 是 有 为 the a an of and or to in is can how what does do i'.split(' '));
const normalize = (value: string) => value.normalize('NFKC').toLowerCase();

function tokens(value: string) {
  const result: string[] = [];
  const add = (word: string) => { if (word && !stop.has(word)) result.push(word); };
  for (const match of value.normalize('NFKC').matchAll(/[a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)*|\p{Script=Han}+/gu)) {
    const word = match[0];
    if (/^\p{Script=Han}/u.test(word)) {
      const chars = [...word];
      chars.forEach((char, index) => {
        add(char);
        if (chars[index + 1] && !stop.has(char) && !stop.has(chars[index + 1])) add(char + chars[index + 1]);
      });
    } else {
      add(word.toLowerCase());
      for (const part of new Set(word.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').toLowerCase().split(/[_. ]+/))) {
        if (part !== word.toLowerCase()) add(part);
      }
    }
  }
  return result;
}

function frequency(words: string[]) {
  const counts = new Map<string, number>();
  for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1);
  return counts;
}

type Section = { sectionId: string; docId: string; docTitle: string; headingPath: string; body: string; chars: number };
type Document = { docId: string; docTitle: string; body: string; sections: Section[] };
function load() {
  const directory = [join(root, 'skills/sfmms/references'), join(root, 'docs/skills/sfmms/references')]
    .find(path => existsSync(join(path, 'game-mechanics.md')));
  if (!directory) throw new CliError('Knowledge base directory is missing.');
  const docs: Document[] = ids.map(docId => {
    const body = readFileSync(join(directory, docId + '.md'), 'utf8').replace(/^\uFEFF/, '');
    const docTitle = /^# (.+)$/m.exec(body)?.[1].trim() ?? docId;
    const headings = [...body.matchAll(/^(?:([ \t]{0,3})(\x60{3,}|~{3,})[^\n]*|(#{2,3})[ \t]+(.+))$/gm)];
    let fence: string | undefined;
    const sectionsOnly = headings.filter(match => {
      if (match[2]) {
        if (!fence) fence = match[2];
        else if (match[2][0] === fence[0] && match[2].length >= fence.length &&
          match[0].trim() === match[2]) fence = undefined;
        return false;
      }
      return !fence;
    });
    let parent = '';
    const sections = sectionsOnly.map((heading, index) => {
      const title = heading[4].trim().replaceAll('\x60', '');
      if (heading[3].length === 2) parent = title;
      const headingPath = heading[3].length === 3 && parent ? parent + ' > ' + title : title;
      const bodyText = body.slice(heading.index, sectionsOnly[index + 1]?.index).trim();
      return { sectionId: docId + '#s' + String(index + 1).padStart(2, '0'), docId, docTitle,
        headingPath, body: bodyText, chars: bodyText.length };
    });
    return { docId, docTitle, body, sections };
  });
  return docs;
}

let docs: Document[] | undefined;
function documents() { return docs ??= load(); }
const outline = ({ body: _body, ...section }: Section) => section;
export function listKbDocs() {
  return documents().map(({ docId, docTitle, body, sections }) => ({ docId, docTitle, chars: body.length, sectionCount: sections.length }));
}
export function kbDocument(docId: string) {
  const doc = documents().find(item => item.docId === docId);
  if (!doc) throw new CliError('Unknown KB document: ' + docId);
  return doc;
}

function clip(body: string, budget: number) {
  if (body.length <= budget) return { body, truncated: false };
  const prefix = body.slice(0, budget);
  const paragraph = prefix.lastIndexOf('\n\n');
  const end = paragraph >= budget * 0.6 ? paragraph : prefix.length;
  return { body: prefix.slice(0, end).replace(/[\uD800-\uDBFF]$/, '').trimEnd(), truncated: true };
}

export function readKb(opts: { listDocs?: boolean; docId?: string; sectionIds?: string[]; outlineOnly?: boolean; maxChars?: number }) {
  if (opts.listDocs) return { docs: listKbDocs() };
  let budget = opts.maxChars ?? 8000;
  if (opts.sectionIds?.length) {
    return { sections: opts.sectionIds.map(id => {
      const section = kbDocument(id.split('#')[0]).sections.find(item => item.sectionId === id);
      if (!section) throw new CliError('Unknown KB section: ' + id);
      if (opts.outlineOnly) return outline(section);
      const excerpt = clip(section.body, budget);
      budget -= excerpt.body.length;
      return { ...outline(section), ...excerpt };
    }) };
  }
  if (!opts.docId) throw new CliError('Specify docId, sectionIds or listDocs.');
  const doc = kbDocument(opts.docId);
  return opts.outlineOnly ? { docId: doc.docId, docTitle: doc.docTitle, sections: doc.sections.map(outline) }
    : { docId: doc.docId, docTitle: doc.docTitle, chars: doc.body.length, ...clip(doc.body, budget) };
}

function contains(text: string, phrase: string) {
  if (/\p{Script=Han}/u.test(phrase)) return text.includes(phrase);
  let start = text.indexOf(phrase);
  while (start !== -1) {
    if (!/[a-z0-9_]/.test(text[start - 1] ?? '') &&
      !/[a-z0-9_]/.test(text[start + phrase.length] ?? '')) return true;
    start = text.indexOf(phrase, start + 1);
  }
  return false;
}

function buildIndex() {
  const df = new Map<string, number>();
  const rows = documents().flatMap(doc => doc.sections.map(section => {
    const text = normalize(section.body), heading = normalize(section.headingPath);
    const words = tokens(section.body);
    const counts = frequency(words);
    for (const term of counts.keys()) df.set(term, (df.get(term) ?? 0) + 1);
    return { section, text, heading, counts, titleTerms: new Set(tokens(section.headingPath)),
      identifiers: new Set([...section.body.matchAll(/\x60([\w.]+)\x60/g)].map(match => normalize(match[1]))),
      length: words.length };
  }));
  return { df, rows, average: rows.reduce((sum, row) => sum + row.length, 0) / rows.length };
}

let index: ReturnType<typeof buildIndex> | undefined;
export function searchKb(query: string, opts: { doc?: string; limit?: number; includeTop?: number; maxTopChars?: number } = {}) {
  if (opts.doc) kbDocument(opts.doc);
  const normalized = normalize(query).trim();
  const terms = new Set(tokens(query));
  const groups = concepts.filter(group => group.some(term => contains(normalized, term)));
  const words = new Map([...terms].map(term => [term, /^\p{Script=Han}$/u.test(term) ? 0.10 : 1]));
  for (const term of groups.flat().flatMap(tokens)) if (!words.has(term)) {
    words.set(term, /^\p{Script=Han}$/u.test(term) ? 0.025 : 0.24);
  }
  const { df, rows, average } = index ??= buildIndex();
  const scored = rows.filter(row => !opts.doc || row.section.docId === opts.doc).flatMap(row => {
    let bm25 = 0;
    for (const [term, weight] of words) {
      const tf = row.counts.get(term) ?? 0;
      if (!tf) continue;
      const n = df.get(term)!;
      const idf = Math.log1p((rows.length - n + 0.5) / (n + 0.5));
      bm25 += weight * idf * (tf * 2.2 / (tf + 1.2 * (0.25 + 0.75 * row.length / average))
        + (row.titleTerms.has(term) ? 1.5 : 0));
    }
    const covered = groups.filter(group => group.some(term => contains(row.text, term)));
    const title = covered.filter(group => group.some(term => contains(row.heading, term)));
    const exact = [...terms].filter(term => term.length > 3 && row.identifiers.has(term));
    const score = (bm25 + covered.length * 2.5 + title.length * 4 + exact.length * 5 +
      (normalized.length > 1 && contains(row.heading, normalized) ? 10 : 0)) *
      (1 + 0.30 * Math.max(0, covered.length - 1));
    return score > 0 ? [{ section: row.section, score }] : [];
  }).sort((a, b) => b.score - a.score || a.section.sectionId.localeCompare(b.section.sectionId));
  let budget = opts.maxTopChars ?? 3500;
  return { query, total: scored.length, results: scored.slice(0, opts.limit ?? 5).map(({ section, score }, rank) => {
    const result = { ...outline(section), score: Number(score.toFixed(3)) };
    if (rank >= (opts.includeTop ?? 1) || budget <= 0) {
      return { ...result, snippet: section.body.replace(/^#+[^\n]*\n/, '').trim().replace(/\s+/g, ' ').slice(0, 125) };
    }
    const excerpt = clip(section.body, budget);
    budget -= excerpt.body.length;
    return { ...result, ...excerpt };
  }) };
}


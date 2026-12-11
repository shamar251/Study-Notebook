import type { Block } from '@/lib/db';
import { fnv1a, parseImage, textToHtml, type ParsedImage } from './format';
import { sanitizeTag } from './deck';

export interface AnkiMedia extends ParsedImage {}

export interface AnkiCard {
  /** Stable key derived from block ids. Unchanged when the text is edited. */
  id: string;
  kind: 'basic' | 'sequence';
  noteId: string;
  noteTitle: string;
  whoBlockId: string;
  /** Block ids that make up the back of the card, in order. */
  backBlockIds: string[];
  /** HTML for the front field. */
  front: string;
  /** HTML for the back field. */
  back: string;
  media: AnkiMedia[];
  tags: string[];
  /** Signature of the card's content; changes whenever the front, back or media change. */
  hash: string;
}

type NoteLike = { id: string; title: string; blocks: Block[] };

/** A WHO block with `data.ankiExclude === true` produces no cards. */
export function isExcludedFromAnki(block: Block): boolean {
  return !!(block.data && typeof block.data === 'object' && (block.data as any).ankiExclude === true);
}

function directNeighbours(block: Block, all: Block[]): Block[] {
  const own = new Set(block.linkedBlockIds ?? []);
  return all.filter(b => b.id !== block.id && (own.has(b.id) || (b.linkedBlockIds ?? []).includes(block.id)));
}

/**
 * Chains of HOW blocks that start at a WHO block, following links in either direction.
 * Only maximal paths are returned, so WHO -> HOW1 -> HOW2 yields [HOW1, HOW2] and not [HOW1].
 */
function howPaths(who: Block, all: Block[]): Block[][] {
  const paths: Block[][] = [];
  const visited = new Set<string>([who.id]);

  function walk(current: Block, path: Block[]) {
    const next = directNeighbours(current, all).filter(b => b.type === 'how' && !visited.has(b.id));
    if (next.length === 0) {
      if (path.length > 0) paths.push([...path]);
      return;
    }
    for (const n of next) {
      visited.add(n.id);
      path.push(n);
      walk(n, path);
      path.pop();
      visited.delete(n.id);
    }
  }
  walk(who, []);
  return paths;
}

interface Rendered {
  html: string;
  media: AnkiMedia[];
}

/** Text plus (optionally) an attached image, as Anki HTML. Returns null when there is nothing to show. */
function renderBlock(block: Block, textOverride?: string): Rendered | null {
  const text = textToHtml(textOverride ?? block.content ?? '', block.math === true);
  const image = parseImage(block.image);
  if (!text && !image) return null;
  const parts: string[] = [];
  if (text) parts.push(text);
  if (image) parts.push(`<img src="${image.filename}">`);
  return { html: parts.join('<br>'), media: image ? [image] : [] };
}

/**
 * The statement a WHAT block should teach. True/false blocks hold a statement that may have
 * been altered to be false; in that case the original (true) wording is used, and the block is
 * skipped if it has none.
 */
function whatText(block: Block): string | undefined {
  const content = (block.content ?? '').trim();
  if (block.truthState === 'false') {
    const original = (block.originalContent ?? '').trim();
    return original || undefined;
  }
  return content || (block.image ? '' : undefined);
}

function dedupeMedia(media: AnkiMedia[]): AnkiMedia[] {
  const seen = new Set<string>();
  return media.filter(m => (seen.has(m.filename) ? false : (seen.add(m.filename), true)));
}

/**
 * Turn a note's blocks into Anki cards.
 *
 * - WHO + each directly linked WHAT -> one basic card (WHO on the front, WHAT on the back).
 * - WHO with a single HOW (no further chain) -> one basic card, like a WHAT.
 * - WHO with a chain of two or more HOWs -> one "sequence" card whose back is the ordered steps.
 *
 * Card ids come from block ids, so editing text updates the same card instead of duplicating it.
 */
export function blocksToCards(note: NoteLike): AnkiCard[] {
  const blocks = note.blocks ?? [];
  const order = new Map(blocks.map((b, i) => [b.id, i]));
  const byOrder = (a: Block, b: Block) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0);
  const tags = ['sophia', sanitizeTag(note.title)].filter(Boolean);

  const cards: AnkiCard[] = [];
  const usedIds = new Set<string>();

  function push(
    kind: AnkiCard['kind'],
    idBase: string,
    who: Block,
    backBlocks: Block[],
    front: Rendered,
    back: Rendered
  ) {
    let id = idBase;
    for (let n = 2; usedIds.has(id); n++) id = `${idBase}:${n}`;
    usedIds.add(id);
    const media = dedupeMedia([...front.media, ...back.media]);
    cards.push({
      id,
      kind,
      noteId: note.id,
      noteTitle: note.title,
      whoBlockId: who.id,
      backBlockIds: backBlocks.map(b => b.id),
      front: front.html,
      back: back.html,
      media,
      tags,
      hash: fnv1a(`${kind}\u0000${front.html}\u0000${back.html}\u0000${media.map(m => m.filename).join(',')}`),
    });
  }

  for (const who of blocks.filter(b => b.type === 'who').sort(byOrder)) {
    if (isExcludedFromAnki(who)) continue;
    const front = renderBlock(who);
    if (!front) continue;

    // WHAT answers
    for (const what of directNeighbours(who, blocks).filter(b => b.type === 'what').sort(byOrder)) {
      const text = whatText(what);
      if (text === undefined) continue;
      const back = renderBlock(what, text);
      if (!back) continue;
      push('basic', `${note.id}:${who.id}:${what.id}`, who, [what], front, back);
    }

    // HOW answers
    const paths = howPaths(who, blocks);
    for (const path of paths) {
      const steps = path
        .map(h => ({ block: h, rendered: renderBlock(h) }))
        .filter((s): s is { block: Block; rendered: Rendered } => s.rendered !== null);
      if (steps.length === 0) continue;

      if (steps.length === 1) {
        push('basic', `${note.id}:${who.id}:${steps[0].block.id}`, who, [steps[0].block], front, steps[0].rendered);
      } else {
        const html = `<ol>${steps.map(s => `<li>${s.rendered.html}</li>`).join('')}</ol>`;
        push(
          'sequence',
          `${note.id}:${who.id}:seq:${steps[0].block.id}`,
          who,
          steps.map(s => s.block),
          front,
          { html, media: steps.flatMap(s => s.rendered.media) }
        );
      }
    }
  }

  return cards;
}

/** Cards for several notes, in the order given. */
export function notesToCards(notes: NoteLike[]): AnkiCard[] {
  return notes.flatMap(blocksToCards);
}

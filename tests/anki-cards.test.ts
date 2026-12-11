import { blocksToCards, isExcludedFromAnki } from '@/lib/anki/cards';
import { textToHtml, parseImage, fnv1a } from '@/lib/anki/format';
import { deckNameForNote, sanitizeDeckPart, sanitizeTag } from '@/lib/anki/deck';

const now = new Date();
let n = 0;
function block(type: string, content: string, extra: Record<string, any> = {}): any {
  return { id: extra.id ?? `${type}${++n}`, type, content, createdAt: now, lastModified: now, sortOrder: n, ...extra };
}
const note = (blocks: any[], title = 'Ocean') => ({ id: 'note1', title, blocks });

describe('blocksToCards: WHO + WHAT', () => {
  it('makes one basic card per linked WHAT', () => {
    const w1 = block('what', 'Salt water', { id: 'w1' });
    const w2 = block('what', 'Covers 71% of Earth', { id: 'w2' });
    const who = block('who', 'Seawater', { id: 'who', linkedBlockIds: ['w1', 'w2'] });
    const cards = blocksToCards(note([who, w1, w2]));
    expect(cards.map(c => c.id)).toEqual(['note1:who:w1', 'note1:who:w2']);
    expect(cards[0]).toMatchObject({ kind: 'basic', front: 'Seawater', back: 'Salt water' });
    expect(cards[0].tags).toEqual(['sophia', 'Ocean']);
  });

  it('follows links stored on the WHAT block too', () => {
    const who = block('who', 'Lake vs Sea', { id: 'who' });
    const what = block('what', 'A lake is surrounded by land', { id: 'what', linkedBlockIds: ['who'] });
    expect(blocksToCards(note([who, what]))).toHaveLength(1);
  });

  it('skips WHO blocks with no answer, and empty WHATs', () => {
    const lonely = block('who', 'Nothing', { id: 'lonely' });
    const empty = block('what', '   ', { id: 'empty' });
    const who = block('who', 'Seawater', { id: 'who', linkedBlockIds: ['empty'] });
    expect(blocksToCards(note([lonely, who, empty]))).toEqual([]);
  });

  it('does not make cards from unlinked WHAT blocks', () => {
    expect(blocksToCards(note([block('who', 'A'), block('what', 'B')]))).toEqual([]);
  });

  it('keeps the same id when text is edited but changes the hash', () => {
    const make = (text: string) =>
      blocksToCards(note([block('who', 'Q', { id: 'who', linkedBlockIds: ['what'] }), block('what', text, { id: 'what' })]))[0];
    const a = make('first');
    const b = make('second');
    expect(a.id).toBe(b.id);
    expect(a.hash).not.toBe(b.hash);
    expect(make('first').hash).toBe(a.hash);
  });

  it('honours the exclude flag', () => {
    const what = block('what', 'B', { id: 'what' });
    const who = block('who', 'A', { id: 'who', linkedBlockIds: ['what'], data: { ankiExclude: true } });
    expect(isExcludedFromAnki(who)).toBe(true);
    expect(blocksToCards(note([who, what]))).toEqual([]);
  });

  it('orders cards by position in the note', () => {
    const w1 = block('what', 'one', { id: 'w1' });
    const w2 = block('what', 'two', { id: 'w2' });
    const a = block('who', 'A', { id: 'a', linkedBlockIds: ['w1'] });
    const b = block('who', 'B', { id: 'b', linkedBlockIds: ['w2'] });
    expect(blocksToCards(note([b, w2, a, w1])).map(c => c.front)).toEqual(['B', 'A']);
  });
});

describe('blocksToCards: true/false WHATs', () => {
  it('uses the content of a true statement', () => {
    const what = block('what', 'Seawater is salty', { id: 'what', truthState: 'true' });
    const who = block('who', 'Seawater', { id: 'who', linkedBlockIds: ['what'] });
    expect(blocksToCards(note([who, what]))[0].back).toBe('Seawater is salty');
  });

  it('uses the original wording for a false statement', () => {
    const what = block('what', 'Seawater is fresh', { id: 'what', truthState: 'false', originalContent: 'Seawater is salty' });
    const who = block('who', 'Seawater', { id: 'who', linkedBlockIds: ['what'] });
    expect(blocksToCards(note([who, what]))[0].back).toBe('Seawater is salty');
  });

  it('skips a false statement with no original wording', () => {
    const what = block('what', 'Seawater is fresh', { id: 'what', truthState: 'false' });
    const who = block('who', 'Seawater', { id: 'who', linkedBlockIds: ['what'] });
    expect(blocksToCards(note([who, what]))).toEqual([]);
  });
});

describe('blocksToCards: HOW', () => {
  it('treats a single HOW like a WHAT', () => {
    const how = block('how', 'Evaporate it', { id: 'how' });
    const who = block('who', 'Get salt', { id: 'who', linkedBlockIds: ['how'] });
    const cards = blocksToCards(note([who, how]));
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ kind: 'basic', back: 'Evaporate it', id: 'note1:who:how' });
  });

  it('turns a HOW chain into one ordered sequence card', () => {
    const h1 = block('how', 'Boil', { id: 'h1', linkedBlockIds: ['h2'] });
    const h2 = block('how', 'Condense', { id: 'h2', linkedBlockIds: ['h3'] });
    const h3 = block('how', 'Collect', { id: 'h3' });
    const who = block('who', 'Desalinate', { id: 'who', linkedBlockIds: ['h1'] });
    const cards = blocksToCards(note([who, h1, h2, h3]));
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      kind: 'sequence',
      id: 'note1:who:seq:h1',
      back: '<ol><li>Boil</li><li>Condense</li><li>Collect</li></ol>',
      backBlockIds: ['h1', 'h2', 'h3'],
    });
  });

  it('does not loop on circular links', () => {
    const h1 = block('how', 'A', { id: 'h1', linkedBlockIds: ['h2'] });
    const h2 = block('how', 'B', { id: 'h2', linkedBlockIds: ['h1'] });
    const who = block('who', 'Q', { id: 'who', linkedBlockIds: ['h1'] });
    expect(blocksToCards(note([who, h1, h2]))).toHaveLength(1);
  });

  it('collapses to a basic card when only one step has content', () => {
    const h1 = block('how', 'Only step', { id: 'h1', linkedBlockIds: ['h2'] });
    const h2 = block('how', '  ', { id: 'h2' });
    const who = block('who', 'Q', { id: 'who', linkedBlockIds: ['h1'] });
    expect(blocksToCards(note([who, h1, h2]))[0]).toMatchObject({ kind: 'basic', back: 'Only step' });
  });
});

describe('blocksToCards: content formatting', () => {
  it('escapes HTML and keeps line breaks', () => {
    const what = block('what', 'a < b\nand "c"', { id: 'what' });
    const who = block('who', '<b>bold</b>', { id: 'who', linkedBlockIds: ['what'] });
    const [card] = blocksToCards(note([who, what]));
    expect(card.front).toBe('&lt;b&gt;bold&lt;/b&gt;');
    expect(card.back).toBe('a &lt; b<br>and &quot;c&quot;');
  });

  it('wraps math blocks in Anki MathJax', () => {
    const what = block('what', '$x^2 + 1$', { id: 'what', math: true });
    const who = block('who', 'Quadratic', { id: 'who', linkedBlockIds: ['what'] });
    expect(blocksToCards(note([who, what]))[0].back).toBe('\\(x^2 + 1\\)');
  });

  it('attaches pasted images as media', () => {
    const png = 'iVBORw0KGgo=';
    const who = block('who', 'Cell', { id: 'who', linkedBlockIds: ['what'], image: `data:image/png;base64,${png}` });
    const what = block('what', 'Unit of life', { id: 'what' });
    const [card] = blocksToCards(note([who, what]));
    expect(card.media).toHaveLength(1);
    expect(card.media[0].data).toBe(png);
    expect(card.front).toBe(`Cell<br><img src="${card.media[0].filename}">`);
    expect(card.media[0].filename).toMatch(/^sophia-[0-9a-f]+\.png$/);
  });

  it('allows an image-only front or back', () => {
    const who = block('who', '', { id: 'who', linkedBlockIds: ['what'], image: 'https://example.com/a.jpeg' });
    const what = block('what', 'Answer', { id: 'what' });
    const [card] = blocksToCards(note([who, what]));
    expect(card.media[0]).toMatchObject({ url: 'https://example.com/a.jpeg' });
    expect(card.media[0].filename).toMatch(/\.jpg$/);
    expect(card.front).toMatch(/^<img src="sophia-/);
  });
});

describe('textToHtml', () => {
  it('converts inline and display math', () => {
    expect(textToHtml('area is $\\pi r^2$ here')).toBe('area is \\(\\pi r^2\\) here');
    expect(textToHtml('$$a<b$$')).toBe('\\[a&lt;b\\]');
  });
  it('leaves padded dollar signs alone', () => {
    expect(textToHtml('costs $5 and $6')).toBe('costs $5 and $6');
  });
  it('returns an empty string for blank text', () => {
    expect(textToHtml('   ')).toBe('');
  });
});

describe('parseImage', () => {
  it('rejects junk and gives equal images equal names', () => {
    expect(parseImage('not an image')).toBeNull();
    expect(parseImage(undefined)).toBeNull();
    const a = parseImage('data:image/jpeg;base64,AAAA');
    expect(a?.filename).toBe(parseImage('data:image/jpeg;base64,AAAA')?.filename);
    expect(a?.filename.endsWith('.jpg')).toBe(true);
    expect(fnv1a('a')).toBe(fnv1a('a'));
  });
});

describe('deck naming', () => {
  const folders = [
    { id: 'f1', name: '01-Books', parentId: null },
    { id: 'f2', name: '2 - Subjects', parentId: 'f1' },
  ];
  it('mirrors the folder path and appends the note title', () => {
    expect(deckNameForNote({ title: 'Eye Witness - Ocean', folderId: 'f2' }, folders)).toBe(
      'Sophia::01-Books::2 - Subjects::Eye Witness - Ocean'
    );
  });
  it('can stop at the folder', () => {
    expect(deckNameForNote({ title: 'X', folderId: 'f1' }, folders, { granularity: 'folder' })).toBe('Sophia::01-Books');
  });
  it('sanitises names and survives missing folders and cycles', () => {
    expect(sanitizeDeckPart('a::b "c"')).toBe('a-b c');
    expect(sanitizeDeckPart('   ')).toBe('Untitled');
    expect(deckNameForNote({ title: 'T', folderId: 'gone' }, folders)).toBe('Sophia::T');
    const loop = [{ id: 'a', name: 'A', parentId: 'b' }, { id: 'b', name: 'B', parentId: 'a' }];
    expect(deckNameForNote({ title: 'T', folderId: 'a' }, loop)).toBe('Sophia::B::A::T');
  });
  it('makes tags without spaces', () => {
    expect(sanitizeTag('Bank 2 - Comedy, Chaotic!')).toBe('Bank_2_-_Comedy_Chaotic');
  });
});

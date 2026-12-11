import { renderAnkiHtml } from '@/lib/anki/preview';

describe('renderAnkiHtml', () => {
  it('typesets inline and display math', () => {
    const html = renderAnkiHtml('area \\(\\pi r^2\\) and \\[a&lt;b\\]');
    expect(html).toContain('class="katex"');
    expect(html).toContain('katex-display');
    expect(html).not.toContain('\\(');
  });

  it('swaps image filenames for the real data', () => {
    const html = renderAnkiHtml('x<br><img src="sophia-1.png">', [{ filename: 'sophia-1.png', data: 'AAAA' }]);
    expect(html).toContain('src="data:image/png;base64,AAAA"');
  });

  it('uses remote urls and escapes quotes in them', () => {
    const html = renderAnkiHtml('<img src="sophia-2.jpg">', [{ filename: 'sophia-2.jpg', url: 'https://e.com/a"b.jpg' }]);
    expect(html).toContain('src="https://e.com/a%22b.jpg"');
  });

  it('leaves plain escaped text untouched', () => {
    expect(renderAnkiHtml('a &lt; b<br>c')).toBe('a &lt; b<br>c');
  });
});

// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { CodeLines } from './code-block';

const CODE = '{\n  "a": 1\n}';

describe('CodeLines lineAfter', () => {
  it('puts what it returns once, after that line’s last token, inside its row', () => {
    const html = renderToStaticMarkup(
      <CodeLines
        code={CODE}
        language="json"
        ariaLabel="x"
        lineAfter={(index) => (index === 1 ? <em>VALUE</em> : null)}
      />
    );

    expect(html.split('VALUE').length - 1).toBe(1);
    const rows = html.split('<span class="flex');

    expect(rows[2]).toMatch(/1<\/span><\/span><em>VALUE<\/em><\/span>/);
  });

  it('leaves the markup unchanged without it', () => {
    const plain = renderToStaticMarkup(<CodeLines code={CODE} language="json" ariaLabel="x" />);
    const none = renderToStaticMarkup(<CodeLines code={CODE} language="json" ariaLabel="x" lineAfter={() => null} />);

    expect(none).toBe(plain);
  });
});

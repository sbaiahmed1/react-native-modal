import { describe, expect, test } from 'vitest';

import { mdxToMarkdown } from '../markdown';

const ROOT = 'https://example.com/lib';
const convert = (body: string, data: Record<string, unknown> = {}) => mdxToMarkdown(body, data, ROOT);

describe('imports', () => {
  test('page imports go, also one over several lines', () => {
    const body = ["import A from './a';", 'import {', '  b,', "} from './b';", '', 'Text.'].join('\n');
    expect(convert(body)).toBe('Text.');
  });

  test('an import whose end it does not see throws instead of dropping the text below', () => {
    expect(() => convert("import A from './a'; // note\n\nText.\n\nIt's here'")).toThrow();
  });

  test('an import inside a code block stays', () => {
    const body = ['```tsx', "import { BlurView } from 'x';", '<BlurView rows={rows} />', '```'].join('\n');
    expect(convert(body)).toBe(body);
  });

  test('a code block that shows a shorter fence ends at its own fence', () => {
    const body = ['````md', '```tsx', '<BlurView />', '```', '````'].join('\n');
    expect(convert(body)).toBe(body);
  });
});

describe('tables', () => {
  test('props become a table, with the pipes of a type escaped', () => {
    const rows = [{ name: 'size', type: "'small' | number", default: '10', description: 'Sets the size.' }];
    expect(convert('<PropsTable rows={rows} />', { rows })).toBe(
      ['| Prop | Type | Default | Description |', '| --- | --- | --- | --- |', "| `size` | `'small' \\| number` | `10` | Sets the size. |"].join('\n')
    );
  });
});

describe('links', () => {
  test('a link to another page goes to its Markdown copy', () => {
    expect(convert('See [layout](/lib/docs/blur-view#layout).')).toBe('See [layout](https://example.com/lib/docs/blur-view.md#layout).');
  });

  test('other site links become absolute, and anchors and web links stay', () => {
    expect(convert('[a](/lib/media/a.mp4) [b](#layout) [c](https://example.org/x)')).toBe(
      '[a](https://example.com/lib/media/a.mp4) [b](#layout) [c](https://example.org/x)'
    );
  });
});

describe('content it cannot convert', () => {
  test.each(['<Callout title="x" />', 'Text with <Badge />.', '<div>', 'The {version} build.', '<PropsTable rows={missing} />'])('%s throws', (body) => {
    expect(() => convert(body)).toThrow();
  });

  test('JSX inside inline code is fine', () => {
    expect(convert('Wrap it in `<View style={{ flex: 1 }}>`.')).toBe('Wrap it in `<View style={{ flex: 1 }}>`.');
  });
});

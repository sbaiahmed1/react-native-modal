import { describe, expect, test } from 'vitest';

import { groupDocs, neighbours, sortDocs } from '../docs-order';

const doc = (id: string, group: string, order: number) => ({ id, data: { group, order } });
const DOCS = [
  doc('props', 'Reference', 3),
  doc('animations', 'Reference', 1),
  doc('scrollable-sheet', 'Guides', 2),
  doc('installation', 'Get started', 1),
  doc('quick-start', 'Get started', 2),
  doc('bottom-sheet', 'Guides', 1),
];

describe('sortDocs', () => {
  test('orders by group, then by order inside the group', () => {
    expect(sortDocs(DOCS).map((d) => d.id)).toEqual([
      'installation',
      'quick-start',
      'bottom-sheet',
      'scrollable-sheet',
      'animations',
      'props',
    ]);
  });
});

describe('groupDocs', () => {
  test('returns each group with its pages, in sidebar order, and skips empty groups', () => {
    const groups = groupDocs(DOCS.filter((d) => d.data.group !== 'Reference'));
    expect(groups.map((g) => g.group)).toEqual(['Get started', 'Guides']);
    expect(groups[1]!.docs.map((d) => d.id)).toEqual(['bottom-sheet', 'scrollable-sheet']);
  });
});

describe('neighbours', () => {
  test('previous and next follow the sidebar across groups', () => {
    expect(neighbours(DOCS, 'scrollable-sheet')).toMatchObject({ prev: { id: 'bottom-sheet' }, next: { id: 'animations' } });
  });

  test('the first page has no previous and the last no next', () => {
    expect(neighbours(DOCS, 'installation').prev).toBeUndefined();
    expect(neighbours(DOCS, 'props').next).toBeUndefined();
  });

  test('an unknown page has neither', () => {
    expect(neighbours(DOCS, 'nope')).toEqual({ prev: undefined, next: undefined });
  });
});

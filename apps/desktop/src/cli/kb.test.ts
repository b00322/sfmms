import { describe, expect, it } from 'vitest';
import { kbDocument, listKbDocs, readKb, searchKb } from './kb';

describe('knowledge base', () => {
  it('loads eight documents with unique, stable section IDs and heading paths', () => {
    const docs = listKbDocs();
    expect(docs).toHaveLength(8);
    const sections = docs.flatMap(({ docId }) => kbDocument(docId).sections);
    expect(new Set(sections.map(section => section.sectionId)).size).toBe(sections.length);
    expect(sections.every(section => section.chars === section.body.length && section.headingPath)).toBe(true);
    expect(kbDocument('actions-toys').sections[8].sectionId).toBe('actions-toys#s09');
    expect(kbDocument('actions-toys').sections[9].headingPath).toContain(' > ');
  });

  it.each([
    ['手铐 开门', 'actions-toys#s10', 1],
    ['handcuff door', 'game-mechanics#s05', 1],
    ['CanUseHand', 'actions-toys#s09', 1],
    ['裙子 趴下 走光', 'player-exposure#s08', 1],
    ['crouch hip', 'player-exposure#s08', 2],
    ['更衣室 藏身', 'world-patrol#s14', 1],
    ['changingroom', 'world-patrol#s14', 1],
    ['厕所 上锁', 'world-patrol#s14', 1],
    ['噪音 发现', 'npc-perception#s10', 1],
    ['SoundCancelArea', 'missions-systems#s14', 1],
  ])('retrieves %s by rank %i', (query, expected, top) => {
    expect(searchKb(query, { limit: top }).results.map(hit => hit.sectionId)).toContain(expected);
  });

  it('bounds inlined paragraphs across hits and keeps subsequent snippets short', () => {
    const { results } = searchKb('Noise 警戒', { includeTop: 2, maxTopChars: 200, limit: 4 });
    expect(results).toHaveLength(4);
    expect(results[0]).toMatchObject({ truncated: true });
    expect(results.reduce((sum, hit) => sum + ('body' in hit ? hit.body.length : 0), 0)).toBeLessThanOrEqual(200);
    expect(results.slice(2).every(hit => 'snippet' in hit && hit.snippet.length <= 125)).toBe(true);
    expect(searchKb('CanUseHand', { doc: 'actions-toys', includeTop: 0 }).results.every(hit =>
      hit.docId === 'actions-toys' && !('body' in hit))).toBe(true);
  });

  it('handles batch budgets, outlines and missing document or section IDs', () => {
    const sectionIds = ['actions-toys#s09', 'world-patrol#s14'];
    const result = readKb({ sectionIds, maxChars: 120 });
    expect(result.sections?.map(section => section.sectionId)).toEqual(sectionIds);
    expect(result.sections?.reduce((sum, section) => sum + ('body' in section ? String(section.body).length : 0), 0))
      .toBeLessThanOrEqual(120);
    expect(readKb({ docId: 'actions-toys', outlineOnly: true }).sections?.every(section => !('body' in section))).toBe(true);
    expect(() => readKb({ docId: '../other' })).toThrow('Unknown KB document');
    expect(() => readKb({ sectionIds: ['actions-toys#s99'] })).toThrow('Unknown KB section');
    expect(searchKb('the 的 了').results).toEqual([]);
  });
});


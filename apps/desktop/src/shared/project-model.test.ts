import { expect, it } from 'vitest';
import type { ConditionBlock } from './contracts';
import { updateTravelDescription } from './project-model';

it('enables travel from its description and preserves the entered text', () => {
  expect(updateTravelDescription(undefined, ' 前往门口 ')).toEqual({ description: ' 前往门口 ' });
  expect(updateTravelDescription({ duration: 2 }, '继续')).toEqual({ duration: 2, description: '继续' });
});

it('clears a travel block with only empty or default configuration', () => {
  expect(updateTravelDescription({ description: '前往门口', condition: ' ', hidePanel: false,
    onComplete: [], extensions: {}, nextCheckpoint: null }, ' ')).toBeNull();
  expect(updateTravelDescription(null, '')).toBeNull();
});

it.each<ConditionBlock>([
  { condition: 'Naked' }, { failDescription: '返回' }, { duration: 0 }, { rp: 0 }, { rpPerSec: 0 },
  { reset: true }, { hidePanel: true }, { hideProgress: true }, { itemConditions: [{ type: 'Coat', zone: 'entry' }] },
  { onMetCondition: [{ type: 'collectItem' }] }, { onViolateCondition: [{ type: 'collectItem' }] },
  { onComplete: [{ type: 'collectItem' }] }, { nextCheckpoint: { selectorType: 'NextIndex' } }, { extensions: { custom: false } },
])('preserves meaningful travel configuration %j when clearing the description', config => {
  const block = { ...config, description: '前往门口' };
  expect(updateTravelDescription(block, '')).toEqual(config);
  expect(block.description).toBe('前往门口');
});

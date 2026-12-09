import { expect, it } from 'vitest';
import { moveActionIndices, removeSelectedActions, shiftSelectedActions } from './action-order';

const actions = ['a', 'b', 'c', 'd', 'e'];

it('moves a card or an ordered selection to an original insertion boundary', () => {
  expect(moveActionIndices(actions, [1], 4)).toEqual({ items: ['a', 'c', 'd', 'b', 'e'], selected: [3] });
  expect(moveActionIndices(actions, [3, 1, 3, -1], 5)).toEqual({ items: ['a', 'c', 'e', 'b', 'd'], selected: [3, 4] });
  expect(moveActionIndices(actions, [3, 1], 0)).toEqual({ items: ['b', 'd', 'a', 'c', 'e'], selected: [0, 1] });
  expect(moveActionIndices(actions, [1], 2)).toEqual({ items: actions, selected: [1] });
});

it('shifts all selected cards one position and stops the group at either boundary', () => {
  expect(shiftSelectedActions(actions, [1, 3], -1)).toEqual({ items: ['b', 'a', 'd', 'c', 'e'], selected: [0, 2] });
  expect(shiftSelectedActions(actions, [1, 2], 1)).toEqual({ items: ['a', 'd', 'b', 'c', 'e'], selected: [2, 3] });
  expect(shiftSelectedActions(actions, [0, 2], -1)).toEqual({ items: actions, selected: [0, 2] });
  expect(shiftSelectedActions(actions, [0, 4], 1)).toEqual({ items: actions, selected: [0, 4] });
});

it('deletes only the selected indices without mutating the source', () => {
  expect(removeSelectedActions(actions, [3, 1, 3, 6])).toEqual(['a', 'c', 'e']);
  expect(actions).toEqual(['a', 'b', 'c', 'd', 'e']);
});

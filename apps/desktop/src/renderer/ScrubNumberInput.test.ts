import { expect, it } from 'vitest';
import { acceptsProjectUndo, computeScrubValue } from './ScrubNumberInput';

it('adjusts values in both directions with fine and accelerated steps', () => {
  expect(computeScrubValue(1, -10, 0.01, {})).toBe(1.1);
  expect(computeScrubValue(1, 10, 0.01, {})).toBe(0.9);
  expect(computeScrubValue(1, -10, 0.01, { shiftKey: true })).toBe(1.01);
  expect(computeScrubValue(1, -10, 0.01, { altKey: true })).toBe(2);
  expect(computeScrubValue(1, -10, 0.01, { ctrlKey: true })).toBe(2);
});

it('clamps the range and keeps fractional precision without floating-point noise', () => {
  expect(computeScrubValue(0.03, 20, 0.01, {}, 0.01)).toBe(0.01);
  expect(computeScrubValue(0.99, -20, 0.01, {}, 0, 1)).toBe(1);
  expect(computeScrubValue(0.1, -2, 0.1, {})).toBe(0.3);
  expect(computeScrubValue(0.1, -7, 0.01, { shiftKey: true })).toBe(0.107);
});

it('routes undo through the project only outside editable controls or on a clean number field', () => {
  expect(acceptsProjectUndo(null)).toBe(true);
  const input = (ready: string) => ({
    matches: (selector: string) => selector === `input[data-undo-ready="${ready}"]`,
  }) as Element;
  expect(acceptsProjectUndo(input('true'))).toBe(true);
  expect(acceptsProjectUndo(input('false'))).toBe(false);
  expect(acceptsProjectUndo(input(''))).toBe(false);
});

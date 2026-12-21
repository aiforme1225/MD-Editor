import { describe, expect, it } from 'vitest';
import { SWIPE_CLOSE_DISTANCE, swipeCloses } from '../../src/ui/mobile';

describe('抽屜往外滑收起（F-UI-5）', () => {
  it('左側抽屜往左滑、右側抽屜往右滑夠遠才收起', () => {
    expect(swipeCloses(-SWIPE_CLOSE_DISTANCE, 0, 'left')).toBe(true);
    expect(swipeCloses(SWIPE_CLOSE_DISTANCE, 0, 'right')).toBe(true);
    expect(swipeCloses(-(SWIPE_CLOSE_DISTANCE - 1), 0, 'left')).toBe(false);
  });

  it('方向反了不收（往內滑）', () => {
    expect(swipeCloses(120, 0, 'left')).toBe(false);
    expect(swipeCloses(-120, 0, 'right')).toBe(false);
  });

  it('以上下為主的滑動是在捲動清單，不收', () => {
    expect(swipeCloses(-80, 100, 'left')).toBe(false);
    expect(swipeCloses(-80, 60, 'left')).toBe(false);
    expect(swipeCloses(-100, 40, 'left')).toBe(true);
  });
});

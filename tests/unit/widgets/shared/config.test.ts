import { describe, expect, test } from 'bun:test';

import { parseFollowSettings, parseGiftSettings } from '../../../../src/widgets/shared/config.ts';

describe('widget display settings', () => {
  test('follow settings default and parse query overrides', () => {
    expect(parseFollowSettings('')).toEqual({ visibleMs: 4000, enterMs: 400, exitMs: 400, showUniqueId: true });
    expect(parseFollowSettings('?duration=2000&handle=0')).toEqual({
      visibleMs: 2000,
      enterMs: 400,
      exitMs: 400,
      showUniqueId: false,
    });
    expect(parseFollowSettings('?duration=nope&enter=-5')).toEqual({
      visibleMs: 4000,
      enterMs: 400,
      exitMs: 400,
      showUniqueId: true,
    });
    expect(parseFollowSettings('?enter=250&exit=150')).toEqual({
      visibleMs: 4000,
      enterMs: 250,
      exitMs: 150,
      enterMsCustom: true,
      exitMsCustom: true,
      showUniqueId: true,
    });
  });

  test('gift settings default and parse query overrides', () => {
    expect(parseGiftSettings('')).toEqual({
      visibleMs: 5000,
      comboTimeoutMs: 3000,
      minimumDiamonds: 0,
      showImage: true,
      showDiamonds: true,
      showCount: true,
    });
    expect(parseGiftSettings('?minDiamonds=100&image=false&comboTimeout=1500')).toEqual({
      visibleMs: 5000,
      comboTimeoutMs: 1500,
      minimumDiamonds: 100,
      showImage: false,
      showDiamonds: true,
      showCount: true,
    });
  });
});

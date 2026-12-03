// SPDX-FileCopyrightText: 2026 Athan Espinoza
// SPDX-License-Identifier: SSPL-1.0 OR LicenseRef-Azkin-Commercial
import { NgZone } from '@angular/core';
import { ChartRunnersOverlay } from './chart-runners-overlay';

type WithMotionCheck = { prefersReducedMotion(): boolean };

describe('ChartRunnersOverlay y la preferencia de menos movimiento', () => {
  const zone = { runOutsideAngular: (fn: () => unknown) => fn() } as unknown as NgZone;
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as unknown as typeof window.matchMedia;
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  it('la respeta en una sesión normal', () => {
    const overlay = new ChartRunnersOverlay(zone) as unknown as WithMotionCheck;
    expect(overlay.prefersReducedMotion()).toBe(true);
  });

  it('la ignora en una sesión TV/Kiosko, para que los personajes se muevan en la pantalla de sala', () => {
    const overlay = new ChartRunnersOverlay(zone, () => true) as unknown as WithMotionCheck;
    expect(overlay.prefersReducedMotion()).toBe(false);
  });
});

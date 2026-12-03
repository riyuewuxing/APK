import { describe, expect, it } from 'vitest';
import { constrainChartTooltips } from './chartOptionEnhance';

describe('constrainChartTooltips', () => {
  it('enables confine by default and adds mobile max-width wrapping without mutating input', () => {
    const rawOption = {
      tooltip: {
        extraCssText: 'border-radius: 8px;',
      },
      series: [],
    };

    const mobileOption = constrainChartTooltips(rawOption, true) as {
      tooltip: { confine?: boolean; extraCssText?: string };
    };

    expect(rawOption.tooltip).not.toHaveProperty('confine');
    expect(mobileOption.tooltip.confine).toBe(true);
    expect(mobileOption.tooltip.extraCssText).toContain('max-width: min(252px, calc(100vw - 32px))');
    expect(mobileOption.tooltip.extraCssText).toContain('border-radius: 8px;');
  });

  it('respects explicit confine=false and explicit max-width on tooltip', () => {
    const rawOption = {
      tooltip: {
        confine: false,
        extraCssText: 'max-width: 180px;',
      },
    };

    const result = constrainChartTooltips(rawOption, true) as {
      tooltip: { confine?: boolean; extraCssText?: string };
    };

    expect(result.tooltip.confine).toBe(false);
    expect(result.tooltip.extraCssText).toBe('max-width: 180px;');
  });
});

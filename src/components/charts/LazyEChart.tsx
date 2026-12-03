import { lazy, Suspense, useContext, useMemo } from 'react';
import type { EChartsReactProps } from 'echarts-for-react';
import { Loading } from '@/components/common';
import { AppSettingsContext } from '@/contexts/appSettingsContext';
import { isMobileViewport, isNativeApp } from '@/platform/runtime';
import { scaleChartOptionFonts, constrainChartTooltips } from './chartOptionEnhance';

type LazyEChartProps = Omit<EChartsReactProps, 'echarts'>;

const ReactECharts = lazy(async () => {
  const [{ echarts }, coreModule] = await Promise.all([
    import('./echartsSetup'),
    import('echarts-for-react/lib/core'),
  ]);

  const EChartsReactCore = coreModule.default;
  const Component = (props: LazyEChartProps) => {
    const mobileOrNative = isNativeApp() || isMobileViewport();
    const clampedDpr =
      typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 2, 2.5) : 2;
    const opts = mobileOrNative
      ? { renderer: 'canvas' as const, devicePixelRatio: clampedDpr, ...props.opts }
      : props.opts;
    return <EChartsReactCore echarts={echarts} {...props} opts={opts} />;
  };
  return { default: Component };
});

export function LazyEChart(props: LazyEChartProps) {
  const settingsCtx = useContext(AppSettingsContext);
  const globalScale = settingsCtx?.settings.fontScale?.global ?? 1;
  const mobileOrNative = isNativeApp() || isMobileViewport();
  const scaledOption = useMemo(
    () =>
      constrainChartTooltips(
        scaleChartOptionFonts(props.option, globalScale),
        mobileOrNative,
      ),
    [props.option, globalScale, mobileOrNative],
  );
  return (
    <Suspense fallback={<Loading size="md" />}>
      <ReactECharts {...props} option={scaledOption} />
    </Suspense>
  );
}

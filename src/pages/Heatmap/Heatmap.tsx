/**
 * 热力图页面
 */

import { useState, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Grid3X3, Building2, Lightbulb, Star } from 'lucide-react';
import { Tabs, Loading } from '@/components/common';
import { usePolling, useTheme } from '@/hooks';
import { useBoardData, useAppSettings } from '@/contexts';
import { buildBoardRoute, getAllQuotesByCodes, getIndustryConstituents } from '@/services/sdk';
import { selectAllCodes, watchlistStore } from '@/services/watchlistStore';
import { formatPercent, formatAmount } from '@/utils/format';
import type { FullQuote } from 'stock-sdk';
import type { HeatmapConfig } from '@/types';
import { LazyEChart } from '@/components/charts/LazyEChart';
import { getChartColors, withAlpha, type ChartColors } from '@/components/charts/chartTheme';
import { resolveHeatmapControls } from './heatmapHelpers';
import {useThsHeatmap} from './useThsHeatmap';
import {ThsBoardDrilldown} from './ThsBoardDrilldown';
import styles from './Heatmap.module.css';

// 维度选项
const DIMENSION_OPTIONS = [
  { key: 'industry', label: '行业', icon: <Building2 size={14} /> },
  { key: 'concept', label: '概念', icon: <Lightbulb size={14} /> },
  // 暂时注释掉个股入口，待功能完善后启用
  // { key: 'stock', label: '个股', icon: <TrendingUp size={14} /> },
  { key: 'watchlist', label: '自选', icon: <Star size={14} /> },
];

const TOP_K_OPTIONS = [
  { key: '50', label: 'Top 50' },
  { key: '100', label: 'Top 100' },
  { key: '200', label: 'Top 200' },
];

interface HeatmapItem {
  changePercent?: number | null;
  turnoverRate?: number | null;
  volumeRatio?: number | null;
  totalMarketCap?: number | null;
  amount?: number | null;
  constituentCount?: number | null;
}

// 获取颜色值（根据 colorField 配置）
function getColorValue(item: HeatmapItem, field: HeatmapConfig['colorField']) {
  switch (field) {
    case 'turnoverRate':
      return item.turnoverRate ?? 0;
    case 'volumeRatio':
      return item.volumeRatio ?? 1;
    case 'changePercent':
    default:
      return item.changePercent ?? 0;
  }
}

// 获取大小值（根据 sizeField 配置；无总市值时平滑回退成交额/成分数）
function getSizeValue(item: HeatmapItem, field: HeatmapConfig['sizeField']) {
  const primary = field === 'amount' ? item.amount : item.totalMarketCap;
  if (typeof primary === 'number' && Number.isFinite(primary) && primary > 0) {
    return primary;
  }
  const fallback = item.amount ?? item.totalMarketCap ?? item.constituentCount ?? 1;
  return typeof fallback === 'number' && Number.isFinite(fallback) && fallback > 0
    ? fallback
    : 1;
}

// 根据值获取颜色
function getTileColor(
  value: number,
  field: HeatmapConfig['colorField'],
  colors: ChartColors,
  minAlpha: number
) {
  const alphaFor = (intensity: number) => minAlpha + intensity * (1 - minAlpha);

  // 对于涨跌幅，正负值有不同颜色
  if (field === 'changePercent') {
    if (value === 0) return colors.flat;
    const intensity = Math.min(Math.abs(value) / 10, 1);
    return withAlpha(value > 0 ? colors.rise : colors.fall, alphaFor(intensity));
  }

  // 对于换手率和量比，只使用单色渐变（值越大颜色越深）
  const maxValue = field === 'turnoverRate' ? 20 : 5; // 换手率最大20%，量比最大5
  return withAlpha(colors.rise, alphaFor(Math.min(value / maxValue, 1)));
}

export function Heatmap() {
  const navigate = useNavigate();
  const { settings, updateSettings, getRefreshInterval } = useAppSettings();
  const { theme, preset } = useTheme();

  // 使用共享的板块数据（优化：避免重复请求）
  const licensed=useThsHeatmap(settings.heatmapConfig.dimension);
  const { industryList:legacyIndustry, conceptList:legacyConcept, loading:legacyLoading, boardStatus } = useBoardData(!licensed.enabled);
  const industryList=licensed.enabled?licensed.rows:legacyIndustry;
  const conceptList=licensed.enabled?licensed.rows:legacyConcept;
  const boardLoading=licensed.enabled?licensed.loading:legacyLoading;
  const [drill,setDrill]=useState<{code:string;name:string;generation:number;kind:string}|null>(null);

  const config = settings.heatmapConfig;
  const colorMode = settings.colorMode;
  const activeBoardStatus = licensed.enabled?licensed.status:config.dimension === 'industry' || config.dimension === 'concept' ? boardStatus?.[config.dimension] : undefined;

  // tooltip 与瓦片同一套涨跌配色，跟随 colorMode 与 preset
  const chartColors = useMemo(
    () => getChartColors(theme, colorMode, preset),
    [theme, colorMode, preset]
  );
  const minAlpha = theme === 'light' ? 0.54 : 0.36;

  // 个股数据状态
  const [stockQuotes, setStockQuotes] = useState<FullQuote[]>([]);

  // 更新配置
  const updateConfig = (updates: Partial<HeatmapConfig>) => {
    updateSettings({
      heatmapConfig: {
        ...config,
        ...updates,
      },
    });
  };

  // 加载个股数据（只在自选或个股模式时调用）
  const fetchStockData = useCallback(async () => {
    if (config.dimension !== 'stock' && config.dimension !== 'watchlist') return;

    try {
      if (config.dimension === 'watchlist') {
        const codes = selectAllCodes(watchlistStore.getSnapshot());
        if (codes.length > 0) {
          const quotes = await getAllQuotesByCodes(codes.slice(0, config.topK));
          setStockQuotes(quotes);
        } else {
          setStockQuotes([]);
        }
      } else {
        // 个股模式：从行业板块的成分股中获取
        const allStocks: FullQuote[] = [];

        // 获取前3个行业的成分股
        const topIndustries = industryList.slice(0, 3);
        for (const industry of topIndustries) {
          try {
            const constituents = await getIndustryConstituents(industry.code);
            const stockCodes = constituents.slice(0, 10).map((c) => c.code);
            if (stockCodes.length > 0) {
              const quotes = await getAllQuotesByCodes(stockCodes);
              allStocks.push(...quotes);
            }
          } catch {
            console.error(`Failed to fetch constituents for ${industry.code}`);
          }
        }

        // 去重并限制数量
        const uniqueStocks = Array.from(
          new Map(allStocks.map((s) => [s.code, s])).values()
        ).slice(0, config.topK);

        setStockQuotes(uniqueStocks);
      }
    } catch (error) {
      console.error('Fetch stock data error:', error);
    }
  }, [config.dimension, config.topK, industryList]);

  const isStockDimension = config.dimension === 'stock' || config.dimension === 'watchlist';

  // 轮询个股数据（板块数据由全局 Context 管理，无需轮询）
  usePolling(fetchStockData, {
    interval: getRefreshInterval('heatmap'),
    enabled: !boardLoading && isStockDimension,
    refreshKey: `${config.dimension}:${config.topK}`,
  });

  // 兼容旧逻辑的 loading 状态
  const loading = boardLoading;

  // 板块列表仅提供涨跌幅与成交额真实字段，屏蔽无数据的换手率/量比/总市值假切换选项
  const {
    colorFieldOptions,
    sizeFieldOptions,
    effectiveColorField,
    effectiveSizeField,
  } = resolveHeatmapControls(config.dimension, config);

  // 构建 Treemap 数据
  const treemapData = useMemo(() => {
    const tileColor = (item: HeatmapItem) =>
      getTileColor(getColorValue(item, effectiveColorField), effectiveColorField, chartColors, minAlpha);

    if (config.dimension === 'industry') {
      return industryList.map((item) => ({
        name: item.name || '未知',
        value: getSizeValue(item, effectiveSizeField),
        code: item.code,
        changePercent: item.changePercent,
        turnoverRate: item.turnoverRate,
        riseCount: item.riseCount,
        fallCount: item.fallCount,
        leadingStock: item.leadingStock,
        leadingStockChangePercent: item.leadingStockChangePercent,
        itemStyle: {
          color: tileColor(item),
        },
      }));
    }

    if (config.dimension === 'concept') {
      return conceptList.map((item) => ({
        name: item.name || '未知',
        value: getSizeValue(item, effectiveSizeField),
        code: item.code,
        changePercent: item.changePercent,
        turnoverRate: item.turnoverRate,
        riseCount: item.riseCount,
        fallCount: item.fallCount,
        leadingStock: item.leadingStock,
        leadingStockChangePercent: item.leadingStockChangePercent,
        itemStyle: {
          color: tileColor(item),
        },
      }));
    }

    if (config.dimension === 'stock' || config.dimension === 'watchlist') {
      return stockQuotes.map((item) => ({
        name: item.name || '未知',
        value: getSizeValue(item, effectiveSizeField),
        code: item.code,
        changePercent: item.changePercent,
        price: item.price,
        amount: item.amount,
        turnoverRate: item.turnoverRate,
        itemStyle: {
          color: tileColor(item),
        },
      }));
    }

    return [];
  }, [
    config.dimension,
    industryList,
    conceptList,
    stockQuotes,
    effectiveColorField,
    effectiveSizeField,
    chartColors,
    minAlpha,
  ]);

  // Treemap 配置
  const chartOption = useMemo(() => {
    const {
      rise,
      fall,
      flat,
      bgCard,
      tooltipBg,
      borderPrimary,
      textPrimary,
      textTertiary,
      accent,
    } = chartColors;

    return {
      backgroundColor: 'transparent',
      tooltip: {
        backgroundColor: tooltipBg,
        borderColor: borderPrimary,
        borderWidth: 1,
        padding: [10, 14],
        textStyle: { color: textPrimary, fontSize: 12 },
        extraCssText:
          'backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); box-shadow: 0 10px 28px rgba(0,0,0,0.28); border-radius: 8px;',
        formatter: (params: { data: Record<string, unknown> }) => {
          const data = params.data;
          if (!data || !data.name) return '';

          let content = `<div style="font-weight:600;font-size:13px;margin-bottom:6px;color:${textPrimary};">${data.name}</div>`;

          if (data.changePercent !== undefined && data.changePercent !== null) {
            const changePercent = data.changePercent as number;
            const color = changePercent > 0 ? rise : changePercent < 0 ? fall : flat;
            content += `<div style="display:flex;justify-content:space-between;gap:16px;"><span style="color:${textTertiary}">涨跌幅</span><span style="color:${color};font-weight:500">${formatPercent(changePercent)}</span></div>`;
          }

          if (data.turnoverRate !== undefined && data.turnoverRate !== null) {
            content += `<div style="display:flex;justify-content:space-between;gap:16px;margin-top:2px;"><span style="color:${textTertiary}">换手率</span><span>${(data.turnoverRate as number).toFixed(2)}%</span></div>`;
          }

          if (data.leadingStock) {
            const leadingChange = data.leadingStockChangePercent as number | null;
            const leadingColor = leadingChange != null && leadingChange > 0 ? rise : leadingChange != null && leadingChange < 0 ? fall : flat;
            content += `<div style="margin-top:8px;padding-top:8px;border-top:1px solid ${borderPrimary};"><span style="color:${textTertiary};font-size:11px">领涨</span><div style="margin-top:2px;display:flex;justify-content:space-between;"><span>${data.leadingStock}</span><span style="color:${leadingColor}">${leadingChange != null ? formatPercent(leadingChange) : ''}</span></div></div>`;
          }

          if (data.riseCount !== undefined && data.riseCount !== null) {
            const riseCnt = Number(data.riseCount) || 0;
            const fallCnt = Number(data.fallCount) || 0;
            const totalCnt = Math.max(1, riseCnt + fallCnt);
            const riseRatio = Math.round((riseCnt / totalCnt) * 100);
            content += `<div style="margin-top:8px"><div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:3px"><span style="color:${rise}">涨 ${riseCnt}↑</span><span style="color:${fall}">跌 ${fallCnt}↓</span></div><div style="display:flex;height:4px;border-radius:3px;overflow:hidden;background:${borderPrimary}"><span style="width:${riseRatio}%;background:${rise}"></span><span style="width:${100 - riseRatio}%;background:${fall}"></span></div></div>`;
          }

          if (data.price !== undefined && data.price !== null) {
            content += `<div style="display:flex;justify-content:space-between;gap:16px;margin-top:2px;"><span style="color:${textTertiary}">现价</span><span>${(data.price as number).toFixed(2)}</span></div>`;
            if (data.amount !== undefined && data.amount !== null) {
              content += `<div style="display:flex;justify-content:space-between;gap:16px;margin-top:2px;"><span style="color:${textTertiary}">成交额</span><span>${formatAmount(data.amount as number)}</span></div>`;
            }
          }

          return content;
        },
      },
      series: [
        {
          type: 'treemap',
          left: 0,
          top: 0,
          right: 0,
          bottom: 0,
          roam: false,
          nodeClick: 'link',
          breadcrumb: { show: false },
          labelLayout: { hideOverlap: true },
          label: {
            show: true,
            position: 'inside',
            overflow: 'truncate',
            formatter: (params: { data: Record<string, unknown> }) => {
              const data = params.data;
              if (!data || !data.name) return '';
              const change = data.changePercent as number;
              const changeStr = change !== undefined && change !== null ? formatPercent(change) : '';
              const lead = data.leadingStock ? `\n{meta|领涨 ${data.leadingStock}}` : '';
              return `{name|${data.name}}\n{change|${changeStr}}${lead}`;
            },
            rich: {
              name: {
                fontSize: 13,
                lineHeight: 17,
                color: '#fff',
                fontWeight: 700,
                textShadowColor: 'rgba(0,0,0,0.55)',
                textShadowBlur: 3,
              },
              change: {
                fontSize: 12,
                lineHeight: 16,
                color: 'rgba(255,255,255,0.94)',
                fontWeight: 600,
                padding: [2, 0, 0, 0],
                textShadowColor: 'rgba(0,0,0,0.55)',
                textShadowBlur: 3,
              },
              meta: {
                fontSize: 10.5,
                lineHeight: 14,
                color: 'rgba(255,255,255,0.78)',
                padding: [2, 0, 0, 0],
                textShadowColor: 'rgba(0,0,0,0.5)',
                textShadowBlur: 2,
              },
            },
          },
          itemStyle: {
            borderColor: bgCard,
            borderWidth: 1,
            gapWidth: 2,
            borderRadius: 4,
          },
          emphasis: {
            itemStyle: {
              borderColor: accent,
              borderWidth: 2,
            },
            label: {
              show: true,
            },
          },
          levels: [
            {
              itemStyle: {
                borderColor: bgCard,
                borderWidth: 1,
                gapWidth: 2,
                borderRadius: 4,
              },
            },
          ],
          data: treemapData,
        },
      ],
    };
  }, [treemapData, chartColors]);

  // 点击处理
  const handleChartClick = (params: { data?: { code?: string; name?:string } }) => {
    const data = params.data;
    if (!data?.code) return;
    if(licensed.enabled){if(!data.code.startsWith('hithink_'+config.dimension+'_'))return;setDrill({code:data.code,name:data.name??data.code,generation:licensed.generation,kind:config.dimension});return;}

    if (config.dimension === 'industry') {
      navigate(buildBoardRoute('industry', data.code));
    } else if (config.dimension === 'concept') {
      navigate(buildBoardRoute('concept', data.code));
    } else {
      navigate(`/s/${data.code}`);
    }
  };

  if (loading) {
    return <Loading fullScreen text="加载热力图数据..." />;
  }

  return (
    <div className={styles.heatmap}>
      {/* 控制栏 */}
      <motion.div
        className={styles.controls}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.2 }}
      >
        <div className={styles.controlGroup}>
          <Tabs
            items={DIMENSION_OPTIONS}
            activeKey={config.dimension}
            onChange={(key) => updateConfig({ dimension: key as HeatmapConfig['dimension'] })}
            size="sm"
          />
        </div>

        <div className={styles.controlGroup}>
          <span className={styles.controlLabel}>颜色</span>
          <Tabs
            items={colorFieldOptions}
            activeKey={effectiveColorField}
            onChange={(key) => updateConfig({ colorField: key as HeatmapConfig['colorField'] })}
            size="sm"
          />
        </div>

        <div className={styles.controlGroup}>
          <span className={styles.controlLabel}>面积</span>
          <Tabs
            items={sizeFieldOptions}
            activeKey={effectiveSizeField}
            onChange={(key) => updateConfig({ sizeField: key as HeatmapConfig['sizeField'] })}
            size="sm"
          />
        </div>

        <div className={styles.controlGroup}>
          <button
            className={`${styles.colorModeBtn} ${colorMode === 'red-rise' ? styles.active : ''}`}
            onClick={() => updateSettings({ colorMode: colorMode === 'red-rise' ? 'green-rise' : 'red-rise' })}
          >
            {colorMode === 'red-rise' ? '红涨绿跌' : '绿涨红跌'}
          </button>
        </div>

        <div className={styles.controlGroup}>
          <span className={styles.controlLabel}>范围</span>
          <Tabs
            items={TOP_K_OPTIONS}
            activeKey={String(config.topK)}
            onChange={(key) => updateConfig({ topK: Number(key) })}
            size="sm"
          />
        </div>
      </motion.div>

      {/* 热力图 */}
      <div className={styles.chartCard}>
        {activeBoardStatus && (activeBoardStatus.receipt || activeBoardStatus.failed) && (
          <div data-testid="board-market-source" data-kind={config.dimension} data-source={activeBoardStatus.receipt?.source ?? "unavailable"} data-retrieved-at={activeBoardStatus.receipt?.retrievedAt ?? ""} role="status" style={{ padding: '6px 12px', fontSize: '12px', color: 'var(--text-secondary)' }}>
            {activeBoardStatus.receipt && (
              <span>{activeBoardStatus.receipt.provider==='hithink_finance' ? '同花顺官方 · 手机直连 · 有效板块 '+activeBoardStatus.receipt.displayedCount+'/'+activeBoardStatus.receipt.expectedCount+' · 行情可能延迟' : activeBoardStatus.receipt.source === 'mobile' ? '手机联网 · 行情可能延迟' : activeBoardStatus.receipt.source === 'snapshot' ? '离线快照 · 非实时' : '电脑转发 · 行情可能延迟'} · 获取时间 {new Date(activeBoardStatus.receipt.retrievedAt).toLocaleString()}</span>
            )}
            {activeBoardStatus.failed && <span> · {licensed.enabled?'本次刷新失败，行情暂不可用':'本次刷新失败，可能显示旧数据'}</span>}
          </div>
        )}
        <div className={styles.chartWrapper} data-testid="market-chart-frame" data-chart-key={config.dimension} data-chart-count={treemapData.length}>
          {treemapData.length > 0 ? (
            <LazyEChart
              option={chartOption}
              style={{ height: '100%', width: '100%' }}
              onEvents={{ click: handleChartClick }}
              notMerge
            />
          ) : (
            <div className={styles.emptyState}>
              <Grid3X3 size={48} strokeWidth={1} />
              <p>暂无数据</p>
            </div>
          )}
        </div>
      </div>

      {licensed.enabled&&drill?.generation===licensed.generation&&drill.kind===config.dimension&&<ThsBoardDrilldown key={drill.code+':'+drill.generation} code={drill.code} name={drill.name} generation={drill.generation} onClose={()=>setDrill(null)}/>}
      {/* 图例 */}
      <div className={styles.legend}>
        <div className={styles.legendBar}>
          <span className={styles.legendLabel}>跌</span>
          <div className={styles.legendGradient} />
          <span className={styles.legendLabel}>涨</span>
        </div>
      </div>
    </div>
  );
}

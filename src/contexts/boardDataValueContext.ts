import { createContext } from 'react';
import type { ConceptBoard, IndustryBoard } from 'stock-sdk';

import type { MarketReceipt } from '@/services/mobileMarketRouting';

export interface BoardDataContextValue {
  boardStatus?: Partial<Record<'industry' | 'concept', { receipt?: MarketReceipt; failed: boolean }>>;
  industryList: IndustryBoard[];
  conceptList: ConceptBoard[];
  loading: boolean;
  lastUpdated: number | null;
  refresh: () => Promise<void>;
  subscribe: () => () => void;
}

export const BoardDataContext = createContext<BoardDataContextValue | null>(null);

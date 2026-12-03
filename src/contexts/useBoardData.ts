import { useContext, useEffect } from 'react';
import { BoardDataContext } from './boardDataValueContext';

export function useBoardData(enabled=true) {
  const context = useContext(BoardDataContext);
  const subscribe = context?.subscribe;

  useEffect(() => enabled?subscribe?.():undefined, [subscribe,enabled]);

  if (!context) {
    throw new Error('useBoardData must be used within BoardDataProvider');
  }
  return context;
}

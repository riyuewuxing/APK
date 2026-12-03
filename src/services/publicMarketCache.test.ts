import { describe,expect,it,vi } from 'vitest';
import { clearPublicMarketSnapshots,getPublicMarketCacheStats } from './publicMarketCache';
describe('independent public market cache management',()=>{
  it('counts only explicit public market groups and leaves paired research cache untouched',()=>{
    const now=Date.now();
    const data=new Map<string,string>([
      ['public-market-v1:/api/market/boards/industry',JSON.stringify({retrievedAt:now-100,rows:[{code:'hangye_ZA01'}]})],
      ['independent-global-v1:us',JSON.stringify({fetchedAt:now,raw:[{s:'NASDAQ:TEST'}]})],
      ['independent-global-v1:hk','invalid'],
      ['independent-global-v1:eu',JSON.stringify({fetchedAt:now+1000000,raw:[{}]})],
      ['paired-research-fixture','keep'],
      ['independent-global-v1:unreviewed','keep'],
    ]);
    vi.stubGlobal('localStorage',{getItem:(k:string)=>data.get(k)??null,removeItem:(k:string)=>data.delete(k)});
    try{
      expect(getPublicMarketCacheStats()).toMatchObject({count:1,quarantinedCount:1,oldest:now-100,newest:now-100});
      clearPublicMarketSnapshots();
      expect(getPublicMarketCacheStats()).toEqual({count:0,approximateBytes:0,oldest:null,newest:null,quarantinedCount:0,stockCount:0,stockBytes:0,boardDetailCount:0,boardDetailBytes:0});
      expect(data.get('paired-research-fixture')).toBe('keep');
      expect(data.get('independent-global-v1:unreviewed')).toBe('keep');
    }finally{vi.unstubAllGlobals();}
  });
});

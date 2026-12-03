import { describe, it, expect, vi } from 'vitest';
import { fetchSinaBoardList, fetchSinaBoardConstituents } from './sinaBoardMarket';

const response = (s: string) => new Response(s);
describe('independent Sina public market', () => {
  it('maps source fields without inventing unavailable metrics or applying unit conversion twice', async () => {
    const mock = vi.fn(async () => response('var S_Finance_bankuai_industry = {"hangye_ZA01":"hangye_ZA01,农业,15,7.422,-0.038,-0.518,272244787,1765662768,sz002772,1.644,7.420,0.120,众兴菌业"}'));
    const [row] = await fetchSinaBoardList('industry', mock);
    expect(row).toMatchObject({name:'农业', changePercent:-0.518, amount:176566.2768, totalMarketCap:null, riseCount:null, constituentCount:15});
    expect(mock).toHaveBeenCalledWith('https://money.finance.sina.com.cn/q/view/newFLJK.php?param=industry', expect.objectContaining({credentials:'omit',redirect:'error'}));
  });
  it('rejects script and forged or missing numeric data', async () => {
    for (const s of ['alert(1);', 'var S_Finance_bankuai_class = {"gn_x":"gn_x,<b>x,1,1,1,,1,1,sz000001,1,1,1,x"}']) {
      await expect(fetchSinaBoardList('concept', async () => response(s))).rejects.toThrow();
    }
  });
  it('maps constituents and checks completeness', async () => {
    const row = {code:'600108',name:'亚盛集团',trade:'3.160',changepercent:0,pricechange:0,settlement:'3.160',open:'3.140',high:'3.210',low:'3.110',volume:37650630,amount:119184508,per:108.219,pb:1.421,mktcap:615225.178236,turnoverratio:1.93386};
    const get = async (input: RequestInfo | URL) => response(String(input).includes('Count') ? '"1"' : JSON.stringify([row]));
    expect((await fetchSinaBoardConstituents('hangye_ZA01',get))[0]).toMatchObject({code:'600108',volume:376506.3,amount:11918.4508,totalMarketCap:61.5225178236});
    await expect(fetchSinaBoardConstituents('hangye_ZA01',async input => response(String(input).includes('Count') ? '"2"' : JSON.stringify([row])))).rejects.toThrow('覆盖不完整');
  });
});

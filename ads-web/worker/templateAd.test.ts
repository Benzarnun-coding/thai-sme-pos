import assert from 'node:assert/strict';
import { test } from 'node:test';
import { templateAd } from './grokAds.ts';
import { sqliteD1 } from './sqliteD1.ts';

const ads = (id: string, campaign: string, name = 'โฆษณา') => JSON.stringify([{ ad_id: id, ad_name: name, campaign_name: campaign }]);

test('templateAd: skips a top post that is a (Grok) test ad, then falls back to another colour of the model (8 Dec, 801/3)', async () => {
  const { raw, d1 } = sqliteD1('CREATE TABLE meta_posts (code TEXT, active INTEGER, spend REAL, ads TEXT)');
  const ins = raw.prepare('INSERT INTO meta_posts VALUES (?, ?, ?, ?)');
  ins.run('801/3', 1, 5769, ads('g1', 'REV 801 ชุด#4 (Grok)', '801/3 ชุด#4 (Grok)'));
  ins.run('801/3', 1, 3041, ads('a2', 'โพสผี : 801 กระบอกยืด'));
  ins.run('801/1', 1, 9999, ads('b1', '801/1 3ตัว599'));
  assert.deepEqual(await templateAd(d1, '801/3'), { ad_id: 'a2', campaign_name: 'โพสผี : 801 กระบอกยืด' });
  raw.exec(`UPDATE meta_posts SET active = 0 WHERE ads LIKE '%a2%'`);
  assert.equal((await templateAd(d1, '801/3'))?.ad_id, 'b1');
  assert.equal(await templateAd(d1, 'Ni9-1'), null);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLE_POOLS } from '../public/sample-data.js';
import { scorePool, buildReport } from '../public/scoring.js';

test('resilient sample scores above fragile sample', () => {
  const resilient = scorePool(SAMPLE_POOLS.find((pool) => pool.id === 'sample-resilient'));
  const fragile = scorePool(SAMPLE_POOLS.find((pool) => pool.id === 'sample-fragile'));
  assert.ok(resilient.score > fragile.score);
  assert.equal(fragile.tone, 'fragile');
});

test('missing token info lowers confidence instead of fabricating safety data', () => {
  const pool = structuredClone(SAMPLE_POOLS[0]);
  pool.tokenInfo = null;
  const scored = scorePool(pool);
  assert.equal(scored.confidence, 80);
  assert.equal(scored.components.find((item) => item.key === 'holders').ratio, null);
  assert.equal(scored.components.find((item) => item.key === 'safety').ratio, null);
});

test('report is explicit that it is not a trading signal', () => {
  const pool = SAMPLE_POOLS[0];
  const report = buildReport(pool, scorePool(pool), 'SAMPLE MODE');
  assert.match(report, /not a trading signal/i);
  assert.match(report, /CoinGecko API/);
});

import { normalizePool, includedIndex } from '../public/normalize.js';

test('live-shaped null fields stay unavailable instead of becoming zero', () => {
  const item = {
    id: 'solana_pool', type: 'pool',
    attributes: {
      name: 'NEW / SOL', address: 'pool-address', pool_created_at: new Date().toISOString(),
      reserve_in_usd: '1500.5', fdv_usd: '2000', market_cap_usd: null,
      base_token_price_usd: '0.001', price_change_percentage: { h24: '1.2' },
      volume_usd: { h24: '100' },
      transactions: { h24: { buys: 3, sells: 2, buyers: 3, sellers: 2 } },
    },
    relationships: {
      base_token: { data: { id: 'solana_token', type: 'token' } },
      quote_token: { data: { id: 'solana_quote', type: 'token' } },
      dex: { data: { id: 'raydium', type: 'dex' } },
    },
  };
  const included = includedIndex([
    { id: 'solana_token', type: 'token', attributes: { address: 'token-address', name: 'New', symbol: 'NEW' } },
    { id: 'solana_quote', type: 'token', attributes: { address: 'quote-address', name: 'Wrapped SOL', symbol: 'SOL' } },
    { id: 'raydium', type: 'dex', attributes: { name: 'Raydium' } },
  ]);
  const pool = normalizePool(item, included);
  assert.equal(pool.marketCapUsd, null);
  assert.equal(pool.reserveUsd, 1500.5);
  pool.tokenInfo = {
    gt_score: 2.08, gt_verified: false, mint_authority: null, freeze_authority: null,
    is_honeypot: 'unknown', holders: { count: null, distribution_percentage: null },
  };
  const scored = scorePool(pool);
  assert.equal(scored.components.find((entry) => entry.key === 'holders').ratio, null);
  assert.match(scored.components.find((entry) => entry.key === 'safety').evidence, /mint authority: unknown/);
  assert.equal(scored.confidence, 90);
});

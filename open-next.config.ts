import { defineCloudflareConfig } from '@opennextjs/cloudflare';
import kvIncrementalCache from '@opennextjs/cloudflare/overrides/incremental-cache/kv-incremental-cache';
import r2IncrementalCache from '@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache';
import doQueue from '@opennextjs/cloudflare/overrides/queue/do-queue';
import d1NextTagCache from '@opennextjs/cloudflare/overrides/tag-cache/d1-next-tag-cache';

/**
 * Cloudflare (OpenNext) cache setup. Only used by `opennextjs-cloudflare build/deploy`; Netlify ignores it.
 *
 * Data cache (unstable_cache results, e.g. the product list):
 *   USE_R2 "0"/unset -> Workers KV (free, no card)
 *   USE_R2 "1"       -> R2 (needs R2 enabled on the account and the R2 block in wrangler.jsonc)
 * USE_R2 lives in wrangler.jsonc "vars". This file is re-evaluated inside the running Worker, so that
 * value decides. Setting USE_R2 as a Cloudflare *build* variable too makes the deploy-time cache pre-fill
 * target the same store; without it the pre-fill goes to KV, which is harmless here (all pages are dynamic).
 *
 * Tag cache (so admin edits show immediately): D1, strongly consistent, free, no card.
 * Queue (time-based revalidation of prerendered pages): Durable Object, nothing to create.
 */
const useR2 = process.env.USE_R2 === '1';

export default defineCloudflareConfig({
  incrementalCache: useR2 ? r2IncrementalCache : kvIncrementalCache,
  tagCache: d1NextTagCache,
  queue: doQueue,
});

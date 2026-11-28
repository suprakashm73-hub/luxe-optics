import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Row } from '@/lib/db/driver';

const rows: Row[] = [];
const driver = {
  list: vi.fn(async () => rows),
  append: vi.fn(async (_t: string, r: Row) => void rows.push(r)),
  update: vi.fn(async (_t: string, k: string, key: string, patch: Row) => {
    const hit = rows.find((r) => r[k] === key);
    if (!hit) return false;
    Object.assign(hit, patch);
    return true;
  }),
};

vi.mock('@/lib/db/driver', () => ({ getDriver: async () => driver, HEADERS: {} }));
vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn }));

import { createProduct, getProducts, updateProduct } from '@/lib/repo';

const input = {
  name: 'Original',
  type: 'Optical' as const,
  price: 300,
  color: 'Blue',
  badge: 'NEW IN',
  desc: 'desc',
  ageGroup: 'Adult' as const,
  frameSize: 'M (49–52 mm)' as const,
  images: ['https://a.com/1.jpg'],
};

describe('updateProduct', () => {
  beforeEach(() => {
    rows.length = 0;
  });

  it('updates fields on an existing product and keeps id/active', async () => {
    const id = await createProduct(input);
    const ok = await updateProduct(id, { ...input, name: 'Renamed', price: 450, images: ['https://b.com/1.jpg', 'https://b.com/2.jpg'] });
    expect(ok).toBe(true);
    const [p] = await getProducts();
    expect(p).toMatchObject({ id, name: 'Renamed', price: 450, images: ['https://b.com/1.jpg', 'https://b.com/2.jpg'] });
    expect(rows[0].active).toBe('TRUE');
  });

  it('returns false for an unknown product id', async () => {
    expect(await updateProduct('missing', input)).toBe(false);
  });
});

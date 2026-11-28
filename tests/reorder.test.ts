import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Row } from '@/lib/db/driver';
import type { Product } from '@/lib/types';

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
  updateMany: vi.fn(async (_t: string, k: string, patches: Record<string, Row>) => {
    let n = 0;
    for (const r of rows) if (patches[r[k]]) (Object.assign(r, patches[r[k]]), n++);
    return n;
  }),
};

vi.mock('@/lib/db/driver', () => ({ getDriver: async () => driver, HEADERS: {} }));
vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn }));
// The list component imports server actions; stub them so only the pure helper is exercised.
vi.mock('@/app/actions/admin', () => ({ deleteProduct: vi.fn(), saveProductOrder: vi.fn() }));
vi.mock('@/components/admin-forms', () => ({ EditProductForm: () => null }));

import { archiveProduct, createProduct, getProducts, reorderProducts } from '@/lib/repo';
import { moveById } from '@/components/admin-product-list';
import { reorderSchema } from '@/lib/validation';

const make = (name: string): Omit<Product, 'id'> => ({
  name,
  type: 'Optical',
  price: 100,
  color: 'Black',
  badge: '',
  desc: '',
  ageGroup: 'Adult',
  frameSize: 'M (49–52 mm)',
  images: [`https://res.cloudinary.com/demo/image/upload/${name}.jpg`],
});

const names = async () => (await getProducts()).map((p) => p.name);

beforeEach(() => {
  rows.length = 0;
});

describe('reorderProducts', () => {
  it('shows products in sheet order until someone reorders them', async () => {
    for (const n of ['A', 'B', 'C']) await createProduct(make(n));
    expect(await names()).toEqual(['A', 'B', 'C']);
  });

  it('saves a new order that the shop then uses', async () => {
    const [a, b, c] = [await createProduct(make('A')), await createProduct(make('B')), await createProduct(make('C'))];
    await reorderProducts([c, a, b]);
    expect(await names()).toEqual(['C', 'A', 'B']);
  });

  it('keeps each product\'s own images after reordering', async () => {
    const [a, b] = [await createProduct(make('A')), await createProduct(make('B'))];
    await reorderProducts([b, a]);
    for (const p of await getProducts()) expect(p.images).toEqual([`https://res.cloudinary.com/demo/image/upload/${p.name}.jpg`]);
  });

  it('puts products added after a reorder at the end', async () => {
    const [a, b] = [await createProduct(make('A')), await createProduct(make('B'))];
    await reorderProducts([b, a]);
    await createProduct(make('New'));
    expect(await names()).toEqual(['B', 'A', 'New']);
  });

  it('ignores unknown ids and leaves archived products hidden', async () => {
    const [a, b, c] = [await createProduct(make('A')), await createProduct(make('B')), await createProduct(make('C'))];
    await archiveProduct(b);
    const changed = await reorderProducts(['nope', c, b, a]);
    expect(changed).toBe(3);
    expect(await names()).toEqual(['C', 'A']);
  });

  it('treats a garbage sort value as "not ordered yet"', async () => {
    const [a, b] = [await createProduct(make('A')), await createProduct(make('B'))];
    await reorderProducts([b, a]);
    rows.find((r) => r.id === b)!.sort = 'oops';
    expect(await names()).toEqual(['A', 'B']);
  });
});

describe('moveById (drag helper)', () => {
  const list = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
  const ids = (l: { id: string }[]) => l.map((x) => x.id).join('');

  it('moves an item down', () => expect(ids(moveById(list, 'a', 'c'))).toBe('bcad'));
  it('moves an item up', () => expect(ids(moveById(list, 'd', 'b'))).toBe('adbc'));
  it('returns the same list for a no-op or unknown id', () => {
    expect(moveById(list, 'b', 'b')).toBe(list);
    expect(moveById(list, 'x', 'b')).toBe(list);
  });
  it('does not mutate the original list', () => {
    moveById(list, 'a', 'd');
    expect(ids(list)).toBe('abcd');
  });
});

describe('reorderSchema', () => {
  it('accepts a list of unique ids', () => expect(reorderSchema.safeParse(['p1', 'p2']).success).toBe(true));
  it('rejects duplicates', () => expect(reorderSchema.safeParse(['p1', 'p1']).success).toBe(false));
  it('rejects an empty list', () => expect(reorderSchema.safeParse([]).success).toBe(false));
  it('rejects non-string ids', () => expect(reorderSchema.safeParse([1, 2]).success).toBe(false));
});

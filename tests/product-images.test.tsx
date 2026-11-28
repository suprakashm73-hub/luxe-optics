import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Row } from '@/lib/db/driver';
import type { Product } from '@/lib/types';

// In-memory driver so the real repo code runs.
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
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/components/app-provider', () => ({ useApp: () => ({ add: () => {} }) }));
vi.mock('@/app/actions/customer', () => ({ submitRating: async () => undefined }));

import { archiveProduct, createProduct, getProduct, getProducts, updateProduct } from '@/lib/repo';
import { Shop } from '@/components/shop';
import { Gallery } from '@/components/product-actions';

const make = (name: string, images: string[], type: Product['type'] = 'Optical'): Omit<Product, 'id'> => ({
  name,
  type,
  price: 500,
  color: 'Black',
  badge: 'NEW IN',
  desc: 'desc',
  ageGroup: 'Adult',
  frameSize: 'M (49–52 mm)',
  images,
});

const IMAGES = {
  alpha: [
    'https://res.cloudinary.com/demo/image/upload/v1/alpha-front.jpg',
    'https://res.cloudinary.com/demo/image/upload/v1/alpha-side.jpg',
  ],
  beta: ['https://res.cloudinary.com/demo/image/upload/v1/beta-front.jpg'],
  gamma: ['https://i.imgur.com/gamma1.jpg', 'https://i.imgur.com/gamma2.jpg', 'https://i.imgur.com/gamma3.jpg'],
};

/** React escapes & as &amp; inside attributes. */
const unescape = (s: string) => s.replace(/&amp;/g, '&');
const imgSrcs = (html: string) => [...html.matchAll(/<img[^>]*src="([^"]+)"/g)].map((m) => unescape(m[1]));

/** Map of product id -> image srcs shown on that product's card in the shop grid. */
function cardImages(html: string): Record<string, string[]> {
  return Object.fromEntries(
    html
      .split('<article')
      .slice(1)
      .map((card) => [card.match(/href="\/product\/([^"]+)"/)![1], imgSrcs(card)]),
  );
}

beforeEach(() => {
  rows.length = 0;
});

describe("repo keeps each product's images with that product", () => {
  it('stores and reads back images per product, in order', async () => {
    const a = await createProduct(make('Alpha', IMAGES.alpha));
    const b = await createProduct(make('Beta', IMAGES.beta));
    const c = await createProduct(make('Gamma', IMAGES.gamma));

    expect((await getProduct(a))!.images).toEqual(IMAGES.alpha);
    expect((await getProduct(b))!.images).toEqual(IMAGES.beta);
    expect((await getProduct(c))!.images).toEqual(IMAGES.gamma);
  });

  it("editing one product's images does not touch any other product", async () => {
    const a = await createProduct(make('Alpha', IMAGES.alpha));
    const b = await createProduct(make('Beta', IMAGES.beta));
    const c = await createProduct(make('Gamma', IMAGES.gamma));

    const newBeta = ['https://res.cloudinary.com/demo/image/upload/v2/beta-new.jpg'];
    await updateProduct(b, make('Beta', newBeta));

    expect((await getProduct(a))!.images).toEqual(IMAGES.alpha);
    expect((await getProduct(b))!.images).toEqual(newBeta);
    expect((await getProduct(c))!.images).toEqual(IMAGES.gamma);
  });

  it('archiving a product does not shift images onto its neighbours', async () => {
    const a = await createProduct(make('Alpha', IMAGES.alpha));
    const b = await createProduct(make('Beta', IMAGES.beta));
    const c = await createProduct(make('Gamma', IMAGES.gamma));

    await archiveProduct(b);

    const list = await getProducts();
    expect(list.map((p) => p.id)).toEqual([a, c]);
    expect(list.find((p) => p.id === a)!.images).toEqual(IMAGES.alpha);
    expect(list.find((p) => p.id === c)!.images).toEqual(IMAGES.gamma);
  });

  it('keeps query strings in image URLs intact', async () => {
    const url = 'https://images.unsplash.com/photo-1?auto=format&fit=crop&w=800';
    const id = await createProduct(make('Query', [url]));
    expect((await getProduct(id))!.images).toEqual([url]);
  });
});

describe("shop grid shows each product's own cover image", () => {
  it('every card shows the first image of its own product', async () => {
    await createProduct(make('Alpha', IMAGES.alpha));
    await createProduct(make('Beta', IMAGES.beta, 'Sunglasses'));
    await createProduct(make('Gamma', IMAGES.gamma));
    const products = await getProducts();

    const shown = cardImages(renderToStaticMarkup(<Shop products={products} initialType="All" />));

    expect(Object.keys(shown)).toHaveLength(3);
    for (const p of products) expect(shown[p.id]).toEqual([p.images[0]]);
  });

  it('still matches images to the right products after filtering by category', async () => {
    await createProduct(make('Alpha', IMAGES.alpha));
    await createProduct(make('Beta', IMAGES.beta, 'Sunglasses'));
    await createProduct(make('Gamma', IMAGES.gamma));
    const products = await getProducts();
    const optical = products.filter((p) => p.type === 'Optical');

    const shown = cardImages(renderToStaticMarkup(<Shop products={products} initialType="Optical" />));

    expect(Object.keys(shown).sort()).toEqual(optical.map((p) => p.id).sort());
    for (const p of optical) expect(shown[p.id]).toEqual([p.images[0]]);
    expect(Object.values(shown).flat()).not.toContain(IMAGES.beta[0]);
  });

  it('products with the same name still get their own images', async () => {
    await createProduct(make('Twin', IMAGES.alpha));
    await createProduct(make('Twin', IMAGES.beta));
    const products = await getProducts();

    const shown = cardImages(renderToStaticMarkup(<Shop products={products} initialType="All" />));

    for (const p of products) expect(shown[p.id]).toEqual([p.images[0]]);
  });
});

describe('product page gallery', () => {
  it("shows only this product's images: main image first, then every thumbnail in order", () => {
    const html = renderToStaticMarkup(<Gallery images={IMAGES.gamma} name="Gamma" />);
    const srcs = imgSrcs(html);

    expect(srcs[0]).toBe(IMAGES.gamma[0]);
    expect(srcs.slice(1)).toEqual(IMAGES.gamma);
    for (const other of [...IMAGES.alpha, ...IMAGES.beta]) expect(html).not.toContain(other);
  });

  it('a single-image product shows that one image as main and thumbnail', () => {
    const srcs = imgSrcs(renderToStaticMarkup(<Gallery images={IMAGES.beta} name="Beta" />));
    expect(srcs).toEqual([IMAGES.beta[0], IMAGES.beta[0]]);
  });
});

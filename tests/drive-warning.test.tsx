import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { driveDirectUrl, driveFileId, findDriveLinks, isDriveLink } from '@/lib/drive';
import type { Product } from '@/lib/types';

vi.mock('@/app/actions/admin', () => ({
  addProduct: vi.fn(), adminLogin: vi.fn(), answerRequest: vi.fn(), editProduct: vi.fn(), saveHelpline: vi.fn(), updateOrder: vi.fn(),
}));
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock('@/components/app-provider', () => ({ useApp: () => ({ add: () => {} }) }));

import { EditProductForm, ImageUrlsField, ProductForm } from '@/components/admin-forms';
import { Shop } from '@/components/shop';

const ID = '1ROkM8T74gogk1tlY05IDQFmN8JOQGQwg';
const DIRECT = `https://lh3.googleusercontent.com/d/${ID}`;

describe('driveFileId', () => {
  it.each([
    [`https://drive.google.com/file/d/${ID}/preview`],
    [`https://drive.google.com/file/d/${ID}/view?usp=sharing`],
    [`https://drive.google.com/file/d/${ID}`],
    [`https://drive.google.com/open?id=${ID}`],
    [`https://drive.google.com/uc?export=view&id=${ID}`],
    [`https://drive.google.com/thumbnail?id=${ID}&sz=w1000`],
  ])('finds the id in %s', (url) => expect(driveFileId(url)).toBe(ID));

  it('returns null for a folder link', () => {
    expect(driveFileId('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp')).toBeNull();
  });

  it('ignores non-Drive links', () => {
    expect(driveFileId(`https://res.cloudinary.com/x/image/upload/v1/${ID}.jpg`)).toBeNull();
    expect(isDriveLink('https://res.cloudinary.com/x/image/upload/v1/a.jpg')).toBe(false);
  });
});

describe('findDriveLinks', () => {
  it('flags only Drive links among several image URLs, with the direct-link suggestion', () => {
    const text = `https://res.cloudinary.com/x/image/upload/v1/a.jpg\nhttps://drive.google.com/file/d/${ID}/preview\n`;
    expect(findDriveLinks(text)).toEqual([{ original: `https://drive.google.com/file/d/${ID}/preview`, suggestion: DIRECT }]);
  });

  it('has no suggestion for links without a file id', () => {
    expect(findDriveLinks('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp')[0].suggestion).toBeNull();
  });

  it('returns nothing for clean input', () => {
    expect(findDriveLinks('https://res.cloudinary.com/x/image/upload/v1/a.jpg')).toEqual([]);
    expect(findDriveLinks('')).toEqual([]);
  });

  it('builds the usercontent link', () => expect(driveDirectUrl(ID)).toBe(DIRECT));
});

describe('admin image field', () => {
  const product: Product = {
    id: 'p1', name: 'Muth material', type: 'Optical', price: 1962, color: 'Blue', badge: '', desc: '',
    ageGroup: 'Adult', frameSize: 'M (49–52 mm)', images: [`https://drive.google.com/file/d/${ID}/preview`],
  };

  it('warns and suggests the exact direct link, with Copy and Replace buttons', () => {
    const html = renderToStaticMarkup(<EditProductForm product={product} />);
    expect(html).toContain('WARNING: Google Drive link is discouraged.');
    expect(html).toContain(DIRECT);
    expect(html).toContain('>Copy<');
    expect(html).toContain('>Replace in box<');
  });

  it('shows no warning for Cloudinary links', () => {
    const html = renderToStaticMarkup(<ImageUrlsField defaultValue="https://res.cloudinary.com/x/image/upload/v1/a.jpg" />);
    expect(html).not.toContain('WARNING');
  });

  it('shows no warning on an empty Add product form', () => {
    expect(renderToStaticMarkup(<ProductForm />)).not.toContain('WARNING');
  });
});

describe('customers never see the warning', () => {
  it('the shop grid renders a Drive-linked product without any warning text', () => {
    const p: Product = {
      id: 'p1', name: 'Muth material', type: 'Optical', price: 1962, color: 'Blue', badge: '', desc: '',
      ageGroup: 'Adult', frameSize: 'M (49–52 mm)', images: [`https://drive.google.com/file/d/${ID}/preview`],
    };
    const html = renderToStaticMarkup(<Shop products={[p]} initialType="All" />);
    expect(html).not.toContain('WARNING');
    expect(html).not.toContain('drive-warning');
  });
});

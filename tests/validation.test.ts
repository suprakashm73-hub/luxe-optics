import { describe, expect, it } from 'vitest';
import { productSchema } from '@/lib/validation';

const base = {
  name: 'Luxe Test',
  type: 'Sunglasses',
  price: '499',
  color: 'Black',
  badge: '',
  ageGroup: 'Adult',
  frameSize: 'M (49–52 mm)',
  desc: '',
  images: 'https://res.cloudinary.com/x/image/upload/v1/a.jpg',
};

describe('productSchema', () => {
  it('accepts a valid product and splits images on whitespace', () => {
    const r = productSchema.safeParse({ ...base, images: 'https://a.com/1.jpg\nhttps://a.com/2.jpg' });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.images).toEqual(['https://a.com/1.jpg', 'https://a.com/2.jpg']);
  });

  it('rejects missing images', () => {
    expect(productSchema.safeParse({ ...base, images: '  ' }).success).toBe(false);
  });

  it('rejects non-http image URLs', () => {
    expect(productSchema.safeParse({ ...base, images: 'javascript:alert(1)' }).success).toBe(false);
  });

  it('rejects more than 5 images', () => {
    const images = Array.from({ length: 6 }, (_, i) => `https://a.com/${i}.jpg`).join('\n');
    expect(productSchema.safeParse({ ...base, images }).success).toBe(false);
  });

  it('rejects an unknown category', () => {
    expect(productSchema.safeParse({ ...base, type: 'Hats' }).success).toBe(false);
  });
});

import { AdminTabs } from '@/components/admin-tabs';
import { ProductForm } from '@/components/admin-forms';
import { AdminProductList } from '@/components/admin-product-list';
import { requireAdmin } from '@/lib/auth';
import { getProducts } from '@/lib/repo';

export default async function AdminProducts() {
  await requireAdmin();
  const products = await getProducts();
  return (
    <>
      <p className="eyebrow">STORE MANAGEMENT</p>
      <h1 className="panel-title">Products · {products.length}</h1>
      <AdminTabs />
      <ProductForm />
      <AdminProductList products={products} />
    </>
  );
}

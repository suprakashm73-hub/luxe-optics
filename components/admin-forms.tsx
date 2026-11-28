'use client';

import { useEffect, useRef, useState } from 'react';
import { findDriveLinks } from '@/lib/drive';
import { useFormAction } from './use-form-action';
import { addProduct, adminLogin, answerRequest, editProduct, saveHelpline, updateOrder } from '@/app/actions/admin';
import { AGE_GROUPS, FRAME_SIZES, ORDER_STATUSES, PRODUCT_TYPES, REQUEST_STATUSES } from '@/lib/types';
import type { Order, Product } from '@/lib/types';

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers / non-HTTPS: fall back to a temporary textarea.
    const t = document.createElement('textarea');
    t.value = text;
    document.body.appendChild(t);
    t.select();
    const ok = document.execCommand('copy');
    t.remove();
    return ok;
  }
}

/** Image URL textarea that warns about Google Drive links and offers the direct-image version. */
export function ImageUrlsField({ defaultValue = '' }: { defaultValue?: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(defaultValue);
  const [copied, setCopied] = useState<string | null>(null);
  const warnings = findDriveLinks(text);

  // Keep the warning in sync when the form is reset after "Add product".
  useEffect(() => {
    const form = ref.current?.form;
    const onReset = () => setText('');
    form?.addEventListener('reset', onReset);
    return () => form?.removeEventListener('reset', onReset);
  }, []);

  function replace(original: string, suggestion: string) {
    const el = ref.current;
    if (!el) return;
    el.value = el.value.split(original).join(suggestion);
    setText(el.value);
  }

  async function copy(s: string) {
    if (await copyText(s)) {
      setCopied(s);
      setTimeout(() => setCopied((c) => (c === s ? null : c)), 2000);
    }
  }

  return (
    <label>
      Image URLs (one per line, up to 5)
      <textarea ref={ref} name="images" required defaultValue={defaultValue} placeholder={'https://...\nhttps://...'} onChange={(e) => setText(e.target.value)} />
      {warnings.length > 0 && (
        <div className="drive-warning" role="alert">
          <strong>WARNING: Google Drive link is discouraged.</strong>
          <p>
            That’s not a photo, that’s a whole web page wearing a photo as a hat. The shop can’t show it, and customers will see a sad broken
            picture instead. Cloudinary is the grown-up choice. If you really must use Drive, set the file to “Anyone with the link” and use the
            link below. (Google may still stop serving it whenever it feels like it, usually right when a customer is looking.)
          </p>
          {warnings.map(({ original, suggestion }) => (
            <div className="drive-fix" key={original}>
              <code className="drive-from">{original}</code>
              {suggestion ? (
                <>
                  <span className="drive-arrow">→ same photo, minus the costume:</span>
                  <code className="drive-to">{suggestion}</code>
                  <span className="drive-actions">
                    <button type="button" onClick={() => copy(suggestion)}>{copied === suggestion ? 'Copied ✓ go paste it' : 'Copy'}</button>
                    <button type="button" onClick={() => replace(original, suggestion)}>Replace in box</button>
                  </span>
                </>
              ) : (
                <span className="drive-arrow">This one points at a whole folder, not one photo. The shop can’t pick a favourite for you. Open the photo itself in Drive → Share → Copy link, and paste that.</span>
              )}
            </div>
          ))}
        </div>
      )}
      <small>Use direct image links, ideally from Cloudinary (res.cloudinary.com/…/image/upload/…). Google Drive share/preview links won’t show. Test: open the link in a new tab — you should see only the picture. The first is the cover image.</small>
    </label>
  );
}

const Msg =({ s }: { s?: { error?: string; ok?: string } }) => (
  <>
    {s?.error && <p className="auth-error">{s.error}</p>}
    {s?.ok && <p className="ok-msg">{s.ok}</p>}
  </>
);

export function AdminLoginForm() {
  const { state: s, pending, onSubmit } = useFormAction(adminLogin);
  return (
    <form onSubmit={onSubmit} className="admin-form">
      <label>Password<input name="password" type="password" required autoComplete="current-password" placeholder="Admin password" /></label>
      <Msg s={s} />
      <button className="button dark full" disabled={pending}>{pending ? 'Checking…' : 'Sign in'} <span>↗</span></button>
    </form>
  );
}

export function ProductForm() {
  const { state: s, pending, onSubmit } = useFormAction(addProduct);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (s?.ok) ref.current?.reset();
  }, [s]);
  return (
    <form ref={ref} onSubmit={onSubmit} className="admin-form">
      <label>Product name<input name="name" required placeholder="e.g. The Meadow" /></label>
      <label>Category<select name="type">{PRODUCT_TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
      <label>Price in ₹<input name="price" type="number" required min={1} step={1} /></label>
      <label>Color<input name="color" required /></label>
      <label>Badge (optional)<input name="badge" maxLength={20} placeholder="NEW IN" /></label>
      <label>Age group<select name="ageGroup" defaultValue="Adult">{AGE_GROUPS.map((t) => <option key={t}>{t}</option>)}</select></label>
      <label>Frame size<select name="frameSize" defaultValue="M (49–52 mm)">{FRAME_SIZES.map((t) => <option key={t}>{t}</option>)}</select></label>
      <ImageUrlsField />
      <label>Description<textarea name="desc" maxLength={600} /></label>
      <Msg s={s} />
      <button className="button dark" disabled={pending}>{pending ? 'Adding…' : 'Add product'} <span>↗</span></button>
    </form>
  );
}

export function EditProductForm({ product }: { product: Product }) {
  const { state: s, pending, onSubmit } = useFormAction(editProduct);
  return (
    <form onSubmit={onSubmit} className="admin-form">
      <input type="hidden" name="id" value={product.id} />
      <label>Product name<input name="name" required defaultValue={product.name} /></label>
      <label>Category<select name="type" defaultValue={product.type}>{PRODUCT_TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
      <label>Price in ₹<input name="price" type="number" required min={1} step={1} defaultValue={product.price} /></label>
      <label>Color<input name="color" required defaultValue={product.color} /></label>
      <label>Badge (optional)<input name="badge" maxLength={20} defaultValue={product.badge} /></label>
      <label>Age group<select name="ageGroup" defaultValue={product.ageGroup}>{AGE_GROUPS.map((t) => <option key={t}>{t}</option>)}</select></label>
      <label>Frame size<select name="frameSize" defaultValue={product.frameSize}>{FRAME_SIZES.map((t) => <option key={t}>{t}</option>)}</select></label>
      <ImageUrlsField defaultValue={product.images.join('\n')} />
      <label>Description<textarea name="desc" maxLength={600} defaultValue={product.desc} /></label>
      <Msg s={s} />
      <button className="button dark" disabled={pending}>{pending ? 'Saving…' : 'Save changes'} <span>↗</span></button>
    </form>
  );
}

export function OrderUpdateForm({ order }: { order: Order }) {
  const { state: s, pending, onSubmit } = useFormAction(updateOrder);
  return (
    <form onSubmit={onSubmit} className="admin-form order-update">
      <input type="hidden" name="id" value={order.id} />
      <label>Delivery status
        <select name="status" defaultValue={order.status}>{ORDER_STATUSES.map((t) => <option key={t}>{t}</option>)}</select>
      </label>
      <label>Message for customer
        <textarea name="message" maxLength={500} defaultValue={order.statusMessage} placeholder="Optional delivery update..." />
      </label>
      <Msg s={s} />
      <button className="button dark" disabled={pending}>{pending ? 'Saving…' : 'Save delivery update'} <span>↗</span></button>
    </form>
  );
}

export function RequestAnswerForm({ order }: { order: Order }) {
  const { state: s, pending, onSubmit } = useFormAction(answerRequest);
  return (
    <form onSubmit={onSubmit} className="admin-form service-admin-response">
      <input type="hidden" name="id" value={order.id} />
      <label>Request decision
        <select name="status" defaultValue={order.service?.status}>{REQUEST_STATUSES.map((t) => <option key={t}>{t}</option>)}</select>
      </label>
      <label>Reply to customer
        <textarea name="reply" maxLength={500} defaultValue={order.service?.reply} />
      </label>
      <Msg s={s} />
      <button className="button dark" disabled={pending}>{pending ? 'Saving…' : 'Save reply'} <span>↗</span></button>
    </form>
  );
}

export function HelplineForm({ current }: { current: string }) {
  const { state: s, pending, onSubmit } = useFormAction(saveHelpline);
  return (
    <form onSubmit={onSubmit} className="admin-form">
      <label>Customer helpline number<input name="phone" defaultValue={current} required /></label>
      <Msg s={s} />
      <button className="button dark" disabled={pending}>{pending ? 'Saving…' : 'Save helpline'} <span>↗</span></button>
    </form>
  );
}

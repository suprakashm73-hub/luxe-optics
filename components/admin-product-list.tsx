'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { deleteProduct, saveProductOrder } from '@/app/actions/admin';
import type { FormState } from '@/app/actions/customer';
import { money } from '@/lib/format';
import type { Product } from '@/lib/types';
import { EditProductForm } from './admin-forms';

/** Moves the item with id `from` to the position currently held by `to`. */
export function moveById<T extends { id: string }>(list: T[], from: string, to: string): T[] {
  const a = list.findIndex((p) => p.id === from);
  const b = list.findIndex((p) => p.id === to);
  if (a < 0 || b < 0 || a === b) return list;
  const next = [...list];
  const [item] = next.splice(a, 1);
  next.splice(b, 0, item);
  return next;
}

/**
 * Product list with drag-to-reorder. Drag the ⠿ handle (mouse or finger), or use the ↑ ↓ buttons,
 * then press "Save order". Pointer events are used instead of HTML5 drag-and-drop so it works on phones.
 */
export function AdminProductList({ products }: { products: Product[] }) {
  const [items, setItems] = useState(products);
  const [dragId, setDragId] = useState<string | null>(null);
  const [state, setState] = useState<FormState>();
  const [pending, start] = useTransition();
  const listRef = useRef<HTMLDivElement>(null);

  // Server data changed (after save, edit, add or delete): start from the fresh list.
  useEffect(() => setItems(products), [products]);

  const dirty = items.map((p) => p.id).join() !== products.map((p) => p.id).join();

  function nudge(id: string, by: -1 | 1) {
    const i = items.findIndex((p) => p.id === id);
    const target = items[i + by];
    if (target) setItems(moveById(items, id, target.id));
    setState(undefined);
  }

  function onPointerDown(e: React.PointerEvent, id: string) {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragId(id);
    setState(undefined);
  }

  function onPointerMove(e: React.PointerEvent) {
    if (!dragId) return;
    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-product-id]');
    const overId = over?.dataset.productId;
    if (overId && overId !== dragId && listRef.current?.contains(over)) setItems((cur) => moveById(cur, dragId, overId));
    // Keep the dragged row reachable on long lists.
    if (e.clientY < 60) window.scrollBy(0, -12);
    else if (e.clientY > window.innerHeight - 60) window.scrollBy(0, 12);
  }

  const save = () => start(async () => setState(await saveProductOrder(items.map((p) => p.id))));

  return (
    <div className="admin-list">
      <div className="reorder-bar">
        <span>Drag <b>⠿</b> to change the order products appear in the shop.</span>
        {dirty && (
          <span className="reorder-actions">
            <button type="button" className="text-link" onClick={() => setItems(products)} disabled={pending}>Undo</button>
            <button type="button" className="button dark" onClick={save} disabled={pending}>
              {pending ? 'Saving…' : 'Save order'} <span>↗</span>
            </button>
          </span>
        )}
      </div>
      {state?.error && <p className="auth-error">{state.error}</p>}
      {state?.ok && <p className="ok-msg">{state.ok}</p>}

      <div ref={listRef}>
        {items.map((p, i) => (
          <div className={`admin-item sortable${dragId === p.id ? ' dragging' : ''}`} key={p.id} data-product-id={p.id}>
            <button
              type="button"
              className="drag-handle"
              aria-label={`Drag to reorder ${p.name}`}
              onPointerDown={(e) => onPointerDown(e, p.id)}
              onPointerMove={onPointerMove}
              onPointerUp={() => setDragId(null)}
              onPointerCancel={() => setDragId(null)}
            >
              ⠿
            </button>
            <span className="sortable-name">
              <small>{i + 1}.</small> {p.name} · {money(p.price)}
            </span>
            <span className="sortable-tools">
              <button type="button" className="nudge" aria-label={`Move ${p.name} up`} disabled={i === 0} onClick={() => nudge(p.id, -1)}>↑</button>
              <button type="button" className="nudge" aria-label={`Move ${p.name} down`} disabled={i === items.length - 1} onClick={() => nudge(p.id, 1)}>↓</button>
              <form action={deleteProduct}>
                <input type="hidden" name="id" value={p.id} />
                <button>Delete</button>
              </form>
            </span>
            <details className="sortable-edit">
              <summary>Edit</summary>
              <EditProductForm product={p} />
            </details>
          </div>
        ))}
      </div>
    </div>
  );
}

import type { CartBill } from '../api/types';

export interface DrawerItem {
  key: string; name: string; veg: boolean; unitPrice: number; quantity: number;
  addons?: string[]; spiceLevel?: string | null; lineTotal: number;
}

/** Model 1 cart drawer: items, steppers, bill, free-delivery progress. */
export function CartDrawer({ open, restaurantName, items, bill, onClose, onQty, onClear, onCheckout }: {
  open: boolean; restaurantName: string | null; items: DrawerItem[]; bill: CartBill;
  onClose: () => void; onQty: (item: DrawerItem, delta: number) => void;
  onClear: () => void; onCheckout: () => void;
}) {
  if (!open) return null;
  const pct = Math.min(100, (bill.itemSubtotal / bill.freeDeliveryThreshold) * 100);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 md:items-center" onClick={onClose}>
      <div className="animate-fade-up max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-suvai-cream p-5 shadow-card md:rounded-card"
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-xl font-extrabold">Your cart</h2>
            {restaurantName && <div className="text-sm font-semibold text-suvai-muted">from {restaurantName}</div>}
          </div>
          <button onClick={onClose} aria-label="Close cart"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-suvai-surface font-semibold shadow-card">✕</button>
        </div>

        {items.length === 0 ? (
          <div className="py-14 text-center text-suvai-muted">
            <div className="text-4xl">🛒</div>
            <div className="mt-2 font-bold text-suvai-ink">Your cart is empty</div>
            <div className="text-sm">Add something delicious from the menu.</div>
          </div>
        ) : (
          <>
            <div className="mt-4 rounded-card bg-suvai-surface p-4 shadow-card">
              <div className="text-sm font-bold">
                {bill.freeDeliveryUnlocked
                  ? <span className="text-suvai-accent">You unlocked FREE delivery 🎉</span>
                  : <>Add ₹{bill.amountToFreeDelivery} more for <span className="text-suvai-accent">FREE delivery</span></>}
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-suvai-border">
                <div className="h-full rounded-full bg-suvai-accent transition-all duration-500" style={{ width: `${pct}%` }} />
              </div>
            </div>

            <div className="mt-3 divide-y divide-suvai-border rounded-card bg-suvai-surface px-4 shadow-card">
              {items.map((item) => (
                <div key={item.key} className="flex items-center gap-3 py-3.5">
                  <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border-2 ${item.veg ? 'border-suvai-accent' : 'border-red-700'}`}>
                    <span className={`h-2 w-2 rounded-full ${item.veg ? 'bg-suvai-accent' : 'bg-red-700'}`} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-bold">{item.name}</div>
                    <div className="text-xs text-suvai-muted">
                      ₹{item.unitPrice}
                      {item.addons && item.addons.length > 0 && <> · {item.addons.join(', ')}</>}
                      {item.spiceLevel && <> · {item.spiceLevel}</>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 rounded-lg bg-suvai-accent px-2.5 py-1 font-extrabold text-white">
                    <button onClick={() => onQty(item, -1)} aria-label="Remove one">−</button>
                    <span>{item.quantity}</span>
                    <button onClick={() => onQty(item, 1)} aria-label="Add one">+</button>
                  </div>
                  <div className="w-16 text-right font-extrabold">₹{item.lineTotal}</div>
                </div>
              ))}
            </div>

            <div className="mt-3 rounded-card bg-suvai-surface p-4 text-sm shadow-card">
              <div className="font-extrabold">Bill details</div>
              <Row label="Item subtotal" value={`₹${bill.itemSubtotal}`} />
              <Row label="Delivery fee" value={bill.deliveryFee === 0 ? 'FREE' : `₹${bill.deliveryFee}`}
                green={bill.deliveryFee === 0} />
              <Row label="GST (5%)" value={`₹${bill.gst}`} />
              <Row label="Platform fee" value={`₹${bill.platformFee}`} />
              <div className="mt-2 flex justify-between border-t border-dashed border-suvai-border pt-2 text-base font-extrabold">
                <span>To pay</span><span>₹{bill.total}</span>
              </div>
              <div className="mt-1 text-xs text-suvai-muted">Coupons &amp; tip are applied at checkout.</div>
            </div>

            <button onClick={onCheckout}
              className="mt-4 w-full rounded-xl bg-suvai-primary py-3.5 font-semibold text-white shadow-card transition active:scale-[0.99]">
              Proceed to checkout · ₹{bill.total}
            </button>
            <button onClick={onClear} className="mt-2 w-full py-1.5 text-sm font-semibold text-suvai-muted">
              Clear cart
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function Row({ label, value, green }: { label: string; value: string; green?: boolean }) {
  return (
    <div className="mt-1.5 flex justify-between">
      <span className="text-suvai-muted">{label}</span>
      <span className={`font-semibold ${green ? 'font-extrabold text-suvai-accent' : ''}`}>{value}</span>
    </div>
  );
}

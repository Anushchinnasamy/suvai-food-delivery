import { useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiClientError, type UserView } from '../api/client';
import type { AddressView, CartView, CouponView, OrderView, PaymentConfig, PaymentMethodView } from '../api/types';
import { CART_COUPON_KEY, CART_TIP_KEY, COOKING_KEY } from './CartScreen';
import { addressKey } from '../utils/format';
import { SuvaiSpinner } from '../components/Spinner';
import { useAutoDismiss } from '../hooks/useAutoDismiss';

const METHODS = [
  { key: 'UPI', label: 'UPI', sub: 'GPay, PhonePe, Paytm & more', icon: '📱' },
  { key: 'CARD', label: 'Credit / Debit card', sub: 'Visa, Mastercard, RuPay', icon: '💳' },
  { key: 'NETBANKING', label: 'Net banking', sub: 'All major banks', icon: '🏦' },
  { key: 'WALLET', label: 'Suvai wallet', sub: 'Pay from wallet balance', icon: '👛' },
  { key: 'COD', label: 'Cash on delivery', sub: 'Pay when your food arrives', icon: '💵' },
] as const;

declare global {
  interface Window { Razorpay?: new (options: Record<string, unknown>) => { open: () => void;
    on: (event: string, cb: (resp: unknown) => void) => void }; }
}
let razorpayScript: Promise<boolean> | null = null;
function loadRazorpayCheckout(): Promise<boolean> {
  if (window.Razorpay) return Promise.resolve(true);
  razorpayScript ??= new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    const timer = window.setTimeout(() => { razorpayScript = null; resolve(false); }, 12000);
    script.onload = () => { window.clearTimeout(timer); resolve(!!window.Razorpay); };
    script.onerror = () => { window.clearTimeout(timer); razorpayScript = null; resolve(false); };
    document.body.appendChild(script);
  });
  return razorpayScript;
}

function slots(): { label: string; value: string | null }[] {
  const out: { label: string; value: string | null }[] = [{ label: 'Deliver now', value: null }];
  const now = new Date();
  for (let i = 1; i <= 4; i++) {
    const t = new Date(now.getTime() + i * 60 * 60 * 1000);
    t.setMinutes(0, 0, 0);
    out.push({
      label: t.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
      value: t.toISOString(),
    });
  }
  return out;
}

/** Model 1 checkout: address → payment → done, coupons, tip, Razorpay/simulated payment. */
export function CheckoutScreen({ cart, user, selectedAddressId, onAddressSelected, onBack, onPlaced, onHome, onTrack, onOrders }: {
  cart: CartView; user: UserView;
  selectedAddressId?: number | null;
  onAddressSelected?: (id: number | null) => void;
  onBack: () => void;
  onPlaced: (order: OrderView) => void; onHome: () => void;
  onTrack: (orderCode: string) => void; onOrders: () => void;
}) {
  const [label, setLabel] = useState('Home');
  const [flat, setFlat] = useState('');
  const [street, setStreet] = useState('');
  const [landmark, setLandmark] = useState('');
  const [city, setCity] = useState('Chennai');
  const [pin, setPin] = useState('');
  const [receiver, setReceiver] = useState(user.name);
  const [phone, setPhone] = useState(user.mobile ?? '');
  const [instructions, setInstructions] = useState('');
  const [saved, setSaved] = useState<AddressView[]>([]);
  const [selectedAddrId, setSelectedAddrId] = useState<number | null>(null);
  const [saveAddr, setSaveAddr] = useState(true);
  const [makeDefault, setMakeDefault] = useState(true);
  const [addrMsg, setAddrMsg] = useState<string | null>(null);
  const addrMsgFading = useAutoDismiss(addrMsg, () => setAddrMsg(null));
  const [savingAddr, setSavingAddr] = useState(false);
  const addrDirty = useRef(false);
  function fillAddress(a: {label:string;flat:string;street:string;landmark:string|null;city:string;pinCode:string|null;receiverName:string|null;receiverPhone:string|null}) {
    setLabel(a.label || 'Home'); setFlat(a.flat || ''); setStreet(a.street || '');
    setLandmark(a.landmark ?? ''); setCity(a.city || 'Chennai'); setPin(a.pinCode ?? '');
    if (a.receiverName) setReceiver(a.receiverName);
    if (a.receiverPhone) setPhone(a.receiverPhone);
    addrDirty.current = false;
  }
  useEffect(() => {
    // Saved addresses come only from this user's backend profile —
    // never from shared device storage (another account's address
    // must not appear here). Navbar selection wins, then default.
    api.getFresh<AddressView[]>('/api/v1/profile/addresses').then((list) => {
      setSaved(list);
      const def = list.find((a) => a.id === selectedAddressId)
        ?? list.find((a) => a.isDefault) ?? list[0];
      if (def) { setSelectedAddrId(def.id); fillAddress(def); setMakeDefault(def.isDefault); }
    }).catch(() => { /* leave the form blank for manual entry */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { onAddressSelected?.(selectedAddrId); }, [selectedAddrId]); // eslint-disable-line react-hooks/exhaustive-deps
  const matchedSaved = saved.find((a) => addressKey(a) === addressKey({ label, flat, street, city, pinCode: pin }));
  const normF = (v?: string | null) => (v ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  const alreadySaved = !!matchedSaved && (!makeDefault || matchedSaved.isDefault)
    && normF(matchedSaved.landmark) === normF(landmark)
    && normF(matchedSaved.receiverName) === normF(receiver)
    && normF(matchedSaved.receiverPhone) === normF(phone);
  async function persistAddress(): Promise<void> {
    if (!saveAddr || !flat.trim() || !street.trim() || savingAddr) return;
    if (alreadySaved && matchedSaved) {
      setSelectedAddrId(matchedSaved.id); addrDirty.current = false;
      setAddrMsg('Already saved ✓'); return;
    }
    setSavingAddr(true);
    const payload = { label, flat, street, landmark: landmark || null, city, pinCode: pin || null,
      receiverName: receiver || null, receiverPhone: phone || null, isDefault: makeDefault };
    if (selectedAddrId && !addrDirty.current && !makeDefault) return;
    try {
      const savedAddr = selectedAddrId && addrDirty.current
        ? await api.put<AddressView>(`/api/v1/profile/addresses/${selectedAddrId}`, payload)
        : selectedAddrId && makeDefault
          ? await api.put<AddressView>(`/api/v1/profile/addresses/${selectedAddrId}/default`)
          : await api.post<AddressView>('/api/v1/profile/addresses', payload);
      setSelectedAddrId(savedAddr.id); addrDirty.current = false;
      setSaved((prev) => { const rest = prev.filter((a) => a.id !== savedAddr.id)
        .map((a) => savedAddr.isDefault ? { ...a, isDefault: false } : a);
        return [savedAddr, ...rest].sort((x, y) => Number(y.isDefault) - Number(x.isDefault)); });
      setAddrMsg(savedAddr.isDefault ? `${savedAddr.label} saved as your default address ✓` : `${savedAddr.label} address saved ✓`);
    } catch { setAddrMsg('Could not save address to your profile. Please retry.'); }
    finally { setSavingAddr(false); }
  }
  const [contactless, setContactless] = useState(false);
  const [slot, setSlot] = useState<string | null>(null);
  const [coupons, setCoupons] = useState<CouponView[]>([]);
  const [coupon, setCoupon] = useState<CouponView | null>(null);
  const [couponInput, setCouponInput] = useState('');
  const [couponMsg, setCouponMsg] = useState<string | null>(null);
  const couponMsgFading = useAutoDismiss(couponMsg, () => setCouponMsg(null));
  const [couponBusy, setCouponBusy] = useState(false);
  const [tip, setTip] = useState(() => Number(localStorage.getItem(CART_TIP_KEY) ?? 0) || 0);
  const [method, setMethod] = useState<string>('UPI');
  const [upiId, setUpiId] = useState('');
  const [card, setCard] = useState('');
  const [savedPay, setSavedPay] = useState<PaymentMethodView[]>([]);
  const [selectedSavedPayId, setSelectedSavedPayId] = useState<number | null>(null);
  const [savePay, setSavePay] = useState(true);
  const selectedSavedPay = savedPay.find((x) => x.id === selectedSavedPayId) ?? null;
  // Saved payment methods from Profile > Payments: show at checkout and
  // preselect the default. Only masked details exist, so the real UPI/card
  // is confirmed inside the payment app / Razorpay, never re-typed here.
  useEffect(() => {
    api.get<PaymentMethodView[]>('/api/v1/profile/payment-methods').then((list) => {
      setSavedPay(list);
      const def = list.find((x) => x.isDefault) ?? list[0];
      if (def) { setSelectedSavedPayId(def.id); setMethod(def.type); }
    }).catch(() => { /* no saved methods / offline: generic options remain */ });
  }, []);
  async function persistPaymentMethod(): Promise<void> {
    if (!savePay || selectedSavedPayId) return;
    const detail = method === 'UPI' ? upiId.trim() : method === 'CARD' ? card.trim() : '';
    if (!detail) return;
    try {
      const savedMethod = await api.post<PaymentMethodView>('/api/v1/profile/payment-methods',
        { type: method, label: method === 'UPI' ? 'My UPI' : 'My card', detail,
          isDefault: savedPay.length === 0 });
      setSavedPay((prev) => [savedMethod, ...prev.filter((x) => x.id !== savedMethod.id)]);
      setSelectedSavedPayId(savedMethod.id);
    } catch { /* saving is optional; never block the order */ }
  }
  const [bank, setBank] = useState('HDFC Bank');
  const [state, setState] = useState<'idle' | 'processing' | 'declined' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<OrderView | null>(null);
  const idemKey = useRef(crypto.randomUUID());
  const [payConfig, setPayConfig] = useState<PaymentConfig | null>(null);
  const razorpayActive = payConfig?.razorpayEnabled ?? payConfig?.provider === 'razorpay';
  const [payConfigError, setPayConfigError] = useState(false);
  const bill = cart.bill;
  useEffect(() => {
    if (tip > 0) localStorage.setItem(CART_TIP_KEY, String(tip));
    else localStorage.removeItem(CART_TIP_KEY);
  }, [tip]);

  useEffect(() => {
    api.get<PaymentConfig>('/api/v1/payments/config').then((c) => { setPayConfig(c); setPayConfigError(false); }).catch(() => setPayConfigError(true));
  }, []);
  useEffect(() => {
    api.get<CouponView[]>(`/api/v1/orders/coupons?subtotal=${bill.itemSubtotal}&deliveryFee=${bill.deliveryFee}`)
      .then(setCoupons).catch(() => {});
  }, [bill.itemSubtotal, bill.deliveryFee]);
  // Coupon chosen on the cart page carries over to checkout.
  const savedCouponTried = useRef(false);
  useEffect(() => {
    const saved = localStorage.getItem(CART_COUPON_KEY);
    if (saved && !savedCouponTried.current) { savedCouponTried.current = true; void applyCoupon(saved); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const deliveryFee = coupon?.discountType === 'FREE_DELIVERY' ? 0 : bill.deliveryFee;
  const discount = coupon && coupon.discountType !== 'FREE_DELIVERY' ? coupon.discount : 0;
  const savings = discount + (bill.deliveryFee - deliveryFee);
  const total = Math.max(0, bill.itemSubtotal - discount + deliveryFee + bill.gst + bill.platformFee + tip);
  const slotOptions = useMemo(slots, []);

  async function applyCoupon(code: string) {
    if (couponBusy) return;
    setCouponBusy(true);
    setCouponMsg(null);
    try {
      const v = await api.post<CouponView>('/api/v1/checkout/validate-coupon',
        { code, subtotal: bill.itemSubtotal, deliveryFee: bill.deliveryFee });
      setCoupon(v); localStorage.setItem(CART_COUPON_KEY, v.code); setCouponMsg(`🎉 ${v.code} applied — you save ₹${v.discount}`);
    } catch (e) {
      setCoupon(null);
      setCouponMsg(e instanceof ApiClientError ? e.message : 'Could not apply coupon');
    } finally { setCouponBusy(false); }
  }

  function clearCartExtras() {
    localStorage.removeItem(CART_COUPON_KEY);
    localStorage.removeItem(CART_TIP_KEY);
    localStorage.removeItem(COOKING_KEY);
  }

  const [addrError, setAddrError] = useState<string | null>(null);
  const addressRef = useRef<HTMLElement>(null);
  function validateAddress(): string | null {
    if (!flat.trim()) return 'Please fill your flat / house number.';
    if (!street.trim()) return 'Please fill your street / area.';
    if (!city.trim()) return 'Please fill your city.';
    if (!/^\d{6}$/.test(pin.trim())) return 'Please enter a valid 6-digit PIN code.';
    if (!receiver.trim()) return 'Please fill the receiver name.';
    if (!/^[6-9]\d{9}$/.test(phone.replace(/\D/g, '').slice(-10)))
      return 'Please enter a valid 10-digit receiver phone number.';
    return null;
  }
  async function placeOrder() {
    if (state === 'processing') return; // duplicate-tap protection
    const addrProblem = validateAddress();
    if (addrProblem) {
      setAddrError(addrProblem);
      setError('Delivery address is incomplete — ' + addrProblem);
      addressRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    setAddrError(null);
    setError(null); setState('processing');
    await persistAddress();
    await persistPaymentMethod();
    try {
      const placed = await api.post<OrderView>('/api/v1/orders', {
        addressLabel: label, flat, street, landmark, city, pinCode: pin,
        receiverName: receiver, receiverPhone: phone,
        instructions: [localStorage.getItem(COOKING_KEY) ? `Cooking: ${localStorage.getItem(COOKING_KEY)}` : '', instructions]
          .filter(Boolean).join(' · ') || null, contactless,
        scheduledAt: slot, couponCode: coupon?.code ?? null, tip,
        paymentMethod: method, upiId: selectedSavedPayId ? null : upiId || null,
        cardNumber: selectedSavedPayId ? null : card || null, bank,
      }, { 'Idempotency-Key': idemKey.current });
      if (placed.status === 'PAYMENT_PENDING' && placed.razorpayOrderId && placed.razorpayKeyId) {
        await openRazorpay(placed); // success/failure handled inside
        return;
      }
      setOrder(placed); setState('done'); clearCartExtras(); onPlaced(placed);
    } catch (e) {
      setState('declined');
      setError(e instanceof ApiClientError ? e.message : 'Something went wrong. Please retry.');
      idemKey.current = crypto.randomUUID(); // fresh attempt after a decline
    }
  }

  async function openRazorpay(placed: OrderView) {
    const fail = (msg: string) => {
      setState('declined'); setError(msg);
      idemKey.current = crypto.randomUUID(); // fresh attempt; cart retained
    };
    if (!(await loadRazorpayCheckout()) || !window.Razorpay) {
      fail('Razorpay checkout could not load (checkout.razorpay.com may be blocked by the company network). Check connection / try personal hotspot, then retry. Your cart is safe.');
      return;
    }
    if (!placed.razorpayKeyId?.startsWith('rzp_') || !placed.razorpayOrderId?.startsWith('order_')) {
      fail('Razorpay order was not created correctly. Check test keys in setup-razorpay.ps1, restart backend, then retry. Your cart is safe.');
      return;
    }
    let paymentCompleted = false;
    const rzp = new window.Razorpay({
      key: placed.razorpayKeyId,
      currency: 'INR',
      name: 'Suvai',
      description: `Order ${placed.orderCode} - ${placed.restaurantName}`,
      order_id: placed.razorpayOrderId,
      retry: { enabled: true, max_count: 3 },
      prefill: { name: receiver, contact: phone.replace(/[^0-9]/g, '').slice(-10),
        ...(user.email ? { email: user.email } : {}) },
      theme: { color: '#124A2A' },
      modal: { escape: true, backdropclose: false,
        ondismiss: () => { if (!paymentCompleted)
          fail('Razorpay closed before payment was completed. Your cart is safe - tap Place order to retry. If it closes again, check Razorpay Dashboard Test Mode payment methods (Card/UPI enabled) and try personal hotspot if company network blocks Razorpay.'); } },
      handler: async (resp: { razorpay_order_id: string; razorpay_payment_id: string;
                               razorpay_signature: string }) => {
        paymentCompleted = true;
        try {
          await api.post('/api/v1/payments/razorpay/verify', {
            razorpayOrderId: resp.razorpay_order_id,
            razorpayPaymentId: resp.razorpay_payment_id,
            razorpaySignature: resp.razorpay_signature,
          });
          const confirmed = await api.get<OrderView>(`/api/v1/orders/${placed.orderCode}`);
          setOrder(confirmed); setState('done'); clearCartExtras(); onPlaced(confirmed);
        } catch (e) {
          fail(e instanceof ApiClientError ? e.message
            : 'Payment verification failed. If money was debited it will be refunded automatically.');
        }
      },
    });
    rzp.on('payment.failed', (resp: unknown) => {
      const err = (resp as { error?: { description?: string } })?.error;
      fail(`Payment failed at Razorpay${err?.description ? `: ${err.description}` : ''}. Your cart is safe - retry or choose another method.`);
    });
    rzp.open();
  }

  // Celebration is rendered by App (placedOrder overlay) so it is not
  // unmounted when the emptied cart makes checkout stop rendering.
  void order; void onTrack; void onOrders; void onHome;

  const inputCls = 'w-full rounded-lg border border-suvai-border bg-suvai-cream px-3 py-1.5 text-sm outline-none focus:border-suvai-gold';
  const ink = 'rgb(var(--suvai-ink))';
  const muted = 'rgb(var(--suvai-muted))';
  const surface = 'rgb(var(--suvai-surface))';
  const borderC = 'rgb(var(--suvai-border))';
  const gold = 'rgb(var(--suvai-gold))';
  const accent = 'rgb(var(--suvai-accent))';
  const primary = 'rgb(var(--suvai-primary))';
  const DEEP = '#124A2A';
  const CREAM = '#FFF3E2';
  const cardCls = 'rounded-[1.2rem] border shadow-card';
  const cardStyle = { background: surface, borderColor: borderC } as const;
  const stepDefs = [
    { label: 'Cart', done: true, d: 'M3 3h2l2.4 12.2A2 2 0 0 0 9.4 17h7.9a2 2 0 0 0 2-1.6L20.5 7H6 M9.5 21a1 1 0 1 0 0-2 1 1 0 0 0 0 2Zm8 0a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z' },
    { label: 'Address', done: true, d: 'M12 21s-7-5.5-7-11a7 7 0 0 1 14 0c0 5.5-7 11-7 11Z M12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z' },
    { label: 'Payment', done: false, d: 'M3 7a2 2 0 0 1 2-2h13a1 1 0 0 1 1 1v2 M3 7v10a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2Z M16.5 14h.01' },
  ];
  const placeBtn = (extra = '') => (
    <button onClick={placeOrder} disabled={state === 'processing'}
      className={`btn-deep flex w-full items-center justify-between rounded-full px-6 py-3.5 font-display text-base font-semibold shadow-lg transition hover:brightness-125 active:scale-[0.99] disabled:opacity-70 ${extra}`}>
      {state === 'processing'
        ? <span className="inline-flex items-center gap-2">
            <SuvaiSpinner size={24} tone="cream" />
            Processing payment…
          </span>
        : <><span>{state === 'declined' ? 'Retry payment' : 'Place order'}</span>
            <span>₹{total} · {method} →</span></>}
    </button>
  );
  return (
    <div className="kolam-bg relative pb-24 lg:h-[calc(100dvh-65px)] lg:overflow-hidden lg:pb-0" style={{ color: ink }}>
      {(state === 'processing' || state === 'done') && (
        <div className="fixed inset-0 z-[85] flex items-center justify-center bg-black/55 px-5 backdrop-blur-sm"
          role="status" aria-live="polite" aria-label="Processing your order">
          <div className="animate-pop kolam-bg w-full max-w-sm rounded-[1.6rem] border border-suvai-border bg-suvai-surface p-7 text-center shadow-card">
            <img src="/suvai-icon.webp" alt="" width={64} height={64}
              className="mx-auto h-16 w-16 rounded-3xl object-cover shadow-card ring-2 ring-suvai-gold/60" />
            <div className="mt-4 flex justify-center"><SuvaiSpinner size={54} tone="gold" /></div>
            <h2 className="font-display mt-3 text-2xl font-extrabold text-suvai-ink">
              {state === 'done' ? 'Order placed!' : method === 'COD' ? 'Placing your order…' : 'Processing payment…'}
            </h2>
            <p className="mt-1.5 text-sm text-suvai-muted">
              {state === 'done' ? 'Taking you to your order…' :
                method === 'COD' ? 'Confirming with the kitchen — please wait.'
                : 'Confirming your payment securely — please wait.'}
            </p>
            <p className="mt-3 text-xs font-semibold text-suvai-muted">Please don’t press back or refresh</p>
          </div>
        </div>
      )}
      <div className="mx-auto flex max-w-7xl flex-col px-4 py-2 sm:px-6 lg:h-full">
        {/* Compact heading + steps */}
        <div className="animate-fade-up flex flex-wrap items-center gap-x-6 gap-y-2">
          <div className="flex items-center gap-3">
            <button onClick={onBack} aria-label="Back to cart"
              className="flex h-9 w-9 items-center justify-center rounded-full border shadow-card transition active:scale-95"
              style={{ background: surface, borderColor: borderC, color: ink }}>←</button>
            <div>
              <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.28em]" style={{ color: gold }}>
                <span className="h-px w-6" style={{ background: gold }} /> Almost done
              </div>
              <h1 className="font-display text-2xl font-extrabold leading-none tracking-tight" style={{ color: ink }}>
                Checkout{' '}
                <span className="font-script text-2xl font-normal" style={{ color: primary }}>served hot, soon</span>
              </h1>
            </div>
          </div>
          <ol className="ml-auto flex items-start" aria-label="Checkout steps">
            {stepDefs.map((st, i) => (
              <li key={st.label} className="flex items-start">
                <div className="flex w-[64px] flex-col items-center text-center">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full border-2"
                    style={st.done || i === 2
                      ? { background: `linear-gradient(140deg, ${DEEP}, #176B34)`, borderColor: DEEP, color: CREAM }
                      : { background: surface, borderColor: borderC, color: gold }}>
                    {st.done
                      ? <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg>
                      : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={st.d} /></svg>}
                  </span>
                  <span className="mt-1 text-xs font-display font-bold" style={{ color: ink }}>{st.label}</span>
                </div>
                {i < stepDefs.length - 1 && (
                  <span className="mt-4 h-0 w-8 border-t-2 sm:w-12"
                    style={{ borderColor: accent, borderStyle: i === 0 ? 'solid' : 'dashed' }} />
                )}
              </li>
            ))}
          </ol>
          <p className="hidden items-center gap-1.5 text-[13px] font-semibold xl:flex" style={{ color: muted }}>
            <span style={{ color: accent }}>🛡</span> 100% Secure Payments
          </p>
        </div>

        <div className="mt-2 grid items-stretch gap-3 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_372px]">
          {/* ---------- Left column ---------- */}
          <div className="flex min-w-0 flex-col gap-2.5 lg:min-h-0 lg:overflow-y-auto lg:pr-1">
            {/* Address */}
            <section ref={addressRef} className={`${cardCls} animate-fade-up scroll-mt-20 p-3`} style={{ ...cardStyle, animationDelay: '40ms' }}>
              <div className="flex flex-wrap items-center gap-3">
                <span className="flex h-7 w-7 items-center justify-center rounded-full font-display text-sm font-bold"
                  style={{ background: DEEP, color: CREAM }}>1</span>
                <h2 className="font-display text-lg font-extrabold" style={{ color: ink }}>Delivery address</h2>
                <div className="ml-auto flex gap-1.5">
                  {['Home', 'Work', 'Other'].map((l) => (
                    <button key={l} onClick={() => { const m = saved.find((a) => a.label === l); if (m) { setSelectedAddrId(m.id); fillAddress(m); setMakeDefault(m.isDefault); } else { setLabel(l); setSelectedAddrId(null); addrDirty.current = true; } }} aria-pressed={label === l}
                      className="rounded-full border px-3.5 py-1 text-[13px] font-display font-semibold transition active:scale-95"
                      style={label === l
                        ? { background: DEEP, borderColor: DEEP, color: CREAM }
                        : { borderColor: borderC, color: ink, background: surface }}>
                      {l}
                    </button>
                  ))}
                </div>
              </div>
              {addrError && (
                <div role="alert" className="animate-pop tone-danger mt-2 rounded-xl px-3.5 py-2.5 text-sm font-semibold">
                  Delivery address is incomplete — {addrError} Checkout cannot proceed until the address is filled.
                </div>
              )}
              {saved.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Saved addresses">
                  {saved.map((a) => (
                    <button key={a.id} onClick={() => { setSelectedAddrId(a.id); fillAddress(a); setMakeDefault(a.isDefault); }}
                      aria-pressed={selectedAddrId === a.id}
                      className="rounded-full border px-3 py-1 text-[12px] font-display font-semibold transition active:scale-95"
                      style={selectedAddrId === a.id
                        ? { background: 'rgb(var(--suvai-accent-soft))', borderColor: accent, color: ink }
                        : { borderColor: borderC, color: muted, background: surface }}>
                      📍 {a.label}{a.isDefault ? ' · Default' : ''} — {a.flat}, {a.street}
                    </button>
                  ))}
                  <button onClick={() => { setSelectedAddrId(null); setFlat(''); setStreet(''); setLandmark(''); setPin(''); addrDirty.current = true; }}
                    className="rounded-full border border-dashed px-3 py-1 text-[12px] font-display font-semibold transition active:scale-95"
                    style={{ borderColor: gold, color: primary, background: surface }}>+ New address</button>
                </div>
              )}
              <div className="mt-2 grid grid-cols-2 gap-2 lg:grid-cols-3">
                <input className={inputCls} placeholder="Flat / house no. *" required aria-required="true" value={flat} onChange={(e) => { setFlat(e.target.value); addrDirty.current = true; }} />
                <input className={inputCls} placeholder="Street / area *" required aria-required="true" value={street} onChange={(e) => { setStreet(e.target.value); addrDirty.current = true; }} />
                <input className={inputCls} placeholder="Landmark" value={landmark} onChange={(e) => { setLandmark(e.target.value); addrDirty.current = true; }} />
                <div className="flex gap-2.5">
                  <input className={inputCls} placeholder="City *" required aria-required="true" value={city} onChange={(e) => { setCity(e.target.value); addrDirty.current = true; }} />
                  <input className={inputCls} placeholder="PIN *" required aria-required="true" maxLength={6} inputMode="numeric" value={pin} onChange={(e) => { setPin(e.target.value); addrDirty.current = true; }} />
                </div>
                <input className={inputCls} placeholder="Receiver name *" required aria-required="true" value={receiver} onChange={(e) => { setReceiver(e.target.value); addrDirty.current = true; }} />
                <input className={inputCls} placeholder="Receiver phone *" required aria-required="true" inputMode="tel" value={phone} onChange={(e) => { setPhone(e.target.value); addrDirty.current = true; }} />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input className={`${inputCls} min-w-[220px] flex-1`} placeholder="Delivery instructions (Leave at door, Call on arrival…)"
                  value={instructions} onChange={(e) => setInstructions(e.target.value)} />
                <label className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2"
                  style={{ background: 'rgb(var(--suvai-accent-soft))' }}>
                  <span className="text-[13px] font-display font-semibold" style={{ color: ink }}>Contactless</span>
                  <button type="button" role="switch" aria-checked={contactless} onClick={() => setContactless(!contactless)}
                    className="h-6 w-11 rounded-full p-0.5 transition"
                    style={{ background: contactless ? accent : borderC }}>
                    <span className={`block h-5 w-5 rounded-full bg-white transition-transform ${contactless ? 'translate-x-5' : ''}`} />
                  </button>
                </label>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                <label className="flex cursor-pointer items-center gap-2 text-[13px] font-display font-semibold" style={{ color: ink }}>
                  <input type="checkbox" checked={saveAddr} onChange={(e) => setSaveAddr(e.target.checked)} className="h-4 w-4 accent-[#124A2A]" />
                  Save this address for next time
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-[13px] font-display font-semibold" style={{ color: ink }}>
                  <input type="checkbox" checked={makeDefault} disabled={!saveAddr}
                    onChange={(e) => setMakeDefault(e.target.checked)} className="h-4 w-4 accent-[#124A2A]" />
                  Set as default address
                </label>
                <button type="button" onClick={() => void persistAddress()} disabled={!saveAddr || savingAddr || alreadySaved}
                  className="rounded-full px-3.5 py-1 text-[12px] font-display font-semibold transition active:scale-95 disabled:opacity-60"
                  style={{ background: DEEP, color: CREAM }}>{savingAddr ? <span className="inline-flex items-center gap-2"><SuvaiSpinner size={18} tone="cream" />Saving…</span> : alreadySaved ? 'Already saved ✓' : 'Save address now'}</button>
                {addrMsg && <span className={`text-[12px] font-semibold ${addrMsgFading ? 'toast-fading' : ''}`} style={{ color: accent }}>{addrMsg}</span>}
              </div>
            </section>

            {/* Delivery time + tip */}
            <div className="grid gap-2.5 md:grid-cols-2">
              <section className={`${cardCls} animate-fade-up p-3`} style={{ ...cardStyle, animationDelay: '80ms' }}>
                <div className="flex items-center gap-3">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full font-display text-sm font-bold"
                    style={{ background: DEEP, color: CREAM }}>2</span>
                  <h2 className="font-display text-lg font-extrabold" style={{ color: ink }}>Delivery time</h2>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {slotOptions.map((s) => (
                    <button key={s.label} onClick={() => setSlot(s.value)} aria-pressed={slot === s.value}
                      className="rounded-full border px-3 py-1.5 text-[13px] font-display font-semibold transition active:scale-95"
                      style={slot === s.value
                        ? { background: DEEP, borderColor: DEEP, color: CREAM }
                        : { borderColor: borderC, color: ink, background: surface }}>
                      {s.value ? s.label : '⚡ Deliver now'}
                    </button>
                  ))}
                </div>
              </section>
              <section className={`${cardCls} animate-fade-up p-3`} style={{ ...cardStyle, animationDelay: '110ms' }}>
                <h2 className="font-display text-lg font-extrabold" style={{ color: ink }}>Tip your delivery partner</h2>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {[0, 20, 30, 50].map((t) => (
                    <button key={t} onClick={() => setTip(t)} aria-pressed={tip === t}
                      className="rounded-full border px-3.5 py-1.5 text-[13px] font-display font-semibold transition active:scale-95"
                      style={tip === t
                        ? { background: DEEP, borderColor: DEEP, color: CREAM }
                        : { borderColor: borderC, color: ink, background: surface }}>
                      {t === 0 ? 'No tip' : `₹${t}`}
                    </button>
                  ))}
                  <input type="number" min={0} placeholder="Custom" aria-label="Custom tip"
                    className="w-20 rounded-full border px-3 py-1.5 text-[13px] font-display font-semibold outline-none focus:border-suvai-gold"
                    style={{ borderColor: borderC, background: surface, color: ink }}
                    onChange={(e) => setTip(Math.max(0, Number(e.target.value) || 0))} />
                </div>
              </section>
            </div>

            {/* Payment */}
            <section className={`${cardCls} animate-fade-up flex flex-col p-3 lg:min-h-0 lg:flex-1`}
              style={{ ...cardStyle, animationDelay: '140ms' }}>
              <div className="flex items-center gap-3">
                <span className="flex h-7 w-7 items-center justify-center rounded-full font-display text-sm font-bold"
                  style={{ background: DEEP, color: CREAM }}>3</span>
                <h2 className="font-display text-lg font-extrabold" style={{ color: ink }}>Payment method</h2>
                <span className="ml-auto text-xs font-medium" style={{ color: muted }}>All UPI apps accepted</span>
              </div>
              {savedPay.length > 0 && (
                <div className="mt-2">
                  <div className="text-[11px] font-bold uppercase tracking-[0.18em]" style={{ color: gold }}>
                    Saved payment methods
                  </div>
                  <div className="mt-1.5 flex gap-2 overflow-x-auto pb-1">
                    {savedPay.map((sp) => (
                      <button key={sp.id} aria-pressed={selectedSavedPayId === sp.id}
                        onClick={() => { setSelectedSavedPayId(sp.id); setMethod(sp.type); }}
                        className="flex shrink-0 items-center gap-2 rounded-xl border px-3 py-1.5 text-left transition active:scale-[0.99]"
                        style={selectedSavedPayId === sp.id
                          ? { borderColor: accent, background: 'rgb(var(--suvai-accent-soft))' }
                          : { borderColor: borderC, background: surface }}>
                        <span className="text-lg leading-none">{sp.type === 'UPI' ? '📱' : '💳'}</span>
                        <span>
                          <span className="block font-display text-sm font-bold leading-tight" style={{ color: ink }}>
                            {sp.label}
                            {sp.isDefault && <span className="ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                              style={{ background: DEEP, color: CREAM }}>DEFAULT</span>}
                          </span>
                          <span className="block text-[11px] leading-tight" style={{ color: muted }}>{sp.detailMasked}</span>
                        </span>
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2"
                          style={{ borderColor: selectedSavedPayId === sp.id ? accent : borderC }}>
                          {selectedSavedPayId === sp.id && <span className="h-2.5 w-2.5 rounded-full" style={{ background: accent }} />}
                        </span>
                      </button>
                    ))}
                  </div>
                  {selectedSavedPay && (
                    <p className="mt-1 truncate text-[11px] font-medium" style={{ color: muted }}>
                      Paying with saved {selectedSavedPay.type === 'UPI' ? 'UPI' : 'card'} {selectedSavedPay.detailMasked} — you’ll confirm in your payment app. No need to type it again.
                    </p>
                  )}
                </div>
              )}
              <div className="mt-2 grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
                {METHODS.map((m) => (
                  <button key={m.key} onClick={() => { setMethod(m.key); setSelectedSavedPayId(null); }}
                    aria-pressed={method === m.key && !selectedSavedPayId}
                    className="flex items-center gap-2 rounded-xl border px-3 py-1.5 text-left transition active:scale-[0.99]"
                    style={method === m.key && !selectedSavedPayId
                      ? { borderColor: accent, background: 'rgb(var(--suvai-accent-soft))' }
                      : { borderColor: borderC, background: surface }}>
                    <span className="text-lg leading-none">{m.icon}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-display text-sm font-bold leading-tight" style={{ color: ink }}>{m.label}</span>
                      <span className="block truncate text-[11px] leading-tight" style={{ color: muted }}>{m.sub}</span>
                    </span>
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2"
                      style={{ borderColor: method === m.key && !selectedSavedPayId ? accent : borderC }}>
                      {method === m.key && !selectedSavedPayId && <span className="h-2.5 w-2.5 rounded-full" style={{ background: accent }} />}
                    </span>
                  </button>
                ))}
                {method === 'UPI' && !selectedSavedPayId && !razorpayActive && (
                  <input className={inputCls} placeholder="yourname@okbank" value={upiId}
                    onChange={(e) => setUpiId(e.target.value)} />
                )}
                {method === 'CARD' && !selectedSavedPayId && !razorpayActive && (
                  <input className={inputCls} placeholder="Card number" inputMode="numeric" value={card}
                    onChange={(e) => setCard(e.target.value)} />
                )}
                {method === 'NETBANKING' && !razorpayActive && (
                  <select className={inputCls} value={bank} onChange={(e) => setBank(e.target.value)}>
                    {['HDFC Bank', 'SBI', 'ICICI Bank', 'Axis Bank', 'Kotak'].map((b) => <option key={b}>{b}</option>)}
                  </select>
                )}
              </div>
              {!selectedSavedPayId && (method === 'UPI' || method === 'CARD')
                && (method === 'UPI' ? upiId.trim() : card.trim()) && (
                <label className="mt-2.5 flex cursor-pointer items-center gap-2 text-[13px] font-display font-semibold" style={{ color: ink }}>
                  <input type="checkbox" checked={savePay} onChange={(e) => setSavePay(e.target.checked)}
                    className="h-4 w-4 accent-[#124A2A]" />
                  Save this {method === 'UPI' ? 'UPI ID' : 'card'} to my profile for next time
                </label>
              )}
              <p className="mt-auto pt-1.5 text-[11px] leading-snug" style={{ color: muted }}>
                {razorpayActive ? (
                  payConfig?.testMode
                    ? <>Razorpay <b>test mode</b> — no real money moves. Test UPI <b>success@razorpay</b> / <b>failure@razorpay</b>, test card <b>4111 1111 1111 1111</b> (any future expiry/CVV). Cash on delivery and Suvai wallet work as usual.</>
                    : 'Payments are processed securely by Razorpay. Cash on delivery and Suvai wallet work as usual.'
                ) : (
                  <span className="block rounded-lg border border-amber-500/50 bg-amber-500/10 px-2.5 py-2 text-amber-800 dark:text-amber-200">
                    <b>Razorpay test keys not configured</b> — Card/UPI/Net banking will use <b>simulated payment</b> (Razorpay will not open).
                    Run <b>setup-razorpay.ps1</b>, enter your <b>rzp_test_…</b> keys, restart backend, then refresh.
                    {payConfigError ? ' Payment config could not be loaded from backend.' : ''}
                  </span>
                )}
              </p>
            </section>
          </div>

          {/* ---------- Right bill summary ---------- */}
          <aside className="animate-fade-up lg:min-h-0" style={{ animationDelay: '100ms' }}>
            <section className="flex flex-col overflow-hidden rounded-[1.4rem] border shadow-card lg:h-full"
              style={cardStyle} aria-label="Bill summary">
              <div className="kolam-gold px-5 py-3.5" style={{ background: `linear-gradient(115deg, #0E3A21, ${DEEP} 60%, #176B34)` }}>
                <h2 className="font-display text-xl font-extrabold" style={{ color: CREAM }}>Bill Summary</h2>
                <p className="text-[13px]" style={{ color: 'rgba(255,243,226,.85)' }}>
                  {cart.itemCount} item{cart.itemCount === 1 ? '' : 's'} from {cart.restaurantName}
                </p>
              </div>
              <div className="flex min-h-0 flex-1 flex-col px-5 py-3.5">
                <div className="min-h-0 overflow-y-auto pr-1 text-sm lg:max-h-[168px]">
                  {cart.items.map((i) => (
                    <div key={i.id} className="flex items-baseline justify-between gap-3 border-b border-dashed py-1.5 last:border-0"
                      style={{ borderColor: borderC }}>
                      <span style={{ color: ink }}>{i.quantity} × {i.name}
                        {i.addons.length > 0 && <span className="block text-[11px] leading-tight" style={{ color: muted }}>{i.addons.join(', ')}</span>}
                      </span>
                      <span className="shrink-0 font-display font-semibold" style={{ color: ink }}>₹{i.lineTotal}</span>
                    </div>
                  ))}
                </div>

                {/* Coupon */}
                <div className="mt-3">
                  {coupons.filter((c) => c.eligible).slice(0, 2).length > 0 && !coupon && (
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      {coupons.filter((c) => c.eligible).slice(0, 2).map((c) => (
                        <button key={c.code} disabled={couponBusy} onClick={() => applyCoupon(c.code)}
                          className="rounded-lg border border-dashed px-2.5 py-1.5 text-left transition hover:opacity-80 active:scale-[0.98]"
                          style={{ borderColor: gold, background: 'rgb(var(--suvai-cream))' }}>
                          <span className="font-display text-[13px] font-bold" style={{ color: primary }}>{c.code}</span>
                          <span className="ml-1.5 text-[11px]" style={{ color: muted }}>Save ₹{c.discount}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="flex items-center gap-2 rounded-xl border px-3 py-1"
                    style={{ borderColor: borderC, background: 'rgb(var(--suvai-cream))' }}>
                    <input className="min-w-0 flex-1 bg-transparent py-1.5 text-sm uppercase outline-none placeholder:normal-case"
                      style={{ color: ink }} placeholder="Have a coupon code?" aria-label="Coupon code"
                      value={couponInput} onChange={(e) => setCouponInput(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') applyCoupon(couponInput.trim()); }} />
                    <button disabled={couponBusy} onClick={() => applyCoupon(couponInput.trim())}
                      className="shrink-0 font-display text-sm font-semibold transition hover:opacity-75 active:scale-95"
                      style={{ color: accent }}>{couponBusy ? <SuvaiSpinner size={18} tone="gold" label="Applying…" /> : 'Apply'}</button>
                  </div>
                  {couponMsg && <p className={`animate-pop mt-1.5 text-[13px] font-semibold ${couponMsgFading ? 'toast-fading' : ''}`} style={{ color: accent }}>{couponMsg}</p>}
                  {coupon && (
                    <button onClick={() => { setCoupon(null); setCouponMsg(null); localStorage.removeItem(CART_COUPON_KEY); }}
                      className="mt-1 text-[13px] font-semibold" style={{ color: primary }}>Remove {coupon.code} ✕</button>
                  )}
                </div>

                <div className="mt-3 space-y-1.5 text-sm">
                  <Row label="Item subtotal" value={`₹${bill.itemSubtotal}`} />
                  {savings > 0 && <Row label={`Coupon ${coupon?.code ?? ''} savings`} value={`− ₹${savings}`} green />}
                  <Row label="Delivery fee" value={deliveryFee === 0 ? 'FREE' : `₹${deliveryFee}`} green={deliveryFee === 0} />
                  <Row label="GST (5%)" value={`₹${bill.gst}`} />
                  <Row label="Platform fee" value={`₹${bill.platformFee}`} />
                  {tip > 0 && <Row label="Delivery partner tip" value={`₹${tip}`} />}
                </div>
                <div className="mt-2.5 flex items-baseline justify-between border-t border-dashed pt-2.5"
                  style={{ borderColor: borderC }}>
                  <span className="font-display text-lg font-bold" style={{ color: ink }}>To Pay</span>
                  <span className="font-display text-[26px] font-extrabold leading-none" style={{ color: ink }}>₹{total}</span>
                </div>
                {savings > 0 && (
                  <div className="mt-2 rounded-full px-3 py-1.5 text-center text-[13px] font-bold"
                    style={{ background: 'rgb(var(--suvai-accent-soft))', color: accent }}>
                    You’re saving ₹{savings} on this order
                  </div>
                )}

                {state === 'declined' && error && (
                  <div className="animate-pop tone-danger mt-3 rounded-xl px-3.5 py-2.5 text-sm font-medium">
                    {error}
                    <span className="block text-[11px] leading-tight">Your cart is safe — retry or choose another payment method.</span>
                  </div>
                )}

                <div className="mt-auto pt-3.5">
                  {placeBtn('hidden lg:flex')}
                  <p className="mt-2.5 hidden items-center justify-center gap-1.5 text-xs font-medium lg:flex" style={{ color: muted }}>
                    🛡 Safe &amp; Hygienic · On-time Delivery · Fresh Ingredients
                  </p>
                  <p className="font-script mt-1 hidden text-center text-lg lg:block" style={{ color: primary }}>
                    from our kitchen to your home, with love
                  </p>
                </div>
              </div>
            </section>
          </aside>
        </div>
      </div>

      {/* Mobile sticky place-order bar */}
      <div className="fixed inset-x-0 bottom-0 z-40 px-4 pb-4 lg:hidden">
        {placeBtn('shadow-2xl')}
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

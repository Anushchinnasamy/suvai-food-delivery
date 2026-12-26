export interface AreaView {
  id: number;
  name: string;
  city: string;
  restaurantCount: number;
}

export interface CategoryView {
  name: string;
  imageUrl: string;
}

export interface RestaurantView {
  id: number;
  name: string;
  area: string;
  cuisines: string;
  rating: number;
  ratingCount: number;
  deliveryTime: string;
  deliveryTimeMin: number;
  costForTwo: number;
  offerText: string | null;
  offerPercent: number;
  pureVeg: boolean;
  openNow: boolean;
  distanceKm: number;
  imageUrl: string;
}

export interface DishView {
  id: number;
  category: string;
  name: string;
  description: string | null;
  price: number;
  veg: boolean;
  bestseller: boolean;
  rating: number | null;
  imageUrl: string | null;
  /** Meal slots this dish is served in, e.g. ['BREAKFAST', 'DINNER']. */
  mealTags?: string[] | null;
  /** e.g. 'Mild' | 'Medium' | 'Hot', when the kitchen declares one. */
  spiceLevel?: string | null;
  calories?: number | null;
  proteinGrams?: number | null;
  kidsFriendly?: boolean | null;
  diabeticFriendly?: boolean | null;
}

/** Meal slots understood by GET /api/v1/catalog/dishes?meal=… */
export type MealTag = 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACKS' | 'DESSERTS';

/**
 * A dish as returned by GET /api/v1/catalog/dishes — the cross-restaurant
 * "meal time" feed. Carries its restaurant so a card can deep-link
 * straight into that restaurant's menu.
 */
export interface DishCardView {
  id: number;
  name: string;
  category: string;
  description: string | null;
  price: number;
  veg: boolean;
  bestseller: boolean;
  rating: number | null;
  imageUrl: string | null;
  mealTags?: string[] | null;
  spiceLevel?: string | null;
  calories?: number | null;
  proteinGrams?: number | null;
  kidsFriendly?: boolean | null;
  diabeticFriendly?: boolean | null;
  restaurantId: number;
  restaurantName: string;
  area: string;
}

export interface MenuView {
  restaurant: RestaurantView;
  categories: string[];
  dishes: DishView[];
}

export interface PageResponse<T> {
  items: T[];
  page: number;
  size: number;
  totalItems: number;
  totalPages: number;
  hasMore: boolean;
}

export interface OtpIssued {
  mobile: string;
  demo: boolean;
  demoOtp: string | null;
  expiresInSeconds: number;
}

export interface CartBill { itemSubtotal:number; deliveryFee:number; gst:number; platformFee:number; total:number;
  freeDeliveryThreshold:number; amountToFreeDelivery:number; freeDeliveryUnlocked:boolean; }
export interface CartItemView { id:number; dishId:number; name:string; veg:boolean; unitPrice:number;
  addonTotal:number; addons:string[]; spiceLevel:string|null; instructions:string|null; quantity:number; lineTotal:number; }
export interface CartView { id:number|null; userId:number; restaurantId:number|null; restaurantName:string|null;
  items:CartItemView[]; itemCount:number; bill:CartBill; }
export interface CouponView { code:string; description:string; discountType:string; discountValue:number;
  minOrder:number; maxDiscount:number; eligible:boolean; discount:number; reason:string; }
export interface OrderItemView { dishId:number; name:string; veg:boolean; unitPrice:number; addonTotal:number;
  addons:string[]; spiceLevel:string|null; instructions:string|null; quantity:number; lineTotal:number; }
export interface AssignedPartnerView { id:number; name:string; phone:string; area:string; vehicle:string|null; online:boolean; rating:number; trips:number; }
export interface OrderView { id:number; orderCode:string; userId?:number; status:string; restaurantName:string; restaurantId:number;
  items:OrderItemView[]; address:string; addressLabel:string|null; receiverName:string; receiverPhone:string;
  instructions:string|null; contactless:boolean; scheduledAt:string|null; couponCode:string|null;
  itemSubtotal:number; couponDiscount:number; deliveryFee:number; gst:number; platformFee:number; tip:number;
  total:number; paymentMethod:string; paymentStatus:string; paymentRef:string|null; etaMinutes:number;
  originalEtaMinutes?:number; originalEtaAt?:string|null; etaAt?:string|null; etaUpdatedAt?:string|null;
  delayed?:boolean; delayMinutes?:number; createdAt:string;
  paymentProvider?:string|null; razorpayKeyId?:string|null; razorpayOrderId?:string|null;
  amountPaise?:number; testMode?:boolean; deliveryPartner?:AssignedPartnerView|null; assignedAt?:string|null;
  events?: OrderEventView[]; }
export interface PaymentConfig { provider:string; razorpayEnabled?:boolean; testMode:boolean; keyId:string|null; }
export interface LocalCartItem { dishId:number; restaurantId:number; restaurantName:string; name:string;
  price:number; veg:boolean; quantity:number; }
export function localBill(items: LocalCartItem[]): CartBill {
  const subtotal = items.reduce((a,i)=>a+i.price*i.quantity,0);
  if (subtotal<=0) return { itemSubtotal:0,deliveryFee:0,gst:0,platformFee:0,total:0,
    freeDeliveryThreshold:299,amountToFreeDelivery:299,freeDeliveryUnlocked:false };
  const deliveryFee = subtotal>=299?0:29; const gst=Math.round(subtotal*0.05);
  return { itemSubtotal:subtotal,deliveryFee,gst,platformFee:5,total:subtotal+deliveryFee+gst+5,
    freeDeliveryThreshold:299,amountToFreeDelivery:Math.max(0,299-subtotal),freeDeliveryUnlocked:deliveryFee===0 };
}

// ---- Phase 4: tracking / notifications / profile ----
export interface TrackingStep { status:string; label:string; state:'done'|'current'|'pending'; at:string|null; }
export interface PartnerView { name:string; rating:number; trips:number; vehicle:string; phone:string; }
export interface TrackingView { orderCode:string; status:string; headline:string; restaurantName:string;
  restaurantId:number; address:string; receiverName:string; items:OrderItemView[]; total:number;
  paymentMethod:string; paymentStatus:string; etaMinutes:number; originalEtaMinutes?:number;
  originalEtaAt?:string|null; etaAt?:string|null; etaUpdatedAt?:string|null; delayed?:boolean;
  delayMinutes?:number; distanceKm:number; totalDistanceKm:number;
  progress:number; deliveryOtp:string; partner:PartnerView|null; timeline:TrackingStep[];
  cancellable:boolean; foodRating:number|null; partnerRating:number|null; ratingComment:string|null;
  tipAdded:number; orderCreatedAt:string; }
export interface NotificationView { id:number; type:string; title:string; body:string;
  orderId:string|null; read:boolean; createdAt:string; }
export interface ProfileView { userId:number; name:string; email:string|null; mobile:string|null;
  referralCode:string; walletBalance:number; loyaltyPoints:number; }
export interface AddressView { id:number; label:string; flat:string; street:string; landmark:string|null;
  city:string; pinCode:string|null; receiverName:string|null; receiverPhone:string|null; isDefault:boolean; }
export interface FavouriteView { restaurantId:number; name:string|null; area:string|null; cuisines:string|null;
  rating:number|null; deliveryTime:string|null; costForTwo:number|null; offerText:string|null;
  pureVeg:boolean|null; openNow:boolean|null; distanceKm:number|null; imageUrl:string|null; }
export interface WalletTxView { id:number; type:string; amount:number; balanceAfter:number; reason:string;
  orderId:string|null; createdAt:string; }
export interface WalletView { balance:number; transactions:WalletTxView[]; }
export interface ProfileCouponView { code:string; description:string; discountType:string; discountValue:number;
  minOrder:number; maxDiscount:number; status:string; }
export interface ReferralView { referralCode:string; rewardPerReferral:number; totalEarned:number;
  rewards:{ referredUserId:number; amount:number; orderId:string; status:string; createdAt:string }[]; }
export interface SettingsView { notificationsEnabled:boolean; vegOnly:boolean; language:string; }
export interface HelpView { id:number; category:string; message:string; orderId:string|null; status:string; createdAt:string; }
export interface PaymentMethodView { id:number; type:string; label:string; detailMasked:string; isDefault:boolean; }
export interface LoyaltyView { points:number;
  transactions:{ points:number; reason:string; orderId:string; createdAt:string }[]; }
export const ACTIVE_STATUSES = ['PLACED','ACCEPTED','PREPARING','WAITING_PARTNER_ASSIGNMENT','PARTNER_ASSIGNED','PICKED_UP','ON_THE_WAY','NEARBY'];
export function statusLabel(status:string):string {
  return ({ PLACED:'Order placed', ACCEPTED:'Accepted', PREPARING:'Being prepared', WAITING_PARTNER_ASSIGNMENT:'Waiting for partner assignment',
    PARTNER_ASSIGNED:'Partner assigned', PICKED_UP:'Picked up', ON_THE_WAY:'On the way',
    NEARBY:'Nearby', DELIVERED:'Delivered', CANCELLED:'Cancelled' } as Record<string,string>)[status] ?? status;
}

/* ---- Phase C: AI taste assistant / meal intelligence / group order ---- */
export interface AiDishView {
  id: number; name: string; price: number; veg: boolean;
  imageUrl?: string | null; restaurantId: number; restaurantName: string;
  area?: string | null; calories?: number | null; proteinGrams?: number | null;
  spiceLevel?: string | null; kidsFriendly?: boolean | null; diabeticFriendly?: boolean | null;
}
export interface AiChatResponse {
  reply: string; provider?: string | null; dishes?: AiDishView[] | null; intent?: string | null;
}
export interface MealContextView {
  meal?: string | null; bannerTitle?: string | null; bannerSubtitle?: string | null;
  festivalName?: string | null; festivalMessage?: string | null;
  currentMeal?: string | null;
  festival?: { name?: string; greeting?: string; subtitle?: string } | null;
  tiffinTime?: boolean | null; recommendedMeal?: string | null; fasting?: boolean | null;
}

export interface OrderEventView { fromStatus:string|null; toStatus:string; note:string|null; createdAt:string; }
/** GET /api/v1/orders/admin/orders/{code} — complete admin order detail. */
export interface AdminOrderDetail {
  order: OrderView;
  customer: { userId:number; accountName:string|null; email:string|null; mobile:string|null;
    receiverName:string|null; receiverPhone:string|null };
  address: { label:string|null; flat:string|null; street:string|null; landmark:string|null;
    city:string|null; pinCode:string|null; fullAddress:string };
  restaurant: { id:number; name:string; area:string|null; cuisines:string|null;
    rating:number|null; ratingCount:number|null; deliveryTime:string|null;
    costForTwo:number|null; pureVeg:boolean|null; openNow:boolean|null; phone:string|null };
  group: { code:string; hostUserId:number; hostName:string; status:string; createdAt:string;
    memberCount:number; itemCount:number; subtotal:number; deliveryFee:number;
    grandTotal:number; orderedAt:string|null;
    members:{ userId:number; displayName:string; host:boolean; itemCount:number;
      subtotal:number; equalShare:number }[] } | null;
  codCollectAmount: number;
  updatedAt: string;
}

/* ---- Partner dashboards (restaurant / delivery) ---- */
/** GET/PUT /api/v1/catalog/partner/restaurant — the linked restaurant. */
export interface PartnerRestaurant {
  id: number; name: string; areaId: number; area: string; cuisines: string;
  rating: number; ratingCount: number; deliveryTimeMin: number; deliveryTimeMax: number;
  costForTwo: number; offerText: string | null; offerPercent: number;
  pureVeg: boolean; openNow: boolean; active: boolean; distanceKm: number;
  imageUrl: string; dishCount: number;
}
/** /api/v1/catalog/partner/dishes — dishes of the linked restaurant. */
export interface PartnerDish {
  id: number; restaurantId: number; restaurantName: string; area: string;
  category: string; name: string; description: string | null; price: number;
  veg: boolean; bestseller: boolean; rating: number | null; imageUrl: string | null;
  /** Comma-separated (admin contract) or list, depending on serializer. */
  mealTags: string | string[] | null; spiceLevel: string | null; available: boolean;
}
/** GET/PUT /api/v1/orders/partner/delivery/profile — the linked rider. */
export interface DeliveryProfile {
  id: number; name: string; phone: string; area: string; vehicle: string | null;
  online: boolean; active: boolean; linkedUserId: number | null;
  rating: number; trips: number; activeOrders?: number; activeOrderCount?: number;
}
/** Partner order detail endpoints return the complete detail shape. */
export type PartnerOrderDetail = AdminOrderDetail;

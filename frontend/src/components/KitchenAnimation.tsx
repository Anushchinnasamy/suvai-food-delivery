/**
 * Live kitchen scene for tracking, driven by order status:
 *  PLACED                  -> order ticket received at the counter
 *  ACCEPTED / PREPARING    -> dosa on a hot tawa, steam + flame,
 *                             then packing onto a banana leaf
 *  PARTNER_ASSIGNED /
 *  PICKED_UP / ON_THE_WAY /
 *  NEARBY                  -> rider on the road
 *  DELIVERED               -> celebration burst
 * Pure CSS/SVG animation (classes in index.css); every animation is
 * disabled under prefers-reduced-motion, leaving a static scene.
 */
export function KitchenAnimation({ status, restaurantName }: {
  status: string;
  restaurantName?: string;
}) {
  const stage =
    status === 'DELIVERED' ? 'delivered'
    : ['PARTNER_ASSIGNED', 'PICKED_UP', 'ON_THE_WAY', 'NEARBY'].includes(status) ? 'rider'
    : ['ACCEPTED', 'PREPARING', 'WAITING_PARTNER_ASSIGNMENT'].includes(status) ? 'cooking'
    : status === 'CANCELLED' ? 'cancelled'
    : 'placed';

  const caption =
    stage === 'placed' ? 'Order received — the kitchen has your ticket'
    : stage === 'cooking' ? (status === 'ACCEPTED'
        ? 'Accepted — the tawa is heating up'
        : status === 'WAITING_PARTNER_ASSIGNMENT'
          ? 'Packed fresh — waiting for partner assignment'
          : 'On the tawa, then packed fresh on a banana leaf')
    : stage === 'rider' ? (status === 'PARTNER_ASSIGNED'
        ? 'Your rider is heading to the kitchen'
        : 'Your rider is on the way with your food')
    : stage === 'delivered' ? 'Delivered — sapadu ready, enjoy!'
    : 'This order was cancelled';

  return (
    <section aria-label={`Live kitchen: ${caption}`}
      className="kolam-gold relative overflow-hidden rounded-card border border-suvai-gold/50 shadow-card"
      style={{ background: 'linear-gradient(135deg,#124A2A,#0E3A21 55%,#102018)' }}>
      <div className="flex items-center gap-4 px-5 py-4">
        <div className="kitchen-scene relative h-[104px] w-[132px] shrink-0" aria-hidden>
          {stage === 'placed' && (
            <>
              <div className="kitchen-ticket absolute left-1/2 top-3 w-16 -translate-x-1/2 rounded-lg bg-[#FFF3E2] px-2.5 py-2 shadow-lg">
                <div className="h-1.5 rounded-full bg-[#124A2A]/70" />
                <div className="mt-1.5 h-1.5 w-3/4 rounded-full bg-[#B5441A]/60" />
                <div className="mt-1.5 h-1.5 w-1/2 rounded-full bg-[#124A2A]/40" />
                <div className="mt-2 flex gap-[3px]">
                  {[0, 1, 2, 3, 4, 5].map((i) => (
                    <span key={i} className="h-3 w-[3px] bg-[#1B3A28]" style={{ opacity: i % 2 ? 0.45 : 0.9 }} />
                  ))}
                </div>
              </div>
              <span className="kitchen-bell absolute bottom-2 left-1/2 -translate-x-1/2 text-2xl">🛎️</span>
              <span className="kitchen-ring absolute bottom-1 left-1/2 h-8 w-8 -translate-x-1/2 rounded-full border-2 border-[#F0CD82]" />
            </>
          )}

          {stage === 'cooking' && (
            <>
              {/* steam */}
              <span className="kitchen-steam" style={{ left: 38 }} />
              <span className="kitchen-steam" style={{ left: 62, animationDelay: '.45s' }} />
              <span className="kitchen-steam" style={{ left: 86, animationDelay: '.9s' }} />
              {/* dosa on the tawa */}
              <div className="absolute left-1/2 top-[38px] -translate-x-1/2">
                <div className="kitchen-dosa relative h-9 w-24 rounded-[50%] shadow-inner"
                  style={{ background: 'radial-gradient(ellipse at 50% 45%, #F6D98B 0%, #E8B34B 55%, #C47F22 100%)' }}>
                  <span className="absolute left-1/2 top-1/2 h-3.5 w-10 -translate-x-1/2 -translate-y-1/2 rounded-[50%]"
                    style={{ background: 'radial-gradient(ellipse,#D97B2B,#B5441A)' }} />
                </div>
                <div className="mx-auto -mt-1.5 h-3 w-28 rounded-[50%] bg-[#2B2B2B] shadow-lg" />
              </div>
              {/* flames */}
              <div className="absolute bottom-[16px] left-1/2 flex -translate-x-1/2 items-end gap-1">
                {[14, 22, 30, 22, 14].map((h, i) => (
                  <span key={i} className="kitchen-flame block w-3 rounded-t-full"
                    style={{
                      height: h, animationDelay: `${i * 0.13}s`,
                      background: 'linear-gradient(to top,#B5441A,#E86A33 55%,#F0CD82)',
                    }} />
                ))}
              </div>
              <div className="absolute bottom-[10px] left-1/2 h-2 w-24 -translate-x-1/2 rounded-full bg-black/50" />
              {/* banana leaf packing, sliding in */}
              <svg viewBox="0 0 24 24" fill="#2E9E57" aria-hidden
                className="kitchen-leaf absolute -right-1 bottom-1 h-10 w-10">
                <path d="M20 4C10 4 4 10 4 20c10 0 16-6 16-16Z" />
              </svg>
            </>
          )}

          {stage === 'rider' && (
            <>
              <div className="kitchen-road absolute bottom-4 left-0 right-0 h-2 rounded-full bg-white/15">
                <span className="kitchen-road-dash" />
              </div>
              <div className="kitchen-rider absolute bottom-5 left-2 text-[44px] leading-none">🛵</div>
              <span className="kitchen-speed absolute bottom-12 left-0 h-[3px] w-8 rounded-full bg-[#F0CD82]/80" />
              <span className="kitchen-speed absolute bottom-8 left-2 h-[3px] w-6 rounded-full bg-[#F0CD82]/60" style={{ animationDelay: '.3s' }} />
              <span className="absolute right-1 top-2 text-xl">🏠</span>
            </>
          )}

          {stage === 'delivered' && (
            <>
              {['#F0CD82', '#E86A33', '#4CC26B', '#FFF3E2', '#D9A441', '#E86A33', '#4CC26B', '#F0CD82'].map((c, i) => (
                <span key={i} className="kitchen-confetti"
                  style={{
                    background: c, left: `${8 + i * 12}%`,
                    animationDelay: `${(i % 4) * 0.22}s`,
                    transform: `rotate(${i * 37}deg)`,
                  }} />
              ))}
              <div className="kitchen-celebrate absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-center">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#E3F0DF] shadow-glow">
                  <svg viewBox="0 0 52 52" className="h-9 w-9" aria-hidden>
                    <path className="check-draw" fill="none" stroke="#176B34" strokeWidth="5"
                      strokeLinecap="round" strokeLinejoin="round" d="M14 27l8 8 16-17" />
                  </svg>
                </div>
                <div className="mt-1 text-xl" aria-hidden>🎉</div>
              </div>
            </>
          )}

          {stage === 'cancelled' && (
            <div className="absolute inset-0 flex items-center justify-center text-4xl opacity-70">🍽️</div>
          )}
        </div>

        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.28em] text-[#F0CD82]">
            Live from the kitchen
          </p>
          <h2 className="mt-1 font-display text-lg font-extrabold leading-snug text-[#F6E3B4] sm:text-xl">
            {caption}
          </h2>
          {restaurantName && (
            <p className="mt-0.5 truncate text-sm text-white/75">{restaurantName}</p>
          )}
          <p className="font-script mt-1 text-base text-[#F0CD82]">served hot, always</p>
        </div>
      </div>
    </section>
  );
}

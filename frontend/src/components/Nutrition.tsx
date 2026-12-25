/**
 * Nutrition display + filters shared by Home dish picks and Menu.
 * Thresholds mirror the catalog API params:
 *   High protein  -> minProtein=15
 *   Low calorie   -> maxCalories=400
 *   Kids / Diabetic -> kidsFriendly / diabeticFriendly=true
 *   Spice select  -> spice=Mild|Medium|Hot
 */
export interface NutritionFilterState {
  highProtein: boolean;
  kidsFriendly: boolean;
  diabeticFriendly: boolean;
  lowCalorie: boolean;
  spice: string; // '' | 'Mild' | 'Medium' | 'Hot'
}
export const EMPTY_NUTRITION_FILTERS: NutritionFilterState = {
  highProtein: false, kidsFriendly: false, diabeticFriendly: false, lowCalorie: false, spice: '',
};
export const HIGH_PROTEIN_MIN = 15;
export const LOW_CALORIE_MAX = 400;

export function nutritionActive(f: NutritionFilterState): boolean {
  return f.highProtein || f.kidsFriendly || f.diabeticFriendly || f.lowCalorie || !!f.spice;
}

/** Append the API params for GET /api/v1/catalog/dishes. */
export function applyNutritionParams(params: URLSearchParams, f: NutritionFilterState) {
  if (f.highProtein) params.set('minProtein', String(HIGH_PROTEIN_MIN));
  if (f.lowCalorie) params.set('maxCalories', String(LOW_CALORIE_MAX));
  if (f.kidsFriendly) params.set('kidsFriendly', 'true');
  if (f.diabeticFriendly) params.set('diabeticFriendly', 'true');
  if (f.spice) params.set('spice', f.spice);
}

interface NutritionDish {
  calories?: number | null; proteinGrams?: number | null; spiceLevel?: string | null;
  kidsFriendly?: boolean | null; diabeticFriendly?: boolean | null;
}

/** Client-side equivalent (menu screen filters its loaded dishes). */
export function matchesNutrition(d: NutritionDish, f: NutritionFilterState): boolean {
  if (f.highProtein && !((d.proteinGrams ?? 0) >= HIGH_PROTEIN_MIN)) return false;
  if (f.lowCalorie && !(d.calories != null && d.calories <= LOW_CALORIE_MAX)) return false;
  if (f.kidsFriendly && !d.kidsFriendly) return false;
  if (f.diabeticFriendly && !d.diabeticFriendly) return false;
  if (f.spice && (d.spiceLevel ?? '').toLowerCase() !== f.spice.toLowerCase()) return false;
  return true;
}

const FlameIcon = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z" />
  </svg>
);

/** kcal / protein / spice (+ kids / diabetic) badges; renders nothing when unknown. */
export function NutritionBadges({ dish, showFlags = true }: { dish: NutritionDish; showFlags?: boolean }) {
  const badges: JSX.Element[] = [];
  if (dish.calories != null) {
    badges.push(
      <span key="kcal" title="Estimated calories" className="inline-flex items-center gap-1 rounded-full bg-suvai-accentSoft px-2 py-0.5 text-[11px] font-bold text-suvai-accent">
        ~{Math.round(dish.calories)} kcal est.
      </span>,
    );
  }
  if (dish.proteinGrams != null) {
    badges.push(
      <span key="protein" title="Protein" className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold"
        style={{ background: 'rgb(var(--suvai-gold) / 0.16)', color: 'rgb(var(--suvai-gold))' }}>
        {Number.isInteger(dish.proteinGrams) ? dish.proteinGrams : dish.proteinGrams.toFixed(1)}g protein
      </span>,
    );
  }
  if (dish.spiceLevel) {
    badges.push(
      <span key="spice" title="Spice level" className="tone-warn inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold">
        <FlameIcon />{dish.spiceLevel}
      </span>,
    );
  }
  if (showFlags && dish.kidsFriendly) {
    badges.push(
      <span key="kids" className="inline-flex items-center rounded-full bg-suvai-accentSoft px-2 py-0.5 text-[11px] font-bold text-suvai-accent">
        Kids friendly
      </span>,
    );
  }
  if (showFlags && dish.diabeticFriendly) {
    badges.push(
      <span key="diabetic" className="inline-flex items-center rounded-full bg-suvai-accentSoft px-2 py-0.5 text-[11px] font-bold text-suvai-accent">
        Diabetic friendly
      </span>,
    );
  }
  if (badges.length === 0) return null;
  return <span className="flex flex-wrap items-center gap-1.5">{badges}</span>;
}

const CHIPS: { key: keyof Omit<NutritionFilterState, 'spice'>; label: string }[] = [
  { key: 'highProtein', label: 'High protein' },
  { key: 'kidsFriendly', label: 'Kids friendly' },
  { key: 'diabeticFriendly', label: 'Diabetic friendly' },
  { key: 'lowCalorie', label: 'Low calorie' },
];

/** Filter chips + spice select row (scrollable on mobile). */
export function NutritionFilters({ value, onChange }: {
  value: NutritionFilterState;
  onChange: (next: NutritionFilterState) => void;
}) {
  return (
    <div className="no-scrollbar -mx-4 flex min-w-0 max-w-full items-center gap-2 overflow-x-auto px-4 py-1 sm:mx-0 sm:flex-wrap sm:px-0"
      role="group" aria-label="Nutrition filters">
      {CHIPS.map((c) => {
        const on = value[c.key];
        return (
          <button key={c.key} type="button" aria-pressed={on}
            onClick={() => onChange({ ...value, [c.key]: !on })}
            className={`shrink-0 rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition duration-300 active:scale-95 ${
              on
                ? 'btn-deep border-transparent shadow-glow'
                : 'border-suvai-border bg-suvai-surface text-suvai-muted shadow-card hover:border-suvai-gold hover:text-suvai-ink'}`}>
            {c.label}
          </button>
        );
      })}
      <label className={`flex shrink-0 items-center gap-1.5 rounded-full border py-1 pl-3 pr-1.5 text-[13px] font-semibold shadow-card transition ${
        value.spice ? 'border-suvai-gold bg-suvai-surface text-suvai-ink' : 'border-suvai-border bg-suvai-surface text-suvai-muted'}`}>
        <span className="text-suvai-primary"><FlameIcon /></span>
        <span className="sr-only">Spice level</span>
        <select value={value.spice} aria-label="Spice level"
          onChange={(e) => onChange({ ...value, spice: e.target.value })}
          className="cursor-pointer rounded-full bg-transparent py-0.5 pr-1 font-semibold text-suvai-ink outline-none">
          <option value="">Any spice</option>
          <option value="Mild">Mild</option>
          <option value="Medium">Medium</option>
          <option value="Hot">Hot</option>
        </select>
      </label>
      {nutritionActive(value) && (
        <button type="button" onClick={() => onChange(EMPTY_NUTRITION_FILTERS)}
          className="animate-pop shrink-0 rounded-full bg-suvai-primary px-3 py-1.5 text-xs font-bold text-white shadow-glow transition active:scale-95">
          Clear ×
        </button>
      )}
    </div>
  );
}

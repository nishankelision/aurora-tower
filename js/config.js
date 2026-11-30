// tower dimensions (metres)
export const FLOORS = 22;
export const FH = 3.4;          // floor-to-floor
export const SLAB = 0.35;
export const W = 16, D = 16;    // footprint
export const TOP = FLOORS * FH;
export const ACTIVE = 15;       // floor preselected on load

export const floorY = n => (n - 1) * FH;   // underside of floor n's slab

export const unitFor = n => {
  if (n === FLOORS) return { unit: 'Penthouse, 4-bed', meta: '420 m² · rooftop terrace with plunge pool' };
  if (n >= 15)     return { unit: '3-bed residence with study', meta: '214 m² · 48 m² sea-view terrace' };
  return               { unit: '2-bed residence with den', meta: '148 m² · 32 m² sea-view terrace' };
};

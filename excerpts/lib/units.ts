/**
 * Ingredient units depend on what kind of ingredient it is (picked first, then the unit):
 *  liquid  -> ml, l          (milk, syrup, oil)
 *  powder  -> mg, g, kg      (spices and additives in mg, flour and sugar in kg)
 *  solid   -> g, kg, pc      (meat and vegetables by weight, cups and lids by the piece)
 * Stock, recipes and the unit cost are all kept in the item's own unit.
 */
export type Unit = 'mg' | 'g' | 'kg' | 'ml' | 'l' | 'pc';
export type Form = 'liquid' | 'powder' | 'solid';

export const FORMS: Form[] = ['liquid', 'powder', 'solid'];
export const UNITS_BY_FORM: Record<Form, Unit[]> = {
  liquid: ['ml', 'l'],
  powder: ['mg', 'g', 'kg'],
  solid: ['g', 'kg', 'pc'],
};
export const ALL_UNITS: Unit[] = ['mg', 'g', 'kg', 'ml', 'l', 'pc'];
export const defaultUnit = (f: Form): Unit => (f === 'liquid' ? 'ml' : 'g');

/** Units that can be converted into each other (mg-g-kg, ml-l). A piece stays a piece. */
export const unitFamily = (u: Unit, form?: Form): Unit[] => {
  const fam: Unit[] = u === 'mg' || u === 'g' || u === 'kg' ? ['mg', 'g', 'kg'] : u === 'ml' || u === 'l' ? ['ml', 'l'] : ['pc'];
  // with the kind known, only its units: a solid g item is weighed in g · kg, never mg
  return form && UNITS_BY_FORM[form].includes(u) ? fam.filter((x) => UNITS_BY_FORM[form].includes(x)) : fam;
};
const FACTOR: Record<Unit, number> = { mg: 0.001, g: 1, kg: 1000, ml: 1, l: 1000, pc: 1 };
export function convertUnit(qty: number, from: Unit, to: Unit): number {
  if (from === to) return qty;
  if (!unitFamily(from).includes(to)) return Number.NaN;
  return (qty * FACTOR[from]) / FACTOR[to];
}
/** Rounds away binary noise (0.1 * 3 = 0.30000000000000004) without losing real precision. */
export const tidy = (n: number) => Math.round(n * 1e6) / 1e6;

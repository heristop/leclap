// The slow-motion beat of a comparison pane: a piecewise setpts that stretches (or speeds up) `span` seconds from
// `at` by 1 / factor. Read by the pane's body and, when the pane draws a cursor, by the cursor's chain, which slows the
// capture before it draws.

import type { Filter } from '../../core/types';
import type { ComparisonLayout } from '../../schemas/layout.schemas';
import { fmt } from '../../core/motion/hermite';

export function slowmoFilter(layout: ComparisonLayout): Filter[] {
  const { slowmo } = layout;

  if (!slowmo) return [];

  const [at, span, factor] = [fmt(slowmo.at), fmt(slowmo.span), fmt(slowmo.factor)];
  const expr = `if(lt(T,${at}),T,if(lt(T,${at}+${span}),${at}+(T-${at})/${factor},T+${span}*(1/${factor}-1)))/TB`;

  return [{ type: 'setpts', value: `'${expr}'` }];
}

import type { DecodedParameters, HeuristicName } from "#shared/parameters"

import type { Heuristic } from "./heuristic.ts"
import { PlainHighs } from "./plain-highs.ts"
import { RelaxAndFix } from "./relax-and-fix.ts"
import { RandomLns } from "./random-lns.ts"
import { Rins } from "./rins.ts"

// Every heuristic a job can name. To add one: its name in `HeuristicName`, a class implementing
// `Heuristic`, and an entry here; the type check fails until all three agree.
const heuristics: { readonly [Name in HeuristicName]: Heuristic } = {
  "relax-and-fix": new RelaxAndFix(),
  rins: new Rins(),
  "random-lns": new RandomLns(),
}

const plainHighs = new PlainHighs()

// The heuristic a job names, or plain HiGHS when it names none.
export const heuristicFor = ({ heuristic }: Pick<DecodedParameters, "heuristic">): Heuristic => {
  if (heuristic === undefined) {
    return plainHighs
  }
  return heuristics[heuristic]
}

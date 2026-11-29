// CPUの考えと、公開情報だけを使うことの約束(ズルをしない)。
export { decide, toAction, type CpuDecision } from './decide';
export {
  cpuPeekProbability,
  createPeekRng,
  shouldPeek,
  type PeekParams,
} from './peek';
export { simulateGame, type SimulationOptions, type SimulationResult } from './simulate';

import type { SpinalNode } from 'spinal-model-graph';
export type SpinalNodeFindPredicateFunc = (node: SpinalNode) => boolean;
export declare const DEFAULT_PREDICATE: SpinalNodeFindPredicateFunc;

import type { Model } from 'spinal-core-connectorjs';
import type { SpinalNodePointer, SpinalSet } from 'spinal-model-graph';
export interface SpinalNodeRef extends Model {
    /**
     * info.id of the children, as far as the program can tell without asking the hub: on a hub that keeps its nodes
     * (SpinalHub 4.7, converted), a relation of more than 256 children is left out until the program holds all its
     * children, and childrenIdsPartial is then true. getChildrenIdsAsync(id) of the service gives them all.
     */
    childrenIds: string[];
    /** true when childrenIds leaves out the children of a relation not listed with the node (see childrenIds) */
    childrenIdsPartial?: boolean;
    contextIds: SpinalSet;
    element: SpinalNodePointer<Model>;
    hasChildren: boolean;
    [key: string]: any;
}

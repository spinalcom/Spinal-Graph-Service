# spinal-env-viewer-graph-service

Service warper of the spinal-model-graph.

## [Documentation](./docs/modules.md)

## 2.0.0, alpha line: both layouts of a hub

This line goes with spinal-model-graph 4 and spinal-core-connectorjs 2.10 (their `alpha` branches). The methods are
the ones of 1.0.14, with the same names and arguments; the service works the same on a hub that keeps a node as a
model with attributes and on a hub that keeps its nodes (SpinalHub 4.7.0, converted).

- **The table of the nodes does not keep them in memory.** `nodes` and `nodesInfo` hold their entries by weak
  references and still read and write as plain objects (`nodes[id]`, `hasOwnProperty`, `Object.keys`, `delete`). A
  node made here and not stored yet (`createNode`) is held until the hub has it.
- **A node ref (`getInfo`, `getNode`, `getChildren`...) is up to date each time it is asked.** It is still one
  object per node, a `Model` whose attributes are the models of `node.info`, with `childrenIds`, `contextIds`,
  `element` and `hasChildren`; it was a copy made once, right only for the nodes bound with `bindNode`.
- **`getRealNodeAsync(id)`** (new): the node of an id this program never registered, asked to the hub in one
  request: by the index of the ids on a hub that keeps its nodes, by a graph search under the graph of the service
  on a SpinalHub 4.6 or later; `undefined` when no node has the id or the hub cannot say. `getNodeAsync(id)` uses it
  before its own search. `getRealNode(id)` stays synchronous and answers for the registered nodes only.
- On a hub that keeps its nodes, `childrenIds` of a ref lists the children the node lists: those of a relation of
  more than 256 children come once the program holds them all (after `getChildren`); `hasChildren` is always right.
  Until then the ref says so: `childrenIdsPartial` is `true` (it is `false` on a hub not converted and when nothing
  is left out). **`getChildrenIdsAsync(id)`** (new in 2.0.1) gives every id in every case: the same answer as
  `getChildrenIds(id)` when that one can answer (nothing asked to the hub), else the ids of the long relations asked
  to the hub, nothing loaded. `getChildrenIds(id)` stays synchronous and throws `SpinalGraphDataError`
  `children-not-listed` in that case, as the node does.
- `waitForInitialization()` gives a native `Promise` (it was a `q` promise): `then`, `catch` and `await` work as
  before, the methods only `q` has (`done`, `fail`, `spread`) do not.
- `spinal-core-connectorjs_type` is no longer a dependency: the service uses `spinal-core-connectorjs`.

Tests: `SPINALHUB_BIN=/path/to/spinalhub npm test` (without the variable: the tests without a hub).

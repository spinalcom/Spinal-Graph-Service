# 2.0.1 (alpha line)

- `getChildrenIdsAsync(id)`: the ids of every child of a node on every hub (those of a relation of more than 256
  children asked to the hub on a converted hub, where `getChildrenIds(id)` throws `children-not-listed`)
- a node ref has `childrenIdsPartial`: `true` when its `childrenIds` leave out such a relation (they did so without
  saying it); `findNode` asks the ids of those refs to the hub

# 2.0.0 (alpha line)

- works on both layouts of a hub (spinal-model-graph 4, spinal-core-connectorjs 2.10): see README
- `nodes` / `nodesInfo` hold weak references (read and written as plain objects)
- `getInfo`: the ref is brought up to date at each call (one object per node as before)
- `getRealNodeAsync(id)`: asks the hub for a node that was not registered; `getNodeAsync` uses it first
- `waitForInitialization()` gives a native Promise; `q` and `spinal-core-connectorjs_type` are no longer dependencies

### 1.0.14

- export everything + interface
- update docs
- getInfo
  -  change deep_copy to a container "host" that have the same attributes of info
     ex: spinalNodeRef.type === realNode.info.type
    also call spinalNodeRef.type.set will change what's inside realNode.info.type
- _addNode
  -   change to public
  -   remove warning
  -   remove setInfo (update) when already known
- findNode / getNodeAsync change search spec :
  1. search in node register (from _addNode)
  2. search if id found children of node already transformed in nodeRef (from getInfo )
     remove getChildren of everything
  3. not found
- setInfo change spec
  -   if nodeid not registered no throw but console.error trigger
  -   if nodeRef didn't exist just do getInfo
  -   else update nodeRef
- createNode
  -   param "element" changed to optionnal
  -   change mod_attr to set/add_attr of node info.

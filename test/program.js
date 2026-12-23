/*
 * Copyright 2023 SpinalCom - www.spinalcom.com
 *
 * This file is part of SpinalCore.
 *
 * Please read all of the following terms and conditions
 * of the Free Software license Agreement ("Agreement")
 * carefully.
 *
 * This Agreement is a legally binding contract between
 * the Licensee (as defined below) and SpinalCom that
 * sets forth the terms and conditions that govern your
 * use of the Program. By installing and/or using the
 * Program, you agree to abide by all the terms and
 * conditions stated or referenced herein.
 *
 * If you do not agree to abide by these terms and
 * conditions, do not demonstrate your acceptance and do
 * not install or use the Program.
 * You should have received a copy of the license along
 * with this file. If not, see
 * <http://resources.spinalcom.com/licenses.pdf>.
 */

// A program of its own for graphService.test.js: node program.js <port> <password> <scenario> [argument as JSON]

const { spinalCore } = require('spinal-core-connectorjs');
const { graphLayout, graphSettled, SpinalGraph } = require('spinal-model-graph');
const { SpinalGraphService } = require('..');

const [port, password, scenario, argText] = process.argv.slice(2);
const arg = JSON.parse(argText || '{}');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const scenarios = {
  async build() {
    const conn = spinalCore.connect(`http://168:${password}@127.0.0.1:${port}/`);
    const graph = new SpinalGraph('graph');
    await SpinalGraphService.setGraph(graph);
    const context = await SpinalGraphService.addContext('spatial', 'geographicContext');
    const contextId = context.getId().get();
    const floorId = SpinalGraphService.createNode({ name: 'floor', type: 'geographicFloor' });
    await SpinalGraphService.addChildInContext(contextId, floorId, contextId, 'hasFloor', 'PtrLst');
    let roomId;
    for (let i = 0; i < 20; i++) {
      const id = SpinalGraphService.createNode({ name: `room ${i}`, type: 'geographicRoom' });
      await SpinalGraphService.addChildInContext(floorId, id, contextId, 'hasRoom', 'PtrLst');
      if (i === 7) roomId = id;
    }
    await new Promise((resolve, reject) => spinalCore.store(conn, graph, '/__users__/admin/graph', resolve, () => reject(new Error('not stored'))));
    await graphSettled();
    await sleep(500);
    return { roomId };
  },
  // a node with a relation of arg.long children and one of 3 (the hub of the test lists 16 at most)
  async buildLong() {
    const conn = spinalCore.connect(`http://168:${password}@127.0.0.1:${port}/`);
    const graph = new SpinalGraph('graph');
    await SpinalGraphService.setGraph(graph);
    const context = await SpinalGraphService.addContext('groups', 'groupContext');
    const contextId = context.getId().get();
    const parentId = SpinalGraphService.createNode({ name: 'group', type: 'group' });
    await SpinalGraphService.addChildInContext(contextId, parentId, contextId, 'hasGroup', 'PtrLst');
    const ids = [];
    for (let i = 0; i < arg.long; i++) {
      const id = SpinalGraphService.createNode({ name: `room ${i}`, type: 'geographicRoom' });
      await SpinalGraphService.addChild(parentId, id, 'groupHasRoom', 'PtrLst');
      ids.push(id);
    }
    for (let i = 0; i < 3; i++) {
      const id = SpinalGraphService.createNode({ name: `desk ${i}`, type: 'equipment' });
      await SpinalGraphService.addChild(parentId, id, 'groupHasDesk', 'PtrLst');
      ids.push(id);
    }
    await new Promise((resolve, reject) => spinalCore.store(conn, graph, '/__users__/admin/graph', resolve, () => reject(new Error('not stored'))));
    await graphSettled();
    await sleep(500);
    return { contextId, parentId, ids };
  },
  // the ids of that node from a program that did not make it: getInfo, getChildrenIds, getChildrenIdsAsync, findNode
  async readLong() {
    const conn = spinalCore.connect(`http://168:${password}@127.0.0.1:${port}/`);
    const graph = await spinalCore.load(conn, '/__users__/admin/graph');
    await SpinalGraphService.setGraph(graph);
    await SpinalGraphService.getChildren(arg.contextId, ['hasGroup']);
    const ref = SpinalGraphService.getInfo(arg.parentId);
    const before = { ids: ref.childrenIds.slice(), partial: ref.childrenIdsPartial, hasChildren: ref.hasChildren };
    let sync;
    try {
      sync = { ids: SpinalGraphService.getChildrenIds(arg.parentId) };
    } catch (e) {
      sync = { error: e.code || String(e.message) };
    }
    const asyncIds = await SpinalGraphService.getChildrenIdsAsync(arg.parentId);
    const stillNotHeld = SpinalGraphService.getRealNode(arg.ids[0]) === undefined;
    // (a child of the long relation, not registered: found through the ids of the partial ref)
    const found = await SpinalGraphService.findNode(arg.ids[arg.ids.length - 5]);
    const after = SpinalGraphService.getInfo(arg.parentId);
    return {
      layout: graphLayout(), before, sync, asyncIds, stillNotHeld, found: found && found.id.get(),
      after: { ids: after.childrenIds.slice(), partial: after.childrenIdsPartial, same: after === ref },
      unknown: await SpinalGraphService.getChildrenIdsAsync('no-such-id'),
    };
  },
  async lookup() {
    const conn = spinalCore.connect(`http://168:${password}@127.0.0.1:${port}/`);
    const graph = await spinalCore.load(conn, '/__users__/admin/graph');
    await SpinalGraphService.setGraph(graph);
    const before = SpinalGraphService.getRealNode(arg.roomId) !== undefined;
    const node = await SpinalGraphService.getRealNodeAsync(arg.roomId);
    const ref = await SpinalGraphService.getNodeAsync(arg.roomId);
    return {
      layout: graphLayout(), before, name: node && node.getName().get(), after: SpinalGraphService.getRealNode(arg.roomId) === node,
      ref: ref && ref.name.get(), unknown: (await SpinalGraphService.getRealNodeAsync('no-such-id')) === undefined,
      registered: Object.keys(SpinalGraphService.getNodes()).length,
    };
  },
};

(async () => {
  const result = await scenarios[scenario]();
  console.log(`RESULT ${JSON.stringify(result)}`);
  process.exit(0);
})().catch((error) => {
  console.log(`RESULT ${JSON.stringify({ failed: String(error && error.stack ? error.stack : error).slice(0, 600) })}`);
  process.exit(1);
});

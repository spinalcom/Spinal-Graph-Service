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

// The graph service on the two layouts of a node (spinal-model-graph 4: classic, and the nodes of a hub that keeps
// them), without a hub, then against a real hub when SPINALHUB_BIN names a spinalhub binary (4.7.0):
//
//   node --expose-gc --test test/
//
// The same calls are made on both layouts.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { Model } = require('spinal-core-connectorjs');
const { setGraphLayout, SpinalGraph, SpinalContext, SpinalNode } = require('spinal-model-graph');
const { GraphManagerService, SpinalGraphService } = require('..');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (const layout of ['classic', 'native']) {
  describe(`the graph service, ${layout} layout`, () => {
    it('registers nodes by id and gives them back, with the calls of today', async () => {
      setGraphLayout(layout);
      const service = new GraphManagerService();
      const graph = new SpinalGraph('graph');
      const graphId = await service.setGraph(graph);
      assert.equal(await service.waitForInitialization(), graph);
      assert.equal(service.getGraph(), graph);
      assert.equal(service.getRealNode(graphId), graph);
      // the table of the nodes reads as the plain object it was
      assert.equal(service.nodes[graphId], graph);
      assert.equal(service.nodes.hasOwnProperty(graphId), true);
      assert.equal(service.nodes.hasOwnProperty('nothing'), false);
      assert.equal(graphId in service.getNodes(), true);
      assert.deepEqual(Object.keys(service.getNodes()), [graphId]);

      const contextRef = await service.addContext('spatial', 'geographicContext', new Model({ a: 1 }));
      const contextId = contextRef.getId().get();
      assert.equal(service.getContext('spatial'), contextRef);
      assert.equal(service.getContextWithType('geographicContext')[0], contextRef);
      const buildingId = service.createNode({ name: 'building', type: 'geographicBuilding', color: 'red' }, new Model({ area: 12 }));
      const floorId = service.createNode({ name: 'floor', type: 'geographicFloor' });
      await service.addChildInContext(contextId, buildingId, contextId, 'hasBuilding', 'PtrLst');
      await service.addChildInContext(buildingId, floorId, contextId, 'hasFloor', 'LstPtr');
      const building = service.getRealNode(buildingId);
      assert.ok(building instanceof SpinalNode);
      assert.equal(building.getLayout(), layout);
      assert.equal(building.info.color.get(), 'red');
      assert.deepEqual(service.getRelationNames(buildingId), ['hasFloor']);
      assert.deepEqual(service.getChildrenIds(buildingId), [floorId]);
      assert.equal(await service.isChild(buildingId, floorId, ['hasFloor']), true);
      assert.equal(service.hasChildInContext(buildingId, contextId), true);
      const children = await service.getChildren(contextId, []);
      assert.deepEqual(children.map((ref) => ref.name.get()), ['building']);
      const inContext = await service.getChildrenInContext(buildingId, contextId);
      assert.deepEqual(inContext.map((ref) => ref.id.get()), [floorId]);
      const parents = await service.getParents(floorId, []);
      assert.deepEqual(parents.map((ref) => ref.id.get()), [buildingId]);
      const found = await service.findInContext(contextId, contextId, (node) => node.getType().get() === 'geographicFloor'); // (the info of the nodes)
      assert.deepEqual(found.map((info) => info.id.get()), [floorId]);
      const byType = await service.browseAndClassifyByTypeInContext(contextId, contextId);
      assert.deepEqual(byType.types.slice().sort(), ['geographicBuilding', 'geographicContext', 'geographicFloor']);
      setGraphLayout('auto');
    });

    it('a node ref is one object per node, with the fields of the node as they are now', async () => {
      setGraphLayout(layout);
      const service = new GraphManagerService();
      const context = new SpinalContext('context');
      service._addNode(context);
      const id = service.createNode({ name: 'room', type: 'geographicRoom' }, new Model({ area: 20 }));
      const ref = service.getInfo(id);
      assert.equal(service.getInfo(id), ref);
      assert.equal(service.getNode(id), ref);
      // the fields of info are the models of the node, the four other fields are not attributes
      const node = service.getRealNode(id);
      assert.equal(ref.name, node.info.name);
      ref.name.set('room 2');
      assert.equal(node.getName().get(), 'room 2');
      assert.deepEqual(Object.keys(ref.get()).sort(), ['directModificationDate', 'id', 'indirectModificationDate', 'name', 'type']);
      assert.deepEqual(ref.childrenIds, []);
      assert.equal(ref.childrenIdsPartial, false);
      assert.equal(ref.hasChildren, false);
      assert.equal((await ref.element.load()).area.get(), 20);
      // changed without bindNode: the ref follows at the next getInfo (it was a copy made once)
      const childId = service.createNode({ name: 'desk', type: 'equipment' });
      await service.addChildInContext(id, childId, context.getId().get(), 'hasEquipment', 'PtrLst');
      assert.equal(service.getInfo(id), ref);
      assert.deepEqual(ref.childrenIds, [childId]);
      assert.equal(ref.childrenIdsPartial, false);
      assert.deepEqual(await service.getChildrenIdsAsync(id), [childId]);
      assert.equal(await service.getChildrenIdsAsync('nothing'), undefined);
      assert.equal(ref.hasChildren, true);
      const childRef = service.getInfo(childId);
      assert.equal(childRef.contextIds.has(context.getId().get()), true);
      assert.deepEqual(Object.keys(childRef.contextIds.get()), [context.getId().get()]);
      node.info.add_attr('color', 'blue');
      assert.equal(service.getInfo(id).color.get(), 'blue');
      // bindNode: the callback gets the same ref
      let got;
      const unbind = service.bindNode(id, {}, (r) => (got = r));
      await sleep(50);
      got = undefined;
      await service.removeChild(id, childId, 'hasEquipment', 'PtrLst');
      await sleep(100);
      assert.equal(got, ref);
      assert.deepEqual(ref.childrenIds, []);
      unbind();
      // modifyNode, removeFromGraph and its listeners
      assert.equal(service.modifyNode(id, { name: 'room 3', floor: 2 }), true);
      assert.equal(node.info.floor.get(), 2);
      const removed = [];
      service.listenOnNodeRemove(removed, (nodeId) => removed.push(nodeId));
      await service.removeFromGraph(id);
      assert.deepEqual(removed, [id]);
      setGraphLayout('auto');
    });

    it('holds a new node until it is stored, and a stored node only as long as the program does', { skip: typeof global.gc !== 'function' && 'needs node --expose-gc' }, async () => {
      setGraphLayout(layout);
      const service = new GraphManagerService();
      // (nothing but the service holds the node between createNode and its first use)
      const id = service.createNode({ name: 'new', type: 'x' });
      let ids = [];
      (() => {
        for (let i = 0; i < 50; i++) {
          const node = new SpinalNode(`n${i}`);
          // as a node the hub has: the connector holds those, not the service
          node._server_id = 4 * (1000 + i);
          service._addNode(node);
          service.getInfo(node.getId().get());
          ids.push(node.getId().get());
        }
      })();
      assert.equal(Object.keys(service.nodes).length, 51);
      for (let i = 0; i < 5; i++) {
        await sleep(20);
        global.gc();
      }
      assert.equal(service.getRealNode(id).getName().get(), 'new');
      assert.deepEqual(Object.keys(service.nodes), [id]);
      assert.equal(service.getRealNode(ids[0]), undefined);
      assert.equal(service.getInfo(ids[0]), undefined);
      setGraphLayout('auto');
    });
  });
}

it('the service of the program is one object, on the global spinal', () => {
  assert.ok(SpinalGraphService instanceof GraphManagerService);
  const root = typeof window === 'undefined' ? global : window;
  assert.equal(root.spinal.spinalGraphService, SpinalGraphService);
});

// ------------------------------------------------------------------------------------------------- with a hub

const BIN = process.env.SPINALHUB_BIN;
const PROGRAM = path.join(__dirname, 'program.js');
const freePort = () =>
  new Promise((resolve) => {
    const server = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
const canConnect = (port) =>
  new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1');
    socket.once('connect', () => (socket.destroy(), resolve(true)));
    socket.once('error', () => resolve(false));
  });

async function withHub(options, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'graph-service-'));
  fs.mkdirSync(path.join(dir, 'memory'));
  fs.mkdirSync(path.join(dir, 'html'));
  const port = await freePort();
  const password = Math.random().toString(36).slice(2, 14);
  const proc = spawn(BIN, ['-b', 'html', '--db-file', 'memory/dump.db', '--db-dir', 'memory/data.db', '-p', String(port),
    '-q', String(await freePort()), '-t', '2', '-x', password, '-w', `${password}-root`, '-r', `${password}-user`, ...options],
    { cwd: dir, stdio: 'ignore' });
  try {
    const startedAt = Date.now();
    while (!(await canConnect(port))) {
      if (proc.exitCode !== null) throw new Error('the hub exited at start');
      if (Date.now() - startedAt > 20000) throw new Error('the hub did not start');
      await sleep(50);
    }
    const run = (scenario, arg = {}) =>
      new Promise((resolve, reject) =>
        execFile(process.execPath, [PROGRAM, port, password, scenario, JSON.stringify(arg)], { timeout: 60000 }, (error, stdout) => {
          const line = String(stdout).split('\n').find((l) => l.startsWith('RESULT '));
          if (!line) return reject(new Error(`${scenario}: no result (${error ? error.message : ''})`));
          const result = JSON.parse(line.slice(7));
          return result.failed ? reject(new Error(`${scenario}: ${result.failed}`)) : resolve(result);
        })
      );
    await fn(run);
  } finally {
    if (proc.exitCode === null) {
      const exited = new Promise((resolve) => proc.once('exit', resolve));
      proc.kill('SIGTERM');
      await exited;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe('the graph service on a real hub', { skip: BIN && fs.existsSync(BIN) ? false : 'set SPINALHUB_BIN to a spinalhub binary (4.7.0)', timeout: 180000 }, () => {
  for (const [kind, options] of [['a hub that keeps its nodes', ['--graph-native']], ['a classic hub', []]]) {
    it(`${kind}: a node this program never registered is found by its id, asked to the hub`, async (t) => {
      await withHub(options, async (run) => {
        const built = await run('build');
        const got = await run('lookup', built);
        // (a run that gives every hub --graph-native, HUBOPTS of the test scripts, has no classic hub)
        if (kind === 'a classic hub' && got.layout === 'native') return t.skip('this run starts every hub with --graph-native');
        assert.equal(got.layout, kind === 'a classic hub' ? 'classic' : 'native');
        assert.equal(got.before, false);
        assert.equal(got.name, 'room 7');
        assert.equal(got.after, true);
        assert.equal(got.ref, 'room 7');
        assert.equal(got.unknown, true);
        // (the nodes under the graph were not loaded for it: the graph, its contexts, and the node asked)
        assert.ok(got.registered <= 4, `${got.registered} nodes registered`);
      });
    });

    it(`${kind}: a relation longer than the list of a node is said to be left out of childrenIds, and getChildrenIdsAsync gives it`, async (t) => {
      await withHub([...options, '--graph-list-max', '16'], async (run) => {
        const built = await run('buildLong', { long: 40 });
        const got = await run('readLong', built);
        if (kind === 'a classic hub' && got.layout === 'native') return t.skip('this run starts every hub with --graph-native');
        const desks = built.ids.slice(40);
        assert.equal(got.before.hasChildren, true);
        assert.deepEqual(got.asyncIds.slice().sort(), built.ids.slice().sort());
        assert.equal(got.found, built.ids[built.ids.length - 5]);
        assert.equal(got.unknown, undefined);
        if (got.layout === 'native') {
          // the 40 are not listed with the node and not held: left out, and said so
          assert.deepEqual(got.before.ids, desks);
          assert.equal(got.before.partial, true);
          assert.deepEqual(got.sync, { error: 'children-not-listed' });
          assert.equal(got.stillNotHeld, true);
        } else {
          assert.deepEqual(got.before.ids.slice().sort(), built.ids.slice().sort());
          assert.equal(got.before.partial, false);
          assert.deepEqual(got.sync.ids, got.asyncIds);
        }
        // (findNode loaded the children of the node: the ref is whole again, the same object)
        assert.deepEqual(got.after.ids.slice().sort(), built.ids.slice().sort());
        assert.equal(got.after.partial, false);
        assert.equal(got.after.same, true);
      });
    });
  }
});

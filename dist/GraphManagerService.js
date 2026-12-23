"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.GraphManagerService = void 0;
// tslint:disable:function-name
const spinal_model_graph_1 = require("spinal-model-graph");
const qrcode = require("qrcode-generator");
const weakTable_1 = require("./weakTable");
const SpinalNodeFindPredicateFunc_1 = require("./interfaces/SpinalNodeFindPredicateFunc");
const spinal_core_connectorjs_1 = require("spinal-core-connectorjs");
/** the error of a synchronous children ids call past the list of a node (spinal-model-graph 4, converted hub) */
function isNotListed(e) {
    return !!e && e.code === 'children-not-listed';
}
const G_ROOT = typeof window === 'undefined' ? global : window;
/**
 *  @property {Map<string, Map<any, Callback>>} bindedNode
 *    NodeId => Caller => Callback. All nodes that are bind
 *  @property {Map<String, callback>} binders NodeId => CallBack from bind method.
 *  @property {Map<any, callback>} listeners
 *    caller => callback. List of all listeners on node added
 *  @property {{[nodeId: string]: SpinalNode<any>}} nodes containing all SpinalNode currently loaded
 *  @property {SpinalGraph<any>} graph
 */
/** the hub gave the node its id: the connector holds it from then on */
function isStored(node) {
    const id = node._server_id;
    return typeof id === 'number' && id > 0 && (id & 3) === 0;
}
class GraphManagerService {
    /**
     * @param viewerEnv {boolean} if defined load graph from getModel
     */
    constructor(viewerEnv) {
        /**
         * the nodes the hub does not have yet (made here, by createNode or by the program), held until they are stored:
         * the table of the nodes holds a node weakly, and nothing else may hold a new node between createNode and addChild
         */
        this._fresh = new Map();
        this._freshSweepAt = 256;
        this.bindedNode = new Map();
        this.binders = new Map();
        this.listenersOnNodeAdded = new Map();
        this.listenerOnNodeRemove = new Map();
        let resolve;
        let reject;
        const promise = new Promise((res, rej) => {
            resolve = res;
            reject = rej;
        });
        this.initProm = { promise, resolve, reject };
        // id -> node and id -> node ref, by weak references: the service does not keep a node in memory by itself
        // (the tables still read and write as plain objects: nodes[id], hasOwnProperty, Object.keys, delete)
        this.nodes = (0, weakTable_1.weakTable)();
        this.graph = undefined;
        this.nodesInfo = (0, weakTable_1.weakTable)();
        if (typeof viewerEnv !== 'undefined') {
            G_ROOT.spinal.spinalSystem
                .getModel()
                .then((obj) => {
                if (obj instanceof spinal_model_graph_1.SpinalGraph) {
                    this.setGraph(obj);
                }
                else {
                    this.setGraphFromForgeFile(obj);
                }
            })
                .catch((e) => console.error(e));
        }
    }
    /**
     * Change the current graph with the one of the forgeFile if there is one create one if note
     * @param {*} forgeFile
     * @returns {Promise<String>}
     * @memberof GraphManagerService
     */
    setGraphFromForgeFile(forgeFile) {
        console.warn('deprecated use set graph instead');
        if (forgeFile instanceof spinal_model_graph_1.SpinalNode)
            return this.setGraph(forgeFile);
        if (!forgeFile.hasOwnProperty('graph')) {
            forgeFile.add_attr({
                graph: new spinal_model_graph_1.SpinalGraph(),
            });
        }
        return this.setGraph(forgeFile.graph);
    }
    /**
     * @param {SpinalGraph<any>} graph
     * @returns {Promise<String>} the id of the graph
     * @memberof GraphManagerService
     */
    async setGraph(graph) {
        if (this.graph &&
            typeof this.graph.getId === 'function' &&
            this.nodes.hasOwnProperty(this.graph.getId().get())) {
            delete this.nodes[this.graph.getId().get()];
        }
        this.graph = graph;
        this.nodes[this.graph.getId().get()] = this.graph;
        await this.getChildren(this.graph.getId().get(), []);
        this.initProm.resolve(this.graph);
        return this.graph.getId().get();
    }
    /**
     * @returns {Promise<SpinalGraph<any>>}
     * @memberof GraphManagerService
     */
    waitForInitialization() {
        return this.initProm.promise;
    }
    /**
     * Find a node with it id
     * @param id
     * @param stop
     */
    async findNode(id, stop = false) {
        if (this.nodes.hasOwnProperty(id)) {
            return this.getInfo(id);
        }
        for (const key in this.nodesInfo) {
            if (!this.nodesInfo.hasOwnProperty(key))
                continue;
            const ref = this.nodesInfo[key];
            // (a ref whose childrenIds leave out a relation not listed with its node: its ids asked to the hub)
            const hasChild = ref && ref.childrenIdsPartial === true
                ? ((await this.getChildrenIdsAsync(key)) || []).includes(id)
                : this.haveChildId(key, id);
            if (hasChild) {
                const children = await this.getChildren(key);
                for (const child of children) {
                    if (child.id.get() === id)
                        return child;
                }
            }
        }
        return undefined;
    }
    /**
     * whether childrenIds of the ref of a node has an id. On a ref whose childrenIdsPartial is true (a relation of more
     * than 256 children on a hub that keeps its nodes), only the listed ids are looked at: getChildrenIdsAsync gives
     * them all.
     */
    haveChildId(nodeId, searchId) {
        const nodeRef = this.nodesInfo[nodeId];
        if (!nodeRef)
            return false;
        return nodeRef.childrenIds.includes(searchId);
    }
    /**
     * Find all the nodes that validate the predicate
     *
     * @param startId {String} starting point of the search if note found the
     * search will start at the beginning of the graph
     * @param relationNames {String[]} the relations that will be follow
     * during the search if empty follow all relations
     * @param predicate {(node) => boolean} function that return true if the
     * node if valid
     * @return all node that validate the predicate
     */
    async findNodes(startId, relationNames, predicate) {
        let node = this.graph;
        if (this.nodes.hasOwnProperty(startId)) {
            node = this.nodes[startId];
        }
        const found = await node.find(relationNames, predicate);
        for (const n of found) {
            this._addNode(n);
        }
        return found;
    }
    /**
     * Find all nodes with the type "nodeType"
     *  @param startId {String} starting point of the search if note found the
     * search will start at the beginning of the graph
     * @param relationNames {String[]} the relations that will be follow
     * during the search if empty follow all relations
     * @param nodeType type of node to search
     * @return all nodes with the type "nodeType"
     */
    findNodesByType(startId, relationNames, nodeType) {
        return this.findNodes(startId, relationNames, (node) => {
            return node.getType().get() === nodeType;
        });
    }
    /**
     * Recursively finds all the children nodes and classify them by type.
     * @param {String} startId  starting point of the search if note found the
     * search will start at the beginning of the graph
     * @param {string|string[]} relationNames Array containing the relation names to follow
     * @returns {Object<{types : string[], data : Object<string : SpinalNode[]>}>}
     * @throws {TypeError} If the relationNames are neither an array, a string or omitted
     * @throws {TypeError} If an element of relationNames is not a string
     * @throws {TypeError} If the predicate is not a function
     */
    async browseAnClassifyByType(startId, relationNames) {
        let dataStructure = {
            types: [],
            data: {},
        };
        await this.findNodes(startId, relationNames, (node) => {
            let type = node.getType().get();
            if (dataStructure.types.indexOf(type) === -1) {
                dataStructure.types.push(type);
            }
            if (typeof dataStructure.data[type] === 'undefined') {
                dataStructure.data[type] = [];
            }
            dataStructure.data[type].push(node.info);
            return false;
        });
        return dataStructure;
    }
    /**
     * Recursively finds all the children nodes in the context for which the predicate is true..
     * @param {string} startId starting point of the search if note found the
     * search will start at the beginning of the graph
     * @param {string} contextId Context to use for the search
     * @param {findPredicate} predicate Function returning true if the node needs to be returned
     * @returns {Promise<Array<SpinalNode>>} The nodes that were found
     * @throws {TypeError} If context is not a SpinalContext
     * @throws {TypeError} If the predicate is not a function
     */
    async findInContext(startId, contextId, predicate = SpinalNodeFindPredicateFunc_1.DEFAULT_PREDICATE) {
        let contextNode = this.getRealNode(contextId);
        let startNode = this.getRealNode(startId);
        if (contextNode && startNode) {
            return startNode.findInContext(contextNode, predicate).then((found) => {
                if (found) {
                    return found.map((el) => el.info);
                }
            });
        }
    }
    /**
     * Recursively finds all the children nodes in the context for which the predicate is true..
     * @param {string} startId starting point of the search if note found the
     * search will start at the beginning of the graph
     * @param {string} contextId Context to use for the search
     * @param nodeType type of node to search
     * @returns {Promise<Array<SpinalNode>>} The nodes that were found
     * @throws {TypeError} If context is not a SpinalContext
     * @throws {TypeError} If the predicate is not a function
     */
    findInContextByType(startId, contextId, nodeType) {
        return this.findInContext(startId, contextId, (node) => {
            if (node.getType().get() === nodeType) {
                this._addNode(node);
                return true;
            }
            return false;
        });
    }
    /**
     * Recursively finds all the children nodes in the context and classify them by type.
     * @param {string} startId starting point of the search if note found the
     * search will start at the beginning of the graph
     * @param {string} contextId Context to use for the search
     * @returns {Object<{types : string[], data : Object<string : any[]>}>}
     * @throws {TypeError} If the relationNames are neither an array, a string or omitted
     * @throws {TypeError} If an element of relationNames is not a string
     * @throws {TypeError} If the predicate is not a function
     */
    async browseAndClassifyByTypeInContext(startId, contextId) {
        let dataStructure = {
            types: [],
            data: {},
        };
        await this.findInContext(startId, contextId, (node) => {
            let type = node.getType().get();
            if (dataStructure.types.indexOf(type) === -1) {
                dataStructure.types.push(type);
            }
            if (typeof dataStructure.data[type] === 'undefined') {
                dataStructure.data[type] = [];
            }
            dataStructure.data[type].push(node.info);
            return false;
        });
        return dataStructure;
    }
    generateQRcode(nodeId) {
        const typeNumber = 0;
        const errorCorrectionLevel = 'L';
        const qr = qrcode(typeNumber, errorCorrectionLevel);
        qr.addData(nodeId);
        qr.make();
        return qr.createDataURL();
    }
    /**
     * Return all loaded Nodes
     * @returns {{[nodeId: string]: SpinalNode<any>}}
     * @memberof GraphManagerService
     */
    getNodes() {
        return this.nodes;
    }
    /**
     * Return all loaded Nodes
     * @returns {{[nodeId: string]: SpinalNodeRef}}
     * @memberof GraphManagerService
     */
    getNodesInfo() {
        return this.nodesInfo;
    }
    /**
     * Return the information about the node with the given id
     * @param id of the wanted node
     * @returns {SpinalNodeRef | undefined}
     */
    getNode(id) {
        if (this.nodes.hasOwnProperty(id)) {
            return this.getInfo(id);
        }
    }
    /**
     * Return the information about the node with the given id
     * @param id of the wanted node
     * @returns {SpinalNodeRef | undefined}
     */
    async getNodeAsync(id) {
        try {
            // (a hub that keeps its nodes knows them by their id: one request, nothing walked)
            if (await this.getRealNodeAsync(id))
                return this.getInfo(id);
            const node = await this.findNode(id);
            return this.getInfo(node.id.get());
        }
        catch {
            return undefined;
        }
    }
    /**
     * return the current graph
     * @returns {undefined|SpinalNode<any>}
     */
    getGraph() {
        return this.graph;
    }
    /**
     * Return the node with the given id
     * @param {string} id of the wanted node
     * @returns {SpinalNode<any>}
     * @memberof GraphManagerService
     */
    getRealNode(id) {
        if (this.nodes.hasOwnProperty(id)) {
            return this.nodes[id];
        }
        return undefined;
    }
    /**
     * Return the node with the given id, asked to the hub when this program did not register it: a hub that keeps its
     * nodes (SpinalHub 4.7.0, converted) answers by its index of the ids, in one request; on another hub the nodes
     * under the graph of the service are searched by the hub (graph search, SpinalHub 4.6), never walked here.
     * @param {string} id of the wanted node
     * @returns {Promise<SpinalNode<any> | undefined>} undefined when no node has this id, or when the hub cannot say
     * @memberof GraphManagerService
     */
    async getRealNodeAsync(id) {
        const known = this.getRealNode(id);
        if (known !== undefined || typeof id !== 'string' || id === '')
            return known;
        try {
            let node;
            if ((0, spinal_model_graph_1.graphLayout)() === 'native') {
                const [found] = await (0, spinal_model_graph_1.nodesByStaticId)([id]);
                node = found[0];
            }
            else if (this.graph && typeof this.graph.searchOnHub === 'function') {
                const found = await this.graph.searchOnHub({ id, limit: 1, fallback: false });
                node = found.nodes[0];
            }
            if (node instanceof spinal_model_graph_1.SpinalNode) {
                this._addNode(node);
                return node;
            }
        }
        catch (e) {
            // (the hub has no way to answer: as a node that was not registered)
        }
        return undefined;
    }
    /**
     * Return all the relation names of the node coresponding to id
     * @param {string} id of the node
     * @returns {string[]}
     * @memberof GraphManagerService
     */
    getRelationNames(id) {
        const relationNames = [];
        if (this.nodes.hasOwnProperty(id)) {
            relationNames.push(...this.nodes[id].getRelationNames());
        }
        return relationNames;
    }
    /**
     * Return all children of a node
     * @param {string} id
     * @param {string[]} [relationNames=[]]
     * @returns {Promise<SpinalNodeRef[]>}
     * @memberof GraphManagerService
     */
    async getChildren(id, relationNames = []) {
        if (!this.nodes.hasOwnProperty(id)) {
            return Promise.reject(Error(`Node id: ${id} not found`));
        }
        if (relationNames.length === 0) {
            relationNames.push(...this.nodes[id].getRelationNames());
        }
        const children = await this.nodes[id].getChildren(relationNames);
        return children.map((n) => {
            this._addNode(n);
            return this.getInfo(n.info.id.get());
        });
    }
    /**
     * Return the children of the node that are registered in the context
     * @param {string} parentId id of the parent node
     * @param {string} contextId id of the context node
     * @returns {Promise<SpinalNodeRef[]>} The info of the children that were found
     * @memberof GraphManagerService
     */
    async getChildrenInContext(parentId, contextId) {
        if (!this.nodes.hasOwnProperty(parentId) ||
            !this.nodes.hasOwnProperty(contextId)) {
            throw new Error('parentId or contextId not found');
        }
        const children = await this.nodes[parentId].getChildrenInContext(this.nodes[contextId]);
        return children.map((n) => {
            this._addNode(n);
            return this.getInfo(n.info.id.get());
        });
    }
    /**
     * Return the node info aggregated with its childrenIds, contextIds and element
     * @param {string} nodeId
     * @returns {SpinalNodeRef}
     * @memberof GraphManagerService
     */
    getInfo(nodeId) {
        if (!this.nodes.hasOwnProperty(nodeId)) {
            return;
        }
        const node = this.nodes[nodeId];
        // one ref per node, the same object at every call, brought up to date each time it is asked: its fields are
        // those of the node now (it was a copy made once, right only for the nodes bound with bindNode)
        let res = this.nodesInfo[nodeId];
        if (res === undefined) {
            res = new spinal_core_connectorjs_1.Model();
            this.nodesInfo[nodeId] = res;
        }
        this._fillRef(res, node);
        return res;
    }
    /**
     * Update the node info aggregated with
     * its childrenIds, contextIds and element
     * @param {string} nodeId
     * @returns {SpinalNodeRef}
     * @memberof GraphManagerService
     */
    setInfo(nodeId) {
        if (!this.nodes.hasOwnProperty(nodeId))
            return console.error(`trying to setInfo of ${nodeId} but not registered.`);
        this.getInfo(nodeId);
    }
    /**
     * the fields of a node ref, from its node: the attributes of info (the same models, not copies), childrenIds,
     * contextIds, element, hasChildren
     * @private
     */
    _fillRef(res, node) {
        var _a, _b, _c, _d, _e, _f, _g, _h;
        for (const key of node.info._attribute_names) {
            if (Object.prototype.hasOwnProperty.call(node.info, key)) {
                const element = node.info[key];
                if (!res[key]) {
                    res.add_attr(key, element);
                }
                else if (element !== res[key]) {
                    res.mod_attr(key, element);
                }
            }
        }
        // (assigned only when changed: a page that watches the ref is not told for nothing)
        const { ids: childrenIds, partial } = this._childrenIdsOf(node);
        const before = res['childrenIds'];
        if (!Array.isArray(before) ||
            before.length !== childrenIds.length ||
            before.some((id, i) => id !== childrenIds[i])) {
            res['childrenIds'] = childrenIds;
        }
        if (res['childrenIdsPartial'] !== partial)
            res['childrenIdsPartial'] = partial;
        let contextIds;
        try {
            contextIds = node.contextIds;
        }
        catch (e) {
            // (a node of the hub whose contexts are not in the program yet: the last known ones)
            contextIds = res['contextIds'];
        }
        const idsBefore = res['contextIds'];
        if (idsBefore === undefined ||
            contextIds === undefined ||
            (idsBefore !== contextIds &&
                String(idsBefore._attribute_names) !== String(contextIds._attribute_names))) {
            res['contextIds'] = contextIds;
        }
        const element = node.element;
        const elementBefore = res['element'];
        if (elementBefore === undefined ||
            element === undefined ||
            (elementBefore !== element &&
                (((_b = (_a = elementBefore.ptr) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.value) !== ((_d = (_c = element.ptr) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.value) ||
                    ((_f = (_e = elementBefore.ptr) === null || _e === void 0 ? void 0 : _e.data) === null || _f === void 0 ? void 0 : _f.model) !== ((_h = (_g = element.ptr) === null || _g === void 0 ? void 0 : _g.data) === null || _h === void 0 ? void 0 : _h.model)))) {
            res['element'] = element;
        }
        const hasChildren = node.getNbChildren() > 0;
        if (res['hasChildren'] !== hasChildren)
            res['hasChildren'] = hasChildren;
    }
    /**
     * info.id of the children of a node, as far as the program can tell without asking the hub. On a hub that keeps
     * its nodes, the children of a relation of more than 256 children are not listed with their node: those are in the
     * answer once the program holds them all (after getChildren), and partial is true until then.
     * @private
     */
    _childrenIdsOf(node) {
        try {
            return { ids: node.getChildrenIds(), partial: false };
        }
        catch (e) {
            // (getInfo does not throw: a relation whose ids cannot be read here is left out, and said so)
            const ids = [];
            let partial = false;
            for (const name of node.getRelationNames()) {
                try {
                    ids.push(...node._getRelation(name).getChildrenIds());
                }
                catch (e2) {
                    // (not listed, not held: see above)
                    partial = true;
                }
            }
            return { ids, partial };
        }
    }
    /**
     * info.id of the children of a node the program has. It is synchronous: on a hub that keeps its nodes (SpinalHub
     * 4.7, converted), a node with a relation of more than 256 children that the program does not hold all throws
     * SpinalGraphDataError 'children-not-listed'. getChildrenIdsAsync answers in every case.
     * @param {string} nodeId
     * @returns {string[]}
     * @memberof GraphManagerService
     */
    getChildrenIds(nodeId) {
        if (this.nodes.hasOwnProperty(nodeId)) {
            return this.nodes[nodeId].getChildrenIds();
        }
    }
    /**
     * info.id of every child of a node, in the order of getChildrenIds, on every hub. The same answer as
     * getChildrenIds when it can give one (a hub not converted, or relations of 256 children or fewer: nothing asked);
     * the ids of a relation not listed with its node are asked to the hub (nothing loaded). A node this program did not
     * register is looked for as getRealNodeAsync does.
     * @param {string} nodeId
     * @returns {Promise<string[] | undefined>} undefined when no node has this id
     * @memberof GraphManagerService
     */
    async getChildrenIdsAsync(nodeId) {
        const node = this.nodes.hasOwnProperty(nodeId) ? this.nodes[nodeId] : await this.getRealNodeAsync(nodeId);
        if (node === undefined)
            return undefined;
        try {
            return node.getChildrenIds();
        }
        catch (e) {
            if (!isNotListed(e))
                throw e;
        }
        const ids = [];
        for (const name of node.getRelationNames()) {
            const relation = node._getRelation(name);
            if (!relation)
                continue;
            if (typeof relation.getChildrenIdsAsync === 'function')
                ids.push(...(await relation.getChildrenIdsAsync()));
            else
                ids.push(...relation.getChildrenIds());
        }
        return ids;
    }
    /**
     * @param {any} caller
     * @param {callback} callback
     * @returns {boolean}
     * @memberof GraphManagerService
     */
    listenOnNodeAdded(caller, callback) {
        this.listenersOnNodeAdded.set(caller, callback);
        return this.stopListeningOnNodeAdded.bind(this, caller);
    }
    /**
     * @param {any} caller
     * @param {callback} callback
     * @returns {boolean}
     * @memberof GraphManagerService
     */
    listenOnNodeRemove(caller, callback) {
        this.listenerOnNodeRemove.set(caller, callback);
        return this.stopListeningOnNodeRemove.bind(this, caller);
    }
    /**
     * @param {string} caller
     * @returns {boolean}
     * @memberof GraphManagerService
     */
    stopListeningOnNodeAdded(caller) {
        return this.listenersOnNodeAdded.delete(caller);
    }
    /**
     * @param {string} caller
     * @returns {boolean}
     * @memberof GraphManagerService
     */
    stopListeningOnNodeRemove(caller) {
        return this.listenerOnNodeRemove.delete(caller);
    }
    /**
     * @param nodeId id of the desired node
     * @param info new info for the node
     * @returns {boolean} return true if the node corresponding to nodeId is Loaded false otherwise
     * @memberof GraphManagerService
     */
    modifyNode(nodeId, info) {
        if (!this.nodes.hasOwnProperty(nodeId)) {
            return false;
        }
        for (const key in info) {
            if (!this.nodes[nodeId].info.hasOwnProperty(key) &&
                info.hasOwnProperty(key)) {
                const tmp = {};
                tmp[key] = info[key];
                this.nodes[nodeId].info.add_attr(tmp);
            }
            else if (info.hasOwnProperty(key)) {
                this.nodes[nodeId].info.mod_attr(key, info[key]);
            }
        }
        return true;
    }
    /**
     * Bind a node and return a function to unbind the same node
     * @param {string} nodeId
     * @param {*} caller usually 'this'
     * @param {callback} callback to be call every change of the node
     * @returns {Function} return a function to allow to node unbinding
     * if the node corresponding to nodeId exist
     * undefined and caller is an object and callback is a function otherwise
     * @memberof GraphManagerService
     */
    bindNode(nodeId, caller, callback) {
        if (!this.nodes.hasOwnProperty(nodeId) ||
            typeof caller !== 'object' ||
            typeof callback !== 'function') {
            return undefined;
        }
        if (this.bindedNode.has(nodeId)) {
            this.bindedNode.get(nodeId).set(caller, callback);
        }
        else {
            this.bindedNode.set(nodeId, new Map([[caller, callback]]));
            this._bindNode(nodeId);
        }
        return this._unBind.bind(this, nodeId, caller);
    }
    /**
     * @param {string} fromId
     * @param {string} toId
     * @param {string} childId
     * @param {string} relationName
     * @param {string} relationType
     * @returns
     * @memberof GraphManagerService
     */
    async moveChild(fromId, toId, childId, relationName, relationType) {
        if (!this.nodes.hasOwnProperty(fromId)) {
            return Promise.reject(`fromId: ${fromId} not found`);
        }
        if (!this.nodes.hasOwnProperty(toId)) {
            return Promise.reject(`toId: ${toId} not found`);
        }
        if (!this.nodes.hasOwnProperty(childId)) {
            return Promise.reject(`childId: ${childId} not found`);
        }
        await this.nodes[fromId].removeChild(this.nodes[childId], relationName, relationType);
        await this.nodes[toId].addChild(this.nodes[childId], relationName, relationType);
        return true;
    }
    /**
     * @param {string} fromId
     * @param {string} toId
     * @param {string} childId
     * @param {string} contextId
     * @param {number} relationName
     * @param {string} relationType
     * @returns
     * @memberof GraphManagerService
     */
    async moveChildInContext(fromId, toId, childId, contextId, relationName, relationType) {
        if (!this.nodes.hasOwnProperty(fromId)) {
            return Promise.reject(`fromId: ${fromId} not found`);
        }
        if (!this.nodes.hasOwnProperty(toId)) {
            return Promise.reject(`toId: ${toId} not found`);
        }
        if (!this.nodes.hasOwnProperty(childId)) {
            return Promise.reject(`childId: ${childId} not found`);
        }
        await this.nodes[fromId].removeChild(this.nodes[childId], relationName, relationType);
        await this.nodes[toId].addChildInContext(this.nodes[childId], relationName, relationType, this.nodes[contextId]);
        return true;
    }
    /**
     * Remove the child corresponding to childId from the node corresponding to parentId.
     * @param nodeId {String}
     * @param childId {String}
     * @param relationName {String}
     * @param relationType {string}
     * @param stop
     * @returns {Promise<boolean>}
     */
    async removeChild(nodeId, childId, relationName, relationType, stop = false) {
        if (!this.nodes.hasOwnProperty(nodeId)) {
            return Promise.reject(Error('nodeId unknown.'));
        }
        if (!this.nodes.hasOwnProperty(childId) && !stop) {
            try {
                await this.getChildren(nodeId, []);
                return await this.removeChild(nodeId, childId, relationName, relationType, true);
            }
            catch (e) {
                console.error(e);
            }
        }
        if (this.nodes.hasOwnProperty(childId)) {
            for (const callback of this.listenerOnNodeRemove.values()) {
                callback(nodeId);
            }
            await this.nodes[nodeId].removeChild(this.nodes[childId], relationName, relationType);
            return true;
        }
        return Promise.reject(Error('childId unknown. It might already been removed from the parent node'));
    }
    /**
     * Add a context to the graph
     * @param {string} name of the context
     * @param {string} type of the context
     * @param {spinal.Model} elt element of the context if needed
     * @returns {Promise<SpinalContext>}
     * @memberof GraphManagerService
     */
    addContext(name, type, elt) {
        const context = new spinal_model_graph_1.SpinalContext(name, type, elt);
        this.nodes[context.info.id.get()] = context;
        return this.graph.addContext(context);
    }
    /**
     * @param {string} name
     * @returns {SpinalContext}
     * @memberof GraphManagerService
     */
    getContext(name) {
        for (const key in this.nodes) {
            if (this.nodes.hasOwnProperty(key)) {
                const node = this.nodes[key];
                if (node instanceof spinal_model_graph_1.SpinalContext && node.getName().get() === name) {
                    return node;
                }
            }
        }
    }
    /**
     * Return all context with type
     * @param type
     */
    getContextWithType(type) {
        const res = [];
        for (const key in this.nodes) {
            if (this.nodes.hasOwnProperty(key)) {
                const node = this.nodes[key];
                if (node instanceof spinal_model_graph_1.SpinalContext && node.getType().get() === type) {
                    res.push(node);
                }
            }
        }
        return res;
    }
    /**
     * Retr
     * @param type
     */
    getNodeByType(type) {
        const res = [];
        for (const key in this.nodes) {
            if (this.nodes.hasOwnProperty(key)) {
                const node = this.nodes[key];
                if (node.getType().get() === type) {
                    res.push(node);
                }
            }
        }
        return res;
    }
    /**
     * Remove the node referenced by id from th graph.
     * @param {string} id
     * @returns {Promise<void>}
     * @memberof GraphManagerService
     */
    removeFromGraph(id) {
        if (this.nodes.hasOwnProperty(id)) {
            for (const callback of this.listenerOnNodeRemove.values()) {
                callback(id);
            }
            return this.nodes[id].removeFromGraph();
        }
    }
    /**
     * Create a new node.
     * The node newly created is volatile
     * i.e it won't be store in the filesystem as long it's not added as child to another node
     * @param {{[key: string]: any}} info information of the node
     * @param {spinal.Model} [element] element pointed by the node
     * @returns {string} return the child identifier
     * @memberof GraphManagerService
     */
    createNode(info, element) {
        const node = new spinal_model_graph_1.SpinalNode(undefined, undefined, element);
        if (!info.hasOwnProperty('type')) {
            info['type'] = node.getType().get();
        }
        const nodeId = node.info.id.get();
        info['id'] = nodeId;
        for (const key in info) {
            if (!node.info._attribute_names.includes(key)) {
                node.info.add_attr(key, info[key]);
            }
            else {
                node.info[key].set(info[key]);
            }
        }
        this._addNode(node);
        return nodeId;
    }
    /**
     * d
     * @param {string} parentId
     * @param {string} childId
     * @param {string} contextId
     * @param {string} relationName
     * @param {number} relationType
     * @returns {Promise<SpinalNode<any>>}
     * @memberof GraphManagerService
     */
    addChildInContext(parentId, childId, contextId, relationName, relationType) {
        if (!this.nodes.hasOwnProperty(parentId)) {
            return Promise.reject(Error(`Node parent id ${parentId} not found`));
        }
        if (!this.nodes.hasOwnProperty(childId)) {
            return Promise.reject(Error(`Node child id ${childId} not found`));
        }
        if (!this.nodes.hasOwnProperty(contextId)) {
            return Promise.reject(Error(`Node context id ${contextId} not found`));
        }
        const child = this.nodes[childId];
        const context = this.nodes[contextId];
        return this.nodes[parentId].addChildInContext(child, relationName, relationType, context);
    }
    /**
     *
     * Add the node corresponding to childId as child to the node corresponding to the parentId
     * @param {string} parentId
     * @param {string} childId
     * @param {string} relationName
     * @param {string} relationType
     * @returns {Promise<boolean>} return true if the child could be added false otherwise.
     * @memberof GraphManagerService
     */
    async addChild(parentId, childId, relationName, relationType) {
        if (!this.nodes.hasOwnProperty(parentId)) {
            return Promise.resolve(false);
        }
        if (!this.nodes.hasOwnProperty(childId)) {
            return Promise.resolve(false);
        }
        await this.nodes[parentId].addChild(this.nodes[childId], relationName, relationType);
        return true;
    }
    /**
     *
     * Create a node and add it as child to the parentId.
     * @param {string} parentId id of the parent node
     * @param {SpinalNodeObject} node must have an attr. 'info' and can have an attr. 'element'
     * @param {string} relationName
     * @param {number} relationType
     * @returns {Promise<boolean>} return true if the node was created added as child
     * to the node corresponding to the parentId successfully
     * @memberof GraphManagerService
     */
    addChildAndCreateNode(parentId, node, relationName, relationType) {
        if (!node.hasOwnProperty('info')) {
            return Promise.reject(false);
        }
        const nodeId = this.createNode(node.info, node.element);
        return this.addChild(parentId, nodeId, relationName, relationType);
    }
    async isChild(parentId, childId, linkRelationName) {
        if (!this.nodes.hasOwnProperty(parentId)) {
            return Promise.resolve(false);
        }
        const children = await this.nodes[parentId].getChildren(linkRelationName);
        let res = false;
        for (const child of children) {
            this._addNode(child);
            if (child.info.id.get() === childId) {
                res = true;
            }
        }
        return res;
    }
    /**
     * add a node to the set of node
     * @param {SpinalNode<any>} node
     * @memberof GraphManagerService
     */
    _addNode(node) {
        if (!this.nodes.hasOwnProperty(node.getId().get())) {
            this.nodes[node.info.id.get()] = node;
            // a node the hub does not have yet is held here until it is stored (see _fresh)
            if (!isStored(node)) {
                this._fresh.set(node.info.id.get(), node);
                if (this._fresh.size >= this._freshSweepAt) {
                    for (const [id, fresh] of this._fresh) {
                        if (isStored(fresh))
                            this._fresh.delete(id);
                    }
                    this._freshSweepAt = Math.max(256, this._fresh.size * 2);
                }
            }
            for (const callback of this.listenersOnNodeAdded.values()) {
                callback(node.info.id.get());
            }
        }
    }
    /**
     * Check if all children from a node are loaded
     * @private
     * @param {string} nodeId id of the desired node
     * @returns {boolean} return true if all children of the node is loaded false otherwise
     * @memberof GraphManagerService
     */
    _areAllChildrenLoaded(nodeId) {
        if (!this.nodes.hasOwnProperty(nodeId)) {
            return false;
        }
        let childrenIds;
        try {
            childrenIds = this.nodes[nodeId].getChildrenIds();
        }
        catch (e) {
            // (a relation not listed with its node, whose children the program does not hold all)
            if (isNotListed(e))
                return false;
            throw e;
        }
        let hasAllChild = true;
        for (let i = 0; i < childrenIds.length && hasAllChild; i += 1) {
            hasAllChild = this.nodes.hasOwnProperty(childrenIds[i]);
        }
        return hasAllChild;
    }
    /**
     * Bind the node if needed and save the callback function
     * @private
     * @param {string} nodeId
     * @returns {void}
     * @memberof GraphManagerService
     */
    _bindNode(nodeId) {
        if (this.binders.has(nodeId) || !this.nodes.hasOwnProperty(nodeId)) {
            return;
        }
        this.binders.set(nodeId, this.nodes[nodeId].bind(this._bindFunc.bind(this, nodeId)));
    }
    /**
     * call the callback method of all the binder of the node
     * @private
     * @param {string} nodeId
     * @memberof GraphManagerService
     */
    _bindFunc(nodeId) {
        this.setInfo(nodeId);
        if (this.bindedNode.has(nodeId)) {
            for (const callback of this.bindedNode.get(nodeId).values()) {
                callback(this.getInfo(nodeId));
            }
        }
    }
    /**
     * @private
     * @param {string} nodeId
     * @param {*} binder
     * @returns {boolean}
     * @memberof GraphManagerService
     */
    _unBind(nodeId, binder) {
        if (!this.bindedNode.has(nodeId)) {
            return false;
        }
        const res = this.bindedNode.get(nodeId).delete(binder);
        if (this.bindedNode.get(nodeId).size === 0) {
            this.nodes[nodeId].unbind(this.binders.get(nodeId));
            this.binders.delete(nodeId);
            this.bindedNode.delete(nodeId);
        }
        return res;
    }
    hasChildInContext(nodeId, contextId) {
        if (contextId === nodeId) {
            return true;
        }
        if (this.nodes.hasOwnProperty(nodeId)) {
            const mapMap = this.nodes[nodeId].children;
            for (const [, map] of mapMap) {
                for (const [, rela] of map) {
                    if (rela.contextIds.has(contextId)) {
                        return true;
                    }
                }
            }
        }
        return false;
    }
    /**
     * Return all parents for the relation names no matter the type of relation
     * @param {string} nodeId The node id whose parents are recovered
     * @param {String[]} [relationNames=[]] Array containing the relation names of the desired parents
     * @returns {Promise<Array<SpinalNode<any>>>} Promise containing the parents that were found
     * @throws {TypeError} If the relationNames are neither an array, a string or omitted
     * @throws {TypeError} If an element of relationNames is not a string
     */
    async getParents(nodeId, relationNames) {
        let node = this.nodes[nodeId];
        if (node) {
            const result = await node.getParents(relationNames);
            const parents = result.filter((parent) => parent instanceof spinal_model_graph_1.SpinalNode);
            return parents.map((parent_1) => {
                this._addNode(parent_1);
                return this.getInfo(parent_1.getId().get());
            });
        }
    }
}
exports.GraphManagerService = GraphManagerService;
exports.default = GraphManagerService;
//# sourceMappingURL=GraphManagerService.js.map
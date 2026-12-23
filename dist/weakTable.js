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
exports.weakTable = weakTable;
function weakTable() {
    // (an engine without weak references: a plain table, as before)
    if (typeof WeakRef === 'undefined' || typeof Proxy === 'undefined')
        return {};
    const refs = new Map();
    const registry = typeof FinalizationRegistry === 'undefined'
        ? undefined
        : new FinalizationRegistry((held) => {
            if (refs.get(held.id) === held.ref)
                refs.delete(held.id);
        });
    const read = (id) => {
        const ref = refs.get(id);
        if (ref === undefined)
            return undefined;
        const value = ref.deref();
        if (value === undefined)
            refs.delete(id);
        return value;
    };
    return new Proxy({}, {
        get(target, id) {
            if (typeof id !== 'string')
                return Reflect.get(target, id);
            const value = read(id);
            // (hasOwnProperty, toString... of a plain object)
            return value !== undefined ? value : Reflect.get(target, id);
        },
        set(_target, id, value) {
            if (typeof id !== 'string')
                return false;
            if (value === undefined || value === null) {
                refs.delete(id);
                return true;
            }
            const ref = new WeakRef(value);
            refs.set(id, ref);
            if (registry !== undefined)
                registry.register(value, { id, ref });
            return true;
        },
        has(_target, id) {
            return typeof id === 'string' && read(id) !== undefined;
        },
        deleteProperty(_target, id) {
            if (typeof id === 'string')
                refs.delete(id);
            return true;
        },
        ownKeys() {
            const ids = [];
            for (const id of Array.from(refs.keys()))
                if (read(id) !== undefined)
                    ids.push(id);
            return ids;
        },
        getOwnPropertyDescriptor(_target, id) {
            const value = typeof id === 'string' ? read(id) : undefined;
            return value === undefined ? undefined : { value, writable: true, enumerable: true, configurable: true };
        },
    });
}
//# sourceMappingURL=weakTable.js.map
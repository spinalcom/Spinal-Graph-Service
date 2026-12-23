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

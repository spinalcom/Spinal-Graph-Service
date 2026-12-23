import type { Model, Str } from 'spinal-core-connectorjs';
export interface InfoModel extends Model {
    id: string | Str;
    [key: string]: any;
}

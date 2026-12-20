export interface Env { DB:D1Database, BOOTSTRAP_SECRET?:string }
export interface Change { kind:string, id:string, before:unknown, after:unknown }

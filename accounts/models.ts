export const actions=['read','check','import','roster','finance','pay','export']
export const defaults:Record<string,string[]>={
  admin:actions,officer:['read','check','import'],treasurer:['read','finance','pay'],viewer:['read']
}
export interface Actor {
  id:string
  login:string
  name:string
  role:string
  groups:string[]
  permissions:string[]
  active:boolean
  version:number
}
export type Row=Omit<Actor,'groups'|'permissions'|'active'> & {
  groups:string, permissions:string, active:number, salt:string, hash:string
}

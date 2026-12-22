import {notify,warn,modal} from './ui'
export const state:any={page:'sheet',group:'1'}
export const groups=[['1','First Year'],['2','Second Year'],['3','Third Year'],['4','Fourth Year'],['officers','Officers']]
export const admin=()=>state.user.role==='admin'
export const can=(action:string)=>admin()||state.user.permissions.includes(action)
export const visible=()=>groups.filter(([g])=>admin()||!state.user.groups.length||state.user.groups.includes(g))
export const pages:Record<string,(v:HTMLElement)=>any>={}
export const refresh=()=>state.render(true).catch(warn)
export const saved=async(msg='Saved')=>{modal.close();await refresh();notify(msg)}

import type {DayCheck} from '../attendance/models'
export type Target=DayCheck & {number:string,current:string,frozen:string}
export type Preview={op:string,version:number,manifest:string,count:number,published:string|null,expires:number}
export type Entry={person:string,checkpoint:string,number:string,current:string,frozen:string,
 version:number,value:string,source:string,active:number,kind:string,owner:string}

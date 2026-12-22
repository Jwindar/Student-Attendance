export const clocks=['AM_IN','AM_OUT','PM_IN','PM_OUT']
export const kinds=[...clocks,'UNIFORM','FLAT']
export const groups=['1','2','3','4','officers']
export type Rates={student:Record<string,number>,officer:Record<string,number>}
export type Windows=Record<string,[string,string]>
export interface Settings {
 department:string
 zone:string
 windows:Windows
 rates:Rates
 version:number
}
export interface Day extends Omit<Settings,'department'> {
 id:string
 term_id:string
 date:string
 title:string
 groups:string[]
 sessions:string[]
 uniform:boolean
 mode:'check'|'flat'
 state:'open'|'reopened'|'finalized'
 finalized_at?:number|null
 checkpoints:{id:string,kind:string}[]
 maximum:{student:number,officer:number}
}
export type Input=Record<string,unknown>

export type Cell={value:'checked'|'unchecked'|'excused',version:number,reason?:string}
export type Check=Cell & {person:string,checkpoint:string}
export type DayCheck=Check & {day:string}
export type Source='manual'|'import'|'restore'|'undo'|'appeal'
export type Row={id:string,name:string,number:string,fines:number,cells:Record<string,Cell>}

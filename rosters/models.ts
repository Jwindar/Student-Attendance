export type Person={id:string,number:string,surname:string,given:string,middle:string,name:string}
export type Member=Person & {year:number,group:string,version:number}
export type Enrollment=Person & {known:boolean}

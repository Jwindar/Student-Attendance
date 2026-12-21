export function clean(s:string){return s.normalize('NFC').trim().replace(/\s+/gu,' ')}

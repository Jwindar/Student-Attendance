import {strToU8,zipSync} from 'fflate'
import {esc,table} from './ui'
type Row=(string|number)[]
export function download(blob:Blob,filename:string){
 const url=URL.createObjectURL(blob)
 const a=document.createElement('a')
 a.href=url;a.download=filename;a.click()
 setTimeout(()=>URL.revokeObjectURL(url),30000)
}
export function workbook(rows:Row[]){
 const uri='http://schemas.openxmlformats.org/'
 const rel=uri+'officeDocument/2006/relationships'
 const schema=uri+'spreadsheetml/2006/main'
 const link=(type:string,file:string)=>`<Relationships xmlns="${uri}package/2006/relationships"><Relationship Id="rId1" Type="${rel}/${type}" Target="${file}"/></Relationships>`
 const xml=(s:string)=>strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+s)
 const cells=rows.map((row,i)=>'<row r="'+(i+1)+'">'+row.map(v=>{
 if(typeof v==='number'&&Number.isFinite(v))return '<c s="1"><v>'+v+'</v></c>'
 const text=esc(v).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g,'')
 return '<c t="inlineStr"><is><t xml:space="preserve">'+text+'</t></is></c>'
 }).join('')+'</row>').join('')
 const content='application/vnd.openxmlformats-officedocument.spreadsheetml.'
 const files=zipSync({
 '[Content_Types].xml':xml(`<Types xmlns="${uri}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${content}sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${content}worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${content}styles+xml"/></Types>`),
 '_rels/.rels':xml(link('officeDocument','xl/workbook.xml')),
 'xl/workbook.xml':xml(`<workbook xmlns="${schema}" xmlns:r="${rel}"><sheets><sheet name="Rollbook" sheetId="1" r:id="rId1"/></sheets></workbook>`),
 'xl/_rels/workbook.xml.rels':xml(link('worksheet','worksheets/sheet1.xml').replace('</Relationships>',`<Relationship Id="rId2" Type="${rel}/styles" Target="styles.xml"/></Relationships>`)),
 'xl/styles.xml':xml(`<styleSheet xmlns="${schema}">
 <numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;₱&quot;#,##0.00"/></numFmts>
 <fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>
 <fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
 <borders count="1"><border/></borders>
 <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
 <cellXfs count="2"><xf xfId="0"/><xf xfId="0" numFmtId="164" applyNumberFormat="1"/></cellXfs>
 <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`),
 'xl/worksheets/sheet1.xml':xml(`<worksheet xmlns="${schema}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="35" customWidth="1"/><col min="2" max="16384" width="21" customWidth="1"/></cols><sheetData>${cells}</sheetData></worksheet>`)
 })
 return new Blob([new Uint8Array(files)],{type:content+'sheet'})
}
export function report(name:string,rows:Row[],format:string){
 if(format==='xlsx'){download(workbook(rows),name+'.xlsx');return}
 const view=window.open('','_blank')
 if(!view)throw Error('Allow pop-ups to open the printable report.')
 view.opener=null
 view.document.title=name
 const size=8
 let html=''
 for(let i=1;i<rows[0].length;i+=size){
 const head=[rows[0][0],...rows[0].slice(i,i+size)].map(String)
 const body=rows.slice(1).map(row=>[row[0],...row.slice(i,i+size)].map(v=>typeof v==='number'?'₱'+v.toLocaleString('en-PH',{minimumFractionDigits:2}):esc(v)))
 html+='<article><h2>'+esc(name)+'</h2>'+table(head,body)+'</article>'
 }
 view.document.body.innerHTML='<style>@page{size:landscape;margin:12mm}body{font:11px system-ui}table{width:100%;border-collapse:collapse}td,th{padding:6px;border:1px solid #bbb;text-align:left}thead{display:table-header-group}article+article{break-before:page}tr{break-inside:avoid}</style>'+html
 view.print()
}
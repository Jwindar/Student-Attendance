import type { Env } from '../core/models'
import { HttpError } from '../core/services'
import { route } from './routes'

export default {
  async fetch(req:Request,env:Env):Promise<Response> {
    const {pathname,origin}=new URL(req.url)
    const headers={'Cache-Control':'no-store'}
    try {
      if(!pathname.startsWith('/api/v1/')) throw new HttpError(404,'Unknown route')
      const source=req.headers.get('Origin')
      if((req.method!=='GET'||source) && origin!==source) throw new HttpError(403,'Cross-origin request')
      const result=await route(req,env,pathname.slice(7))
      if(result instanceof Response) {
        const response=new Response(result.body,result)
        response.headers.set('Cache-Control','no-store')
        return response
      }
      return Response.json(result,{headers})
    } catch(e) {
      const err=e instanceof HttpError ? e :
        /quota|limit exceeded|overloaded/i.test(String(e))
          ? new HttpError(503,'Service temporarily unavailable. Retry with the same request key.')
          : e instanceof SyntaxError ? new HttpError(422,'Invalid input') : new HttpError(500,'Internal error')
      return Response.json({error:err.message},{status:err.status,headers})
    }
  }
}

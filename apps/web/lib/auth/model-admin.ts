import {isFeatureEnabled} from '@vibesboard/policy/features'
import {requireWorkspace} from './workspace'

export async function requireModelAdmin(request:Request){
 const access=await requireWorkspace(request,'admin')
 if(!access.ok)return access
 const tenantId=access.workspace.id
 if(!(await isFeatureEnabled(tenantId,'BYO_LLM')))return {ok:false as const,response:Response.json({error:'BYO_LLM is not enabled for this workspace'},{status:403})}
 return {ok:true as const,tenantId}
}

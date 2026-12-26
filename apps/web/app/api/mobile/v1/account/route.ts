import { createHash,randomBytes,randomUUID } from 'node:crypto'
import { and,eq,gt,inArray } from 'drizzle-orm'
import { requireAuth } from '@/lib/auth/route-handler'
import { sendDeletionCode } from '@vibesboard/adapter-better-auth'
import { getMigrateDb } from '@vibesboard/adapter-postgres/client'
import { users,verifications,tenantMembers,tenants,agents,files } from '@vibesboard/adapter-postgres/schema'
import { deleteFile,isAgentFileKey } from '@vibesboard/adapter-s3'
import {deletionPlan} from './policy'

const reject=(error:string,status=400)=>Response.json({error},{status})
const hash=(code:string)=>createHash('sha256').update(code).digest('hex')

async function requestCode(id:string,email:string,identifier:string){
   const db=getMigrateDb()
   const code=randomBytes(8).toString('hex').toUpperCase()
   const challenge=randomUUID()
   const accepted=await db.transaction(async tx=>{
     const [viewer]=await tx.select().from(users).where(eq(users.id,id)).for('update')
     if(!viewer||viewer.disabled||viewer.email!==email||!viewer.emailVerified||viewer.isSuperAdmin)return false
     const [recent]=await tx.select({id:verifications.id}).from(verifications).where(and(eq(verifications.identifier,identifier),gt(verifications.createdAt,new Date(Date.now()-60000)))).limit(1)
     if(recent)return false
     await tx.delete(verifications).where(eq(verifications.identifier,identifier))
     await tx.insert(verifications).values({id:challenge,identifier,value:hash(code),expiresAt:new Date(Date.now()+600000)})
     return true
   })
   if(!accepted)return reject('Use a verified, non-platform-admin account and wait a minute between requests.',429)
   try{await sendDeletionCode(email,code)}
   catch{
     await db.delete(verifications).where(eq(verifications.id,challenge))
     return reject('Unable to send the confirmation email. Contact your server administrator.',503)
   }
   return Response.json({sent:true})
}

// Identity operations use the migrate role. Only the authenticated user's own
// email challenge and exclusively owned personal workspaces can be removed.
export async function POST(req:Request){
 const session=await requireAuth()
 if(!session.ok)return session.response
 if(req.headers.get('content-type')?.split(';')[0]!=='application/json')return reject('JSON required',415)
 const body=await req.json().catch(()=>null)
 const {id,email}=session.user
 const identifier='mobile-delete:'+id+':'+hash(email)
 if(body?.action==='request')return requestCode(id,email,identifier)
 if(body?.action!=='delete'||typeof body.code!=='string'||!/^[0-9A-F]{16}$/i.test(body.code))return reject('Enter the confirmation code from your email.')
 const result=await getMigrateDb().transaction<{keys:string[]}|{error:string}>(async tx=>{
   const [viewer]=await tx.select().from(users).where(eq(users.id,id)).for('update')
   if(!viewer||viewer.email!==email||viewer.isSuperAdmin||viewer.disabled||!viewer.emailVerified)return {error:'Account cannot be deleted.'}
   const [challenge]=await tx.select().from(verifications).where(and(eq(verifications.identifier,identifier),eq(verifications.value,hash(body.code.toUpperCase())),gt(verifications.expiresAt,new Date()))).for('update')
   if(!challenge)return {error:'The code is invalid or expired.'}
   // Lock workspaces before counting members so concurrent joins cannot
   // turn an exclusive workspace into a shared one during deletion.
   const owned=await tx.select({id:tenants.id,personal:tenants.isPersonal,createdBy:tenants.createdBy,role:tenantMembers.role}).from(tenantMembers).innerJoin(tenants,eq(tenants.id,tenantMembers.tenantId)).where(eq(tenantMembers.userId,id)).orderBy(tenants.id).for('update')
   const memberships=owned.length?await tx.select().from(tenantMembers).where(inArray(tenantMembers.tenantId,owned.map(w=>w.id))).for('update'):[]
   const plan=deletionPlan(id,owned.map(w=>{
    const team=memberships.filter(m=>m.tenantId===w.id)
    return {...w,members:team.length,otherAdmins:team.filter(m=>m.userId!==id&&m.role!=='MEMBER').length}
   }))
   if('error' in plan)return plan
   const keys=new Set<string>()
   if(plan.personalIds.length){
     const rows=await tx.select({id:agents.id,tenantId:agents.tenantId,fileKeys:agents.fileKeys}).from(agents).where(inArray(agents.tenantId,plan.personalIds))
     const objects=await tx.select({tenantId:files.tenantId,agentId:files.agentId,fileKey:files.fileKey}).from(files).where(inArray(files.tenantId,plan.personalIds))
     for(const agent of rows) for(const key of agent.fileKeys) if(isAgentFileKey(key,agent.tenantId,agent.id))keys.add(key)
     for(const f of objects)if(isAgentFileKey(f.fileKey,f.tenantId,f.agentId))keys.add(f.fileKey)
     await tx.delete(tenants).where(and(inArray(tenants.id,plan.personalIds),eq(tenants.isPersonal,true),eq(tenants.createdBy,id)))
   }
   await tx.delete(verifications).where(eq(verifications.identifier,identifier))
   await tx.delete(users).where(eq(users.id,id))
   return {keys:[...keys]}
 })
 if('error' in result)return reject(result.error,409)
 for(let i=0;i<result.keys.length;i+=8){
   const batch=await Promise.allSettled(result.keys.slice(i,i+8).map(key=>deleteFile(key)))
   if(batch.some(r=>r.status==='rejected'))console.warn('[account] storage cleanup incomplete')
 }
 return Response.json({deleted:true})
}

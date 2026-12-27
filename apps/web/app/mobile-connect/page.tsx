import {notFound,redirect} from 'next/navigation'
import {auth} from '@/auth'
import {listUserWorkspaces,setActiveTenantId} from '@/lib/tenant-context'
import {isUuid} from '@vibesboard/utils'
import {isSuperAdmin} from '@vibesboard/policy/permissions'
import {Button} from '@/components/ui/button'
import { destination } from './destination'

export const metadata={title:'Continue from Vibesboard Mobile',robots:{index:false,follow:false}}

async function resolve(service:string,workspace:string,account:string){
 const target=destination(service)
 if(!target||!isUuid(workspace)||!isUuid(account))notFound()
 const session=await auth()
 if(!session){
   const next='/mobile-connect?'+new URLSearchParams({service,workspace,account}).toString()
   redirect('/sign-in?next='+encodeURIComponent(next))
 }
 if(session.user.id!==account)return null
 const [member]=await listUserWorkspaces(account,workspace)
 if(!member||(target.admin&&!['TENANT_ADMIN','SUPER_ADMIN'].includes(member.role)))return null
 if(service==='admin'&&!(await isSuperAdmin(account)))return null
 return {target,member,email:session.user.email}
}
export default async function Connect({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const {service,workspace,account}=await searchParams
 if(typeof service!=='string'||typeof workspace!=='string'||typeof account!=='string')notFound()
 const info=await resolve(service,workspace,account)
 if(!info)return <main className="mx-auto max-w-md p-6">This browser account cannot access the requested workspace or feature. Sign in with the same account you use on your phone and try again.</main>
 async function proceed(){
  'use server'
  const verified=await resolve(String(service),String(workspace),String(account))
  if(!verified)notFound()
  await setActiveTenantId(verified.member.id)
  redirect(verified.target.path)
 }
 return <main className="mx-auto my-auto max-w-md space-y-5 p-6">
 <h1 className="text-2xl font-semibold">{info.target.label}</h1>
 <p>Continue as <strong>{info.email}</strong> in <strong>{info.member.name}</strong> ({info.member.slug}). This switches your browser to this workspace.</p>
 <p>When finished, return to Vibesboard on your phone.</p>
 <form action={proceed}><Button type="submit">Continue</Button></form>
 </main>
}

import { useState } from 'react'
import { Text,View } from 'react-native'
import type {Api} from '../api'
import {Button,Card,Feedback,Field} from '../ui'
import {json} from '../management/model'
import {Chip,styles as s} from '../management/controls'
import {invitationToken} from './onboarding'

type Preview={tenant_name:string;email:string;role:string;status:string}
export function Join({api,server,opened}:{api:Api;server:string;opened:(id:string)=>void}){
 const [mode,choose]=useState<'create'|'join'>()
 const [value,edit]=useState('')
 const [slug,setSlug]=useState('')
 const [busy,wait]=useState(false)
 const [error,fail]=useState('')
 const [invite,show]=useState<Preview>()
 function change(next?:'create'|'join'){
    if(busy)return
    edit('');setSlug('');fail('');show(undefined);choose(next)
 }
 async function submit(){
   if(busy)return
   wait(true);fail('')
   try{
     if(mode==='create'){
       const {tenant}=await api<{tenant:{id:string}}>('/api/tenants/create-team',json('POST',{name:value.trim(),slug:slug.trim()||undefined}))
       opened(tenant.id)
     }else {
       const path='/api/invitations/'+invitationToken(value,server)
       if(!invite){
         const {invitation}=await api<{invitation:Preview}>(path)
         if(invitation.status!=='pending')throw new Error('This invitation is no longer available.')
         show(invitation)
         return
       }
       const result=await api<{tenant_id:string}>(path+'/accept',json('POST',{}))
       opened(result.tenant_id)
     }
     edit('');choose(undefined);show(undefined);setSlug('')
   }catch(e){fail(e instanceof Error?e.message:'Unable to join the workspace.')}
   finally{wait(false)}
 }
 return <Card>
  <Text style={s.tag}>Add workspace</Text>
  <View style={s.wrap}>{(['create','join'] as const).map(item=><Chip key={item} label={item==='create'?'Create a team':'Use invitation'} active={mode===item} onPress={()=>change(item===mode?undefined:item)}/>)}</View>
  {mode&&<>
  {invite?<><Text style={s.label}>{invite.tenant_name}</Text><Text style={s.hint}>Invitation for {invite.email} · {invite.role==='MEMBER'?'Member':'Administrator'}</Text></>:<Field label={mode==='create'?'Workspace name':'Invitation link or code'} value={value} autoCapitalize="none" autoCorrect={false} onChangeText={edit} editable={!busy} secureTextEntry={mode==='join'}/>}
  {mode==='create'&&<Field label="Workspace slug (optional)" autoCapitalize="none" autoCorrect={false} value={slug} onChangeText={setSlug} editable={!busy}/>}
  {!!error&&<Feedback message={error}/>}
  <Button label={mode==='create'?'Create workspace':invite?'Accept invitation':'Review invitation'} disabled={!value.trim()} busy={busy} onPress={()=>void submit()}/>
  <Button label="Cancel" variant="secondary" disabled={busy} onPress={()=>change()}/>
  </>}
 </Card>
}

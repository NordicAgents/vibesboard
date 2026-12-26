import { useState } from 'react'
import {Text} from 'react-native'
import { type Api, type Session } from '../api'
import {Button, Card, Feedback, Field} from '../ui'
import {json} from '../management/model'
import { Back, confirm, NavRow, styles as s } from '../management/controls'

type Section='profile'|'password'|'delete'|'devices'
export function Account({api,session,reset,rename}:{api:Api;session:Session;reset:()=>void;rename:(name:string)=>Promise<void>}){
 const [section,open]=useState<Section>()
 const [name,setName]=useState(session.user.name||'')
 const [old,setOld]=useState('')
 const [password,setPassword]=useState('')
 const [code,setCode]=useState('')
 const [sent,setSent]=useState(false)
 const [notice,say]=useState('')
 const [error,fail]=useState('')
 const [busy,wait]=useState(false)
 function change(next?:Section){
   if(busy)return
   open(next);setOld('');setPassword('');setCode('');setSent(false);say('');fail('')
 }
 async function submit(){
   if(busy)return
   wait(true);fail('');say('')
   try{
     if(section==='delete'){
       await api('/api/mobile/v1/account',json('POST',sent?{action:'delete',code:code.trim()}:{action:'request'}))
       if(sent){reset();return}
       setSent(true)
       return
     }
     if(section==='devices')await api('/api/auth/revoke-other-sessions',json('POST',{}))
     if(section==='password'){
       if(password.length<8)throw new Error('Enter at least eight characters.')
       await api('/api/auth/change-password',json('POST',{currentPassword:old,newPassword:password,revokeOtherSessions:true}))
       reset()
       return
     }
     if(section==='profile'){
       await api('/api/auth/update-user',json('POST',{name:name.trim()}))
       await rename(name.trim())
     }
     say(section==='devices'?'Other sessions signed out.':'Profile updated.')
   }catch(e){fail(e instanceof Error?e.message:'Unable to update account.')}
   finally{wait(false)}
 }
 if(!section)return <Card>
 <Text style={s.tag}>Account</Text>
 <NavRow icon="person-outline" title="Profile" onPress={()=>change('profile')}/>
 <NavRow icon="lock-closed-outline" title="Change password" onPress={()=>change('password')}/>
 <NavRow icon="phone-portrait-outline" title="Signed-in devices" onPress={()=>change('devices')}/>
 <NavRow icon="trash-outline" title="Delete account" onPress={()=>change('delete')}/>
 </Card>
 return <Card>
 <Back label="Account" onPress={()=>change()}/>
 {section==='profile'&&<>
 <Text style={s.hint}>{session.user.email}</Text>
 <Field label="Display name" value={name} maxLength={100} onChangeText={setName} editable={!busy}/>
 <Button label="Save name" disabled={!name.trim()} busy={busy} onPress={()=>void submit()}/>
 </>}
 {section==='password'&&<>
 <Text style={s.hint}>Changing your password signs you out of all devices. Sign in again with your new password.</Text>
 <Field label="Current password" value={old} onChangeText={setOld} secureTextEntry autoComplete="current-password" editable={!busy}/>
 <Field label="New password" autoComplete="new-password" value={password} onChangeText={setPassword} maxLength={128} secureTextEntry editable={!busy}/>
 <Button label="Change password" disabled={!old||!password} busy={busy} onPress={()=>void submit()}/>
 </>}
 {section==='devices'&&<>
 <Text style={s.text}>Keep this phone signed in and revoke every other web and mobile session for {session.user.email}.</Text>
 <Button label="Sign out other devices" busy={busy} onPress={()=>confirm('Sign out other devices?','You will need to sign in on those devices again.','Sign out',()=>void submit())}/>
 </>}
 {section==='delete'&&<>
 <Text style={s.label}>Permanently delete {session.user.email}?</Text>
 <Text style={s.text}>Your sign-in, personal workspace, agents and conversations will be deleted. Shared team content stays with the team. Assign another team administrator before leaving.</Text>
 {sent&&<Field label="Email confirmation code" autoCapitalize="characters" autoCorrect={false} maxLength={16} onChangeText={setCode} value={code} editable={!busy}/>}
 <Button label={sent?'Delete account permanently':'Email me a code'} busy={busy} disabled={sent&&code.trim().length!==16} variant={sent?'danger':'secondary'} onPress={()=>sent?confirm('Delete account?','This action cannot be undone.','Delete permanently',()=>void submit(),true):void submit()}/>
 </>}
 {!!notice&&<Text accessibilityLiveRegion="polite" style={s.label}>{notice}</Text>}
 {!!error&&<Feedback message={error}/>}
 </Card>
}

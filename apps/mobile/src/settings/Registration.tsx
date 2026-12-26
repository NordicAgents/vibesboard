import { useState } from 'react'
import { Text } from 'react-native'
import {createApi} from '../api'
import {transport} from '../session'
import { Button, Feedback, Field } from '../ui'
import {styles as s} from '../management/controls'
import {registration} from './onboarding'

export type Entry='signup'|'recover'|'verify'

export function Registration({server,mode,email,setEmail,done}:{server:string;mode:Entry;email:string;setEmail:(value:string)=>void;done:()=>void}){
  const [name,setName]=useState('')
  const [password,setPassword]=useState('')
  const [repeat,setRepeat]=useState('')
  const [error,fail]=useState('')
  const [busy,wait]=useState(false)
  const [sent,success]=useState(false)
  const signup=mode==='signup'&&!sent
  const recover=mode==='recover'
  async function submit(){
    if(busy)return
    wait(true)
    fail('')
    try{
      if(signup&&password!==repeat)throw new Error('Passwords do not match.')
      const api=createApi(server,'',()=>{},transport)
      const body=signup?registration(name,email,password):recover?{email:email.trim(),redirectTo:'/reset-password'}:{email:email.trim(),callbackURL:'/sign-in'}
      await api('/api/auth/'+(signup?'sign-up/email':recover?'request-password-reset':'send-verification-email'),{method:'POST',body:JSON.stringify(body)})
      setPassword('')
      setRepeat('')
      setEmail(email.trim())
      success(true)
    }catch(e){fail(e instanceof Error?e.message:'Unable to send email. Please try again.')}
    finally{wait(false)}
  }
  return <>
    <Text style={s.hint}>{server}</Text>
    {sent?<Text style={s.text} accessibilityLiveRegion="polite">{recover?'If this account exists, follow the reset link in your email.':'Open the verification email and follow the link, then return here to sign in.'}</Text>:<>
      {signup&&<Field label="Full name" autoComplete="name" maxLength={100} value={name} onChangeText={setName} editable={!busy}/>}
      <Field label="Email" autoComplete="email" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} value={email} onChangeText={setEmail} editable={!busy}/>
      {signup&&<>
        <Field label="New password" placeholder="At least 8 characters" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" maxLength={128} editable={!busy}/>
        <Field label="Confirm password" value={repeat} onChangeText={setRepeat} secureTextEntry autoComplete="new-password" editable={!busy}/>
        <Text style={s.hint}>By creating an account you agree to the terms of service. Read the privacy policy below.</Text>
      </>}
    </>}
    {!!error&&<Feedback message={error}/>}
    <Button label={sent?'Resend email':signup?'Create account':recover?'Email reset link':'Send verification email'} busy={busy} disabled={!email.trim()||(signup&&(!password||!name.trim()||!repeat))} onPress={()=>void submit()}/>
    <Button label="Back to sign in" disabled={busy} variant="secondary" onPress={done}/>
  </>
}

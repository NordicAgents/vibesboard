'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

export function DeleteAccount(){
 const [sent,setSent]=useState(false)
 const [busy,wait]=useState(false)
 const [code,edit]=useState('')
 const [error,fail]=useState('')
 async function submit(){
   wait(true);fail('')
   try{
     const response=await fetch('/api/mobile/v1/account',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(sent?{action:'delete',code:code.trim()}:{action:'request'})})
     if(!response.ok){fail((await response.json()).error);return}
     if(sent){window.location.replace('/sign-in');return}
     setSent(true)
   }catch{fail('Could not confirm your request. Please try again.')}
   finally{wait(false)}
 }
 return <div className="space-y-4">
 {sent&&<label className="block space-y-2">Enter the code we emailed you within ten minutes.<Input autoComplete="one-time-code" value={code} onChange={e=>edit(e.target.value)} maxLength={16}/></label>}
 {!!error&&<p role="alert">{error}</p>}
 <Button disabled={busy||(sent&&code.length!==16)} onClick={()=>void submit()}>{sent?'Delete account permanently':'Email me a confirmation code'}</Button>
 </div>
}

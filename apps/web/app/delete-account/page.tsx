import { redirect } from 'next/navigation'
import { auth } from '@/auth'
import { DeleteAccount } from './form'

export const metadata={title:'Delete your Vibesboard account',robots:{index:false}}
export default async function DeleteAccountPage(){
 const session=await auth()
 if(!session)redirect('/sign-in?next=/delete-account')
 return <main className="mx-auto max-w-md space-y-5 p-6">
 <h1 className="text-2xl font-semibold">Delete your Vibesboard account</h1>
 <p>This permanently removes {session.user.email}, your personal workspace and its agents, conversations and knowledge files. Shared team content stays with the team. Appoint another team administrator before leaving.</p>
 <DeleteAccount/>
 </main>
}

import { redirect } from 'next/navigation'
import { auth } from '@/auth'
import { DeviceApproval } from './device-approval'

export const metadata = {
  title: 'Connect your phone',
  robots: { index: false, follow: false }
}

export default async function MobileAccessPage() {
  const session = await auth()
  if (!session) redirect('/sign-in?next=/mobile-access')

  return (
    <div className="flex flex-1 flex-col items-center overflow-y-auto px-4 py-8">
      <section className="my-auto w-full max-w-md rounded-3xl border bg-card p-6 text-card-foreground shadow-soft sm:p-8">
        <p className="mb-3 font-mono text-xs uppercase tracking-widest text-muted-foreground">
          Vibesboard Mobile
        </p>
        <DeviceApproval email={session.user.email} />
      </section>
    </div>
  )
}

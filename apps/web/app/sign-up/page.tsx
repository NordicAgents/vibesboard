import { SignInView } from '@/components/auth/sign-in-view'
import { authSettings } from '@vibesboard/adapter-better-auth'
export const dynamic = 'force-dynamic'
export default function AuthPage() {
  const { mode, provider } = authSettings()
  return (
    <SignInView
      otp={mode === 'otp'}
      signUp={provider !== 'none'}
      emailDelivery={provider !== 'none'}
    />
  )
}

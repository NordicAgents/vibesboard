import { SignInView } from '@/components/auth/sign-in-view'
import {
  isEmailDeliveryConfigured,
  isGoogleSignInEnabled
} from '@/lib/first-run'

// Read the environment per request: one built image serves differently
// configured deployments.
export const dynamic = 'force-dynamic'

export default function SignInPage() {
  return (
    <SignInView
      googleEnabled={isGoogleSignInEnabled(process.env)}
      emailDelivery={isEmailDeliveryConfigured(process.env)}
    />
  )
}

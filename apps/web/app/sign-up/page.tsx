import { SignUpView } from '@/components/auth/sign-up-view'
import {
  isEmailDeliveryConfigured,
  isGoogleSignInEnabled
} from '@/lib/first-run'

// Read the environment per request: one built image serves differently
// configured deployments.
export const dynamic = 'force-dynamic'

export default function SignUpPage() {
  return (
    <SignUpView
      googleEnabled={isGoogleSignInEnabled(process.env)}
      emailDelivery={isEmailDeliveryConfigured(process.env)}
    />
  )
}

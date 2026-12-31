'use client'

import { LoginForm } from '@/components/login-form'
import { CodeForm } from './code-form'
import { useSearchParams } from 'next/navigation'
import { getSafeRedirectPath } from '@/lib/redirects'

export function SignInView({
  otp,
  signUp,
  emailDelivery
}: {
  otp: boolean
  signUp: boolean
  emailDelivery: boolean
}) {
  const searchParams = useSearchParams()
  const rawRedirectedFrom =
    searchParams.get('redirectedFrom') ?? searchParams.get('next') ?? undefined
  const redirectedFrom = getSafeRedirectPath(rawRedirectedFrom) ?? undefined

  return (
    <div className="flex min-h-[calc(100dvh-4rem)] flex-col items-center justify-center bg-[#f7f7f5] px-4 py-8 dark:bg-[#111918] sm:px-6">
      {/* Card */}
      <div className="w-full max-w-[400px] animate-fade-slide-in">
        {/* Logo / Brand mark */}
        <div className="mb-8 text-center">
          <h1 className="font-sans text-3xl font-medium text-[#222f30] dark:text-[#f5f8f7]">
            {otp
              ? 'Welcome to Vibesboard'
              : signUp
                ? 'Create your account'
                : 'Welcome back'}
          </h1>
          <p className="mt-2 text-sm text-[#445e5f] dark:text-[#6f7f80]">
            {otp
              ? 'Enter your email to sign in or create an account.'
              : signUp
                ? 'Start building with Vibesboard'
                : 'Sign in to continue to Vibesboard'}
          </p>
        </div>

        <div className="rounded-[1.75rem] border border-[#e4e3e3] bg-[#f5f8f7] p-6 shadow-soft dark:border-[#344348] dark:bg-[#192425] sm:p-8">
          {otp ? (
            <CodeForm redirect={redirectedFrom ?? '/'} />
          ) : (
            <LoginForm
              action={signUp ? 'sign-up' : 'sign-in'}
              redirectedFrom={redirectedFrom}
              emailDelivery={emailDelivery}
            />
          )}
        </div>
      </div>
    </div>
  )
}

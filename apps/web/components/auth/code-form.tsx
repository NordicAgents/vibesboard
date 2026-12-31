'use client'

import { useEffect, useState } from 'react'
import { authClient } from '@/lib/auth-client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export function CodeForm({ redirect }: { redirect: string }) {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [code, setCode] = useState('')
  const [remaining, setRemaining] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!remaining) return
    const timer = setTimeout(() => setRemaining(remaining - 1), 1000)
    return () => clearTimeout(timer)
  }, [remaining])
  async function submit(verify: boolean) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const address = email.trim().toLowerCase()
      const result = verify
        ? await authClient.signIn.emailOtp({ email: address, otp: code })
        : await authClient.emailOtp.sendVerificationOtp({
            email: address,
            type: 'sign-in'
          })
      if (result.error) {
        setError(
          result.error.status === 429
            ? 'Too many attempts. Please wait before trying again.'
            : verify
              ? 'That code is invalid or expired. Try again or request a new code.'
              : 'We couldn’t send your code. Check your email address and try again.'
        )
        return
      }
      if (verify) {
        window.location.assign(redirect)
        return
      }
      setEmail(address)
      setCode('')
      setSent(true)
      setRemaining(30)
    } catch {
      setError('Unable to connect. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      className="space-y-4"
      onSubmit={e => {
        e.preventDefault()
        void submit(sent)
      }}
    >
      {sent ? (
        <div className="space-y-3">
          <p role="status" className="break-words text-sm">
            We sent a code to <strong>{email}</strong>. It expires in 10
            minutes.
          </p>
          <Label htmlFor="otp">Six-digit code</Label>
          <Input
            key="otp"
            id="otp"
            name="otp"
            autoFocus
            autoComplete="one-time-code"
            inputMode="numeric"
            pattern="[0-9]{6}"
            className="text-center font-mono text-2xl tracking-[0.3em]"
            value={code}
            onChange={e =>
              setCode(e.target.value.replace(/\D/g, '').slice(0, 6))
            }
            required
            disabled={busy}
          />
        </div>
      ) : (
        <div className="space-y-2">
          <Label htmlFor="email">Email address</Label>
          <Input
            key="email"
            name="email"
            id="email"
            type="email"
            placeholder="you@company.com"
            autoComplete="email"
            required
            disabled={busy}
            value={email}
            onChange={e => setEmail(e.target.value)}
          />
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button className="w-full" disabled={busy || (sent && code.length !== 6)}>
        {busy ? 'Please wait…' : sent ? 'Verify and continue' : 'Continue'}
      </Button>
      {sent && (
        <div className="flex justify-between text-sm">
          <button
            type="button"
            disabled={busy || remaining > 0}
            className="disabled:opacity-60"
            onClick={() => void submit(false)}
          >
            {remaining ? 'Resend in ' + remaining + 's' : 'Resend code'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setSent(false)
              setCode('')
              setError('')
            }}
          >
            Change email
          </button>
        </div>
      )}
    </form>
  )
}

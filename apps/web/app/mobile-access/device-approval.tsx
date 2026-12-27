'use client'

import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { checkDevice, decideDevice } from './approval'

export function DeviceApproval({ email }: { email: string }) {
  const [code, setCode] = useState('')
  const [verified, setVerified] = useState<string | null>(null)
  const [result, setResult] = useState<'approve' | 'deny' | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function check(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setPending(true)
    setError(null)
    try {
      setVerified(await checkDevice(code))
    } catch (err) {
      setError(
        err instanceof Error && err.name === 'Error'
          ? err.message
          : 'Could not check the code. Please try again.'
      )
    } finally {
      setPending(false)
    }
  }

  async function decide(decision: 'approve' | 'deny') {
    if (pending || !verified) return
    setPending(true)
    setError(null)
    try {
      await decideDevice(verified, decision)
      setResult(decision)
    } catch {
      setError(
        'Could not confirm your choice. Check the app or request a new code.'
      )
      setVerified(null)
      setCode('')
    } finally {
      setPending(false)
    }
  }

  if (result) {
    return (
      <div role="status" className="space-y-5">
        <h1 className="text-2xl font-medium">
          {result === 'approve' ? 'Phone approved' : 'Access denied'}
        </h1>
        <p className="text-sm leading-relaxed">
          {result === 'approve'
            ? 'Return to Vibesboard on your phone to finish signing in.'
            : 'This request cannot be used to sign in. You can close this page.'}
        </p>
        {result === 'approve' && (
          <Button asChild className="w-full">
            <a href="vibesboard://access">Open Vibesboard</a>
          </Button>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-medium">
        {verified ? 'Allow access to your account?' : 'Connect your phone'}
      </h1>
      <p className="break-words text-sm leading-relaxed">
        Signed in as <strong>{email}</strong>
      </p>
      <p className="rounded-xl border bg-secondary p-4 text-sm leading-relaxed">
        Only use a code displayed on your own phone. Never enter a code someone
        sent you or asked you to approve.
      </p>
      {verified ? (
        <div className="space-y-5">
          <p className="text-sm leading-relaxed">
            Confirm this code matches the one on your phone. Vibesboard Mobile
            will have full access to your account, including messages and
            settings in all your workspaces.
          </p>
          <p className="text-center font-mono text-2xl tracking-widest">
            {verified.slice(0, 4)}-{verified.slice(4)}
          </p>
          <div className="grid grid-cols-2 gap-3">
            <Button
              variant="outline"
              disabled={pending}
              onClick={() => decide('deny')}
            >
              Deny
            </Button>
            <Button disabled={pending} onClick={() => decide('approve')}>
              Approve
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={check} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="device-code">Device code</Label>
            <Input
              id="device-code"
              value={code}
              onChange={event => setCode(event.target.value)}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              required
              maxLength={16}
              disabled={pending}
              placeholder="XXXX-XXXX"
              className="text-center font-mono text-lg uppercase tracking-widest"
            />
          </div>
          <Button
            type="submit"
            className="w-full"
            disabled={pending || !code.trim()}
          >
            {pending ? 'Checking…' : 'Check code'}
          </Button>
        </form>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

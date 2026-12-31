'use client'

import * as React from 'react'
import toast from 'react-hot-toast'
import type { ManagedUser } from '@vibesboard/tenants'

import { PageHeader } from '@/components/ui/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'

const PAGE_SIZE = 25

type Pending = { user: ManagedUser; kind: 'disable' | 'sign-out' }

export function UsersDashboard({ currentUserId }: { currentUserId: string }) {
  const [search, setSearch] = React.useState('')
  const [page, setPage] = React.useState(1)
  const [data, setData] = React.useState<{
    users: ManagedUser[]
    total: number
  } | null>(null)
  const [failed, setFailed] = React.useState(false)
  const [busy, setBusy] = React.useState<string | null>(null)
  const [pending, setPending] = React.useState<Pending | null>(null)
  // Bumped after an action so the list is read again.
  const [version, setVersion] = React.useState(0)

  React.useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams({ page: String(page) })
    if (search) params.set('search', search)
    fetch(`/api/admin/users?${params}`, { signal: controller.signal })
      .then(async res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        setData(await res.json())
        setFailed(false)
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => controller.abort()
  }, [search, page, version])

  const act = async (
    user: ManagedUser,
    path: string,
    init: RequestInit,
    done: string
  ) => {
    setBusy(user.id)
    try {
      const res = await fetch(`/api/admin/users/${user.id}${path}`, init)
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error || 'That did not work')
      }
      toast.success(done)
      setVersion(n => n + 1)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'That did not work')
    } finally {
      setBusy(null)
    }
  }

  const setDisabled = (user: ManagedUser, disabled: boolean) =>
    act(
      user,
      '',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ disabled })
      },
      disabled ? `${user.email} is disabled` : `${user.email} can sign in again`
    )

  const signOut = (user: ManagedUser) =>
    act(user, '/sessions', { method: 'DELETE' }, `${user.email} is signed out`)

  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE))

  return (
    <div>
      <PageHeader
        title="Users"
        description="Everyone with an account. Disabling one blocks sign-in; their workspaces and agents stay as they are."
      />

      <Input
        aria-label="Search users"
        placeholder="Search by name or email"
        className="mb-4 max-w-sm"
        value={search}
        onChange={e => {
          setSearch(e.target.value)
          setPage(1)
        }}
      />

      {failed ? (
        <div className="rounded-lg border p-6 text-sm">
          <p className="mb-3">Couldn&apos;t load the accounts.</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setVersion(n => n + 1)}
          >
            Try again
          </Button>
        </div>
      ) : !data ? (
        <Skeleton className="h-40 w-full" />
      ) : data.users.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          No one matches.
        </p>
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Person</TableHead>
                <TableHead className="hidden md:table-cell">
                  Signed up
                </TableHead>
                <TableHead className="hidden text-right md:table-cell">
                  Agents
                </TableHead>
                <TableHead className="hidden text-right md:table-cell">
                  Workspaces
                </TableHead>
                <TableHead className="hidden text-right md:table-cell">
                  Signed in on
                </TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.users.map(user => {
                const self = user.id === currentUserId
                return (
                  <TableRow key={user.id}>
                    <TableCell className="break-all">
                      <div className="flex flex-wrap items-center gap-2">
                        <span>{user.name || user.email}</span>
                        {self && <Badge variant="secondary">You</Badge>}
                        {user.isSuperAdmin && (
                          <Badge variant="secondary">Super admin</Badge>
                        )}
                        {user.disabled && (
                          <Badge variant="destructive">Disabled</Badge>
                        )}
                        {!user.emailVerified && (
                          <Badge variant="outline">Email not confirmed</Badge>
                        )}
                      </div>
                      {user.name && (
                        <div className="text-xs text-muted-foreground">
                          {user.email}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="hidden whitespace-nowrap md:table-cell">
                      {new Date(user.signedUp).toLocaleDateString()}
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums md:table-cell">
                      {user.agents}
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums md:table-cell">
                      {user.workspaces}
                    </TableCell>
                    <TableCell className="hidden text-right tabular-nums md:table-cell">
                      {user.activeSessions}
                    </TableCell>
                    <TableCell>
                      {!self && (
                        <div className="flex flex-col items-end gap-2 sm:flex-row sm:justify-end">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={
                              busy === user.id || user.activeSessions === 0
                            }
                            aria-label={`Sign out ${user.email}`}
                            onClick={() =>
                              setPending({ user, kind: 'sign-out' })
                            }
                          >
                            Sign out
                          </Button>
                          {user.disabled ? (
                            <Button
                              size="sm"
                              disabled={busy === user.id}
                              aria-label={`Enable ${user.email}`}
                              onClick={() => setDisabled(user, false)}
                            >
                              Enable
                            </Button>
                          ) : (
                            <Button
                              variant="destructive"
                              size="sm"
                              disabled={busy === user.id || user.isSuperAdmin}
                              aria-label={`Disable ${user.email}`}
                              onClick={() =>
                                setPending({ user, kind: 'disable' })
                              }
                            >
                              Disable
                            </Button>
                          )}
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
          <div className="flex items-center justify-between pt-3 text-sm text-muted-foreground">
            <span>
              Page {page} of {pages} · {data.total} in total
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= pages}
                onClick={() => setPage(page + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </>
      )}

      <AlertDialog
        open={pending !== null}
        onOpenChange={open => !open && setPending(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pending?.kind === 'disable'
                ? 'Disable this account?'
                : 'Sign this person out?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pending?.kind === 'disable'
                ? `${pending.user.email} will be signed out and unable to sign in until you enable the account. Their agents keep running.`
                : `${pending?.user.email} will be signed out on every browser and phone, and can sign in again.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className={
                pending?.kind === 'disable'
                  ? 'bg-destructive text-destructive-foreground hover:bg-destructive/90'
                  : undefined
              }
              onClick={() => {
                if (!pending) return
                if (pending.kind === 'disable') setDisabled(pending.user, true)
                else signOut(pending.user)
              }}
            >
              {pending?.kind === 'disable' ? 'Disable account' : 'Sign out'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

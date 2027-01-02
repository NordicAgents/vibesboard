'use client'

import {
  createContext,
  useContext,
  useRef,
  useState,
  type ReactNode
} from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from './alert-dialog'

type Request = { title: string; description: string; action: string }
const Confirmation = createContext<(request: Request) => Promise<boolean>>(
  async () => false
)
export const useConfirmation = () => useContext(Confirmation)

export function ConfirmationProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<Request | null>(null)
  const pending = useRef<((answer: boolean) => void) | null>(null)
  function ask(next: Request) {
    return new Promise<boolean>(resolve => {
      if (pending.current) return resolve(false)
      pending.current = resolve
      setRequest(next)
    })
  }
  function finish(answer: boolean) {
    pending.current?.(answer)
    pending.current = null
    setRequest(null)
  }
  return (
    <Confirmation.Provider value={ask}>
      {children}
      <AlertDialog
        open={!!request}
        onOpenChange={open => {
          if (!open) finish(false)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{request?.title}</AlertDialogTitle>
            <AlertDialogDescription>
              {request?.description}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => finish(true)}
            >
              {request?.action}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Confirmation.Provider>
  )
}

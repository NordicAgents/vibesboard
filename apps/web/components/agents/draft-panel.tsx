'use client'

import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { GripVertical } from 'lucide-react'
import { draftWidth } from '@/lib/creator-message'
import { cn } from '@vibesboard/utils'

const key = 'vibesboard.draftWidth'

export function DraftPanel({
  mobile,
  children
}: {
  mobile: boolean
  children: ReactNode
}) {
  const [width, setWidth] = useState(40)
  useEffect(() => {
    try {
      const saved = localStorage.getItem(key)
      if (saved) setWidth(draftWidth(Number(saved)))
    } catch {
      /* Storage is optional in private windows. */
    }
  }, [])

  function save(percent: number) {
    const next = draftWidth(percent)
    setWidth(next)
    try {
      localStorage.setItem(key, String(next))
    } catch {
      /* Keep this session's width. */
    }
  }

  return (
    <div
      className={cn(
        'relative min-h-0 min-w-0 lg:block lg:w-[clamp(340px,var(--draft-width),max(340px,100%_-_380px))] lg:flex-none',
        mobile ? 'flex flex-1' : 'hidden'
      )}
      style={{ '--draft-width': width + '%' } as CSSProperties}
    >
      <div
        role="separator"
        tabIndex={0}
        aria-label="Resize draft"
        aria-orientation="vertical"
        aria-valuemin={32}
        aria-valuemax={60}
        aria-valuenow={width}
        aria-valuetext={width + '%'}
        title="Drag or use arrow keys to resize. Double-click to reset."
        className="group absolute inset-y-0 -left-2 z-10 hidden w-4 cursor-col-resize touch-none items-center justify-center select-none focus-visible:outline-none lg:flex"
        onDoubleClick={() => save(40)}
        onPointerDown={e => {
          if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={e => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
          const bounds =
            e.currentTarget.parentElement!.parentElement!.getBoundingClientRect()
          setWidth(
            draftWidth(
              Math.round(((bounds.right - e.clientX) * 100) / bounds.width)
            )
          )
        }}
        onPointerUp={() => save(width)}
        onKeyDown={e => {
          const sizes: Record<string, number> = {
            ArrowLeft: width + 2,
            ArrowRight: width - 2,
            Home: 32,
            End: 60,
            Enter: 40
          }
          if (Object.hasOwn(sizes, e.key)) {
            e.preventDefault()
            save(sizes[e.key])
          }
        }}
      >
        <span className="grid h-12 w-4 place-items-center rounded-full border border-border bg-card text-muted-foreground group-hover:text-foreground group-focus-visible:ring-2 group-focus-visible:ring-[#82b95a]">
          <GripVertical className="size-3.5" />
        </span>
      </div>
      {children}
    </div>
  )
}

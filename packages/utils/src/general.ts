import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { customAlphabet } from 'nanoid'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export const nanoid = customAlphabet(
  '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
  7
) // 7-character random string

// Letters that Unicode does not split into a base letter plus an accent.
const LATIN_LETTERS: Record<string, string> = { ø: 'o', æ: 'ae', ß: 'ss' }

/** Turns "Café" into "cafe" so links keep every letter. Expects lowercase. */
export function foldAccents(str: string) {
  return str
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[øæß]/g, letter => LATIN_LETTERS[letter])
}

export function slugify(str: string) {
  let slug = foldAccents(str.toLowerCase().trim())
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')

  while (slug.startsWith('-')) slug = slug.slice(1)
  while (slug.endsWith('-')) slug = slug.slice(0, -1)
  return slug
}

export function formatDate(input: string | number | Date): string {
  const date = new Date(input)
  const now = new Date()
  const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000)

  if (diffInSeconds < 60) {
    return 'Just now'
  }

  const diffInMinutes = Math.floor(diffInSeconds / 60)
  if (diffInMinutes < 60) {
    return `${diffInMinutes} minute${diffInMinutes === 1 ? '' : 's'} ago`
  }

  const diffInHours = Math.floor(diffInMinutes / 60)
  if (diffInHours < 24) {
    return `${diffInHours} hour${diffInHours === 1 ? '' : 's'} ago`
  }

  const diffInDays = Math.floor(diffInHours / 24)
  if (diffInDays === 1) {
    return 'Yesterday'
  }
  if (diffInDays < 7) {
    return `${diffInDays} days ago`
  }

  // Format as readable date
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined
  })
}

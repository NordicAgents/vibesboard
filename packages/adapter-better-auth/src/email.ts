import { Resend } from 'resend'
import { createTransport } from 'nodemailer'
import { authSettings } from './mode.ts'

const FROM =
  process.env.NOTIFICATION_EMAIL_FROM ?? 'Vibesboard <noreply@example.com>'
type Message = { to: string; subject: string; html: string; text: string }

async function deliver(message: Message, label: string, devValue: string) {
  const { provider } = authSettings()
  const mail = { from: FROM, ...message }
  if (provider === 'resend') {
    const result = await new Resend(process.env.RESEND_API_KEY).emails.send(
      mail
    )
    if (result.error)
      throw new Error('Email delivery failed. Check Resend configuration.')
    return
  }
  if (provider === 'smtp' || provider === 'mailpit') {
    const local = provider === 'mailpit'
    const port = Number(
      local ? process.env.MAILPIT_PORT || 1025 : process.env.SMTP_PORT || 587
    )
    const transport = createTransport({
      host: local ? '127.0.0.1' : process.env.SMTP_HOST,
      port,
      secure: !local && port === 465,
      requireTLS: !local && port !== 465,
      ignoreTLS: local,
      connectionTimeout: 10000,
      socketTimeout: 15000,
      auth:
        !local && process.env.SMTP_USER
          ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
          : undefined
    })
    await transport.sendMail(mail)
    return
  }
  if (
    provider === 'console' ||
    (provider === 'none' &&
      process.env.NODE_ENV !== 'production' &&
      label !== 'Account deletion')
  ) {
    console.log(
      `[adapter-better-auth] ${label} (dev fallback) for ${message.to}: ${devValue}`
    )
    return
  }
  throw new Error(
    'RESEND_API_KEY is not configured and no SMTP provider is available'
  )
}

export function sendSignInCode(email: string, code: string) {
  const text = `Your Vibesboard sign-in code is ${code}. It expires in 10 minutes. Never share this code. If you did not request it, ignore this email.`
  return deliver(
    {
      to: email,
      subject: 'Your Vibesboard sign-in code',
      text,
      html: `<div style="font:16px/1.6 system-ui;color:#192425;max-width:480px;margin:auto;padding:28px"><strong>Vibesboard</strong><h2>Sign in to Vibesboard</h2><p>Enter this code to continue.</p><p style="font:bold 32px monospace;letter-spacing:6px;padding:20px;background:#f5f8f7">${code}</p><p>Expires in 10 minutes. Never share this code.</p><p>If you didn’t request this email, you can ignore it.</p></div>`
    },
    'Sign-in code',
    code
  )
}

function link(to: string, url: string, label: string, subject: string) {
  return deliver(
    {
      to,
      subject,
      text: subject + '\n' + url,
      html: `<p><a href="${url.replaceAll('"', '&quot;')}">${subject}</a></p>`
    },
    label,
    url
  )
}
export function sendMagicLinkEmail({
  email,
  url
}: {
  email: string
  url: string
}) {
  return link(email, url, 'Magic link', 'Sign in to Vibesboard')
}
type LinkArgs = { user: { email: string }; url: string }
export function sendVerifyEmail({ user, url }: LinkArgs) {
  return link(user.email, url, 'Verify email', 'Verify your email')
}
export function sendResetPasswordEmail({ user, url }: LinkArgs) {
  return link(
    user.email,
    url,
    'Reset password',
    'Reset your Vibesboard password'
  )
}
export function sendDeletionCode(email: string, code: string) {
  const text =
    'Use this code only if you requested permanent account deletion. It expires in 10 minutes.\n\n' +
    code +
    '\n\nIf you did not request this, ignore this email and review your signed-in devices.'
  return deliver(
    {
      to: email,
      subject: 'Confirm deletion of your Vibesboard account',
      text,
      html: '<p>' + text + '</p>'
    },
    'Account deletion',
    code
  )
}

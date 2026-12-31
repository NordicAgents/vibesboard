export { auth, type Auth } from './config.ts'
export { onUserCreateAfter } from './on-user-create.ts'
export {
  sendMagicLinkEmail,
  sendVerifyEmail,
  sendResetPasswordEmail
} from './email.ts'
export {
  resolveUserIdByGoogleSub,
  revokeUserSessions,
  setUserDisabled,
  isUserDisabled
} from './risc-effects.ts'
export { sendDeletionCode } from './email.ts'
export { authSettings, type AuthMode } from './mode.ts'

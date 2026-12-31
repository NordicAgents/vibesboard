/**
 * Self-hosted installs run as a simple app. Operators of a shared platform turn
 * on `VIBESBOARD_MULTI_TENANT=true` to get the platform administration screens.
 * Tenant isolation (RLS) is the same in both modes.
 */
export function isMultiTenant(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env.VIBESBOARD_MULTI_TENANT === 'true'
}

/**
 * A shared platform restricts personal workspaces (no teammates, branding or
 * feature switches). A self-hoster's personal workspace is simply their
 * workspace, so nothing is held back there.
 */
export function isLimitedWorkspace(
  isPersonal: boolean | undefined,
  env: Record<string, string | undefined> = process.env
): boolean {
  return Boolean(isPersonal) && isMultiTenant(env)
}

/**
 * A personal workspace shows the standard colours unless its owner is allowed
 * to brand it and has done so. Without this it would pick up the plain black
 * and white fallback branding.
 */
export function keepsStandardLook(
  isPersonal: boolean | undefined,
  hasOwnBranding: boolean,
  env: Record<string, string | undefined> = process.env
): boolean {
  return Boolean(isPersonal) && (isMultiTenant(env) || !hasOwnBranding)
}

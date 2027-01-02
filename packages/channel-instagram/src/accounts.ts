import {
  facebookGraph as META_GRAPH_API,
  instagramGraph
} from '@vibesboard/utils/meta-graph'
import { and, eq, desc, or, lt, arrayContains } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import * as schema from '@vibesboard/adapter-postgres/schema'
import { getMigrateDb } from '@vibesboard/adapter-postgres/client'
import { instagramAccounts } from '@vibesboard/adapter-postgres/schema'
import { type InstagramInboxAccountDocument } from '@vibesboard/contracts'
import { sealSecret, unsealSecret } from '@vibesboard/utils/secret-box'
import { rowToInstagramAccount } from './db.ts'
import type {
  ConnectOAuthParams,
  ConnectApiKeyParams,
  ConnectByoaParams,
  InstagramAccountInfo,
  MetaTokenResponse
} from './types.ts'

type Db = PostgresJsDatabase<typeof schema>

// =====================================================
// Token Encryption/Decryption
// =====================================================

// Authenticated (AES-256-GCM) encryption with key rotation and transparent
// decryption of legacy CryptoJS ciphertext — see @vibesboard/utils/secret-box.
function encryptToken(token: string): string {
  return sealSecret(token)
}

export function decryptToken(encryptedToken: string): string {
  return unsealSecret(encryptedToken)
}

// =====================================================
// Meta Graph API — OAuth Token Exchange
// =====================================================

/**
 * Exchange an authorization code for a short-lived user access token.
 */
export async function exchangeCodeForToken(
  code: string
): Promise<MetaTokenResponse> {
  const appId = process.env.NEXT_PUBLIC_META_APP_ID
  const appSecret = process.env.META_APP_SECRET

  if (!appId || !appSecret) {
    throw new Error(
      'META_APP_ID or META_APP_SECRET environment variables not set'
    )
  }

  const url = new URL(`${META_GRAPH_API}/oauth/access_token`)
  url.searchParams.set('client_id', appId)
  url.searchParams.set('client_secret', appSecret)
  url.searchParams.set('code', code)

  const response = await fetch(url.toString())

  if (!response.ok) {
    const error = await response.json()
    throw new Error(
      `Token exchange failed: ${error.error?.message || 'Unknown error'}`
    )
  }

  return response.json()
}

/**
 * Exchange a short-lived user token for a long-lived user token (~60 days).
 */
export async function exchangeForLongLivedToken(
  shortLivedToken: string
): Promise<string> {
  const appId = process.env.NEXT_PUBLIC_META_APP_ID
  const appSecret = process.env.META_APP_SECRET

  const url = new URL(`${META_GRAPH_API}/oauth/access_token`)
  url.searchParams.set('grant_type', 'fb_exchange_token')
  url.searchParams.set('client_id', appId!)
  url.searchParams.set('client_secret', appSecret!)
  url.searchParams.set('fb_exchange_token', shortLivedToken)

  const response = await fetch(url.toString())

  if (!response.ok) {
    const error = await response.json()
    throw new Error(
      `Long-lived token exchange failed: ${error.error?.message || 'Unknown error'}`
    )
  }

  const data = await response.json()
  return data.access_token
}

/**
 * Get a non-expiring page access token for a Facebook Page.
 * Requires a long-lived user access token.
 */
export async function getPageAccessToken(
  pageId: string,
  longLivedUserToken: string
): Promise<string> {
  const response = await fetch(
    `${META_GRAPH_API}/${pageId}?fields=access_token`,
    {
      headers: {
        Authorization: `Bearer ${longLivedUserToken}`
      }
    }
  )

  if (!response.ok) {
    const error = await response.json()
    throw new Error(
      `Failed to get page access token: ${error.error?.message || 'Unknown error'}`
    )
  }

  const data = await response.json()
  return data.access_token
}

/**
 * Get the Instagram Business Account linked to a Facebook Page.
 */
export async function getInstagramAccountForPage(
  pageId: string,
  pageToken: string
): Promise<InstagramAccountInfo> {
  const response = await fetch(
    `${META_GRAPH_API}/${pageId}?fields=instagram_business_account{username,name,profile_picture_url},name`,
    {
      headers: {
        Authorization: `Bearer ${pageToken}`
      }
    }
  )

  if (!response.ok) {
    const error = await response.json()
    throw new Error(
      `Failed to get Instagram account: ${error.error?.message || 'Unknown error'}`
    )
  }

  const data = await response.json()

  if (!data.instagram_business_account) {
    throw new Error(
      'No Instagram Business Account linked to this Facebook Page. ' +
        'Please link an Instagram Business or Creator account in Meta Business Suite.'
    )
  }

  const ig = data.instagram_business_account
  return {
    id: ig.id,
    username: ig.username || '',
    name: ig.name || data.name || '',
    profile_picture_url: ig.profile_picture_url
  }
}

/**
 * Subscribe a Facebook Page to webhooks for Instagram messaging.
 */
export async function subscribeToWebhooks(
  pageId: string,
  pageToken: string
): Promise<void> {
  const response = await fetch(
    `${META_GRAPH_API}/${pageId}/subscribed_apps?subscribed_fields=messages`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${pageToken}`
      }
    }
  )

  if (!response.ok) {
    const error = await response.json()
    throw new Error(
      `Webhook subscription failed: ${error.error?.message || 'Unknown error'}`
    )
  }
  if ((await response.json()).success !== true)
    throw new Error(
      'Meta did not confirm the message subscription. Check messaging permissions and try again.'
    )
}

// =====================================================
// Account Operations (Postgres)
// =====================================================

export interface CreateAccountRowParams {
  tenantId: string
  instagramAccountId: string
  pageId: string
  pageName: string
  instagramUsername: string
  accessTokenEncrypted: string
  connectedBy: string
  connectionMethod: 'oauth' | 'api_key' | 'byoa'
  webhookSubscribed: boolean
  scopes: string[]
  id?: string
  metaUserId?: string
  metaAppId?: string
  metaAppSecretEncrypted?: string
  webhookVerifyTokenEncrypted?: string
  byoaWebhookUrl?: string
}

async function existsActiveInstagramAccount(
  db: Db,
  instagramAccountId: string
): Promise<boolean> {
  const [row] = await db
    .select({ id: instagramAccounts.id })
    .from(instagramAccounts)
    .where(
      and(
        eq(instagramAccounts.instagramAccountId, instagramAccountId),
        eq(instagramAccounts.status, 'active')
      )
    )
    .limit(1)
  return !!row
}

/**
 * Insert an Instagram inbox account row and return the legacy doc shape.
 */
export async function createAccountRow(
  p: CreateAccountRowParams,
  db: Db = getMigrateDb()
): Promise<InstagramInboxAccountDocument> {
  const id = p.id ?? uuidv7()
  const [row] = await db
    .insert(instagramAccounts)
    .values({
      id,
      tenantId: p.tenantId,
      instagramAccountId: p.instagramAccountId,
      pageId: p.pageId,
      pageName: p.pageName,
      instagramUsername: p.instagramUsername,
      accessTokenEncrypted: p.accessTokenEncrypted,
      scopes: p.scopes,
      status: 'active',
      connectedBy: p.connectedBy,
      webhookSubscribed: p.webhookSubscribed,
      metaUserId: p.metaUserId ?? null,
      connectionMethod: p.connectionMethod,
      metaAppId: p.metaAppId ?? null,
      metaAppSecretEncrypted: p.metaAppSecretEncrypted ?? null,
      webhookVerifyTokenEncrypted: p.webhookVerifyTokenEncrypted ?? null,
      byoaWebhookUrl: p.byoaWebhookUrl ?? null
    })
    .returning()
  return rowToInstagramAccount(row)
}

/**
 * List inbox accounts for a tenant.
 */
export async function listInboxAccounts(
  tenantId: string,
  db: Db = getMigrateDb()
): Promise<InstagramInboxAccountDocument[]> {
  const rows = await db
    .select()
    .from(instagramAccounts)
    .where(eq(instagramAccounts.tenantId, tenantId))
    .orderBy(desc(instagramAccounts.createdAt))
  return rows.map(rowToInstagramAccount)
}

/**
 * Get a single inbox account.
 */
export async function getInboxAccount(
  tenantId: string,
  accountId: string,
  db: Db = getMigrateDb()
): Promise<InstagramInboxAccountDocument | null> {
  const [row] = await db
    .select()
    .from(instagramAccounts)
    .where(
      and(
        eq(instagramAccounts.tenantId, tenantId),
        eq(instagramAccounts.id, accountId)
      )
    )
    .limit(1)
  return row ? rowToInstagramAccount(row) : null
}

/**
 * Disconnect an inbox account (soft delete).
 */
export async function disconnectInboxAccount(
  tenantId: string,
  accountId: string,
  db: Db = getMigrateDb()
): Promise<void> {
  await db
    .update(instagramAccounts)
    .set({ status: 'disconnected', updatedAt: new Date() })
    .where(
      and(
        eq(instagramAccounts.tenantId, tenantId),
        eq(instagramAccounts.id, accountId)
      )
    )
}

/**
 * Permanently delete an inbox account. Conversations and messages cascade
 * via FK onDelete: 'cascade'. Should only be used on disconnected accounts.
 */
export async function deleteInboxAccount(
  tenantId: string,
  accountId: string,
  db: Db = getMigrateDb()
): Promise<void> {
  await db
    .delete(instagramAccounts)
    .where(
      and(
        eq(instagramAccounts.tenantId, tenantId),
        eq(instagramAccounts.id, accountId)
      )
    )
}

/**
 * Update per-account agent assignment / auto-reply settings.
 */
export async function updateAccountAssignment(
  tenantId: string,
  accountId: string,
  patch: { assignedAgentId?: string | null; agentAutoReply?: boolean },
  db: Db = getMigrateDb()
): Promise<void> {
  await db
    .update(instagramAccounts)
    .set({ ...patch, updatedAt: new Date() })
    .where(
      and(
        eq(instagramAccounts.tenantId, tenantId),
        eq(instagramAccounts.id, accountId)
      )
    )
}

/**
 * Find an active inbox account by Page ID (for webhook routing, no tenant filter).
 */
export async function findAccountByPageId(
  pageId: string,
  db: Db = getMigrateDb()
): Promise<{
  account: InstagramInboxAccountDocument
  tenantId: string
} | null> {
  const [row, duplicate] = await db
    .select()
    .from(instagramAccounts)
    .where(
      and(
        or(
          eq(instagramAccounts.instagramAccountId, pageId),
          eq(instagramAccounts.pageId, pageId)
        ),
        eq(instagramAccounts.status, 'active')
      )
    )
    .limit(2)
  return row && !duplicate
    ? { account: rowToInstagramAccount(row), tenantId: row.tenantId }
    : null
}

/**
 * Find an active BYOA account by id (for per-account webhook routing).
 */
export async function findByoaAccountById(
  accountId: string,
  db: Db = getMigrateDb()
): Promise<{
  account: InstagramInboxAccountDocument
  tenantId: string
} | null> {
  const [row] = await db
    .select()
    .from(instagramAccounts)
    .where(
      and(
        eq(instagramAccounts.id, accountId),
        eq(instagramAccounts.connectionMethod, 'byoa'),
        eq(instagramAccounts.status, 'active')
      )
    )
    .limit(1)
  return row
    ? { account: rowToInstagramAccount(row), tenantId: row.tenantId }
    : null
}

/**
 * Get account with decrypted token (for sending messages).
 */
export async function getAccountWithToken(
  tenantId: string,
  accountId: string,
  db: Db = getMigrateDb()
): Promise<{ account: InstagramInboxAccountDocument; accessToken: string }> {
  const account = await getInboxAccount(tenantId, accountId, db)
  if (!account) {
    throw new Error('Inbox account not found')
  }
  if (account.status !== 'active') {
    throw new Error('Inbox account is not active')
  }
  const accessToken = decryptToken(account.accessToken)
  return { account, accessToken }
}

// =====================================================
// Connect Flows
// =====================================================

export async function discoverAccounts(code: string) {
  // 1. Exchange code for short-lived user access token
  const { access_token: shortToken } = await exchangeCodeForToken(code)

  // 2. Exchange for long-lived user token
  const longLivedToken = await exchangeForLongLivedToken(shortToken)

  // 3. Get user's pages to find the one linked to Instagram
  const pagesResponse = await fetch(
    `${META_GRAPH_API}/me/accounts?fields=id,name,access_token`,
    {
      headers: {
        Authorization: `Bearer ${longLivedToken}`
      }
    }
  )

  if (!pagesResponse.ok) {
    const error = await pagesResponse.json()
    throw new Error(
      `Failed to get pages: ${error.error?.message || 'Unknown error'}`
    )
  }

  const pagesData = await pagesResponse.json()
  const pages = pagesData.data || []
  let paging = pagesData.paging
  while (paging?.next && paging.cursors?.after) {
    const next = await fetch(
      META_GRAPH_API +
        '/me/accounts?fields=id,name,access_token&after=' +
        encodeURIComponent(paging.cursors.after),
      { headers: { Authorization: 'Bearer ' + longLivedToken } }
    )
    if (!next.ok) throw new Error('Could not load all Pages. Please try again.')
    const batch = await next.json()
    pages.push(...batch.data)
    paging = batch.paging
  }

  if (pages.length === 0) {
    throw new Error(
      'No Facebook Pages found. Please ensure your account has at least one Facebook Page.'
    )
  }

  // 4. Get the Facebook app-scoped user ID (needed for Meta data deletion callback)
  let metaUserId: string | undefined
  try {
    const meResponse = await fetch(`${META_GRAPH_API}/me?fields=id`, {
      headers: { Authorization: `Bearer ${longLivedToken}` }
    })
    if (meResponse.ok) {
      const meData = await meResponse.json()
      metaUserId = meData.id
    }
  } catch {
    // Non-critical — continue without storing Meta user ID
  }

  const choices = []
  for (const page of pages as {
    id: string
    name: string
    access_token: string
  }[]) {
    if (!page.access_token) continue
    try {
      const igAccount = await getInstagramAccountForPage(
        page.id,
        page.access_token
      )
      choices.push({
        label: '@' + igAccount.username + ' · ' + page.name,
        asset: { igAccount, selectedPage: page, metaUserId }
      })
    } catch {
      continue
    }
  }
  if (!choices.length)
    throw new Error(
      'Link a professional Instagram account to a Facebook Page and grant Page access, then try again.'
    )
  return choices
}
export type OAuthAsset = Awaited<
  ReturnType<typeof discoverAccounts>
>[number]['asset']
export async function connectOAuthAccount(
  params: Omit<ConnectOAuthParams, 'code'> & { asset: OAuthAsset },
  db: Db = getMigrateDb()
) {
  const { igAccount, selectedPage, metaUserId } = params.asset
  const pageToken = selectedPage.access_token
  // 5. Subscribe page to webhooks
  await subscribeToWebhooks(selectedPage.id, pageToken)

  // 6. Check for duplicate Instagram account
  if (await existsActiveInstagramAccount(db, igAccount.id)) {
    throw new Error('This Instagram account is already connected.')
  }

  // 7. Encrypt token and store
  return createAccountRow(
    {
      tenantId: params.tenantId,
      instagramAccountId: igAccount.id,
      pageId: selectedPage.id,
      pageName: selectedPage.name,
      instagramUsername: igAccount.username,
      accessTokenEncrypted: encryptToken(pageToken),
      scopes: [
        'instagram_basic',
        'instagram_manage_messages',
        'pages_manage_metadata',
        'pages_show_list',
        'pages_messaging'
      ],
      connectedBy: params.userId,
      connectionMethod: 'oauth',
      metaUserId,
      webhookSubscribed: true
    },
    db
  )
}

/**
 * Connect an Instagram account using a Page access token.
 * Validates the token by fetching the Instagram Business Account info,
 * subscribes to webhooks, then encrypts and stores the account.
 */
export async function connectApiKeyAccount(
  params: ConnectApiKeyParams,
  db: Db = getMigrateDb()
): Promise<InstagramInboxAccountDocument> {
  const { tenantId, accessToken, pageId, userId } = params

  // 1. Validate token by fetching Instagram account info
  const igAccount = await getInstagramAccountForPage(pageId, accessToken)

  // 2. Check for duplicate Instagram account
  if (await existsActiveInstagramAccount(db, igAccount.id)) {
    throw new Error('This Instagram account is already connected.')
  }

  // 3. Get page name
  const pageResponse = await fetch(`${META_GRAPH_API}/${pageId}?fields=name`, {
    headers: {
      Authorization: `Bearer ${accessToken}`
    }
  })
  const pageData = pageResponse.ok ? await pageResponse.json() : { name: '' }

  // 4. Subscribe to webhooks (best-effort — may fail if pages_messaging
  //    permission is not approved via App Review). Webhooks can also be
  //    configured manually in the Meta App Dashboard.
  let webhookSubscribed = false
  try {
    await subscribeToWebhooks(pageId, accessToken)
    webhookSubscribed = true
  } catch (err: any) {
    if (
      err.message?.includes('#210') ||
      err.message?.includes('page access token')
    ) {
      // Token is a user token — try exchanging for a page access token
      try {
        const pageToken = await getPageAccessToken(pageId, accessToken)
        await subscribeToWebhooks(pageId, pageToken)
        webhookSubscribed = true
      } catch (retryErr: any) {
        console.warn(
          'Webhook subscription failed after token exchange:',
          retryErr.message
        )
      }
    } else {
      console.warn('Webhook subscription failed:', err.message)
    }
  }

  // 5. Encrypt token and store
  return createAccountRow(
    {
      tenantId,
      instagramAccountId: igAccount.id,
      pageId,
      pageName: pageData.name || '',
      instagramUsername: igAccount.username,
      accessTokenEncrypted: encryptToken(accessToken),
      scopes: [
        'instagram_basic',
        'instagram_manage_messages',
        'pages_manage_metadata'
      ],
      connectedBy: userId,
      connectionMethod: 'api_key',
      webhookSubscribed
    },
    db
  )
}

/**
 * Connect an Instagram account using customer's own Meta App (BYOA).
 * Customer provides their own App ID, App Secret, access token, and webhook verify token.
 */
export async function connectByoaAccount(
  params: ConnectByoaParams,
  db: Db = getMigrateDb()
): Promise<InstagramInboxAccountDocument> {
  const {
    tenantId,
    metaAppId,
    metaAppSecret,
    accessToken,
    webhookVerifyToken,
    pageId,
    userId
  } = params

  // 1. Validate token by fetching Instagram account info
  const igAccount = await getInstagramAccountForPage(pageId, accessToken)

  // 2. Check for duplicate Instagram account
  if (await existsActiveInstagramAccount(db, igAccount.id)) {
    throw new Error('This Instagram account is already connected.')
  }

  // 3. Get page name
  const pageResponse = await fetch(`${META_GRAPH_API}/${pageId}?fields=name`, {
    headers: {
      Authorization: `Bearer ${accessToken}`
    }
  })
  const pageData = pageResponse.ok ? await pageResponse.json() : { name: '' }

  // 4. Subscribe page to webhooks (required for Meta to send events).
  //    Try with the provided token first; if it fails (e.g. system user token
  //    instead of page token), try exchanging for a page access token.
  let webhookSubscribed = false
  try {
    await subscribeToWebhooks(pageId, accessToken)
    webhookSubscribed = true
  } catch (err: any) {
    if (
      err.message?.includes('#210') ||
      err.message?.includes('page access token')
    ) {
      try {
        const pageToken = await getPageAccessToken(pageId, accessToken)
        await subscribeToWebhooks(pageId, pageToken)
        webhookSubscribed = true
      } catch (retryErr: any) {
        console.warn(
          '[Instagram BYOA] Webhook subscription failed after token exchange:',
          retryErr.message
        )
      }
    } else {
      console.warn('[Instagram BYOA] Webhook subscription failed:', err.message)
    }
  }

  // 5. Pre-generate id so it can be embedded in the per-account webhook URL.
  const id = uuidv7()
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || '').replace(
    /^http:/,
    'https:'
  )
  const byoaWebhookUrl = `${appUrl}/api/webhooks/instagram-inbox/byoa/${id}`

  // 6. Encrypt secrets and store
  return createAccountRow(
    {
      id,
      tenantId,
      instagramAccountId: igAccount.id,
      pageId,
      pageName: pageData.name || '',
      instagramUsername: igAccount.username,
      accessTokenEncrypted: encryptToken(accessToken),
      scopes: [
        'instagram_basic',
        'instagram_manage_messages',
        'pages_manage_metadata'
      ],
      connectedBy: userId,
      connectionMethod: 'byoa',
      webhookSubscribed,
      metaAppId,
      metaAppSecretEncrypted: encryptToken(metaAppSecret),
      webhookVerifyTokenEncrypted: encryptToken(webhookVerifyToken),
      byoaWebhookUrl
    },
    db
  )
}

// Instagram Login uses Instagram user credentials, not Facebook Page tokens.
export async function connectDirectInstagram(
  params: ConnectOAuthParams & { redirectUri: string },
  db: Db = getMigrateDb()
) {
  const client_id = process.env.NEXT_PUBLIC_INSTAGRAM_APP_ID
  const client_secret = process.env.INSTAGRAM_APP_SECRET
  if (!client_id || !client_secret)
    throw new Error('Instagram Login unavailable')
  const short = await fetch('https://api.instagram.com/oauth/access_token', {
    method: 'POST',
    body: new URLSearchParams({
      client_id,
      client_secret,
      grant_type: 'authorization_code',
      redirect_uri: params.redirectUri,
      code: params.code
    })
  })
  const { access_token, user_id } = await short.json()
  if (!short.ok || !access_token) throw new Error('Authorization failed')
  const long = await fetch(
    'https://graph.instagram.com/access_token?' +
      new URLSearchParams({
        grant_type: 'ig_exchange_token',
        client_secret,
        access_token
      }),
    { cache: 'no-store' }
  )
  const { access_token: token } = await long.json()
  if (!long.ok || !token) throw new Error('Token exchange failed')
  const headers = { Authorization: 'Bearer ' + token }
  const profile = await fetch(
    instagramGraph + '/me?fields=id,user_id,username',
    { headers, cache: 'no-store' }
  )
  const info = await profile.json()
  const id = String(info.user_id || info.id)
  if (!profile.ok || !/^\d+$/.test(id) || !info.username)
    throw new Error('Professional Instagram account required')
  if (await existsActiveInstagramAccount(db, id))
    throw new Error('Already connected')
  const sub = await fetch(
    instagramGraph + '/' + id + '/subscribed_apps?subscribed_fields=messages',
    { method: 'POST', headers }
  )
  if (!sub.ok || !(await sub.json()).success)
    throw new Error('Subscription failed')
  return createAccountRow(
    {
      tenantId: params.tenantId,
      connectedBy: params.userId,
      instagramAccountId: id,
      pageId: id,
      pageName: info.username,
      instagramUsername: info.username,
      accessTokenEncrypted: encryptToken(token),
      connectionMethod: 'oauth',
      metaUserId: String(info.id || user_id || id),
      webhookSubscribed: true,
      scopes: ['instagram_business_basic', 'instagram_business_manage_messages']
    },
    db
  )
}

// Called weekly. A failed refresh leaves the existing credential intact.
export async function refreshInstagramLogins(db: Db = getMigrateDb()) {
  const rows = await db
    .select({
      id: instagramAccounts.id,
      credential: instagramAccounts.accessTokenEncrypted
    })
    .from(instagramAccounts)
    .where(
      and(
        eq(instagramAccounts.status, 'active'),
        arrayContains(instagramAccounts.scopes, [
          'instagram_business_manage_messages'
        ]),
        lt(instagramAccounts.connectedAt, new Date(Date.now() - 86400000))
      )
    )
  let failed = 0
  for (let start = 0; start < rows.length; start += 5) {
    await Promise.all(
      rows.slice(start, start + 5).map(async row => {
        try {
          const query = new URLSearchParams({
            grant_type: 'ig_refresh_token',
            access_token: decryptToken(row.credential)
          })
          const res = await fetch(
            'https://graph.instagram.com/refresh_access_token?' + query,
            { cache: 'no-store', signal: AbortSignal.timeout(10000) }
          )
          const data = await res.json()
          if (!res.ok || !data.access_token) throw new Error('Refresh failed')
          await db
            .update(instagramAccounts)
            .set({
              accessTokenEncrypted: encryptToken(data.access_token),
              updatedAt: new Date()
            })
            .where(
              and(
                eq(instagramAccounts.id, row.id),
                eq(instagramAccounts.status, 'active'),
                eq(instagramAccounts.accessTokenEncrypted, row.credential)
              )
            )
        } catch {
          failed++
        }
      })
    )
  }
  return { checked: rows.length, failed }
}

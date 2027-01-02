import { facebookGraph as META_GRAPH_API } from '@vibesboard/utils/meta-graph'
import { and, eq, desc } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import * as schema from '@vibesboard/adapter-postgres/schema'
import { getMigrateDb } from '@vibesboard/adapter-postgres/client'
import { whatsappAccounts } from '@vibesboard/adapter-postgres/schema'
import { type WhatsAppInboxAccountDocument } from '@vibesboard/contracts'
import { sealSecret, unsealSecret } from '@vibesboard/utils/secret-box'
import { rowToWhatsappAccount } from './db.ts'
import type {
  ConnectOAuthParams,
  ConnectApiKeyParams,
  ConnectByoaParams,
  PhoneNumberInfo,
  MetaTokenResponse,
  MetaDebugTokenData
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
 * This is step 1 of the OAuth flow after the user completes FB.login().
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
 * Debug the user token to extract WABA ID from granular scopes.
 */
export async function getWABAsFromToken(userToken: string): Promise<string[]> {
  const appId = process.env.NEXT_PUBLIC_META_APP_ID
  const appSecret = process.env.META_APP_SECRET

  const response = await fetch(
    `${META_GRAPH_API}/debug_token?input_token=${userToken}`,
    {
      headers: {
        Authorization: `Bearer ${appId}|${appSecret}`
      }
    }
  )

  if (!response.ok) {
    const error = await response.json()
    throw new Error(
      `Token debug failed: ${error.error?.message || 'Unknown error'}`
    )
  }

  const { data } = (await response.json()) as { data: MetaDebugTokenData }

  if (!data.is_valid || data.app_id !== appId)
    throw new Error('Please authorize WhatsApp again.')
  // Extract WABA ID from granular scopes
  const messagingScope = data.granular_scopes?.find(
    s => s.scope === 'whatsapp_business_messaging'
  )
  const ids = messagingScope?.target_ids

  if (!ids?.length) {
    throw new Error(
      'No WhatsApp Business Account found in authorized scopes. ' +
        'Ensure the user selected a WABA during the signup flow.'
    )
  }

  return ids
}

/**
 * Subscribe our app to the WABA's webhooks so we receive messages.
 */
export async function subscribeToWebhooks(
  wabaId: string,
  accessToken: string
): Promise<void> {
  const response = await fetch(`${META_GRAPH_API}/${wabaId}/subscribed_apps`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`
    }
  })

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

/**
 * Get phone numbers associated with a WABA.
 */
export async function getPhoneNumbers(
  wabaId: string,
  accessToken: string,
  after?: string
): Promise<PhoneNumberInfo[]> {
  const response = await fetch(
    `${META_GRAPH_API}/${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name,status,is_on_biz_app` +
      (after ? '&after=' + encodeURIComponent(after) : ''),
    {
      headers: {
        Authorization: `Bearer ${accessToken}`
      }
    }
  )

  if (!response.ok) {
    const error = await response.json()
    throw new Error(
      `Failed to get phone numbers: ${error.error?.message || 'Unknown error'}`
    )
  }

  const data = await response.json()
  const cursor = data.paging?.cursors?.after
  if (data.paging?.next && cursor && cursor !== after)
    return [
      ...data.data,
      ...(await getPhoneNumbers(wabaId, accessToken, cursor))
    ]
  return data.data || []
}

// =====================================================
// Account Operations (Postgres)
// =====================================================

export interface CreateAccountRowParams {
  tenantId: string
  wabaId: string
  phoneNumberId: string
  displayPhoneNumber: string
  businessName: string
  accessTokenEncrypted: string
  connectedBy: string
  connectionMethod: 'oauth' | 'api_key' | 'byoa'
  webhookSubscribed: boolean
  scopes: string[]
  id?: string
  metaAppId?: string
  metaAppSecretEncrypted?: string
  webhookVerifyTokenEncrypted?: string
  byoaWebhookUrl?: string
}

async function existsActivePhone(db: Db, phoneId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: whatsappAccounts.id })
    .from(whatsappAccounts)
    .where(
      and(
        eq(whatsappAccounts.phoneNumberId, phoneId),
        eq(whatsappAccounts.status, 'active')
      )
    )
    .limit(1)
  return !!row
}

/**
 * Insert a WhatsApp inbox account row and return the legacy doc shape.
 */
export async function createAccountRow(
  p: CreateAccountRowParams,
  db: Db = getMigrateDb()
): Promise<WhatsAppInboxAccountDocument> {
  const id = p.id ?? uuidv7()
  const [row] = await db
    .insert(whatsappAccounts)
    .values({
      id,
      tenantId: p.tenantId,
      wabaId: p.wabaId,
      phoneNumberId: p.phoneNumberId,
      displayPhoneNumber: p.displayPhoneNumber,
      businessName: p.businessName,
      accessTokenEncrypted: p.accessTokenEncrypted,
      scopes: p.scopes,
      status: 'active',
      connectedBy: p.connectedBy,
      webhookSubscribed: p.webhookSubscribed,
      connectionMethod: p.connectionMethod,
      metaAppId: p.metaAppId ?? null,
      metaAppSecretEncrypted: p.metaAppSecretEncrypted ?? null,
      webhookVerifyTokenEncrypted: p.webhookVerifyTokenEncrypted ?? null,
      byoaWebhookUrl: p.byoaWebhookUrl ?? null
    })
    .returning()
  return rowToWhatsappAccount(row)
}

/**
 * List inbox accounts for a tenant.
 */
export async function listInboxAccounts(
  tenantId: string,
  db: Db = getMigrateDb()
): Promise<WhatsAppInboxAccountDocument[]> {
  const rows = await db
    .select()
    .from(whatsappAccounts)
    .where(eq(whatsappAccounts.tenantId, tenantId))
    .orderBy(desc(whatsappAccounts.createdAt))
  return rows.map(rowToWhatsappAccount)
}

/**
 * Get a single inbox account.
 */
export async function getInboxAccount(
  tenantId: string,
  accountId: string,
  db: Db = getMigrateDb()
): Promise<WhatsAppInboxAccountDocument | null> {
  const [row] = await db
    .select()
    .from(whatsappAccounts)
    .where(
      and(
        eq(whatsappAccounts.tenantId, tenantId),
        eq(whatsappAccounts.id, accountId)
      )
    )
    .limit(1)
  return row ? rowToWhatsappAccount(row) : null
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
    .update(whatsappAccounts)
    .set({ status: 'disconnected', updatedAt: new Date() })
    .where(
      and(
        eq(whatsappAccounts.tenantId, tenantId),
        eq(whatsappAccounts.id, accountId)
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
    .update(whatsappAccounts)
    .set({ ...patch, updatedAt: new Date() })
    .where(
      and(
        eq(whatsappAccounts.tenantId, tenantId),
        eq(whatsappAccounts.id, accountId)
      )
    )
}

/**
 * Find an active inbox account by WABA ID (for webhook routing, no tenant filter).
 */
export async function findAccountByWabaId(
  wabaId: string,
  db: Db = getMigrateDb(),
  phoneId?: string
): Promise<{ account: WhatsAppInboxAccountDocument; tenantId: string } | null> {
  const [row, duplicate] = await db
    .select()
    .from(whatsappAccounts)
    .where(
      and(
        eq(whatsappAccounts.wabaId, wabaId),
        phoneId ? eq(whatsappAccounts.phoneNumberId, phoneId) : undefined,
        eq(whatsappAccounts.status, 'active')
      )
    )
    .limit(2)
  return row && !duplicate
    ? { account: rowToWhatsappAccount(row), tenantId: row.tenantId }
    : null
}

/**
 * Find an active BYOA account by id (for per-account webhook routing).
 */
export async function findByoaAccountById(
  accountId: string,
  db: Db = getMigrateDb()
): Promise<{ account: WhatsAppInboxAccountDocument; tenantId: string } | null> {
  const [row] = await db
    .select()
    .from(whatsappAccounts)
    .where(
      and(
        eq(whatsappAccounts.id, accountId),
        eq(whatsappAccounts.connectionMethod, 'byoa'),
        eq(whatsappAccounts.status, 'active')
      )
    )
    .limit(1)
  return row
    ? { account: rowToWhatsappAccount(row), tenantId: row.tenantId }
    : null
}

/**
 * Get account with decrypted token (for sending messages).
 */
export async function getAccountWithToken(
  tenantId: string,
  accountId: string,
  db: Db = getMigrateDb()
): Promise<{ account: WhatsAppInboxAccountDocument; accessToken: string }> {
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

export function selectPhone(phones: PhoneNumberInfo[], id?: string) {
  const phone = id
    ? phones.find(item => item.id === id)
    : phones.length === 1
      ? phones[0]
      : undefined
  if (!phone)
    throw new Error(
      'Provide the Phone Number ID for the number you want to connect.'
    )
  return phone
}
export async function discoverAccounts(code: string) {
  const { access_token: userToken } = await exchangeCodeForToken(code)
  const ids = await getWABAsFromToken(userToken)
  const choices = []
  for (const wabaId of ids) {
    for (const phone of await getPhoneNumbers(wabaId, userToken)) {
      choices.push({
        label: phone.display_phone_number + ' · ' + phone.verified_name,
        asset: { wabaId, phone, userToken }
      })
    }
  }
  if (!choices.length)
    throw new Error('Add a phone number in Meta Business Suite and try again.')
  return choices
}
export type OAuthAsset = Awaited<
  ReturnType<typeof discoverAccounts>
>[number]['asset']
export async function connectOAuthAccount(
  params: Omit<ConnectOAuthParams, 'code'> & {
    asset: OAuthAsset
    pin?: string
  },
  db: Db = getMigrateDb()
) {
  const { wabaId, phone, userToken } = params.asset
  if (await existsActivePhone(db, phone.id)) {
    throw new Error('This WhatsApp number is already connected.')
  }

  await subscribeToWebhooks(wabaId, userToken)
  if (phone.status === 'PENDING' && !phone.is_on_biz_app) {
    if (!params.pin || !/^\d{6}$/.test(params.pin))
      throw new Error('Choose a six-digit PIN for this WhatsApp number.')
    const response = await fetch(
      META_GRAPH_API + '/' + phone.id + '/register',
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + userToken,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ messaging_product: 'whatsapp', pin: params.pin })
      }
    )
    if (!response.ok || !(await response.json()).success)
      throw new Error(
        'Registration failed. Check phone verification and your WhatsApp PIN, then try again.'
      )
  }
  return createAccountRow(
    {
      tenantId: params.tenantId,
      wabaId,
      phoneNumberId: phone.id,
      displayPhoneNumber: phone.display_phone_number,
      businessName: phone.verified_name,
      accessTokenEncrypted: encryptToken(userToken),
      scopes: ['whatsapp_business_messaging', 'whatsapp_business_management'],
      connectedBy: params.userId,
      connectionMethod: 'oauth',
      webhookSubscribed: true
    },
    db
  )
}

/**
 * Connect a WhatsApp Business Account using a System User access token.
 */
export async function connectApiKeyAccount(
  params: ConnectApiKeyParams,
  db: Db = getMigrateDb()
): Promise<WhatsAppInboxAccountDocument> {
  const { tenantId, accessToken, wabaId, userId } = params

  const phones = await getPhoneNumbers(wabaId, accessToken)
  if (phones.length === 0) {
    throw new Error(
      'No phone numbers found on the WhatsApp Business Account. ' +
        'Please verify your WABA ID and access token.'
    )
  }
  const phone = selectPhone(phones, params.phoneNumberId)

  if (await existsActivePhone(db, phone.id)) {
    throw new Error('This WhatsApp number is already connected.')
  }

  await subscribeToWebhooks(wabaId, accessToken)

  return createAccountRow(
    {
      tenantId,
      wabaId,
      phoneNumberId: phone.id,
      displayPhoneNumber: phone.display_phone_number,
      businessName: phone.verified_name,
      accessTokenEncrypted: encryptToken(accessToken),
      scopes: ['whatsapp_business_messaging', 'whatsapp_business_management'],
      connectedBy: userId,
      connectionMethod: 'api_key',
      webhookSubscribed: true
    },
    db
  )
}

/**
 * Connect a WhatsApp Business Account using customer's own Meta App (BYOA).
 */
export async function connectByoaAccount(
  params: ConnectByoaParams,
  db: Db = getMigrateDb()
): Promise<WhatsAppInboxAccountDocument> {
  const {
    tenantId,
    metaAppId,
    metaAppSecret,
    accessToken,
    webhookVerifyToken,
    wabaId,
    userId
  } = params

  const phones = await getPhoneNumbers(wabaId, accessToken)
  if (phones.length === 0) {
    throw new Error(
      'No phone numbers found on the WhatsApp Business Account. ' +
        'Please verify your WABA ID and access token.'
    )
  }
  const phone = selectPhone(phones, params.phoneNumberId)

  if (await existsActivePhone(db, phone.id)) {
    throw new Error('This WhatsApp number is already connected.')
  }

  let webhookSubscribed = false
  try {
    await subscribeToWebhooks(wabaId, accessToken)
    webhookSubscribed = true
  } catch (err: any) {
    console.warn('[WhatsApp BYOA] Webhook subscription failed:', err.message)
  }

  // Pre-generate id so it can be embedded in the per-account webhook URL.
  const id = uuidv7()
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || '').replace(
    /^http:/,
    'https:'
  )
  const byoaWebhookUrl = `${appUrl}/api/webhooks/whatsapp-inbox/byoa/${id}`

  return createAccountRow(
    {
      id,
      tenantId,
      wabaId,
      phoneNumberId: phone.id,
      displayPhoneNumber: phone.display_phone_number,
      businessName: phone.verified_name,
      accessTokenEncrypted: encryptToken(accessToken),
      scopes: ['whatsapp_business_messaging', 'whatsapp_business_management'],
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

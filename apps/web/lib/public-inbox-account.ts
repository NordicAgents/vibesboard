// Account rows also carry encrypted credentials for server-side webhook
// verification. Never include those fields in an inbox client response.
export function publicInboxAccount<
  T extends {
    accessToken: string
    metaAppSecret?: string
    webhookVerifyToken?: string
  }
>({ accessToken, metaAppSecret, webhookVerifyToken, ...account }: T) {
  return account
}

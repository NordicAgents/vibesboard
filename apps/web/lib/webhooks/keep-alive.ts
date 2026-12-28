import { after } from 'next/server'

/**
 * Let the agent finish its reply after Meta has had its quick 200. Without
 * this the host may freeze the server mid-reply and the customer hears nothing.
 */
export function keepAlive(work: Promise<unknown>): void {
  after(() => work)
}

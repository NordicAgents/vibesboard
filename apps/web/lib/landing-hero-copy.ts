import { LANDING_LINKS } from './landing-links'

export interface LandingCta {
  label: string
  href: string
  external?: boolean
}

/** Chips above the headline: what it costs to trust, and where it runs. */
export const LANDING_HERO_BADGES = ['Open source', 'Hosted or self-hosted']

export const LANDING_HERO_HEADING_LEAD = 'AI agents that answer'
export const LANDING_HERO_HEADING_HIGHLIGHT = 'and collect, anywhere.'

export const LANDING_HERO_SUBHEADING =
  'Create an agent for your business in minutes, then share it as a link or QR code, or put it on your website, WhatsApp or Instagram.'

export const LANDING_HERO_PRIMARY_CTA: LandingCta = {
  label: 'Start self-hosting',
  href: '#quickstart'
}

export const LANDING_HERO_SECONDARY_CTA: LandingCta = {
  label: 'Read the docs',
  href: LANDING_LINKS.docs
}

/**
 * The open-source terminal. Three lines lifted from the README quickstart — enough to
 * prove the project runs locally without turning the page into a manual.
 */
export const LANDING_HERO_COMMAND = [
  'git clone https://github.com/NordicAgents/vibesboard.git',
  'cd vibesboard',
  'bun install',
  'bun run db:setup'
].join('\n')

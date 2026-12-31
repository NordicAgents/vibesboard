import { LANDING_OPERATOR } from '@/lib/landing-operator'

import { LandingCapabilities } from './landing-capabilities'
import { LandingChannels } from './landing-channels'
import { LandingCommunity } from './landing-community'
import { LandingDeploy } from './landing-deploy'
import { LandingFooter } from './landing-footer'
import { LandingHeader } from './landing-header'
import { LandingHero } from './landing-hero'
import { LandingHowItWorks } from './landing-how-it-works'
import { LandingModels } from './landing-models'
import { LandingOpenSource } from './landing-open-source'
import { LandingQuickstart } from './landing-quickstart'
import { LandingSecurity } from './landing-security'
import { LandingUseCases } from './landing-use-cases'
import { LandingWhy } from './landing-why'

/**
 * The marketing page, rendered both at `/` (for logged-out visitors) and at
 * `/landing`. Defined once so the two routes cannot drift apart.
 *
 * The tree is pinned to the dark palette with a `dark` class rather than
 * following the visitor's app theme: the brand media is dark-ground artwork,
 * and a light marketing page under it looks like two different products.
 */
export function LandingPage() {
  // Only an operator running a hosted service can offer "Try it free"; a plain
  // self-hosted install keeps leading with the quickstart.
  const tryUrl = LANDING_OPERATOR.hostedName
    ? LANDING_OPERATOR.hostedUrl || '/sign-up'
    : ''

  return (
    <div className="dark h-full overflow-y-auto bg-background text-foreground selection:bg-primary selection:text-primary-foreground">
      <LandingHeader />
      <LandingHero tryUrl={tryUrl} />
      <LandingHowItWorks />
      <LandingUseCases />
      <LandingOpenSource />
      <div className="hidden md:contents">
        <LandingChannels />
        <LandingCapabilities />
        <LandingQuickstart />
        <LandingWhy />
        <LandingModels />
        <LandingDeploy />
        <LandingSecurity />
        <LandingCommunity />
      </div>
      <LandingFooter />
    </div>
  )
}

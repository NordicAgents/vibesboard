import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { LANDING_HERO_COMMAND } from '@/lib/landing-hero-copy'
import { LANDING_LINKS } from '@/lib/landing-links'

import { LandingSection } from './landing-section'
import { TerminalBlock } from './terminal-block'

export function LandingOpenSource() {
  return (
    <LandingSection
      id="open-source"
      label="Open source"
      heading="Read the code, run it yourself, make it yours."
      description="The core of Vibesboard is MIT licensed. Self-hosting gives you a simple app with your own database, storage and model provider."
      contentClassName="grid grid-cols-1 items-center gap-8 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]"
    >
      <TerminalBlock
        command={LANDING_HERO_COMMAND}
        className="hidden min-w-0 md:block"
      />
      <div className="flex flex-wrap gap-3">
        <Button size="lg" asChild>
          <Link
            href={LANDING_LINKS.repo}
            target="_blank"
            rel="noopener noreferrer"
          >
            View on GitHub
            <ArrowUpRight className="size-4" aria-hidden />
          </Link>
        </Button>
        <Button size="lg" variant="outline" asChild>
          <Link href={LANDING_LINKS.docs}>Read the docs</Link>
        </Button>
      </div>
    </LandingSection>
  )
}

import { CalendarDays, Code2, MessageCircle, Store } from 'lucide-react'

import { FadeIn } from './fade-in'
import { LandingSection } from './landing-section'

// Examples of what the product can be set up to do, not customer claims.
const USE_CASES = [
  {
    icon: Store,
    title: 'Cafés and shops',
    body: 'Answer questions about opening hours, menus and products from a QR code on the counter.'
  },
  {
    icon: CalendarDays,
    title: 'Salons and clinics',
    body: 'Collect appointment requests with the name, service and preferred time.'
  },
  {
    icon: MessageCircle,
    title: 'Any business with customers',
    body: 'Gather leads and feedback in a chat instead of a form nobody finishes.'
  },
  {
    icon: Code2,
    title: 'Developers and agencies',
    body: 'Run it on your own servers, bring your own model and connect your tools.'
  }
]

export function LandingUseCases() {
  return (
    <LandingSection
      id="use-cases"
      label="What people build"
      heading="One agent for the questions you hear every day."
      contentClassName="grid gap-px overflow-hidden rounded-3xl border border-white/10 bg-white/10 sm:grid-cols-2 lg:grid-cols-4"
    >
      {USE_CASES.map(({ icon: Icon, title, body }, index) => (
        <FadeIn
          key={title}
          delay={0.05 * index}
          className="bg-background p-6 lg:p-8"
        >
          <Icon className="size-5 text-primary" aria-hidden />
          <h3 className="mt-4 font-switzer text-lg font-medium text-foreground">
            {title}
          </h3>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {body}
          </p>
        </FadeIn>
      ))}
    </LandingSection>
  )
}

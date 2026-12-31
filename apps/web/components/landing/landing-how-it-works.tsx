import { FadeIn } from './fade-in'
import { LandingSection } from './landing-section'

const STEPS = [
  {
    title: 'Teach it',
    body: 'Start from a template, paste your website or upload a file. Choose whether it answers questions or collects details.'
  },
  {
    title: 'Try it',
    body: 'Chat with your agent yourself and change its instructions until the answers sound like you.'
  },
  {
    title: 'Share it',
    body: 'Send a link, print a QR code, or add it to your website, WhatsApp or Instagram.'
  }
]

export function LandingHowItWorks() {
  return (
    <LandingSection
      id="how-it-works"
      label="How it works"
      heading="From an idea to a working agent in three steps."
      contentClassName="grid gap-4 md:grid-cols-3"
    >
      {STEPS.map((step, index) => (
        <FadeIn
          key={step.title}
          delay={0.05 * index}
          className="rounded-3xl border border-white/10 p-6 lg:p-8"
        >
          <span className="font-mono text-sm text-primary">{index + 1}</span>
          <h3 className="mt-3 font-switzer text-lg font-medium text-foreground">
            {step.title}
          </h3>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {step.body}
          </p>
        </FadeIn>
      ))}
    </LandingSection>
  )
}

import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { ChatMessage } from './chat-message'

const render = (content: string) =>
  renderToStaticMarkup(
    <ChatMessage
      message={{ id: 'm1', role: 'assistant', content }}
      showMessageActions={false}
    />
  )

// The remark plugins must match react-markdown's unified major version. A
// mismatch type-checks and renders plain text, then throws on math.
describe('ChatMessage markdown', () => {
  it('renders a $$ math block', () => {
    const html = render('Before\n\n$$\nE = mc^2\n$$\n\nAfter')

    expect(html).toContain('Before')
    expect(html).toContain('E = mc^2')
    expect(html).toContain('After')
    expect(html).not.toContain('$$')
  })

  it('renders a $$ block that is still streaming', () => {
    expect(render('Before\n\n$$\nE = mc')).toContain('E = mc')
  })

  it('renders inline $$ math', () => {
    const html = render('The sum $$a + b$$ is known')

    expect(html).toContain('a + b')
    expect(html).not.toContain('$')
  })

  it('keeps the dollar signs in prices', () => {
    expect(render('Plans cost $5 and $10 per month')).toContain(
      'Plans cost $5 and $10 per month'
    )
  })

  it('renders GFM tables', () => {
    expect(render('| a | b |\n| - | - |\n| 1 | 2 |')).toContain('<table>')
  })
})

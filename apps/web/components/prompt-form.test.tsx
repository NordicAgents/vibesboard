// @vitest-environment jsdom
import { act, useState, useSyncExternalStore } from 'react'
import { hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'

import { PromptForm } from './prompt-form'

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)

let root: Root | undefined

afterEach(async () => {
  await act(async () => root?.unmount())
  document.body.innerHTML = ''
})

function Chat() {
  const [input, setInput] = useState('')
  // The widget redraws as soon as it loads, to show its close button.
  useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  )
  return (
    <PromptForm
      input={input}
      setInput={setInput}
      onSubmit={async () => {}}
      isLoading={false}
    />
  )
}

it('keeps what was typed before the page finished loading', async () => {
  const container = document.createElement('div')
  container.innerHTML = renderToString(<Chat />)
  document.body.append(container)
  const box = container.querySelector('textarea')!
  box.value = 'hello'

  await act(async () => {
    root = hydrateRoot(container, <Chat />)
  })

  expect(box.value).toBe('hello')
  expect(
    container.querySelector<HTMLButtonElement>('[aria-label="Send message"]')!
      .disabled
  ).toBe(false)
})

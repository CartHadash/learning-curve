// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ModelPicker } from '../../src/renderer/src/ai/ModelPicker'

afterEach(cleanup)

const MODELS = ['gpt-5-mini', 'gpt-6.2-sol', 'gpt-5']

/** A picker labelled "Quick", as a card's row labels it. */
function setup(p: { value?: string; models?: string[]; placeholder?: string } = {}): {
  onCommit: ReturnType<typeof vi.fn>
  trigger: () => HTMLElement
} {
  const onCommit = vi.fn()
  render(
    <div>
      <span id="tier">Quick</span>
      <ModelPicker
        labelledBy="tier"
        value={p.value ?? ''}
        placeholder={p.placeholder ?? 'Default: gpt-5-mini'}
        models={p.models ?? MODELS}
        onCommit={onCommit}
      />
    </div>
  )
  return { onCommit, trigger: () => screen.getByRole('button', { name: /^Quick/ }) }
}

const open = async (trigger: HTMLElement): Promise<HTMLElement> => {
  await act(async () => {
    fireEvent.click(trigger)
  })
  return screen.findByRole('listbox', { name: 'Quick' })
}

const option = (list: HTMLElement, name: string): HTMLElement =>
  within(list).getByRole('option', { name })

describe('ModelPicker', () => {
  it('shows the placeholder, muted, when the tier is blank', () => {
    const { trigger } = setup()
    expect(trigger().textContent).toContain('Default: gpt-5-mini')
    expect(within(trigger()).getByText('Default: gpt-5-mini').className).toContain('ai-model-muted')
    expect(screen.getByRole('button', { name: 'Quick Default: gpt-5-mini' })).toBeTruthy()
  })

  it('shows the stored model, not muted', () => {
    const { trigger } = setup({ value: 'my-model' })
    expect(within(trigger()).getByText('my-model').className).not.toContain('ai-model-muted')
  })

  it('lists the models, with no "Use the default" while the tier is blank, and picks one', async () => {
    const { trigger, onCommit } = setup()
    const list = await open(trigger())
    expect(trigger().getAttribute('aria-expanded')).toBe('true')
    const names = within(list)
      .getAllByRole('option')
      .map((o) => o.textContent)
    expect(names).toEqual([...MODELS, 'Type a model id'])
    expect(within(list).queryByRole('option', { name: 'Use the default' })).toBeNull()
    await act(async () => {
      fireEvent.click(option(list, 'gpt-6.2-sol'))
    })
    expect(onCommit).toHaveBeenCalledWith('gpt-6.2-sol')
    expect(trigger().getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(trigger())
  })

  it('with a stored model, "Use the default" comes first and clears it', async () => {
    const { trigger, onCommit } = setup({ value: 'x' })
    const list = await open(trigger())
    expect(within(list).getAllByRole('option')[0].textContent).toBe('Use the default')
    await act(async () => {
      fireEvent.click(option(list, 'Use the default'))
    })
    expect(onCommit).toHaveBeenCalledWith('')
  })

  it('picking the model already stored saves nothing', async () => {
    const { trigger, onCommit } = setup({ value: 'gpt-5' })
    const list = await open(trigger())
    await act(async () => {
      fireEvent.click(option(list, 'gpt-5'))
    })
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('"Type a model id" swaps in a focused field; Enter saves what was typed', async () => {
    const { trigger, onCommit } = setup({ value: 'old' })
    const list = await open(trigger())
    await act(async () => {
      fireEvent.click(option(list, 'Type a model id'))
    })
    const input = screen.getByRole('textbox', { name: 'Quick' }) as HTMLInputElement
    expect(document.activeElement).toBe(input)
    expect(input.value).toBe('old')
    expect(screen.queryByRole('button', { name: /^Quick/ })).toBeNull()
    fireEvent.change(input, { target: { value: '  my-model ' } })
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' })
    })
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit).toHaveBeenCalledWith('my-model')
    expect(screen.queryByRole('textbox', { name: 'Quick' })).toBeNull()
    expect(document.activeElement).toBe(trigger())
  })

  it('the typed field saves on leaving it, only when it changed', async () => {
    const { trigger, onCommit } = setup({ value: 'old' })
    await act(async () => {
      fireEvent.click(option(await open(trigger()), 'Type a model id'))
    })
    const input = screen.getByRole('textbox', { name: 'Quick' })
    await act(async () => {
      fireEvent.blur(input)
    })
    expect(onCommit).not.toHaveBeenCalled()
    await act(async () => {
      fireEvent.click(option(await open(trigger()), 'Type a model id'))
    })
    const again = screen.getByRole('textbox', { name: 'Quick' })
    fireEvent.change(again, { target: { value: 'new-one' } })
    await act(async () => {
      fireEvent.blur(again)
    })
    expect(onCommit).toHaveBeenCalledWith('new-one')
    expect(onCommit).toHaveBeenCalledTimes(1)
  })

  it('Esc in the typed field saves nothing and brings the button back', async () => {
    const { trigger, onCommit } = setup()
    await act(async () => {
      fireEvent.click(option(await open(trigger()), 'Type a model id'))
    })
    const input = screen.getByRole('textbox', { name: 'Quick' })
    fireEvent.change(input, { target: { value: 'never-saved' } })
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Escape' })
    })
    expect(onCommit).not.toHaveBeenCalled()
    expect(screen.queryByRole('textbox', { name: 'Quick' })).toBeNull()
    expect(document.activeElement).toBe(trigger())
  })

  it('a typed id whose save fails comes back in its field: focused after Enter, not after leaving', async () => {
    const { trigger, onCommit } = setup({ value: 'old' })
    onCommit.mockResolvedValue(false)
    await act(async () => {
      fireEvent.click(option(await open(trigger()), 'Type a model id'))
    })
    const input = screen.getByRole('textbox', { name: 'Quick' })
    fireEvent.change(input, { target: { value: 'kept' } })
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' })
    })
    const back = screen.getByRole('textbox', { name: 'Quick' }) as HTMLInputElement
    expect(back.value).toBe('kept')
    expect(document.activeElement).toBe(back)
    fireEvent.change(back, { target: { value: 'kept-too' } })
    await act(async () => {
      fireEvent.blur(back)
    })
    const again = screen.getByRole('textbox', { name: 'Quick' }) as HTMLInputElement
    expect(again.value).toBe('kept-too')
    expect(document.activeElement).not.toBe(again)
    expect(onCommit.mock.calls).toEqual([['kept'], ['kept-too']])
  })

  it('a search box from 8 rows, and none below', async () => {
    const nine = Array.from({ length: 9 }, (_, i) => `model-${i}`)
    const { trigger } = setup({ models: nine })
    await open(trigger())
    const box = await screen.findByRole('combobox', { name: 'Search models' })
    expect(box.getAttribute('placeholder')).toBe('Search models')
    await waitFor(() => expect(document.activeElement).toBe(box))
    fireEvent.change(box, { target: { value: 'model-3' } })
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'model-3',
      'Type a model id'
    ])
    // "Type a model id" is always there, whatever the search.
    fireEvent.change(box, { target: { value: 'nothing-like-this' } })
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Type a model id'])
    cleanup()
    const few = setup({ models: ['a', 'b'] })
    await open(few.trigger())
    expect(screen.queryByRole('combobox', { name: 'Search models' })).toBeNull()
  })

  it('with no models, it still offers "Type a model id"', async () => {
    const { trigger } = setup({ models: [] })
    const list = await open(trigger())
    expect(
      within(list)
        .getAllByRole('option')
        .map((o) => o.textContent)
    ).toEqual(['Type a model id'])
  })

  it('Esc closes the list and gives focus back to the button', async () => {
    const { trigger, onCommit } = setup()
    await open(trigger())
    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    })
    await waitFor(() => expect(screen.queryByRole('listbox', { name: 'Quick' })).toBeNull())
    expect(document.activeElement).toBe(trigger())
    expect(onCommit).not.toHaveBeenCalled()
  })
})

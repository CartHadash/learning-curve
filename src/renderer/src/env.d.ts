/// <reference types="vite/client" />

import type { DetailedHTMLProps, HTMLAttributes } from 'react'

// MathLive's editor element, <math-field> (see lesson/MathInput.tsx).
declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'math-field': DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & {
        class?: string
        'math-virtual-keyboard-policy'?: 'auto' | 'manual' | 'sandboxed'
        'read-only'?: string
      }
    }
  }
}

/** Vite inlines `import x from './file.md?raw'` as the file's text. */
declare module '*.md?raw' {
  const content: string
  export default content
}
/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** '1' while building the Trial app (npm run build:trial). */
  readonly MAIN_VITE_TRIAL?: string
}

// The visual kit's files (src/visual-kit), copied as text into every visual.
declare module '*.js?raw' {
  const content: string
  export default content
}
declare module '*.woff2?inline' {
  const dataUrl: string
  export default dataUrl
}
declare module '*.css?raw' {
  const content: string
  export default content
}

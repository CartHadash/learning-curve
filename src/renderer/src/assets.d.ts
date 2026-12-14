// A file the build must keep as a real file, never folded into a `data:` address: the page's
// own safety rule (`script-src 'self'`) refuses scripts that come from one.
declare module '*?url&no-inline' {
  const address: string
  export default address
}

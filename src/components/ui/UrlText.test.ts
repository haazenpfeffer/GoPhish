import { describe, expect, it } from 'vitest'
import { urlPieces } from './UrlText.tsx'

describe('urlPieces', () => {
  it('breaks before dots and after slashes', () => {
    expect(urlPieces('https://login.example.com/sign/in')).toEqual(['https://', 'login', '.example.com/', 'sign/', 'in'])
  })

  it('never breaks inside the site’s own name and ending', () => {
    expect(urlPieces('https://example.sharepoint.com/sites/HR')).toEqual(['https://', 'example', '.sharepoint.com/', 'sites/', 'HR'])
    expect(urlPieces('login.microsoftonline.com-secure-session.help/')).toEqual(['login', '.microsoftonline', '.com-secure-session.help/'])
  })

  it('handles an address without a scheme or a path', () => {
    expect(urlPieces('bluegrassfreight.co')).toEqual(['bluegrassfreight.co'])
    expect(urlPieces('a.b.c')).toEqual(['a', '.b.c'])
  })

  it('keeps every letter', () => {
    for (const url of ['https://example.com/a.b/c.html?x=1.2', 'hxxps://x-y[.]com/z']) expect(urlPieces(url).join('')).toBe(url)
  })
})

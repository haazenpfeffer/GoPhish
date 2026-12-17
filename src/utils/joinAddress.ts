/**
 * The address phones open to join a room, worked out from where the host page
 * is open. Phones must open the very same site as the host screen, because
 * that is where the room lives.
 *
 * The site's plain address (gonephishin.netlify.app) is the host screen;
 * anything under /play is the phone screen, and /remote the host remote (see App.tsx).
 */
export interface JoinAddress {
  /** What the QR code opens: the room code included, so the join form comes up filled in. Null until there is a room. */
  url: string | null
  /** What to type on a phone: the site's address and "/play", without the code (that's typed next). */
  typed: string
  /** True when the host page is open at an address only this computer can reach ("localhost"). */
  isLoopback: boolean
}

/** The parts of the page's address this needs (window.location has them all). */
export interface Site {
  origin: string
  host: string
  hostname: string
}

export function joinAddress(site: Site, code: string | null): JoinAddress {
  return {
    url: code ? `${site.origin}/play/${code}` : null,
    typed: `${site.host}/play`,
    // "localhost", any 127.x.x.x address, or the same for IPv6: names that always mean this computer.
    isLoopback: /^(localhost|127(\.\d{1,3}){3}|\[::1\])$/.test(site.hostname),
  }
}

/** Which screen an address opens: /play (and /play/ABCD) is a phone; everything else is the host. */
export function isPlayPath(pathname: string): boolean {
  return /^\/play(\/|$)/i.test(pathname)
}

/** The room code in a phone's address (/play/ABCD), if there is one. */
export function codeInPath(pathname: string): string | null {
  const match = /^\/play\/([A-Za-z]{4})\/?$/.exec(pathname)
  return match ? match[1]!.toUpperCase() : null
}

/**
 * What the Host remote window's QR code opens: the remote page for this room,
 * with the one-time pairing key after the "#". Browsers never send that part
 * to a web server, so the key never shows up in a server's logs.
 */
export function remoteAddress(site: Pick<Site, 'origin'>, code: string, key: string): string {
  return `${site.origin}/remote/${code}#${key}`
}

/** Whether an address opens the host remote (/remote/ABCD). */
export function isRemotePath(pathname: string): boolean {
  return /^\/remote(\/|$)/i.test(pathname)
}

/** The room code in the host remote's address (/remote/ABCD), if there is one. */
export function codeInRemotePath(pathname: string): string | null {
  const match = /^\/remote\/([A-Za-z]{4})\/?$/.exec(pathname)
  return match ? match[1]!.toUpperCase() : null
}

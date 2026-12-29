import { cancelledShellNavigationTarget } from '../../../mobile-web-shell/routing/cancelled-navigation-target'

// Only an activated top-frame link reaches native confirmation. A subframe navigation is blocked by CSP.
// Inert links lose all affordances, including tab stops, without changing the original source.
/** `Node.TEXT_NODE`, named here so this module reads one global fewer. */
const TEXT_NODE = 3

// Include image-map area and SVG namespaced href targets, not just plain HTML anchors.
const XLINK_NAMESPACE = 'http://www.w3.org/1999/xlink'

// Preserve authored doctype identifiers, observable beside Source; srcdoc inherits embedder mode regardless (Chromium 147/WebKit 26.4).
// Choose quote character because single-quoted identifiers may contain double quotes.
function serializeDoctype(doctype: DocumentType | null): string {
  if (doctype === null) {
    return ''
  }
  const quoted = (value: string) => (value.includes('"') ? `'${value}'` : `"${value}"`)
  if (doctype.publicId !== '' && doctype.systemId !== '') {
    return `<!DOCTYPE ${doctype.name} PUBLIC ${quoted(doctype.publicId)} ${quoted(doctype.systemId)}>`
  }
  if (doctype.publicId !== '') {
    return `<!DOCTYPE ${doctype.name} PUBLIC ${quoted(doctype.publicId)}>`
  }
  if (doctype.systemId !== '') {
    return `<!DOCTYPE ${doctype.name} SYSTEM ${quoted(doctype.systemId)}>`
  }
  return `<!DOCTYPE ${doctype.name}>`
}

// Restore leading newline before pre/listing/textarea reparse: Chromium 147/WebKit 26.4 serializers omit required compensation and lose blank line.
// Real render rig is oracle; happy-dom parser never drops first newline and cannot prove browser round-trip fidelity.
function restoreLeadingNewlines(root: Document | DocumentFragment): void {
  for (const block of root.querySelectorAll('pre, listing, textarea')) {
    const first = block.firstChild
    if (first?.nodeType === TEXT_NODE && first.nodeValue?.startsWith('\n') === true) {
      first.nodeValue = `\n${first.nodeValue}`
    }
  }
}

// Recurse template.content, which querySelectorAll skips: DOMParser leaves declarative shadowroot templates intact, but frame parser renders their links.
// Templates can nest; missed links would remain dead navigation affordances under sandbox.
function applyLinkPolicy(root: Document | DocumentFragment, linksOpen: boolean): void {
  for (const link of root.querySelectorAll('a, area')) {
    const href = link.getAttribute('href') ?? link.getAttributeNS(XLINK_NAMESPACE, 'href')
    const url = linksOpen ? cancelledShellNavigationTarget(href) : null
    link.removeAttribute('href')
    link.removeAttributeNS(XLINK_NAMESPACE, 'href')
    link.removeAttribute('target')
    link.removeAttribute('ping')
    link.removeAttribute('download')
    if (url) {
      link.setAttribute('href', url)
      link.setAttribute('target', '_top')
    }
  }
  restoreLeadingNewlines(root)
  for (const template of root.querySelectorAll('template')) {
    applyLinkPolicy(template.content, linksOpen)
  }
}

export function htmlPreviewWithLinkPolicy(html: string, linksOpen: boolean): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  applyLinkPolicy(doc, linksOpen)
  return `${serializeDoctype(doc.doctype)}${doc.documentElement.outerHTML}`
}

const DROPPED =
  'script,style,iframe,frame,frameset,object,embed,applet,link,meta,base,form,svg,math,template,noscript';
const URL_ATTRIBUTES = new Set(['href', 'src', 'action', 'poster', 'background', 'cite']);
const SAFE_URL = /^(?:https?:|mailto:|blob:|asset:|data:image\/|[^:]*$|[^:]*[/?#])/i;

/**
 * Takes everything that can run code out of a text other people wrote: a chat message of a player is
 * shown on the GM's machine. The browser's own parser is used, so broken markup cannot hide anything.
 */
export function sanitizeHtml(html: string): string {
  if (!html.includes('<') || typeof DOMParser === 'undefined') return html;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll(DROPPED).forEach((el) => el.remove());
  for (const el of doc.body.querySelectorAll('*')) {
    for (const { name, value } of [...el.attributes]) {
      const attribute = name.toLowerCase();
      // Browsers skip whitespace and control characters inside a scheme
      const url = [...value].filter((char) => char > ' ').join('');
      const unsafe =
        attribute.startsWith('on') ||
        attribute === 'srcdoc' ||
        attribute === 'srcset' ||
        attribute === 'formaction' ||
        attribute.includes(':') ||
        (URL_ATTRIBUTES.has(attribute) && !SAFE_URL.test(url));
      if (unsafe) el.removeAttribute(name);
    }
  }
  return doc.body.innerHTML;
}

/** A link in note text: [label](https://…). Only web addresses count; anything else stays plain text. */
const LINK = /\[([^[\]\n]+)\]\((https?:\/\/[^\s()<>"\\]+)\)/;

export interface TextLink {
  /** The whole Markdown link, as written. */
  source: string;
  label: string;
  url: string;
}

/** The link starting at `index`, if there is one. */
export function linkAt(text: string, index: number): TextLink | null {
  const m = new RegExp(LINK, 'y');
  m.lastIndex = index;
  const found = m.exec(text);
  return found && { source: found[0], label: found[1], url: found[2] };
}

/** Text as people read it, with each link replaced by its label. */
export function withoutLinks(text: string): string {
  return text.replace(new RegExp(LINK, 'g'), '$1');
}

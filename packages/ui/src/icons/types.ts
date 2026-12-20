/** One SVG child element: tag and attributes (the Lucide icon-node format). */
export type IconElement = readonly [
  tag: string,
  attrs: Readonly<Record<string, string | number | undefined>>,
];
export type IconNode = readonly IconElement[];

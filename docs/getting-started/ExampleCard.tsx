/** Where pmndrs/examples publishes each example, with its `thumbnail.webp`. */
const EXAMPLES_BASEURL = 'https://pmndrs.github.io/examples'

type ExampleCardProps = {
  /** Folder name of the example in pmndrs/examples, e.g. `cards`. */
  name: string
  /** Labels shown as badges under the thumbnail. */
  tags?: string[]
}

/**
 * A pmndrs/examples demo: its thumbnail linking to the live example, and its tags as badges.
 *
 * The built-in `<Codesandbox>` card only links to codesandbox.io, so this one repeats its markup
 * for pmndrs.github.io links. The class names are the ones `<Codesandbox>`, shadcn's `Card` and
 * the `secondary` `Badge` render in @pmndrs/docs: Tailwind builds the docs stylesheet from that
 * package and from the MDX pages, not from this file, so only classes already used there are
 * styled. Keep them in step with those components.
 */
export function ExampleCard({ name, tags = [] }: ExampleCardProps) {
  const href = `${EXAMPLES_BASEURL}/${name}`

  return (
    <div className="my-6">
      <div
        data-slot="card"
        // Without tags the card is only the thumbnail: no padding left under it.
        className={`group/card flex flex-col gap-(--card-spacing) overflow-hidden rounded-4xl bg-card py-(--card-spacing) text-sm text-card-foreground shadow-md ring-1 ring-foreground/5 [--card-spacing:--spacing(6)] dark:ring-foreground/10 pt-0${tags.length > 0 ? '' : ' pb-0'}`}>
        <a href={href} target="_blank" rel="noreferrer" aria-label={`${name} demo`} className="block">
          <img
            src={`${href}/thumbnail.webp`}
            alt={`${name} demo`}
            decoding="async"
            loading="lazy"
            className="bg-surface-container inline-block rounded-2xl aspect-video w-full object-cover"
          />
        </a>
        {tags.length > 0 && (
          <div data-slot="card-content" className="px-(--card-spacing)">
            <div className="flex flex-wrap gap-1">
              {tags.map((tag) => (
                <span
                  key={tag}
                  data-slot="badge"
                  className="group/badge inline-flex h-5 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-3xl border border-transparent px-2 py-0.5 text-xs font-medium whitespace-nowrap bg-secondary text-secondary-foreground">
                  {tag}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * The same example in the Markdown export (`/getting-started/examples.md`, llms-full.txt): a link
 * and its tags, without the card markup.
 */
export function ExampleCardMarkdown({ name, tags = [] }: ExampleCardProps) {
  return (
    <p>
      <a href={`${EXAMPLES_BASEURL}/${name}`}>{name}</a>
      {tags.length > 0 && ` (${tags.join(', ')})`}
    </p>
  )
}

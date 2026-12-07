/** Where pmndrs/examples publishes each example, with its `thumbnail.webp`. */
const EXAMPLES_BASEURL = 'https://pmndrs.github.io/examples'

type ExampleCardProps = {
  /** Folder name of the example in pmndrs/examples, e.g. `cards`. */
  name?: string
  /** Link of an example hosted elsewhere, e.g. a CodeSandbox. Takes precedence over `name`. */
  href?: string
  /** Thumbnail of an example hosted elsewhere. Takes precedence over `name`. */
  img?: string
  /** Labels shown as badges under the thumbnail. */
  tags?: string[]
}

function resolve({ name, href, img }: ExampleCardProps) {
  const url = href ?? `${EXAMPLES_BASEURL}/${name}`
  return { url, thumbnail: img ?? `${url}/thumbnail.webp`, label: name ?? url }
}

/**
 * A demo: its thumbnail linking to the live example, and its tags as badges.
 *
 * The built-in `<Codesandbox>` card only links to codesandbox.io, so this one repeats its markup
 * for pmndrs.github.io links. The class names are the ones `<Codesandbox>`, shadcn's `Card` and
 * the `secondary` `Badge` render in @pmndrs/docs: Tailwind builds the docs stylesheet from that
 * package and from the MDX pages, not from this file, so only classes already used there are
 * styled. Keep them in step with those components.
 *
 * The card is the small `Card` size and fills its grid cell, so cards in a row line up whatever
 * their number of tags. Without tags it is only the thumbnail.
 */
export function ExampleCard(props: ExampleCardProps) {
  const { tags = [] } = props
  const { url, thumbnail, label } = resolve(props)

  return (
    <div
      data-slot="card"
      data-size="sm"
      className={`group/card flex h-full flex-col gap-(--card-spacing) overflow-hidden rounded-4xl bg-card py-(--card-spacing) text-sm text-card-foreground shadow-md ring-1 ring-foreground/5 data-[size=sm]:[--card-spacing:--spacing(4)] dark:ring-foreground/10 pt-0${tags.length > 0 ? '' : ' pb-0'}`}>
      <a href={url} target="_blank" rel="noreferrer" aria-label={`${label} demo`} className="block">
        <img
          src={thumbnail}
          alt={`${label} demo`}
          decoding="async"
          loading="lazy"
          className="bg-surface-container block aspect-video w-full object-cover"
        />
      </a>
      {tags.length > 0 && (
        <div data-slot="card-content" className="flex flex-wrap gap-1 px-(--card-spacing)">
          {tags.map((tag) => (
            <span
              key={tag}
              data-slot="badge"
              className="inline-flex h-5 w-fit shrink-0 items-center justify-center overflow-hidden rounded-3xl border border-transparent px-2 py-0.5 text-xs font-medium whitespace-nowrap bg-secondary text-secondary-foreground">
              {tag}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * The same example in the Markdown export (`/getting-started/examples.md`, llms-full.txt): a link
 * and its tags, without the card markup.
 */
export function ExampleCardMarkdown(props: ExampleCardProps) {
  const { tags = [] } = props
  const { url, label } = resolve(props)

  return (
    <p>
      <a href={url}>{label}</a>
      {tags.length > 0 && ` (${tags.join(', ')})`}
    </p>
  )
}

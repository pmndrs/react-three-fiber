/** Where pmndrs/examples publishes each example, with its `thumbnail.webp`. */
const EXAMPLES_BASEURL = 'https://pmndrs.github.io/examples'

/** As many tags as the pmndrs/examples cards show. */
const MAX_TAGS = 4

type ExampleCardProps = {
  /** Folder name of the example in pmndrs/examples, e.g. `cards`. */
  name?: string
  /** Link of an example hosted elsewhere, e.g. a CodeSandbox. Takes precedence over `name`. */
  href?: string
  /** Thumbnail of an example hosted elsewhere. Takes precedence over `name`. */
  img?: string
  /** Labels shown as pills over the thumbnail. */
  tags?: string[]
}

function resolve({ name, href, img }: ExampleCardProps) {
  const url = href ?? `${EXAMPLES_BASEURL}/${name}`
  return { url, thumbnail: img ?? `${url}/thumbnail.webp`, label: name ?? url }
}

/**
 * A demo card as the pmndrs/examples website draws one (`apps/website/components/Nav.tsx`): the
 * thumbnail is the whole card, and up to four tags sit over its bottom edge in a strip that
 * scrolls sideways and fades out where it is cut.
 *
 * Two differences with that card. Its tags are filter buttons, so it covers the card with a
 * stretched link beside them; these are plain labels, so the card itself is the link. And the
 * pills are `bg-foreground text-background`: the website's `primary` is near black, the docs'
 * `primary` is the theme color.
 *
 * The class names are all ones @pmndrs/docs already uses: Tailwind builds the docs stylesheet
 * from that package and from the MDX pages, not from this file, so any other class would not be
 * styled.
 */
export function ExampleCard(props: ExampleCardProps) {
  const { tags = [] } = props
  const { url, thumbnail, label } = resolve(props)

  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      aria-label={`${label} demo`}
      className="relative block overflow-hidden rounded-md border border-transparent bg-card no-underline">
      <img
        src={thumbnail}
        alt={`${label} demo`}
        decoding="async"
        loading="lazy"
        className="block aspect-video w-full object-cover"
      />
      {tags.length > 0 && (
        <div className="absolute inset-x-0 bottom-0 z-10">
          {/* Padding sits inside the scroller, so the strip itself runs edge to edge. */}
          <div className="no-scrollbar scroll-fade-x overflow-x-auto">
            <div className="flex gap-1 p-1.5">
              {tags.slice(0, MAX_TAGS).map((tag) => (
                <span
                  key={tag}
                  data-slot="badge"
                  className="inline-flex h-5 w-fit shrink-0 items-center justify-center overflow-hidden rounded-3xl border border-transparent px-2 py-0.5 text-xs font-medium whitespace-nowrap bg-foreground text-background">
                  {tag}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </a>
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

import { ExampleCard, ExampleCardMarkdown } from './docs/getting-started/ExampleCard'

// MDX components for @pmndrs/docs, which finds this file at the repository root:
// https://docs.pmnd.rs/authoring/custom-components
export default {
  components: { ExampleCard },
  markdownComponents: { ExampleCard: ExampleCardMarkdown },
}

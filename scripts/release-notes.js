#!/usr/bin/env node
/**
 * Print the GitHub release body for a version: its section of the prerelease changelog
 * (`CHANGELOG-ALPHA.md` today; any root `CHANGELOG*.md` is searched, the one named after the
 * version's channel first, then `packages/fiber/CHANGELOG.md`).
 *
 * The npm publish has already happened when this runs, so a missing section does not fail the
 * release: the body falls back to a pointer at the changelog and a warning is printed on stderr
 * (as a GitHub annotation in CI) so the notes can be filled in by editing the release.
 *
 * Usage:  node scripts/release-notes.js <version>
 */
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { releaseNotes } from './release-lib.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const version = process.argv[2]?.replace(/^v/, '')
if (!version) {
  console.error('Usage: node scripts/release-notes.js <version>')
  process.exit(1)
}

const notes = releaseNotes(root, version)
if (notes) {
  console.error(`Release notes for ${version} from ${notes.file}`)
  console.log(notes.body)
} else {
  const msg = `No changelog section for ${version}; the release body points at the changelog instead. Edit the release to add notes.`
  console.error(process.env.GITHUB_ACTIONS === 'true' ? `::warning::${msg}` : msg)
  const repo = process.env.GITHUB_REPOSITORY || 'pmndrs/react-three-fiber'
  console.log(`See the changelogs at https://github.com/${repo}/tree/v${version} for the changes in ${version}.`)
}

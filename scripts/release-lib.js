/**
 * The decisions behind `scripts/release.js` and `scripts/release-notes.js`, kept free of side effects
 * (beyond reading files) so `scripts/release.test.js` can exercise every guard without a registry.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

// fiber first: the others declare a peer on it, so a partial run leaves the tree resolvable.
export const PACKAGES = ['fiber', 'tsl', 'test-renderer', 'eslint-plugin']

// Each long-lived release branch publishes exactly the dist-tag of the same name.
export const RELEASE_BRANCHES = ['alpha', 'beta', 'rc']

/** A refusal: the CLI prints the message and exits 1, the tests assert on it. */
export class ReleaseError extends Error {}

const fail = (msg) => {
  throw new ReleaseError(msg)
}

/** `10.0.0-alpha.3` -> `alpha`; `10.0.0` -> `latest`. */
export function channelOf(version) {
  const [, prerelease] = version.split('-', 2)
  if (!prerelease) return 'latest'

  const id = prerelease.split('.')[0]
  if (!/^[a-z][a-z0-9]*$/.test(id)) fail(`Cannot read a dist-tag from version "${version}".`)
  return id
}

export function readManifests(root, dirs = PACKAGES) {
  return dirs.map((dir) => {
    const path = join(root, 'packages', dir, 'package.json')
    const pkg = JSON.parse(readFileSync(path, 'utf8'))
    return {
      dir,
      path: join(root, 'packages', dir),
      pkg,
      name: pkg.name,
      version: pkg.version,
      channel: channelOf(pkg.version),
    }
  })
}

/** The single dist-tag every package agrees on, or a refusal. */
export function resolveTag(manifests, { allowLatest = false } = {}) {
  const channels = [...new Set(manifests.map((m) => m.channel))]
  if (channels.length > 1) {
    fail(
      `Packages disagree on the release channel, so publishing would tag them inconsistently:\n\n` +
        manifests.map((m) => `    ${m.name.padEnd(30)} ${m.version.padEnd(20)} -> ${m.channel}`).join('\n') +
        `\n\n  Align the versions, then re-run.`,
    )
  }

  const [tag] = channels
  if (tag === 'latest' && !allowLatest) {
    fail(
      `Refusing to publish to "latest".\n\n` +
        `  These versions carry no prerelease suffix, so this would move the "latest" dist-tag —\n` +
        `  the version every plain \`npm install\` resolves to.\n\n` +
        manifests.map((m) => `    ${m.name.padEnd(30)} ${m.version}`).join('\n') +
        `\n\n  If that is genuinely the intent, re-run with --allow-latest.`,
    )
  }
  return tag
}

/**
 * The branch is the trigger, the versions are the source of truth. When they disagree (merging into
 * `beta` while the manifests still say `-alpha.7`) the publish would land under the other channel's
 * tag, so refuse instead of following either one silently.
 */
export function checkBranch(branch, tag) {
  if (!RELEASE_BRANCHES.includes(branch)) {
    fail(
      `Branch "${branch}" is not a release branch (${RELEASE_BRANCHES.join(', ')}).\n\n` +
        `  CI publishes prereleases only from those branches; canaries come from the canary job.`,
    )
  }
  if (branch !== tag) {
    fail(
      `Branch "${branch}" would publish under the "${tag}" dist-tag.\n\n` +
        `  Each release branch publishes its own tag only. Align the versions with the branch\n` +
        `  (e.g. 10.0.0-${branch}.N), or push to the "${tag}" branch instead.`,
    )
  }
}

//* Stub guard ==============================

// `unbuild --stub` (`pnpm dev`, `pnpm stub`, and `postinstall`) replaces every dist file with a jiti
// loader pointing at absolute paths on the machine that ran it. Published, that is a package that
// cannot load anywhere else, and nothing about its file list looks wrong. These markers are exact:
// a real build never contains a jiti loader or an absolute module specifier.
const STUB_MARKERS = [
  [/\bcreateJiti\b|jiti\/lib\/jiti/, 'jiti stub loader'],
  [/(?:\bfrom|\bimport|\brequire\()\s*\(?\s*["'](?:\/|[A-Za-z]:[\\/])/, 'imports an absolute path'],
]
const CODE_FILE = /\.(?:[cm]?js|d\.[cm]?ts)$/

function walk(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry)
    return statSync(path).isDirectory() ? walk(path) : [path]
  })
}

/** Every path a consumer can resolve: main, module, types and each export condition. */
function entryPaths(pkg) {
  const out = new Set()
  const collect = (value) => {
    if (typeof value === 'string') {
      if (value.startsWith('./') && !value.includes('*') && value !== './package.json') out.add(value)
    } else if (value && typeof value === 'object') Object.values(value).forEach(collect)
  }
  for (const field of ['main', 'module', 'types', 'typings'])
    collect(pkg[field] && `./${pkg[field].replace(/^\.\//, '')}`)
  collect(pkg.exports)
  return [...out]
}

/**
 * What in a package's publishable files is not a real build: missing entry files, an empty or
 * missing dist, and any file carrying a stub marker. Returns `[{ file, reason }]`, empty when clean.
 */
export function findStubFiles(pkgDir) {
  const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'))
  const problems = []

  for (const entry of entryPaths(pkg)) {
    if (!existsSync(join(pkgDir, entry))) problems.push({ file: entry.slice(2), reason: 'entry file missing' })
  }

  const roots = (pkg.files ?? ['dist'])
    .map((f) => join(pkgDir, f))
    .filter((p) => existsSync(p) && statSync(p).isDirectory())
  const files = roots.flatMap(walk)
  if (!files.length) problems.push({ file: (pkg.files ?? ['dist'])[0], reason: 'no build output' })

  for (const file of files) {
    if (!CODE_FILE.test(file)) continue
    const code = readFileSync(file, 'utf8')
    for (const [marker, reason] of STUB_MARKERS) {
      if (marker.test(code)) {
        problems.push({ file: relative(pkgDir, file), reason })
        break
      }
    }
  }
  return problems
}

/** Refuse if any package's dist is not a build. Checked for every package before publishing any. */
export function assertBuilt(manifests) {
  const report = manifests.flatMap((m) =>
    findStubFiles(m.path).map((p) => `    ${m.name.padEnd(30)} ${p.file.padEnd(28)} ${p.reason}`),
  )
  if (report.length) {
    fail(
      `Refusing to publish: dist is not a build.\n\n` +
        report.slice(0, 20).join('\n') +
        (report.length > 20 ? `\n    ... and ${report.length - 20} more` : '') +
        `\n\n  Run \`pnpm build\`. \`pnpm dev\`, \`pnpm stub\` and \`pnpm install\` overwrite dist with jiti stubs,\n` +
        `  and \`pnpm run ci\` ends in \`pnpm dev\`.`,
    )
  }
}

//* Registry ==============================

/**
 * Split the packages into those still to publish and those npm already has at this version, so a
 * re-run after a partial publish picks up where the last one stopped.
 */
export function planPublish(manifests, isPublished) {
  const already = []
  const pending = []
  for (const m of manifests) (isPublished(m.name, m.version) ? already : pending).push(m)
  return { already, pending }
}

/** If npm has every package at this version there is nothing to release: the versions were not bumped. */
export function assertPending(plan) {
  if (plan.pending.length) return
  fail(
    `Every package is already on npm at this version, so there is nothing to publish:\n\n` +
      plan.already.map((m) => `    ${m.name.padEnd(30)} ${m.version}`).join('\n') +
      `\n\n  Bump the versions for a new release. If a previous run published everything but failed\n` +
      `  afterwards (tag, GitHub release), re-run only its failed jobs.`,
  )
}

//* Release notes ==============================

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * The body of the changelog section for `version`, without its heading, or null. Tolerant of the
 * heading forms changelogs drift between: `## 10.0.0-beta.1`, `## v10.0.0-beta.1`,
 * `## [10.0.0-beta.1](link) - date`, at any heading level. The section ends at the next heading of
 * the same or a higher level, and a trailing `---` separator is dropped.
 */
export function findChangelogSection(text, version) {
  const lines = text.split(/\r?\n/)
  const heading = new RegExp(`^(#{1,6})\\s+\\[?v?${escapeRegExp(version)}(?![\\w.-])`)
  const start = lines.findIndex((line) => heading.test(line))
  if (start === -1) return null

  const level = heading.exec(lines[start])[1].length
  const next = new RegExp(`^#{1,${level}}\\s`)
  let end = lines.findIndex((line, i) => i > start && next.test(line))
  if (end === -1) end = lines.length

  const body = lines
    .slice(start + 1, end)
    .join('\n')
    .replace(/\n\s*---\s*$/, '')
    .trim()
  return body || null
}

/**
 * Changelogs to search, most specific first. The prerelease changelog is named after its channel
 * (`CHANGELOG-ALPHA.md` today, possibly `CHANGELOG-BETA.md` once beta starts), so any root
 * `CHANGELOG*.md` is a candidate, with the one matching the channel ahead of the rest.
 */
export function changelogCandidates(root, channel) {
  const rootLogs = readdirSync(root)
    .filter((f) => /^CHANGELOG.*\.md$/i.test(f))
    .sort((a, b) => {
      const rank = (f) =>
        f.toUpperCase() === `CHANGELOG-${channel.toUpperCase()}.MD` ? 0 : f.toUpperCase() === 'CHANGELOG.MD' ? 2 : 1
      return rank(a) - rank(b) || a.localeCompare(b)
    })
  return [...rootLogs, join('packages', 'fiber', 'CHANGELOG.md')].filter((f) => existsSync(join(root, f)))
}

/** `{ file, body }` for the first changelog with a section for `version`, or null. */
export function releaseNotes(root, version) {
  for (const file of changelogCandidates(root, channelOf(version))) {
    const body = findChangelogSection(readFileSync(join(root, file), 'utf8'), version)
    if (body) return { file, body }
  }
  return null
}

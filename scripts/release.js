#!/usr/bin/env node
/**
 * Publish the workspace packages under the dist-tag their own versions imply.
 *
 * The tag is derived, never passed in. `pnpm publish` defaults to `latest` when `--tag` is omitted,
 * so the previous one-line release script would have moved `latest` from the 9.x line onto a v10
 * prerelease -- every `npm install @react-three/fiber` in the world, from a command whose danger was
 * invisible at the call site. Hardcoding `--tag alpha` fixes today and breaks at beta, so instead
 * the channel comes from the version string and stays correct through beta, rc and stable.
 *
 *   10.0.0-alpha.3  -> alpha
 *   10.0.0-beta.1   -> beta
 *   10.0.0-rc.2     -> rc
 *   10.0.0          -> latest
 *
 * Prereleases are published by CI (the `release` job in `.github/workflows/canary.yml`) on a push to
 * the `alpha`, `beta` or `rc` branch; see docs/development/BUILD.md → Releasing. Run by hand, this is the
 * escape hatch.
 *
 * Guards, in order of how much damage they prevent. All of them run before anything is published,
 * and in a dry run too:
 *
 *   - every package must agree on the channel. A stray `latest` alongside prereleases is how
 *     `latest` moves by accident, and the versions are edited by hand.
 *   - publishing to `latest` requires --allow-latest. Reaching stable should be a deliberate act,
 *     not something a script does because the version happened to lose its suffix.
 *   - with --branch (CI passes the branch it runs on), the branch must be a release branch whose
 *     name is the derived tag: pushing `10.0.0-alpha.7` to `beta` is refused, not published.
 *   - every package's dist must be a real build, not the jiti stubs `pnpm dev`/`pnpm install` leave.
 *   - packages npm already has at this version are skipped, so a re-run after a partial publish
 *     finishes the job; if npm has every one of them, nothing was bumped and the run is refused.
 *
 * Usage:  node scripts/release.js [--dry-run] [--allow-latest] [--branch <name>]
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import {
  ReleaseError,
  assertBuilt,
  assertPending,
  checkBranch,
  planPublish,
  readManifests,
  releaseNotes,
  resolveTag,
} from './release-lib.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

const { values } = parseArgs({
  options: {
    'dry-run': { type: 'boolean', default: false },
    'allow-latest': { type: 'boolean', default: false },
    branch: { type: 'string' },
  },
})
const dryRun = values['dry-run']
const allowLatest = values['allow-latest']
const branch = values.branch
const inCI = process.env.GITHUB_ACTIONS === 'true'

const die = (msg) => {
  console.error(`\n✖ ${msg}\n`)
  process.exit(1)
}

/** Whether npm has `name@version`. Throws when the registry cannot say: guessing is not safe. */
function isPublished(name, version) {
  try {
    const out = execFileSync('npm', ['view', `${name}@${version}`, 'version', '--json'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return out.includes(`"${version}"`)
  } catch (error) {
    if (/\bE404\b/.test(`${error.stdout}${error.stderr}`)) return false
    throw new ReleaseError(`Could not ask npm whether ${name}@${version} exists:\n\n${error.stderr || error.message}`)
  }
}

let manifests, tag, plan
try {
  if (inCI && !dryRun && !branch) {
    throw new ReleaseError('In CI, pass --branch so the branch can be checked against the derived dist-tag.')
  }

  manifests = readManifests(root)
  tag = resolveTag(manifests, { allowLatest })
  if (branch) checkBranch(branch, tag)
  assertBuilt(manifests)

  try {
    plan = planPublish(manifests, isPublished)
  } catch (error) {
    // A dry run is often made offline: report what it could not check rather than stop.
    if (!dryRun) throw error
    console.warn(`\n⚠ ${error.message}\n`)
    plan = { already: [], pending: manifests }
  }
  if (dryRun && !plan.pending.length)
    console.warn('\n⚠ Every package is already on npm at this version: a real run would refuse.')
  else assertPending(plan)
} catch (error) {
  if (error instanceof ReleaseError) die(error.message)
  throw error
}

console.log(`\nPublishing under dist-tag: ${tag}${branch ? ` (branch ${branch})` : ''}${dryRun ? '  (dry run)' : ''}\n`)
for (const m of manifests) {
  const note = plan.already.includes(m) ? '  already on npm, skipped' : ''
  console.log(`    ${m.name.padEnd(30)} ${m.version}${note}`)
}
console.log()

// The GitHub release body is this version's changelog section. A missing one does not block the
// publish (the release can be edited afterwards), but say so now, while the versions can still move.
const fiber = manifests.find((m) => m.dir === 'fiber')
const notes = releaseNotes(root, fiber.version)
if (notes) console.log(`Release notes: the ${fiber.version} section of ${notes.file}\n`)
else {
  const msg = `No changelog section for ${fiber.version}: the GitHub release will only link to the changelogs.`
  console.warn(inCI ? `::warning::${msg}\n` : `⚠ ${msg}\n`)
}

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `tag=${tag}\nversion=${fiber.version}\n`)
}

if (dryRun) {
  console.log('Dry run — nothing published.\n')
  process.exit(0)
}

// In CI, npm authenticates with the workflow's OIDC identity (trusted publishing) and attests
// provenance. Locally there is no OIDC token and --provenance would fail, so it is CI-only.
const publishArgs = ['--tag', tag, '--access', 'public', '--no-git-checks', ...(inCI ? ['--provenance'] : [])]

for (const m of plan.pending) {
  console.log(`→ ${m.name}`)
  try {
    execFileSync('pnpm', ['--filter', m.name, 'publish', ...publishArgs], { stdio: 'inherit', cwd: root })
  } catch {
    // The registry's read side can lag its write side; a version that turns out to be there was
    // published by an earlier attempt, which is what this re-run is for.
    let published = false
    try {
      published = isPublished(m.name, m.version)
    } catch {
      // The registry cannot say either: report the publish failure below.
    }
    if (published) {
      console.warn(`  ${m.name}@${m.version} is on npm after all; continuing.`)
      continue
    }
    die(`Publishing ${m.name}@${m.version} failed. Packages before it are published; re-run to resume.`)
  }
}

console.log(`\n✔ Published ${plan.pending.length} of ${manifests.length} packages under "${tag}".`)
console.log(`  Verify: ${manifests.map((m) => `npm dist-tag ls ${m.name}`).join(' && ')}\n`)

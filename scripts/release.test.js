import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  ReleaseError,
  assertBuilt,
  assertPending,
  changelogCandidates,
  channelOf,
  checkBranch,
  findChangelogSection,
  findStubFiles,
  planPublish,
  releaseNotes,
  resolveTag,
} from './release-lib.js'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

let dir
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'r3f-release-'))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

const write = (path, content) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true })
  writeFileSync(join(dir, path), content)
}

const manifest = (name, version) => ({ name, version, channel: channelOf(version) })

describe('channelOf', () => {
  it('reads the prerelease id as the dist-tag', () => {
    expect(channelOf('10.0.0-alpha.7')).toBe('alpha')
    expect(channelOf('10.0.0-beta.1')).toBe('beta')
    expect(channelOf('1.0.0-rc.2')).toBe('rc')
    expect(channelOf('10.0.0')).toBe('latest')
  })

  it('refuses a prerelease id that is not a tag name', () => {
    expect(() => channelOf('10.0.0-1')).toThrow(ReleaseError)
  })
})

describe('resolveTag', () => {
  it('returns the channel every package agrees on', () => {
    expect(resolveTag([manifest('a', '10.0.0-beta.1'), manifest('b', '1.0.0-beta.1')])).toBe('beta')
  })

  it('refuses packages on different channels', () => {
    expect(() => resolveTag([manifest('a', '10.0.0-beta.1'), manifest('b', '1.0.0-alpha.7')])).toThrow(/disagree/)
  })

  it('refuses latest unless allowed', () => {
    expect(() => resolveTag([manifest('a', '10.0.0')])).toThrow(/Refusing to publish to "latest"/)
    expect(resolveTag([manifest('a', '10.0.0')], { allowLatest: true })).toBe('latest')
  })
})

describe('checkBranch', () => {
  it('accepts a release branch named after the tag', () => {
    expect(() => checkBranch('beta', 'beta')).not.toThrow()
  })

  it('refuses a version that belongs to another channel', () => {
    expect(() => checkBranch('beta', 'alpha')).toThrow(/Branch "beta" would publish under the "alpha" dist-tag/)
  })

  it('refuses a branch that is not a release branch', () => {
    expect(() => checkBranch('v10', 'alpha')).toThrow(/not a release branch/)
    expect(() => checkBranch('latest', 'latest')).toThrow(/not a release branch/)
  })
})

describe('stub guard', () => {
  const pkg = {
    name: '@react-three/fixture',
    files: ['dist'],
    main: './dist/index.cjs',
    module: './dist/index.mjs',
    types: './dist/index.d.ts',
    exports: {
      '.': {
        import: { types: './dist/index.d.mts', default: './dist/index.mjs' },
        require: { types: './dist/index.d.cts', default: './dist/index.cjs' },
      },
      './package.json': './package.json',
    },
  }

  const writeBuild = () => {
    write('package.json', JSON.stringify(pkg))
    write('dist/index.mjs', "import { a } from './shared/core.mjs'\nimport * as THREE from 'three'\nexport { a }\n")
    write('dist/index.cjs', "'use strict'\nconst core = require('./shared/core.cjs')\nmodule.exports = core\n")
    for (const ext of ['d.ts', 'd.mts', 'd.cts']) write(`dist/index.${ext}`, "export * from './shared/core.js'\n")
    write('dist/shared/core.mjs', 'export const a = 1\n')
  }

  // What `unbuild --stub` writes (trimmed from a real `pnpm dev` run)
  const STUB_MJS = `import { createJiti } from "../../../node_modules/.pnpm/jiti@2.6.1/node_modules/jiti/lib/jiti.mjs";
const jiti = createJiti(import.meta.url, { "interopDefault": true })
const _module = await jiti.import("/home/runner/work/r3f/packages/fiber/src/index.tsx");
export default _module?.default ?? _module;
`
  const STUB_CJS = `const { createJiti } = require("../../../node_modules/.pnpm/jiti@2.6.1/node_modules/jiti/lib/jiti.cjs")
const jiti = createJiti(__filename, { "interopDefault": true })
module.exports = jiti("/home/runner/work/r3f/packages/fiber/src/index.tsx")`
  const STUB_DTS = `export * from "/home/runner/work/r3f/packages/fiber/src/index";
export { default } from "/home/runner/work/r3f/packages/fiber/src/index";`

  it('passes a real build', () => {
    writeBuild()
    expect(findStubFiles(dir)).toEqual([])
  })

  it('flags jiti loaders and absolute declaration imports', () => {
    writeBuild()
    write('dist/index.mjs', STUB_MJS)
    write('dist/index.cjs', STUB_CJS)
    write('dist/index.d.ts', STUB_DTS)
    write('dist/index.d.cts', 'export * from "C:\\\\work\\\\fiber\\\\src\\\\index";\n')
    expect(findStubFiles(dir)).toEqual(
      expect.arrayContaining([
        { file: join('dist', 'index.mjs'), reason: 'jiti stub loader' },
        { file: join('dist', 'index.cjs'), reason: 'jiti stub loader' },
        { file: join('dist', 'index.d.ts'), reason: 'imports an absolute path' },
        { file: join('dist', 'index.d.cts'), reason: 'imports an absolute path' },
      ]),
    )
  })

  it('flags a stub in a nested entry', () => {
    writeBuild()
    write('dist/webgpu/index.mjs', STUB_MJS)
    expect(findStubFiles(dir)).toEqual([{ file: join('dist', 'webgpu', 'index.mjs'), reason: 'jiti stub loader' }])
  })

  it('flags missing entries and a missing dist', () => {
    write('package.json', JSON.stringify(pkg))
    const problems = findStubFiles(dir)
    expect(problems).toContainEqual({ file: 'dist/index.mjs', reason: 'entry file missing' })
    expect(problems).toContainEqual({ file: 'dist', reason: 'no build output' })
  })

  it('refuses every package before publishing any', () => {
    writeBuild()
    write('dist/index.mjs', STUB_MJS)
    expect(() => assertBuilt([{ name: pkg.name, path: dir }])).toThrow(/dist is not a build[\s\S]*Run `pnpm build`/)
  })

  it('passes the real packages when built, and catches them when stubbed', () => {
    // Whichever state this checkout is in, every package agrees with fiber: a stubbed tree is
    // flagged everywhere, a built one nowhere.
    const dirs = ['fiber', 'tsl', 'test-renderer', 'eslint-plugin'].map((d) => join(repoRoot, 'packages', d))
    const stubbed = dirs.map((d) => findStubFiles(d).some((p) => p.reason === 'jiti stub loader'))
    expect(new Set(stubbed).size).toBe(1)
  })
})

describe('registry plan', () => {
  const manifests = [
    manifest('fiber', '10.0.0-beta.1'),
    manifest('tsl', '10.0.0-beta.1'),
    manifest('eslint', '1.0.0-beta.1'),
  ]

  it('skips packages already published at this version, keeping order', () => {
    const plan = planPublish(manifests, (name) => name === 'fiber')
    expect(plan.already.map((m) => m.name)).toEqual(['fiber'])
    expect(plan.pending.map((m) => m.name)).toEqual(['tsl', 'eslint'])
    expect(() => assertPending(plan)).not.toThrow()
  })

  it('refuses when every package is already published', () => {
    const plan = planPublish(manifests, () => true)
    expect(() => assertPending(plan)).toThrow(/already on npm[\s\S]*Bump the versions/)
  })

  it('lets a registry failure through rather than guessing', () => {
    expect(() =>
      planPublish(manifests, () => {
        throw new ReleaseError('registry down')
      }),
    ).toThrow('registry down')
  })
})

describe('release notes', () => {
  const CHANGELOG = `# Changelog (Alpha)

Intro.

---

## 10.0.0-beta.10

Ten.

## 10.0.0-beta.1

Beta one.

### Features

- a thing

---

## [v10.0.0-alpha.7](https://example.com) - 2026-11-01

Alpha seven.
`

  it('extracts a section down to the next heading of its level', () => {
    expect(findChangelogSection(CHANGELOG, '10.0.0-beta.1')).toBe('Beta one.\n\n### Features\n\n- a thing')
  })

  it('does not match a longer version with the same prefix', () => {
    expect(findChangelogSection(CHANGELOG, '10.0.0-beta.10')).toBe('Ten.')
  })

  it('accepts v-prefixed and linked headings', () => {
    expect(findChangelogSection(CHANGELOG, '10.0.0-alpha.7')).toBe('Alpha seven.')
  })

  it('returns null for a missing section', () => {
    expect(findChangelogSection(CHANGELOG, '10.0.0-rc.1')).toBeNull()
  })

  it("searches the channel's changelog first, then the others", () => {
    write('CHANGELOG-ALPHA.md', '## 10.0.0-beta.1\n\nFrom alpha log.\n')
    write('CHANGELOG-BETA.md', '## 10.0.0-beta.1\n\nFrom beta log.\n')
    write('packages/fiber/CHANGELOG.md', '## 10.0.0-rc.1\n\nFrom fiber log.\n')
    expect(changelogCandidates(dir, 'beta')).toEqual([
      'CHANGELOG-BETA.md',
      'CHANGELOG-ALPHA.md',
      join('packages', 'fiber', 'CHANGELOG.md'),
    ])
    expect(releaseNotes(dir, '10.0.0-beta.1')).toEqual({ file: 'CHANGELOG-BETA.md', body: 'From beta log.' })
    expect(releaseNotes(dir, '10.0.0-rc.1')).toEqual({
      file: join('packages', 'fiber', 'CHANGELOG.md'),
      body: 'From fiber log.',
    })
    expect(releaseNotes(dir, '10.0.0-rc.2')).toBeNull()
  })
})

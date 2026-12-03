/**
 * Root teardown seen from the React DevTools hook (#4054).
 *
 * React Refresh tracks mounted roots through `onCommitFiberRoot`: a root that commits again after
 * its unmount commit is kept, and with it the scene and renderer. The unmount must be the root's
 * last commit. The reconciler connects to the hook when it is created, so the hook is installed
 * before fiber loads.
 */
const commits = vi.hoisted(() => {
  const commits: unknown[] = []
  ;(globalThis as any).__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    renderers: new Map(),
    inject: () => 1,
    checkDCE() {},
    onCommitFiberRoot: (_id: number, fiberRoot: unknown) => commits.push(fiberRoot),
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
  }
  return commits
})

import { act } from 'react'
import { createRoot } from '../src/legacy'
import { _roots } from '../src/core/root'

describe('root teardown and the DevTools hook', () => {
  it('reports no commit for the root after its unmount commit', async () => {
    const canvas = document.createElement('canvas')
    const root = createRoot(canvas)
    await act(async () => (await root.configure({ frameloop: 'never' })).render(null))
    const fiberRoot = _roots.get(canvas)!.fiber
    expect(commits).toContain(fiberRoot)

    await act(async () => root.unmount())
    const unmountCommit = commits.lastIndexOf(fiberRoot)
    await act(async () => {})

    expect(_roots.has(canvas)).toBe(false)
    expect(commits.lastIndexOf(fiberRoot)).toBe(unmountCommit)
    // The mount and the unmount
    expect(commits.filter((committed) => committed === fiberRoot)).toHaveLength(2)
  })
})

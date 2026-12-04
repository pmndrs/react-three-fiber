import * as React from 'react'
import { useFiber, traverseFiber, useContextBridge, useActivityBridge as useFineActivityBridge } from 'its-fine'
// Direct type-file imports, not the #types barrel: the barrel side-effect-imports the JSX element
// augmentation (types/three.d.ts), which must not leak into the three-free extension entry.
import type { Bridge, UnblockProps } from '../../../types/utils'

//* React Utilities ==============================
// React-specific hooks, components, and utilities for R3F

/**
 * An SSR-friendly useLayoutEffect.
 *
 * React currently throws a warning when using useLayoutEffect on the server.
 * To get around it, we can conditionally useEffect on the server (no-op) and
 * useLayoutEffect elsewhere.
 *
 * @see https://github.com/facebook/react/issues/14927
 */
export const useIsomorphicLayoutEffect = /* @__PURE__ */ (() =>
  typeof window !== 'undefined' && (window.document?.createElement || window.navigator?.product === 'ReactNative'))()
  ? React.useLayoutEffect
  : React.useEffect

/**
 * Creates a stable ref that always contains the latest callback.
 * Useful for avoiding dependency arrays while ensuring the latest closure is called.
 *
 * @param fn - The callback function to wrap
 * @returns A ref containing the current callback
 */
export function useMutableCallback<T>(fn: T): React.RefObject<T> {
  const ref = React.useRef<T>(fn)
  useIsomorphicLayoutEffect(() => void (ref.current = fn), [fn])
  return ref
}

// Activity is optional in supported React 19.0/19.1 releases.
const useActivityBridge = React[('Activity' + '') as keyof typeof React] ? useFineActivityBridge : () => React.Fragment

/**
 * Bridges renderer Context, StrictMode, and Activity visibility from a primary renderer.
 * Used to maintain React context when rendering into portals or secondary canvases.
 *
 * @returns A Bridge component that wraps children with the parent renderer's context
 */
export function useBridge(): Bridge {
  const fiber = useFiber()
  const ContextBridge = useContextBridge()
  const ActivityBridge = useActivityBridge()

  return React.useMemo(
    () =>
      ({ children }) => {
        const strict = !!traverseFiber(fiber, true, (node) => node.type === React.StrictMode)
        const Root = strict ? React.StrictMode : React.Fragment

        return (
          <Root>
            <ActivityBridge>
              <ContextBridge>{children}</ContextBridge>
            </ActivityBridge>
          </Root>
        )
      },
    [fiber, ContextBridge, ActivityBridge],
  )
}

/**
 * Internal component that blocks rendering until a promise resolves.
 * Used for suspense-like blocking behavior.
 *
 * @param set - Function to set the blocking promise
 */
export function Block({ set }: Omit<UnblockProps, 'children'>) {
  useIsomorphicLayoutEffect(() => {
    set(new Promise(() => null))
    return () => set(false)
  }, [set])
  return null
}

/**
 * Error boundary component for catching and handling errors in the React tree.
 * Forwards errors to a state setter for external handling.
 *
 * NOTE: static members get down-level transpiled to mutations which break tree-shaking
 */
export const ErrorBoundary = /* @__PURE__ */ (() =>
  class ErrorBoundary extends React.Component<
    { set: React.Dispatch<Error | undefined>; children: React.ReactNode },
    { error: boolean }
  > {
    state = { error: false }
    static getDerivedStateFromError = () => ({ error: true })
    componentDidCatch(err: Error) {
      this.props.set(err)
    }
    render() {
      return this.state.error ? null : this.props.children
    }
  })()

const noop = () => {}

/**
 * Re-renders the caller once a promise settles either way. Waits outside Suspense on purpose: a
 * boundary that commits its fallback holds its retry for react-dom's reveal throttle (300ms), and
 * that would delay an async renderer's scene by as much (#4063).
 */
export function useGate(): (promise: PromiseLike<unknown>) => void {
  const [, settled] = React.useReducer((count: number) => count + 1, 0)
  const pending = React.useRef(false)
  // Keep the first promise, or a repeated call would loop
  return React.useCallback((next: PromiseLike<unknown>) => {
    if (pending.current) return
    pending.current = true
    Promise.resolve(next)
      .then(noop, noop)
      .then(() => {
        pending.current = false
        settled()
      })
  }, [])
}

import { useRef } from 'react'
import { suspend, preload, clear } from 'suspend-react'
import { buildGraph, is, isObject3D } from '../utils'

//* Type Imports ==============================
import type { ConstructorRepresentation, LoaderLike, InputLike, LoaderResult, Extensions } from '#types'

const memoizedLoaders = new WeakMap<ConstructorRepresentation<LoaderLike>, LoaderLike>()

const isConstructor = (value: unknown): value is ConstructorRepresentation<LoaderLike> =>
  typeof value === 'function' && value?.prototype?.constructor === value

//* Loader Retrieval Utility ==============================

/**
 * Gets or creates a memoized loader instance from a loader constructor or returns the loader if it's already an instance.
 * This allows external code to access loader methods like abort().
 */
function getLoader<L extends LoaderLike | ConstructorRepresentation<LoaderLike>>(
  Proto: L,
): L extends ConstructorRepresentation<infer T> ? T : L {
  // Construct and cache loader if constructor was passed
  if (isConstructor(Proto)) {
    let loader = memoizedLoaders.get(Proto)
    if (!loader) {
      loader = new Proto()
      memoizedLoaders.set(Proto, loader)
    }
    return loader as L extends ConstructorRepresentation<infer T> ? T : L
  }

  // Return the loader instance as-is
  return Proto as L extends ConstructorRepresentation<infer T> ? T : L
}

// Name the URL in load errors. A network failure only says "Failed to fetch", which doesn't
// say which asset failed. Image loaders reject with a DOM `Event`, which has no message.
const loadError = (input: string, error: any) =>
  Object.assign(new Error(`Could not load ${input}: ${error?.message || String(error?.type ?? error)}`), {
    cause: error,
  })

function loadingFn<L extends LoaderLike | ConstructorRepresentation<LoaderLike>>(
  extensions?: Extensions<L>,
  onProgress?: (event: ProgressEvent<EventTarget>) => void,
) {
  return function (Proto: L, input: string) {
    const loader = getLoader(Proto)

    // Apply loader extensions
    if (extensions) extensions(loader as any)

    // Prefer loadAsync if available (supports abort, cleaner Promise API)
    if ('loadAsync' in loader && typeof loader.loadAsync === 'function') {
      return loader.loadAsync(input, onProgress).then(
        (data: any) => {
          if (isObject3D(data?.scene)) Object.assign(data, buildGraph(data.scene))
          return data
        },
        (error: any) => {
          // Keep aborts recognisable to `err.name === 'AbortError'` checks
          throw error?.name === 'AbortError' ? error : loadError(input, error)
        },
      ) as Promise<LoaderResult<L>>
    }

    // Fall back to callback-based load
    return new Promise<LoaderResult<L>>((res, reject) =>
      loader.load(
        input,
        (data: any) => {
          if (isObject3D(data?.scene)) Object.assign(data, buildGraph(data.scene))
          res(data)
        },
        onProgress,
        (error: unknown) => reject(loadError(input, error)),
      ),
    )
  }
}

function getCacheKeys(input: InputLike, cacheKey?: InputLike): string[] {
  const keys = cacheKey ?? input
  const cacheKeys = (Array.isArray(keys) ? keys : [keys]) as string[]
  const inputCount = Array.isArray(input) ? input.length : 1
  if (cacheKeys.length !== inputCount) {
    throw new Error(
      `R3F: useLoader requires one cache key per input (received ${cacheKeys.length} keys for ${inputCount} inputs).`,
    )
  }
  return cacheKeys
}

/**
 * Synchronously loads and caches assets with a three loader.
 *
 * Note: this hook's caller must be wrapped with `React.Suspense`
 * @see https://docs.pmnd.rs/react-three-fiber/api/hooks#useloader
 */
export function useLoader<I extends InputLike, L extends LoaderLike | ConstructorRepresentation<LoaderLike>>(
  loader: L,
  input: I,
  extensions?: Extensions<L>,
  onProgress?: (event: ProgressEvent<EventTarget>) => void,
  cacheKey?: InputLike,
) {
  // What to load
  const inputs = (Array.isArray(input) ? input : [input]) as string[]
  // What to cache under. Defaults to the input URLs, but can be overridden so assets fetched
  // from URLs that change per request (signed/auth URLs) still reuse the same cache entry.
  const cacheKeys = getCacheKeys(input, cacheKey)

  // Create the loading function once to ensure consistent function reference across suspend calls
  const fn = loadingFn(extensions, onProgress)

  // Call suspend individually for each key to match preload cache structure.
  // Suspend caches on `key`, but the closure always loads the matching `input`.
  const results = cacheKeys.map((key, index) =>
    suspend(() => fn(loader, inputs[index]), [loader, key], { equal: is.equ }),
  )

  // Keep the array's identity stable while its contents are unchanged.
  //
  // `.map()` builds a fresh array every render, and callers routinely use the result as an effect
  // dependency. Any such effect that also writes to the store becomes an infinite render loop:
  // effect -> setState -> re-render -> new array identity -> effect. That is #3849, which
  // useTexture hit through its registry effect.
  //
  // Shallow-compared rather than keyed on the cache keys, because `useLoader.clear()` can hand
  // back new objects for the *same* keys and that invalidation still has to propagate. Comparing
  // the resolved values means a genuine change always yields a new identity, and an incidental
  // re-render never does.
  //
  // Only the wrapper array is stabilised. The elements come from the suspend cache, which returns
  // one object per key process-wide, so two components loading the same URLs still share the very
  // same loaded assets — they just hold different arrays around them.
  //
  // A useMemo cannot express this: its dep array would have to be `results` itself, and React
  // throws when a dep array changes length — which happens as soon as the URL count does.
  //
  // On writing a ref during render, which React discourages: this is a content-keyed cache, not
  // state. `previous` is only ever returned when it is element-wise equal to the `results` just
  // computed, so the value handed back is correct no matter which render populated the ref. An
  // abandoned or interrupted concurrent render can therefore only leave behind an array that the
  // next render replaces — it cannot produce a stale or wrong result — and StrictMode's double
  // render settles on the same array both times. Nothing outside this call can observe the write.
  //
  // NOTE: this is the first hook in useLoader. `suspend()` is a cache-and-throw, not a hook, so
  // until now useLoader could be called conditionally despite its name. That was always a
  // rules-of-hooks violation and lint has always flagged it; it merely happened to work.
  const stableRef = useRef<unknown[] | null>(null)
  const previous = stableRef.current
  const stable =
    previous !== null && previous.length === results.length && previous.every((value, i) => value === results[i])
      ? previous
      : results
  stableRef.current = stable

  // Return the object(s)
  return (Array.isArray(input) ? stable : stable[0]) as I extends any[] ? LoaderResult<L>[] : LoaderResult<L>
}

/**
 * Preloads an asset into cache as a side-effect.
 */
useLoader.preload = function <I extends InputLike, L extends LoaderLike | ConstructorRepresentation<LoaderLike>>(
  loader: L,
  input: I,
  extensions?: Extensions<L>,
  onProgress?: (event: ProgressEvent<EventTarget>) => void,
  cacheKey?: InputLike,
): void {
  const inputs = (Array.isArray(input) ? input : [input]) as string[]
  const cacheKeys = getCacheKeys(input, cacheKey)
  // Preload each key individually so cache keys match useLoader calls
  cacheKeys.forEach((key, index) =>
    preload(() => loadingFn(extensions, onProgress)(loader, inputs[index]), [loader, key]),
  )
}

/**
 * Removes a loaded asset from cache.
 */
useLoader.clear = function <I extends InputLike, L extends LoaderLike | ConstructorRepresentation<LoaderLike>>(
  loader: L,
  input: I,
  cacheKey?: InputLike,
): void {
  const cacheKeys = getCacheKeys(input, cacheKey)
  // Clear each key individually to match how they were cached (custom cache key when provided)
  cacheKeys.forEach((key) => clear([loader, key]))
}

/**
 * Gets the memoized loader instance, allowing access to loader methods like abort().
 * For constructor-based loaders, returns the cached instance. For instance loaders, returns the instance itself.
 */
useLoader.loader = getLoader

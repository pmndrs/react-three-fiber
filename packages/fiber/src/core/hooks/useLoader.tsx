import { suspend, preload, clear } from 'suspend-react'
import { buildGraph, is, isObject3D } from '../utils'
import { loadError, useStableResults } from './loading'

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

  // Keep the array's identity stable while its contents are unchanged (see useStableResults).
  //
  // NOTE: this is the first hook in useLoader. `suspend()` is a cache-and-throw, not a hook, so
  // until now useLoader could be called conditionally despite its name. That was always a
  // rules-of-hooks violation and lint has always flagged it; it merely happened to work.
  const stable = useStableResults(results)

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

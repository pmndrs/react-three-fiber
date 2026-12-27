import type { Instance, RootStore } from '#types'
import { findInitialRoot } from './instance'

type Entry = {
  object: Instance['object']
  constructor: new (...args: any[]) => any
  owner?: Instance
  consumers: Set<Instance>
  keep: boolean
}

const stores = new WeakMap<RootStore, Map<string, Entry>>()
const entries = new WeakMap<Instance, Entry>()

function materialName(props: Instance['props']): string {
  if (typeof props.name !== 'string' || !props.name.trim()) {
    throw new Error('R3F: A reusable material requires a non-empty name.')
  }
  return props.name
}

function validateReference(props: Instance['props'], name: string): void {
  for (const key in props) {
    if (!['name', 'reuse', 'attach', 'dispose'].includes(key)) {
      throw new Error(
        `R3F: Reused material "${name}" is a reference; only name, reuse, attach and dispose are allowed.`,
      )
    }
  }
}

/** Acquire a material for this attachment. Each attachment keeps its own instance descriptor. */
export function acquireMaterial(instance: Instance, target: new (...args: any[]) => any): boolean {
  const name = materialName(instance.props)
  if (instance.children.length) throw new Error(`R3F: Reusable material "${name}" cannot have children.`)
  const root = findInitialRoot(instance)
  let store = stores.get(root)
  if (!store) stores.set(root, (store = new Map()))
  let entry = store.get(name)
  if (entry) {
    if (entry.constructor !== target) throw new Error(`R3F: Reusable material "${name}" has a different constructor.`)
    validateReference(instance.props, name)
    instance.object = entry.object
    instance.props.attach ??= 'material'
  } else {
    const object = new target(...(instance.props.args ?? []))
    if (!object.isMaterial) throw new Error('R3F: The reuse prop is only supported on materials.')
    object.__r3f = instance
    instance.object = object
    entry = { object, constructor: target, owner: instance, consumers: new Set(), keep: false }
    store.set(name, entry)
  }
  entry.consumers.add(instance)
  entry.keep ||= instance.props.dispose === null
  entries.set(instance, entry)
  return entry.owner === instance
}

export function isMaterialReference(instance: Instance): boolean {
  const entry = entries.get(instance)
  return !!entry && entry.owner !== instance
}

export function isReusableMaterial(instance: Instance): boolean {
  return entries.has(instance)
}

export function validateMaterialUpdate(instance: Instance, props: Instance['props']): void {
  const entry = entries.get(instance)
  if (entry && entry.owner !== instance && props.reuse && props.name === instance.props.name) {
    validateReference(props, materialName(props))
  }
  if (
    entry?.owner === instance &&
    entry.consumers.size > 1 &&
    (props.args?.length !== instance.props.args?.length ||
      props.args?.some((value, index) => value !== instance.props.args?.[index])) &&
    props.reuse &&
    props.name === instance.props.name
  ) {
    throw new Error('R3F: Cannot reconstruct a reusable material while it has other consumers.')
  }
}

/** Return true when this was a shared material, so ordinary disposal must be skipped. */
export function releaseMaterial(instance: Instance, dispose: boolean, disposeOnIdle: (object: any) => void): boolean {
  const entry = entries.get(instance)
  if (!entry) return false
  entries.delete(instance)
  entry.keep ||= !dispose || instance.props.dispose === null
  entry.consumers.delete(instance)
  if (entry.owner === instance) entry.owner = undefined
  if (entry.consumers.size) {
    if (entry.object.__r3f === instance) entry.object.__r3f = entry.consumers.values().next().value
  } else {
    stores.get(findInitialRoot(instance))?.delete(materialName(instance.props))
    delete entry.object.__r3f
    if (!entry.keep) disposeOnIdle(entry.object)
  }
  return true
}

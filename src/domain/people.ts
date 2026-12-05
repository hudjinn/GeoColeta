import type { Collection } from './types'

export function fullName(value: unknown): string | undefined {
  if (typeof value !== 'string') return
  const name = value.trim().replace(/\s+/g, ' ')
  return name && name.length <= 120 && !name.includes('@') ? name : undefined
}

export function collectorName(record: Collection, accountName?: string) {
  const previous = record.values.collector
  return accountName || record.collectorName || (previous !== record.owner ? fullName(previous) : undefined)
}

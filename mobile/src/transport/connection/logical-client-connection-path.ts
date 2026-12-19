import type { MobileConnectionPath } from './stable-logical-rpc-client'

export class LogicalClientConnectionPath {
  private migration: MobileConnectionPath | null = null
  private readonly listeners = new Set<() => void>()

  constructor(private readonly isConnected: () => boolean) {}

  pending(): MobileConnectionPath | null {
    return this.isConnected() ? null : this.migration
  }

  setMigration(path: MobileConnectionPath | null): void {
    const previous = this.pending()
    this.migration = path
    if (previous !== this.pending()) {
      for (const listener of this.listeners) {
        listener()
      }
    }
  }

  clearAfterConnected(): void {
    this.migration = null
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}

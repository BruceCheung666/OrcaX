import { RateLimitServiceFullCycleApplication } from './service-full-cycle-application'
import { Sub2ApiUsageCache } from './sub2api-usage-cache'

export abstract class RateLimitServiceSub2Api extends RateLimitServiceFullCycleApplication {
  private readonly sub2api = new Sub2ApiUsageCache((reading) => {
    if (this.publicationStopped) {
      return
    }
    const previous = this.state.sub2api
    const accounts = reading.sub2apiAccounts
    if (
      previous?.status === reading.status &&
      accounts &&
      accounts.length === previous.sub2apiAccounts?.length &&
      accounts.every((item, index) => previous.sub2apiAccounts?.[index] === item)
    ) {
      return
    }
    if (reading.status !== 'fetching') {
      this.trackActiveFailureStreak('sub2api', reading)
    }
    this.updateState({ ...this.state, sub2api: reading })
  })

  sub2ApiAccountChanged(id: string, removed: boolean): void {
    this.providerUsageGate.clearSuspendedReading('sub2api')
    this.sub2api.invalidate(id)
    if (!removed) {
      void this.refreshSub2Api(id)
    }
  }

  async refreshSub2Api(id?: string): Promise<void> {
    await this.runWithFetchAbortSignal((signal) => this.sub2api.refresh(signal, true, id))
  }

  protected override async runFetchAllCycle(
    signal: AbortSignal,
    options?: { force?: boolean }
  ): Promise<void> {
    await Promise.all([
      super.runFetchAllCycle(signal, options),
      this.isProviderUsageEnabled('sub2api')
        ? this.sub2api.refresh(
            this.providerUsageFetchSignal('sub2api', signal),
            options?.force,
            undefined,
            this.pollInterval
          )
        : undefined
    ])
  }
}

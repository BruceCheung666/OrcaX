import { defineFixture } from '../../../component-fixtures/component-fixture'
import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'
import { useAppStore } from '@/store'
import { SelfHostedPushSetting } from './SelfHostedPushSetting'

function echoSettingsWrites() {
  window.api.settings.set = async (updates) => {
    const settings = useAppStore.getState().settings
    if (!settings) {
      throw new Error('Missing fixture settings')
    }
    return { ...settings, ...updates }
  }
}

export const disabled = defineFixture({
  width: 680,
  setup: echoSettingsWrites,
  render: () => <SelfHostedPushSetting />
})

export const configured = defineFixture({
  ...disabled,
  store: {
    settings: { ...getDefaultSettings('/fixture'), selfHostedPushUrl: 'https://push.example.test' }
  }
})

export const narrow = defineFixture({ ...configured, width: 336 })

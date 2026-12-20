import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { CodexProviderSettings } from './CodexProviderSettings'
import { CodexProviderEditor } from './CodexProviderEditor'

const studio = {
  id: 'studio',
  name: 'Studio',
  baseUrl: 'https://studio.example.com/v1',
  model: 'studio-reasoning',
  models: ['studio-reasoning', 'studio-mini'],
  modelCapabilities: [
    { id: 'studio-reasoning', efforts: ['low', 'medium', 'high'], serviceTiers: ['priority'] }
  ],
  enabled: true
}

export const twoProviders = defineFixture({
  width: 460,
  render: () => (
    <CodexProviderSettings
      settings={{
        codexProviders: [
          studio,
          {
            ...studio,
            id: 'local',
            name: 'Local lab',
            model: 'local-model',
            baseUrl: 'http://127.0.0.1:8080/v1',
            enabled: false
          }
        ],
        defaultCodexProviderId: studio.id
      }}
      environmentId={null}
      hostName={null}
    />
  )
})

export const edit = defineFixture({
  width: 560,
  render: () => (
    <CodexProviderEditor
      provider={studio}
      hostName="Developer workstation"
      request={async () => ({})}
      onClose={() => {}}
    />
  )
})

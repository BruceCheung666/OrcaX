import type { ComponentFixture } from '../../../component-fixtures/component-fixture'
import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'
import { about, narrow } from './general-update-settings-test-fixtures'

function withStore(
  fixture: ComponentFixture,
  store: NonNullable<ComponentFixture['store']>
): ComponentFixture {
  return { ...fixture, store: { ...fixture.store, ...store } }
}

/** Background checks off: the delay has nothing to hold back, so it hides. */
export const modeOff = withStore(about({ state: 'idle' }), {
  settings: {
    ...getDefaultSettings('/home/fixture'),
    automaticUpdateMode: 'off',
    automaticUpdates: false
  }
})
export const modeOffNarrow = narrow(modeOff)

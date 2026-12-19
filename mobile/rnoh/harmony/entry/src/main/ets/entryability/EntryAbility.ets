/**
 * Copyright (c) 2025 Huawei Technologies Co., Ltd.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import {RNAbility} from '@rnoh/react-native-openharmony';
import { OrcaShell } from '../OrcaShell'

export default class EntryAbility extends RNAbility {
  override onForeground(): void {
    OrcaShell.foreground = true
    super.onForeground()
  }

  override onBackground(): void {
    OrcaShell.foreground = false
    OrcaShell.active?.pause()
    super.onBackground()
  }

  override getPagePath() {
    return 'pages/Index';
  }

  override getRNOHWorkerScriptUrl() {
    return "entry/ets/workers/RNOHWorker.ets"
  }
}

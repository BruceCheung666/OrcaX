import { RNPackageContext, RNOHPackage, UITurboModule, UITurboModuleContext } from '@rnoh/react-native-openharmony'
import { OrcaShell } from './OrcaShell'

class ShellPackage extends RNOHPackage {
  getUITurboModuleFactoryByNameMap(): Map<string, (ctx: UITurboModuleContext) => UITurboModule> {
    const factories = new Map<string, (ctx: UITurboModuleContext) => UITurboModule>()
    factories.set('OrcaShell', (ctx: UITurboModuleContext) => new OrcaShell(ctx))
    return factories
  }
}

export function getRNOHPackages(ctx: RNPackageContext): RNOHPackage[] {
  return [new ShellPackage(ctx)]
}

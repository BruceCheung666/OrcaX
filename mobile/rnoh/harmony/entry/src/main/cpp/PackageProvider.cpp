#include "RNOH/PackageProvider.h"
#include "RNOH/ArkTSTurboModule.h"

using namespace rnoh;

namespace {
class OrcaShell final : public ArkTSTurboModule {
 public:
  OrcaShell(Context ctx, const std::string& name) : ArkTSTurboModule(ctx, name) {
    methodMap_ = {
        ARK_METHOD_METADATA(random, 1),
        ARK_ASYNC_METHOD_METADATA(cached, 2),
        ARK_ASYNC_METHOD_METADATA(write, 4),
        ARK_METHOD_METADATA(open, 2),
        ARK_METHOD_METADATA(painted, 1),
        ARK_METHOD_METADATA(foregroundAlert, 3),
        ARK_METHOD_METADATA(cover, 2),
        ARK_METHOD_METADATA(close, 1),
        ARK_METHOD_METADATA(post, 2),
        ARK_ASYNC_METHOD_METADATA(beginTransfer, 4),
        ARK_ASYNC_METHOD_METADATA(writeTransfer, 4),
        ARK_ASYNC_METHOD_METADATA(presentTransfer, 4),
        ARK_METHOD_METADATA(discardTransfer, 2),
        ARK_ASYNC_METHOD_METADATA(pickMedia, 4),
        ARK_ASYNC_METHOD_METADATA(readMedia, 4),
        ARK_METHOD_METADATA(releaseMedia, 2),
        ARK_ASYNC_METHOD_METADATA(copy, 1),
        ARK_ASYNC_METHOD_METADATA(paste, 0),
        ARK_METHOD_METADATA(timeZone, 0),
        ARK_METHOD_METADATA(marketName, 0),
        ARK_ASYNC_METHOD_METADATA(preference, 3),
        ARK_ASYNC_METHOD_METADATA(workspaceStore, 4),
        ARK_ASYNC_METHOD_METADATA(icon, 1),
        ARK_ASYNC_METHOD_METADATA(link, 2),
        ARK_METHOD_METADATA(unsupported, 0),
        ARK_ASYNC_METHOD_METADATA(scan, 0),
        ARK_ASYNC_METHOD_METADATA(pairing, 3),
    };
  }
};

class ShellFactory final : public TurboModuleFactoryDelegate {
 public:
  SharedTurboModule createTurboModule(Context ctx, const std::string& name) const override {
    if (name == "OrcaShell") return std::make_shared<OrcaShell>(ctx, name);
    return nullptr;
  }
};

class ShellPackage final : public Package {
 public:
  using Package::Package;
  std::unique_ptr<TurboModuleFactoryDelegate> createTurboModuleFactoryDelegate() override {
    return std::make_unique<ShellFactory>();
  }
};
}

std::vector<std::shared_ptr<Package>> PackageProvider::getPackages(Package::Context ctx) {
  return {std::make_shared<ShellPackage>(ctx)};
}

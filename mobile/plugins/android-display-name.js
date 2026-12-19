const { AndroidConfig, withStringsXml } = require('expo/config-plugins')

// Expo uses the Xcode project name for Android's launcher label by default.
module.exports = function withAndroidDisplayName(config) {
  const name = config.ios.infoPlist.CFBundleDisplayName
  return withStringsXml(config, (cfg) => {
    cfg.modResults = AndroidConfig.Strings.setStringItem(
      [AndroidConfig.Resources.buildResourceItem({ name: 'app_name', value: name })],
      cfg.modResults
    )
    return cfg
  })
}

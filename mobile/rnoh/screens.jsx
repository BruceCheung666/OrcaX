import { useEffect, useState } from 'react'
import { Activity, Clipboard, Laptop, ScanQrCode, SunMoon } from 'lucide-react-native'
import { View } from 'react-native'
import { SettingsScreen, SettingsSection } from '../src/settings/settings-screen-frame'
import { DefaultAgentViewCard } from '../src/settings/default-agent-view-card'
import { appearanceOptions } from '../src/settings/appearance-settings-screen'
import { useMobileAppearancePreference } from '../src/theme/mobile-appearance'
import { ListRow } from '../src/components/list/ListGroup'
import { SheetPrimaryButton } from '../src/components/sheets/SheetPrimaryButton'
import { SheetSecondaryButton } from '../src/components/sheets/SheetSecondaryButton'
import { TextInputModal } from '../src/components/sheets/TextInputModal'
import { MobileSwitch } from '../src/components/controls/MobileSwitch'
import { MobileStateView } from '../src/components/feedback/MobileStateView'
import { useMobileTranslation, useMobileUiLocale } from '../src/i18n/use-mobile-translation'
import { hostEndpointLabel } from '../src/transport/hosts/host-endpoint-label'
import { formatHostKeyFingerprint } from '../src/pairing/pairing-peer-identity'
import { useMobileColors } from '../src/theme/use-mobile-color-scheme'
import { spacing } from '../src/theme/mobile-theme'
import { shell } from './crypto'
import { useRouter } from './platform/navigation'
import { loadHosts, pairingOffer } from './computers'
import { version } from './package.json'

const rememberLabels = {
  de: 'Diesen Computer merken',
  en: 'Remember this computer',
  es: 'Recordar este equipo',
  fr: 'Mémoriser cet ordinateur',
  ja: 'このコンピュータを記憶する',
  ko: '이 컴퓨터 기억하기',
  pt: 'Lembrar deste computador',
  ru: 'Запомнить этот компьютер',
  tr: 'Bu bilgisayarı hatırla',
  zh: '记住这台电脑',
  'zh-Hant': '記住這台電腦'
}

export function ProtocolBlockScreen({ verdict }) {
  const router = useRouter()
  const t = useMobileTranslation()
  return (
    <MobileStateView
      title={
        verdict.reason === 'mobile-too-old'
          ? t('components.protocolBlockScreen.updateMobileTitle', 'Update Orca Mobile')
          : t('host.edit.updateStepsDesktop', 'On the computer, open Orca and check for updates.')
      }
      action={{ label: t('common.back', 'Back'), onPress: router.back }}
    />
  )
}

export function PairComputer({ code, onBack, onConnect }) {
  const t = useMobileTranslation()
  const colors = useMobileColors()
  const [input, setInput] = useState(code)
  const [scanning, setScanning] = useState(false)
  const [pasting, setPasting] = useState(false)
  const [remember, setRemember] = useState(false)
  const rememberLabel = rememberLabels[useMobileUiLocale()] ?? rememberLabels.en
  const offer = input ? pairingOffer(input) : null
  const fingerprint = offer && formatHostKeyFingerprint(offer.publicKeyB64)
  useEffect(() => {
    if (code !== null) {
      return undefined
    }
    let live = true
    // Empty Home says “Scan”, while an existing computer's “Pair” offers both methods.
    void loadHosts()
      .catch(() => [])
      .then((hosts) => {
        if (live && hosts.length === 0) {
          setScanning(true)
        }
      })
    return () => {
      live = false
    }
  }, [code])
  useEffect(() => {
    if (!scanning) {
      return undefined
    }
    let live = true
    void shell
      .scan()
      .then((value) => {
        if (live) {
          setInput(value || null)
        }
      })
      .catch(() => {
        if (live) {
          setInput(null)
        }
      })
      .finally(() => {
        if (live) {
          setScanning(false)
        }
      })
    return () => {
      live = false
    }
  }, [scanning])
  return (
    <SettingsScreen title={t('home.computers.pairComputer', 'Pair a computer')} onBack={onBack}>
      {offer ? (
        <>
          <SettingsSection
            first
            footer={t('app.pairConfirm.onlyYourOwn', 'Only pair with a computer you trust.')}
          >
            <ListRow
              title={t('app.pairConfirm.addressLabel', 'Address')}
              subtitle={hostEndpointLabel(offer.endpoint, t)}
              leading={<Laptop size={20} color={colors.textPrimary} />}
            />
            {fingerprint && (
              <ListRow
                title={t('app.pairConfirm.keyFingerprintLabel', 'Key fingerprint')}
                subtitle={fingerprint}
                subtitleMono
              />
            )}
            <ListRow
              title={rememberLabel}
              wrapTitle
              accessory={
                <MobileSwitch
                  accessibilityLabel={rememberLabel}
                  value={remember}
                  onValueChange={setRemember}
                />
              }
            />
          </SettingsSection>
          <View style={{ marginTop: spacing.xl }}>
            <SheetPrimaryButton
              label={t('app.pairConfirm.pairButton', 'Pair')}
              onPress={() => onConnect(offer, remember)}
            />
          </View>
        </>
      ) : (
        <View style={{ gap: spacing.sm }}>
          <SettingsSection
            first
            footer={
              input
                ? t(
                    'app.pairScan.invalidPairingCode',
                    'Not a valid pairing code — copy it from your computer and paste again'
                  )
                : t(
                    'home.emptyState.openSettingsMobile',
                    'Open Orca on your computer, then Settings → Mobile.'
                  )
            }
          >
            <ListRow
              title={t('home.emptyState.connectComputer', 'Connect your computer')}
              leading={<Laptop size={20} color={colors.textPrimary} />}
            />
          </SettingsSection>
          <SheetPrimaryButton
            label={t('app.pairScan.scanCode', 'Scan code')}
            busy={scanning}
            icon={ScanQrCode}
            onPress={() => setScanning(true)}
          />
          <SheetSecondaryButton
            label={t('app.pairScan.pasteCode', 'Paste code')}
            disabled={scanning}
            icon={Clipboard}
            onPress={() => setPasting(true)}
          />
        </View>
      )}
      <TextInputModal
        visible={pasting}
        title={t('app.pairScan.pasteCodeTitle', 'Paste pairing code')}
        message={t(
          'app.pairScan.pasteCodeMessage',
          'Copy the code shown under the QR on your computer.'
        )}
        placeholder={t(
          'app.pairScan.pasteCodePlaceholder',
          'orca://pair?code=... or paste the code'
        )}
        onSubmit={(value) => {
          setPasting(false)
          setInput(value)
        }}
        onCancel={() => setPasting(false)}
      />
    </SettingsScreen>
  )
}

export function HarmonySettings() {
  const router = useRouter()
  const appearance = useMobileAppearancePreference()
  const t = useMobileTranslation()
  const colors = useMobileColors()
  return (
    <SettingsScreen title={t('common.settings', 'Settings')} onBack={router.back}>
      <SettingsSection first>
        <ListRow
          title={t('settings.menuItems.appearance', 'Appearance')}
          leading={<SunMoon size={18} color={colors.textSecondary} />}
          value={appearanceOptions(t).find((option) => option.value === appearance)?.label}
          navigates
          onPress={() => router.push('/appearance-settings')}
        />
      </SettingsSection>
      <SettingsSection>
        <DefaultAgentViewCard />
      </SettingsSection>
      <SettingsSection>
        <ListRow
          title={t(
            'hostScreen.hostListActionSheetActions.networkDiagnostics',
            'Network diagnostics'
          )}
          leading={<Activity size={18} color={colors.textSecondary} />}
          navigates
          onPress={() => router.push('/connection-log')}
        />
        <ListRow title="Orca · HarmonyOS" value={version} />
      </SettingsSection>
    </SettingsScreen>
  )
}

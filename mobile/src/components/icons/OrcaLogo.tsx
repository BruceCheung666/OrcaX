import Svg, { Path } from 'react-native-svg'
import { ORCAX_MARK } from '../../../../src/shared/app-lifecycle/identity/orcax-mark'
import { useMobileColors } from '../../theme/use-mobile-color-scheme'

type Props = {
  size?: number
  color?: string
}

export function OrcaLogo({ size = 24, color: colorProp }: Props) {
  const colors = useMobileColors()
  const color = colorProp ?? colors.textPrimary
  return (
    <Svg
      width={(size * ORCAX_MARK.width) / ORCAX_MARK.height}
      height={size}
      viewBox={ORCAX_MARK.viewBox}
    >
      <Path fill={color} d={ORCAX_MARK.monochrome} />
    </Svg>
  )
}

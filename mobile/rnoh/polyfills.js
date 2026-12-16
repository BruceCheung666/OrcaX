import '@bacons/text-decoder/install'
import 'react-native-url-polyfill/auto'
import { decode, encode } from 'base-64'

globalThis.atob ??= decode
globalThis.btoa ??= encode

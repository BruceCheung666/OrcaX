import { sha256 } from '@noble/hashes/sha256'
import { TurboModuleRegistry } from 'react-native'

export const shell = TurboModuleRegistry.getEnforcing('OrcaShell')
export const CryptoDigestAlgorithm = { SHA256: 'SHA256' }

export async function digest(algorithm, bytes) {
  if (algorithm !== CryptoDigestAlgorithm.SHA256) {
    throw new Error('Unsupported digest')
  }
  return sha256(bytes).buffer
}

export function getRandomValues(bytes) {
  const binary = atob(shell.random(bytes.length))
  if (binary.length !== bytes.length) {
    throw new Error('Secure randomness unavailable')
  }
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

// The same policy applies to desktop, headless hosts, the CLI and mobile clients.
export const orcaxServices = {
  accounts: false,
  cloudSharing: false,
  hostedConnectors: false,
  publicRelay: false,
  hostedPush: false,
  usageAnalytics: false,
  diagnosticUploads: false
} as const

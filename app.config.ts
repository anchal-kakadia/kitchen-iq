import type { ConfigContext, ExpoConfig } from 'expo/config';

export default ({ config }: ConfigContext): ExpoConfig => {
  const projectId = process.env.EAS_PROJECT_ID;
  const bundleIdentifier = process.env.IOS_BUNDLE_IDENTIFIER;
  const releaseBuild = process.env.EAS_BUILD_PROFILE === 'preview' || process.env.EAS_BUILD_PROFILE === 'production';
  if (releaseBuild) {
    const required = ['EAS_PROJECT_ID', 'IOS_BUNDLE_IDENTIFIER', 'EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'EXPO_PUBLIC_API_URL', 'EXPO_PUBLIC_SENTRY_DSN', 'EXPO_PUBLIC_POSTHOG_KEY', 'EXPO_PUBLIC_POSTHOG_HOST', 'SENTRY_ORG', 'SENTRY_PROJECT'];
    const missing = required.filter((key) => !process.env[key]);
    if (missing.length) throw new Error(`Missing release configuration: ${missing.join(', ')}`);
  }
  return {
    ...config, name: config.name ?? 'KitchenIQ', slug: config.slug ?? 'kitchen-iq',
    ios: { ...config.ios, ...(bundleIdentifier ? { bundleIdentifier } : {}) },
    extra: { ...config.extra, ...(projectId ? { eas: { projectId } } : {}) },
    plugins: (config.plugins ?? []).map((plugin) => plugin === '@sentry/react-native'
      ? ['@sentry/react-native/expo', { organization: process.env.SENTRY_ORG, project: process.env.SENTRY_PROJECT }] : plugin),
  };
};

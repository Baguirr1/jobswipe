// Web build only (Metro picks this file over WebAnalytics.tsx on web).
// Uses the framework-agnostic React entry: "@vercel/analytics/next" imports
// next/navigation, which doesn't exist in an Expo Router app.
import { Analytics } from '@vercel/analytics/react';

export function WebAnalytics() {
  return <Analytics />;
}

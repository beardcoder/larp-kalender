/**
 * Launch images of the iPhone Home Screen app. iOS shows one only if its size matches the screen to the pixel, and
 * a blank screen otherwise, so there is one per screen size and colour scheme. scripts/make-icons.ts draws them,
 * server/pages/app.tsx links them.
 */
export const LAUNCH_SCREENS: readonly { width: number; height: number; ratio: number }[] = [
  { width: 440, height: 956, ratio: 3 }, // 16 Pro Max, 17 Pro Max
  { width: 420, height: 912, ratio: 3 }, // Air
  { width: 402, height: 874, ratio: 3 }, // 16 Pro, 17, 17 Pro
  { width: 430, height: 932, ratio: 3 }, // 14 Pro Max, 15 Plus, 15 Pro Max, 16 Plus
  { width: 393, height: 852, ratio: 3 }, // 14 Pro, 15, 15 Pro, 16
  { width: 428, height: 926, ratio: 3 }, // 12 Pro Max, 13 Pro Max, 14 Plus
  { width: 390, height: 844, ratio: 3 }, // 12, 13, 14, 16e
  { width: 414, height: 896, ratio: 3 }, // XS Max, 11 Pro Max
  { width: 414, height: 896, ratio: 2 }, // XR, 11
  { width: 375, height: 812, ratio: 3 }, // X, XS, 11 Pro, 12 mini, 13 mini
  { width: 375, height: 667, ratio: 2 }, // 8, SE
];

export type LaunchScreen = (typeof LAUNCH_SCREENS)[number];
export type Scheme = "light" | "dark";

export const launchFile = (s: LaunchScreen, scheme: Scheme) => `launch-${s.width * s.ratio}x${s.height * s.ratio}-${scheme}.png`;

export const launchMedia = (s: LaunchScreen, scheme: Scheme) =>
  `(device-width: ${s.width}px) and (device-height: ${s.height}px) and (-webkit-device-pixel-ratio: ${s.ratio}) and (orientation: portrait) and (prefers-color-scheme: ${scheme})`;

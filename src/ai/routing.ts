import type { NanoAvailabilityState } from '../lib/types';

/**
 * Routing thresholds in a single configuration object so Firebase Remote Config
 * can override them later without changing routing logic.
 */
export interface RoutingThresholds {
  readonly maxOnDeviceChars: number;
  readonly maxCloudChars: number;
}

export const DEFAULT_ROUTING_THRESHOLDS: RoutingThresholds = {
  maxOnDeviceChars: 6_000,
  maxCloudChars: 200_000,
};

export type RoutingTarget = 'on_device' | 'cloud' | 'blocked';

export interface RoutingInput {
  readonly redactedLength: number;
  readonly nanoState: NanoAvailabilityState;
  readonly neverLeaveDevice: boolean;
  readonly isOnline: boolean;
  readonly cloudEnabled?: boolean;
  readonly thresholds?: RoutingThresholds;
}

export interface RoutingDecision {
  readonly route: RoutingTarget;
  readonly reasons: readonly string[];
  readonly thresholds: RoutingThresholds;
  readonly nanoState: NanoAvailabilityState;
  readonly requiresConsent: boolean;
  readonly canTruncateOrSplit: boolean;
}

/**
 * Pure routing policy: decides whether redacted text runs on-device,
 * in-cloud (with mandatory consent gate), or is blocked.
 */
export function decideRoute(input: RoutingInput): RoutingDecision {
  const thresholds = input.thresholds ?? DEFAULT_ROUTING_THRESHOLDS;
  const reasons: string[] = [];

  if (input.redactedLength <= 0) {
    return {
      route: 'blocked',
      reasons: ['Document text is empty.'],
      thresholds,
      nanoState: input.nanoState,
      requiresConsent: false,
      canTruncateOrSplit: false,
    };
  }

  if (input.redactedLength > thresholds.maxCloudChars) {
    return {
      route: 'blocked',
      reasons: [
        `Document length (${String(input.redactedLength)} chars) exceeds the maximum limit (${String(thresholds.maxCloudChars)} chars).`,
      ],
      thresholds,
      nanoState: input.nanoState,
      requiresConsent: false,
      canTruncateOrSplit: true,
    };
  }

  const fitsOnDevice = input.redactedLength <= thresholds.maxOnDeviceChars;
  const nanoReady = input.nanoState === 'available';

  if (input.neverLeaveDevice) {
    if (!nanoReady) {
      reasons.push(
        `"Never leave this device" is enabled, and Gemini Nano is currently ${input.nanoState}.`,
      );
      if (input.nanoState === 'downloading') {
        reasons.push('Wait for the on-device model download to finish, or click Download Nano.');
      }
      return {
        route: 'blocked',
        reasons,
        thresholds,
        nanoState: input.nanoState,
        requiresConsent: false,
        canTruncateOrSplit: false,
      };
    }

    if (!fitsOnDevice) {
      return {
        route: 'blocked',
        reasons: [
          `Document (${String(input.redactedLength)} chars) exceeds the on-device limit (${String(thresholds.maxOnDeviceChars)} chars) while "Never leave this device" is enabled.`,
          'Truncate the text or split it into smaller sections to keep processing 100% local.',
        ],
        thresholds,
        nanoState: input.nanoState,
        requiresConsent: false,
        canTruncateOrSplit: true,
      };
    }

    return {
      route: 'on_device',
      reasons: [
        '"Never leave this device" is enabled, Gemini Nano is available, and the redacted text fits within the local limit.',
      ],
      thresholds,
      nanoState: input.nanoState,
      requiresConsent: false,
      canTruncateOrSplit: false,
    };
  }

  if (nanoReady && fitsOnDevice) {
    return {
      route: 'on_device',
      reasons: [
        `Gemini Nano is available and the redacted text (${String(input.redactedLength)} chars) fits within the ${String(thresholds.maxOnDeviceChars)}-char on-device limit.`,
      ],
      thresholds,
      nanoState: input.nanoState,
      requiresConsent: false,
      canTruncateOrSplit: false,
    };
  }

  if (!nanoReady) {
    reasons.push(`Gemini Nano is ${input.nanoState} on this browser.`);
  }
  if (!fitsOnDevice) {
    reasons.push(
      `Redacted text (${String(input.redactedLength)} chars) exceeds the ${String(thresholds.maxOnDeviceChars)}-char on-device threshold.`,
    );
  }

  if (input.cloudEnabled === false) {
    reasons.push('Cloud inference is disabled by the Remote Config kill switch.');
    return {
      route: 'blocked',
      reasons,
      thresholds,
      nanoState: input.nanoState,
      requiresConsent: false,
      canTruncateOrSplit: !fitsOnDevice && nanoReady,
    };
  }

  if (!input.isOnline) {
    reasons.push('The browser is offline, so cloud fallback is unavailable.');
    return {
      route: 'blocked',
      reasons,
      thresholds,
      nanoState: input.nanoState,
      requiresConsent: false,
      canTruncateOrSplit: !fitsOnDevice && nanoReady,
    };
  }

  reasons.push('Routing to cloud Gemini on REDACTED text only after your explicit consent.');
  return {
    route: 'cloud',
    reasons,
    thresholds,
    nanoState: input.nanoState,
    requiresConsent: true,
    canTruncateOrSplit: false,
  };
}

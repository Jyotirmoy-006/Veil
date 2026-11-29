import { describe, expect, it } from 'vitest';
import { decideRoute, DEFAULT_ROUTING_THRESHOLDS } from '../../src/ai/routing';

describe('Routing policy (decideRoute)', () => {
  it('blocks empty input and inputs exceeding maxCloudChars', () => {
    const empty = decideRoute({
      redactedLength: 0,
      nanoState: 'available',
      neverLeaveDevice: false,
      isOnline: true,
    });
    expect(empty.route).toBe('blocked');

    const tooBig = decideRoute({
      redactedLength: DEFAULT_ROUTING_THRESHOLDS.maxCloudChars + 1,
      nanoState: 'available',
      neverLeaveDevice: false,
      isOnline: true,
    });
    expect(tooBig.route).toBe('blocked');
    expect(tooBig.canTruncateOrSplit).toBe(true);
  });

  it('routes on_device when Nano is available and within threshold', () => {
    const res = decideRoute({
      redactedLength: 500,
      nanoState: 'available',
      neverLeaveDevice: false,
      isOnline: false,
    });
    expect(res.route).toBe('on_device');
    expect(res.requiresConsent).toBe(false);
  });

  it('routes to cloud with consent when Nano is unavailable and browser is online', () => {
    const res = decideRoute({
      redactedLength: 500,
      nanoState: 'unavailable',
      neverLeaveDevice: false,
      isOnline: true,
    });
    expect(res.route).toBe('cloud');
    expect(res.requiresConsent).toBe(true);
  });

  it('routes to cloud with consent when text exceeds maxOnDeviceChars', () => {
    const res = decideRoute({
      redactedLength: DEFAULT_ROUTING_THRESHOLDS.maxOnDeviceChars + 10,
      nanoState: 'available',
      neverLeaveDevice: false,
      isOnline: true,
    });
    expect(res.route).toBe('cloud');
    expect(res.requiresConsent).toBe(true);
  });

  it('blocks when cloud fallback is needed but browser is offline', () => {
    const res = decideRoute({
      redactedLength: 500,
      nanoState: 'unavailable',
      neverLeaveDevice: false,
      isOnline: false,
    });
    expect(res.route).toBe('blocked');
  });

  it('enforces neverLeaveDevice: blocks when Nano not ready or text too long, allows when ready', () => {
    const noNano = decideRoute({
      redactedLength: 500,
      nanoState: 'downloading',
      neverLeaveDevice: true,
      isOnline: true,
    });
    expect(noNano.route).toBe('blocked');

    const tooLong = decideRoute({
      redactedLength: DEFAULT_ROUTING_THRESHOLDS.maxOnDeviceChars + 100,
      nanoState: 'available',
      neverLeaveDevice: true,
      isOnline: true,
    });
    expect(tooLong.route).toBe('blocked');
    expect(tooLong.canTruncateOrSplit).toBe(true);

    const ok = decideRoute({
      redactedLength: 500,
      nanoState: 'available',
      neverLeaveDevice: true,
      isOnline: false,
    });
    expect(ok.route).toBe('on_device');
  });

  it('blocks cloud fallback when Remote Config cloudEnabled kill switch is false', () => {
    const killed = decideRoute({
      redactedLength: 500,
      nanoState: 'unavailable',
      neverLeaveDevice: false,
      isOnline: true,
      cloudEnabled: false,
    });
    expect(killed.route).toBe('blocked');
    expect(killed.reasons.join(' ')).toContain('kill switch');
  });
});

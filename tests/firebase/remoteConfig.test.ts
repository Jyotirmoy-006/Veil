import { describe, expect, it } from 'vitest';
import {
  getDefaultRemoteConfig,
  MAX_CLOUD_CHARS_LIMIT,
  MAX_ON_DEVICE_CHARS_LIMIT,
  MIN_CLOUD_CHARS,
  MIN_ON_DEVICE_CHARS,
  sanitizeRemoteConfig,
} from '../../src/firebase/remoteConfig';

describe('Remote Config validation & clamping', () => {
  it('returns safe compiled defaults', () => {
    const defaults = getDefaultRemoteConfig();
    expect(defaults.source).toBe('default');
    expect(defaults.cloudEnabled).toBe(true);
    expect(defaults.promptVersion).toBe('v1');
    expect(defaults.maxOnDeviceChars).toBe(6000);
    expect(defaults.maxCloudChars).toBe(200000);
  });

  it('clamps out-of-range numbers and rejects NaN / Infinity', () => {
    const clamped = sanitizeRemoteConfig(
      {
        veil_max_on_device_chars: '999999999',
        veil_max_cloud_chars: '-50',
      },
      'remote',
    );
    expect(clamped.maxOnDeviceChars).toBe(MAX_ON_DEVICE_CHARS_LIMIT);
    expect(clamped.maxCloudChars).toBe(MIN_CLOUD_CHARS);

    const lowOnDevice = sanitizeRemoteConfig(
      {
        veil_max_on_device_chars: '10',
        veil_max_cloud_chars: '999999999',
      },
      'remote',
    );
    expect(lowOnDevice.maxOnDeviceChars).toBe(MIN_ON_DEVICE_CHARS);
    expect(lowOnDevice.maxCloudChars).toBe(MAX_CLOUD_CHARS_LIMIT);

    const invalidNums = sanitizeRemoteConfig(
      {
        veil_max_on_device_chars: 'not-a-number',
        veil_max_cloud_chars: Number.POSITIVE_INFINITY,
      },
      'remote',
    );
    expect(invalidNums.maxOnDeviceChars).toBe(6000);
    expect(invalidNums.maxCloudChars).toBe(200000);
  });

  it('rejects unallowlisted model names, malicious prompt versions, and invalid booleans', () => {
    const res = sanitizeRemoteConfig(
      {
        veil_cloud_model: 'evil-model-exfiltrator',
        veil_prompt_version: 'v1; <script>alert(1)</script>',
        veil_cloud_enabled: 'maybe',
      },
      'remote',
    );
    expect(res.cloudModel).toBe('gemini-4-hydrogen');
    expect(res.promptVersion).toBe('v1');
    expect(res.cloudEnabled).toBe(true);
  });

  it('accepts valid remote overrides including cloudEnabled kill switch', () => {
    const res = sanitizeRemoteConfig(
      {
        veil_max_on_device_chars: '4500',
        veil_max_cloud_chars: '50000',
        veil_cloud_model: 'gemini-2.5-flash',
        veil_prompt_version: 'v2.1-safe',
        veil_cloud_enabled: 'false',
      },
      'remote',
    );
    expect(res).toEqual({
      maxOnDeviceChars: 4500,
      maxCloudChars: 50000,
      cloudModel: 'gemini-2.5-flash',
      promptVersion: 'v2.1-safe',
      cloudEnabled: false,
      firstTokenTimeoutMs: 25000,
      stepTimeoutMs: 45000,
      source: 'remote',
    });
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CameraNetworkDiscoveryService } from './camera-network-discovery.service';

/** The private ranges are what matters here: no address is contacted. */
function rangesOf(networks: () => Promise<string[]>) {
  const service = new CameraNetworkDiscoveryService({ networks } as never);
  const hosts = vi.fn((first: number, last: number) => {
    seen.push(
      [first, last]
        .map((value) => [24, 16, 8, 0].map((shift) => (value >>> shift) & 255).join('.'))
        .join('-'),
    );
    return [];
  });
  const seen: string[] = [];
  Object.assign(service, { hosts });
  return service.discover().then(() => seen);
}

describe('camera search range', () => {
  const previous = process.env.ELISE_CAMERA_DISCOVERY_CIDRS;
  beforeEach(() => delete process.env.ELISE_CAMERA_DISCOVERY_CIDRS);
  afterEach(() => {
    if (previous === undefined) delete process.env.ELISE_CAMERA_DISCOVERY_CIDRS;
    else process.env.ELISE_CAMERA_DISCOVERY_CIDRS = previous;
  });

  it('follows the network of the home, whatever the router uses', async () => {
    await expect(rangesOf(() => Promise.resolve(['192.168.0.0/24']))).resolves.toEqual([
      '192.168.0.0-192.168.0.255',
    ]);
  });

  it('gives priority to the configured ranges', async () => {
    process.env.ELISE_CAMERA_DISCOVERY_CIDRS = '10.0.5.0/24';
    await expect(rangesOf(() => Promise.resolve(['192.168.0.0/24']))).resolves.toEqual([
      '10.0.5.0-10.0.5.255',
    ]);
  });

  it('keeps the usual range without a host agent or with a public address', async () => {
    process.env.ELISE_CAMERA_DISCOVERY_CIDRS = '';
    const usual = ['192.168.1.0-192.168.1.255'];
    await expect(rangesOf(() => Promise.reject(new Error('unavailable')))).resolves.toEqual(usual);
    await expect(rangesOf(() => Promise.resolve(['203.0.113.0/24']))).resolves.toEqual(usual);
  });
});

/**
 * Tests for BaseClipboardProvider abstract class
 */

import { describe, it, expect, beforeEach } from 'vitest';
import type { ClipboardData } from '../../src/core/types';
import { BaseClipboardProvider } from '../../src/clipboard/clipboard-provider';
import { VALID_PNG_BUFFER, VALID_JPEG_BUFFER } from '../helpers/image-fixtures';

/**
 * Concrete implementation for testing
 */
class TestClipboardProvider extends BaseClipboardProvider {
  constructor() {
    super('test');
  }

  async hasImage(): Promise<boolean> {
    return false;
  }

  async getImageData(): Promise<ClipboardData> {
    return this.createEmptyClipboardData();
  }

  async cleanup(): Promise<void> {
    // No-op
  }

  async isAvailable(): Promise<boolean> {
    return true;
  }

  // Expose protected methods for testing
  public testCreateEmptyClipboardData(): ClipboardData {
    return this.createEmptyClipboardData();
  }
}

describe('BaseClipboardProvider', () => {
  let provider: TestClipboardProvider;

  beforeEach(() => {
    provider = new TestClipboardProvider();
  });

  describe('getPlatform', () => {
    it('should return the platform name', () => {
      expect(provider.getPlatform()).toBe('test');
    });
  });

  describe('createEmptyClipboardData', () => {
    it('should return empty clipboard data object', () => {
      const result = provider.testCreateEmptyClipboardData();

      expect(result.hasImage).toBe(false);
      expect(result.hasText).toBe(false);
      expect(result.imageBuffer).toBeNull();
    });
  });

  describe('abstract method implementations', () => {
    it('should implement hasImage', async () => {
      const result = await provider.hasImage();
      expect(typeof result).toBe('boolean');
    });

    it('should implement getImageData', async () => {
      const result = await provider.getImageData();
      expect(result).toHaveProperty('hasImage');
      expect(result).toHaveProperty('hasText');
      expect(result).toHaveProperty('imageBuffer');
    });

    it('should implement cleanup', async () => {
      await expect(provider.cleanup()).resolves.not.toThrow();
    });

    it('should implement isAvailable', async () => {
      const result = await provider.isAvailable();
      expect(typeof result).toBe('boolean');
    });
  });
});

describe('IClipboardProvider interface', () => {
  it('should be implemented by TestClipboardProvider', () => {
    const provider = new TestClipboardProvider();

    // All interface methods should exist
    expect(typeof provider.hasImage).toBe('function');
    expect(typeof provider.getImageData).toBe('function');
    expect(typeof provider.cleanup).toBe('function');
    expect(typeof provider.getPlatform).toBe('function');
    expect(typeof provider.isAvailable).toBe('function');
  });
});

import { describe, it, expect } from 'vitest';
import {
  normalizePath,
} from '../../src/security/path-validator';

describe('path-validator', () => {
  describe('normalizePath', () => {
    it('should normalize path separators', () => {
      expect(normalizePath('path\\to\\file')).toBe('path/to/file');
    });

    it('should resolve . segments', () => {
      expect(normalizePath('path/./to/file')).toBe('path/to/file');
    });

    it('should resolve .. segments', () => {
      expect(normalizePath('path/to/../file')).toBe('path/file');
    });

    it('should remove trailing slashes', () => {
      expect(normalizePath('path/to/dir/')).toBe('path/to/dir');
    });

    it('should preserve leading slash for absolute paths', () => {
      expect(normalizePath('/absolute/path')).toBe('/absolute/path');
    });
  });
});

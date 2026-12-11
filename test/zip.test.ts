import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { crc32, makeZip } from '../src/ui/zip';

describe('zip', () => {
  it('crc32 of "123456789" is cbf43926', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
  it('writes a readable archive with the right entries', () => {
    const zip = makeZip([
      { name: 'a.csv', text: 'x,y\n1,2\n' },
      { name: 'nested/é.json', text: '{"ok":true}' },
    ]);
    const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    expect(dv.getUint32(zip.length - 22, true)).toBe(0x06054b50);
    expect(dv.getUint16(zip.length - 22 + 10, true)).toBe(2);
    // an independent reader (python is on the dev machine; skipped if it is not)
    try {
      const dir = mkdtempSync(join(tmpdir(), 'zip-'));
      const f = join(dir, 't.zip');
      writeFileSync(f, zip);
      const out = execFileSync('python', ['-I', '-c', 'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip());print(sorted(z.namelist()));print(z.read("a.csv").decode())', f], { encoding: 'utf8' });
      expect(out).toContain('None');
      expect(out).toContain('a.csv');
      expect(out).toContain('x,y');
    } catch (e) {
      if ((e as any).code !== 'ENOENT') throw e;
    }
  });
});

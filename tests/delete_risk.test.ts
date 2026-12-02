import { describe, expect, it } from 'vitest';
import { inspectCommandRisk as r } from '../src/agent/permissions.js';

describe('o‘chirish buyruqlari xavfi', () => {
  it('aniq faylni o‘chirish xavfli emas', () => {
    for (const c of [
      'curl -s -m 15 -o /tmp/r.json -w "%{http_code}" -X POST https://stage-admin.elogistika.uz/api/x && cat /tmp/r.json; rm -f /tmp/r.json',
      'rm -f /tmp/r.json',
      'rm a.txt b.txt',
      'Remove-Item .\out.json',
      'del build\a.log',
    ]) expect(r(c).highRisk, c).toBe(false);
  });
  it('rekursiv va keng o‘chirish xavfli', () => {
    for (const c of [
      'rm -rf node_modules', 'rm -r dist', 'rm -f *', 'rm -rf /', 'rm -f ~', 'sudo rm -f /etc/hosts', 'echo x; rm -fr build',
      'rm -f ../a', 'Remove-Item -Recurse -Force C:\temp', 'Remove-Item *.log', 'rmdir /s /q build', 'del /s *.tmp',
      'find . -name "*.js" -delete', 'rm',
    ]) expect(r(c).highRisk, c).toBe(true);
  });
  it('boshqa xavfli naqshlar o‘zgarmagan', () => {
    expect(r('git push --force').highRisk).toBe(true);
    expect(r('format C:').highRisk).toBe(true);
    expect(r('npm run format').highRisk).toBe(false);
  });
});

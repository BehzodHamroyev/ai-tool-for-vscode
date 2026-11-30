import esbuild from 'esbuild';

const production = process.argv.includes('--production');
const common = { bundle: true, sourcemap: !production, minify: production, logLevel: 'info' };

await esbuild.build({
  ...common,
  entryPoints: ['src/extension.ts'],
  outfile: 'dist/extension.js',
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  external: ['vscode', '@anthropic-ai/claude-agent-sdk'],
});

await esbuild.build({
  ...common,
  entryPoints: ['webview/main.ts'],
  outfile: 'media/webview.js',
  platform: 'browser',
  format: 'iife',
  target: 'es2022',
});

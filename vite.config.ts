import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import settings from './project.inlang/settings.json';

export default defineConfig({
  base: './',
  plugins: [{
    name: 'locale-pages',
    apply: 'build',
    closeBundle() {
      const html = readFileSync('dist/index.html', 'utf8').replaceAll('"./', '"../');
      for (const locale of settings.locales) {
        mkdirSync(`dist/${locale}`, { recursive: true });
        writeFileSync(`dist/${locale}/index.html`, html.replace('lang="en"', `lang="${locale}"`));
      }
    },
  }],
});

// @ts-check
import { defineConfig, fontProviders } from 'astro/config';

import { unified } from '@astrojs/markdown-remark';
import mdx from '@astrojs/mdx';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import pagefind from 'astro-pagefind';
import tailwindcss from '@tailwindcss/vite';

import { rehypeDocs } from './src/lib/rehype-docs.mjs';

// https://astro.build/config
export default defineConfig({
  site: 'https://sbaiahmed1.github.io',
  base: '/react-native-modal',
  fonts: [
    {
      provider: fontProviders.fontsource(),
      name: 'Bricolage Grotesque',
      cssVariable: '--font-bricolage',
      weights: ['600 800'],
      styles: ['normal'],
      subsets: ['latin'],
      fallbacks: ['ui-sans-serif', 'system-ui', 'sans-serif'],
    },
    {
      provider: fontProviders.fontsource(),
      name: 'Inter',
      cssVariable: '--font-inter',
      weights: ['400 600'],
      styles: ['normal'],
      subsets: ['latin'],
      fallbacks: ['ui-sans-serif', 'system-ui', 'sans-serif'],
    },
  ],
  markdown: {
    processor: unified({ rehypePlugins: [rehypeDocs], smartypants: false }),
    shikiConfig: {
      themes: { light: 'github-light-default', dark: 'github-dark-default' },
      defaultColor: false,
    },
  },
  integrations: [mdx(), react(), sitemap(), pagefind()],
  vite: {
    plugins: [tailwindcss()],
    // The playground runs the library itself, from the source of this
    // repository, on React Native for Web.
    resolve: {
      alias: { 'react-native': 'react-native-web' },
      dedupe: ['react', 'react-dom', 'react-native-web'],
    },
    // React Native for Web reads `global`, which a browser does not have.
    define: { __DEV__: 'false', global: 'globalThis' },
    server: { fs: { allow: ['..'] } },
  },
});

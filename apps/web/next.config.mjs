import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import createMDX from '@next/mdx'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// `@vibesboard/ee-billing` is Enterprise Edition source (see /ee/LICENSE) and
// is allowed to be absent: a community distribution may delete the whole `ee/`
// directory, which the root LICENSE anticipates with "if that directory
// exists". Point the specifier at real source when it is there and at the MIT
// stub when it is not, so `bun run build` succeeds either way.
// `.github/workflows/ci-community-build.yml` proves the second path.
// Turbopack resolves alias values relative to the project, not the filesystem
// root: an absolute path is reinterpreted as `./Users/...` and fails. Both
// values below are therefore written relative to apps/web.
const eeBillingAlias = existsSync(
  path.join(__dirname, '../../ee/billing/src/index.ts')
)
  ? '../../ee/billing/src/index.ts'
  : './lib/ee/billing-stub.ts'

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  // bun workspace lives two levels up — tell Next to trace deps from there.
  outputFileTracingRoot: path.join(__dirname, '../..'),
  // pdf-parse resolves its worker at runtime, beyond Next's static trace.
  outputFileTracingIncludes: {
    '/*': ['../../node_modules/pdf-parse/dist/worker/pdf.worker.mjs']
  },
  reactStrictMode: true,
  turbopack: {
    resolveAlias: {
      '@vibesboard/ee-billing': eeBillingAlias
    }
  },
  pageExtensions: ['ts', 'tsx', 'js', 'jsx', 'md', 'mdx'],
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**.githubusercontent.com'
      },
      {
        protocol: 'https',
        hostname: '**.googleusercontent.com'
      },
      {
        protocol: 'https',
        hostname: 'storage.googleapis.com'
      }
    ]
  },
  // Ensure pdf-parse and its native canvas dependency are available
  // to the Node.js runtime (and serverless targets) without bundling
  // their worker files incorrectly.
  serverExternalPackages: [
    'pdf-parse',
    '@napi-rs/canvas',
    '@google-cloud/storage',
    '@aws-sdk/client-s3',
    '@aws-sdk/s3-request-presigner',
    'crypto-js',
    'csv-parse',
    'just-bash'
  ],
  async headers() {
    // Baseline hardening applied to every response. The request-specific,
    // nonce-bearing CSP is emitted by proxy.ts; a static CSP here would create
    // a second policy and prevent Next from attaching the nonce to its scripts.
    const baseline = [
      {
        key: 'Strict-Transport-Security',
        value: 'max-age=63072000; includeSubDomains; preload'
      },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      {
        key: 'Permissions-Policy',
        value: 'camera=(), microphone=(), geolocation=(), browsing-topics=()'
      }
    ]
    return [
      { source: '/:path*', headers: baseline },
      {
        // Everything except the widget refuses cross-origin framing.
        source: '/((?!widget/).*)',
        headers: [{ key: 'X-Frame-Options', value: 'SAMEORIGIN' }]
      }
    ]
  }
}

// Plugins are referenced by importable string specifier, not by imported
// function, so this still works under Turbopack (the default bundler here) —
// see "Using Plugins with Turbopack" in the Next.js MDX guide.
//
// `remark-gfm-mdx` (not `remark-gfm`) is intentional: the app already pins
// remark-gfm@3 for react-markdown@8's chat renderer, which is incompatible
// with the newer remark/mdast-util-from-markdown stack @next/mdx compiles
// MDX with (mismatched GFM-table tokenizer internals throw at build time).
// remark-gfm-mdx is remark-gfm@4 installed under an alias so both renderers
// get the major version they each actually need.
const withMDX = createMDX({
  options: {
    remarkPlugins: [
      'remark-gfm-mdx',
      'remark-frontmatter',
      ['remark-mdx-frontmatter', { name: 'frontmatter' }]
    ],
    rehypePlugins: [
      'rehype-slug',
      [
        'rehype-autolink-headings',
        {
          behavior: 'append',
          properties: {
            className: ['docs-heading-anchor'],
            ariaLabel: 'Link to this section'
          },
          content: {
            type: 'element',
            tagName: 'span',
            properties: { className: ['docs-heading-anchor-icon'] },
            children: [{ type: 'text', value: '#' }]
          }
        }
      ],
      [
        'rehype-pretty-code',
        {
          theme: { light: 'github-light', dark: 'github-dark-dimmed' },
          keepBackground: false,
          defaultLang: 'text'
        }
      ]
    ]
  }
})

export default withMDX(nextConfig)

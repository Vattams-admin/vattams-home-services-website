import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadEnv } from 'vite';
import { cities } from './src/lib/cities';

function configureFcmServiceWorker(env: Record<string, string>) {
  const keys = {
    FIREBASE_API_KEY: 'VITE_FIREBASE_API_KEY',
    FIREBASE_AUTH_DOMAIN: 'VITE_FIREBASE_AUTH_DOMAIN',
    FIREBASE_PROJECT_ID: 'VITE_FIREBASE_PROJECT_ID',
    FIREBASE_STORAGE_BUCKET: 'VITE_FIREBASE_STORAGE_BUCKET',
    FIREBASE_MESSAGING_SENDER_ID: 'VITE_FIREBASE_MESSAGING_SENDER_ID',
    FIREBASE_APP_ID: 'VITE_FIREBASE_APP_ID',
    FIREBASE_MEASUREMENT_ID: 'VITE_FIREBASE_MEASUREMENT_ID',
  } as const;

  return {
    name: 'configure-fcm-service-worker',
    apply: 'build' as const,
    writeBundle({ dir }: { dir?: string }) {
      const outputDir = resolve(process.cwd(), dir ?? 'dist');
      const workerPath = resolve(outputDir, 'firebase-messaging-sw.js');
      const publicWorkerPath = resolve(process.cwd(), 'public/firebase-messaging-sw.js');
      let worker: string;
      try {
        worker = readFileSync(workerPath, 'utf8');
      } catch {
        // Vite normally copies public/ assets to dist/, but do not depend on
        // that copy having completed before this closeBundle hook runs.
        try {
          worker = readFileSync(publicWorkerPath, 'utf8');
          mkdirSync(outputDir, { recursive: true });
        } catch {
          throw new Error(
            'FCM service worker is missing from both dist/ and public/.',
          );
        }
      }

      for (const [workerKey, envKey] of Object.entries(keys)) {
        // Firebase web configuration is public client configuration, not a server secret.
        // Embed the same build-time values used by firebase-config.ts in the worker.
        const value = JSON.stringify(env[envKey] ?? process.env[envKey] ?? '');
        worker = worker.replaceAll('self.' + workerKey, value);
      }

      writeFileSync(workerPath, worker, 'utf8');
    },
  };
}


function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function prerenderSeoPages() {
  return {
    name: 'prerender-public-seo-pages',
    apply: 'build' as const,
    writeBundle({ dir }: { dir?: string }) {
      const outputDir = resolve(process.cwd(), dir ?? 'dist');
      const template = readFileSync(resolve(outputDir, 'index.html'), 'utf8');

      const renderPage = (options: {
        title: string;
        description: string;
        canonical: string;
        body: string;
        schema?: unknown;
        schemaKey?: string;
      }) => {
        const attr = (value: string) => escapeHtml(value);
        let html = template
          .replace(/<title>[^<]*<\/title>/i, `<title>${escapeHtml(options.title)}</title>`)
          .replace(/<meta name="description" content="[^"]*"\s*\/>/i, `<meta name="description" content="${attr(options.description)}" />`)
          .replace(/<meta property="og:title" content="[^"]*"\s*\/>/i, `<meta property="og:title" content="${attr(options.title)}" />`)
          .replace(/<meta property="og:description" content="[^"]*"\s*\/>/i, `<meta property="og:description" content="${attr(options.description)}" />`)
          .replace(/<meta property="og:url" content="[^"]*"\s*\/>/i, `<meta property="og:url" content="${attr(options.canonical)}" />`)
          .replace(/<meta name="twitter:title" content="[^"]*"\s*\/>/i, `<meta name="twitter:title" content="${attr(options.title)}" />`)
          .replace(/<meta name="twitter:description" content="[^"]*"\s*\/>/i, `<meta name="twitter:description" content="${attr(options.description)}" />`)
          .replace(/<link rel="canonical" href="[^"]*"\s*\/>/i, `<link rel="canonical" href="${attr(options.canonical)}" />`)
          .replace(/<div id="root"><\/div>/i, `<div id="root">${options.body}</div>`);
        if (options.schema) {
          const json = JSON.stringify(options.schema).replaceAll('<', '\\u003c');
          html = html.replace('</head>', `<script type="application/ld+json" data-prerender-schema="${options.schemaKey ?? 'page'}">${json}</script>\n</head>`);
        }
        return html;
      };

      const baseUrl = 'https://vattams.net';
      const serviceLinks = '<nav aria-label="Primary"><a href="/">Home</a> · <a href="/services">Service prices</a> · <a href="/booking">Book a service</a> · <a href="/contact">Contact</a></nav>';
      for (const city of cities) {
        // Keep prerendered HTML and FAQ structured data aligned with the
        // appliance-only public catalog; the interactive city page applies
        // the same exclusion rules.
        const publicFAQs = city.faqs.filter((faq) =>
          !/CCTV|electrical|plumbing|RO water|water purifier|microwave|electrician/i.test(`${faq.q} ${faq.a}`)
        );
        const canonical = `${baseUrl}/areas/${city.slug}`;
        const providerId = `${baseUrl}/#organization`;
        const schema = {
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': 'Organization',
              '@id': providerId,
              name: 'VATTAMS Hybrid Service Marketplace',
              url: baseUrl,
              logo: `${baseUrl}/logo.svg`,
              telephone: '+91-63740-68296',
              email: 'admin@vattams.net',
              ...(city.isCurrentlyServed ? {
                areaServed: { '@type': 'City', name: city.name, containedInPlace: { '@type': 'State', name: city.state } },
              } : {}),
            },
            ...(city.isCurrentlyServed ? ['AC Service', 'Washing Machine Service', 'Refrigerator Service'].map((serviceName) => ({
              '@type': 'Service',
              name: `${serviceName} in ${city.name}`,
              serviceType: serviceName,
              provider: { '@id': providerId },
              areaServed: { '@type': 'City', name: city.name },
              url: canonical,
            })) : []),
            {
              '@type': 'FAQPage',
              mainEntity: publicFAQs.map((faq) => ({
                '@type': 'Question',
                name: faq.q,
                acceptedAnswer: { '@type': 'Answer', text: faq.a },
              })),
            },
          ],
        };
        const body = `<header><a href="/">VATTAMS Hybrid Service Marketplace</a>${serviceLinks}</header>
          <main><nav aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/services">Services</a> / <span>${escapeHtml(city.name)}</span></nav>
          <h1>${escapeHtml(city.h1)}</h1><p>${escapeHtml(city.intro)}</p>
          <p>Appointment availability depends on your address, selected job type and technician schedule. Confirm availability in the booking flow.</p>
          <p><a href="/services">View service categories and prices</a> · <a href="/booking">Check appointment options</a></p>
          ${city.contentSections.map((section) => `<section><h2>${escapeHtml(section.heading)}</h2><p>${escapeHtml(section.body)}</p></section>`).join('')}
          <section><h2>Frequently Asked Questions</h2>${publicFAQs.map((faq) => `<details><summary>${escapeHtml(faq.q)}</summary><p>${escapeHtml(faq.a)}</p></details>`).join('')}</section>
          <section><h2>Neighbourhood references</h2><p>${escapeHtml(city.nearbyAreas.join(', '))}. Availability for any address is confirmed during booking.</p></section>
          <p><a href="/booking">Book appliance service</a></p></main><footer><a href="/contact">Contact VATTAMS</a></footer>`;
        let pageHtml = renderPage({ title: city.seoTitle, description: city.metaDescription, canonical, body, schema, schemaKey: 'city' });
        if (!city.isCurrentlyServed) {
          pageHtml = pageHtml.replace('</head>', '<meta name="robots" content="noindex,follow" />\n</head>');
        }
        const cityDir = resolve(outputDir, 'areas', city.slug);
        mkdirSync(cityDir, { recursive: true });
        writeFileSync(resolve(cityDir, 'index.html'), pageHtml, 'utf8');
      }

      const servicesCanonical = `${baseUrl}/services`;
      const servicesBody = `<header><a href="/">VATTAMS Hybrid Service Marketplace</a>${serviceLinks}</header><main>
        <h1>AC, Washing Machine and Refrigerator Service Prices</h1>
        <p>Explore AC general service, installation, gas filling, pump water service and coil service, plus washing machine and refrigerator service.</p>
        <p>Listed base prices and supported job types are loaded from the current service catalogue. Applicable GST and platform fees are displayed at checkout. Parts and additional work should be quoted separately and approved before proceeding.</p>
        <section><h2>Air Conditioner Service</h2><p>Choose general service, installation, gas filling, pump water service or coil service.</p></section>
        <section><h2>Washing Machine Service</h2><p>Request service for a washing machine and describe the issue during booking.</p></section>
        <section><h2>Refrigerator Service</h2><p>Request refrigerator service and describe the symptoms to help route the job.</p></section>
        <p><a href="/booking">Check appointment options and book</a></p></main>`;
      const servicesSchema = {
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        name: 'VATTAMS Hybrid Service Marketplace',
        url: servicesCanonical,
        itemListElement: ['AC Service', 'Washing Machine Service', 'Refrigerator Service'].map((name, index) => ({
          '@type': 'ListItem', position: index + 1, name,
        })),
      };
      const servicesDir = resolve(outputDir, 'services');
      mkdirSync(servicesDir, { recursive: true });
      writeFileSync(resolve(servicesDir, 'index.html'), renderPage({
        title: 'AC, Washing Machine & Refrigerator Service Prices | VATTAMS',
        description: 'Explore listed base prices for AC service, installation, gas filling, coil service, washing machine service and refrigerator service. Check appointment availability and checkout charges before confirming.',
        canonical: servicesCanonical,
        body: servicesBody,
        schema: servicesSchema,
        schemaKey: 'services',
      }), 'utf8');

      const technicianCanonical = `${baseUrl}/join-technician`;
      const technicianBody = `<header><a href="/">VATTAMS Hybrid Service Marketplace</a>${serviceLinks}</header><main>
        <h1>Join the VATTAMS Appliance Technician Network</h1>
        <p>Apply for eligible AC, washing machine and refrigerator service requests. Job availability depends on service area, eligibility, technician schedule and customer demand.</p>
        <h2>Supported appliance work</h2><ul><li>AC general service, installation, gas filling, pump water service and coil service</li><li>Washing machine service</li><li>Refrigerator service</li></ul>
        <h2>How call-rate fees work</h2><p>The fixed technician-paid platform call-rate depends on the exact job type and applies only after an eligible job is completed. Customer service prices and checkout charges are separate.</p>
        <p>Technician registration has a one-time ₹49 joining fee. Review the registration terms before payment.</p>
        <p><a href="/join-technician">Open technician registration</a> · <a href="tel:+916374068296">Call +91 63740 68296</a></p>
        </main>`;
      const technicianDir = resolve(outputDir, 'join-technician');
      mkdirSync(technicianDir, { recursive: true });
      writeFileSync(resolve(technicianDir, 'index.html'), renderPage({
        title: 'Appliance Technician Network Registration | VATTAMS',
        description: 'Join the VATTAMS technician network for AC, washing machine and refrigerator job requests. One-time ₹49 registration fee; job availability depends on location, eligibility and demand.',
        canonical: technicianCanonical,
        body: technicianBody,
      }), 'utf8');
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const branch = process.env.CF_PAGES_BRANCH;
  const isPreview = process.env.VERCEL_ENV === 'preview' || Boolean(branch && branch !== 'main');
  const url = env.VITE_SUPABASE_URL?.trim();
  const key = env.VITE_SUPABASE_ANON_KEY?.trim();
  const productionUrl = 'https://nfcibyprftnowaiwlxxc.supabase.co';
  // Public anon browser key, never a service role or provider secret.
  const productionAnonKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5mY2lieXByZnRub3dhaXdseHhjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODM4ODMzOTgsImV4cCI6MjA5OTQ1OTM5OH0.5ZMjWYOuRBKNKG3ZonXXOBAfBapm54naphNXrHxq16k';
  const productionHost = 'nfcibyprftnowaiwlxxc.supabase.co';
  if (Boolean(url) !== Boolean(key)) {
    throw new Error('Set both VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, or neither.');
  }
  if (key) {
    let role: unknown;
    try {
      const payload = key.split('.')[1];
      role = payload ? JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')).role : undefined;
    } catch {
      // Publishable keys are opaque; only JWT anon and publishable keys are accepted.
    }
    if (role !== 'anon' && !key.startsWith('sb_publishable_')) {
      throw new Error('VITE_SUPABASE_ANON_KEY must be a public Supabase key.');
    }
  }
  if (isPreview) {
    if (!url || !key) throw new Error('Deployment preview requires a separate Supabase URL and public anon key.');
    const target = new URL(url);
    if (target.protocol !== 'https:' || target.hostname === productionHost) {
      throw new Error('Deployment preview must use a non-production HTTPS Supabase project.');
    }
  }
  if (branch === 'main' && url && new URL(url).hostname !== productionHost) {
    throw new Error('The production Pages branch must use the Marketplace production Supabase project.');
  }
  const devHost = env.VITE_DEV_HOST || '127.0.0.1';
  const previewHost = env.VITE_PREVIEW_HOST || '127.0.0.1';
  return {
    define: {
      __VATTAMS_SUPABASE_URL__: JSON.stringify(url?.replace(/\/$/, '') || productionUrl),
      __VATTAMS_SUPABASE_ANON_KEY__: JSON.stringify(key || productionAnonKey),
    },
    plugins: [react(), configureFcmServiceWorker(env), prerenderSeoPages()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: devHost,
    port: 5173,
    strictPort: false,
  },
  preview: {
    host: previewHost,
    port: 4173,
    strictPort: false,
  },
  };
});

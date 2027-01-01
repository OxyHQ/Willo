/**
 * What `worker.ts` knows about willo.sh's addresses: which ones the app has a screen for, and
 * what the home page says before (and without) JavaScript. Every claim here is one the app or
 * the README makes today; change it with the product, and move the sitemap's <lastmod> and
 * `public/llms.txt` with it.
 */
import { robotsTxt } from '@willo.sh/shared-types';
import type { ScreenId as PreviewScreenId } from './components/home-ui/types';
import { SCREEN_ROUTES } from './data/screen-routes';
import { MENTION_URL, OXY_URL } from './data/site-links';

export const HOME_URL = 'https://willo.sh/';
export const TITLE = 'Willo by Oxy: smart home control for Home Assistant';
/** Also written into `public/index.html`; `tests/web-indexability.test.ts` keeps them equal. */
export const DESCRIPTION =
  'Willo is smart home control by Oxy: connect your own Home Assistant and control your lights, climate and other devices.';

// `satisfies` makes the typecheck fail when a preview screen is added or removed.
const PREVIEW_IDS = {
  home: true,
  favorites: true,
  devices: true,
  activity: true,
  'activity-classic': true,
  automations: true,
  routines: true,
  settings: true,
  ask: true,
  emergency: true,
  'create-automation': true,
} satisfies Record<PreviewScreenId, true>;

const APP_PATHS = new Set<string>([
  ...Object.values(SCREEN_ROUTES),
  '/ui',
  ...Object.keys(PREVIEW_IDS).map((id) => `/ui/${id}`),
]);

/** Whether the app has a screen at this address. Anything else is a 404. */
export function isAppPath(pathname: string): boolean {
  return APP_PATHS.has(pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname);
}

/** The app's screens are kept out of crawls; each also says noindex in its own response. */
export const ROBOTS_TXT = robotsTxt({
  rules: [
    "# The app's screens are kept out of crawls; each also says noindex in its own response.",
    'Disallow: /activity',
    'Disallow: /assistant',
    'Disallow: /automations',
    'Disallow: /composer',
    'Disallow: /devices',
    'Disallow: /emergency',
    'Disallow: /favorites',
    'Disallow: /favorites-assistant',
    'Disallow: /frames',
    'Disallow: /onboarding',
    'Disallow: /routines',
    'Disallow: /settings',
    'Disallow: /timeline',
    'Disallow: /ui',
  ],
  sitemap: `${HOME_URL}sitemap.xml`,
});

const SECTIONS: { title: string; text: string }[] = [
  {
    title: 'Connect your Home Assistant',
    text: 'Sign in with your Oxy account and give your home a name. Then generate a pairing code in Willo and enter it in the Willo integration on your own Home Assistant. You can create more than one home and switch between them.',
  },
  {
    title: 'Control your devices',
    text: 'Devices from your Home Assistant are grouped by room. Turn them on and off, set light brightness and fan speed, adjust a thermostat, lock and unlock doors, open and close covers, and play or pause media. Camera cards show snapshots from Home Assistant, and sensor readings sit next to the devices.',
  },
  {
    title: 'See what happened',
    text: 'Activity lists motion, door and safety sensor events, with filters by device, type of event and date.',
  },
  {
    title: 'Add a photo frame',
    text: 'Open frame.willo.sh on a TV, a tablet or a Chromecast and scan its code with your phone. Choose its room, how long each photo stays, its clock and its cards, such as weather, news and what is playing.',
  },
  {
    title: 'Try it with a demo home',
    text: 'After signing in, turn on Demo mode in Settings to preview a fully stocked smart home instead of your real devices. Willo is available in English and Spanish.',
  },
];

const STRUCTURED_DATA = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Organization',
      '@id': 'https://oxy.so/#organization',
      name: 'Oxy',
      url: 'https://oxy.so',
    },
    {
      '@type': 'WebSite',
      '@id': `${HOME_URL}#website`,
      name: 'Willo',
      url: HOME_URL,
      description: DESCRIPTION,
      publisher: { '@id': 'https://oxy.so/#organization' },
    },
    {
      '@type': 'SoftwareApplication',
      '@id': `${HOME_URL}#app`,
      name: 'Willo',
      url: HOME_URL,
      description: DESCRIPTION,
      applicationCategory: 'LifestyleApplication',
      operatingSystem: 'Web',
      publisher: { '@id': 'https://oxy.so/#organization' },
    },
  ],
};

const HOME_HEAD = [
  `<link rel="canonical" href="${HOME_URL}">`,
  `<meta property="og:url" content="${HOME_URL}">`,
  `<script type="application/ld+json">${JSON.stringify(STRUCTURED_DATA)}</script>`,
].join('');

// It sits inside `#root`, so React replaces it when the app mounts. `global.css` colors the
// canvas and lets the document scroll, so only the type is set here.
const HOME_BODY = `<main id="static-page"><style>
#static-page{flex:1;padding:40px 24px;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;line-height:1.6}
#static-page>*{max-width:640px;margin-left:auto;margin-right:auto}
#static-page h1{font-size:32px;line-height:1.2}
#static-page h2{font-size:20px;margin-top:28px;margin-bottom:4px}
#static-page p{margin-top:12px}
#static-page a{color:inherit;text-decoration:underline}
#static-footer{margin-top:48px;padding-top:20px;border-top:1px solid rgba(128,128,128,0.2)}
#static-footer a{margin-right:20px;font-size:14px}
</style>${[
  `<h1>${TITLE}</h1>`,
  '<p>Willo connects to your own Home Assistant and gives you a fast, native-feeling view over your home, from its lights to its climate.</p>',
  ...SECTIONS.map(({ title, text }) => `<h2>${title}</h2><p>${text}</p>`),
  '<p><a href="https://github.com/OxyHQ/Willo">Source code on GitHub</a></p>',
  `<footer id="static-footer"><a href="${MENTION_URL}">Mention</a><a href="${OXY_URL}">Built by Oxy</a></footer>`,
].join('')}</main>`;

/** Inline CSS hides the prerendered SEO content from JS-enabled browsers so the app
 * shell shows directly without a flash. The `<noscript>` block restores it when JS is
 * off, keeping the page readable for crawlers that do not execute JS. */
const PRERENDER_HIDE =
  '<style id="seo-prerender-hide">#static-page{display:none!important}</style>' +
  '<noscript><style>#static-page{display:block!important}</style></noscript>';

/** The export's one `index.html`, as the home page. */
export function renderHome(shell: string): string {
  return shell
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${TITLE}</title>`)
    .replace('</head>', `${HOME_HEAD}${PRERENDER_HIDE}</head>`)
    .replace('<div id="root"></div>', `<div id="root">${HOME_BODY}</div>`);
}

export const NOT_FOUND_PAGE =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Page not found · Willo</title></head><body style="font-family:system-ui,sans-serif;padding:40px 24px"><h1>Page not found</h1><p><a href="/">Go to Willo</a></p></body></html>';

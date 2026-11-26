import '@fontsource-variable/dm-sans/wght.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import './workspace.css';

export const metadata = {
  title: 'Singularity · Vector workspace',
  description:
    'Explore your local vector index, compare search algorithms and retrieve document context.',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(() => {
        let theme;
        try { theme = localStorage.getItem('singularity-theme'); } catch {}
        document.documentElement.dataset.theme = theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
      })();`,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}

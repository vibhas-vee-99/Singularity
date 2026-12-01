import '@fontsource/poppins/latin-400.css';
import '@fontsource/poppins/latin-500.css';
import '@fontsource/poppins/latin-600.css';
import '@fontsource/poppins/latin-700.css';
import '@fontsource-variable/lora/wght.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import './workspace.css';

export const metadata = {
  title: 'Singularity · Vector workspace',
  description:
    'Explore your local vector index, compare search algorithms and retrieve document context.',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(() => {
        let theme;
        try { theme = localStorage.getItem('singularity-theme'); } catch {}
        document.documentElement.dataset.theme = theme === 'light' ? 'light' : 'dark';
      })();`,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}

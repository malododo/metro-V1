// @ts-nocheck
import { ScrollViewStyleReset } from "expo-router/html";
import type { PropsWithChildren } from "react";
import { ink } from "@/src/theme";

export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="fr" style={{ height: "100%" }}>
      <head>
        <meta charSet="utf-8" />
        <title>OptiGo · l’heure du prochain métro, au mur</title>
        <meta name="description" content="Un écran à encre qui affiche vos prochains passages, l’heure et votre journée, et une appli pour tout régler." />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover"
        />
        {/* 8.0 : l'appli web s'installe sur l'écran d'accueil d'un iPhone (Safari › Partager › Sur l'écran d'accueil) */}
        <link rel="manifest" href="/manifest.json" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="apple-mobile-web-app-title" content="OptiGo" />
        <meta name="theme-color" content={ink.paleGray} media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content={ink.black} media="(prefers-color-scheme: dark)" />
        {/*
          Disable body scrolling on web to make ScrollView components work correctly.
          If you want to enable scrolling, remove `ScrollViewStyleReset` and
          set `overflow: auto` on the body style below.
        */}
        <ScrollViewStyleReset />
        <style
          dangerouslySetInnerHTML={{
            __html: `
              /* V14 (COMPTE-01) : le gris de l'appli jusqu'en bas de l'écran (avant, une bande blanche sous la page sur iPhone) */
              html, body { background-color: ${ink.paleGray}; }
              @media (prefers-color-scheme: dark) { html, body { background-color: ${ink.black}; } }
              body > div:first-child { position: fixed !important; top: 0; left: 0; right: 0; bottom: 0; }
              [role="tablist"] [role="tab"] * { overflow: visible !important; }
              [role="heading"], [role="heading"] * { overflow: visible !important; }
            `,
          }}
        />
      </head>
      <body
        style={{
          margin: 0,
          height: "100%",
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
        }}
      >
        {children}
      </body>
    </html>
  );
}

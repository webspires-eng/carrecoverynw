import { Rubik } from "next/font/google";
import "./globals.css";
import { getSettings } from "@/lib/settings";
import { getSiteUrl } from "@/lib/siteUrl";
import { buildWebSiteSchema, serializeJsonLd } from "@/lib/businessSchema";
import { getCanonicalBaseUrl, getCustomSchemaMarkup } from "@/lib/seoSettings";
import { SettingsProvider } from "@/components/SettingsProvider";
import FloatingActions from "@/components/FloatingActions";
import DeferredAnalytics from "@/components/DeferredAnalytics";
import GoogleAnalytics from "@/components/GoogleAnalytics";
import JourneyTracker from "@/components/JourneyTracker";
import ConsentBanner from "@/components/ConsentBanner";
import SiteHeader from "@/components/SiteHeader";

// Rubik is a variable font: omitting `weight` serves ONE variable-axis file
// covering 300-900 instead of seven separate woff2 files.
const rubik = Rubik({
  subsets: ["latin"],
  variable: "--font-rubik",
});

export async function generateMetadata() {
  const settings = await getSettings();
  const baseUrl = getSiteUrl();
  const canonicalBase = await getCanonicalBaseUrl();

  return {
    metadataBase: new URL(baseUrl),
    title: `24 Hours Car Recovery Service In United Kingdom | ${settings.phone}`,
    description: "Looking for a reliable car recovery and towing service in the UK? We offer 24/7 breakdown assistance and emergency towing across the UK. Call us now!",
    alternates: {
      // A URL object (not a string) is a base that Next joins with the current
      // page's path. A string would make every page that sets no canonical of
      // its own (about, contact...) point at the home page.
      canonical: new URL(canonicalBase),
    },
    openGraph: {
      title: "24 Hours Car Recovery Service In United Kingdom",
      description: "24/7 Emergency Car Recovery Service covering the entire UK.",
      url: './', // the current page, not always the home page
      siteName: "Car Recovery UK",
      images: [
        {
          url: '/tow-truck-hero.png',
          width: 1200,
          height: 630,
        },
      ],
      locale: 'en_GB',
      type: 'website',
    },
    twitter: {
      card: "summary_large_image",
      title: "24 Hours Car Recovery Service In United Kingdom",
      description: "Looking for a reliable car recovery and towing service in the UK? We offer 24/7 breakdown assistance and emergency towing across the UK. Call us now!",
    },
    icons: {
      icon: settings.favicon || "/truckicon.png",
      apple: "/apple-touch-icon.png",
    },
    appleWebApp: {
      capable: true,
      statusBarStyle: "default",
      title: "Car Recovery",
    },
  };
}

export default async function RootLayout({ children }) {
  const settings = await getSettings();
  const customSchema = await getCustomSchemaMarkup();

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(buildWebSiteSchema(settings)) }}
        />
        {customSchema && (
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: serializeJsonLd(customSchema) }}
          />
        )}
      </head>
      <body className={`${rubik.variable} font-sans antialiased`} suppressHydrationWarning>
        <SettingsProvider settings={settings}>
          <SiteHeader />
          {children}
          <FloatingActions />
          <DeferredAnalytics />
          <GoogleAnalytics />
          <JourneyTracker />
          <ConsentBanner />
        </SettingsProvider>
      </body>
    </html>
  );
}

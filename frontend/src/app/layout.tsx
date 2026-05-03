import type { Metadata } from "next";
import { Inter, UnifrakturMaguntia, Cinzel } from "next/font/google";
import "@/styles/globals.css";

const inter = Inter({ subsets: ["latin"] });

const blackletter = UnifrakturMaguntia({
    subsets: ["latin"],
    weight: "400",
    variable: "--font-blackletter",
});

const gothicSerif = Cinzel({
    subsets: ["latin"],
    weight: ["400", "600"],
    variable: "--font-gothic",
});

export const metadata: Metadata = {
    title: "Phaser Next.js Template",
    description: "A Phaser 4 Next.js project template that demonstrates Next.js with React communication.",
    icons: {
        icon: "/favicon.png",
    },
};

export default function RootLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <html lang="en" className={`${blackletter.variable} ${gothicSerif.variable}`}>
            <body className={inter.className}>{children}</body>
        </html>
    );
}

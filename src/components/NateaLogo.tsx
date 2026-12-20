import Image from "next/image";

// The NATEA logo, used everywhere the brand mark appears (header, footer, and the small cards on inner pages).
// It is an SVG, so it is shown as-is (unoptimized); the size comes from className.
export function NateaLogo({ className = "h-10 w-10" }: { className?: string }) {
  return <Image src="/natea-logo.svg" alt="" aria-hidden="true" width={40} height={40} unoptimized loading="eager" className={className} />;
}

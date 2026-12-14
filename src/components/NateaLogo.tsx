// The NATEA logo, used everywhere the brand mark appears (header, footer, and the small cards on inner pages).
export function NateaLogo({ className = "h-10 w-10" }: { className?: string }) {
  return <img src="/natea-logo.svg" alt="" aria-hidden="true" className={className} />;
}

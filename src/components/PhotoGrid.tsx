// A grid of gallery photos with the photographer's name. Photos open full size in a new tab.
export function PhotoGrid({ photos, byLabel }: { photos: { id: string; url: string | null; byName: string }[]; byLabel: string }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {photos.filter((photo) => photo.url).map((photo) => (
        <li key={photo.id} className="overflow-hidden rounded-xl border border-line bg-bg2">
          <a href={photo.url!} target="_blank" rel="noreferrer" className="block">
            {/* eslint-disable-next-line @next/next/no-img-element -- short-lived private storage links */}
            <img src={photo.url!} alt={byLabel.replace("{name}", photo.byName)} loading="lazy" className="aspect-square w-full object-cover transition hover:opacity-90" />
          </a>
          <p className="truncate px-3 py-2 text-xs text-muted">{byLabel.replace("{name}", photo.byName)}</p>
        </li>
      ))}
    </ul>
  );
}

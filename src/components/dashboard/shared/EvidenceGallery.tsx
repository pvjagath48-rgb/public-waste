import { Card } from '../../ui/Card.tsx'

export interface EvidenceGalleryItem {
  id: string
  url: string | null
  caption?: string
}

export function EvidenceGallery({
  images,
  title,
  emptyLabel = 'No images are available.',
}: {
  images: EvidenceGalleryItem[]
  title: string
  emptyLabel?: string
}) {
  return (
    <Card>
      <h3 className="font-display text-ink text-lg font-semibold">{title}</h3>
      {images.length ? (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {images.map((image, index) =>
            image.url ? (
              <a
                className="border-line block overflow-hidden rounded-xl border"
                href={image.url}
                key={image.id}
                rel="noreferrer"
                target="_blank"
              >
                <img
                  alt={image.caption ?? `${title} ${index + 1}`}
                  className="h-48 w-full object-cover"
                  loading="lazy"
                  src={image.url}
                />
              </a>
            ) : (
              <div
                className="border-line text-muted flex min-h-32 items-center justify-center rounded-xl border text-xs"
                key={image.id}
              >
                Evidence unavailable
              </div>
            ),
          )}
        </div>
      ) : (
        <p className="text-muted mt-3 text-sm">{emptyLabel}</p>
      )}
    </Card>
  )
}

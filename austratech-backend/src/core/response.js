// Consistent success envelope: { data, meta? }. Errors use { error: {...} } (see errorHandler).
export const ok = (res, data, meta) => res.status(200).json(meta ? { data, meta } : { data });
export const created = (res, data) => res.status(201).json({ data });
export const noContent = (res) => res.status(204).end();

/** Standard pagination meta. */
export const pageMeta = ({ page, limit, total }) => ({
  page,
  limit,
  total,
  totalPages: Math.max(1, Math.ceil(total / limit)),
});

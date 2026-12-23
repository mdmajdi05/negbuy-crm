export function toDto<T extends Record<string, unknown>>(doc: T): Omit<T, "_id" | "__v"> & { id: string } {
  const { _id, __v, ...rest } = doc;
  return {
    id: String(_id),
    ...rest,
  } as Omit<T, "_id" | "__v"> & { id: string };
}

export function toDtoList<T extends Record<string, unknown>>(docs: T[]) {
  return docs.map((d) => toDto(d));
}

export function paginate<T>(items: T[], pageRaw: unknown, limitRaw: unknown) {
  const page = Math.max(1, Number(pageRaw ?? 1) || 1);
  const limit = Math.min(100, Math.max(1, Number(limitRaw ?? 20) || 20));
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const slice = items.slice((page - 1) * limit, page * limit);
  return {
    data: slice,
    meta: { page, limit, total, totalPages },
  };
}

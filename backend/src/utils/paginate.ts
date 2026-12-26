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

export function parsePagination(pageRaw: unknown, limitRaw: unknown) {
  const page = Math.max(1, Number(pageRaw ?? 1) || 1);
  const limit = Math.min(100, Math.max(1, Number(limitRaw ?? 20) || 20));
  const skip = (page - 1) * limit;
  return { page, limit, skip };
}

export function buildPaginatedResponse<T>(data: T[], total: number, page: number, limit: number) {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  return {
    data,
    meta: { page, limit, total, totalPages },
  };
}

export function paginate<T>(items: T[], pageRaw: unknown, limitRaw: unknown) {
  const { page, limit, skip } = parsePagination(pageRaw, limitRaw);
  const total = items.length;
  const slice = items.slice(skip, skip + limit);
  return buildPaginatedResponse(slice, total, page, limit);
}

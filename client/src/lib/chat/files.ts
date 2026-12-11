// Ті самі обмеження, що й на сервері (UPLOAD_LIMITS у server/src/services/rag/files.service.ts, FR-27):
// завідомо завеликий запит не варто відправляти
export const UPLOAD_LIMITS = { maxFiles: 5, maxFileSize: 10 * 1024 * 1024 };

export function uploadError(files: ArrayLike<{ name: string; size: number }>): string {
  const list = Array.from(files);
  if (list.length > UPLOAD_LIMITS.maxFiles) return `Не більше ${UPLOAD_LIMITS.maxFiles} файлів за раз`;
  const big = list.find((f) => f.size > UPLOAD_LIMITS.maxFileSize);
  return big ? `«${big.name}»: файл більший за 10 МБ` : '';
}

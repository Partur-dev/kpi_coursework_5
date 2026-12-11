// RAG Controller: маршрути /api/conversations/:id/files (FR-27..FR-29)
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import * as files from '../../services/rag/files.service.ts';
import { type AuthEnv, requireAuth } from '../middleware/auth.ts';
import { entityId, idParam, params } from '../middleware/validate.ts';

// тіло запиту обмежується ще до розбору: усі файли плюс запас на multipart-обгортку
const uploadSizeLimit = bodyLimit({
  maxSize: files.UPLOAD_LIMITS.maxFilesPerUpload * files.UPLOAD_LIMITS.maxFileSize + 1024 * 1024,
  onError: (c) => c.json({ error: 'Завеликий запит' }, 413),
});

export const fileRoutes = new Hono<AuthEnv>()
  .use(requireAuth)
  .get('/:id/files', idParam, async (c) => c.json(await files.list(c.var.user.id, c.req.valid('param').id)))
  // відповідь одразу, зі статусом processing; клієнт опитує список, поки йде векторизація
  .post('/:id/files', uploadSizeLimit, idParam, async (c) => {
    const body = await c.req.parseBody({ all: true });
    const uploaded = [body.files].flat().filter((f): f is File => f instanceof File);
    return c.json(await files.upload(c.var.user.id, c.req.valid('param').id, uploaded), 202);
  })
  .delete('/:id/files/:fileId', params(z.object({ id: entityId, fileId: entityId })), async (c) => {
    const { id, fileId } = c.req.valid('param');
    await files.remove(c.var.user.id, id, fileId);
    return c.body(null, 204);
  });
